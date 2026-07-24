import { verifyKey } from "discord-interactions";
import {
  answerModal,
  editInteractionResponse,
  getGuildMemberDisplayName,
  postChannelMessage,
  postChannelTextMessage,
  problemSetMessage,
  solutionButtonComponents,
  solutionMessage,
} from "./discord";
import { gradeAnswer, InvalidAnswerError, validateProblemGrading } from "./grading";
import { generateCalculusProblem, isPortalAiTokenUnavailableError } from "./portalai";
import {
  getScoreSummary,
  getServerRanking,
  getSubmissionHistory,
  hasSubmittedProblem,
  recordSubmission,
} from "./score";
import type { CalculusProblemKind, DiscordInteraction, IntegralProblem } from "./types";

const PROBLEM_TTL_SECONDS = 60 * 60 * 24 * 90;
const EXPLAIN_PREFIX = "integral:explain:";
const SUBMIT_PREFIX = "calculus:submit:";
const ANSWER_PREFIX = "calculus:answer:";
const API_TOKEN_UNAVAILABLE_MESSAGE =
  "⚠️ エラー：APIトークンがなくなりました。問題を生成できません。管理者がPortalAI APIキーまたは利用残高を更新してください。";
const TOKEN_ALERT_TTL_SECONDS = 60 * 60 * 24;

interface InteractionProblemJob {
  jobType?: "interaction";
  applicationId: string;
  interactionToken: string;
  kinds?: CalculusProblemKind[];
}

interface DailyProblemJob {
  jobType: "daily";
  date: string;
}

type ProblemJob = InteractionProblemJob | DailyProblemJob;

export default {
  async fetch(request, env, ctx): Promise<Response> {
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/health") {
      return Response.json({ ok: true });
    }
    if (request.method !== "POST" || url.pathname !== "/interactions") {
      return new Response("Not Found", { status: 404 });
    }

    const signature = request.headers.get("X-Signature-Ed25519");
    const timestamp = request.headers.get("X-Signature-Timestamp");
    const rawBody = await request.text();
    if (
      !signature ||
      !timestamp ||
      !(await verifyKey(rawBody, signature, timestamp, env.DISCORD_PUBLIC_KEY))
    ) {
      return new Response("Invalid request signature", { status: 401 });
    }

    let interaction: DiscordInteraction;
    try {
      interaction = JSON.parse(rawBody) as DiscordInteraction;
    } catch {
      return Response.json({ error: "Invalid JSON" }, { status: 400 });
    }

    if (interaction.type === 1) return Response.json({ type: 1 });

    if (interaction.type === 3 && interaction.data?.custom_id?.startsWith(EXPLAIN_PREFIX)) {
      const id = interaction.data.custom_id.slice(EXPLAIN_PREFIX.length);
      const problem = await env.INTEGRAL_STORE.get<IntegralProblem>(`problem:${id}`, "json");
      if (!problem) {
        return interactionMessage("この問題の解説は保存期限を過ぎました。", true);
      }
      const userId = interactionUserId(interaction);
      const guildId = interaction.guild_id;
      if (
        !userId ||
        !guildId ||
        !(await hasSubmittedProblem(env.SCORE_DB, guildId, userId, problem.id))
      ) {
        return interactionMessage("先に回答を提出すると解説を閲覧できます。", true);
      }
      return Response.json({ type: 4, data: solutionMessage(problem) });
    }

    if (interaction.type === 3 && interaction.data?.custom_id?.startsWith(SUBMIT_PREFIX)) {
      const id = interaction.data.custom_id.slice(SUBMIT_PREFIX.length);
      const problem = await env.INTEGRAL_STORE.get<IntegralProblem>(`problem:${id}`, "json");
      if (!problem?.grading) {
        return interactionMessage("この問題は旧形式のため、自動採点に対応していません。", true);
      }
      return Response.json(answerModal(problem));
    }

    if (interaction.type === 5 && interaction.data?.custom_id?.startsWith(ANSWER_PREFIX)) {
      return handleAnswerSubmission(interaction, env);
    }

    if (interaction.type === 2) {
      if (interaction.data?.name === "score") return handleScoreCommand(interaction, env);
      if (interaction.data?.name === "history") return handleHistoryCommand(interaction, env);
      if (interaction.data?.name === "ranking") return handleRankingCommand(interaction, env);

      const kinds = commandKinds(interaction.data?.name);
      if (!kinds) return interactionMessage("未対応の操作です。", true);

      await env.PROBLEM_QUEUE.send({
        jobType: "interaction",
        applicationId: interaction.application_id,
        interactionToken: interaction.token,
        kinds,
      });
      return Response.json({ type: 5 });
    }

    return interactionMessage("未対応の操作です。", true);
  },

  async scheduled(controller, env): Promise<void> {
    const date = jstDate(new Date(controller.scheduledTime));
    const alreadySent = await env.INTEGRAL_STORE.get(`sent:${date}`);
    if (alreadySent) {
      console.log(JSON.stringify({ message: "daily problem already sent", date }));
      return;
    }

    await env.PROBLEM_QUEUE.send({ jobType: "daily", date });
    console.log(JSON.stringify({ message: "daily calculus job queued", date }));
  },

  async queue(batch: MessageBatch<ProblemJob>, env): Promise<void> {
    for (const message of batch.messages) {
      if (message.body.jobType === "daily") {
        await createAndPostDaily(message.body.date, env);
      } else {
        await createAndEditSlashCommand(message.body, env);
      }
      message.ack();
    }
  },
} satisfies ExportedHandler<Env, ProblemJob>;

async function handleAnswerSubmission(interaction: DiscordInteraction, env: Env): Promise<Response> {
  const userId = interactionUserId(interaction);
  const guildId = interaction.guild_id;
  const problemId = interaction.data?.custom_id?.slice(ANSWER_PREFIX.length);
  const answer = modalAnswer(interaction);
  if (!userId || !guildId || !problemId || !answer) {
    return interactionMessage("回答を受け取れませんでした。もう一度お試しください。", true);
  }

  const problem = await env.INTEGRAL_STORE.get<IntegralProblem>(`problem:${problemId}`, "json");
  if (!problem) return interactionMessage("この問題の保存期限が切れています。", true);

  try {
    const graded = gradeAnswer(problem, answer);
    const submission = await recordSubmission(
      env.SCORE_DB,
      userId,
      guildId,
      problem,
      graded.normalizedAnswer,
      graded.correct,
    );
    if (!submission.correct) {
      return interactionMessage(
        `❌ 不正解です。\n試行回数: ${submission.attemptNumber}回\n\n表記を確認して、もう一度提出できます。`,
        true,
        solutionButtonComponents(problem),
      );
    }
    if (submission.alreadySolved) {
      return interactionMessage(
        `✅ 正解です！\nこの問題は正解済みのため追加点はありません。\n合計スコア: ${submission.totalScore}点`,
        true,
        solutionButtonComponents(problem),
      );
    }
    return interactionMessage(
      `✅ 正解です！\n+${submission.score}点\n試行回数: ${submission.attemptNumber}回\n合計スコア: ${submission.totalScore}点`,
      true,
      solutionButtonComponents(problem),
    );
  } catch (error) {
    if (error instanceof InvalidAnswerError) {
      return interactionMessage(`⚠️ ${error.message}`, true);
    }
    console.error(JSON.stringify({ message: "answer submission failed", error: errorMessage(error) }));
    return interactionMessage("採点処理に失敗しました。しばらくしてから再度お試しください。", true);
  }
}

async function handleScoreCommand(interaction: DiscordInteraction, env: Env): Promise<Response> {
  const userId = interactionUserId(interaction);
  const guildId = interaction.guild_id;
  if (!userId || !guildId) return interactionMessage("このコマンドはサーバー内で使用してください。", true);
  const score = await getScoreSummary(env.SCORE_DB, userId, guildId);
  return interactionMessage(
    `🏅 あなたのスコア\n合計: ${score.totalScore}点\n正解した問題: ${score.solvedProblems}問\n提出回数: ${score.totalAttempts}回`,
    true,
  );
}

async function handleHistoryCommand(interaction: DiscordInteraction, env: Env): Promise<Response> {
  const userId = interactionUserId(interaction);
  const guildId = interaction.guild_id;
  if (!userId || !guildId) return interactionMessage("このコマンドはサーバー内で使用してください。", true);
  const history = await getSubmissionHistory(env.SCORE_DB, userId, guildId);
  if (history.length === 0) return interactionMessage("まだ提出履歴がありません。", true);
  const lines = history.map(
    (entry) =>
      `${entry.isCorrect ? "✅" : "❌"} ${entry.problemKind === "derivative" ? "微分" : "積分"}｜${entry.problemTitle}（${entry.attemptNumber}回目、+${entry.score}点）`,
  );
  return interactionMessage(`📚 最近の提出\n${lines.join("\n")}`, true);
}

async function handleRankingCommand(interaction: DiscordInteraction, env: Env): Promise<Response> {
  const guildId = interaction.guild_id;
  if (!guildId) return interactionMessage("このコマンドはサーバー内で使用してください。", true);
  const ranking = await getServerRanking(env.SCORE_DB, guildId);
  if (ranking.length === 0) return interactionMessage("このサーバーにはまだ提出記録がありません。", true);
  const displayNames = await Promise.all(
    ranking.map((entry) =>
      getGuildMemberDisplayName(guildId, entry.userId, env.DISCORD_BOT_TOKEN),
    ),
  );
  const medals = ["🥇", "🥈", "🥉"];
  const lines = ranking.map(
    (entry, index) =>
      `${medals[index] ?? `${index + 1}.`} ${displayNames[index] ?? `ユーザー${entry.userId.slice(-4)}`} — ${entry.totalScore}点（正解${entry.solvedProblems}問）`,
  );
  return interactionMessage(`🏆 サーバー内ランキング\n${lines.join("\n")}`, false);
}

function interactionUserId(interaction: DiscordInteraction): string | undefined {
  return interaction.member?.user?.id ?? interaction.user?.id;
}

function modalAnswer(interaction: DiscordInteraction): string | undefined {
  for (const row of interaction.data?.components ?? []) {
    for (const component of row.components ?? []) {
      if (component.custom_id === "answer") return component.value;
    }
  }
  return undefined;
}

async function createAndEditSlashCommand(
  job: InteractionProblemJob,
  env: Env,
): Promise<void> {
  const kinds: CalculusProblemKind[] = job.kinds?.length
    ? job.kinds
    : ["derivative", "integral"];
  try {
    await editInteractionResponse(job.applicationId, job.interactionToken, {
      content: generationStatus(kinds),
      components: [],
    });
    const problems = await createAndStoreProblems(env, kinds);
    await editInteractionResponse(
      job.applicationId,
      job.interactionToken,
      problemSetMessage(problems),
    );
  } catch (error) {
    console.error(JSON.stringify({ message: "slash command failed", error: errorMessage(error) }));
    await editInteractionResponse(job.applicationId, job.interactionToken, {
      content: isPortalAiTokenUnavailableError(error)
        ? API_TOKEN_UNAVAILABLE_MESSAGE
        : "問題の生成に失敗しました。しばらくしてからもう一度お試しください。",
      components: [],
    });
  }
}

async function createAndPostDaily(date: string, env: Env): Promise<void> {
  const alreadySent = await env.INTEGRAL_STORE.get(`sent:${date}`);
  if (alreadySent) {
    console.log(JSON.stringify({ message: "queued daily problem already sent", date }));
    return;
  }

  let problems: IntegralProblem[];
  try {
    problems = await createAndStoreProblemPair(env);
  } catch (error) {
    if (!isPortalAiTokenUnavailableError(error)) throw error;
    await postDailyTokenAlert(date, env);
    console.error(
      JSON.stringify({
        message: "daily problem generation stopped because API token is unavailable",
        date,
        status: error.status,
      }),
    );
    return;
  }
  await postChannelMessage(
    env.DISCORD_CHANNEL_ID,
    env.DISCORD_BOT_TOKEN,
    problemSetMessage(problems),
  );
  await env.INTEGRAL_STORE.put(`sent:${date}`, JSON.stringify(problems.map(({ id }) => id)), {
    expirationTtl: PROBLEM_TTL_SECONDS,
  });
  console.log(
    JSON.stringify({
      message: "daily calculus problems sent",
      date,
      problemIds: problems.map(({ id }) => id),
    }),
  );
}

async function postDailyTokenAlert(date: string, env: Env): Promise<void> {
  const alertKey = `token-alert:${date}`;
  if (await env.INTEGRAL_STORE.get(alertKey)) return;

  await postChannelTextMessage(
    env.DISCORD_CHANNEL_ID,
    env.DISCORD_BOT_TOKEN,
    API_TOKEN_UNAVAILABLE_MESSAGE,
  );
  await env.INTEGRAL_STORE.put(alertKey, "1", { expirationTtl: TOKEN_ALERT_TTL_SECONDS });
}

async function createAndStoreProblem(
  env: Env,
  kind: CalculusProblemKind,
): Promise<IntegralProblem> {
  const problem = await generateCalculusProblem(
    env.PORTALAI_API_KEY,
    env.PORTALAI_MODEL,
    kind,
  );
  validateProblemGrading(problem);
  await env.INTEGRAL_STORE.put(`problem:${problem.id}`, JSON.stringify(problem), {
    expirationTtl: PROBLEM_TTL_SECONDS,
  });
  return problem;
}

async function createAndStoreProblemPair(env: Env): Promise<IntegralProblem[]> {
  return createAndStoreProblems(env, ["derivative", "integral"]);
}

async function createAndStoreProblems(
  env: Env,
  kinds: CalculusProblemKind[],
): Promise<IntegralProblem[]> {
  const problems: IntegralProblem[] = [];
  for (const kind of kinds) {
    problems.push(await createAndStoreProblem(env, kind));
  }
  return problems;
}

export function commandKinds(name: string | undefined): CalculusProblemKind[] | null {
  if (name === "bibun") return ["derivative"];
  if (name === "sekibun") return ["integral"];
  if (name === "problem") return ["derivative", "integral"];
  return null;
}

function generationStatus(kinds: CalculusProblemKind[]): string {
  if (kinds.length === 1 && kinds[0] === "derivative") {
    return "GPT-5で微分問題を生成し、別工程で検算しています（通常1〜3分）。";
  }
  if (kinds.length === 1 && kinds[0] === "integral") {
    return "GPT-5で積分問題を生成し、別工程で検算しています（通常1〜3分）。";
  }
  return "GPT-5で微分1問と積分1問を生成し、別工程で検算しています（通常2〜6分）。";
}

function interactionMessage(
  content: string,
  ephemeral: boolean,
  components: ReturnType<typeof solutionButtonComponents> = [],
): Response {
  return Response.json({
    type: 4,
    data: { content, components, flags: ephemeral ? 64 : 0, allowed_mentions: { parse: [] } },
  });
}

export function jstDate(date: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Tokyo",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(date);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
