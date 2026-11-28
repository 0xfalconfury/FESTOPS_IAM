-- =============================================================================
-- FestOps IAM — Migration 0002: Participant & Volunteer Approval Workflow
-- Target RDBMS: PostgreSQL 15+
-- =============================================================================

CREATE TABLE IF NOT EXISTS users (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid     TEXT UNIQUE,
  email            VARCHAR(255) NOT NULL UNIQUE,
  full_name        VARCHAR(150) NOT NULL,
  phone            VARCHAR(40),
  organization     VARCHAR(150) NOT NULL DEFAULT 'Independent',
  password_hash    TEXT,
  user_type        VARCHAR(32)  NOT NULL DEFAULT 'PARTICIPANT',
  volunteer_track  VARCHAR(100),
  motivation       TEXT,
  approval_status  VARCHAR(32)  NOT NULL DEFAULT 'PENDING',
  rejection_reason TEXT,
  reviewed_by      UUID                  REFERENCES admins (id) ON DELETE SET NULL,
  reviewed_at      TIMESTAMPTZ,
  last_login_at    TIMESTAMPTZ,
  created_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at       TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_users_email ON users (email);
CREATE INDEX IF NOT EXISTS idx_users_type ON users (user_type);
CREATE INDEX IF NOT EXISTS idx_users_approval_status ON users (approval_status);
CREATE INDEX IF NOT EXISTS idx_users_reviewed_by ON users (reviewed_by);

CREATE TABLE IF NOT EXISTS user_refresh_tokens (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id              UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  token_hash           VARCHAR(128) NOT NULL UNIQUE,
  family_id            UUID         NOT NULL,
  user_agent           TEXT,
  ip_address           VARCHAR(64),
  expires_at           TIMESTAMPTZ  NOT NULL,
  revoked_at           TIMESTAMPTZ,
  replaced_by_token_id UUID,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_user_refresh_tokens_user_id ON user_refresh_tokens (user_id);
CREATE INDEX IF NOT EXISTS idx_user_refresh_tokens_token_hash ON user_refresh_tokens (token_hash);
CREATE INDEX IF NOT EXISTS idx_user_refresh_tokens_family_id ON user_refresh_tokens (family_id);

CREATE TABLE IF NOT EXISTS fest_registrations (
  id            UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  fest_id       UUID         NOT NULL REFERENCES fests (id) ON DELETE CASCADE,
  user_id       UUID         NOT NULL REFERENCES users (id) ON DELETE CASCADE,
  role_type     VARCHAR(32)  NOT NULL,
  shift_or_tier VARCHAR(100) NOT NULL,
  status        VARCHAR(32)  NOT NULL DEFAULT 'CONFIRMED',
  created_at    TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_fest_registrations_fest_user ON fest_registrations (fest_id, user_id);
CREATE INDEX IF NOT EXISTS idx_fest_registrations_fest_id ON fest_registrations (fest_id);
CREATE INDEX IF NOT EXISTS idx_fest_registrations_user_id ON fest_registrations (user_id);
