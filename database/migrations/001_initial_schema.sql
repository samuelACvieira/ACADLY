CREATE TABLE users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  email text NOT NULL UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE disciplines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id),
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT disciplines_user_id_id_unique UNIQUE (user_id, id)
);

CREATE TABLE activities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id),
  discipline_id uuid,
  title text NOT NULL,
  description text,
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT activities_user_discipline_fk
    FOREIGN KEY (user_id, discipline_id)
    REFERENCES disciplines (user_id, id)
);

CREATE TABLE study_plans (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id),
  title text NOT NULL,
  week_start timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT study_plans_user_id_id_unique UNIQUE (user_id, id)
);

CREATE TABLE study_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id),
  study_plan_id uuid,
  discipline_id uuid,
  planned_start_at timestamptz,
  planned_end_at timestamptz,
  actual_start_at timestamptz,
  actual_end_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT study_sessions_user_plan_fk
    FOREIGN KEY (user_id, study_plan_id)
    REFERENCES study_plans (user_id, id),
  CONSTRAINT study_sessions_user_discipline_fk
    FOREIGN KEY (user_id, discipline_id)
    REFERENCES disciplines (user_id, id),
  CONSTRAINT study_sessions_planned_interval_check
    CHECK (
      (planned_start_at IS NULL) = (planned_end_at IS NULL)
      AND (planned_end_at IS NULL OR planned_end_at > planned_start_at)
    ),
  CONSTRAINT study_sessions_actual_interval_check
    CHECK (
      (actual_start_at IS NOT NULL OR actual_end_at IS NULL)
      AND (actual_end_at IS NULL OR actual_end_at >= actual_start_at)
    ),
  CONSTRAINT study_sessions_has_schedule_or_start_check
    CHECK (planned_start_at IS NOT NULL OR actual_start_at IS NOT NULL)
);

CREATE TABLE notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES users (id),
  title text NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);

CREATE TABLE notification_settings (
  user_id uuid PRIMARY KEY REFERENCES users (id),
  preferences jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX disciplines_user_name_idx
  ON disciplines (user_id, name);
CREATE INDEX activities_user_discipline_idx
  ON activities (user_id, discipline_id);
CREATE INDEX activities_user_due_at_idx
  ON activities (user_id, due_at);
CREATE INDEX study_plans_user_week_start_idx
  ON study_plans (user_id, week_start);
CREATE INDEX study_sessions_user_plan_idx
  ON study_sessions (user_id, study_plan_id);
CREATE INDEX study_sessions_user_discipline_idx
  ON study_sessions (user_id, discipline_id);
CREATE INDEX study_sessions_user_planned_start_idx
  ON study_sessions (user_id, planned_start_at);
CREATE INDEX notifications_user_created_at_idx
  ON notifications (user_id, created_at DESC);
CREATE INDEX notifications_user_unread_idx
  ON notifications (user_id, created_at DESC)
  WHERE read_at IS NULL;
