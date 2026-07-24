import {
  derivative,
  isConstantNode,
  isFunctionNode,
  isOperatorNode,
  isParenthesisNode,
  isSymbolNode,
  parse,
  simplify,
  type MathNode,
} from "mathjs";
import type { IntegralProblem, ProblemGrading } from "./types";

const MAX_ANSWER_LENGTH = 300;
const ALLOWED_FUNCTIONS = new Set([
  "abs",
  "acos",
  "acosh",
  "asin",
  "asinh",
  "atan",
  "atanh",
  "cos",
  "cosh",
  "cot",
  "csc",
  "exp",
  "log",
  "log10",
  "sec",
  "sin",
  "sinh",
  "sqrt",
  "tan",
  "tanh",
]);
const ALLOWED_OPERATORS = new Set(["+", "-", "*", "/", "^"]);

export type GradeResult = {
  correct: boolean;
  normalizedAnswer: string;
};

export class InvalidAnswerError extends Error {}

export function gradeAnswer(problem: IntegralProblem, answer: string): GradeResult {
  if (!problem.grading) {
    throw new InvalidAnswerError("この問題は旧形式のため、自動採点に対応していません。");
  }
  validateProblemGrading(problem);

  const normalizedAnswer = normalizeMathInput(answer);
  const { mode, variable, referenceExpression, integrandExpression } = problem.grading;
  const normalizedReference = normalizeMathInput(referenceExpression);
  const normalizedIntegrand = integrandExpression ? normalizeMathInput(integrandExpression) : "";
  validateExpression(normalizedAnswer, variable, mode === "antiderivative");
  validateExpression(normalizedReference, variable);

  let correct: boolean;
  if (mode === "antiderivative") {
    validateExpression(normalizedIntegrand, variable);
    let submittedDerivative: string;
    try {
      submittedDerivative = derivative(normalizedAnswer, variable).toString();
    } catch {
      throw new InvalidAnswerError("この式を微分できませんでした。表記を変えてください。");
    }
    correct = expressionsEquivalent(submittedDerivative, normalizedIntegrand, variable);
  } else if (mode === "value") {
    correct = constantValuesEquivalent(normalizedAnswer, normalizedReference, variable);
  } else {
    correct = expressionsEquivalent(normalizedAnswer, normalizedReference, variable);
  }

  return { correct, normalizedAnswer };
}

export function validateProblemGrading(problem: IntegralProblem): void {
  const grading = problem.grading;
  if (!grading) throw new InvalidAnswerError("自動採点情報がありません。");
  if (!/^[A-Za-z][A-Za-z0-9_]*$/.test(grading.variable)) {
    throw new InvalidAnswerError("自動採点の変数名が不正です。");
  }
  if (problem.kind === "derivative" && grading.mode !== "expression") {
    throw new InvalidAnswerError("微分問題の採点方式が不正です。");
  }
  if (problem.kind === "integral" && grading.mode === "expression") {
    throw new InvalidAnswerError("積分問題の採点方式が不正です。");
  }
  validateGradingExpressions(grading);
}

function validateGradingExpressions(grading: ProblemGrading): void {
  const reference = normalizeMathInput(grading.referenceExpression);
  validateExpression(reference, grading.variable);
  if (grading.mode === "antiderivative") {
    if (!grading.integrandExpression.trim()) {
      throw new InvalidAnswerError("被積分関数の採点情報がありません。");
    }
    validateExpression(normalizeMathInput(grading.integrandExpression), grading.variable);
  }
}

export function normalizeMathInput(input: string): string {
  const normalized = input
    .trim()
    .replace(/[−–—]/g, "-")
    .replace(/[×・]/g, "*")
    .replace(/÷/g, "/")
    .replace(/π/g, "pi")
    .replace(/²/g, "^2")
    .replace(/³/g, "^3")
    .replace(/\bln\b/gi, "log")
    .replace(/\barctan\b/gi, "atan")
    .replace(/\barcsin\b/gi, "asin")
    .replace(/\barccos\b/gi, "acos");

  if (!normalized) throw new InvalidAnswerError("回答を入力してください。");
  if (normalized.length > MAX_ANSWER_LENGTH) {
    throw new InvalidAnswerError("回答は300文字以内で入力してください。");
  }
  return normalized;
}

function validateExpression(expression: string, variable: string, allowIntegrationConstant = false): MathNode {
  let root: MathNode;
  try {
    root = parse(expression);
  } catch {
    throw new InvalidAnswerError("数式を読み取れませんでした。例: 3*x^2 + 2*x");
  }

  let invalidReason: string | undefined;
  const allowedSymbols = new Set([
    variable,
    ...(allowIntegrationConstant ? ["C"] : []),
    "e",
    "pi",
    ...ALLOWED_FUNCTIONS,
  ]);
  root.traverse((node) => {
    if (invalidReason) return;
    if (isConstantNode(node) || isParenthesisNode(node)) return;
    if (isSymbolNode(node)) {
      if (!allowedSymbols.has(node.name)) invalidReason = `記号 ${node.name} は使用できません。`;
      return;
    }
    if (isOperatorNode(node)) {
      if (!ALLOWED_OPERATORS.has(node.op)) invalidReason = `演算子 ${node.op} は使用できません。`;
      return;
    }
    if (isFunctionNode(node)) {
      const functionName = node.fn.name;
      if (!ALLOWED_FUNCTIONS.has(functionName)) {
        invalidReason = `関数 ${functionName} は使用できません。`;
      }
      return;
    }
    invalidReason = "代入や関数定義を含む式は使用できません。";
  });

  if (invalidReason) throw new InvalidAnswerError(invalidReason);
  return root;
}

function expressionsEquivalent(left: string, right: string, variable: string): boolean {
  try {
    const difference = simplify(`(${left}) - (${right})`);
    if (difference.toString() === "0") return true;
    const compiled = difference.compile();
    let successfulSamples = 0;
    for (const point of randomSamplePoints()) {
      try {
        const value = compiled.evaluate({ [variable]: point, C: 0 });
        const numeric = typeof value === "number" ? value : Number(value);
        if (!Number.isFinite(numeric)) continue;
        successfulSamples++;
        if (Math.abs(numeric) > 1e-7) return false;
      } catch {
        // Skip points outside the expression's domain.
      }
    }
    return successfulSamples >= 3;
  } catch {
    throw new InvalidAnswerError("数式を比較できませんでした。別の表記を試してください。");
  }
}

function randomSamplePoints(): number[] {
  const values = new Uint32Array(8);
  crypto.getRandomValues(values);
  return Array.from(values, (value, index) => {
    const magnitude = 0.2 + (value / 0xffffffff) * 2.8;
    return index < 4 ? magnitude : -magnitude;
  });
}

function constantValuesEquivalent(left: string, right: string, variable: string): boolean {
  try {
    const leftNode = validateExpression(left, variable);
    const rightNode = validateExpression(right, variable);
    const leftValue = Number(leftNode.compile().evaluate({ C: 0 }));
    const rightValue = Number(rightNode.compile().evaluate({ C: 0 }));
    if (!Number.isFinite(leftValue) || !Number.isFinite(rightValue)) return false;
    const scale = 1 + Math.max(Math.abs(leftValue), Math.abs(rightValue));
    return Math.abs(leftValue - rightValue) <= 1e-8 * scale;
  } catch (error) {
    if (error instanceof InvalidAnswerError) throw error;
    throw new InvalidAnswerError("数値として評価できませんでした。別の表記を試してください。");
  }
}
