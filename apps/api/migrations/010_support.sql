CREATE TABLE IF NOT EXISTS skilltools_support_cases (
  id uuid PRIMARY KEY,
  owner_id uuid NOT NULL REFERENCES skilltools_users(id) ON DELETE CASCADE,
  subject text NOT NULL CHECK(length(subject) BETWEEN 1 AND 120),
  status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','waiting_user','resolved')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS skilltools_support_owner_updated ON skilltools_support_cases(owner_id,updated_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS skilltools_support_inbox_updated ON skilltools_support_cases(updated_at DESC,id DESC);
CREATE INDEX IF NOT EXISTS skilltools_support_inbox_status ON skilltools_support_cases(status,updated_at DESC,id DESC);

CREATE TABLE IF NOT EXISTS skilltools_support_messages (
  id uuid PRIMARY KEY,
  case_id uuid NOT NULL REFERENCES skilltools_support_cases(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES skilltools_users(id) ON DELETE SET NULL,
  actor_role text NOT NULL CHECK(actor_role IN ('player','support','administrator')),
  body text NOT NULL CHECK(length(body) BETWEEN 1 AND 2000),
  ordinal integer NOT NULL CHECK(ordinal BETWEEN 1 AND 50),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  UNIQUE (case_id,ordinal)
);
CREATE INDEX IF NOT EXISTS skilltools_support_messages_actor ON skilltools_support_messages(actor_id);

CREATE TABLE IF NOT EXISTS skilltools_support_commands (
  actor_id uuid NOT NULL REFERENCES skilltools_users(id) ON DELETE CASCADE,
  idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 8 AND 128),
  operation text NOT NULL,
  input_hash text NOT NULL CHECK(length(input_hash)=64),
  case_id uuid NOT NULL REFERENCES skilltools_support_cases(id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  PRIMARY KEY(actor_id,idempotency_key)
);
CREATE INDEX IF NOT EXISTS skilltools_support_commands_case ON skilltools_support_commands(case_id);

CREATE TABLE IF NOT EXISTS skilltools_notification_preferences (
  user_id uuid PRIMARY KEY REFERENCES skilltools_users(id) ON DELETE CASCADE,
  support boolean NOT NULL DEFAULT true,
  updated_at timestamptz NOT NULL DEFAULT clock_timestamp()
);

CREATE TABLE IF NOT EXISTS skilltools_notifications (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES skilltools_users(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES skilltools_support_cases(id) ON DELETE CASCADE,
  type text NOT NULL CHECK(type IN ('support-replied','support-status')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  read_at timestamptz,
  UNIQUE(user_id,case_id)
);
CREATE INDEX IF NOT EXISTS skilltools_notifications_owner_date ON skilltools_notifications(user_id,created_at DESC,id);
CREATE INDEX IF NOT EXISTS skilltools_notifications_case ON skilltools_notifications(case_id);
