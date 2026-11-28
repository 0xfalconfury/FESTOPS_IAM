-- =============================================================================
-- FestOps IAM — Enterprise Fest Organizing Management System
-- Migration: 0001_initial_iam_schema.sql
-- Target RDBMS: PostgreSQL 15+
-- Description:
--   Fully normalized relational IAM & RBAC schema with UUID primary keys,
--   strict referential integrity (ON DELETE CASCADE / ON DELETE SET NULL),
--   refresh token family rotation tracking, and core festival operations.
-- =============================================================================

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- -----------------------------------------------------------------------------
-- 1. ROLES
-- Stores system-defined and custom organizational roles (e.g., SUPER_ADMIN,
-- FEST_MANAGER, MODERATOR).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS roles (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name        VARCHAR(64)  NOT NULL UNIQUE,
  description TEXT         NOT NULL,
  is_system   BOOLEAN      NOT NULL DEFAULT FALSE,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_roles_name ON roles (name);

-- -----------------------------------------------------------------------------
-- 2. PERMISSIONS
-- Granular capability strings scoped by domain module (e.g., 'fest:create',
-- 'admin:delete', 'budget:approve').
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS permissions (
  id          UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code        VARCHAR(100) NOT NULL UNIQUE,
  module      VARCHAR(50)  NOT NULL,
  description TEXT         NOT NULL,
  created_at  TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_permissions_code ON permissions (code);
CREATE INDEX IF NOT EXISTS idx_permissions_module ON permissions (module);

-- -----------------------------------------------------------------------------
-- 3. ROLE_PERMISSIONS
-- Many-to-many junction table mapping permissions to roles.
-- Deleting either a role or a permission cascades cleanly.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS role_permissions (
  role_id       UUID        NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
  permission_id UUID        NOT NULL REFERENCES permissions (id) ON DELETE CASCADE,
  assigned_at   TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_role_permissions PRIMARY KEY (role_id, permission_id)
);

CREATE INDEX IF NOT EXISTS idx_role_permissions_role_id ON role_permissions (role_id);
CREATE INDEX IF NOT EXISTS idx_role_permissions_permission_id ON role_permissions (permission_id);

-- -----------------------------------------------------------------------------
-- 4. ADMINS
-- Core IAM identity store containing credentials, account activation status,
-- brute-force lockout timestamps, MFA flags, and Firebase SSO linkage.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admins (
  id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  firebase_uid          TEXT UNIQUE,
  email                 VARCHAR(255) NOT NULL UNIQUE,
  full_name             VARCHAR(150) NOT NULL,
  title                 VARCHAR(120) NOT NULL DEFAULT 'Operations Administrator',
  password_hash         TEXT,
  is_active             BOOLEAN      NOT NULL DEFAULT TRUE,
  is_mfa_enabled        BOOLEAN      NOT NULL DEFAULT FALSE,
  failed_login_attempts INTEGER      NOT NULL DEFAULT 0,
  locked_until          TIMESTAMPTZ,
  last_login_at         TIMESTAMPTZ,
  created_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at            TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_admins_email ON admins (email);
CREATE INDEX IF NOT EXISTS idx_admins_is_active ON admins (is_active);
CREATE INDEX IF NOT EXISTS idx_admins_firebase_uid ON admins (firebase_uid);

-- -----------------------------------------------------------------------------
-- 5. ADMIN_ROLES
-- Multi-role assignment junction table supporting multiple roles per admin.
-- Preserves audit trail via assigned_by (ON DELETE SET NULL).
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS admin_roles (
  admin_id    UUID        NOT NULL REFERENCES admins (id) ON DELETE CASCADE,
  role_id     UUID        NOT NULL REFERENCES roles (id) ON DELETE CASCADE,
  assigned_by UUID                 REFERENCES admins (id) ON DELETE SET NULL,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT pk_admin_roles PRIMARY KEY (admin_id, role_id)
);

CREATE INDEX IF NOT EXISTS idx_admin_roles_admin_id ON admin_roles (admin_id);
CREATE INDEX IF NOT EXISTS idx_admin_roles_role_id ON admin_roles (role_id);

-- -----------------------------------------------------------------------------
-- 6. REFRESH_TOKENS
-- Stores SHA-256 hashed refresh tokens bound to admin sessions for rotation
-- and automatic token-reuse revocation across a token family.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS refresh_tokens (
  id                   UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_id             UUID         NOT NULL REFERENCES admins (id) ON DELETE CASCADE,
  token_hash           VARCHAR(128) NOT NULL UNIQUE,
  family_id            UUID         NOT NULL,
  user_agent           TEXT,
  ip_address           VARCHAR(64),
  expires_at           TIMESTAMPTZ  NOT NULL,
  revoked_at           TIMESTAMPTZ,
  replaced_by_token_id UUID,
  created_at           TIMESTAMPTZ  NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_refresh_tokens_admin_id ON refresh_tokens (admin_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_token_hash ON refresh_tokens (token_hash);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_family_id ON refresh_tokens (family_id);
CREATE INDEX IF NOT EXISTS idx_refresh_tokens_expires_at ON refresh_tokens (expires_at);

-- -----------------------------------------------------------------------------
-- 7. FESTS
-- Core festival management table linked to creator and budget approver admins.
-- Deleting an admin sets created_by / approved_by to NULL to retain festival records.
-- -----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS fests (
  id                     UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug                   VARCHAR(120) NOT NULL UNIQUE,
  name                   VARCHAR(180) NOT NULL,
  category               VARCHAR(64)  NOT NULL,
  venue                  VARCHAR(180) NOT NULL,
  city                   VARCHAR(100) NOT NULL,
  start_date             TIMESTAMPTZ  NOT NULL,
  end_date               TIMESTAMPTZ  NOT NULL,
  expected_attendance    INTEGER      NOT NULL DEFAULT 0,
  allocated_budget_cents INTEGER      NOT NULL DEFAULT 0,
  budget_status          VARCHAR(32)  NOT NULL DEFAULT 'PENDING',
  status                 VARCHAR(32)  NOT NULL DEFAULT 'PLANNING',
  cover_image_url        TEXT,
  description            TEXT         NOT NULL,
  created_by             UUID                  REFERENCES admins (id) ON DELETE SET NULL,
  approved_by            UUID                  REFERENCES admins (id) ON DELETE SET NULL,
  created_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  updated_at             TIMESTAMPTZ  NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_fest_dates CHECK (end_date >= start_date)
);

CREATE INDEX IF NOT EXISTS idx_fests_created_by ON fests (created_by);
CREATE INDEX IF NOT EXISTS idx_fests_status ON fests (status);
CREATE INDEX IF NOT EXISTS idx_fests_budget_status ON fests (budget_status);
CREATE INDEX IF NOT EXISTS idx_fests_start_date ON fests (start_date);
