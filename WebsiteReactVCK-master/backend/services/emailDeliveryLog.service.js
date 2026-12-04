import { pool } from "../db/connect.js";

export const EMAIL_CATEGORIES = Object.freeze([
  { key: "quiz_published", label: "Công bố Quiz mới" },
  { key: "content_reuse", label: "Tái sử dụng học liệu / Quiz" },
  { key: "homework_assigned", label: "Giao bài tập về nhà" },
  { key: "quiz_reminder_12h", label: "Nhắc hạn Quiz (12h)" },
  { key: "assignment_reminder_12h", label: "Nhắc hạn BTVN (12h)" },
  { key: "quiz_close_report", label: "Báo cáo tổng kết đóng Quiz" },
  { key: "grading", label: "Thông báo chấm điểm" },
  { key: "enrollment", label: "Ghi danh & Mở quyền lớp/khóa" },
  { key: "auth", label: "Tài khoản & Mã OTP" },
  { key: "admin_test", label: "Email kiểm tra (Admin)" },
  { key: "general", label: "Thông báo chung" },
]);

export const EMAIL_CATEGORY_LABELS = Object.freeze(
  Object.fromEntries(EMAIL_CATEGORIES.map((item) => [item.key, item.label])),
);

export const EMAIL_STATUS_LABELS = Object.freeze({
  sent: "Đã gửi",
  failed: "Thất bại",
  mock: "Mock (chưa gửi thật)",
  skipped: "Đã bỏ qua",
});

export const EMAIL_ROLE_LABELS = Object.freeze({
  student: "Học viên",
  teacher: "Giảng viên",
  admin: "Quản trị viên",
  guest: "Khách / Chưa đăng ký",
  system: "Hệ thống",
});

export const EMAIL_TRIGGER_LABELS = Object.freeze({
  web: "Web App",
  worker: "Worker tự động",
  reuse: "Tái sử dụng lớp cũ",
  admin_test: "Admin kiểm tra",
  moly_webhook: "Moly Webhook",
  management_sync: "Đồng bộ Management",
  brevo_sync: "Lịch sử Brevo",
});

const clampStr = (value, maxLength) => {
  if (value === undefined || value === null) return null;
  const text = String(value).trim();
  if (!text) return null;
  return text.length > maxLength ? text.slice(0, maxLength) : text;
};

const toPositiveBigIntOrNull = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const num = Number(value);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
};

export const normalizeRecipientRole = (rawRole) => {
  const normalized = String(rawRole || "").trim().toLowerCase();
  if (!normalized) return null;
  if (["student", "user", "learner"].includes(normalized)) return "student";
  if (["teacher", "creator", "instructor", "lead_instructor", "quiz_instructor", "class_teacher"].includes(normalized)) {
    return "teacher";
  }
  if (normalized === "admin") return "admin";
  if (normalized === "guest") return "guest";
  return normalized.slice(0, 40);
};

const isRunningInTestRunner = () => (
  process.env.NODE_ENV === "test"
  || process.execArgv.some((arg) => arg === "--test" || arg.startsWith("--test-"))
  || process.argv.some((arg) => arg === "--test")
);

const shouldSkipDefaultDbLogging = (customDb) => {
  if (customDb) return false;
  if (isRunningInTestRunner()) return true;
  if (!process.env.DATABASE_URL?.trim()) return true;
  if (process.env.DISABLE_EMAIL_DELIVERY_LOGGING === "true") return true;
  return false;
};

/**
 * Best-effort audit persistence for every outbound email attempt.
 * Never throws so email delivery or callers are never disrupted if logging fails.
 */
export const recordEmailDeliveryLog = async (entry = {}, { db = null } = {}) => {
  if (shouldSkipDefaultDbLogging(db)) return null;
  const runner = db || pool;
  if (!runner || typeof runner.query !== "function") return null;

  const recipientEmail = clampStr(entry.recipientEmail || entry.email || entry.to, 320);
  const subject = clampStr(entry.subject, 500) || "(Không có tiêu đề)";
  if (!recipientEmail) return null;

  const status = ["sent", "failed", "mock", "skipped"].includes(entry.status) ? entry.status : "sent";
  const category = clampStr(entry.category, 60) || "general";
  const eventType = clampStr(entry.eventType, 100) || `email.${category}`;
  const triggerSource = clampStr(entry.triggerSource, 80) || "web";
  const normalizedRole = normalizeRecipientRole(entry.recipientRole);
  const metadata = entry.metadata && typeof entry.metadata === "object" ? { ...entry.metadata } : {};
  if (entry.recipientRole && normalizedRole && String(entry.recipientRole).toLowerCase() !== normalizedRole) {
    metadata.originalRecipientRole = String(entry.recipientRole);
  }

  try {
    const result = await runner.query(
      `INSERT INTO email_delivery_logs (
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
         action_url,
         status,
         provider,
         provider_message_id,
         error_message,
         actor_user_id,
         metadata,
         sent_at
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9, $10,
         $11, $12, $13, $14, $15,
         $16, $17, $18, $19, $20,
         $21, $22, $23, $24, $25,
         $26, $27::jsonb, $28
       )
       RETURNING id, status, created_at`,
      [
        clampStr(entry.sourceRef, 160),
        recipientEmail.toLowerCase(),
        clampStr(entry.recipientName || entry.toName, 255),
        toPositiveBigIntOrNull(entry.recipientUserId),
        normalizedRole,
        toPositiveBigIntOrNull(entry.liveClassId),
        clampStr(entry.classTitle, 255),
        toPositiveBigIntOrNull(entry.courseId),
        clampStr(entry.courseTitle, 255),
        toPositiveBigIntOrNull(entry.classSessionId),
        clampStr(entry.sessionTitle, 255),
        clampStr(entry.entityType, 60),
        toPositiveBigIntOrNull(entry.entityId),
        clampStr(entry.entityTitle, 255),
        category,
        eventType,
        clampStr(entry.templateName, 100),
        triggerSource,
        clampStr(entry.reasonLabel, 255) || EMAIL_CATEGORY_LABELS[category] || "Gửi email thông báo",
        subject,
        clampStr(entry.actionUrl, 2000),
        status,
        clampStr(entry.provider, 32) || "brevo",
        clampStr(entry.providerMessageId, 255),
        clampStr(entry.errorMessage, 2000),
        toPositiveBigIntOrNull(entry.actorUserId),
        JSON.stringify(metadata),
        status === "sent" || status === "mock" ? (entry.sentAt || new Date()) : null,
      ],
    );
    return result.rows[0] || null;
  } catch (error) {
    // Ignore missing table (42P01) or mock DBs in unit tests without disrupting email flow
    if (error?.code !== "42P01" && process.env.NODE_ENV !== "test") {
      console.error("[EmailDeliveryLog] Failed to record email log:", error?.message || error);
    }
    return null;
  }
};

const parseIsoDateBoundary = (rawDate, endOfDay = false) => {
  if (!rawDate || typeof rawDate !== "string") return null;
  const trimmed = rawDate.trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return null;
  // Use Vietnam timezone (+07:00) so Admin date picker matches local school day
  const suffix = endOfDay ? "T23:59:59.999+07:00" : "T00:00:00.000+07:00";
  const parsed = new Date(`${trimmed}${suffix}`);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
};

const buildEmailReportWhereClause = (filters = {}) => {
  const conditions = [];
  const params = [];

  const status = String(filters.status || "").trim().toLowerCase();
  if (status && status !== "all" && ["sent", "failed", "mock", "skipped"].includes(status)) {
    params.push(status);
    conditions.push(`l.status = $${params.length}`);
  }

  const category = String(filters.category || "").trim().toLowerCase();
  if (category && category !== "all") {
    params.push(category);
    conditions.push(`l.category = $${params.length}`);
  }

  const classIdRaw = String(filters.classId || "").trim().toLowerCase();
  if (classIdRaw === "none") {
    conditions.push("l.live_class_id IS NULL AND l.course_id IS NULL");
  } else if (classIdRaw === "record") {
    conditions.push(`(
      l.event_type IN ('course.record_granted', 'class.record_granted')
      OR LOWER(COALESCE(l.metadata->>'learningMode', '')) = 'recording'
      OR LOWER(COALESCE(l.class_title, '')) LIKE '%record%'
      OR LOWER(COALESCE(l.course_title, '')) LIKE '%record%'
      OR LOWER(COALESCE(l.reason_label, '')) LIKE '%record%'
    )`);
  } else if (classIdRaw.startsWith("course:") && /^\d+$/.test(classIdRaw.slice(7))) {
    params.push(Number(classIdRaw.slice(7)));
    conditions.push(`l.course_id = $${params.length}`);
  } else if (classIdRaw && classIdRaw !== "all" && /^\d+$/.test(classIdRaw)) {
    params.push(Number(classIdRaw));
    conditions.push(`l.live_class_id = $${params.length}`);
  }

  const recipientRole = String(filters.recipientRole || "").trim().toLowerCase();
  if (recipientRole && recipientRole !== "all") {
    params.push(recipientRole);
    conditions.push(`l.recipient_role = $${params.length}`);
  }

  const triggerSource = String(filters.triggerSource || "").trim().toLowerCase();
  if (triggerSource && triggerSource !== "all") {
    params.push(triggerSource);
    conditions.push(`l.trigger_source = $${params.length}`);
  }

  const fromIso = parseIsoDateBoundary(filters.from, false);
  if (fromIso) {
    params.push(fromIso);
    conditions.push(`l.created_at >= $${params.length}::timestamptz`);
  }

  const toIso = parseIsoDateBoundary(filters.to, true);
  if (toIso) {
    params.push(toIso);
    conditions.push(`l.created_at <= $${params.length}::timestamptz`);
  }

  const search = String(filters.search || "").trim();
  if (search) {
    params.push(`%${search}%`);
    const idx = params.length;
    conditions.push(`(
      l.recipient_email ILIKE $${idx}
      OR COALESCE(l.recipient_name, '') ILIKE $${idx}
      OR COALESCE(l.subject, '') ILIKE $${idx}
      OR COALESCE(l.class_title, '') ILIKE $${idx}
      OR COALESCE(l.course_title, '') ILIKE $${idx}
      OR COALESCE(l.session_title, '') ILIKE $${idx}
      OR COALESCE(l.entity_title, '') ILIKE $${idx}
      OR COALESCE(l.reason_label, '') ILIKE $${idx}
      OR COALESCE(l.error_message, '') ILIKE $${idx}
      OR COALESCE(l.provider_message_id, '') ILIKE $${idx}
    )`);
  }

  const whereSql = conditions.length > 0 ? `WHERE ${conditions.join(" AND ")}` : "";
  return { whereSql, params };
};

const isRecordEmailRow = (row) => {
  const metaMode = String(row.metadata?.learningMode || "").toLowerCase();
  if (metaMode === "recording") return true;
  if (["course.record_granted", "class.record_granted"].includes(row.event_type)) return true;
  return /record/i.test(`${row.class_title || ""} ${row.course_title || ""} ${row.reason_label || ""}`);
};

const serializeLogRow = (row) => ({
  id: Number(row.id),
  recipientEmail: row.recipient_email,
  recipientName: row.recipient_name || row.recipient_user_name || null,
  recipientUserId: row.recipient_user_id ? Number(row.recipient_user_id) : null,
  recipientRole: row.recipient_role || null,
  recipientRoleLabel: EMAIL_ROLE_LABELS[row.recipient_role] || row.recipient_role || "Khác",
  liveClassId: row.live_class_id ? Number(row.live_class_id) : null,
  classTitle: row.class_title || row.live_class_title || null,
  courseId: row.course_id ? Number(row.course_id) : null,
  courseTitle: row.course_title || row.resolved_course_title || null,
  isRecord: isRecordEmailRow(row),
  classSessionId: row.class_session_id ? Number(row.class_session_id) : null,
  sessionTitle: row.session_title || null,
  entityType: row.entity_type || null,
  entityId: row.entity_id ? Number(row.entity_id) : null,
  entityTitle: row.entity_title || null,
  category: row.category || "general",
  categoryLabel: EMAIL_CATEGORY_LABELS[row.category] || row.category || "Khác",
  eventType: row.event_type || "email.general",
  templateName: row.template_name || null,
  triggerSource: row.trigger_source || "web",
  triggerSourceLabel: EMAIL_TRIGGER_LABELS[row.trigger_source] || row.trigger_source || "Hệ thống",
  reasonLabel: row.reason_label || EMAIL_CATEGORY_LABELS[row.category] || "Gửi email thông báo",
  subject: row.subject,
  actionUrl: row.action_url || null,
  status: row.status,
  statusLabel: EMAIL_STATUS_LABELS[row.status] || row.status,
  provider: row.provider || "brevo",
  providerMessageId: row.provider_message_id || null,
  errorMessage: row.error_message || null,
  actorUserId: row.actor_user_id ? Number(row.actor_user_id) : null,
  actorName: row.actor_name || null,
  metadata: row.metadata || {},
  sentAt: row.sent_at || null,
  createdAt: row.created_at,
});

export const listEmailDeliveryReports = async (db = pool, filters = {}) => {
  const page = Math.max(1, Number.parseInt(filters.page, 10) || 1);
  const limit = Math.min(100, Math.max(1, Number.parseInt(filters.limit, 10) || 25));
  const offset = (page - 1) * limit;

  const { whereSql, params } = buildEmailReportWhereClause(filters);

  const [summaryRes, byCategoryRes, byClassRes, listRes, classesRes, coursesRes] = await Promise.all([
    db.query(
      `SELECT
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE l.status = 'sent')::int AS sent,
         COUNT(*) FILTER (WHERE l.status = 'failed')::int AS failed,
         COUNT(*) FILTER (WHERE l.status = 'mock')::int AS mock,
         COUNT(*) FILTER (WHERE l.status = 'skipped')::int AS skipped,
         COUNT(DISTINCT LOWER(l.recipient_email))::int AS unique_recipients,
         COUNT(*) FILTER (WHERE l.status = 'sent' AND l.created_at >= NOW() - INTERVAL '24 hours')::int AS last_24h_sent,
         COUNT(*) FILTER (WHERE l.status = 'sent' AND l.created_at >= NOW() - INTERVAL '7 days')::int AS last_7d_sent
       FROM email_delivery_logs l
       ${whereSql}`,
      params,
    ),
    db.query(
      `SELECT
         l.category,
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE l.status = 'sent')::int AS sent,
         COUNT(*) FILTER (WHERE l.status = 'failed')::int AS failed,
         COUNT(*) FILTER (WHERE l.status = 'mock')::int AS mock
       FROM email_delivery_logs l
       ${whereSql}
       GROUP BY l.category
       ORDER BY total DESC, l.category ASC`,
      params,
    ),
    db.query(
      `SELECT
         l.live_class_id,
         CASE WHEN l.live_class_id IS NULL THEN l.course_id ELSE NULL END AS standalone_course_id,
         BOOL_OR(
           l.event_type IN ('course.record_granted', 'class.record_granted')
           OR LOWER(COALESCE(l.metadata->>'learningMode', '')) = 'recording'
           OR LOWER(COALESCE(l.class_title, '')) LIKE '%record%'
         ) AS has_record,
         COALESCE(
           MAX(lc.title),
           MAX(l.class_title),
           MAX(COALESCE(c.title, c.name)),
           MAX(l.course_title),
           'Hệ thống / Không gắn lớp'
         ) AS class_title,
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE l.status = 'sent')::int AS sent,
         COUNT(*) FILTER (WHERE l.status = 'failed')::int AS failed
       FROM email_delivery_logs l
       LEFT JOIN live_classes lc ON lc.id = l.live_class_id
       LEFT JOIN courses c ON c.id = l.course_id
       ${whereSql}
       GROUP BY l.live_class_id, CASE WHEN l.live_class_id IS NULL THEN l.course_id ELSE NULL END
       ORDER BY total DESC
       LIMIT 12`,
      params,
    ),
    db.query(
      `SELECT
         l.*,
         lc.title AS live_class_title,
         COALESCE(c.title, c.name) AS resolved_course_title,
         COALESCE(NULLIF(sp.full_name, ''), ru.username) AS recipient_user_name,
         COALESCE(NULLIF(au.management_display_name, ''), au.username, au.email) AS actor_name
       FROM email_delivery_logs l
       LEFT JOIN live_classes lc ON lc.id = l.live_class_id
       LEFT JOIN courses c ON c.id = l.course_id
       LEFT JOIN users ru ON ru.id = l.recipient_user_id
       LEFT JOIN student_profiles sp ON sp.user_id = ru.id
       LEFT JOIN users au ON au.id = l.actor_user_id
       ${whereSql}
       ORDER BY l.created_at DESC, l.id DESC
       LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
      [...params, limit, offset],
    ),
    db.query(
      `SELECT lc.id, lc.title, lc.status, COALESCE(c.title, c.name) AS course_title
       FROM live_classes lc
       LEFT JOIN courses c ON c.id = lc.course_id
       ORDER BY (lc.status = 'active') DESC, lc.id DESC
       LIMIT 200`,
    ),
    db.query(
      `SELECT DISTINCT c.id, COALESCE(c.title, c.name) AS title,
              EXISTS (
                SELECT 1 FROM video_course_profiles vcp
                WHERE vcp.course_id = c.id AND vcp.deleted_at IS NULL
              ) AS is_record_course
       FROM courses c
       WHERE EXISTS (
         SELECT 1 FROM video_course_profiles vcp
         WHERE vcp.course_id = c.id AND vcp.deleted_at IS NULL
       )
       OR EXISTS (
         SELECT 1 FROM email_delivery_logs el WHERE el.course_id = c.id
       )
       ORDER BY is_record_course DESC, c.id DESC
       LIMIT 100`,
    ),
  ]);

  const rawSummary = summaryRes.rows[0] || {};
  const total = Number(rawSummary.total || 0);
  const sent = Number(rawSummary.sent || 0);
  const failed = Number(rawSummary.failed || 0);
  const attempted = sent + failed;

  return {
    summary: {
      total,
      sent,
      failed,
      mock: Number(rawSummary.mock || 0),
      skipped: Number(rawSummary.skipped || 0),
      successRate: attempted > 0 ? Math.round((sent / attempted) * 1000) / 10 : null,
      uniqueRecipients: Number(rawSummary.unique_recipients || 0),
      last24hSent: Number(rawSummary.last_24h_sent || 0),
      last7dSent: Number(rawSummary.last_7d_sent || 0),
    },
    byCategory: byCategoryRes.rows.map((r) => ({
      category: r.category,
      label: EMAIL_CATEGORY_LABELS[r.category] || r.category,
      total: Number(r.total || 0),
      sent: Number(r.sent || 0),
      failed: Number(r.failed || 0),
      mock: Number(r.mock || 0),
    })),
    byClass: byClassRes.rows.map((r) => ({
      filterKey: r.live_class_id
        ? String(r.live_class_id)
        : r.standalone_course_id
          ? `course:${r.standalone_course_id}`
          : "none",
      liveClassId: r.live_class_id ? Number(r.live_class_id) : null,
      courseId: r.standalone_course_id ? Number(r.standalone_course_id) : null,
      isRecord: Boolean(r.has_record),
      classTitle: r.class_title,
      total: Number(r.total || 0),
      sent: Number(r.sent || 0),
      failed: Number(r.failed || 0),
    })),
    logs: listRes.rows.map(serializeLogRow),
    pagination: {
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    },
    filterOptions: {
      classes: classesRes.rows.map((c) => ({
        id: Number(c.id),
        title: c.title,
        status: c.status,
        courseTitle: c.course_title || null,
      })),
      courses: coursesRes.rows.map((c) => ({
        id: Number(c.id),
        title: c.title,
        isRecordCourse: Boolean(c.is_record_course),
      })),
      categories: EMAIL_CATEGORIES,
    },
  };
};

export const getEmailDeliveryReportDetail = async (db = pool, id) => {
  const logId = toPositiveBigIntOrNull(id);
  if (!logId) return null;
  const res = await db.query(
    `SELECT
       l.*,
       lc.title AS live_class_title,
       COALESCE(c.title, c.name) AS resolved_course_title,
       COALESCE(NULLIF(sp.full_name, ''), ru.username) AS recipient_user_name,
       COALESCE(NULLIF(au.management_display_name, ''), au.username, au.email) AS actor_name
     FROM email_delivery_logs l
     LEFT JOIN live_classes lc ON lc.id = l.live_class_id
     LEFT JOIN courses c ON c.id = l.course_id
     LEFT JOIN users ru ON ru.id = l.recipient_user_id
     LEFT JOIN student_profiles sp ON sp.user_id = ru.id
     LEFT JOIN users au ON au.id = l.actor_user_id
     WHERE l.id = $1`,
    [logId],
  );
  return res.rows[0] ? serializeLogRow(res.rows[0]) : null;
};

export const fetchEmailDeliveryReportsForExport = async (db = pool, filters = {}, { maxRows = 5000 } = {}) => {
  const { whereSql, params } = buildEmailReportWhereClause(filters);
  const res = await db.query(
    `SELECT
       l.*,
       lc.title AS live_class_title,
       COALESCE(c.title, c.name) AS resolved_course_title,
       COALESCE(NULLIF(sp.full_name, ''), ru.username) AS recipient_user_name,
       COALESCE(NULLIF(au.management_display_name, ''), au.username, au.email) AS actor_name
     FROM email_delivery_logs l
     LEFT JOIN live_classes lc ON lc.id = l.live_class_id
     LEFT JOIN courses c ON c.id = l.course_id
     LEFT JOIN users ru ON ru.id = l.recipient_user_id
     LEFT JOIN student_profiles sp ON sp.user_id = ru.id
     LEFT JOIN users au ON au.id = l.actor_user_id
     ${whereSql}
     ORDER BY l.created_at DESC, l.id DESC
     LIMIT $${params.length + 1}`,
    [...params, Math.min(Math.max(1, maxRows), 10000)],
  );
  return res.rows.map(serializeLogRow);
};

const BREVO_EVENTS_API_URL = "https://api.brevo.com/v3/smtp/statistics/events";

const normalizeLookupKey = (value) =>
  String(value || "")
    .normalize("NFC")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ");

export const classifyMolyCourseSubject = (rawSubject = "") => {
  const subject = String(rawSubject || "").trim();
  const isMolyCourse = /moly\s*course/i.test(subject);
  if (!isMolyCourse) return { isMolyCourse: false };

  const clean = subject.replace(/^\[Moly Course\]\s*/i, "").trim();

  if (/^\[KIỂM TRA\]/i.test(clean)) {
    return {
      isMolyCourse: true,
      category: "admin_test",
      eventType: "admin.test_email",
      reasonLabel: "Email kiểm tra hệ thống",
      isRecord: /record/i.test(clean),
    };
  }

  // Record course / Live class enrollment notifications
  let m = clean.match(/^Chúc mừng bạn đã được mở khóa học Record:?\s*(.+)$/i);
  if (m) {
    const target = m[1].trim();
    return {
      isMolyCourse: true,
      category: "enrollment",
      eventType: "course.record_granted",
      reasonLabel: "Mở quyền khóa học Record",
      isRecord: true,
      extractedTarget: target,
      entityType: "course",
      entityTitle: target,
    };
  }

  m = clean.match(/^Chúc mừng bạn đã được thêm vào lớp(?:\s+học)?:?\s*(.+)$/i);
  if (m) {
    const target = m[1].trim();
    const isRecord = /record/i.test(target);
    return {
      isMolyCourse: true,
      category: "enrollment",
      eventType: isRecord ? "class.record_granted" : "class.membership_approved",
      reasonLabel: isRecord
        ? "Thêm học viên vào khóa học Record"
        : "Xác nhận thêm học viên vào lớp học",
      isRecord,
      extractedTarget: target,
      entityType: "class_enrollment",
      entityTitle: target,
    };
  }

  m = clean.match(/^Đăng ký thành công khóa học:?\s*(.*)$/i);
  if (m) {
    const target = m[1].trim() || null;
    const isRecord = /record/i.test(target || "");
    return {
      isMolyCourse: true,
      category: "enrollment",
      eventType: isRecord ? "course.record_granted" : "course.enrolled",
      reasonLabel: isRecord ? "Mở quyền khóa học Record" : "Xác nhận đăng ký / mở quyền khóa học",
      isRecord,
      extractedTarget: target,
      entityType: "course",
      entityTitle: target,
    };
  }

  // Homework quiz / assignment published
  m = clean.match(/^Quiz về nhà mới:\s*(.+?)(?:\s+-\s+Lớp\s+(.+))?$/i);
  if (m) {
    return {
      isMolyCourse: true,
      category: "quiz_published",
      eventType: "quiz.published",
      reasonLabel: "Công bố Quiz về nhà mới cho học viên",
      isRecord: false,
      extractedTarget: m[2]?.trim() || null,
      entityType: "quiz",
      entityTitle: m[1].trim(),
    };
  }

  m = clean.match(/^Bài tập về nhà mới:\s*(.+?)(?:\s+-\s+Lớp\s+(.+))?$/i);
  if (m) {
    return {
      isMolyCourse: true,
      category: "homework_assigned",
      eventType: "assignment.published",
      reasonLabel: "Giao bài tập về nhà mới",
      isRecord: false,
      extractedTarget: m[2]?.trim() || null,
      entityType: "assignment",
      entityTitle: m[1].trim(),
    };
  }

  // 12-hour reminder
  m = clean.match(/^Nhắc nhẹ:\s*(.+?)\s+sắp đến hạn/i);
  if (m) {
    return {
      isMolyCourse: true,
      category: "quiz_reminder_12h",
      eventType: "quiz.due_12h",
      reasonLabel: "Nhắc hạn nộp bài trước 12 giờ",
      isRecord: false,
      entityType: "quiz",
      entityTitle: m[1].trim(),
    };
  }

  // Quiz close report
  m = clean.match(/^Báo cáo (tạm thời|hoàn tất) quiz:\s*(.+?)(?:\s+-\s+(.+))?$/i);
  if (m) {
    return {
      isMolyCourse: true,
      category: "quiz_close_report",
      eventType: "quiz.close_report",
      reasonLabel: m[1].toLowerCase() === "tạm thời"
        ? "Báo cáo tổng kết Quiz tạm thời (còn tự luận chờ chấm)"
        : "Báo cáo tổng kết khi Quiz đóng",
      isRecord: false,
      extractedTarget: m[3]?.trim() || null,
      entityType: "quiz",
      entityTitle: m[2].trim(),
    };
  }

  // Grading
  m = clean.match(/^(?:Phần tự luận|Bài tập) đã được chấm:\s*(.+)$/i);
  if (m) {
    const isEssay = /^Phần tự luận/i.test(clean);
    return {
      isMolyCourse: true,
      category: "grading",
      eventType: isEssay ? "quiz.essay_graded" : "assignment.graded",
      reasonLabel: isEssay
        ? "Thông báo đã chấm điểm phần tự luận Quiz"
        : "Thông báo bài tập về nhà đã được chấm điểm",
      isRecord: false,
      entityType: isEssay ? "quiz_attempt" : "submission",
      entityTitle: m[1].trim(),
    };
  }

  // Auth / OTP / Welcome / Password
  if (/Mã xác thực đăng ký|Mã xác thực đặt lại mật khẩu|Mật khẩu tài khoản|Chào mừng bạn đến với nền tảng học tập Moly Course/i.test(clean)) {
    let reasonLabel = "Thông báo tài khoản";
    let eventType = "auth.email";
    if (/đăng ký tài khoản/i.test(clean)) {
      reasonLabel = "Gửi mã OTP xác thực đăng ký tài khoản";
      eventType = "auth.signup_otp";
    } else if (/đặt lại mật khẩu/i.test(clean)) {
      reasonLabel = "Gửi mã OTP đặt lại mật khẩu";
      eventType = "auth.password_reset_otp";
    } else if (/đã được thay đổi/i.test(clean)) {
      reasonLabel = "Thông báo tài khoản vừa đổi mật khẩu thành công";
      eventType = "auth.password_changed";
    } else if (/Chào mừng/i.test(clean)) {
      reasonLabel = "Chào mừng học viên hoàn tất đăng ký tài khoản";
      eventType = "auth.welcome";
    }
    return {
      isMolyCourse: true,
      category: "auth",
      eventType,
      reasonLabel,
      isRecord: false,
    };
  }

  return {
    isMolyCourse: true,
    category: "general",
    eventType: "email.general",
    reasonLabel: clean.slice(0, 200) || "Thông báo Moly Course",
    isRecord: /record/i.test(clean),
  };
};

const fetchBrevoEventsForType = async ({ apiKey, eventType, startDate, endDate, maxPages = 10, fetchImpl = fetch }) => {
  const items = [];
  const limit = 100;
  for (let page = 0; page < maxPages; page += 1) {
    const offset = page * limit;
    const qs = new URLSearchParams({
      limit: String(limit),
      offset: String(offset),
      startDate,
      endDate,
      event: eventType,
    });
    const res = await fetchImpl(`${BREVO_EVENTS_API_URL}?${qs.toString()}`, {
      headers: { "api-key": apiKey, accept: "application/json" },
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => "");
      throw new Error(`Brevo events API error (${res.status}): ${errText.slice(0, 200)}`);
    }
    const body = await res.json().catch(() => ({}));
    const batch = Array.isArray(body?.events) ? body.events : [];
    if (batch.length === 0) break;
    items.push(...batch);
    if (batch.length < limit) break;
  }
  return items;
};

/**
 * Đồng bộ lịch sử gửi email thực tế (tối đa 90 ngày gần nhất) từ Brevo API v3
 * vào bảng email_delivery_logs (lọc riêng các email của Moly Course, chống trùng theo messageId).
 */
export const syncBrevoEmailHistory = async (
  db = pool,
  { days = 90, apiKey = null, fetchImpl = fetch, actorUserId = null } = {},
) => {
  const resolvedApiKey = String(apiKey || process.env.BREVO_API_KEY || "").trim();
  if (!resolvedApiKey || resolvedApiKey === "YOUR_BREVO_API_KEY" || resolvedApiKey.length <= 10) {
    throw new Error("BREVO_API_KEY chưa được cấu hình nên không thể đồng bộ lịch sử từ Brevo.");
  }

  const safeDays = Math.min(90, Math.max(1, Number.parseInt(days, 10) || 90));
  const endDate = new Date().toISOString().slice(0, 10);
  const startDate = new Date(Date.now() - (safeDays - 1) * 86400_000).toISOString().slice(0, 10);

  const eventSpecs = [
    { brevoEvent: "delivered", status: "sent" },
    { brevoEvent: "hardBounces", status: "failed" },
    { brevoEvent: "softBounces", status: "failed" },
    { brevoEvent: "blocked", status: "failed" },
    { brevoEvent: "invalid", status: "failed" },
    { brevoEvent: "error", status: "failed" },
  ];

  const dedupedByMsg = new Map();
  let fetchedEvents = 0;

  for (const spec of eventSpecs) {
    const events = await fetchBrevoEventsForType({
      apiKey: resolvedApiKey,
      eventType: spec.brevoEvent,
      startDate,
      endDate,
      maxPages: spec.brevoEvent === "delivered" ? 15 : 3,
      fetchImpl,
    });
    fetchedEvents += events.length;
    for (const ev of events) {
      const msgKey = String(ev.messageId || `${ev.date}:${ev.email}:${ev.subject}`).trim();
      const existing = dedupedByMsg.get(msgKey);
      // Prefer 'sent' (delivered) over transient failure if both exist
      if (!existing || (existing.status !== "sent" && spec.status === "sent")) {
        dedupedByMsg.set(msgKey, {
          messageId: ev.messageId ? String(ev.messageId).trim() : null,
          sourceKey: msgKey,
          email: String(ev.email || "").trim().toLowerCase(),
          subject: String(ev.subject || "").trim(),
          date: ev.date || null,
          status: spec.status,
          brevoEvent: ev.event || spec.brevoEvent,
          reason: ev.reason || null,
        });
      }
    }
  }

  // Load lookup tables from DB once to enrich every synced email with real User, Class & Record Course info
  const [existingMsgRes, usersRes, classesRes, coursesRes, aliasesRes] = await Promise.all([
    db.query(
      `SELECT provider_message_id, source_ref
       FROM email_delivery_logs
       WHERE provider_message_id IS NOT NULL OR source_ref LIKE 'brevo:%'`,
    ),
    db.query(
      `SELECT u.id, LOWER(u.email) AS email, u.role,
              COALESCE(NULLIF(sp.full_name, ''), NULLIF(u.management_display_name, ''), u.username, u.email) AS display_name
       FROM users u
       LEFT JOIN student_profiles sp ON sp.user_id = u.id
       WHERE u.email IS NOT NULL`,
    ),
    db.query(
      `SELECT lc.id, lc.title, lc.course_id, COALESCE(c.title, c.name) AS course_title
       FROM live_classes lc
       LEFT JOIN courses c ON c.id = lc.course_id`,
    ),
    db.query(`SELECT id, COALESCE(title, name) AS title FROM courses`),
    db.query(
      `SELECT a.title, a.live_class_id, a.course_id, lc.title AS class_title, COALESCE(c.title, c.name) AS course_title
       FROM management_class_learning_aliases a
       LEFT JOIN live_classes lc ON lc.id = a.live_class_id
       LEFT JOIN courses c ON c.id = COALESCE(a.course_id, lc.course_id)`,
    ).catch(() => ({ rows: [] })),
  ]);

  const existingMessageIds = new Set();
  const existingSourceRefs = new Set();
  for (const row of existingMsgRes.rows) {
    if (row.provider_message_id) existingMessageIds.add(String(row.provider_message_id).trim());
    if (row.source_ref) existingSourceRefs.add(String(row.source_ref).trim());
  }

  const userByEmail = new Map(usersRes.rows.map((u) => [u.email, u]));
  const classByName = new Map(classesRes.rows.map((c) => [normalizeLookupKey(c.title), c]));
  const courseByName = new Map(coursesRes.rows.map((c) => [normalizeLookupKey(c.title), c]));
  const aliasByName = new Map(aliasesRes.rows.map((a) => [normalizeLookupKey(a.title), a]));

  let molyCourseMessages = 0;
  let inserted = 0;
  let skippedExisting = 0;
  let skippedUnrelated = 0;
  const byCategory = {};

  for (const item of dedupedByMsg.values()) {
    const classified = classifyMolyCourseSubject(item.subject);
    if (!classified.isMolyCourse) {
      skippedUnrelated += 1;
      continue;
    }
    molyCourseMessages += 1;

    const sourceRef = `brevo:${item.sourceKey}`.slice(0, 160);
    if ((item.messageId && existingMessageIds.has(item.messageId)) || existingSourceRefs.has(sourceRef)) {
      skippedExisting += 1;
      continue;
    }

    const user = userByEmail.get(item.email) || null;
    const recipientRole = user
      ? normalizeRecipientRole(user.role)
      : classified.category === "auth"
        ? "guest"
        : "student";

    let liveClassId = null;
    let classTitle = null;
    let courseId = null;
    let courseTitle = null;

    if (classified.extractedTarget) {
      const targetKey = normalizeLookupKey(classified.extractedTarget);
      const matchedAlias = aliasByName.get(targetKey);
      const matchedClass = classByName.get(targetKey);
      const matchedCourse = courseByName.get(targetKey);

      if (matchedAlias) {
        liveClassId = matchedAlias.live_class_id ? Number(matchedAlias.live_class_id) : null;
        classTitle = matchedAlias.title || matchedAlias.class_title || classified.extractedTarget;
        courseId = matchedAlias.course_id ? Number(matchedAlias.course_id) : null;
        courseTitle = matchedAlias.course_title || null;
      } else if (matchedClass) {
        liveClassId = Number(matchedClass.id);
        classTitle = matchedClass.title;
        courseId = matchedClass.course_id ? Number(matchedClass.course_id) : null;
        courseTitle = matchedClass.course_title || null;
      } else if (matchedCourse) {
        courseId = Number(matchedCourse.id);
        courseTitle = matchedCourse.title;
        classTitle = matchedCourse.title;
      } else {
        classTitle = classified.extractedTarget;
      }
    }

    const sentDate = item.date && !Number.isNaN(new Date(item.date).getTime())
      ? new Date(item.date)
      : new Date();

    const insertRes = await db.query(
      `INSERT INTO email_delivery_logs (
         source_ref,
         recipient_email,
         recipient_name,
         recipient_user_id,
         recipient_role,
         live_class_id,
         class_title,
         course_id,
         course_title,
         entity_type,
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
         actor_user_id,
         metadata,
         sent_at,
         created_at
       ) VALUES (
         $1, $2, $3, $4, $5,
         $6, $7, $8, $9, $10,
         $11, $12, $13, $14, 'brevo_sync',
         $15, $16, $17, 'brevo', $18,
         $19, $20, $21::jsonb, $22, $22
       )
       ON CONFLICT (source_ref) DO NOTHING
       RETURNING id`,
      [
        sourceRef,
        item.email,
        user?.display_name || null,
        user?.id ? Number(user.id) : null,
        recipientRole,
        liveClassId,
        clampStr(classTitle, 255),
        courseId,
        clampStr(courseTitle, 255),
        classified.entityType || null,
        clampStr(classified.entityTitle, 255),
        classified.category,
        classified.eventType,
        "brevoHistorySync",
        clampStr(classified.reasonLabel, 255),
        clampStr(item.subject, 500) || "(Không có tiêu đề)",
        item.status,
        clampStr(item.messageId, 255),
        item.status === "failed" ? clampStr(item.reason || `Brevo event: ${item.brevoEvent}`, 2000) : null,
        toPositiveBigIntOrNull(actorUserId),
        JSON.stringify({
          syncedFromBrevo: true,
          brevoEvent: item.brevoEvent,
          ...(classified.isRecord ? { learningMode: "recording" } : {}),
        }),
        sentDate,
      ],
    );

    if (insertRes.rows[0]) {
      inserted += 1;
      byCategory[classified.category] = (byCategory[classified.category] || 0) + 1;
      if (item.messageId) existingMessageIds.add(item.messageId);
      existingSourceRefs.add(sourceRef);
    } else {
      skippedExisting += 1;
    }
  }

  return {
    days: safeDays,
    startDate,
    endDate,
    fetchedEvents,
    molyCourseMessages,
    inserted,
    skippedExisting,
    skippedUnrelated,
    byCategory,
  };
};
