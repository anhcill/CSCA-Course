-- 091_teacher_session_salary_overrides.sql
-- Stores per-teacher, per-session payroll overrides edited from Internal Management
-- (or Admin Console) so custom hours, custom hourly rates, direct fixed amounts,
-- payability toggles, completion overrides, and adjustment notes stay 100% synced
-- between Moly Internal and CSCA Course without affecting co-teachers on the same session.

CREATE TABLE IF NOT EXISTS teacher_session_salary_overrides (
  id BIGSERIAL PRIMARY KEY,
  teacher_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  session_id BIGINT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
  duration_hours NUMERIC(5,2) NULL,
  hourly_rate_override NUMERIC(12,2) NULL,
  custom_amount NUMERIC(14,2) NULL,
  is_payable BOOLEAN NULL,
  is_completed_override BOOLEAN NULL,
  note TEXT NOT NULL DEFAULT '',
  source_system VARCHAR(50) NULL,
  updated_by BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_teacher_session_salary_overrides UNIQUE (teacher_id, session_id)
);

CREATE INDEX IF NOT EXISTS idx_teacher_session_salary_overrides_teacher
  ON teacher_session_salary_overrides (teacher_id);

CREATE INDEX IF NOT EXISTS idx_teacher_session_salary_overrides_session
  ON teacher_session_salary_overrides (session_id);
