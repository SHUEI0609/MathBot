import { afterEach, describe, expect, it, vi } from "vitest";
import {
  generateCalculusProblem,
  PortalAiTokenUnavailableError,
  parsePortalAiResponse,
} from "../src/portalai";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parsePortalAiResponse", () => {
  it("parses an OpenRouter chat completion", () => {
    const problem = parsePortalAiResponse({
      choices: [
        {
          message: {
            content: JSON.stringify({
              title: "置換積分",
              problem: "∫ 2x cos(x²) dx を求めよ。",
              problemLatex: "\\int 2x\\cos(x^2)\\,dx",
              hint: "u=x² とおく。",
              solutionSteps: [
                { explanation: "置換する。", latex: "u=x^2,\\quad du=2x\\,dx" },
                {
                  explanation: "置換後の積分を計算する。",
                  latex: "\\int\\cos u\\,du=\\sin u+C",
                },
              ],
              answer: "sin(x²)+C",
              answerLatex: "\\sin(x^2)+C",
              grading: {
                mode: "antiderivative",
                variable: "x",
                referenceExpression: "sin(x^2)",
                integrandExpression: "2*x*cos(x^2)",
              },
              difficulty: 2,
            }),
          },
        },
      ],
    });

    expect(problem.answer).toBe("sin(x²)+C");
    expect(problem.problemLatex).toBe("\\int 2x\\cos(x^2)\\,dx");
    expect(problem.solutionSteps).toHaveLength(2);
    expect(problem.difficulty).toBe(2);
  });

  it("accepts JSON wrapped in a Markdown code fence", () => {
    const content = {
      title: "媒介変数微分",
      problem: "次の導関数を求めよ。",
      problemLatex: "x=t^2,\\quad y=t^3",
      hint: "媒介変数で微分する。",
      solutionSteps: [
        { explanation: "それぞれ微分する。", latex: "dx/dt=2t,\\quad dy/dt=3t^2" },
        { explanation: "比を取る。", latex: "dy/dx=3t/2" },
      ],
      answer: "3t/2",
      answerLatex: "\\frac{3t}{2}",
      grading: {
        mode: "expression",
        variable: "t",
        referenceExpression: "3*t/2",
        integrandExpression: "",
      },
      difficulty: 2,
    };

    const problem = parsePortalAiResponse({
      choices: [{ message: { content: `\`\`\`json\n${JSON.stringify(content)}\n\`\`\`` } }],
    });

    expect(problem.title).toBe("媒介変数微分");
  });

  it("rejects malformed problem data", () => {
    expect(() =>
      parsePortalAiResponse({
        choices: [{ message: { content: JSON.stringify({ title: "不足" }) } }],
      }),
    ).toThrow("invalid problem payload");
  });

  it.each([401, 402, 403, 429])(
    "reports HTTP %i as an unavailable API token",
    async (status) => {
      vi.stubGlobal(
        "fetch",
        vi.fn().mockResolvedValue(
          new Response(JSON.stringify({ error: { message: "quota unavailable" } }), {
            status,
            headers: { "Content-Type": "application/json" },
          }),
        ),
      );

      await expect(generateCalculusProblem("test-key", "openai/gpt-5", "integral")).rejects.toBeInstanceOf(
        PortalAiTokenUnavailableError,
      );
    },
  );
});
