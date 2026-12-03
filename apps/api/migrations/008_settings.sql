CREATE TABLE IF NOT EXISTS skilltools_preferences (
  user_id uuid PRIMARY KEY REFERENCES skilltools_users ON DELETE CASCADE,
  motion boolean,
  sound boolean NOT NULL DEFAULT false,
  updated_at timestamptz NOT NULL DEFAULT now()
);
