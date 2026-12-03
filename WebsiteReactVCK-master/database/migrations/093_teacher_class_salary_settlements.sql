-- Migration 093: Per-Class Teacher Salary Settlements & Payment Ledger
-- Allows each (teacher_id, live_class_id) to have completely independent
-- bonus, deduction, paid_amount, remaining_amount, payment_status, notes,
-- proof_url, and itemized payment history so finished/paid classes never
-- mix with newly opened classes.

ALTER TABLE teacher_salary_settlements
  ADD COLUMN IF NOT EXISTS live_class_id BIGINT REFERENCES live_classes(id) ON DELETE CASCADE;

CREATE UNIQUE INDEX IF NOT EXISTS uq_teacher_salary_settlements_teacher_class
  ON teacher_salary_settlements (teacher_id, live_class_id)
  WHERE live_class_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_teacher_salary_settlements_class
  ON teacher_salary_settlements (live_class_id)
  WHERE live_class_id IS NOT NULL;

ALTER TABLE teacher_salary_payments
  ADD COLUMN IF NOT EXISTS live_class_id BIGINT REFERENCES live_classes(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_teacher_salary_payments_teacher_class_paid
  ON teacher_salary_payments (teacher_id, live_class_id, paid_at DESC, id DESC);
