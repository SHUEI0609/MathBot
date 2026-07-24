import type { IntegralProblem } from "./types";

const DISCORD_API = "https://discord.com/api/v10";

export async function getGuildMemberDisplayName(
  guildId: string,
  userId: string,
  botToken: string,
): Promise<string> {
  const fallback = `ユーザー${userId.slice(-4)}`;
  try {
    const response = await fetch(`${DISCORD_API}/guilds/${guildId}/members/${userId}`, {
      signal: AbortSignal.timeout(1_500),
      headers: { Authorization: `Bot ${botToken}` },
    });
    if (!response.ok) {
      console.warn(
        JSON.stringify({
          message: "Discord ranking display name lookup failed",
          guildId,
          userId,
          status: response.status,
        }),
      );
      return fallback;
    }

    const member: unknown = await response.json();
    if (!member || typeof member !== "object") return fallback;
    const record = member as Record<string, unknown>;
    const user =
      record.user && typeof record.user === "object"
        ? (record.user as Record<string, unknown>)
        : undefined;
    const displayName =
      (typeof record.nick === "string" && record.nick) ||
      (typeof user?.global_name === "string" && user.global_name) ||
      (typeof user?.username === "string" && user.username) ||
      fallback;
    return escapeDiscordText(displayName);
  } catch (error) {
    console.warn(
      JSON.stringify({
        message: "Discord ranking display name lookup errored",
        guildId,
        userId,
        error: error instanceof Error ? error.message : String(error),
      }),
    );
    return fallback;
  }
}

function escapeDiscordText(value: string): string {
  return value.replace(/[\r\n]+/g, " ").replace(/([\\`*_~|>])/g, "\\$1").slice(0, 80);
}

export function problemMessage(problem: IntegralProblem) {
  return problemSetMessage([problem]);
}

export function answerFormatExample(problem: IntegralProblem): string {
  switch (problem.grading?.mode) {
    case "antiderivative":
      return "形式: `原始関数 + C`\n積分定数を忘れず、掛け算は `*`、累乗は `^`、πは `pi` と入力します。";
    case "value":
      return "形式: `整数`、`分子/分母`、または `分子*pi/分母`\n掛け算は `*`、累乗は `^`、πは `pi` と入力します。";
    case "expression":
    default:
      return "形式: `係数*x^指数`\n掛け算は `*`、累乗は `^`、πは `pi` と入力します。";
  }
}

export function difficultyDisplay(difficulty: IntegralProblem["difficulty"]): string {
  const stars = "★".repeat(difficulty);
  return difficulty === 4 ? `${stars}｜💀 デスレベル` : stars;
}

export function solutionButtonComponents(problem: IntegralProblem) {
  return [
    {
      type: 1,
      components: [
        {
          type: 2,
          style: 1,
          label: "解説を見る",
          custom_id: `integral:explain:${problem.id}`,
          emoji: { name: "💡" },
        },
      ],
    },
  ];
}

export function problemSetMessage(problems: IntegralProblem[]) {
  return {
    embeds: problems.map((problem) => ({
        title: `${problem.kind === "derivative" ? "📗 微分" : "📘 積分"}｜${problem.title}`,
        description: problem.problem,
        color: problem.kind === "derivative" ? 0x57f287 : 0x5865f2,
        fields: [
          { name: "難易度", value: difficultyDisplay(problem.difficulty), inline: true },
          { name: "ヒント", value: problem.hint, inline: false },
          ...(problem.grading
            ? [{ name: "回答の入力形式", value: answerFormatExample(problem), inline: false }]
            : []),
        ],
        image: { url: latexPngUrl(problem.problemLatex) },
        footer: { text: "回答を提出すると、自分だけに解説ボタンが表示されます" },
        timestamp: problem.createdAt,
      })),
    components: [
      {
        type: 1,
        components: problems.map((problem) => ({
          type: 2,
          style: problem.grading ? 3 : 1,
          label: problem.grading
            ? `${problem.kind === "derivative" ? "微分" : "積分"}の回答を提出`
            : `${problem.kind === "derivative" ? "微分" : "積分"}の解説を見る`,
          custom_id: problem.grading
            ? `calculus:submit:${problem.id}`
            : `integral:explain:${problem.id}`,
          emoji: { name: problem.grading ? "📝" : "💡" },
        })),
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

export function answerModal(problem: IntegralProblem) {
  const placeholder =
    problem.grading?.mode === "antiderivative"
      ? "原始関数 + C"
      : problem.grading?.mode === "value"
        ? "分子/分母 または 分子*pi/分母"
        : "係数*x^指数";

  return {
    type: 9,
    data: {
      custom_id: `calculus:answer:${problem.id}`,
      title: `${problem.kind === "derivative" ? "微分" : "積分"}｜回答を提出`,
      components: [
        {
          type: 1,
          components: [
            {
              type: 4,
              custom_id: "answer",
              label: "回答を数式で入力",
              style: 1,
              min_length: 1,
              max_length: 300,
              required: true,
              placeholder,
            },
          ],
        },
      ],
    },
  };
}

export function latexPngUrl(latex: string): string {
  const equation = `\\dpi{180} \\bg_white \\large \\displaystyle ${sanitizeLatex(latex)}`;
  return `https://latex.codecogs.com/png.image?${encodeURIComponent(equation)}`;
}

export function sanitizeLatex(latex: string): string {
  const cleaned = latex
    .replace(/```(?:latex|tex)?/gi, "")
    .replace(/```/g, "")
    .replaceAll("\\[", "")
    .replaceAll("\\]", "")
    .replaceAll("\\(", "")
    .replaceAll("\\)", "")
    .replace(/\$/g, "")
    .replace(/#+/g, "")
    .replace(/[\u3040-\u30ff\u3400-\u9fff]/g, "")
    .replace(/[、。・「」『』【】〈〉《》〔〕〜：；！？]/g, "")
    .replace(/\\(?:text|mathrm|operatorname)\s*\{\s*\}/g, "")
    .replace(/\s+/g, " ")
    .trim();

  return cleaned || "\\mathrm{See\\ problem\\ statement}";
}

export function solutionMessage(problem: IntegralProblem) {
  if (problem.solutionSteps && problem.solutionSteps.length > 0 && problem.answerLatex) {
    return {
      flags: 64,
      embeds: [
        {
          title: `💡 ${problem.title} の解説`,
          description: "完成した解法を手順ごとに示します。",
          color: 0x57f287,
        },
        ...problem.solutionSteps.map((step, index) => ({
          title: `手順 ${index + 1}`,
          description: step.explanation.slice(0, 1000),
          color: 0x57f287,
          image: { url: latexPngUrl(step.latex) },
        })),
        {
          title: "答え",
          description: problem.answer.slice(0, 1000),
          color: 0xfee75c,
          image: { url: latexPngUrl(problem.answerLatex) },
        },
      ],
      allowed_mentions: { parse: [] },
    };
  }

  return {
    flags: 64,
    embeds: [
      {
        title: `💡 ${problem.title} の解説`,
        description: (problem.solution ?? "この問題は旧形式のため、解説を再生成してください。").slice(
          0,
          4000,
        ),
        color: 0x57f287,
        fields: [{ name: "答え", value: problem.answer.slice(0, 1024) }],
      },
    ],
    allowed_mentions: { parse: [] },
  };
}

export async function postChannelMessage(
  channelId: string,
  botToken: string,
  payload: ReturnType<typeof problemSetMessage>,
): Promise<void> {
  await discordRequest(`${DISCORD_API}/channels/${channelId}/messages`, botToken, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function postChannelTextMessage(
  channelId: string,
  botToken: string,
  content: string,
): Promise<void> {
  await discordRequest(`${DISCORD_API}/channels/${channelId}/messages`, botToken, {
    method: "POST",
    body: JSON.stringify({ content, allowed_mentions: { parse: [] } }),
  });
}

export async function editInteractionResponse(
  applicationId: string,
  interactionToken: string,
  payload: ReturnType<typeof problemSetMessage> | { content: string; components?: [] },
): Promise<void> {
  await discordRequest(
    `${DISCORD_API}/webhooks/${applicationId}/${interactionToken}/messages/@original`,
    undefined,
    { method: "PATCH", body: JSON.stringify(payload) },
  );
}

async function discordRequest(
  url: string,
  botToken: string | undefined,
  init: RequestInit,
): Promise<void> {
  const response = await fetch(url, {
    ...init,
    signal: AbortSignal.timeout(30_000),
    headers: {
      "Content-Type": "application/json",
      ...(botToken ? { Authorization: `Bot ${botToken}` } : {}),
    },
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 500);
    throw new Error(`Discord API error (${response.status}): ${detail}`);
  }
}
