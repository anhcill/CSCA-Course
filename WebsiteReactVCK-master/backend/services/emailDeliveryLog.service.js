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
    conditions.push("l.live_class_id IS NULL");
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

  const [summaryRes, byCategoryRes, byClassRes, listRes, classesRes] = await Promise.all([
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
         COALESCE(MAX(l.class_title), MAX(lc.title), 'Hệ thống / Không gắn lớp') AS class_title,
         COUNT(*)::int AS total,
         COUNT(*) FILTER (WHERE l.status = 'sent')::int AS sent,
         COUNT(*) FILTER (WHERE l.status = 'failed')::int AS failed
       FROM email_delivery_logs l
       LEFT JOIN live_classes lc ON lc.id = l.live_class_id
       ${whereSql}
       GROUP BY l.live_class_id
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
      liveClassId: r.live_class_id ? Number(r.live_class_id) : null,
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
