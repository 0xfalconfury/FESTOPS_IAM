-- Migration: Add soft-delete bin support and two-stage Fees & User Approval budget workflow on fests
ALTER TABLE fests
  ADD COLUMN IF NOT EXISTS estimated_budget_cents INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fees_stage_status VARCHAR(32) NOT NULL DEFAULT 'PENDING_FEES_REVIEW',
  ADD COLUMN IF NOT EXISTS fees_feedback TEXT,
  ADD COLUMN IF NOT EXISTS fees_reviewed_by UUID REFERENCES admins(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS fees_reviewed_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS deleted_by UUID REFERENCES admins(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_fests_fees_stage_status ON fests (fees_stage_status);
CREATE INDEX IF NOT EXISTS idx_fests_deleted_at ON fests (deleted_at);

-- Backfill existing records so previously approved budgets reflect verified fees stage
UPDATE fests
SET
  estimated_budget_cents = CASE
    WHEN estimated_budget_cents = 0 THEN allocated_budget_cents
    ELSE estimated_budget_cents
  END,
  fees_stage_status = CASE
    WHEN budget_status = 'APPROVED' THEN 'FEES_APPROVED'
    WHEN budget_status = 'REVISION_REQUIRED' THEN 'REVISION_REQUESTED'
    ELSE fees_stage_status
  END,
  fees_reviewed_by = CASE
    WHEN budget_status = 'APPROVED' AND fees_reviewed_by IS NULL THEN COALESCE(approved_by, created_by)
    ELSE fees_reviewed_by
  END,
  fees_reviewed_at = CASE
    WHEN budget_status = 'APPROVED' AND fees_reviewed_at IS NULL THEN COALESCE(updated_at, NOW())
    ELSE fees_reviewed_at
  END;
