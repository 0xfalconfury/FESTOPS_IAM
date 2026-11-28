-- Migration: Add budget_feedback column to fests for revision and rejection notes
ALTER TABLE fests
  ADD COLUMN IF NOT EXISTS budget_feedback TEXT;
