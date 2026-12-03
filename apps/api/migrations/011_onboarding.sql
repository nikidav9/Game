CREATE TABLE IF NOT EXISTS skilltools_onboarding_transfers (
  user_id uuid PRIMARY KEY REFERENCES skilltools_users(id) ON DELETE CASCADE,
  world_id uuid UNIQUE REFERENCES skilltools_worlds(id) ON DELETE SET NULL,
  choice_id text NOT NULL CHECK(choice_id IN ('nearby','wide')),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
