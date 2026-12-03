CREATE TABLE skilltools_marketing_config_revisions (
  version integer PRIMARY KEY CHECK (version > 0),
  config jsonb NOT NULL CHECK (jsonb_typeof(config) = 'object'),
  actor_user_id uuid REFERENCES skilltools_users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- The live economy can be reset by appending defaults, never by rewriting history.
CREATE FUNCTION skilltools_keep_marketing_config_immutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF NEW.version = OLD.version AND NEW.config = OLD.config AND NEW.created_at = OLD.created_at
       AND (NEW.actor_user_id IS NOT DISTINCT FROM OLD.actor_user_id OR NEW.actor_user_id IS NULL) THEN
      RETURN NEW;
    END IF;
  END IF;
  RAISE EXCEPTION 'a café economy revision is immutable';
END;
$$;

CREATE TRIGGER skilltools_immutable_marketing_config
BEFORE UPDATE OR DELETE ON skilltools_marketing_config_revisions
FOR EACH ROW EXECUTE FUNCTION skilltools_keep_marketing_config_immutable();
