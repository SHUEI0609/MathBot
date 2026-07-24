import { env } from "cloudflare:test";
import { beforeAll, describe, expect, it } from "vitest";
import {
  getScoreSummary,
  getServerRanking,
  getSubmissionHistory,
  hasSubmittedProblem,
  recordSubmission,
  scoreFor,
} from "../src/score";
import type { IntegralProblem } from "../src/types";

beforeAll(async () => {
  await env.SCORE_DB.exec(`
    CREATE TABLE IF NOT EXISTS submissions (id TEXT PRIMARY KEY, guild_id TEXT NOT NULL, user_id TEXT NOT NULL, problem_id TEXT NOT NULL, problem_title TEXT NOT NULL, problem_kind TEXT NOT NULL, answer TEXT NOT NULL, is_correct INTEGER NOT NULL, score INTEGER NOT NULL, attempt_number INTEGER NOT NULL, created_at TEXT NOT NULL);
    CREATE UNIQUE INDEX IF NOT EXISTS submissions_guild_user_problem_attempt ON submissions(guild_id, user_id, problem_id, attempt_number);
  `);
});

describe("scoreFor", () => {
  it("awards full score on the first correct attempt", () => {
    expect(scoreFor(3, 1)).toBe(300);
  });

  it("reduces score gently after incorrect attempts", () => {
    expect(scoreFor(3, 2)).toBe(270);
    expect(scoreFor(3, 3)).toBe(240);
    expect(scoreFor(3, 5)).toBe(240);
  });
});

describe("submission persistence", () => {
  it("stores attempts and awards points only when first solved", async () => {
    const problem: IntegralProblem = {
      id: "score-problem",
      kind: "derivative",
      title: "スコアテスト",
      problem: "微分せよ。",
      problemLatex: "x^2",
      hint: "べき乗則",
      answer: "2x",
      answerLatex: "2x",
      grading: {
        mode: "expression",
        variable: "x",
        referenceExpression: "2*x",
        integrandExpression: "",
      },
      difficulty: 3,
      createdAt: "2026-07-18T00:00:00.000Z",
    };

    const wrong = await recordSubmission(env.SCORE_DB, "user-1", "guild-1", problem, "x", false);
    const correct = await recordSubmission(env.SCORE_DB, "user-1", "guild-1", problem, "2*x", true);
    const repeated = await recordSubmission(env.SCORE_DB, "user-1", "guild-1", problem, "2*x", true);
    const summary = await getScoreSummary(env.SCORE_DB, "user-1", "guild-1");
    const history = await getSubmissionHistory(env.SCORE_DB, "user-1", "guild-1");

    expect(wrong.score).toBe(0);
    expect(correct.score).toBe(270);
    expect(repeated.score).toBe(0);
    expect(repeated.alreadySolved).toBe(true);
    expect(summary).toEqual({ totalScore: 270, solvedProblems: 1, totalAttempts: 3 });
    expect(history).toHaveLength(3);
    expect(await hasSubmittedProblem(env.SCORE_DB, "guild-1", "user-1", problem.id)).toBe(true);
    expect(await hasSubmittedProblem(env.SCORE_DB, "guild-2", "user-1", problem.id)).toBe(false);

    await recordSubmission(env.SCORE_DB, "user-2", "guild-1", problem, "2*x", true);
    const ranking = await getServerRanking(env.SCORE_DB, "guild-1");
    expect(ranking.map(({ userId, totalScore }) => ({ userId, totalScore }))).toEqual([
      { userId: "user-2", totalScore: 300 },
      { userId: "user-1", totalScore: 270 },
    ]);
  });
});
