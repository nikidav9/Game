CREATE TABLE IF NOT EXISTS skilltools_learning_hints (
  user_id uuid NOT NULL REFERENCES skilltools_users ON DELETE CASCADE,
  task_id text NOT NULL CHECK(length(task_id) BETWEEN 1 AND 90),
  viewed integer NOT NULL DEFAULT 0 CHECK(viewed BETWEEN 0 AND 20),
  total_reveals integer NOT NULL DEFAULT 0 CHECK(total_reveals>=0),
  PRIMARY KEY (user_id,task_id)
);
CREATE TABLE IF NOT EXISTS skilltools_learning_diagnostics (
  user_id uuid NOT NULL REFERENCES skilltools_users ON DELETE CASCADE,
  track text NOT NULL CHECK(track IN ('marketing','python','javascript','sql')),
  result jsonb NOT NULL CHECK(jsonb_typeof(result)='object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id,track)
);
