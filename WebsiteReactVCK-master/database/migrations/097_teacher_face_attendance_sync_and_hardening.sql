-- Migration 097: Teacher Face Attendance outbound sync outbox & enrollment first_approved_at hardening

ALTER TABLE teacher_face_enrollments
  ADD COLUMN IF NOT EXISTS first_approved_at TIMESTAMPTZ;

UPDATE teacher_face_enrollments
SET first_approved_at = COALESCE(reviewed_at, updated_at, created_at)
WHERE status = 'approved'
  AND first_approved_at IS NULL;

CREATE TABLE IF NOT EXISTS lms_management_teacher_attendance_outbox (
  id BIGSERIAL PRIMARY KEY,
  session_id BIGINT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
  teacher_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  event_id VARCHAR(160) NOT NULL UNIQUE,
  event_type VARCHAR(100) NOT NULL DEFAULT 'lms.teacher_attendance.recorded',
  payload JSONB NOT NULL,
  status VARCHAR(24) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'PROCESSING', 'SUCCESS', 'DEAD_LETTER')),
  retry_count INTEGER NOT NULL DEFAULT 0 CHECK (retry_count >= 0),
  max_retries INTEGER NOT NULL DEFAULT 12 CHECK (max_retries >= 1),
  next_attempt_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  locked_at TIMESTAMPTZ,
  locked_by VARCHAR(160),
  last_attempt_at TIMESTAMPTZ,
  processed_at TIMESTAMPTZ,
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lms_mgmt_teacher_att_outbox_due
  ON lms_management_teacher_attendance_outbox (status, next_attempt_at, id);

CREATE INDEX IF NOT EXISTS idx_lms_mgmt_teacher_att_outbox_session_teacher
  ON lms_management_teacher_attendance_outbox (session_id, teacher_id, created_at DESC);
