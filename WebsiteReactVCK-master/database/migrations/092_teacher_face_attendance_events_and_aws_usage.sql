-- 092_teacher_face_attendance_events_and_aws_usage.sql
-- Records every Face ID / Biometric verification attempt (real check-in, check-out,
-- enrollment, and Admin self-test) with exact AWS Rekognition API call counts and
-- regional USD cost estimates. Admin test rows are explicitly flagged is_test = TRUE
-- so they appear in Admin logs and AWS cost reports without ever affecting payroll.

CREATE TABLE IF NOT EXISTS teacher_face_verification_events (
  id BIGSERIAL PRIMARY KEY,
  event_type VARCHAR(30) NOT NULL, -- 'check_in' | 'check_out' | 'admin_test' | 'enrollment'
  is_test BOOLEAN NOT NULL DEFAULT FALSE,
  actor_user_id BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  target_teacher_id BIGINT NULL REFERENCES users(id) ON DELETE SET NULL,
  session_id BIGINT NULL REFERENCES class_sessions(id) ON DELETE SET NULL,
  provider VARCHAR(40) NOT NULL DEFAULT 'unknown',
  aws_region VARCHAR(40) NULL,
  liveness_session_id VARCHAR(160) NULL,
  passed BOOLEAN NOT NULL DEFAULT FALSE,
  liveness_passed BOOLEAN NULL,
  liveness_confidence NUMERIC(5,2) NULL,
  face_matched BOOLEAN NULL,
  face_similarity NUMERIC(5,2) NULL,
  reason TEXT NOT NULL DEFAULT '',
  latency_ms INT NULL,
  photo_r2_key TEXT NULL,
  aws_liveness_checks INT NOT NULL DEFAULT 0,
  aws_compare_faces_calls INT NOT NULL DEFAULT 0,
  aws_detect_faces_calls INT NOT NULL DEFAULT 0,
  estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
  ip_address VARCHAR(80) NULL,
  user_agent TEXT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_tfve_created_at
  ON teacher_face_verification_events (created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tfve_target_teacher_created
  ON teacher_face_verification_events (target_teacher_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_tfve_event_type_test
  ON teacher_face_verification_events (event_type, is_test, created_at DESC);
