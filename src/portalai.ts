import type {
  CalculusProblemKind,
  IntegralProblem,
  ProblemGrading,
  SolutionStep,
} from "./types";
import { EXAMPLE_PROBLEMS } from "./examples.generated";

const PORTALAI_API_URL = "https://openrouter.ai/api/v1/chat/completions";

export class PortalAiTokenUnavailableError extends Error {
  readonly status: number;

  constructor(status: number) {
    super(`PortalAI API token unavailable (${status})`);
    this.name = "PortalAiTokenUnavailableError";
    this.status = status;
  }
}

export function isPortalAiTokenUnavailableError(
  error: unknown,
): error is PortalAiTokenUnavailableError {
  return error instanceof PortalAiTokenUnavailableError;
}

const RESPONSE_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: [
    "title",
    "problem",
    "problemLatex",
    "hint",
    "solutionSteps",
    "answer",
    "answerLatex",
    "grading",
    "difficulty",
  ],
  properties: {
    title: { type: "string" },
    problem: { type: "string" },
    problemLatex: { type: "string", minLength: 1, maxLength: 500 },
    hint: { type: "string" },
    solutionSteps: {
      type: "array",
      minItems: 2,
      maxItems: 6,
      items: {
        type: "object",
        additionalProperties: false,
        required: ["explanation", "latex"],
        properties: {
          explanation: { type: "string", minLength: 1, maxLength: 700 },
          latex: { type: "string", minLength: 1, maxLength: 500 },
        },
      },
    },
    answer: { type: "string" },
    answerLatex: { type: "string", minLength: 1, maxLength: 500 },
    grading: {
      type: "object",
      additionalProperties: false,
      required: ["mode", "variable", "referenceExpression", "integrandExpression"],
      properties: {
        mode: { type: "string", enum: ["expression", "antiderivative", "value"] },
        variable: { type: "string", minLength: 1, maxLength: 10 },
        referenceExpression: { type: "string", minLength: 1, maxLength: 500 },
        integrandExpression: { type: "string", maxLength: 500 },
      },
    },
    difficulty: { type: "integer", minimum: 1, maximum: 5 },
  },
} as const;

type GeneratedProblem = Omit<
  IntegralProblem,
  "id" | "kind" | "createdAt" | "solution" | "solutionSteps" | "answerLatex"
> & {
  solutionSteps: SolutionStep[];
  answerLatex: string;
  grading: ProblemGrading;
};

export async function generateCalculusProblem(
  apiKey: string,
  model: string,
  kind: CalculusProblemKind,
): Promise<IntegralProblem> {
  const id = crypto.randomUUID();
  const examples = selectExampleContext(id);
  const assignment =
    kind === "derivative"
      ? "微分法の良問を日本語で1問作成してください。合成関数、対数微分、陰関数、高階導関数、媒介変数表示からseedを使って偏りなく選んでください。"
      : "積分法の良問を日本語で1問作成してください。置換積分、部分積分、有理関数、三角関数、広義積分、定積分の工夫からseedを使って偏りなく選んでください。";
  const draft = await requestProblem(apiKey, model, [
    {
      role: "system",
      content: [
        "あなたは大学3年次編入試験対策の数学講師です。",
        assignment,
        "作成後は厳密に検算してください。",
        "problemは数式を含まない短い日本語の指示文、problemLatexは問題の数式だけをLaTeXで書いてください。",
        "solutionStepsは2〜6手順とし、完成した正しい解法だけを順番に書いてください。試行錯誤、方針変更、失敗した計算を含めてはいけません。",
        "各explanationは数式を含まない短い日本語、各latexはその手順の式だけを書いてください。",
        "すべてのlatexとanswerLatexはCodeCogsで描画できるASCIIのLaTeX数式だけにしてください。日本語、$、\\[、\\]、コードフェンス、Markdownの#、自然言語を含めないでください。条件や指示の日本語はproblemまたはexplanationだけに書いてください。",
        "gradingは自動採点専用です。referenceExpressionとintegrandExpressionはLaTeXではなくmathjs形式（例: 3*x^2, sin(x), pi/4）で書いてください。",
        kind === "derivative"
          ? "微分問題のgrading.modeはexpression、variableは最終答案に残る変数、referenceExpressionは最終答案、integrandExpressionは空文字列にしてください。"
          : "不定積分はgrading.modeをantiderivativeとしてintegrandExpressionに被積分関数を書き、定積分はmodeをvalueとしてreferenceExpressionに値を書いてください。積分のvariableは積分変数です。",
        kind === "integral"
          ? "広義積分では収束判定を最初の手順に含めてください。境界項、符号、係数を再計算し、最終値を検算してください。"
          : "微分では連鎖律、積・商の微分、符号、定数係数を再計算し、可能なら代入または別法で検算してください。",
        "difficultyは編入試験基準で1から5です。",
        "参考過去問がある場合は、出題意図と解法の型だけを参考にし、数値・関数・条件を変えた新しい類題を作ってください。元問題をそのまま再掲してはいけません。",
      ].join("\n"),
    },
    {
      role: "user",
      content: [
        `random seed: ${id}`,
        `問題種別: ${kind === "derivative" ? "微分" : "積分"}`,
        examples.length > 0
          ? `以下は類題生成の参考資料です。\n${examples}`
          : "参考過去問はまだ登録されていません。",
      ].join("\n\n"),
    },
  ]);

  const verified = await requestProblem(apiKey, model, [
    {
      role: "system",
      content: [
        "あなたは大学編入数学の厳格な検算者です。",
        "候補問題と解説を最初から独立に解き直し、収束条件、変数変換、境界項、符号、定数係数、最終答案を照合してください。",
        `問題種別は${kind === "derivative" ? "微分" : "積分"}です。別種の問題へ変更してはいけません。`,
        "誤りや冗長な試行があれば修正し、正しい完成版だけを同じJSON形式で返してください。",
        "solutionStepsは2〜6個の一直線な解法にし、失敗した方法、自己訂正、未完の文章を絶対に含めないでください。",
        "explanationは数式なしの短い日本語、latexは式だけに分離してください。",
        "problemLatex、各latex、answerLatexはASCIIのLaTeX数式だけにし、日本語、数式区切り、Markdown記号を絶対に含めないでください。",
        "gradingの式はmathjs形式で再確認し、LaTeXコマンドを含めないでください。微分はexpression、不定積分はantiderivative、定積分はvalueを使用してください。",
      ].join("\n"),
    },
    { role: "user", content: JSON.stringify(draft) },
  ]);

  return { ...verified, id, kind, createdAt: new Date().toISOString() };
}

async function requestProblem(
  apiKey: string,
  model: string,
  messages: { role: "system" | "user"; content: string }[],
): Promise<GeneratedProblem> {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      const retryMessages =
        attempt === 1
          ? messages
          : [
              ...messages,
              {
                role: "system" as const,
                content: "前回の応答形式が不正でした。説明やコードフェンスを付けず、指定されたJSONだけを完全な形で返してください。",
              },
            ];
      return await requestProblemOnce(apiKey, model, retryMessages);
    } catch (error) {
      lastError = error;
      if (attempt === 2 || !isRetryableProblemError(error)) throw error;
      console.warn(
        JSON.stringify({
          message: "PortalAI problem request will retry",
          attempt,
          error: error instanceof Error ? error.message : String(error),
        }),
      );
    }
  }
  throw lastError;
}

async function requestProblemOnce(
  apiKey: string,
  model: string,
  messages: { role: "system" | "user"; content: string }[],
): Promise<GeneratedProblem> {
  const response = await fetch(PORTALAI_API_URL, {
    method: "POST",
    signal: AbortSignal.timeout(120_000),
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
      "X-Title": "Integral Study Discord Bot",
    },
    body: JSON.stringify({
      model,
      messages,
      max_tokens: 6000,
      reasoning: {
        effort: "low",
        exclude: true,
      },
      response_format: {
        type: "json_schema",
        json_schema: {
          name: "integral_problem",
          strict: true,
          schema: RESPONSE_SCHEMA,
        },
      },
    }),
  });

  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    if ([401, 402, 403, 429].includes(response.status)) {
      throw new PortalAiTokenUnavailableError(response.status);
    }
    throw new Error(`PortalAI/OpenRouter API error (${response.status}): ${detail}`);
  }

  const body: unknown = await response.json();
  return parsePortalAiResponse(body);
}

export function parsePortalAiResponse(value: unknown): GeneratedProblem {
  if (!isRecord(value) || !Array.isArray(value.choices)) {
    throw new Error("PortalAI response did not contain choices");
  }

  const firstChoice = value.choices[0];
  if (!isRecord(firstChoice) || !isRecord(firstChoice.message)) {
    throw new Error("PortalAI response did not contain a message");
  }

  const content = firstChoice.message.content;
  if (typeof content !== "string") {
    const finishReason =
      typeof firstChoice.finish_reason === "string" ? firstChoice.finish_reason : "unknown";
    throw new Error(
      `PortalAI response message did not contain text (finish_reason=${finishReason})`,
    );
  }

  const generated = parseJsonContent(content);

  if (!isGeneratedProblem(generated)) {
    throw new Error("PortalAI returned an invalid problem payload");
  }
  return generated;
}

function parseJsonContent(content: string): unknown {
  const cleaned = content
    .trim()
    .replace(/^```(?:json)?\s*/i, "")
    .replace(/\s*```$/, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    const start = cleaned.indexOf("{");
    const end = cleaned.lastIndexOf("}");
    if (start >= 0 && end > start) {
      try {
        return JSON.parse(cleaned.slice(start, end + 1));
      } catch {
        // Fall through to the stable error used by retry detection.
      }
    }
    throw new Error("PortalAI response was not valid JSON");
  }
}

function isRetryableProblemError(error: unknown): boolean {
  if (!(error instanceof Error)) return false;
  return (
    error.name === "TimeoutError" ||
    /not valid JSON|invalid problem payload|did not contain/.test(error.message) ||
    /API error \((?:429|5\d\d)\)/.test(error.message)
  );
}

function isGeneratedProblem(value: unknown): value is GeneratedProblem {
  if (!isRecord(value)) return false;
  return (
    typeof value.title === "string" &&
    typeof value.problem === "string" &&
    typeof value.problemLatex === "string" &&
    value.problemLatex.length > 0 &&
    value.problemLatex.length <= 500 &&
    typeof value.hint === "string" &&
    Array.isArray(value.solutionSteps) &&
    value.solutionSteps.length >= 2 &&
    value.solutionSteps.length <= 6 &&
    value.solutionSteps.every(isSolutionStep) &&
    typeof value.answer === "string" &&
    typeof value.answerLatex === "string" &&
    value.answerLatex.length > 0 &&
    value.answerLatex.length <= 500 &&
    isProblemGrading(value.grading) &&
    Number.isInteger(value.difficulty) &&
    typeof value.difficulty === "number" &&
    value.difficulty >= 1 &&
    value.difficulty <= 5
  );
}

function isProblemGrading(value: unknown): value is ProblemGrading {
  if (!isRecord(value)) return false;
  return (
    (value.mode === "expression" ||
      value.mode === "antiderivative" ||
      value.mode === "value") &&
    typeof value.variable === "string" &&
    /^[A-Za-z][A-Za-z0-9_]*$/.test(value.variable) &&
    value.variable.length > 0 &&
    value.variable.length <= 10 &&
    typeof value.referenceExpression === "string" &&
    value.referenceExpression.length > 0 &&
    value.referenceExpression.length <= 500 &&
    typeof value.integrandExpression === "string" &&
    value.integrandExpression.length <= 500
  );
}

function isSolutionStep(value: unknown): value is SolutionStep {
  return (
    isRecord(value) &&
    typeof value.explanation === "string" &&
    value.explanation.length > 0 &&
    value.explanation.length <= 700 &&
    typeof value.latex === "string" &&
    value.latex.length > 0 &&
    value.latex.length <= 500
  );
}

function selectExampleContext(seed: string): string {
  if (EXAMPLE_PROBLEMS.length === 0) return "";

  const start = Array.from(seed).reduce((sum, char) => sum + char.charCodeAt(0), 0);
  const selected: string[] = [];
  let length = 0;

  for (let offset = 0; offset < EXAMPLE_PROBLEMS.length && selected.length < 3; offset++) {
    const example = EXAMPLE_PROBLEMS[(start + offset) % EXAMPLE_PROBLEMS.length];
    if (!example) continue;
    const block = `【${example.source}】\n${example.content}`;
    if (length + block.length > 12_000) break;
    selected.push(block);
    length += block.length;
  }

  return selected.join("\n\n");
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
