-- =============================================================================
-- FestOps IAM — Migration 0003: Volunteer Shifts Roster & Immutable Audit Logs
-- Target RDBMS: PostgreSQL 15+
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 11. VOLUNTEER_SHIFTS
-- Time-bound crew shifts bound to a festival with headcount capacity caps.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS volunteer_shifts (
  id           UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fest_id      UUID         NOT NULL REFERENCES fests (id) ON DELETE CASCADE,
  title        VARCHAR(160) NOT NULL,
  track        VARCHAR(100) NOT NULL,
  location     VARCHAR(160) NOT NULL,
  start_time   TIMESTAMPTZ  NOT NULL,
  end_time     TIMESTAMPTZ  NOT NULL,
  capacity     INTEGER      NOT NULL DEFAULT 10,
  status       VARCHAR(32)  NOT NULL DEFAULT 'OPEN',
  instructions TEXT         NOT NULL,
  created_by   UUID                  REFERENCES admins (id) ON DELETE SET NULL,
  created_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at   TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_shift_times CHECK (end_time > start_time),
  CONSTRAINT chk_shift_capacity CHECK (capacity > 0)
);

CREATE INDEX IF NOT EXISTS idx_volunteer_shifts_fest_id ON volunteer_shifts (fest_id);
CREATE INDEX IF NOT EXISTS idx_volunteer_shifts_track ON volunteer_shifts (track);
CREATE INDEX IF NOT EXISTS idx_volunteer_shifts_status ON volunteer_shifts (status);
CREATE INDEX IF NOT EXISTS idx_volunteer_shifts_start_time ON volunteer_shifts (start_time);

-- -----------------------------------------------------------------------------
-- 12. SHIFT_ASSIGNMENTS
-- Tracks volunteer shift claims, on-site check-in, completion, and service minutes.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS shift_assignments (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shift_id       UUID        NOT NULL REFERENCES volunteer_shifts (id) ON DELETE CASCADE,
  user_id        UUID        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  status         VARCHAR(32) NOT NULL DEFAULT 'ASSIGNED',
  checked_in_at  TIMESTAMPTZ,
  completed_at   TIMESTAMPTZ,
  minutes_logged INTEGER     NOT NULL DEFAULT 0,
  notes          TEXT,
  assigned_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_shift_assignments_shift_user ON shift_assignments (shift_id, user_id);
CREATE INDEX IF NOT EXISTS idx_shift_assignments_shift_id ON shift_assignments (shift_id);
CREATE INDEX IF NOT EXISTS idx_shift_assignments_user_id ON shift_assignments (user_id);
CREATE INDEX IF NOT EXISTS idx_shift_assignments_status ON shift_assignments (status);

-- -----------------------------------------------------------------------------
-- 13. AUDIT_LOGS
-- Append-only security and operations event ledger preserving actor attribution
-- even if the underlying account is later removed.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS audit_logs (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_type  VARCHAR(32)  NOT NULL,
  actor_id    UUID,
  actor_email VARCHAR(255) NOT NULL,
  actor_name  VARCHAR(150) NOT NULL,
  action      VARCHAR(100) NOT NULL,
  module      VARCHAR(50)  NOT NULL,
  outcome     VARCHAR(24)  NOT NULL DEFAULT 'SUCCESS',
  target_type VARCHAR(64),
  target_id   VARCHAR(120),
  summary     TEXT         NOT NULL,
  metadata    JSONB,
  ip_address  VARCHAR(64),
  user_agent  TEXT,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON audit_logs (created_at);
CREATE INDEX IF NOT EXISTS idx_audit_logs_module ON audit_logs (module);
CREATE INDEX IF NOT EXISTS idx_audit_logs_action ON audit_logs (action);
CREATE INDEX IF NOT EXISTS idx_audit_logs_outcome ON audit_logs (outcome);
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_email ON audit_logs (actor_email);
