ALTER TABLE pulls ADD COLUMN IF NOT EXISTS checked_at timestamptz;
ALTER TABLE pulls ADD COLUMN IF NOT EXISTS ferzl_status text;

DO $$
DECLARE
  constraint_name text;
BEGIN
  FOR constraint_name IN
    SELECT con.conname
    FROM pg_constraint con
    JOIN pg_class rel ON rel.oid = con.conrelid
    WHERE rel.relname = 'pulls'
      AND con.contype = 'c'
      AND pg_get_constraintdef(con.oid) ILIKE '%status%'
  LOOP
    EXECUTE format('ALTER TABLE pulls DROP CONSTRAINT %I', constraint_name);
  END LOOP;
END $$;

ALTER TABLE pulls DROP CONSTRAINT IF EXISTS pulls_status_check;
ALTER TABLE pulls ADD CONSTRAINT pulls_status_check
  CHECK (status IN ('processing', 'completed', 'error', 'stopped', 'dismissed'));
