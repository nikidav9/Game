CREATE TABLE IF NOT EXISTS skilltools_learning_progress (
  user_id uuid NOT NULL REFERENCES skilltools_users ON DELETE CASCADE,
  skill_id text NOT NULL CHECK (length(skill_id) BETWEEN 1 AND 70),
  model jsonb NOT NULL CHECK (jsonb_typeof(model) = 'object'),
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, skill_id)
);
CREATE TABLE IF NOT EXISTS skilltools_learning_attempts (
  user_id uuid NOT NULL REFERENCES skilltools_users ON DELETE CASCADE,
  idempotency_key text NOT NULL CHECK (length(idempotency_key) BETWEEN 8 AND 128),
  input_hash text NOT NULL CHECK (length(input_hash) = 64),
  task_id text NOT NULL CHECK (length(task_id) BETWEEN 1 AND 90),
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, idempotency_key)
);
CREATE INDEX IF NOT EXISTS skilltools_learning_attempt_user_date ON skilltools_learning_attempts(user_id, created_at DESC);
CREATE TABLE IF NOT EXISTS skilltools_entitlements (
  user_id uuid NOT NULL REFERENCES skilltools_users ON DELETE CASCADE,
  resource text NOT NULL CHECK (resource IN ('pro-preview')),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (user_id, resource)
);
CREATE TABLE IF NOT EXISTS skilltools_public_portfolios (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES skilltools_users ON DELETE CASCADE,
  slug text NOT NULL UNIQUE CHECK (slug ~ '^[A-Za-z0-9_-]{32}$'),
  data jsonb NOT NULL CHECK (jsonb_typeof(data) = 'object'),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS skilltools_portfolio_owner ON skilltools_public_portfolios(user_id,created_at DESC);
CREATE TABLE IF NOT EXISTS skilltools_activity_days (
  user_id uuid NOT NULL REFERENCES skilltools_users ON DELETE CASCADE,
  active_on date NOT NULL,
  PRIMARY KEY (user_id, active_on)
);
CREATE INDEX IF NOT EXISTS skilltools_activity_days_date ON skilltools_activity_days(active_on);
