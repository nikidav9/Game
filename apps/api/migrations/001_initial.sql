CREATE TABLE IF NOT EXISTS skilltools_users (
  id uuid PRIMARY KEY,
  email text UNIQUE NOT NULL,
  password_hash text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (email = lower(email) AND length(email) BETWEEN 3 AND 254)
);

CREATE TABLE IF NOT EXISTS skilltools_sessions (
  token_hash bytea PRIMARY KEY CHECK(octet_length(token_hash) = 32),
  user_id uuid NOT NULL REFERENCES skilltools_users ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS skilltools_sessions_user ON skilltools_sessions(user_id);
CREATE INDEX IF NOT EXISTS skilltools_sessions_expiry ON skilltools_sessions(expires_at);

CREATE TABLE IF NOT EXISTS skilltools_worlds (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES skilltools_users ON DELETE CASCADE,
  profile jsonb NOT NULL,
  state jsonb NOT NULL,
  version integer NOT NULL DEFAULT 0 CHECK(version >= 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS skilltools_worlds_user_updated ON skilltools_worlds(user_id, updated_at DESC, id);

CREATE TABLE IF NOT EXISTS skilltools_decisions (
  world_id uuid NOT NULL REFERENCES skilltools_worlds ON DELETE CASCADE,
  idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 128),
  expected_version integer NOT NULL,
  input jsonb NOT NULL,
  result jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(world_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS skilltools_decisions_version ON skilltools_decisions(world_id, expected_version);
