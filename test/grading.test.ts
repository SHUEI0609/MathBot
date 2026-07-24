import { describe, expect, it } from "vitest";
import { gradeAnswer, InvalidAnswerError, normalizeMathInput } from "../src/grading";
import type { IntegralProblem, ProblemGrading } from "../src/types";

function problem(grading: ProblemGrading): IntegralProblem {
  return {
    id: "problem-1",
    kind: grading.mode === "expression" ? "derivative" : "integral",
    title: "テスト問題",
    problem: "求めよ。",
    problemLatex: "x^2",
    hint: "計算する。",
    answer: "answer",
    answerLatex: "x^2",
    grading,
    difficulty: 3,
    createdAt: "2026-07-18T00:00:00.000Z",
  };
}

describe("gradeAnswer", () => {
  it("accepts an equivalent derivative expression", () => {
    const result = gradeAnswer(
      problem({
        mode: "expression",
        variable: "x",
        referenceExpression: "2*x*(x^2+1)",
        integrandExpression: "",
      }),
      "2*x^3 + 2*x",
    );
    expect(result.correct).toBe(true);
  });

  it("checks an indefinite integral by differentiating the submission", () => {
    const result = gradeAnswer(
      problem({
        mode: "antiderivative",
        variable: "x",
        referenceExpression: "sin(x^2)",
        integrandExpression: "2*x*cos(x^2)",
      }),
      "sin(x^2) + C",
    );
    expect(result.correct).toBe(true);
  });

  it("accepts an equivalent exact value", () => {
    const result = gradeAnswer(
      problem({
        mode: "value",
        variable: "x",
        referenceExpression: "pi/4",
        integrandExpression: "",
      }),
      "π / 4",
    );
    expect(result.correct).toBe(true);
  });

  it("rejects assignments instead of evaluating them", () => {
    expect(() =>
      gradeAnswer(
        problem({
          mode: "expression",
          variable: "x",
          referenceExpression: "2*x",
          integrandExpression: "",
        }),
        "x = 2",
      ),
    ).toThrow(InvalidAnswerError);
  });

  it("does not accept an integration constant in a derivative answer", () => {
    expect(() =>
      gradeAnswer(
        problem({
          mode: "expression",
          variable: "x",
          referenceExpression: "2*x",
          integrandExpression: "",
        }),
        "2*x + C",
      ),
    ).toThrow(InvalidAnswerError);
  });
});

describe("normalizeMathInput", () => {
  it("normalizes common mobile notation", () => {
    expect(normalizeMathInput("2×x² + π")).toBe("2*x^2 + pi");
  });
});
