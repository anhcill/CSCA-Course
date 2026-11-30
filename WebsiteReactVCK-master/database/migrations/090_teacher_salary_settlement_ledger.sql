-- Upgrade teacher salary settlements to support full/partial payments, debt tracking,
-- itemized transfer history synced from Moly Internal, and Cloudinary transfer proofs.

ALTER TABLE teacher_salary_settlements
  ALTER COLUMN period TYPE VARCHAR(40);

ALTER TABLE teacher_salary_settlements
  ADD COLUMN IF NOT EXISTS paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS advance_applied_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS remaining_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS proof_url TEXT,
  ADD COLUMN IF NOT EXISTS proof_file_name VARCHAR(300),
  ADD COLUMN IF NOT EXISTS last_payment_reference VARCHAR(120),
  ADD COLUMN IF NOT EXISTS source_system VARCHAR(50),
  ADD COLUMN IF NOT EXISTS source_updated_at TIMESTAMPTZ;

CREATE TABLE IF NOT EXISTS teacher_salary_payments (
  id BIGSERIAL PRIMARY KEY,
  teacher_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  external_payment_id VARCHAR(80),
  period VARCHAR(40) NOT NULL DEFAULT 'all',
  cash_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  advance_applied_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  total_settled_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  bonus_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  deduction_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
  remaining_after NUMERIC(14, 2) NOT NULL DEFAULT 0,
  payment_status VARCHAR(50) NOT NULL DEFAULT 'paid',
  payment_method VARCHAR(50),
  transfer_reference VARCHAR(120),
  receipt_code VARCHAR(50),
  notes TEXT,
  proof_url TEXT,
  proof_file_name VARCHAR(300),
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_teacher_salary_payments_external_id
  ON teacher_salary_payments (external_payment_id)
  WHERE external_payment_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_teacher_salary_payments_teacher_paid
  ON teacher_salary_payments (teacher_id, paid_at DESC, id DESC);
