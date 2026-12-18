CREATE TABLE IF NOT EXISTS record_issue_reports (
 id bigserial PRIMARY KEY,
 reporter_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 course_id bigint NOT NULL REFERENCES courses(id) ON DELETE CASCADE,
 profile_id bigint REFERENCES video_course_profiles(id) ON DELETE CASCADE,
 unit_type text NOT NULL CHECK(unit_type IN ('lesson','class_session','quiz')),
 unit_id bigint NOT NULL,
 quiz_id bigint,
 attempt_id bigint,
 question_id bigint,
 question_number integer,
 category text NOT NULL CHECK(category IN ('answer','question','solution','video','material','other')),
 message text NOT NULL CHECK(char_length(message) BETWEEN 1 AND 2000),
 status text NOT NULL DEFAULT 'open' CHECK(status IN ('open','reviewing','resolved')),
 reply text CHECK(char_length(reply)<=2000),
 handled_by bigint REFERENCES users(id) ON DELETE SET NULL,
 created_at timestamptz NOT NULL DEFAULT now(),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE UNIQUE INDEX IF NOT EXISTS record_issue_pending_question
 ON record_issue_reports(reporter_id,quiz_id,question_id) WHERE status <> 'resolved' AND question_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS record_issue_pending_unit
 ON record_issue_reports(reporter_id,course_id,unit_type,unit_id,category,md5(message))
 WHERE status <> 'resolved' AND question_id IS NULL;
CREATE INDEX IF NOT EXISTS record_issue_inbox ON record_issue_reports(course_id,status,created_at DESC);
