CREATE TABLE IF NOT EXISTS submissions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL,
  problem_id TEXT NOT NULL,
  problem_title TEXT NOT NULL,
  problem_kind TEXT NOT NULL CHECK (problem_kind IN ('derivative', 'integral')),
  answer TEXT NOT NULL,
  is_correct INTEGER NOT NULL CHECK (is_correct IN (0, 1)),
  score INTEGER NOT NULL DEFAULT 0,
  attempt_number INTEGER NOT NULL,
  created_at TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS submissions_user_problem_attempt
  ON submissions(user_id, problem_id, attempt_number);

CREATE INDEX IF NOT EXISTS submissions_user_created
  ON submissions(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS submissions_user_problem
  ON submissions(user_id, problem_id);
