-- Migration 089: Per-teacher salary visibility lock (default locked until Admin unlocks for designated teachers)
ALTER TABLE users
  ADD COLUMN IF NOT EXISTS salary_visible_to_teacher BOOLEAN NOT NULL DEFAULT FALSE,
  ADD COLUMN IF NOT EXISTS salary_visibility_updated_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS salary_visibility_updated_by BIGINT REFERENCES users(id) ON DELETE SET NULL;

CREATE INDEX IF NOT EXISTS idx_users_salary_visible_to_teacher
  ON users (id)
  WHERE salary_visible_to_teacher = TRUE;
