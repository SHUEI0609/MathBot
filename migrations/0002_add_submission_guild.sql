ALTER TABLE submissions ADD COLUMN guild_id TEXT NOT NULL DEFAULT '1516006656226627725';

DROP INDEX IF EXISTS submissions_user_problem_attempt;

CREATE UNIQUE INDEX submissions_guild_user_problem_attempt
  ON submissions(guild_id, user_id, problem_id, attempt_number);

CREATE INDEX submissions_guild_user
  ON submissions(guild_id, user_id);
