CREATE TABLE IF NOT EXISTS skilltools_oauth_states (
  state_hash bytea PRIMARY KEY CHECK(octet_length(state_hash)=32),
  browser_hash bytea NOT NULL CHECK(octet_length(browser_hash)=32),
  provider text NOT NULL CHECK(provider IN ('google','github')),
  expires_at timestamptz NOT NULL
);
CREATE INDEX IF NOT EXISTS skilltools_oauth_states_expiry ON skilltools_oauth_states(expires_at);

CREATE TABLE IF NOT EXISTS skilltools_oauth_identities (
  provider text NOT NULL CHECK(provider IN ('google','github')),
  subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 255),
  user_id uuid NOT NULL REFERENCES skilltools_users(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(provider,subject),
  UNIQUE(user_id,provider)
);
