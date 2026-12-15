CREATE TABLE IF NOT EXISTS organizations (
  id uuid PRIMARY KEY,
  name text NOT NULL,
  mo_code text NOT NULL,
  mo_oid text NOT NULL,
  ogrn text NOT NULL,
  okato text NOT NULL,
  branch_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS users (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  login text NOT NULL UNIQUE,
  password_hash text NOT NULL,
  full_name text NOT NULL,
  role text NOT NULL CHECK (role IN ('admin', 'operator', 'viewer')),
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS insured_persons (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  enp text NOT NULL,
  oip text,
  surname text,
  first_name text,
  patronymic text,
  birth_day date,
  gender text,
  death_date date,
  policy_series text,
  policy_number text,
  policy_type text,
  policy_status text,
  policy_begin date,
  policy_end date,
  smo_code text,
  smo_name text,
  smo_ogrn text,
  insurance_okato text,
  source text NOT NULL,
  card_status text NOT NULL,
  fetched_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (organization_id, enp)
);

CREATE TABLE IF NOT EXISTS pulls (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  requested_by uuid REFERENCES users(id),
  kind text NOT NULL,
  external_request_id uuid NOT NULL,
  op_token text,
  status text NOT NULL CHECK (status IN ('processing', 'completed', 'error')),
  dt date,
  criteria jsonb NOT NULL DEFAULT '[]',
  mode text NOT NULL,
  row_count integer NOT NULL DEFAULT 0,
  person_count integer NOT NULL DEFAULT 0,
  error_message text,
  created_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz
);

CREATE TABLE IF NOT EXISTS attachments (
  id uuid PRIMARY KEY,
  organization_id uuid NOT NULL REFERENCES organizations(id),
  pull_id uuid REFERENCES pulls(id),
  insured_person_id uuid REFERENCES insured_persons(id),
  enp text NOT NULL,
  source text NOT NULL CHECK (source IN ('showcase', 'person')),
  period_date date,
  smo_code text,
  smo_name text,
  smo_okato text,
  gender text,
  age integer,
  mo_code text,
  mo_id text,
  mo_name text,
  mo_territory text,
  branch_id text,
  dep_code text,
  dep_kind text,
  area_id text,
  funding_type text,
  area_type text,
  attach_method text,
  date_begin date,
  date_end date,
  doctor_id text,
  doctor_begin date,
  attach_status text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS attachments_showcase_key
  ON attachments (organization_id, enp, period_date, area_type, attach_method)
  WHERE source = 'showcase';

CREATE UNIQUE INDEX IF NOT EXISTS attachments_person_key
  ON attachments (organization_id, enp, area_type)
  WHERE source = 'person';

CREATE INDEX IF NOT EXISTS insured_name_idx ON insured_persons (organization_id, surname, first_name);
CREATE INDEX IF NOT EXISTS attachments_enp_idx ON attachments (organization_id, enp);
