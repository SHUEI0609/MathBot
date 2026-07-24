import { afterEach, describe, expect, it, vi } from "vitest";
import {
  answerFormatExample,
  answerModal,
  difficultyDisplay,
  getGuildMemberDisplayName,
  latexPngUrl,
  problemSetMessage,
  sanitizeLatex,
  solutionMessage,
} from "../src/discord";
import type { IntegralProblem } from "../src/types";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("getGuildMemberDisplayName", () => {
  it("returns an escaped nickname without creating a mention", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({ nick: "math_*leader*", user: { username: "fallback" } }),
      ),
    );

    const name = await getGuildMemberDisplayName("guild-1", "12345678", "test-token");

    expect(name).toBe("math\\_\\*leader\\*");
    expect(name).not.toContain("<@");
  });

  it("falls back to the user ID suffix when lookup fails", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("not found", { status: 404 })));

    await expect(getGuildMemberDisplayName("guild-1", "12345678", "test-token")).resolves.toBe(
      "ユーザー5678",
    );
  });
});

describe("latexPngUrl", () => {
  it("creates an encoded PNG equation URL", () => {
    const url = latexPngUrl("\\int_0^1 x^2\\,dx");

    expect(url).toMatch(/^https:\/\/latex\.codecogs\.com\/png\.image\?/);
    expect(decodeURIComponent(url)).toContain("\\displaystyle \\int_0^1 x^2\\,dx");
  });

  it("removes Japanese instructions and Markdown from equation images", () => {
    const dirty = `\`\`\`latex
\\[x=te^t,\\ y=\\arctan t+t^2;\\ t=1 のとき ### \\frac{dy}{dx} を求めよ。\\]
\`\`\``;
    const cleaned = sanitizeLatex(dirty);

    expect(cleaned).toBe("x=te^t,\\ y=\\arctan t+t^2;\\ t=1 \\frac{dy}{dx}");
    expect(decodeURIComponent(latexPngUrl(dirty))).not.toMatch(/[\u3040-\u30ff\u3400-\u9fff#]/);
  });

  it("renders each solution step as a separate equation image", () => {
    const problem: IntegralProblem = {
      id: "test",
      kind: "integral",
      title: "置換積分",
      problem: "次の積分を求めよ。",
      problemLatex: "\\int 2x\\cos(x^2)\\,dx",
      hint: "置換する。",
      solutionSteps: [
        { explanation: "置換する。", latex: "u=x^2" },
        { explanation: "積分する。", latex: "\\int\\cos u\\,du=\\sin u+C" },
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
      createdAt: "2026-07-14T00:00:00.000Z",
    };

    const message = solutionMessage(problem);
    expect(message.embeds).toHaveLength(4);
    const firstStep = message.embeds[1];
    expect(firstStep && "image" in firstStep ? firstStep.image.url : "").toContain(
      "latex.codecogs.com",
    );

    const problemMessage = problemSetMessage([problem]);
    expect(problemMessage.components[0]?.components).toHaveLength(1);
    expect(problemMessage.components[0]?.components[0]?.custom_id).toBe("calculus:submit:test");
    expect(problemMessage.embeds[0]?.fields).toContainEqual({
      name: "回答の入力形式",
      value: expect.stringContaining("原始関数 + C"),
      inline: false,
    });
    const modal = answerModal(problem);
    expect(modal.type).toBe(9);
    expect(modal.data.components[0]?.components[0]?.placeholder).toBe("原始関数 + C");
  });

  it("shows an answer example suitable for each grading mode", () => {
    const baseProblem: IntegralProblem = {
      id: "example",
      kind: "derivative",
      title: "導関数",
      problem: "次を微分せよ。",
      problemLatex: "x^3+x^2",
      hint: "項別に微分する。",
      answer: "3x²+2x",
      difficulty: 1,
      createdAt: "2026-07-14T00:00:00.000Z",
    };

    expect(
      answerFormatExample({
        ...baseProblem,
        grading: {
          mode: "expression",
          variable: "x",
          referenceExpression: "3*x^2+2*x",
          integrandExpression: "x^3+x^2",
        },
      }),
    ).toContain("係数*x^指数");

    expect(
      answerFormatExample({
        ...baseProblem,
        kind: "integral",
        grading: {
          mode: "value",
          variable: "x",
          referenceExpression: "pi/4",
          integrandExpression: "1/(1+x^2)",
        },
      }),
    ).toContain("分子*pi/分母");
  });
});

describe("difficultyDisplay", () => {
  it("labels difficulty four as death level", () => {
    expect(difficultyDisplay(4)).toBe("★★★★｜💀 デスレベル");
  });

  it("keeps the regular star display for other difficulties", () => {
    expect(difficultyDisplay(3)).toBe("★★★");
    expect(difficultyDisplay(5)).toBe("★★★★★");
  });
});
