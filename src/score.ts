import type { IntegralProblem } from "./types";

export type SubmissionResult = {
  attemptNumber: number;
  correct: boolean;
  score: number;
  totalScore: number;
  alreadySolved: boolean;
};

export type ScoreSummary = {
  totalScore: number;
  solvedProblems: number;
  totalAttempts: number;
};

export type HistoryEntry = {
  problemTitle: string;
  problemKind: "derivative" | "integral";
  isCorrect: number;
  score: number;
  attemptNumber: number;
  createdAt: string;
};

export type RankingEntry = {
  userId: string;
  totalScore: number;
  solvedProblems: number;
  totalAttempts: number;
};

export async function recordSubmission(
  db: D1Database,
  userId: string,
  guildId: string,
  problem: IntegralProblem,
  answer: string,
  correct: boolean,
): Promise<SubmissionResult> {
  const previous = await db
    .prepare(
      `SELECT COUNT(*) AS attempts, MAX(is_correct) AS solved
       FROM submissions WHERE guild_id = ? AND user_id = ? AND problem_id = ?`,
    )
    .bind(guildId, userId, problem.id)
    .first<{ attempts: number; solved: number | null }>();

  const attemptNumber = Number(previous?.attempts ?? 0) + 1;
  const alreadySolved = Number(previous?.solved ?? 0) === 1;
  const score = correct && !alreadySolved ? scoreFor(problem.difficulty, attemptNumber) : 0;

  await db
    .prepare(
      `INSERT INTO submissions
       (id, guild_id, user_id, problem_id, problem_title, problem_kind, answer, is_correct, score, attempt_number, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .bind(
      crypto.randomUUID(),
      guildId,
      userId,
      problem.id,
      problem.title,
      problem.kind,
      answer,
      correct ? 1 : 0,
      score,
      attemptNumber,
      new Date().toISOString(),
    )
    .run();

  const summary = await getScoreSummary(db, userId, guildId);
  return { attemptNumber, correct, score, totalScore: summary.totalScore, alreadySolved };
}

export async function getScoreSummary(
  db: D1Database,
  userId: string,
  guildId: string,
): Promise<ScoreSummary> {
  const row = await db
    .prepare(
      `SELECT
         COALESCE(SUM(score), 0) AS totalScore,
         COUNT(DISTINCT CASE WHEN is_correct = 1 THEN problem_id END) AS solvedProblems,
         COUNT(*) AS totalAttempts
       FROM submissions WHERE guild_id = ? AND user_id = ?`,
    )
    .bind(guildId, userId)
    .first<{ totalScore: number; solvedProblems: number; totalAttempts: number }>();

  return {
    totalScore: Number(row?.totalScore ?? 0),
    solvedProblems: Number(row?.solvedProblems ?? 0),
    totalAttempts: Number(row?.totalAttempts ?? 0),
  };
}

export async function getSubmissionHistory(
  db: D1Database,
  userId: string,
  guildId: string,
  limit = 5,
): Promise<HistoryEntry[]> {
  const result = await db
    .prepare(
      `SELECT
         problem_title AS problemTitle,
         problem_kind AS problemKind,
         is_correct AS isCorrect,
         score,
         attempt_number AS attemptNumber,
         created_at AS createdAt
       FROM submissions
       WHERE guild_id = ? AND user_id = ?
       ORDER BY created_at DESC
       LIMIT ?`,
    )
    .bind(guildId, userId, limit)
    .all<HistoryEntry>();
  return result.results;
}

export async function getServerRanking(
  db: D1Database,
  guildId: string,
  limit = 10,
): Promise<RankingEntry[]> {
  const result = await db
    .prepare(
      `SELECT
         user_id AS userId,
         COALESCE(SUM(score), 0) AS totalScore,
         COUNT(DISTINCT CASE WHEN is_correct = 1 THEN problem_id END) AS solvedProblems,
         COUNT(*) AS totalAttempts
       FROM submissions
       WHERE guild_id = ?
       GROUP BY user_id
       ORDER BY totalScore DESC, solvedProblems DESC, totalAttempts ASC, userId ASC
       LIMIT ?`,
    )
    .bind(guildId, limit)
    .all<RankingEntry>();
  return result.results.map((entry) => ({
    userId: entry.userId,
    totalScore: Number(entry.totalScore),
    solvedProblems: Number(entry.solvedProblems),
    totalAttempts: Number(entry.totalAttempts),
  }));
}

export async function hasSubmittedProblem(
  db: D1Database,
  guildId: string,
  userId: string,
  problemId: string,
): Promise<boolean> {
  const row = await db
    .prepare(
      `SELECT 1 AS submitted FROM submissions
       WHERE guild_id = ? AND user_id = ? AND problem_id = ? LIMIT 1`,
    )
    .bind(guildId, userId, problemId)
    .first<{ submitted: number }>();
  return row?.submitted === 1;
}

export function scoreFor(difficulty: number, attemptNumber: number): number {
  const multiplier = attemptNumber <= 1 ? 1 : attemptNumber === 2 ? 0.9 : 0.8;
  return Math.round(difficulty * 100 * multiplier);
}
