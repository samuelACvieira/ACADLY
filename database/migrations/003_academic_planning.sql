ALTER TABLE activities
  ADD COLUMN activity_type text NOT NULL DEFAULT 'task',
  ADD COLUMN priority text NOT NULL DEFAULT 'medium',
  ADD CONSTRAINT activities_type_check
    CHECK (activity_type IN ('task', 'exam', 'assignment')),
  ADD CONSTRAINT activities_priority_check
    CHECK (priority IN ('low', 'medium', 'high'));

CREATE TABLE study_goals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  period text NOT NULL CHECK (period IN ('daily', 'weekly', 'monthly')),
  target_minutes integer NOT NULL CHECK (target_minutes BETWEEN 15 AND 100800),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT study_goals_user_period_unique UNIQUE (user_id, period)
);

CREATE INDEX study_goals_user_period_idx ON study_goals (user_id, period);
CREATE UNIQUE INDEX study_sessions_one_active_user_idx
  ON study_sessions (user_id)
  WHERE actual_start_at IS NOT NULL AND actual_end_at IS NULL;
