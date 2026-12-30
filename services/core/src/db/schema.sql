-- ============================================================================
-- UniSync — Full Production Database Schema
-- Single source of truth for all 4 modules.
-- Run order: this file is idempotent via CREATE IF NOT EXISTS / DO blocks.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ── Enum types ────────────────────────────────────────────────────────────────

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('student','course_rep','lecturer','admin');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE payment_status AS ENUM (
    'initiated','pending_gateway','webhook_verified','receipt_issued'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE host_transfer_status AS ENUM (
    'requested','awaiting_acceptance','syncing','completed','failed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ── Updated-at trigger function ───────────────────────────────────────────────

CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ============================================================================
-- CORE TABLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS institutions (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name        TEXT        NOT NULL,
  code        TEXT        NOT NULL UNIQUE,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS faculties (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  institution_id  UUID NOT NULL REFERENCES institutions(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  UNIQUE(institution_id, name)
);

CREATE TABLE IF NOT EXISTS departments (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  faculty_id  UUID NOT NULL REFERENCES faculties(id) ON DELETE CASCADE,
  name        TEXT NOT NULL,
  UNIQUE(faculty_id, name)
);

CREATE TABLE IF NOT EXISTS programs (
  id              UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  department_id   UUID NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
  name            TEXT NOT NULL,
  level           TEXT NOT NULL,
  UNIQUE(department_id, name, level)
);

CREATE TABLE IF NOT EXISTS users (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id      TEXT        NOT NULL UNIQUE,
  phone           TEXT        NOT NULL UNIQUE,
  name            TEXT        NOT NULL,
  role            user_role   NOT NULL DEFAULT 'student',
  verified        BOOLEAN     NOT NULL DEFAULT false,
  institution_id  UUID        REFERENCES institutions(id) ON DELETE SET NULL,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS refresh_tokens (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash  TEXT        NOT NULL UNIQUE,
  expires_at  TIMESTAMPTZ NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS otp_rate_limits (
  phone         TEXT        PRIMARY KEY,
  attempts      INT         NOT NULL DEFAULT 0,
  window_start  TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ============================================================================
-- PAYMENTS (core/payments — used by all modules)
-- ============================================================================

CREATE TABLE IF NOT EXISTS payments (
  id               UUID           PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id         UUID           REFERENCES groups(id) ON DELETE SET NULL,  -- nullable; groups defined below
  user_id          UUID           NOT NULL REFERENCES users(id),
  amount           NUMERIC(12,2)  NOT NULL CHECK (amount > 0),
  platform_fee     NUMERIC(12,2)  NOT NULL DEFAULT 1,
  reference        TEXT           NOT NULL UNIQUE,
  idempotency_key  TEXT           NOT NULL UNIQUE,
  status           payment_status NOT NULL DEFAULT 'initiated',
  purpose          TEXT           NOT NULL DEFAULT 'general',
  provider_payload JSONB,
  created_at       TIMESTAMPTZ    NOT NULL DEFAULT now(),
  verified_at      TIMESTAMPTZ
);

-- ── Event log ─────────────────────────────────────────────────────────────────

CREATE TABLE IF NOT EXISTS event_log (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type  TEXT        NOT NULL,
  group_id    UUID,
  actor_id    UUID,
  summary     TEXT        NOT NULL,
  metadata    JSONB       NOT NULL DEFAULT '{}'::jsonb,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_event_log_group_time
  ON event_log(group_id, created_at);

CREATE INDEX IF NOT EXISTS idx_event_log_type
  ON event_log(event_type, created_at);

-- ============================================================================
-- MODULE A — WORKSPACE
-- ============================================================================

CREATE TABLE IF NOT EXISTS software (
  id                      UUID     PRIMARY KEY DEFAULT gen_random_uuid(),
  name                    TEXT     NOT NULL,
  category                TEXT     NOT NULL,
  tier                    SMALLINT NOT NULL CHECK (tier IN (0, 1)),
  execution_mode          TEXT     NOT NULL
    CHECK (execution_mode IN ('browser_ide','browser_office','doc_collab','remote_host')),
  browser_fallback_name   TEXT,
  browser_fallback_url    TEXT,
  provider                TEXT,
  approved                BOOLEAN  NOT NULL DEFAULT true,
  UNIQUE(name, category)
);

CREATE TABLE IF NOT EXISTS program_software (
  program_id  UUID NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  software_id UUID NOT NULL REFERENCES software(id) ON DELETE CASCADE,
  PRIMARY KEY(program_id, software_id)
);

CREATE TABLE IF NOT EXISTS groups (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  code            TEXT        NOT NULL UNIQUE,
  name            TEXT        NOT NULL,
  institution_id  UUID        NOT NULL REFERENCES institutions(id),
  program_id      UUID        NOT NULL REFERENCES programs(id),
  topic           TEXT        NOT NULL,
  owner_id        UUID        NOT NULL REFERENCES users(id),
  active_host_id  UUID        REFERENCES users(id),
  backup_host_id  UUID        REFERENCES users(id),
  snapshot_mode   BOOLEAN     NOT NULL DEFAULT false,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS group_members (
  group_id    UUID        NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  permission  TEXT        NOT NULL DEFAULT 'read_write_edit',
  joined_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(group_id, user_id)
);

CREATE TABLE IF NOT EXISTS group_files (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id        UUID        NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  name            TEXT        NOT NULL,
  extension       TEXT        NOT NULL,
  mime_type       TEXT        NOT NULL,
  size_bytes      BIGINT      NOT NULL,
  storage_path    TEXT        NOT NULL,
  execution_mode  TEXT        NOT NULL,
  locked_by       UUID        REFERENCES users(id) ON DELETE SET NULL,
  locked_at       TIMESTAMPTZ,
  version         INT         NOT NULL DEFAULT 1,
  created_by      UUID        NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_group_files_group
  ON group_files(group_id);

DO $$ BEGIN
  CREATE TRIGGER trg_group_files_updated_at
    BEFORE UPDATE ON group_files
    FOR EACH ROW EXECUTE FUNCTION set_updated_at();
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE TABLE IF NOT EXISTS custom_software_requests (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id      UUID        NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  requested_by  UUID        NOT NULL REFERENCES users(id),
  software_name TEXT        NOT NULL,
  reason        TEXT        NOT NULL,
  status        TEXT        NOT NULL DEFAULT 'pending',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS host_transfers (
  id               UUID                 PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id         UUID                 NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  requested_by     UUID                 NOT NULL REFERENCES users(id),
  target_host_id   UUID                 NOT NULL REFERENCES users(id),
  status           host_transfer_status NOT NULL DEFAULT 'requested',
  size_bytes       BIGINT               NOT NULL,
  checksum         TEXT,
  created_at       TIMESTAMPTZ          NOT NULL DEFAULT now(),
  completed_at     TIMESTAMPTZ
);

-- Append-only SHA-256 hash-chained audit log
CREATE TABLE IF NOT EXISTS activity_logs (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id       UUID        NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  actor_id       UUID        NOT NULL REFERENCES users(id),
  action         TEXT        NOT NULL,
  details        JSONB       NOT NULL DEFAULT '{}'::jsonb,
  previous_hash  TEXT        NOT NULL,
  hash           TEXT        NOT NULL UNIQUE,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_activity_group_time
  ON activity_logs(group_id, created_at);

-- RDP / remote desktop sessions (Host Agent WebRTC)
CREATE TABLE IF NOT EXISTS rdp_sessions (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id         UUID        NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  host_user_id     UUID        NOT NULL REFERENCES users(id),
  viewer_user_id   UUID        NOT NULL REFERENCES users(id),
  tailscale_ip     TEXT,
  rdp_port         INT         NOT NULL DEFAULT 3389,
  control_token    TEXT,
  token_expires_at TIMESTAMPTZ,
  status           TEXT        NOT NULL DEFAULT 'connecting',
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rdp_sessions_group
  ON rdp_sessions(group_id, created_at);

-- ============================================================================
-- MODULE B — TREASURY
-- ============================================================================

CREATE TABLE IF NOT EXISTS contributions (
  id                UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id          UUID          NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  title             TEXT          NOT NULL,
  target_amount     NUMERIC(12,2) NOT NULL CHECK (target_amount > 0),
  per_member_amount NUMERIC(12,2) NOT NULL CHECK (per_member_amount > 0),
  status            TEXT          NOT NULL DEFAULT 'open',
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS contribution_payments (
  contribution_id UUID NOT NULL REFERENCES contributions(id) ON DELETE CASCADE,
  payment_id      UUID NOT NULL REFERENCES payments(id) ON DELETE CASCADE,
  PRIMARY KEY(contribution_id, payment_id)
);

CREATE TABLE IF NOT EXISTS payout_requests (
  id            UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  group_id      UUID          NOT NULL REFERENCES groups(id) ON DELETE CASCADE,
  requester_id  UUID          NOT NULL REFERENCES users(id),
  co_signer_id  UUID          REFERENCES users(id),
  amount        NUMERIC(12,2) NOT NULL CHECK (amount > 0),
  reason        TEXT          NOT NULL,
  status        TEXT          NOT NULL DEFAULT 'awaiting_cosigner',
  created_at    TIMESTAMPTZ   NOT NULL DEFAULT now()
);

-- ============================================================================
-- MODULE C — RADAR
-- ============================================================================

CREATE TABLE IF NOT EXISTS radar_alerts (
  id              UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  program_id      UUID        NOT NULL REFERENCES programs(id),
  level           TEXT        NOT NULL,
  course          TEXT        NOT NULL,
  event_type      TEXT        NOT NULL,
  date_time       TIMESTAMPTZ NOT NULL,
  venue           TEXT        NOT NULL,
  action_required TEXT        NOT NULL,
  raw_message     TEXT        NOT NULL DEFAULT '',
  sms_text        TEXT        NOT NULL CHECK (char_length(sms_text) <= 306),
  status          TEXT        NOT NULL DEFAULT 'queued',
  created_by      UUID        NOT NULL REFERENCES users(id),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_radar_alerts_program_time
  ON radar_alerts(program_id, date_time);

CREATE TABLE IF NOT EXISTS radar_subscriptions (
  user_id     UUID        NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  program_id  UUID        NOT NULL REFERENCES programs(id) ON DELETE CASCADE,
  level       TEXT        NOT NULL,
  payment_id  UUID        REFERENCES payments(id),
  active      BOOLEAN     NOT NULL DEFAULT false,
  semester    TEXT        NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY(user_id, program_id, level)
);

CREATE TABLE IF NOT EXISTS radar_delivery_log (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_id      UUID        NOT NULL REFERENCES radar_alerts(id) ON DELETE CASCADE,
  phone         TEXT        NOT NULL,
  status        TEXT        NOT NULL,
  provider_ref  TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_radar_delivery_alert
  ON radar_delivery_log(alert_id, created_at);

-- ============================================================================
-- MODULE D — COMMUTE
-- ============================================================================

CREATE TABLE IF NOT EXISTS rides (
  id                UUID          PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id          UUID          NOT NULL REFERENCES users(id),
  corridor          TEXT          NOT NULL,
  destination       TEXT          NOT NULL,
  destination_lat   NUMERIC(9,6),
  destination_lng   NUMERIC(9,6),
  pickup_label      TEXT          NOT NULL DEFAULT '',
  departure_at      TIMESTAMPTZ   NOT NULL,
  total_seats       SMALLINT      NOT NULL CHECK (total_seats > 0),
  locked_seats      SMALLINT      NOT NULL DEFAULT 0,
  estimated_fare    NUMERIC(10,2),
  status            TEXT          NOT NULL DEFAULT 'open',
  created_at        TIMESTAMPTZ   NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_rides_corridor_departure
  ON rides(corridor, departure_at);

CREATE TABLE IF NOT EXISTS ride_seats (
  id          UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id     UUID        NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  user_id     UUID        NOT NULL REFERENCES users(id),
  payment_id  UUID        REFERENCES payments(id),
  locked_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  status      TEXT        NOT NULL DEFAULT 'locked',
  UNIQUE(ride_id, user_id)
);

CREATE TABLE IF NOT EXISTS ride_messages (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  ride_id    UUID        NOT NULL REFERENCES rides(id) ON DELETE CASCADE,
  sender_id  UUID        NOT NULL REFERENCES users(id),
  body       TEXT        NOT NULL,
  sent_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_ride_messages_ride
  ON ride_messages(ride_id, sent_at);

-- ============================================================================
-- ROW LEVEL SECURITY
-- ============================================================================

ALTER TABLE groups          ENABLE ROW LEVEL SECURITY;
ALTER TABLE group_members   ENABLE ROW LEVEL SECURITY;
ALTER TABLE activity_logs   ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments        ENABLE ROW LEVEL SECURITY;

-- Only group members can see the group row
DROP POLICY IF EXISTS group_member_read   ON groups;
CREATE POLICY group_member_read ON groups
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM group_members gm
      WHERE gm.group_id = id AND gm.user_id = auth.uid()
    )
  );

-- Only group members can update the group row
DROP POLICY IF EXISTS group_member_write  ON groups;
CREATE POLICY group_member_write ON groups
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM group_members gm
      WHERE gm.group_id = id AND gm.user_id = auth.uid()
    )
  );

-- Only group members can read activity logs
DROP POLICY IF EXISTS group_member_activity ON activity_logs;
CREATE POLICY group_member_activity ON activity_logs
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM group_members gm
      WHERE gm.group_id = group_id AND gm.user_id = auth.uid()
    )
  );

-- Users can only read their own payments
DROP POLICY IF EXISTS payment_owner_read  ON payments;
CREATE POLICY payment_owner_read ON payments
  FOR SELECT USING (user_id = auth.uid());

-- ============================================================================
-- INDEXES (additional)
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_payment_reference
  ON payments(reference);

CREATE INDEX IF NOT EXISTS idx_payment_idempotency
  ON payments(idempotency_key);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_user
  ON refresh_tokens(user_id);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_hash
  ON refresh_tokens(token_hash);

CREATE INDEX IF NOT EXISTS idx_users_phone
  ON users(phone);

CREATE INDEX IF NOT EXISTS idx_users_student_id
  ON users(student_id);

CREATE INDEX IF NOT EXISTS idx_group_members_user
  ON group_members(user_id);
