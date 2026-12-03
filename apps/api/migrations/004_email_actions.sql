ALTER TABLE skilltools_users ADD COLUMN IF NOT EXISTS email_verified_at timestamptz;
CREATE TABLE IF NOT EXISTS skilltools_email_actions (
  token_hash bytea PRIMARY KEY CHECK(octet_length(token_hash)=32),
  user_id uuid NOT NULL REFERENCES skilltools_users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK(purpose IN ('verify','reset')),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL,
  CHECK(expires_at > created_at),
  UNIQUE(user_id,purpose)
);
CREATE INDEX IF NOT EXISTS skilltools_email_actions_expiry ON skilltools_email_actions(expires_at);
