CREATE EXTENSION IF NOT EXISTS "pgcrypto";

CREATE TYPE user_role AS ENUM ('student','course_rep','lecturer','admin');
CREATE TYPE payment_status AS ENUM ('initiated','pending_gateway','webhook_verified','receipt_issued','failed');
CREATE TYPE host_transfer_status AS ENUM ('requested','awaiting_acceptance','syncing','completed','failed');

CREATE TABLE institutions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  code TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE faculties (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  UNIQUE(institution_id,name)
);

CREATE TABLE departments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_id UUID NOT NULL REFERENCES faculties(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  UNIQUE(faculty_id,name)
);

CREATE TABLE programs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  level TEXT NOT NULL,
  UNIQUE(department_id,name,level)
);

CREATE TABLE software (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name TEXT NOT NULL,
  category TEXT NOT NULL,
  tier SMALLINT NOT NULL CHECK (tier IN (0,1)),
  provider TEXT,
  approved BOOLEAN NOT NULL DEFAULT true,
  UNIQUE(name,category)
);

CREATE TABLE program_software (
  program_id UUID NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  software_id UUID NOT NULL REFERENCES software(id) ON DELETE CASCADE,
  PRIMARY KEY(program_id,software_id)
);

CREATE TABLE users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id TEXT NOT NULL UNIQUE,
  phone TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  role user_role NOT NULL DEFAULT 'student',
  verified BOOLEAN NOT NULL DEFAULT false,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE groups (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  institution_id UUID NOT NULL REFERENCES institutions(id),
  program_id UUID NOT NULL REFERENCES programs(id),
  topic TEXT NOT NULL,
  owner_id UUID NOT NULL REFERENCES users(id),
  active_host_id UUID REFERENCES users(id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE group_members (
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission TEXT NOT NULL DEFAULT 'read_write_edit',
  joined_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(group_id,user_id)
);

CREATE TABLE activity_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  actor_id UUID NOT NULL REFERENCES users(id),
  action TEXT NOT NULL,
  details JSONB NOT NULL DEFAULT '{}'::jsonb,
  previous_hash TEXT NOT NULL,
  hash TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE host_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  requested_by UUID NOT NULL REFERENCES users(id),
  target_host_id UUID NOT NULL REFERENCES users(id),
  status host_transfer_status NOT NULL DEFAULT 'requested',
  size_bytes BIGINT NOT NULL,
  checksum TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  completed_at TIMESTAMPTZ
);

CREATE TABLE contributions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  target_amount NUMERIC(12,2) NOT NULL CHECK (target_amount > 0),
  per_member_amount NUMERIC(12,2) NOT NULL CHECK (per_member_amount > 0),
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE payments (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  contribution_id UUID NOT NULL REFERENCES contributions(id),
  group_id UUID NOT NULL REFERENCES groups(id),
  user_id UUID NOT NULL REFERENCES users(id),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  platform_fee NUMERIC(12,2) NOT NULL DEFAULT 1,
  reference TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  status payment_status NOT NULL DEFAULT 'initiated',
  provider_payload JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  verified_at TIMESTAMPTZ
);

CREATE TABLE payout_requests (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id UUID NOT NULL REFERENCES groups(id),
  requester_id UUID NOT NULL REFERENCES users(id),
  co_signer_id UUID REFERENCES users(id),
  amount NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'awaiting_cosigner',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE radar_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id UUID NOT NULL REFERENCES programs(id),
  level TEXT NOT NULL,
  course TEXT NOT NULL,
  event_type TEXT NOT NULL,
  date_time TIMESTAMPTZ NOT NULL,
  venue TEXT NOT NULL,
  action TEXT NOT NULL,
  sms TEXT NOT NULL CHECK (char_length(sms) <= 306),
  status TEXT NOT NULL DEFAULT 'queued',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE rides (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id),
  corridor TEXT NOT NULL,
  destination TEXT NOT NULL,
  departure_at TIMESTAMPTZ NOT NULL,
  seats SMALLINT NOT NULL CHECK (seats > 0),
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX idx_activity_group_time ON activity_logs(group_id,created_at);
CREATE INDEX idx_payment_reference ON payments(reference);
CREATE INDEX idx_rides_corridor_departure ON rides(corridor,departure_at);

ALTER TABLE groups ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;

CREATE POLICY group_member_read ON groups
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM group_members gm WHERE gm.group_id = id AND gm.user_id = auth.uid()
  ));

CREATE POLICY group_member_write ON groups
  FOR UPDATE USING (EXISTS (
    SELECT 1 FROM group_members gm WHERE gm.group_id = id AND gm.user_id = auth.uid()
  ));

CREATE POLICY group_member_activity ON activity_logs
  FOR SELECT USING (EXISTS (
    SELECT 1 FROM group_members gm WHERE gm.group_id = group_id AND gm.user_id = auth.uid()
  ));
