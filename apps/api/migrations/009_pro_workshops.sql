CREATE TABLE IF NOT EXISTS skilltools_pro_workshop_progress (
  user_id uuid NOT NULL REFERENCES skilltools_users ON DELETE CASCADE,
  workshop_id text NOT NULL CHECK (length(workshop_id) BETWEEN 1 AND 90),
  task_id text NOT NULL CHECK (length(task_id) BETWEEN 1 AND 90),
  completed_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, task_id)
);
CREATE INDEX IF NOT EXISTS skilltools_pro_workshop_progress_group
  ON skilltools_pro_workshop_progress(user_id,workshop_id);
