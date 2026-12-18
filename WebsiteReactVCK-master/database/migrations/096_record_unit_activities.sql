CREATE TABLE IF NOT EXISTS record_read_confirmations (
  profile_id BIGINT NOT NULL REFERENCES video_course_profiles(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  unit_type TEXT NOT NULL CHECK (unit_type IN ('lesson','class_session')),
  unit_id BIGINT NOT NULL,
  confirmed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(profile_id,user_id,unit_type,unit_id)
);

ALTER TABLE quizzes ADD COLUMN IF NOT EXISTS video_gate TEXT NOT NULL DEFAULT 'none'
  CHECK (video_gate IN ('none','submit','pass'));
CREATE TABLE IF NOT EXISTS record_unit_surveys (
  id BIGSERIAL PRIMARY KEY,
  lesson_id BIGINT UNIQUE REFERENCES lessons(id) ON DELETE CASCADE,
  class_session_id BIGINT UNIQUE REFERENCES class_sessions(id) ON DELETE CASCADE,
  prompt TEXT NOT NULL,
  enabled BOOLEAN NOT NULL DEFAULT TRUE,
  CHECK (num_nonnulls(lesson_id,class_session_id)=1)
);
CREATE TABLE IF NOT EXISTS record_survey_responses (
  survey_id BIGINT NOT NULL REFERENCES record_unit_surveys(id) ON DELETE CASCADE,
  profile_id BIGINT NOT NULL REFERENCES video_course_profiles(id) ON DELETE CASCADE,
  user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  feedback TEXT NOT NULL DEFAULT '',
  submitted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY(survey_id,profile_id,user_id)
);
