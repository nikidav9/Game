CREATE TABLE IF NOT EXISTS skilltools_game_restrictions (
  id uuid PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES skilltools_users(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES skilltools_support_cases(id) ON DELETE CASCADE,
  applied_by uuid REFERENCES skilltools_users(id) ON DELETE SET NULL,
  reason text NOT NULL CHECK(length(reason) BETWEEN 8 AND 500),
  created_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK(expires_at>created_at AND expires_at<=created_at+interval '168 hours'),
  revoked_at timestamptz,
  revoked_by uuid REFERENCES skilltools_users(id) ON DELETE SET NULL,
  CHECK(revoked_at IS NULL OR revoked_at>=created_at)
);
CREATE INDEX IF NOT EXISTS skilltools_restrictions_active ON skilltools_game_restrictions(user_id,expires_at DESC) WHERE revoked_at IS NULL;
CREATE INDEX IF NOT EXISTS skilltools_restrictions_case ON skilltools_game_restrictions(case_id);

CREATE TABLE IF NOT EXISTS skilltools_moderation_audit (
  id uuid PRIMARY KEY,
  restriction_id uuid NOT NULL REFERENCES skilltools_game_restrictions(id) ON DELETE CASCADE,
  case_id uuid NOT NULL REFERENCES skilltools_support_cases(id) ON DELETE CASCADE,
  actor_id uuid REFERENCES skilltools_users(id) ON DELETE SET NULL,
  action text NOT NULL CHECK(action IN ('apply','revoke')),
  reason text NOT NULL CHECK(length(reason) BETWEEN 8 AND 500),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX IF NOT EXISTS skilltools_moderation_audit_restriction ON skilltools_moderation_audit(restriction_id,created_at DESC);
CREATE INDEX IF NOT EXISTS skilltools_moderation_audit_case ON skilltools_moderation_audit(case_id);
