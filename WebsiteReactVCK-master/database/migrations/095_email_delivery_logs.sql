-- Migration 095: Unified Email Delivery Audit Logs & Outbox Retry Controls
-- Records every outbound transactional/notification email across Web & Worker
-- so Admins can inspect who received what, for which class, why, and delivery status.

CREATE TABLE IF NOT EXISTS email_delivery_logs (
  id BIGSERIAL PRIMARY KEY,
  source_ref VARCHAR(160) UNIQUE,

  -- Recipient ("gửi cho ai")
  recipient_email VARCHAR(320) NOT NULL,
  recipient_name VARCHAR(255),
  recipient_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  recipient_role VARCHAR(40),

  -- Class / Course / Session / Entity context ("cho lớp nào")
  live_class_id BIGINT REFERENCES live_classes(id) ON DELETE SET NULL,
  class_title VARCHAR(255),
  course_id BIGINT REFERENCES courses(id) ON DELETE SET NULL,
  course_title VARCHAR(255),
  class_session_id BIGINT REFERENCES class_sessions(id) ON DELETE SET NULL,
  session_title VARCHAR(255),
  entity_type VARCHAR(60),
  entity_id BIGINT,
  entity_title VARCHAR(255),

  -- Reason & Content ("gửi vì cái gì")
  category VARCHAR(60) NOT NULL DEFAULT 'general',
  event_type VARCHAR(100) NOT NULL DEFAULT 'email.general',
  template_name VARCHAR(100),
  trigger_source VARCHAR(80) NOT NULL DEFAULT 'web',
  reason_label VARCHAR(255),
  subject VARCHAR(500) NOT NULL,
  action_url TEXT,

  -- Delivery outcome
  status VARCHAR(24) NOT NULL DEFAULT 'sent'
    CHECK (status IN ('sent', 'failed', 'mock', 'skipped')),
  provider VARCHAR(32) NOT NULL DEFAULT 'brevo',
  provider_message_id VARCHAR(255),
  error_message TEXT,
  actor_user_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  sent_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_created
  ON email_delivery_logs (created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_status_created
  ON email_delivery_logs (status, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_category_created
  ON email_delivery_logs (category, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_class_created
  ON email_delivery_logs (live_class_id, created_at DESC)
  WHERE live_class_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_recipient_email
  ON email_delivery_logs (LOWER(recipient_email), created_at DESC);

CREATE INDEX IF NOT EXISTS idx_email_delivery_logs_recipient_user
  ON email_delivery_logs (recipient_user_id, created_at DESC)
  WHERE recipient_user_id IS NOT NULL;

-- Add bounded retry & backoff columns to notification_outbox (fixes infinite 5-min retry loop on failed reminders)
ALTER TABLE notification_outbox
  ADD COLUMN IF NOT EXISTS retry_count INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ;

-- Idempotent historical backfill from quiz_close_report_deliveries so Admin sees past quiz close emails immediately
DO $$
BEGIN
  IF to_regclass('public.quiz_close_report_deliveries') IS NOT NULL
     AND to_regclass('public.quiz_close_reports') IS NOT NULL THEN
    INSERT INTO email_delivery_logs (
      source_ref,
      recipient_email,
      recipient_name,
      recipient_user_id,
      recipient_role,
      live_class_id,
      class_title,
      course_id,
      course_title,
      class_session_id,
      session_title,
      entity_type,
      entity_id,
      entity_title,
      category,
      event_type,
      template_name,
      trigger_source,
      reason_label,
      subject,
      status,
      provider,
      provider_message_id,
      error_message,
      metadata,
      sent_at,
      created_at
    )
    SELECT
      'backfill:qcrd:' || d.id::text AS source_ref,
      d.recipient_email,
      d.recipient_name,
      d.user_id,
      CASE
        WHEN d.recipient_role = 'admin' THEN 'admin'
        ELSE 'teacher'
      END AS recipient_role,
      q.live_class_id,
      COALESCE(lc.title, r.snapshot->'quiz'->>'classTitle') AS class_title,
      COALESCE(q.course_id, lc.course_id) AS course_id,
      COALESCE(c.title, c.name) AS course_title,
      q.class_session_id,
      COALESCE(cs.title, r.snapshot->'quiz'->>'sessionTitle') AS session_title,
      'quiz' AS entity_type,
      r.quiz_id AS entity_id,
      COALESCE(q.title, r.snapshot->'quiz'->>'title', 'Quiz #' || r.quiz_id::text) AS entity_title,
      'quiz_close_report' AS category,
      CASE WHEN r.report_kind = 'final' THEN 'quiz.close_report_final' ELSE 'quiz.close_report' END AS event_type,
      'sendQuizClosedReportEmail' AS template_name,
      'worker' AS trigger_source,
      CASE
        WHEN r.report_kind = 'final' THEN 'Báo cáo tổng kết Quiz (bản hoàn tất sau chấm tự luận)'
        WHEN COALESCE((r.snapshot->'report'->>'provisional')::boolean, FALSE) THEN 'Báo cáo tổng kết Quiz tạm thời (còn tự luận chờ chấm)'
        ELSE 'Báo cáo tổng kết khi Quiz đóng'
      END AS reason_label,
      '[Moly Course] ' || CASE WHEN COALESCE((r.snapshot->'report'->>'provisional')::boolean, FALSE) THEN 'Báo cáo tạm thời' ELSE 'Báo cáo hoàn tất' END
        || ' quiz: ' || COALESCE(q.title, r.snapshot->'quiz'->>'title', 'Quiz #' || r.quiz_id::text)
        || CASE WHEN COALESCE(lc.title, r.snapshot->'quiz'->>'classTitle') IS NOT NULL
                THEN ' - ' || COALESCE(lc.title, r.snapshot->'quiz'->>'classTitle')
                ELSE '' END AS subject,
      CASE
        WHEN d.provider_message_id LIKE 'mock-%' THEN 'mock'
        WHEN d.status = 'sent' THEN 'sent'
        ELSE 'failed'
      END AS status,
      'brevo' AS provider,
      d.provider_message_id,
      d.last_error,
      jsonb_build_object(
        'backfilled', TRUE,
        'reportId', r.id,
        'reportKind', r.report_kind,
        'originalRecipientRole', d.recipient_role,
        'attempts', d.attempts
      ) AS metadata,
      d.sent_at,
      COALESCE(d.sent_at, d.created_at) AS created_at
    FROM quiz_close_report_deliveries d
    JOIN quiz_close_reports r ON r.id = d.report_id
    LEFT JOIN quizzes q ON q.id = r.quiz_id
    LEFT JOIN live_classes lc ON lc.id = q.live_class_id
    LEFT JOIN courses c ON c.id = COALESCE(q.course_id, lc.course_id)
    LEFT JOIN class_sessions cs ON cs.id = q.class_session_id
    WHERE d.status IN ('sent', 'failed')
    ON CONFLICT (source_ref) DO NOTHING;
  END IF;
END $$;

-- Idempotent historical backfill from notification_outbox for 12-hour homework reminder emails
DO $$
BEGIN
  IF to_regclass('public.notification_outbox') IS NOT NULL THEN
    INSERT INTO email_delivery_logs (
      source_ref,
      recipient_email,
      recipient_name,
      recipient_user_id,
      recipient_role,
      live_class_id,
      class_title,
      course_id,
      course_title,
      class_session_id,
      session_title,
      entity_type,
      entity_id,
      entity_title,
      category,
      event_type,
      template_name,
      trigger_source,
      reason_label,
      subject,
      status,
      provider,
      provider_message_id,
      error_message,
      metadata,
      sent_at,
      created_at
    )
    SELECT
      'backfill:outbox:' || o.id::text AS source_ref,
      u.email AS recipient_email,
      COALESCE(NULLIF(sp.full_name, ''), u.username, u.email) AS recipient_name,
      u.id AS recipient_user_id,
      'student' AS recipient_role,
      COALESCE(q.live_class_id, a.live_class_id) AS live_class_id,
      lc.title AS class_title,
      COALESCE(q.course_id, a.course_id, lc.course_id) AS course_id,
      COALESCE(c.title, c.name) AS course_title,
      COALESCE(q.class_session_id, a.class_session_id) AS class_session_id,
      cs.title AS session_title,
      CASE WHEN o.event_type = 'quiz.due_12h' THEN 'quiz' ELSE 'assignment' END AS entity_type,
      CASE
        WHEN (o.payload->>'itemId') ~ '^\d+$' THEN (o.payload->>'itemId')::bigint
        ELSE NULL
      END AS entity_id,
      COALESCE(q.title, a.title, 'Bài tập về nhà') AS entity_title,
      CASE WHEN o.event_type = 'quiz.due_12h' THEN 'quiz_reminder_12h' ELSE 'assignment_reminder_12h' END AS category,
      o.event_type,
      'sendHomeworkDueReminderEmail' AS template_name,
      'worker' AS trigger_source,
      CASE
        WHEN o.event_type = 'quiz.due_12h' THEN 'Nhắc hạn nộp Quiz về nhà (trước 12 giờ)'
        ELSE 'Nhắc hạn nộp Bài tập về nhà (trước 12 giờ)'
      END AS reason_label,
      '[Moly Course] Nhắc nhẹ: ' || COALESCE(q.title, a.title, 'Bài tập về nhà') || ' sắp đến hạn rồi 🌷' AS subject,
      CASE
        WHEN o.payload->>'providerMessageId' LIKE 'mock-%' THEN 'mock'
        WHEN o.status = 'delivered' THEN 'sent'
        ELSE 'failed'
      END AS status,
      'brevo' AS provider,
      o.payload->>'providerMessageId' AS provider_message_id,
      o.payload->>'lastError' AS error_message,
      jsonb_build_object(
        'backfilled', TRUE,
        'outboxId', o.id,
        'dueDate', o.payload->>'dueDate'
      ) AS metadata,
      o.delivered_at AS sent_at,
      COALESCE(o.delivered_at, o.created_at) AS created_at
    FROM notification_outbox o
    JOIN users u ON u.id = COALESCE(
      CASE WHEN (o.payload->>'userId') ~ '^\d+$' THEN (o.payload->>'userId')::bigint ELSE NULL END,
      o.recipient_ids[1]
    )
    LEFT JOIN student_profiles sp ON sp.user_id = u.id
    LEFT JOIN quizzes q
      ON o.event_type = 'quiz.due_12h'
     AND (o.payload->>'itemId') ~ '^\d+$'
     AND q.id = (o.payload->>'itemId')::bigint
    LEFT JOIN assignments a
      ON o.event_type = 'assignment.due_12h'
     AND (o.payload->>'itemId') ~ '^\d+$'
     AND a.id = (o.payload->>'itemId')::bigint
    LEFT JOIN live_classes lc ON lc.id = COALESCE(q.live_class_id, a.live_class_id)
    LEFT JOIN courses c ON c.id = COALESCE(q.course_id, a.course_id, lc.course_id)
    LEFT JOIN class_sessions cs ON cs.id = COALESCE(q.class_session_id, a.class_session_id)
    WHERE o.event_type IN ('quiz.due_12h', 'assignment.due_12h')
      AND o.status IN ('delivered', 'failed')
      AND u.email IS NOT NULL
      AND TRIM(u.email) <> ''
    ON CONFLICT (source_ref) DO NOTHING;
  END IF;
END $$;
