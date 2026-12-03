CREATE TABLE IF NOT EXISTS skilltools_email_changes (
  user_id uuid PRIMARY KEY REFERENCES skilltools_users(id) ON DELETE CASCADE,
  token_hash bytea UNIQUE NOT NULL CHECK(octet_length(token_hash)=32),
  new_email text NOT NULL CHECK(new_email=lower(new_email) AND length(new_email) BETWEEN 3 AND 254),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL CHECK(expires_at>created_at)
);
CREATE INDEX IF NOT EXISTS skilltools_email_changes_expiry ON skilltools_email_changes(expires_at);
