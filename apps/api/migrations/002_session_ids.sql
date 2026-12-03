ALTER TABLE skilltools_sessions ADD COLUMN IF NOT EXISTS id uuid DEFAULT gen_random_uuid();
UPDATE skilltools_sessions SET id=gen_random_uuid() WHERE id IS NULL;
ALTER TABLE skilltools_sessions ALTER COLUMN id SET NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS skilltools_sessions_opaque_id ON skilltools_sessions(id);
