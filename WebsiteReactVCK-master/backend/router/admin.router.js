import express from "express";
import bcrypt from "bcryptjs";
import { getClient, pool, query } from "../db/connect.js";
import protectRoute from "../middleware/protectRoute.js";
import requireAdmin from "../middleware/requireAdmin.js";
import { recordAuditEvent } from "../services/audit.service.js";
import { getAttendanceReport, parseReportDate } from "../services/attendanceReport.service.js";
import { makeCsv, makeMultiSheetXlsx, makeXlsx } from "../services/spreadsheetExport.service.js";
import {
  ALLOWED_VIDEO_MIME_TYPES,
  MAX_VIDEO_SIZE_BYTES,
  generateUploadPresignedUrl,
  generateVideoHeadSignedUrl,
} from "../services/video.service.js";
import {
  bulkUpdateTeacherSalaryVisibility,
  getAllTeachersSalaryOverview,
  getTeacherAttendancePayrollExportData,
  getTeacherSalaryDetail,
  updateTeacherHourlyRate,
  updateTeacherClassHourlyRate,
  updateSessionSalaryParameters,
  updateTeacherSalarySettlement,
  updateTeacherSalaryVisibility,
} from "../services/salary.service.js";
import {
  getWelcomeScreenConfig,
  updateWelcomeScreenConfig,
  resetWelcomeScreenConfig,
  resetUserWelcomeSeen,
} from "../services/welcomeScreen.service.js";
import {
  getRecordDeviceLimitForRole,
  getTrustedDeviceLimitForRole,
  listTrustedDevicesForUser,
} from "../services/trustedDevice.service.js";
import { recordCourseCatalogMutation } from "../services/courseCatalogSync.service.js";
import {
  resolveBeforeDeleteUnitSnapshot,
  safeRecordCurriculumMutation,
} from "../services/courseCurriculumSync.service.js";
import {
  fetchEmailDeliveryReportsForExport,
  getEmailDeliveryReportDetail,
  listEmailDeliveryReports,
  syncBrevoEmailHistory,
} from "../services/emailDeliveryLog.service.js";
import {
  getBrevoHealthStatus,
  isDeliverableEmail,
  isRealDeliverySuccess,
  sendAdminTestEmail,
} from "../services/brevoEmail.service.js";

const router = express.Router();
const adminOnly = [protectRoute, requireAdmin];
const VALID_ROLES = new Set(["user", "creator", "admin"]);
const VALID_GENDERS = new Set(["male", "female", "other"]);
const VALID_CATEGORIES = new Set(["HSK", "HSKK", "CSCA"]);
const VALID_LEVELS = new Set(["beginner", "intermediate", "advanced"]);

const sendError = (res, status, message, errorCode, details = undefined) => res.status(status).json({
  success: false,
  message,
  errorCode,
  ...(details ? { details } : {}),
});

const parseId = (value) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

const parsePage = (value, fallback, max = 100) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, max) : fallback;
};

const parseLimit = (value, fallback = 20) => {
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? Math.min(parsed, 100) : fallback;
};

const normalizeText = (value, maxLength, { required = false } = {}) => {
  if (value === undefined || value === null) {
    if (required) throw new Error("REQUIRED");
    return null;
  }
  if (typeof value !== "string") throw new Error("INVALID_TEXT");
  const normalized = value.trim();
  if (required && !normalized) throw new Error("REQUIRED");
  if (normalized.length > maxLength) throw new Error("INVALID_TEXT");
  return normalized;
};

const normalizeSlug = (value) => value
  .normalize("NFD")
  .replace(/[\u0300-\u036f]/g, "")
  .replace(/đ/g, "d")
  .toLowerCase()
  .replace(/[^a-z0-9]+/g, "-")
  .replace(/^-+|-+$/g, "")
  .slice(0, 300);

const parseLearningUrl = (value) => {
  if (value === undefined || value === null || value === "") return { value: null };
  if (typeof value !== "string") return { error: "INVALID_LEARNING_URL" };

  const candidate = value.trim();
  if (!candidate) return { value: null };
  if (candidate.length > 2_000) return { error: "INVALID_LEARNING_URL" };

  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password) {
      return { error: "INVALID_LEARNING_URL" };
    }
    return { value: parsed.toString() };
  } catch {
    return { error: "INVALID_LEARNING_URL" };
  }
};

const safeUser = (row) => ({
  id: row.id,
  username: row.username,
  email: row.email,
  role: row.role,
  gender: row.gender,
  avatarUrl: row.avatar_url || null,
  fullName: row.full_name || row.username,
  hourlyRate: Number(row.hourly_rate || 0),
  isLocked: Boolean(row.is_locked),
  lockedReason: row.locked_reason || null,
  lockedAt: row.locked_at || null,
  deviceLimitAttempts: Number(row.device_limit_attempts || 0),
  deviceLimitLastAttemptAt: row.device_limit_last_attempt_at || null,
  isVip: Boolean(row.is_vip),
  emailVerified: Boolean(row.email_verified),
  authProvider: row.oauth_provider || "local",
  hasPassword: Boolean(row.has_password ?? row.password_hash),
  welcomeSeenAt: row.welcome_seen_at || null,
  hasSeenWelcome: Boolean(row.welcome_seen_at),
  isManagementManaged: Boolean(row.is_management_managed),
  lmsAccountStatus: row.lms_account_status || "unmanaged",
  isInternalTestAccount: Boolean(row.is_internal_test_account),
  createdAt: row.created_at,
  updatedAt: row.updated_at,
});

const auditUserState = (row) => ({
  id: row.id,
  username: row.username,
  email: row.email,
  role: row.role,
  gender: row.gender,
  avatarUrl: row.avatar_url || null,
  hourlyRate: Number(row.hourly_rate || 0),
  isLocked: Boolean(row.is_locked),
  lockedReason: row.locked_reason || null,
  deviceLimitAttempts: Number(row.device_limit_attempts || 0),
});

const auditCourseState = (row) => ({
  id: row.id,
  title: row.title || row.name,
  slug: row.slug,
  category: row.category,
  level: row.level,
  isPublished: Boolean(row.is_published),
  price: row.price,
  thumbnailUrl: row.thumbnail_url || row.image_url || null,
});

const courseSelect = `
  SELECT c.id, c.name, COALESCE(c.title, c.name) AS title, c.slug, c.description,
         c.category, c.level, COALESCE(c.price, 0) AS price,
         COALESCE(c.is_free, true) AS is_free, c.is_published,
         COALESCE(c.thumbnail_url, c.image_url) AS thumbnail_url,
         c.total_lessons, c.ratings_count, c.ratings_avg, c.enrolled_count,
         c.author_id, c.external_course_id, COALESCE(c.is_management_managed, false) AS is_management_managed,
         c.created_at, c.updated_at,
         u.username AS instructor_name, u.avatar_url AS instructor_avatar_url,
         (SELECT COUNT(*)::int FROM sections s WHERE s.course_id = c.id) AS section_count,
         (SELECT COUNT(*)::int FROM lessons l WHERE l.course_id = c.id) AS lesson_count,
         (SELECT COUNT(*)::int FROM live_classes lc WHERE lc.course_id = c.id) AS class_count,
         (SELECT COUNT(*)::int FROM live_classes lc WHERE lc.course_id = c.id AND lc.status = 'active') AS active_class_count,
         (SELECT COUNT(*)::int FROM enrollments e JOIN users eu ON eu.id = e.user_id
          WHERE e.course_id = c.id AND e.status = 'active' AND COALESCE(eu.is_internal_test_account, FALSE) = FALSE) AS active_enrollments,
         (SELECT COUNT(*)::int FROM lesson_progress lp WHERE lp.course_id = c.id) AS progress_count`;

const getCourse = async (courseId, db = { query }) => {
  const result = await db.query(`${courseSelect} FROM courses c LEFT JOIN users u ON u.id = c.author_id WHERE c.id = $1`, [courseId]);
  return result.rows[0] || null;
};

const getUser = async (userId, db = { query }) => {
  const result = await db.query(
    `SELECT u.id, u.username, u.email, u.role, u.gender, u.avatar_url, u.is_locked,
            u.locked_reason, u.locked_at, u.device_limit_attempts, u.device_limit_last_attempt_at,
            u.is_vip, u.email_verified, u.oauth_provider, u.password_hash,
            u.is_management_managed, u.lms_account_status, u.is_internal_test_account,
            COALESCE(u.hourly_rate, 0)::numeric(12,2) AS hourly_rate,
            u.created_at, u.updated_at, sp.full_name
     FROM users u LEFT JOIN student_profiles sp ON sp.user_id = u.id WHERE u.id = $1`,
    [userId],
  );
  return result.rows[0] || null;
};

const ensureAnotherAdmin = async (userId, db = { query }) => {
  // Serialize admin role/delete changes so two concurrent requests cannot both
  // remove what each transaction believes is a non-final administrator.
  const result = await db.query("SELECT id, is_locked FROM users WHERE role = 'admin' ORDER BY id FOR UPDATE");
  return result.rows.some((row) => Number(row.id) !== Number(userId) && !row.is_locked);
};

const reconcileRoleTransition = async ({ userId, beforeRole, nextRole, db }) => {
  if (beforeRole === nextRole) return null;

  const summary = {
    revokedTeacherAssignments: 0,
    releasedPrimaryClasses: 0,
    releasedChapterAssignments: 0,
    revokedClassEnrollments: 0,
    revokedCourseEnrollments: 0,
    revokedAccessGrants: 0,
  };

  if (nextRole === "user") {
    const teacherAssignments = await db.query(
      `UPDATE class_teachers
       SET status = 'revoked', can_manage_curriculum = FALSE, updated_at = NOW()
       WHERE teacher_id = $1 AND status = 'active'`,
      [userId],
    );
    summary.revokedTeacherAssignments = teacherAssignments.rowCount || 0;

    const primaryClasses = await db.query(
      `UPDATE live_classes lc
       SET instructor_id = (
             SELECT ct.teacher_id
             FROM class_teachers ct
             JOIN users replacement ON replacement.id = ct.teacher_id AND replacement.role = 'creator'
             WHERE ct.live_class_id = lc.id AND ct.status = 'active' AND ct.teacher_id <> $1
             ORDER BY CASE ct.teaching_role WHEN 'lead' THEN 0 WHEN 'co_teacher' THEN 1 ELSE 2 END,
                      ct.updated_at DESC, ct.id DESC
             LIMIT 1
           ),
           updated_at = NOW()
       WHERE lc.instructor_id = $1
       RETURNING lc.id, lc.instructor_id`,
      [userId],
    );
    summary.releasedPrimaryClasses = primaryClasses.rowCount || 0;
    for (const liveClass of primaryClasses.rows) {
      if (!liveClass.instructor_id) continue;
      await db.query(
        `UPDATE class_teachers
         SET teaching_role = 'lead', updated_at = NOW()
         WHERE live_class_id = $1 AND teacher_id = $2 AND status = 'active'`,
        [liveClass.id, liveClass.instructor_id],
      );
    }

    const chapters = await db.query(
      `UPDATE class_chapters cc
       SET assigned_teacher_id = lc.instructor_id, updated_at = NOW()
       FROM live_classes lc
       WHERE cc.live_class_id = lc.id AND cc.assigned_teacher_id = $1`,
      [userId],
    );
    summary.releasedChapterAssignments = chapters.rowCount || 0;
  }

  if (beforeRole === "user" && nextRole !== "user") {
    const classEnrollments = await db.query(
      `UPDATE class_enrollments
       SET status = 'revoked', ended_at = COALESCE(ended_at, NOW())
       WHERE user_id = $1 AND status = 'active'`,
      [userId],
    );
    summary.revokedClassEnrollments = classEnrollments.rowCount || 0;

    const courseEnrollments = await db.query(
      "UPDATE enrollments SET status = 'revoked' WHERE user_id = $1 AND status = 'active'",
      [userId],
    );
    summary.revokedCourseEnrollments = courseEnrollments.rowCount || 0;

    const grants = await db.query(
      `UPDATE lms_access_grants
       SET access_status = 'revoked', revoked_at = COALESCE(revoked_at, NOW()),
           reason = 'ADMIN_ROLE_CHANGE', source_updated_at = NOW()
       WHERE user_id = $1 AND access_status = 'active'`,
      [userId],
    );
    summary.revokedAccessGrants = grants.rowCount || 0;
  }

  return summary;
};

const enforceStudentDeviceLimit = async (userId, actorId, db) => {
  const deviceResult = await db.query(
    `SELECT id
     FROM trusted_login_devices
     WHERE user_id = $1 AND revoked_at IS NULL
     ORDER BY last_seen_at DESC, id DESC
     FOR UPDATE`,
    [userId],
  );
  const revokedDeviceIds = deviceResult.rows.slice(getTrustedDeviceLimitForRole("user")).map((row) => row.id);
  if (!revokedDeviceIds.length) return [];

  await db.query(
    `UPDATE user_sessions
     SET revoked_at = COALESCE(revoked_at, NOW())
     WHERE trusted_device_id = ANY($1::bigint[]) AND revoked_at IS NULL`,
    [revokedDeviceIds],
  );
  await db.query(
    `UPDATE trusted_login_devices
     SET revoked_at = NOW(), revoked_by = $1
     WHERE id = ANY($2::bigint[]) AND revoked_at IS NULL`,
    [actorId, revokedDeviceIds],
  );
  return revokedDeviceIds;
};

const handleDbError = (res, error, fallback) => {
  if (error?.code === "23505") return sendError(res, 409, "Dữ liệu đã tồn tại", "CONFLICT");
  if (error?.code === "23503") return sendError(res, 409, "Không thể xóa dữ liệu đang được lớp học hoặc lịch sử nghiệp vụ sử dụng", "RESOURCE_IN_USE");
  console.error(fallback, error);
  return sendError(res, 500, fallback, "INTERNAL_ERROR");
};

// GET /api/admin/kpi-summary — all values are calculated from current LMS data.
router.get("/kpi-summary", ...adminOnly, async (req, res) => {
  try {
    const [users, courses, enrollments, pending, attendance, completion, revenue, monthly, activities, entitlements, syncJobs] = await Promise.all([
      query(`SELECT COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE role = 'user' AND NOT is_locked AND COALESCE(is_internal_test_account, FALSE) = FALSE)::int AS active_learners,
                    COUNT(*) FILTER (WHERE role = 'creator')::int AS creators,
                    COUNT(*) FILTER (WHERE role = 'admin')::int AS admins,
                    COUNT(*) FILTER (WHERE is_locked)::int AS locked
             FROM users`),
      query(`SELECT COUNT(*)::int AS total,
                    COUNT(*) FILTER (WHERE is_published)::int AS published,
                    COUNT(*) FILTER (WHERE NOT is_published)::int AS drafts
             FROM courses`),
      query(`SELECT COUNT(*)::int AS count FROM enrollments e JOIN users u ON u.id = e.user_id
             WHERE e.status = 'active' AND COALESCE(u.is_internal_test_account, FALSE) = FALSE`),
      query(`SELECT COUNT(*)::int AS count FROM assignment_submissions s JOIN users u ON u.id = s.user_id
             WHERE s.status IN ('submitted', 'late') AND COALESCE(u.is_internal_test_account, FALSE) = FALSE`),
      query(`SELECT ROUND(100.0 * COUNT(*) FILTER (WHERE ca.status = 'present') /
                          NULLIF(COUNT(*) FILTER (WHERE ca.status IN ('present', 'absent', 'excused')), 0), 1) AS rate
             FROM class_attendance ca
             JOIN users attendance_user ON attendance_user.id = ca.user_id
             JOIN class_attendance_sheets sheet ON sheet.session_id = ca.session_id
             JOIN class_sessions cs ON cs.id = sheet.session_id
             WHERE cs.status <> 'cancelled' AND cs.start_time <= NOW()
               AND COALESCE(attendance_user.is_internal_test_account, FALSE) = FALSE`),
      query("SELECT COALESCE(AVG(progress_pct), 0)::numeric(5,1) AS rate FROM progress"),
      query("SELECT COALESCE(SUM(final_amount_vnd) FILTER (WHERE status = 'success'), 0)::bigint AS total FROM transactions"),
      query(`WITH months AS (
               SELECT date_trunc('month', CURRENT_DATE) - (n * INTERVAL '1 month') AS month_start
               FROM generate_series(6, 0, -1) AS n
             )
             SELECT to_char(m.month_start, 'YYYY-MM') AS month,
                    (SELECT COUNT(*)::int FROM enrollments e JOIN users eu ON eu.id = e.user_id
                     WHERE date_trunc('month', e.enrolled_at) = m.month_start AND COALESCE(eu.is_internal_test_account, FALSE) = FALSE) AS enrollments,
                    (SELECT COUNT(*)::int FROM users u WHERE date_trunc('month', u.created_at) = m.month_start
                     AND COALESCE(u.is_internal_test_account, FALSE) = FALSE) AS users
             FROM months m ORDER BY m.month_start`),
      query(`SELECT ae.id, ae.action, ae.entity_type, ae.entity_id, ae.created_at,
                    u.username AS actor, u.avatar_url AS avatar
             FROM audit_events ae LEFT JOIN users u ON u.id = ae.actor_id
             ORDER BY ae.created_at DESC LIMIT 8`),
      query(`SELECT
               COUNT(*) FILTER (WHERE grant_row.access_status = 'active' AND grant_row.valid_from <= NOW() AND (grant_row.valid_until IS NULL OR grant_row.valid_until > NOW()))::int AS active,
               COUNT(*) FILTER (WHERE grant_row.access_status = 'suspended')::int AS suspended,
               COUNT(*) FILTER (WHERE grant_row.access_status IN ('revoked', 'expired') OR (grant_row.valid_until IS NOT NULL AND grant_row.valid_until <= NOW()))::int AS inactive
             FROM lms_access_grants grant_row
             JOIN users grant_user ON grant_user.id = grant_row.user_id
             WHERE COALESCE(grant_user.is_internal_test_account, FALSE) = FALSE`),
      query(`SELECT COUNT(*) FILTER (WHERE status = 'DEAD_LETTER')::int AS dead_letter FROM lms_sync_jobs`),
    ]);

    const userStats = users.rows[0] || {};
    const courseStats = courses.rows[0] || {};
    const entitlementStats = entitlements.rows[0] || {};
    const syncJobStats = syncJobs.rows[0] || {};
    const monthlyEnrollmentStats = monthly.rows.map((row) => ({
      month: row.month,
      enrollments: Number(row.enrollments || 0),
      users: Number(row.users || 0),
    }));
    const currentMonth = monthlyEnrollmentStats.at(-1)?.enrollments || 0;
    const previousMonth = monthlyEnrollmentStats.at(-2)?.enrollments || 0;
    const growth = previousMonth > 0 ? ((currentMonth - previousMonth) / previousMonth) * 100 : 0;
    const recentAuditEvents = activities.rows.map((row) => ({
      id: row.id,
      action: row.action,
      entityType: row.entity_type,
      entityId: row.entity_id,
      actor: row.actor || "Hệ thống",
      avatar: row.avatar || null,
      createdAt: row.created_at,
    }));
    const legacyActivities = recentAuditEvents.map((item) => ({
      id: item.id,
      actor: item.actor,
      avatar: item.avatar,
      action: item.action,
      target: `${item.entityType} #${item.entityId || "—"}`,
      time: item.createdAt,
      type: item.entityType,
    }));
    return res.json({
      success: true,
      data: {
        users: {
          total: Number(userStats.total || 0),
          activeLearners: Number(userStats.active_learners || 0),
          creators: Number(userStats.creators || 0),
          admins: Number(userStats.admins || 0),
          locked: Number(userStats.locked || 0),
        },
        courses: {
          total: Number(courseStats.total || 0),
          published: Number(courseStats.published || 0),
          drafts: Number(courseStats.drafts || 0),
        },
        entitlements: {
          active: Number(entitlementStats.active || 0),
          suspended: Number(entitlementStats.suspended || 0),
          inactive: Number(entitlementStats.inactive || 0),
        },
        syncJobs: {
          deadLetter: Number(syncJobStats.dead_letter || 0),
        },
        activeEnrollments: Number(enrollments.rows[0]?.count || 0),
        pendingSubmissions: Number(pending.rows[0]?.count || 0),
        attendanceRate: attendance.rows[0]?.rate == null ? null : Number(attendance.rows[0].rate),
        completionRate: `${Number(completion.rows[0]?.rate || 0)}%`,
        completionRateValue: Number(completion.rows[0]?.rate || 0),
        monthlyEnrollmentStats,
        recentActivities: legacyActivities,
        recentAuditEvents,
        // Compatibility aliases for the restored Gemini dashboard. Values remain database-derived.
        activeLearnersCount: Number(userStats.active_learners || 0),
        totalEnrollmentsCount: Number(enrollments.rows[0]?.count || 0),
        pendingGradingCount: Number(pending.rows[0]?.count || 0),
        avgAttendanceRate: attendance.rows[0]?.rate == null ? "—" : `${Number(attendance.rows[0].rate)}%`,
        totalRevenueVnd: `${Number(revenue.rows[0]?.total || 0).toLocaleString("vi-VN")} đ`,
        monthlyGrowthPct: `${growth >= 0 ? "+" : ""}${growth.toFixed(1)}%`,
      },
    });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải KPI quản trị");
  }
});

// GET /api/admin/attendance-report — finalized attendance by class and due session.
router.get("/attendance-report", ...adminOnly, async (req, res) => {
  const from = parseReportDate(req.query.from);
  const to = parseReportDate(req.query.to);
  if (from === undefined || to === undefined || (from && to && from > to)) {
    return sendError(res, 422, "Khoảng ngày không hợp lệ", "INVALID_DATE_RANGE");
  }
  try {
    const report = await getAttendanceReport({ query }, { from, to });
    return res.json({ success: true, data: report });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải báo cáo điểm danh");
  }
});

// GET /api/admin/gradebook/summary — aggregated KPIs, recharts datasets, and class gradebook snapshots.
router.get("/gradebook/summary", ...adminOnly, async (req, res) => {
  const from = parseReportDate(req.query.from);
  const to = parseReportDate(req.query.to);
  if (from === undefined || to === undefined || (from && to && from > to)) {
    return sendError(res, 422, "Khoảng ngày không hợp lệ", "INVALID_DATE_RANGE");
  }
  const client = await getClient();
  try {
    const classId = parseId(req.query.classId);
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";

    const conditions = [];
    const params = [];
    if (classId) {
      params.push(classId);
      conditions.push(`cgr.class_id = $${params.length}`);
    }
    if (from) {
      params.push(from);
      conditions.push(`cgr.created_at >= $${params.length}`);
    }
    if (to) {
      params.push(`${to} 23:59:59.999+07`);
      conditions.push(`cgr.created_at <= $${params.length}`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const reportsQuery = `
      SELECT DISTINCT ON (cgr.class_id)
        cgr.id,
        cgr.class_id,
        cgr.course_id,
        cgr.reported_by,
        cgr.student_count,
        cgr.average_score,
        cgr.pass_count,
        cgr.fail_count,
        cgr.pass_rate,
        cgr.notes,
        cgr.created_at,
        cgr.updated_at,
        cgr.snapshot,
        lc.title AS class_title,
        COALESCE(c.title, c.name) AS course_title,
        COALESCE(u.username, u.email) AS reported_by_name,
        u.email AS reported_by_email
      FROM class_gradebook_reports cgr
      JOIN live_classes lc ON lc.id = cgr.class_id
      LEFT JOIN courses c ON c.id = COALESCE(cgr.course_id, lc.course_id)
      JOIN users u ON u.id = cgr.reported_by
      ${whereClause}
      ORDER BY cgr.class_id, cgr.id DESC
    `;

    const reportsResult = await client.query(reportsQuery, params);
    let reports = reportsResult.rows;

    if (search) {
      const term = search.toLowerCase();
      reports = reports.filter((r) =>
        (r.class_title && r.class_title.toLowerCase().includes(term)) ||
        (r.course_title && r.course_title.toLowerCase().includes(term)) ||
        (r.reported_by_name && r.reported_by_name.toLowerCase().includes(term)) ||
        (Array.isArray(r.snapshot?.rows) && r.snapshot.rows.some((s) =>
          (s.name && s.name.toLowerCase().includes(term)) ||
          (s.email && s.email.toLowerCase().includes(term))
        ))
      );
    }

    // Sort reports by latest update
    reports.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());

    let totalClasses = reports.length;
    let totalStudents = 0;
    let totalPassed = 0;
    let totalFailed = 0;
    const allStudentScores = [];

    let bucketUnder50 = 0;
    let bucket50To69 = 0;
    let bucket70To84 = 0;
    let bucket85To100 = 0;

    const classComparison = [];

    for (const report of reports) {
      const sCount = Number(report.student_count) || 0;
      const pCount = Number(report.pass_count) || 0;
      const fCount = Number(report.fail_count) || 0;
      totalStudents += sCount;
      totalPassed += pCount;
      totalFailed += fCount;

      const studentRows = Array.isArray(report.snapshot?.rows) ? report.snapshot.rows : [];
      for (const st of studentRows) {
        if (st.total !== null && st.total !== undefined) {
          const score = Number(st.total);
          allStudentScores.push(score);
          if (score < 50) bucketUnder50 += 1;
          else if (score < 70) bucket50To69 += 1;
          else if (score < 85) bucket70To84 += 1;
          else bucket85To100 += 1;
        }
      }

      classComparison.push({
        classId: report.class_id,
        className: report.class_title,
        courseTitle: report.course_title || "Chưa gắn khóa",
        averageScore: report.average_score != null ? Number(report.average_score) : null,
        passRate: report.pass_rate != null ? Number(report.pass_rate) : null,
        studentCount: sCount,
        passCount: pCount,
        failCount: fCount,
      });
    }

    const overallAverageScore = allStudentScores.length
      ? Math.round((allStudentScores.reduce((a, b) => a + b, 0) / allStudentScores.length) * 100) / 100
      : null;

    const overallPassRate = totalStudents > 0
      ? Math.round((totalPassed / totalStudents) * 10000) / 100
      : 0;

    const distribution = [
      { range: "0 - 49 (Chưa đạt)", count: bucketUnder50, fill: "#f43f5e" },
      { range: "50 - 69 (Trung bình)", count: bucket50To69, fill: "#f59e0b" },
      { range: "70 - 84 (Khá)", count: bucket70To84, fill: "#3b82f6" },
      { range: "85 - 100 (Giỏi)", count: bucket85To100, fill: "#10b981" },
    ];

    const passFail = [
      { name: "Đạt", value: totalPassed, color: "#10b981" },
      { name: "Chưa đạt", value: totalFailed, color: "#f43f5e" },
    ];

    // All available classes for filtering dropdown
    const availableClassesRes = await client.query(
      `SELECT lc.id, lc.title, lc.created_at, COALESCE(c.title, c.name) AS course_title
       FROM live_classes lc
       LEFT JOIN courses c ON c.id = lc.course_id
       WHERE lc.status <> 'cancelled'
       ORDER BY lc.created_at DESC, lc.id DESC`
    );

    return res.json({
      success: true,
      data: {
        kpis: {
          totalClasses,
          totalStudents,
          totalPassed,
          totalFailed,
          overallPassRate,
          overallAverageScore,
        },
        charts: {
          distribution,
          passFail,
          classComparison,
        },
        reports,
        availableClasses: availableClassesRes.rows.map((c) => ({
          id: c.id,
          title: c.title,
          courseTitle: c.course_title,
        })),
      },
    });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải báo cáo điểm học viên");
  } finally {
    client.release();
  }
});

// GET /api/admin/gradebook/export — export full reported gradebooks to XLSX or CSV
router.get("/gradebook/export", ...adminOnly, async (req, res) => {
  const from = parseReportDate(req.query.from);
  const to = parseReportDate(req.query.to);
  if (from === undefined || to === undefined || (from && to && from > to)) {
    return sendError(res, 422, "Khoảng ngày không hợp lệ", "INVALID_DATE_RANGE");
  }
  const client = await getClient();
  try {
    const format = req.query.format === "csv" ? "csv" : "xlsx";
    const classId = parseId(req.query.classId);

    const conditions = [];
    const params = [];
    if (classId) {
      params.push(classId);
      conditions.push(`cgr.class_id = $${params.length}`);
    }
    if (from) {
      params.push(from);
      conditions.push(`cgr.created_at >= $${params.length}`);
    }
    if (to) {
      params.push(`${to} 23:59:59.999+07`);
      conditions.push(`cgr.created_at <= $${params.length}`);
    }

    const whereClause = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const reportsQuery = `
      SELECT DISTINCT ON (cgr.class_id)
        cgr.id, cgr.class_id, cgr.student_count, cgr.average_score, cgr.pass_rate, cgr.notes,
        cgr.created_at, cgr.snapshot,
        lc.title AS class_title,
        COALESCE(c.title, c.name) AS course_title,
        COALESCE(u.username, u.email) AS reported_by_name
      FROM class_gradebook_reports cgr
      JOIN live_classes lc ON lc.id = cgr.class_id
      LEFT JOIN courses c ON c.id = COALESCE(cgr.course_id, lc.course_id)
      JOIN users u ON u.id = cgr.reported_by
      ${whereClause}
      ORDER BY cgr.class_id, cgr.id DESC
    `;

    const result = await client.query(reportsQuery, params);
    const reports = result.rows;

    const rows = [
      [
        "Khóa học",
        "Lớp học",
        "Giáo viên báo cáo",
        "Thời gian báo cáo",
        "Học viên",
        "Email",
        "Chuyên cần (%)",
        "Tổng điểm (/100)",
        "Kết quả",
        "Ghi chú",
      ],
    ];

    for (const report of reports) {
      const studentRows = Array.isArray(report.snapshot?.rows) ? report.snapshot.rows : [];
      const reportedAtStr = report.created_at
        ? new Date(report.created_at).toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" })
        : "";

      for (const st of studentRows) {
        rows.push([
          report.course_title || "",
          report.class_title || "",
          report.reported_by_name || "",
          reportedAtStr,
          st.name || "",
          st.email || "",
          st.attendancePercent != null ? `${Math.round(st.attendancePercent * 10) / 10}%` : "Chưa có",
          st.total != null ? st.total : "Chưa có điểm",
          st.passed === null ? "Chưa xác định" : st.passed ? "Đạt" : "Chưa đạt",
          report.notes || "",
        ]);
      }
    }

    const file = format === "csv" ? makeCsv(rows) : makeXlsx(rows, "Bao cao diem");
    res.set({
      "Content-Type": format === "csv"
        ? "text/csv; charset=utf-8"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="bao-cao-thong-ke-diem-${Date.now()}.${format}"`,
      "Cache-Control": "no-store",
    });
    return res.send(file);
  } catch (error) {
    return handleDbError(res, error, "Không thể xuất file báo cáo điểm");
  } finally {
    client.release();
  }
});

// ============================================================================
// TEACHER PAYROLL & SALARY MANAGEMENT
// ============================================================================

// GET /api/admin/teacher-salaries — high-level overview of teacher payroll, rates, and hours
router.get("/teacher-salaries", ...adminOnly, async (req, res) => {
  try {
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const rateStatus = ["all", "assigned", "unassigned"].includes(req.query.rateStatus)
      ? req.query.rateStatus
      : "all";
    const paymentStatus = ["all", "unpaid", "pending", "processing", "partial", "paid", "hold"].includes(req.query.paymentStatus)
      ? req.query.paymentStatus
      : "all";
    const overview = await getAllTeachersSalaryOverview({ query }, { search, rateStatus, paymentStatus });
    return res.json({ success: true, data: overview });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải bảng tổng hợp lương giảng viên");
  }
});

// GET /api/admin/teacher-salaries/attendance-logs — unified real-time attendance & schedule log for Admin
router.get("/teacher-salaries/attendance-logs", ...adminOnly, async (req, res) => {
  try {
    const teacherId = req.query.teacherId ? parseId(req.query.teacherId) : null;
    const from = typeof req.query.from === "string" ? req.query.from.trim() : null;
    const to = typeof req.query.to === "string" ? req.query.to.trim() : null;
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const attendanceStatus = [
      "all",
      "eligible",
      "pending",
      "late_or_early",
      "overridden",
      "checked_in",
    ].includes(req.query.attendanceStatus)
      ? req.query.attendanceStatus
      : "all";

    const report = await getTeacherAttendancePayrollExportData(
      {
        teacherId,
        from,
        to,
        search,
        attendanceStatus,
        includePhotoUrls: true,
      },
      { query },
    );

    return res.json({ success: true, data: report });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải nhật ký chấm công giảng viên");
  }
});

// GET /api/admin/teacher-salaries/export — export detailed XLSX (teacher + per-class + per-session) or CSV
router.get("/teacher-salaries/export", ...adminOnly, async (req, res) => {
  try {
    const format = req.query.format === "csv" ? "csv" : "xlsx";
    const scope = ["full", "summary", "classes", "sessions"].includes(req.query.scope) ? req.query.scope : "full";
    const teacherId = req.query.teacherId ? parseId(req.query.teacherId) : null;
    const classId = req.query.classId ? parseId(req.query.classId) : null;
    const from = typeof req.query.from === "string" && req.query.from.trim() ? req.query.from.trim() : null;
    const to = typeof req.query.to === "string" && req.query.to.trim() ? req.query.to.trim() : null;
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    const rateStatus = ["all", "assigned", "unassigned"].includes(req.query.rateStatus)
      ? req.query.rateStatus
      : "all";
    const paymentStatus = ["all", "unpaid", "pending", "processing", "partial", "paid", "hold"].includes(req.query.paymentStatus)
      ? req.query.paymentStatus
      : "all";

    const report = await getTeacherAttendancePayrollExportData(
      {
        teacherId,
        classId,
        from,
        to,
        search,
        rateStatus,
        paymentStatus,
        includePhotoUrls: false,
      },
      { query },
    );

    const statusLabels = {
      pending: "Chưa thanh toán",
      processing: "Đang xử lý",
      partial: "Thanh toán một phần",
      paid: "Đã thanh toán",
      hold: "Tạm giữ",
    };

    const gt = report.grandTotals;
    const summaryRows = [
      [
        "STT",
        "ID GV",
        "Họ và tên",
        "Tài khoản",
        "Email",
        "Đơn giá cơ bản (VNĐ/h)",
        "Số lớp",
        "Buổi đủ công",
        "Tổng buổi kế hoạch",
        "Thiếu chấm công",
        "Đi muộn",
        "Về sớm",
        "Giờ đủ công (h)",
        "Tổng giờ kế hoạch (h)",
        "Lương giờ dạy (VNĐ)",
        "Thưởng / Phụ cấp (VNĐ)",
        "Khấu trừ (VNĐ)",
        "Tổng thực lĩnh (VNĐ)",
        "Đã thanh toán (VNĐ)",
        "Còn nợ (VNĐ)",
        "Trạng thái thanh toán",
        "Hiển thị GV",
        "Ghi chú quyết toán",
        "Ngày thanh toán",
        "Chứng từ CK",
      ],
      ...report.teacherSummaries.map((t, index) => [
        index + 1,
        t.teacherId,
        t.teacherName,
        t.teacherUsername,
        t.teacherEmail,
        t.hourlyRate,
        t.classesCount,
        t.completedSessions,
        t.totalSessions,
        t.attendancePendingSessions,
        t.lateSessionsCount,
        t.earlyLeaveSessionsCount,
        t.completedHours,
        t.totalHours,
        t.accruedSalary,
        t.bonusAmount,
        t.deductionAmount,
        t.netAccruedSalary,
        t.paidAmount || 0,
        t.remainingAmount || 0,
        statusLabels[t.paymentStatus] || t.paymentStatus,
        t.teacherRole === "admin" ? "Admin" : (t.salaryVisibleToTeacher ? "Đang mở" : "Đang khóa"),
        t.paymentNotes || "",
        t.paidAt ? new Date(t.paidAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "",
        t.proofUrl || "",
      ]),
      [
        "",
        "",
        "TỔNG CỘNG",
        `${gt.teachersCount} giảng viên`,
        from || to ? `Kỳ: ${from || "..."} đến ${to || "..."}` : "Toàn kỳ",
        "",
        "",
        gt.completedSessions,
        gt.totalSessions,
        gt.attendancePendingSessions,
        gt.lateSessionsCount,
        gt.earlyLeaveSessionsCount,
        gt.completedHours,
        gt.totalHours,
        gt.accruedSalary,
        gt.bonusAmount,
        gt.deductionAmount,
        gt.netAccruedSalary,
        gt.paidAmount || 0,
        gt.remainingAmount || 0,
        "",
        "",
        "",
        "",
        "",
      ],
    ];

    // Sort detailed sessions chronologically for accounting / Internal reconciliation
    const chronologicalSessions = [...report.sessions].sort((a, b) => {
      if (a.teacherId !== b.teacherId) return a.teacherId - b.teacherId;
      const tA = a.startTime ? new Date(a.startTime).getTime() : 0;
      const tB = b.startTime ? new Date(b.startTime).getTime() : 0;
      return tA - tB || a.sessionId - b.sessionId;
    });

    const detailRows = [
      [
        "STT",
        "Giảng viên",
        "Tài khoản",
        "Email",
        "Mã lớp",
        "Tên lớp",
        "Khóa học",
        "Buổi số",
        "Tên buổi dạy",
        "Ngày dạy",
        "Giờ kế hoạch (Bắt đầu)",
        "Giờ kế hoạch (Kết thúc)",
        "Thời lượng kế hoạch (h)",
        "Ngày giờ chấm Vào thực tế",
        "Trạng thái Vào",
        "Đi muộn (phút)",
        "Ngày giờ chấm Ra thực tế",
        "Trạng thái Ra",
        "Về sớm (phút)",
        "Thời lượng thực tế (phút)",
        "Xác thực khuôn mặt",
        "Đối soát công",
        "Ghi chú Admin",
        "Đơn giá (VNĐ/h)",
        "Thành tiền (VNĐ)",
      ],
      ...chronologicalSessions.map((s, index) => [
        index + 1,
        s.teacherName,
        s.teacherUsername,
        s.teacherEmail,
        s.classCode,
        s.classTitle,
        s.courseTitle,
        s.sessionNumber,
        s.sessionTitle,
        s.plannedDateVn,
        s.plannedStartHm,
        s.plannedEndHm,
        s.plannedDurationHours,
        s.checkInDateTimeVn || "Chưa chấm",
        s.checkInStatusLabel,
        s.lateMinutes,
        s.checkOutDateTimeVn || "Chưa chấm",
        s.checkOutStatusLabel,
        s.earlyLeaveMinutes,
        s.actualDurationMinutes ?? "",
        s.verificationSummary,
        s.reconciliationLabel,
        s.adminOverrideNote || "",
        s.effectiveHourlyRate,
        s.earnedAmount,
      ]),
      [
        "",
        "TỔNG CỘNG",
        `${chronologicalSessions.length} buổi`,
        "",
        "",
        "",
        "",
        "",
        "",
        from || to ? `${from || "..."} - ${to || "..."}` : "Toàn kỳ",
        "",
        "",
        gt.sessionsPlannedHours,
        "",
        "",
        chronologicalSessions.reduce((sum, s) => sum + Number(s.lateMinutes || 0), 0),
        "",
        "",
        chronologicalSessions.reduce((sum, s) => sum + Number(s.earlyLeaveMinutes || 0), 0),
        gt.totalActualMinutes,
        "",
        "",
        "",
        "",
        gt.sessionsEarnedAmount,
      ],
    ];

    const classRowsList = report.classSummaries || [];
    const classSummaryRows = [
      [
        "STT",
        "Mã lớp",
        "Tên lớp",
        "Khóa học",
        "Giảng viên",
        "Tài khoản",
        "Vai trò",
        "Đơn giá lớp (VNĐ/h)",
        "Buổi đủ công",
        "Tổng buổi",
        "Giờ đủ công (h)",
        "Tổng giờ (h)",
        "Lương giờ dạy lớp (VNĐ)",
        "Thưởng lớp (VNĐ)",
        "Khấu trừ lớp (VNĐ)",
        "Thực lĩnh lớp (VNĐ)",
        "Đã thanh toán lớp (VNĐ)",
        "Còn nợ lớp (VNĐ)",
        "Trạng thái lớp",
        "Ghi chú quyết toán lớp",
        "Ngày thanh toán",
        "Chứng từ CK",
      ],
      ...classRowsList.map((c, index) => [
        index + 1,
        c.classCode,
        c.classTitle,
        c.courseTitle,
        c.teacherName,
        c.teacherUsername,
        c.teachingRole === "lead" ? "GV chính" : "Trợ giảng",
        c.effectiveHourlyRate,
        c.completedSessions,
        c.totalSessions,
        c.completedHours,
        c.totalHours,
        c.accruedSalary,
        c.bonusAmount,
        c.deductionAmount,
        c.netAccruedSalary,
        c.paidAmount || 0,
        c.remainingAmount || 0,
        statusLabels[c.paymentStatus] || c.paymentStatus,
        c.paymentNotes || "",
        c.paidAt ? new Date(c.paidAt).toLocaleDateString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" }) : "",
        c.proofUrl || "",
      ]),
      [
        "",
        "TỔNG CỘNG",
        `${classRowsList.length} lớp`,
        "",
        "",
        "",
        "",
        "",
        classRowsList.reduce((s, c) => s + Number(c.completedSessions || 0), 0),
        classRowsList.reduce((s, c) => s + Number(c.totalSessions || 0), 0),
        Number(classRowsList.reduce((s, c) => s + Number(c.completedHours || 0), 0).toFixed(2)),
        Number(classRowsList.reduce((s, c) => s + Number(c.totalHours || 0), 0).toFixed(2)),
        classRowsList.reduce((s, c) => s + Number(c.accruedSalary || 0), 0),
        classRowsList.reduce((s, c) => s + Number(c.bonusAmount || 0), 0),
        classRowsList.reduce((s, c) => s + Number(c.deductionAmount || 0), 0),
        classRowsList.reduce((s, c) => s + Number(c.netAccruedSalary || 0), 0),
        classRowsList.reduce((s, c) => s + Number(c.paidAmount || 0), 0),
        classRowsList.reduce((s, c) => s + Number(c.remainingAmount || 0), 0),
        "",
        "",
        "",
        "",
      ],
    ];

    const dateTag = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Ho_Chi_Minh",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    const teacherTag = teacherId && report.teacherSummaries[0]
      ? `-${String(report.teacherSummaries[0].teacherUsername || teacherId).replace(/[^a-zA-Z0-9_-]/g, "")}`
      : "";
    const classTag = classId ? `-LIVE-${classId}` : "";
    const rangeTag = from || to ? `-${from || "start"}_to_${to || "end"}` : "";
    const fileName = `bang-luong-cham-cong${teacherTag}${classTag}${rangeTag}-${dateTag}.${format}`;

    let file;
    if (format === "csv") {
      file = makeCsv(scope === "summary" ? summaryRows : (scope === "classes" ? classSummaryRows : detailRows));
    } else if (scope === "summary") {
      file = makeMultiSheetXlsx([
        { name: "Tong hop luong GV", rows: summaryRows, highlightLastRow: true },
      ]);
    } else if (scope === "classes") {
      file = makeMultiSheetXlsx([
        { name: "Luong theo tung lop", rows: classSummaryRows, highlightLastRow: true },
      ]);
    } else if (scope === "sessions") {
      file = makeMultiSheetXlsx([
        { name: "Chi tiet cham cong", rows: detailRows, highlightLastRow: true },
      ]);
    } else {
      file = makeMultiSheetXlsx([
        {
          name: "Luong theo tung lop",
          rows: classSummaryRows,
          highlightLastRow: true,
          colWidths: [6, 12, 28, 22, 22, 16, 12, 18, 13, 12, 14, 14, 20, 16, 16, 20, 18, 18, 18, 28, 14, 20],
        },
        {
          name: "Tong hop luong GV",
          rows: summaryRows,
          highlightLastRow: true,
          colWidths: [6, 9, 24, 18, 26, 18, 10, 13, 15, 14, 10, 10, 14, 16, 18, 18, 16, 20, 18, 14, 28, 15],
        },
        {
          name: "Chi tiet cham cong",
          rows: detailRows,
          highlightLastRow: true,
          colWidths: [6, 22, 16, 24, 11, 24, 22, 9, 26, 13, 15, 15, 16, 22, 18, 13, 22, 18, 13, 16, 20, 18, 24, 16, 18],
        },
      ]);
    }

    res.set({
      "Content-Type": format === "csv"
        ? "text/csv; charset=utf-8"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${fileName}"`,
      "Cache-Control": "no-store",
    });
    return res.send(file);
  } catch (error) {
    return handleDbError(res, error, "Không thể xuất file bảng lương & chấm công");
  }
});

// PUT /api/admin/teacher-salaries/visibility/bulk — lock/unlock salary visibility for designated or all teachers
router.put("/teacher-salaries/visibility/bulk", ...adminOnly, async (req, res) => {
  const { visible, teacherIds } = req.body || {};
  if (typeof visible !== "boolean") {
    return sendError(res, 422, "visible phải là true hoặc false", "VALIDATION_ERROR");
  }
  let parsedIds = null;
  if (Array.isArray(teacherIds)) {
    parsedIds = teacherIds.map(parseId).filter(Boolean);
    if (parsedIds.length !== teacherIds.length) {
      return sendError(res, 422, "Danh sách teacherIds không hợp lệ", "VALIDATION_ERROR");
    }
  }
  try {
    const result = await bulkUpdateTeacherSalaryVisibility({
      teacherIds: parsedIds,
      visible,
      actorId: req.user.id,
      db: { query },
    });
    return res.json({
      success: true,
      message: visible
        ? `Đã mở quyền xem bảng lương cho ${result.updatedCount} giảng viên`
        : `Đã tạm khóa bảng lương đối với ${result.updatedCount} giảng viên`,
      data: result,
    });
  } catch (error) {
    return handleDbError(res, error, "Không thể cập nhật trạng thái mở/khóa bảng lương");
  }
});

// PUT /api/admin/teacher-salaries/:id/visibility — toggle salary visibility for a single designated teacher
router.put("/teacher-salaries/:id/visibility", ...adminOnly, async (req, res) => {
  const teacherId = parseId(req.params.id);
  if (!teacherId) return sendError(res, 422, "teacherId không hợp lệ", "VALIDATION_ERROR");
  if (typeof req.body?.visible !== "boolean") {
    return sendError(res, 422, "visible phải là true hoặc false", "VALIDATION_ERROR");
  }
  try {
    const updated = await updateTeacherSalaryVisibility({
      teacherId,
      visible: req.body.visible,
      actorId: req.user.id,
      db: { query },
    });
    return res.json({
      success: true,
      message: updated.salaryVisibleToTeacher
        ? "Đã mở bảng lương cho giảng viên này xem"
        : "Đã tạm khóa bảng lương của giảng viên này",
      data: updated,
    });
  } catch (error) {
    if (error.message === "TEACHER_NOT_FOUND") {
      return sendError(res, 404, "Không tìm thấy giảng viên", "NOT_FOUND");
    }
    return handleDbError(res, error, "Không thể cập nhật quyền xem bảng lương");
  }
});

// GET /api/admin/teacher-salaries/:id/detail — detailed session breakdown for a specific teacher
router.get("/teacher-salaries/:id/detail", ...adminOnly, async (req, res) => {
  const teacherId = parseId(req.params.id);
  if (!teacherId) return sendError(res, 422, "teacherId không hợp lệ", "VALIDATION_ERROR");
  try {
    const detail = await getTeacherSalaryDetail(teacherId, { query });
    if (!detail) return sendError(res, 404, "Không tìm thấy giảng viên", "NOT_FOUND");
    return res.json({ success: true, data: detail });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải chi tiết lương giảng viên");
  }
});

// PUT /api/admin/teacher-salaries/:id — assign / update base hourly rate for a teacher
router.put("/teacher-salaries/:id", ...adminOnly, async (req, res) => {
  const teacherId = parseId(req.params.id);
  if (!teacherId) return sendError(res, 422, "teacherId không hợp lệ", "VALIDATION_ERROR");

  const hourlyRate = Number(req.body.hourlyRate);
  if (!Number.isFinite(hourlyRate) || hourlyRate < 0) {
    return sendError(res, 422, "Mức lương theo giờ phải là số lớn hơn hoặc bằng 0", "VALIDATION_ERROR");
  }

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const updated = await updateTeacherHourlyRate({
      teacherId,
      hourlyRate,
      actorId: req.user.id,
      db: client,
    });
    await client.query("COMMIT");
    return res.json({
      success: true,
      message: `Đã cập nhật mức lương ${hourlyRate.toLocaleString("vi-VN")} đ/giờ cho giảng viên`,
      data: updated,
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.message === "TEACHER_NOT_FOUND") {
      return sendError(res, 404, "Không tìm thấy giảng viên", "NOT_FOUND");
    }
    return handleDbError(res, error, "Không thể cập nhật mức lương giảng viên");
  } finally {
    client.release();
  }
});

// PUT /api/admin/teacher-salaries/:id/classes/:classId — set / override hourly rate for a specific class
router.put("/teacher-salaries/:id/classes/:classId", ...adminOnly, async (req, res) => {
  const teacherId = parseId(req.params.id);
  const classId = parseId(req.params.classId);
  if (!teacherId || !classId) {
    return sendError(res, 422, "Thông tin giảng viên hoặc lớp học không hợp lệ", "VALIDATION_ERROR");
  }

  const rawOverride = req.body.hourlyRateOverride;
  let hourlyRateOverride = null;
  if (rawOverride !== null && rawOverride !== undefined && rawOverride !== "") {
    hourlyRateOverride = Number(rawOverride);
    if (!Number.isFinite(hourlyRateOverride) || hourlyRateOverride < 0) {
      return sendError(res, 422, "Mức lương của lớp phải là số không âm", "VALIDATION_ERROR");
    }
  }

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const updated = await updateTeacherClassHourlyRate({
      teacherId,
      classId,
      hourlyRateOverride,
      actorId: req.user.id,
      db: client,
    });
    await client.query("COMMIT");
    return res.json({
      success: true,
      message: hourlyRateOverride !== null
        ? `Đã cập nhật đơn giá riêng ${hourlyRateOverride.toLocaleString("vi-VN")} đ/giờ cho lớp học`
        : "Đã xóa đơn giá riêng, áp dụng lại mức lương mặc định của giảng viên",
      data: updated,
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể cập nhật đơn giá cho lớp học");
  } finally {
    client.release();
  }
});

// PUT /api/admin/teacher-salaries/sessions/:sessionId — adjust session duration or status
router.put("/teacher-salaries/sessions/:sessionId", ...adminOnly, async (req, res) => {
  const sessionId = parseId(req.params.sessionId);
  if (!sessionId) return sendError(res, 422, "sessionId không hợp lệ", "VALIDATION_ERROR");

  const { durationHours, status } = req.body;

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const updated = await updateSessionSalaryParameters({
      sessionId,
      durationHours,
      status,
      actorId: req.user.id,
      db: client,
    });
    await client.query("COMMIT");
    return res.json({
      success: true,
      message: "Đã cập nhật thông số buổi học phục vụ tính thù lao",
      data: updated,
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.message === "SESSION_NOT_FOUND") {
      return sendError(res, 404, "Không tìm thấy buổi học", "NOT_FOUND");
    }
    return handleDbError(res, error, "Không thể cập nhật thông số buổi học");
  } finally {
    client.release();
  }
});

// PUT /api/admin/teacher-salaries/:id/classes/:classId/settlement — update settlement & payment for ONE specific class
router.put("/teacher-salaries/:id/classes/:classId/settlement", ...adminOnly, async (req, res) => {
  const teacherId = parseId(req.params.id);
  const classId = parseId(req.params.classId);
  if (!teacherId || !classId) {
    return sendError(res, 422, "Thông tin giảng viên hoặc lớp học không hợp lệ", "VALIDATION_ERROR");
  }

  const {
    bonusAmount,
    deductionAmount,
    paidAmount,
    advanceAppliedAmount,
    remainingAmount,
    recordPaymentAmount = null,
    paymentMethod = null,
    transferReference = null,
    receiptCode = null,
    paymentStatus = "pending",
    notes,
    paidAt,
  } = req.body || {};

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const updated = await updateTeacherSalarySettlement({
      teacherId,
      classId,
      bonusAmount,
      deductionAmount,
      paidAmount,
      advanceAppliedAmount,
      remainingAmount,
      recordPaymentAmount,
      paymentMethod,
      transferReference,
      receiptCode,
      paymentStatus,
      notes,
      paidAt,
      sourceSystem: "admin_console",
      actorId: req.user.id,
      db: client,
    });
    await client.query("COMMIT");
    return res.json({
      success: true,
      message: Number(recordPaymentAmount || 0) > 0
        ? `Đã ghi nhận thanh toán ${Number(recordPaymentAmount).toLocaleString("vi-VN")} ₫ cho lớp LIVE-${classId}`
        : `Đã lưu quyết toán riêng cho lớp LIVE-${classId}`,
      data: updated,
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.message === "CLASS_NOT_FOUND") {
      return sendError(res, 404, "Không tìm thấy lớp học", "NOT_FOUND");
    }
    return handleDbError(res, error, "Không thể cập nhật quyết toán riêng của lớp học");
  } finally {
    client.release();
  }
});

// PUT /api/admin/teacher-salaries/:id/settlement — update settlement adjustments & payment status (supports optional classId)
router.put("/teacher-salaries/:id/settlement", ...adminOnly, async (req, res) => {
  const teacherId = parseId(req.params.id);
  if (!teacherId) return sendError(res, 422, "teacherId không hợp lệ", "VALIDATION_ERROR");

  const {
    classId = null,
    period = "all",
    bonusAmount = 0,
    deductionAmount = 0,
    paidAmount,
    advanceAppliedAmount,
    remainingAmount,
    recordPaymentAmount = null,
    paymentMethod = null,
    transferReference = null,
    receiptCode = null,
    paymentStatus = "pending",
    notes = "",
    paidAt = null,
  } = req.body;

  const parsedClassId = classId ? parseId(classId) : null;
  if (classId && !parsedClassId) {
    return sendError(res, 422, "classId không hợp lệ", "VALIDATION_ERROR");
  }

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const updated = await updateTeacherSalarySettlement({
      teacherId,
      classId: parsedClassId,
      period,
      bonusAmount,
      deductionAmount,
      paidAmount,
      advanceAppliedAmount,
      remainingAmount,
      recordPaymentAmount,
      paymentMethod,
      transferReference,
      receiptCode,
      paymentStatus,
      notes,
      paidAt,
      actorId: req.user.id,
      db: client,
    });
    await client.query("COMMIT");
    return res.json({
      success: true,
      message: "Đã cập nhật quyết toán và trạng thái thanh toán thù lao thành công",
      data: updated,
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể cập nhật quyết toán lương giảng viên");
  } finally {
    client.release();
  }
});

// GET /api/admin/users — server-side search, filter, sort and pagination.
router.get("/users", ...adminOnly, async (req, res) => {
  try {
    const page = parsePage(req.query.page, 1);
    const limit = parseLimit(req.query.limit);
    const params = [];
    const filters = [];
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    if (search) {
      params.push(`%${search}%`);
      filters.push(`(u.username ILIKE $${params.length} OR u.email ILIKE $${params.length} OR COALESCE(sp.full_name, '') ILIKE $${params.length})`);
    }
    if (VALID_ROLES.has(req.query.role)) {
      params.push(req.query.role);
      filters.push(`u.role = $${params.length}`);
    }
    if (["active", "locked"].includes(req.query.status)) {
      params.push(req.query.status === "locked");
      filters.push(`u.is_locked = $${params.length}`);
    }
    const sortSql = {
      newest: "u.created_at DESC, u.id DESC",
      username: "u.username ASC, u.id ASC",
      email: "u.email ASC, u.id ASC",
    }[req.query.sort] || "u.created_at DESC, u.id DESC";
    const offset = (page - 1) * limit;
    params.push(limit, offset);
    const result = await query(
      `SELECT u.id, u.username, u.email, u.role, u.gender, u.avatar_url,
              u.is_locked, u.locked_reason, u.locked_at,
              u.device_limit_attempts, u.device_limit_last_attempt_at,
              u.is_vip, u.email_verified, u.oauth_provider,
              u.is_management_managed, u.lms_account_status, u.is_internal_test_account,
              (u.password_hash IS NOT NULL) AS has_password,
              COALESCE(u.hourly_rate, 0)::numeric(12,2) AS hourly_rate,
              u.created_at, u.updated_at, COALESCE(sp.full_name, u.username) AS full_name,
              COUNT(*) OVER()::int AS total_count
       FROM users u LEFT JOIN student_profiles sp ON sp.user_id = u.id
       ${filters.length ? `WHERE ${filters.join(" AND ")}` : ""}
       ORDER BY ${sortSql} LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    const total = Number(result.rows[0]?.total_count || 0);
    return res.json({
      success: true,
      data: result.rows.map(({ total_count: _total, ...row }) => safeUser(row)),
      pagination: { page, limit, total, totalPages: Math.ceil(total / limit) },
    });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải danh sách người dùng");
  }
});

// POST /api/admin/users — explicit allow-list; password hash never leaves the server.
router.post("/users", ...adminOnly, async (req, res) => {
  const client = await getClient();
  try {
    const username = normalizeText(req.body.username, 50, { required: true });
    const email = normalizeText(req.body.email, 255, { required: true }).toLowerCase();
    const password = normalizeText(req.body.password, 200, { required: true });
    if (password.length < 6) return sendError(res, 422, "Mật khẩu phải có ít nhất 6 ký tự", "VALIDATION_ERROR");
    const role = req.body.role || "user";
    const gender = req.body.gender || "other";
    if (!VALID_ROLES.has(role)) return sendError(res, 422, "Vai trò không hợp lệ", "VALIDATION_ERROR");
    if (!VALID_GENDERS.has(gender)) return sendError(res, 422, "Giới tính không hợp lệ", "VALIDATION_ERROR");
    const avatarUrl = req.body.avatarUrl === undefined ? null : normalizeText(req.body.avatarUrl, 1000);
    const hourlyRate = req.body.hourlyRate !== undefined ? Math.max(0, Number(req.body.hourlyRate) || 0) : 0;
    const hash = await bcrypt.hash(password, 12);
    const fullName = normalizeText(req.body.fullName, 120);
    await client.query("BEGIN");
    const result = await client.query(
      `INSERT INTO users
         (username, email, password_hash, gender, avatar_url, role, hourly_rate,
          email_verified, is_locked, is_management_managed, lms_account_status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, FALSE, $8, $9)
       RETURNING id, username, email, role, gender, avatar_url, hourly_rate, is_locked,
                 is_vip, email_verified, oauth_provider, password_hash,
                 is_management_managed, lms_account_status, is_internal_test_account, created_at, updated_at`,
      [username, email, hash, gender, avatarUrl, role, hourlyRate, role === "user", role === "user" ? "active" : "unmanaged"],
    );
    if (fullName) {
      await client.query(
        `INSERT INTO student_profiles (user_id, full_name) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name`,
        [result.rows[0].id, fullName],
      );
      result.rows[0].full_name = fullName;
    }
    await recordAuditEvent({ db: client, actorId: req.user.id, action: "user.created", entityType: "user", entityId: result.rows[0].id, afterState: auditUserState(result.rows[0]), metadata: { ip: req.ip } });
    await client.query("COMMIT");
    return res.status(201).json({ success: true, data: safeUser(result.rows[0]), message: "Tạo tài khoản thành công" });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (["REQUIRED", "INVALID_TEXT"].includes(error.message)) return sendError(res, 422, "Thông tin tài khoản không hợp lệ", "VALIDATION_ERROR");
    return handleDbError(res, error, "Không thể tạo tài khoản");
  } finally {
    client.release();
  }
});

// Compatibility endpoint for the restored Gemini AdminUser screen.
// It keeps the legacy /lock URL while applying the same admin policy and audit trail.
router.patch("/users/:id/lock", ...adminOnly, async (req, res) => {
  const userId = parseId(req.params.id);
  if (!userId || typeof req.body.isLocked !== "boolean") return sendError(res, 422, "Thông tin khóa tài khoản không hợp lệ", "VALIDATION_ERROR");
  if (userId === Number(req.user.id) && req.body.isLocked) return sendError(res, 422, "Không thể tự khóa tài khoản quản trị", "SELF_LOCK_FORBIDDEN");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const before = await getUser(userId, client);
    if (!before) { await client.query("ROLLBACK"); return sendError(res, 404, "Không tìm thấy người dùng", "NOT_FOUND"); }
    if (before.role === "admin" && req.body.isLocked && !(await ensureAnotherAdmin(userId, client))) {
      await client.query("ROLLBACK");
      return sendError(res, 409, "Phải còn ít nhất một quản trị viên đang hoạt động", "LAST_ADMIN_PROTECTED");
    }
    const result = await client.query(
      `UPDATE users
       SET is_locked = $1,
           locked_reason = CASE WHEN $1 THEN 'ADMIN_LOCK' ELSE NULL END,
           locked_at = CASE WHEN $1 THEN NOW() ELSE NULL END,
           device_limit_attempts = CASE WHEN $1 THEN device_limit_attempts ELSE 0 END,
           device_limit_last_attempt_at = CASE WHEN $1 THEN device_limit_last_attempt_at ELSE NULL END,
           updated_at = NOW()
       WHERE id = $2
       RETURNING id, username, email, role, gender, avatar_url, hourly_rate, is_locked,
                 locked_reason, locked_at, device_limit_attempts, device_limit_last_attempt_at,
                 is_vip, email_verified, oauth_provider, password_hash,
                 is_management_managed, lms_account_status, is_internal_test_account, created_at, updated_at`,
      [req.body.isLocked, userId],
    );
    if (req.body.isLocked) {
      await client.query(
        `UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, NOW())
         WHERE user_id = $1 AND revoked_at IS NULL`,
        [userId],
      );
    }
    await recordAuditEvent({ db: client, actorId: req.user.id, action: req.body.isLocked ? "user.locked" : "user.unlocked", entityType: "user", entityId: userId, beforeState: auditUserState(before), afterState: auditUserState(result.rows[0]), metadata: { ip: req.ip } });
    await client.query("COMMIT");
    return res.json({ success: true, data: safeUser(result.rows[0]), message: req.body.isLocked ? "Đã khóa tài khoản" : "Đã mở khóa tài khoản" });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể đổi trạng thái tài khoản");
  } finally { client.release(); }
});

// PATCH /api/admin/users/:id — only fields in this allow-list are mutable.
router.patch("/users/:id", ...adminOnly, async (req, res) => {
  const userId = parseId(req.params.id);
  if (!userId) return sendError(res, 422, "userId không hợp lệ", "VALIDATION_ERROR");
  if (userId === Number(req.user.id) && req.body.isLocked === true) return sendError(res, 422, "Không thể tự khóa tài khoản quản trị", "SELF_LOCK_FORBIDDEN");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const before = await getUser(userId, client);
    if (!before) { await client.query("ROLLBACK"); return sendError(res, 404, "Không tìm thấy người dùng", "NOT_FOUND"); }
    const nextRole = req.body.role === undefined ? before.role : req.body.role;
    if (!VALID_ROLES.has(nextRole)) { await client.query("ROLLBACK"); return sendError(res, 422, "Vai trò không hợp lệ", "VALIDATION_ERROR"); }
    if (before.role === "admin" && nextRole !== "admin" && !(await ensureAnotherAdmin(userId, client))) {
      await client.query("ROLLBACK");
      return sendError(res, 409, "Không thể hạ cấp quản trị viên cuối cùng", "LAST_ADMIN_PROTECTED");
    }
    if (before.role === "admin" && nextRole === "admin" && req.body.isLocked === true
      && !(await ensureAnotherAdmin(userId, client))) {
      await client.query("ROLLBACK");
      return sendError(res, 409, "Phải còn ít nhất một quản trị viên đang hoạt động", "LAST_ADMIN_PROTECTED");
    }
    const fields = [];
    const values = [];
    const add = (sql, value) => { values.push(value); fields.push(`${sql} = $${values.length}`); };
    if (req.body.username !== undefined) add("username", normalizeText(req.body.username, 50, { required: true }));
    if (req.body.email !== undefined) add("email", normalizeText(req.body.email, 255, { required: true }).toLowerCase());
    if (req.body.gender !== undefined) {
      if (!VALID_GENDERS.has(req.body.gender)) { await client.query("ROLLBACK"); return sendError(res, 422, "Giới tính không hợp lệ", "VALIDATION_ERROR"); }
      add("gender", req.body.gender);
    }
    if (req.body.avatarUrl !== undefined) add("avatar_url", normalizeText(req.body.avatarUrl, 1000));
    if (req.body.role !== undefined) add("role", nextRole);
    if (nextRole !== "user" && before.role === "user") {
      add("is_management_managed", false);
      add("lms_account_status", "unmanaged");
    }
    if (req.body.hourlyRate !== undefined) {
      const parsedRate = Number(req.body.hourlyRate);
      if (!Number.isFinite(parsedRate) || parsedRate < 0) {
        await client.query("ROLLBACK");
        return sendError(res, 422, "Mức lương theo giờ không hợp lệ", "VALIDATION_ERROR");
      }
      add("hourly_rate", parsedRate);
    }
    if (req.body.isLocked !== undefined) {
      if (typeof req.body.isLocked !== "boolean") { await client.query("ROLLBACK"); return sendError(res, 422, "isLocked không hợp lệ", "VALIDATION_ERROR"); }
      add("is_locked", req.body.isLocked);
      add("locked_reason", req.body.isLocked ? "ADMIN_LOCK" : null);
      add("locked_at", req.body.isLocked ? new Date() : null);
      if (!req.body.isLocked) {
        add("device_limit_attempts", 0);
        add("device_limit_last_attempt_at", null);
      }
    }
    if (req.body.newPassword !== undefined) {
      const newPassword = normalizeText(req.body.newPassword, 200, { required: true });
      if (newPassword.length < 6) { await client.query("ROLLBACK"); return sendError(res, 422, "Mật khẩu phải có ít nhất 6 ký tự", "VALIDATION_ERROR"); }
      add("password_hash", await bcrypt.hash(newPassword, 12));
    }
    const fullName = req.body.fullName === undefined ? undefined : normalizeText(req.body.fullName, 120);
    let after = before;
    let roleTransitionSummary = null;
    if (fields.length) {
      values.push(userId);
      const result = await client.query(
        `UPDATE users SET ${fields.join(", ")}, updated_at = NOW() WHERE id = $${values.length}
         RETURNING id, username, email, role, gender, avatar_url, hourly_rate, is_locked,
                   locked_reason, locked_at, device_limit_attempts, device_limit_last_attempt_at,
                   is_vip, email_verified, oauth_provider, password_hash,
                   is_management_managed, lms_account_status, is_internal_test_account, created_at, updated_at`,
        values,
      );
      after = result.rows[0];
      roleTransitionSummary = await reconcileRoleTransition({
        userId,
        beforeRole: before.role,
        nextRole,
        db: client,
      });
      if (req.body.isLocked === true || req.body.newPassword !== undefined || nextRole !== before.role) {
        await client.query(
          `UPDATE user_sessions SET revoked_at = COALESCE(revoked_at, NOW())
           WHERE user_id = $1 AND revoked_at IS NULL`,
          [userId],
        );
      }
      if (nextRole === "user") {
        await client.query(
          `UPDATE users
           SET is_management_managed = TRUE, lms_account_status = 'active',
               device_limit_attempts = 0, device_limit_last_attempt_at = NULL
           WHERE id = $1`,
          [userId],
        );
        after.is_management_managed = true;
        after.lms_account_status = "active";
        await enforceStudentDeviceLimit(userId, req.user.id, client);
      } else if (before.role === "user") {
        after.is_management_managed = false;
        after.lms_account_status = "unmanaged";
      }
    }
    if (fullName !== undefined) {
      await client.query(
        `INSERT INTO student_profiles (user_id, full_name) VALUES ($1, $2)
         ON CONFLICT (user_id) DO UPDATE SET full_name = EXCLUDED.full_name`,
        [userId, fullName || null],
      );
      after.full_name = fullName || after.username;
    }
    await recordAuditEvent({
      db: client,
      actorId: req.user.id,
      action: before.is_locked !== after.is_locked ? (after.is_locked ? "user.locked" : "user.unlocked") : "user.updated",
      entityType: "user",
      entityId: userId,
      beforeState: auditUserState(before),
      afterState: auditUserState(after),
      metadata: { ip: req.ip, ...(roleTransitionSummary ? { roleTransition: roleTransitionSummary } : {}) },
    });
    await client.query("COMMIT");
    return res.json({ success: true, data: safeUser(after), message: "Cập nhật người dùng thành công" });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (["REQUIRED", "INVALID_TEXT"].includes(error.message)) return sendError(res, 422, "Thông tin cập nhật không hợp lệ", "VALIDATION_ERROR");
    return handleDbError(res, error, "Không thể cập nhật người dùng");
  } finally {
    client.release();
  }
});

const getTrustedDevicesHandler = async (req, res) => {
  const userId = parseId(req.params.id);
  if (!userId) return sendError(res, 422, "userId không hợp lệ", "VALIDATION_ERROR");

  try {
    const user = await getUser(userId);
    if (!user) return sendError(res, 404, "Không tìm thấy người dùng", "NOT_FOUND");
    const currentDeviceId = userId === Number(req.user.id) ? req.authSession?.trustedDeviceId : null;
    const devices = await listTrustedDevicesForUser(userId, currentDeviceId);
    const recordUsed = devices.filter((device) => device.isRecordDevice).length;
    return res.json({
      success: true,
      data: {
        limit: getTrustedDeviceLimitForRole(user.role),
        used: devices.length,
        recordLimit: getRecordDeviceLimitForRole(user.role),
        recordUsed,
        devices,
        security: {
          isLocked: Boolean(user.is_locked),
          lockedReason: user.locked_reason || null,
          lockedAt: user.locked_at || null,
          deviceLimitAttempts: Number(user.device_limit_attempts || 0),
          deviceLimitLastAttemptAt: user.device_limit_last_attempt_at || null,
        },
      },
    });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải danh sách thiết bị tin cậy");
  }
};

const deleteTrustedDeviceHandler = async (req, res) => {
  const userId = parseId(req.params.id);
  const deviceId = parseId(req.params.deviceId);
  if (!userId || !deviceId) return sendError(res, 422, "Thông tin thiết bị không hợp lệ", "VALIDATION_ERROR");

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const deviceResult = await client.query(
      `SELECT id, user_id, device_name, user_agent, host(first_ip) AS first_ip,
              host(last_ip) AS last_ip, first_seen_at, last_seen_at, last_login_at
       FROM trusted_login_devices
       WHERE id = $1 AND user_id = $2 AND revoked_at IS NULL
       FOR UPDATE`,
      [deviceId, userId],
    );
    const device = deviceResult.rows[0];
    if (!device) {
      await client.query("ROLLBACK");
      return sendError(res, 404, "Không tìm thấy thiết bị tin cậy", "NOT_FOUND");
    }

    await client.query(
      `UPDATE user_sessions
       SET revoked_at = COALESCE(revoked_at, NOW())
       WHERE trusted_device_id = $1 AND revoked_at IS NULL`,
      [deviceId],
    );
    await client.query(
      `UPDATE trusted_login_devices
       SET revoked_at = NOW(), revoked_by = $1
       WHERE id = $2`,
      [req.user.id, deviceId],
    );
    await recordAuditEvent({
      db: client,
      actorId: req.user.id,
      action: "user.trusted_device.removed",
      entityType: "trusted_login_device",
      entityId: deviceId,
      beforeState: device,
      afterState: { ...device, revoked: true },
      metadata: { ip: req.ip, targetUserId: userId },
    });
    await client.query("COMMIT");
    return res.json({
      success: true,
      data: { id: deviceId, userId },
      message: "Đã xóa thiết bị tin cậy và thu hồi toàn bộ phiên đăng nhập của thiết bị này",
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể xóa thiết bị tin cậy");
  } finally {
    client.release();
  }
};

router.get("/users/:id/devices", ...adminOnly, getTrustedDevicesHandler);
router.get("/users/:id/trusted-devices", ...adminOnly, getTrustedDevicesHandler);
router.delete("/users/:id/devices/:deviceId", ...adminOnly, deleteTrustedDeviceHandler);
router.delete("/users/:id/trusted-devices/:deviceId", ...adminOnly, deleteTrustedDeviceHandler);

router.delete("/users/:id", ...adminOnly, async (req, res) => {
  const userId = parseId(req.params.id);
  if (!userId) return sendError(res, 422, "userId không hợp lệ", "VALIDATION_ERROR");
  if (userId === Number(req.user.id)) return sendError(res, 422, "Không thể tự xóa tài khoản đang đăng nhập", "SELF_DELETE_FORBIDDEN");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const before = await getUser(userId, client);
    if (!before) { await client.query("ROLLBACK"); return sendError(res, 404, "Không tìm thấy người dùng", "NOT_FOUND"); }
    if (before.role === "admin" && !(await ensureAnotherAdmin(userId, client))) {
      await client.query("ROLLBACK");
      return sendError(res, 409, "Không thể xóa quản trị viên cuối cùng", "LAST_ADMIN_PROTECTED");
    }
    await recordAuditEvent({ db: client, actorId: req.user.id, action: "user.deleted", entityType: "user", entityId: userId, beforeState: auditUserState(before), metadata: { ip: req.ip } });
    await client.query("DELETE FROM users WHERE id = $1", [userId]);
    await client.query("COMMIT");
    return res.json({ success: true, data: { id: userId }, message: "Đã xóa tài khoản" });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể xóa tài khoản");
  } finally {
    client.release();
  }
});

// GET /api/admin/courses — safe course rows with counts for the console.
router.get("/courses", ...adminOnly, async (req, res) => {
  try {
    const page = parsePage(req.query.page, 1);
    const limit = parseLimit(req.query.limit);
    const params = [];
    const filters = [];
    const search = typeof req.query.search === "string" ? req.query.search.trim() : "";
    if (search) { params.push(`%${search}%`); filters.push(`(COALESCE(c.title, c.name) ILIKE $${params.length} OR c.slug ILIKE $${params.length})`); }
    if (VALID_CATEGORIES.has(req.query.category)) { params.push(req.query.category); filters.push(`c.category = $${params.length}`); }
    if (["published", "draft"].includes(req.query.status)) { params.push(req.query.status === "published"); filters.push(`c.is_published = $${params.length}`); }
    const sortSql = {
      newest: "c.updated_at DESC, c.id DESC",
      title: "COALESCE(c.title, c.name) ASC, c.id ASC",
      enrollments: "active_enrollments DESC, c.id DESC",
    }[req.query.sort] || "c.updated_at DESC, c.id DESC";
    const offset = (page - 1) * limit;
    params.push(limit, offset);
    const result = await query(
      `${courseSelect}, COUNT(*) OVER()::int AS total_count
       FROM courses c LEFT JOIN users u ON u.id = c.author_id
       ${filters.length ? `WHERE ${filters.join(" AND ")}` : ""}
       ORDER BY ${sortSql} LIMIT $${params.length - 1} OFFSET $${params.length}`,
      params,
    );
    const total = Number(result.rows[0]?.total_count || 0);
    return res.json({ success: true, data: result.rows.map(({ total_count: _total, ...course }) => course), pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải danh sách khóa học");
  }
});

const validateCourseInput = (body, { partial = false } = {}) => {
  const output = {};
  if (!partial) {
    output.title = normalizeText(body.title, 255, { required: true });
    output.slug = normalizeSlug(normalizeText(body.slug || body.title, 300, { required: true }));
  } else {
    if (body.title !== undefined) output.title = normalizeText(body.title, 255, { required: true });
    if (body.slug !== undefined) output.slug = normalizeSlug(normalizeText(body.slug, 300, { required: true }));
  }
  if (output.slug !== undefined && output.slug.length < 3) throw new Error("INVALID_SLUG");
  if (!partial || body.description !== undefined) output.description = body.description === null ? "" : normalizeText(body.description, 10000) || "";
  if (!partial || body.category !== undefined) output.category = body.category || "HSK";
  if (!partial || body.level !== undefined) output.level = body.level || "beginner";
  if ((output.category !== undefined && !VALID_CATEGORIES.has(output.category))
      || (output.level !== undefined && !VALID_LEVELS.has(output.level))) throw new Error("INVALID_ENUM");
  if (!partial || body.price !== undefined) {
    const price = Number(body.price ?? 0);
    if (!Number.isFinite(price) || price < 0) throw new Error("INVALID_PRICE");
    output.price = price;
  }
  if (!partial || body.isFree !== undefined) {
    if (body.isFree !== undefined && typeof body.isFree !== "boolean") throw new Error("INVALID_BOOLEAN");
    output.is_free = body.isFree ?? true;
  }
  if (!partial || body.thumbnailUrl !== undefined) output.thumbnail_url = normalizeText(body.thumbnailUrl, 1000);
  if (body.isPublished !== undefined || body.status !== undefined) {
    output.is_published = typeof body.isPublished === "boolean" ? body.isPublished : body.status === "published";
  }
  return output;
};

router.get("/courses/:id/curriculum", ...adminOnly, async (req, res) => {
  const courseId = parseId(req.params.id);
  if (!courseId) return sendError(res, 422, "courseId không hợp lệ", "VALIDATION_ERROR");
  try {
    const course = await getCourse(courseId);
    if (!course) return sendError(res, 404, "Không tìm thấy khóa học", "NOT_FOUND");
    const [sections, lessons] = await Promise.all([
      query("SELECT id, course_id, title, sort_order, created_at, updated_at FROM sections WHERE course_id = $1 ORDER BY sort_order, id", [courseId]),
       query(`SELECT l.id, l.course_id, l.section_id, COALESCE(l.title, l.name) AS title, l.description, l.learning_url,
                    COALESCE(l.duration_seconds, l.video_duration_seconds, 0) AS duration_seconds,
                    l.is_preview, l.is_published, l.sort_order, l.video_asset_id,
                    (va.id IS NOT NULL AND va.status = 'ready') AS has_video
             FROM lessons l LEFT JOIN video_assets va ON va.id = l.video_asset_id
             WHERE l.course_id = $1 ORDER BY l.sort_order, l.id`, [courseId]),
    ]);
    return res.json({ success: true, data: { course, sections: sections.rows, lessons: lessons.rows } });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải giáo trình khóa học");
  }
});

// Admin-only mapping between dated class sessions and the reusable course syllabus.
router.get("/courses/:id/session-curriculum", ...adminOnly, async (req, res) => {
  const courseId = parseId(req.params.id);
  if (!courseId) return sendError(res, 422, "courseId không hợp lệ", "VALIDATION_ERROR");
  try {
    const course = await getCourse(courseId);
    if (!course) return sendError(res, 404, "Không tìm thấy khóa học", "NOT_FOUND");
    const [classes, sessions, teachers] = await Promise.all([
      query(
        `SELECT id, title, status, instructor_id, created_at
         FROM live_classes WHERE course_id = $1
         ORDER BY CASE status WHEN 'active' THEN 0 ELSE 1 END, created_at DESC, id DESC`,
        [courseId],
      ),
      query(
        `SELECT cs.id, cs.live_class_id, cs.title, cs.start_time, cs.end_time, cs.status,
                cs.course_section_id, s.title AS course_section_title,
                cs.lesson_id, COALESCE(l.title, l.name) AS lesson_title
         FROM class_sessions cs
         JOIN live_classes lc ON lc.id = cs.live_class_id
         LEFT JOIN sections s ON s.id = cs.course_section_id
         LEFT JOIN lessons l ON l.id = cs.lesson_id
         WHERE lc.course_id = $1 AND cs.status <> 'cancelled'
         ORDER BY cs.start_time, cs.id`,
        [courseId],
      ),
      query(
        `WITH candidates AS (
           SELECT lc.id AS live_class_id, lc.instructor_id AS teacher_id
           FROM live_classes lc
           WHERE lc.course_id = $1 AND lc.instructor_id IS NOT NULL
           UNION
           SELECT ct.live_class_id, ct.teacher_id
           FROM class_teachers ct
           JOIN live_classes lc ON lc.id = ct.live_class_id
           WHERE lc.course_id = $1 AND ct.status = 'active'
         )
         SELECT candidates.live_class_id, u.id, COALESCE(u.username, u.email) AS name,
                u.email, COALESCE(ct.can_manage_curriculum, FALSE) AS can_manage_curriculum
         FROM candidates
         JOIN users u ON u.id = candidates.teacher_id AND u.role = 'creator'
         LEFT JOIN class_teachers ct ON ct.live_class_id = candidates.live_class_id
                                    AND ct.teacher_id = candidates.teacher_id
         ORDER BY candidates.live_class_id, name, u.id`,
        [courseId],
      ),
    ]);
    const sessionsByClass = new Map();
    for (const session of sessions.rows) {
      const key = String(session.live_class_id);
      sessionsByClass.set(key, [...(sessionsByClass.get(key) || []), session]);
    }
    const teachersByClass = new Map();
    for (const teacher of teachers.rows) {
      const key = String(teacher.live_class_id);
      teachersByClass.set(key, [...(teachersByClass.get(key) || []), teacher]);
    }
    return res.json({
      success: true,
      data: {
        classes: classes.rows.map((liveClass) => ({
          ...liveClass,
          sessions: sessionsByClass.get(String(liveClass.id)) || [],
          teachers: teachersByClass.get(String(liveClass.id)) || [],
        })),
      },
    });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải phân bổ chương trình theo buổi học");
  }
});

router.patch("/class-sessions/:sessionId/curriculum", ...adminOnly, async (req, res) => {
  const sessionId = parseId(req.params.sessionId);
  if (!sessionId) return sendError(res, 422, "sessionId không hợp lệ", "VALIDATION_ERROR");
  const sectionId = req.body?.sectionId === null || req.body?.sectionId === "" ? null : parseId(req.body?.sectionId);
  const lessonId = req.body?.lessonId === null || req.body?.lessonId === "" ? null : parseId(req.body?.lessonId);
  if (req.body?.sectionId !== null && req.body?.sectionId !== "" && !sectionId) return sendError(res, 422, "sectionId không hợp lệ", "VALIDATION_ERROR");
  if (req.body?.lessonId !== null && req.body?.lessonId !== "" && !lessonId) return sendError(res, 422, "lessonId không hợp lệ", "VALIDATION_ERROR");

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const currentResult = await client.query(
      `SELECT cs.id, cs.live_class_id, cs.course_section_id, cs.lesson_id, lc.course_id
       FROM class_sessions cs JOIN live_classes lc ON lc.id = cs.live_class_id
       WHERE cs.id = $1 FOR UPDATE OF cs`,
      [sessionId],
    );
    const current = currentResult.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      return sendError(res, 404, "Không tìm thấy buổi học", "NOT_FOUND");
    }

    let resolvedSectionId = sectionId;
    if (lessonId) {
      const lessonResult = await client.query(
        "SELECT id, section_id FROM lessons WHERE id = $1 AND course_id = $2",
        [lessonId, current.course_id],
      );
      if (!lessonResult.rows.length) {
        await client.query("ROLLBACK");
        return sendError(res, 422, "Bài học không thuộc khóa học của lớp", "VALIDATION_ERROR");
      }
      const lessonSectionId = Number(lessonResult.rows[0].section_id);
      if (resolvedSectionId && Number(resolvedSectionId) !== lessonSectionId) {
        await client.query("ROLLBACK");
        return sendError(res, 422, "Bài học không thuộc chương đã chọn", "VALIDATION_ERROR");
      }
      resolvedSectionId = lessonSectionId;
    } else if (resolvedSectionId) {
      const sectionResult = await client.query(
        "SELECT 1 FROM sections WHERE id = $1 AND course_id = $2",
        [resolvedSectionId, current.course_id],
      );
      if (!sectionResult.rows.length) {
        await client.query("ROLLBACK");
        return sendError(res, 422, "Chương không thuộc khóa học của lớp", "VALIDATION_ERROR");
      }
    }

    const result = await client.query(
      `UPDATE class_sessions
       SET course_section_id = $2, lesson_id = $3, updated_at = NOW()
       WHERE id = $1
       RETURNING id, live_class_id, title, start_time, end_time, status,
                 course_section_id, lesson_id`,
      [sessionId, resolvedSectionId, lessonId],
    );
    await recordAuditEvent({
      db: client,
      actorId: req.user.id,
      action: "class_session.curriculum_assigned",
      entityType: "class_session",
      entityId: sessionId,
      beforeState: { sectionId: current.course_section_id, lessonId: current.lesson_id },
      afterState: { sectionId: resolvedSectionId, lessonId },
      metadata: { ip: req.ip, liveClassId: current.live_class_id },
    });
    await client.query("COMMIT");
    return res.json({ success: true, data: result.rows[0], message: "Đã gán nội dung cho buổi học" });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể gán nội dung cho buổi học");
  } finally {
    client.release();
  }
});

router.patch("/classes/:classId/teachers/:teacherId/curriculum-permission", ...adminOnly, async (req, res) => {
  const classId = parseId(req.params.classId);
  const teacherId = parseId(req.params.teacherId);
  if (!classId || !teacherId || typeof req.body?.allowed !== "boolean") {
    return sendError(res, 422, "Thông tin phân quyền không hợp lệ", "VALIDATION_ERROR");
  }
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const membership = await client.query(
      `SELECT lc.instructor_id,
              EXISTS (SELECT 1 FROM class_teachers ct WHERE ct.live_class_id = lc.id
                      AND ct.teacher_id = $2 AND ct.status = 'active') AS is_assigned
       FROM live_classes lc JOIN users u ON u.id = $2 AND u.role = 'creator'
       WHERE lc.id = $1 FOR UPDATE OF lc`,
      [classId, teacherId],
    );
    const row = membership.rows[0];
    if (!row || (String(row.instructor_id) !== String(teacherId) && !row.is_assigned)) {
      await client.query("ROLLBACK");
      return sendError(res, 422, "Giáo viên chưa được phân công giảng lớp này", "VALIDATION_ERROR");
    }
    const result = await client.query(
      `INSERT INTO class_teachers (live_class_id, teacher_id, teaching_role, status, can_manage_curriculum)
       VALUES ($1, $2, $3, 'active', $4)
       ON CONFLICT (live_class_id, teacher_id) DO UPDATE
       SET can_manage_curriculum = EXCLUDED.can_manage_curriculum,
           status = 'active', updated_at = NOW()
       RETURNING live_class_id, teacher_id, can_manage_curriculum`,
      [classId, teacherId, String(row.instructor_id) === String(teacherId) ? "lead" : "co_teacher", req.body.allowed],
    );
    await recordAuditEvent({
      db: client,
      actorId: req.user.id,
      action: "class_teacher.curriculum_permission_updated",
      entityType: "class_teacher",
      entityId: teacherId,
      afterState: { classId, teacherId, allowed: req.body.allowed },
      metadata: { ip: req.ip },
    });
    await client.query("COMMIT");
    return res.json({ success: true, data: result.rows[0], message: req.body.allowed ? "Đã cấp quyền quản lý chương" : "Đã thu hồi quyền quản lý chương" });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể cập nhật quyền giáo viên");
  } finally {
    client.release();
  }
});

router.post("/courses", ...adminOnly, async (req, res) => {
  try {
    const input = validateCourseInput(req.body);
    const result = await query(
      `INSERT INTO courses (name, title, slug, description, author_id, category, level, price, is_free, thumbnail_url, is_published)
       VALUES ($1, $1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, name, title, slug, description, category, level, price, is_free, thumbnail_url, is_published, author_id, created_at, updated_at`,
      [input.title, input.slug, input.description, req.user.id, input.category, input.level, input.price, input.is_free, input.thumbnail_url, input.is_published ?? false],
    );
    await recordAuditEvent({ actorId: req.user.id, action: "course.created", entityType: "course", entityId: result.rows[0].id, afterState: auditCourseState(result.rows[0]), metadata: { ip: req.ip } });
    await recordCourseCatalogMutation({
      courseId: result.rows[0].id,
      eventType: (input.is_published ?? false) ? "course.published" : "course.upserted",
      correlationId: req.get?.("X-Correlation-ID") || null,
    });
    return res.status(201).json({ success: true, data: result.rows[0], message: "Tạo khóa học thành công" });
  } catch (error) {
    if (["REQUIRED", "INVALID_TEXT", "INVALID_SLUG", "INVALID_ENUM", "INVALID_PRICE", "INVALID_BOOLEAN"].includes(error.message)) return sendError(res, 422, "Thông tin khóa học không hợp lệ", "VALIDATION_ERROR");
    return handleDbError(res, error, "Không thể tạo khóa học");
  }
});

router.patch("/courses/:id", ...adminOnly, async (req, res) => {
  const courseId = parseId(req.params.id);
  if (!courseId) return sendError(res, 422, "courseId không hợp lệ", "VALIDATION_ERROR");
  try {
    const before = await getCourse(courseId);
    if (!before) return sendError(res, 404, "Không tìm thấy khóa học", "NOT_FOUND");
    const input = validateCourseInput(req.body, { partial: true });
    const mapping = { title: "title", slug: "slug", description: "description", category: "category", level: "level", price: "price", is_free: "is_free", thumbnail_url: "thumbnail_url", is_published: "is_published" };
    const fields = [];
    const values = [];
    Object.entries(input).forEach(([key, value]) => { values.push(value); fields.push(`${mapping[key]} = $${values.length}`); });
    if (!fields.length) return sendError(res, 422, "Không có trường được phép cập nhật", "VALIDATION_ERROR");
    if (input.title !== undefined) { values.push(input.title); fields.push(`name = $${values.length}`); }
    values.push(courseId);
    const result = await query(`UPDATE courses SET ${fields.join(", ")}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`, values);
    const after = result.rows[0];
    const action = before.is_published !== after.is_published ? "course.published_status_changed" : "course.updated";
    const catalogEventType = before.is_published !== after.is_published
      ? (after.is_published ? "course.published" : "course.unpublished")
      : "course.upserted";
    await recordAuditEvent({ actorId: req.user.id, action, entityType: "course", entityId: courseId, beforeState: auditCourseState(before), afterState: auditCourseState(after), metadata: { ip: req.ip } });
    await recordCourseCatalogMutation({
      courseId,
      eventType: catalogEventType,
      correlationId: req.get?.("X-Correlation-ID") || null,
    });
    return res.json({ success: true, data: after, message: "Cập nhật khóa học thành công" });
  } catch (error) {
    if (["REQUIRED", "INVALID_TEXT", "INVALID_SLUG", "INVALID_ENUM", "INVALID_PRICE", "INVALID_BOOLEAN"].includes(error.message)) return sendError(res, 422, "Thông tin khóa học không hợp lệ", "VALIDATION_ERROR");
    return handleDbError(res, error, "Không thể cập nhật khóa học");
  }
});

router.delete("/courses/:id", ...adminOnly, async (req, res) => {
  const courseId = parseId(req.params.id);
  if (!courseId) return sendError(res, 422, "courseId không hợp lệ", "VALIDATION_ERROR");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const course = await getCourse(courseId, client);
    if (!course) { await client.query("ROLLBACK"); return sendError(res, 404, "Không tìm thấy khóa học", "NOT_FOUND"); }
    const counts = await client.query(`SELECT
      (SELECT COUNT(*)::int FROM enrollments e JOIN users eu ON eu.id = e.user_id
       WHERE e.course_id = $1 AND COALESCE(eu.is_internal_test_account, FALSE) = FALSE) AS enrollments,
      (SELECT COUNT(*)::int FROM lesson_progress lp JOIN users progress_user ON progress_user.id = lp.user_id
       WHERE lp.course_id = $1 AND COALESCE(progress_user.is_internal_test_account, FALSE) = FALSE) AS progress`, [courseId]);
    const details = { enrollmentsCount: Number(counts.rows[0].enrollments || 0), progressCount: Number(counts.rows[0].progress || 0) };
    if (details.enrollmentsCount > 0 || details.progressCount > 0) {
      await client.query("ROLLBACK");
      return sendError(res, 409, "Không thể xóa khóa học đã có dữ liệu học tập; hãy chuyển về bản nháp", "COURSE_HAS_LEARNING_DATA", details);
    }
    await recordAuditEvent({ db: client, actorId: req.user.id, action: "course.deleted", entityType: "course", entityId: courseId, beforeState: auditCourseState(course), metadata: { ...details, ip: req.ip } });
    await recordCourseCatalogMutation({
      db: client,
      courseId,
      eventType: "course.tombstoned",
      deleted: true,
      deletedAt: new Date().toISOString(),
      correlationId: req.get?.("X-Correlation-ID") || null,
      beforeDeleteSnapshot: course,
    });
    await client.query("DELETE FROM courses WHERE id = $1", [courseId]);
    await client.query("COMMIT");
    return res.json({ success: true, data: { id: courseId }, message: "Đã xóa khóa học" });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể xóa khóa học");
  } finally { client.release(); }
});

const getSection = async (sectionId, db = { query }) => {
  const result = await db.query("SELECT id, course_id, title, sort_order FROM sections WHERE id = $1", [sectionId]);
  return result.rows[0] || null;
};

router.post("/courses/:id/sections", ...adminOnly, async (req, res) => {
  const courseId = parseId(req.params.id);
  if (!courseId) return sendError(res, 422, "courseId không hợp lệ", "VALIDATION_ERROR");
  try {
    if (!await getCourse(courseId)) return sendError(res, 404, "Không tìm thấy khóa học", "NOT_FOUND");
    const title = normalizeText(req.body.title, 255, { required: true });
    const sortOrder = req.body.sortOrder === undefined ? 0 : Number(req.body.sortOrder);
    if (!Number.isInteger(sortOrder) || sortOrder < 0) return sendError(res, 422, "sortOrder không hợp lệ", "VALIDATION_ERROR");
    const result = await query("INSERT INTO sections (course_id, title, sort_order) VALUES ($1, $2, $3) RETURNING *", [courseId, title, sortOrder]);
    await recordAuditEvent({ actorId: req.user.id, action: "section.created", entityType: "section", entityId: result.rows[0].id, afterState: result.rows[0], metadata: { courseId, ip: req.ip } });
    await safeRecordCurriculumMutation({ courseId, correlationId: req.get?.("X-Correlation-ID") || null });
    return res.status(201).json({ success: true, data: result.rows[0], message: "Tạo chương học thành công" });
  } catch (error) {
    if (["REQUIRED", "INVALID_TEXT"].includes(error.message)) return sendError(res, 422, "Tiêu đề chương không hợp lệ", "VALIDATION_ERROR");
    return handleDbError(res, error, "Không thể tạo chương học");
  }
});

router.patch("/sections/:id", ...adminOnly, async (req, res) => {
  const sectionId = parseId(req.params.id);
  if (!sectionId) return sendError(res, 422, "sectionId không hợp lệ", "VALIDATION_ERROR");
  try {
    const before = await getSection(sectionId);
    if (!before) return sendError(res, 404, "Không tìm thấy chương học", "NOT_FOUND");
    const fields = [];
    const values = [];
    if (req.body.title !== undefined) { values.push(normalizeText(req.body.title, 255, { required: true })); fields.push(`title = $${values.length}`); }
    if (req.body.sortOrder !== undefined) { const order = Number(req.body.sortOrder); if (!Number.isInteger(order) || order < 0) return sendError(res, 422, "sortOrder không hợp lệ", "VALIDATION_ERROR"); values.push(order); fields.push(`sort_order = $${values.length}`); }
    if (!fields.length) return sendError(res, 422, "Không có trường được phép cập nhật", "VALIDATION_ERROR");
    values.push(sectionId);
    const result = await query(`UPDATE sections SET ${fields.join(", ")}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`, values);
    await recordAuditEvent({ actorId: req.user.id, action: "section.updated", entityType: "section", entityId: sectionId, beforeState: before, afterState: result.rows[0], metadata: { courseId: before.course_id, ip: req.ip } });
    await safeRecordCurriculumMutation({ courseId: before.course_id, correlationId: req.get?.("X-Correlation-ID") || null });
    return res.json({ success: true, data: result.rows[0], message: "Cập nhật chương học thành công" });
  } catch (error) {
    if (["REQUIRED", "INVALID_TEXT"].includes(error.message)) return sendError(res, 422, "Thông tin chương học không hợp lệ", "VALIDATION_ERROR");
    return handleDbError(res, error, "Không thể cập nhật chương học");
  }
});

router.delete("/sections/:id", ...adminOnly, async (req, res) => {
  const sectionId = parseId(req.params.id);
  if (!sectionId) return sendError(res, 422, "sectionId không hợp lệ", "VALIDATION_ERROR");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const section = await getSection(sectionId, client);
    if (!section) { await client.query("ROLLBACK"); return sendError(res, 404, "Không tìm thấy chương học", "NOT_FOUND"); }
    const count = await client.query("SELECT COUNT(*)::int AS count FROM lessons WHERE section_id = $1", [sectionId]);
    if (Number(count.rows[0].count) > 0) { await client.query("ROLLBACK"); return sendError(res, 409, "Không thể xóa chương đang có bài học", "SECTION_HAS_LESSONS", { lessonsCount: Number(count.rows[0].count) }); }
    await recordAuditEvent({ db: client, actorId: req.user.id, action: "section.deleted", entityType: "section", entityId: sectionId, beforeState: section, metadata: { courseId: section.course_id, ip: req.ip } });
    await client.query("DELETE FROM sections WHERE id = $1", [sectionId]);
    await client.query("COMMIT");
    await safeRecordCurriculumMutation({ courseId: section.course_id, correlationId: req.get?.("X-Correlation-ID") || null });
    return res.json({ success: true, data: { id: sectionId }, message: "Đã xóa chương học" });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể xóa chương học");
  } finally { client.release(); }
});

const lessonFields = `l.id, l.course_id, l.section_id, COALESCE(l.title, l.name) AS title, l.description, l.learning_url,
  COALESCE(l.duration_seconds, l.video_duration_seconds, 0) AS duration_seconds,
  l.is_preview, l.is_published, l.sort_order, l.video_asset_id`;

const getLesson = async (lessonId, db = { query }) => {
  const result = await db.query(`SELECT ${lessonFields} FROM lessons l WHERE l.id = $1`, [lessonId]);
  return result.rows[0] || null;
};

const validateLessonPayload = (body, { partial = false } = {}) => {
  const output = {};
  if (!partial || body.title !== undefined) output.title = normalizeText(body.title, 255, { required: true });
  if (!partial || body.description !== undefined) output.description = normalizeText(body.description, 10000) || "";
  if (!partial || body.durationSeconds !== undefined) { const duration = Number(body.durationSeconds ?? 0); if (!Number.isInteger(duration) || duration < 0 || duration > 86400) throw new Error("INVALID_DURATION"); output.duration_seconds = duration; }
  if (!partial || body.sortOrder !== undefined) { const order = Number(body.sortOrder ?? 0); if (!Number.isInteger(order) || order < 0) throw new Error("INVALID_SORT"); output.sort_order = order; }
  if (!partial || body.isPreview !== undefined) { if (body.isPreview !== undefined && typeof body.isPreview !== "boolean") throw new Error("INVALID_BOOLEAN"); output.is_preview = body.isPreview ?? false; }
  if (body.isPublished !== undefined) { if (typeof body.isPublished !== "boolean") throw new Error("INVALID_BOOLEAN"); output.is_published = body.isPublished; }
  if (body.videoAssetId !== undefined) { const assetId = body.videoAssetId === null || body.videoAssetId === "" ? null : parseId(body.videoAssetId); if (body.videoAssetId && !assetId) throw new Error("INVALID_VIDEO"); output.video_asset_id = assetId; }
  if (!partial || body.learningUrl !== undefined) {
    const parsed = parseLearningUrl(body.learningUrl);
    if (parsed.error) throw new Error(parsed.error);
    if (!partial && !parsed.value) throw new Error("REQUIRED_LEARNING_URL");
    output.learning_url = parsed.value;
  }
  return output;
};

router.post("/sections/:id/lessons", ...adminOnly, async (req, res) => {
  const sectionId = parseId(req.params.id);
  if (!sectionId) return sendError(res, 422, "sectionId không hợp lệ", "VALIDATION_ERROR");
  try {
    const section = await getSection(sectionId);
    if (!section) return sendError(res, 404, "Không tìm thấy chương học", "NOT_FOUND");
    const input = validateLessonPayload(req.body);
    if (input.video_asset_id) {
      const asset = await query("SELECT id FROM video_assets WHERE id = $1 AND status = 'ready'", [input.video_asset_id]);
      if (!asset.rows[0]) return sendError(res, 422, "Video chưa sẵn sàng", "VIDEO_NOT_READY");
    }
    const result = await query(
      `INSERT INTO lessons (section_id, course_id, name, title, description, video_asset_id, duration_seconds, is_preview, sort_order, learning_url, is_published)
       VALUES ($1, $2, $3, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING *`,
      [sectionId, section.course_id, input.title, input.description, input.video_asset_id ?? null, input.duration_seconds, input.is_preview, input.sort_order, input.learning_url, input.is_published ?? false],
    );
    await recordAuditEvent({ actorId: req.user.id, action: "lesson.created", entityType: "lesson", entityId: result.rows[0].id, afterState: result.rows[0], metadata: { courseId: section.course_id, sectionId, ip: req.ip } });
    await safeRecordCurriculumMutation({ courseId: section.course_id, unitType: "lesson", unitId: result.rows[0].id, correlationId: req.get?.("X-Correlation-ID") || null });
    return res.status(201).json({ success: true, data: result.rows[0], message: "Tạo bài học thành công" });
  } catch (error) {
    if (["REQUIRED", "REQUIRED_LEARNING_URL", "INVALID_TEXT", "INVALID_DURATION", "INVALID_SORT", "INVALID_BOOLEAN", "INVALID_VIDEO", "INVALID_LEARNING_URL"].includes(error.message)) return sendError(res, 422, "Thông tin bài học không hợp lệ", "VALIDATION_ERROR");
    return handleDbError(res, error, "Không thể tạo bài học");
  }
});

router.patch("/lessons/:id", ...adminOnly, async (req, res) => {
  const lessonId = parseId(req.params.id);
  if (!lessonId) return sendError(res, 422, "lessonId không hợp lệ", "VALIDATION_ERROR");
  try {
    const before = await getLesson(lessonId);
    if (!before) return sendError(res, 404, "Không tìm thấy bài học", "NOT_FOUND");
    const input = validateLessonPayload(req.body, { partial: true });
    if (input.video_asset_id) {
      const asset = await query("SELECT id FROM video_assets WHERE id = $1 AND status = 'ready'", [input.video_asset_id]);
      if (!asset.rows[0]) return sendError(res, 422, "Video chưa sẵn sàng", "VIDEO_NOT_READY");
    }
    const mapping = { title: "title", description: "description", learning_url: "learning_url", duration_seconds: "duration_seconds", sort_order: "sort_order", is_preview: "is_preview", is_published: "is_published", video_asset_id: "video_asset_id" };
    const fields = [];
    const values = [];
    Object.entries(input).forEach(([key, value]) => { values.push(value); fields.push(`${mapping[key]} = $${values.length}`); });
    if (input.title !== undefined) { values.push(input.title); fields.push(`name = $${values.length}`); }
    if (!fields.length) return sendError(res, 422, "Không có trường được phép cập nhật", "VALIDATION_ERROR");
    values.push(lessonId);
    const result = await query(`UPDATE lessons SET ${fields.join(", ")}, updated_at = NOW() WHERE id = $${values.length} RETURNING *`, values);
    await recordAuditEvent({ actorId: req.user.id, action: "lesson.updated", entityType: "lesson", entityId: lessonId, beforeState: before, afterState: result.rows[0], metadata: { courseId: before.course_id, ip: req.ip } });
    await safeRecordCurriculumMutation({ courseId: before.course_id, unitType: "lesson", unitId: lessonId, correlationId: req.get?.("X-Correlation-ID") || null });
    return res.json({ success: true, data: result.rows[0], message: "Cập nhật bài học thành công" });
  } catch (error) {
    if (["REQUIRED", "INVALID_TEXT", "INVALID_DURATION", "INVALID_SORT", "INVALID_BOOLEAN", "INVALID_VIDEO", "INVALID_LEARNING_URL"].includes(error.message)) return sendError(res, 422, "Thông tin bài học không hợp lệ", "VALIDATION_ERROR");
    return handleDbError(res, error, "Không thể cập nhật bài học");
  }
});

router.delete("/lessons/:id", ...adminOnly, async (req, res) => {
  const lessonId = parseId(req.params.id);
  if (!lessonId) return sendError(res, 422, "lessonId không hợp lệ", "VALIDATION_ERROR");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const lesson = await getLesson(lessonId, client);
    if (!lesson) { await client.query("ROLLBACK"); return sendError(res, 404, "Không tìm thấy bài học", "NOT_FOUND"); }
    const progress = await client.query("SELECT COUNT(*)::int AS count FROM lesson_progress WHERE lesson_id = $1", [lessonId]);
    if (Number(progress.rows[0].count) > 0) { await client.query("ROLLBACK"); return sendError(res, 409, "Không thể xóa bài học đã có tiến độ học", "LESSON_HAS_PROGRESS", { progressCount: Number(progress.rows[0].count) }); }
    const deleteSnapshot = await resolveBeforeDeleteUnitSnapshot(client, { unitType: "lesson", unitId: lessonId, courseId: lesson.course_id });
    await recordAuditEvent({ db: client, actorId: req.user.id, action: "lesson.deleted", entityType: "lesson", entityId: lessonId, beforeState: lesson, metadata: { courseId: lesson.course_id, ip: req.ip } });
    await client.query("DELETE FROM lessons WHERE id = $1", [lessonId]);
    await client.query("COMMIT");
    if (deleteSnapshot) {
      await safeRecordCurriculumMutation({
        courseId: lesson.course_id,
        unitType: "lesson",
        unitId: lessonId,
        eventType: "curriculum.tombstoned",
        deleted: true,
        beforeDeleteSnapshot: deleteSnapshot,
        correlationId: req.get?.("X-Correlation-ID") || null,
      });
    }
    return res.json({ success: true, data: { id: lessonId }, message: "Đã xóa bài học" });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể xóa bài học");
  } finally { client.release(); }
});

router.patch("/courses/:id/reorder", ...adminOnly, async (req, res) => {
  const courseId = parseId(req.params.id);
  if (!courseId || !Array.isArray(req.body.sections) || !Array.isArray(req.body.lessons)) return sendError(res, 422, "Payload sắp xếp không hợp lệ", "VALIDATION_ERROR");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    if (!await getCourse(courseId, client)) { await client.query("ROLLBACK"); return sendError(res, 404, "Không tìm thấy khóa học", "NOT_FOUND"); }
    for (const item of req.body.sections) {
      const id = parseId(item.id); const order = Number(item.sortOrder);
      if (!id || !Number.isInteger(order) || order < 0) { await client.query("ROLLBACK"); return sendError(res, 422, "section reorder không hợp lệ", "VALIDATION_ERROR"); }
      const updated = await client.query("UPDATE sections SET sort_order = $1, updated_at = NOW() WHERE id = $2 AND course_id = $3 RETURNING id", [order, id, courseId]);
      if (!updated.rows[0]) { await client.query("ROLLBACK"); return sendError(res, 422, "section không thuộc khóa học", "VALIDATION_ERROR"); }
    }
    for (const item of req.body.lessons) {
      const id = parseId(item.id); const order = Number(item.sortOrder);
      if (!id || !Number.isInteger(order) || order < 0) { await client.query("ROLLBACK"); return sendError(res, 422, "lesson reorder không hợp lệ", "VALIDATION_ERROR"); }
      const updated = await client.query("UPDATE lessons SET sort_order = $1, updated_at = NOW() WHERE id = $2 AND course_id = $3 RETURNING id", [order, id, courseId]);
      if (!updated.rows[0]) { await client.query("ROLLBACK"); return sendError(res, 422, "lesson không thuộc khóa học", "VALIDATION_ERROR"); }
    }
    await recordAuditEvent({ db: client, actorId: req.user.id, action: "curriculum.reordered", entityType: "course", entityId: courseId, afterState: { sections: req.body.sections, lessons: req.body.lessons }, metadata: { ip: req.ip } });
    await client.query("COMMIT");
    await safeRecordCurriculumMutation({ courseId, correlationId: req.get?.("X-Correlation-ID") || null });
    return res.json({ success: true, data: { courseId }, message: "Đã cập nhật thứ tự giáo trình" });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    return handleDbError(res, error, "Không thể sắp xếp giáo trình");
  } finally { client.release(); }
});

const isValidR2Key = (value) => typeof value === "string" && value.length <= 500 && value.startsWith("videos/") && !value.includes("..") && !/[\\\s]/.test(value);
const isValidVideoSize = (value) => Number.isSafeInteger(Number(value)) && Number(value) > 0 && Number(value) <= MAX_VIDEO_SIZE_BYTES;

// Admin-only upload endpoints keep the admin console policy separate from creator curriculum APIs.
router.post("/videos/upload-url", ...adminOnly, async (req, res) => {
  try {
    const { filename, mimeType, sizeBytes } = req.body;
    if (typeof filename !== "string" || !filename.trim() || !ALLOWED_VIDEO_MIME_TYPES.has(mimeType) || !isValidVideoSize(sizeBytes)) return sendError(res, 422, "Thông tin video không hợp lệ", "VALIDATION_ERROR");
    const data = await generateUploadPresignedUrl({ filename, mimeType, sizeBytes });
    return res.json({ success: true, data });
  } catch (error) {
    if (error.code === "R2_NOT_CONFIGURED") return sendError(res, 503, "Kho video Cloudflare R2 chưa được cấu hình", "SERVICE_UNAVAILABLE");
    return handleDbError(res, error, "Không thể tạo link upload video");
  }
});

router.post("/videos/confirm", ...adminOnly, async (req, res) => {
  try {
    const { title, r2Key, mimeType, sizeBytes, durationSeconds } = req.body;
    if (!isValidR2Key(r2Key) || !ALLOWED_VIDEO_MIME_TYPES.has(mimeType) || !isValidVideoSize(sizeBytes) || !Number.isSafeInteger(Number(durationSeconds)) || Number(durationSeconds) < 0 || Number(durationSeconds) > 86400) return sendError(res, 422, "Metadata video không hợp lệ", "VALIDATION_ERROR");
    const normalizedTitle = title === undefined ? "Video Bài Giảng" : normalizeText(title, 255, { required: true });
    const { headUrl } = await generateVideoHeadSignedUrl({ r2Key });
    const headResponse = await fetch(headUrl, { method: "HEAD" });
    if (!headResponse.ok) return sendError(res, 409, "Không tìm thấy object video trên R2; hãy upload xong rồi xác nhận lại", "VIDEO_OBJECT_NOT_FOUND");
    const contentLength = headResponse.headers.get("content-length");
    if (contentLength && Number(contentLength) !== Number(sizeBytes)) return sendError(res, 409, "Kích thước video thực tế không khớp metadata", "VIDEO_SIZE_MISMATCH");
    const result = await query(
      `INSERT INTO video_assets (title, r2_key, mime_type, size_bytes, duration_seconds, status)
       VALUES ($1, $2, $3, $4, $5, 'ready')
       ON CONFLICT (r2_key) DO UPDATE SET title = EXCLUDED.title, mime_type = EXCLUDED.mime_type,
         size_bytes = EXCLUDED.size_bytes, duration_seconds = EXCLUDED.duration_seconds, status = 'ready', updated_at = NOW()
       RETURNING id, title, r2_key, mime_type, size_bytes, duration_seconds, status, created_at, updated_at`,
      [normalizedTitle, r2Key, mimeType, Number(sizeBytes), Number(durationSeconds)],
    );
    await recordAuditEvent({ actorId: req.user.id, action: "video.confirmed", entityType: "video_asset", entityId: result.rows[0].id, afterState: { id: result.rows[0].id, r2Key, mimeType, sizeBytes: Number(sizeBytes), durationSeconds: Number(durationSeconds), status: "ready" }, metadata: { ip: req.ip } });
    return res.json({ success: true, data: result.rows[0], message: "Xác nhận video thành công" });
  } catch (error) {
    if (error.code === "R2_NOT_CONFIGURED") return sendError(res, 503, "Kho video Cloudflare R2 chưa được cấu hình", "SERVICE_UNAVAILABLE");
    if (["REQUIRED", "INVALID_TEXT"].includes(error.message)) return sendError(res, 422, "Tiêu đề video không hợp lệ", "VALIDATION_ERROR");
    return handleDbError(res, error, "Không thể xác nhận video");
  }
});

// ============================================================
// WELCOME SCREEN MANAGEMENT & CUSTOMIZATION ROUTES
// ============================================================
router.get("/welcome-settings", ...adminOnly, async (req, res) => {
  try {
    const data = await getWelcomeScreenConfig();
    return res.json({ success: true, data });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải cấu hình màn hình chào mừng");
  }
});

router.put("/welcome-settings", ...adminOnly, async (req, res) => {
  try {
    const { config } = req.body;
    if (!config || typeof config !== "object") {
      return sendError(res, 422, "Dữ liệu cấu hình không hợp lệ", "VALIDATION_ERROR");
    }
    const updated = await updateWelcomeScreenConfig({
      config,
      userId: req.user.id,
      ip: req.ip,
    });
    return res.json({
      success: true,
      data: updated,
      message: "Cập nhật cấu hình màn hình mở đầu thành công",
    });
  } catch (error) {
    return handleDbError(res, error, "Không thể lưu cấu hình màn hình chào mừng");
  }
});

router.post("/welcome-settings/reset-defaults", ...adminOnly, async (req, res) => {
  try {
    const resetData = await resetWelcomeScreenConfig({
      userId: req.user.id,
      ip: req.ip,
    });
    return res.json({
      success: true,
      data: resetData,
      message: "Đã khôi phục cài đặt màn hình mở đầu về mặc định",
    });
  } catch (error) {
    return handleDbError(res, error, "Không thể khôi phục cài đặt mặc định");
  }
});

router.post("/welcome-settings/reset-user-welcome", ...adminOnly, async (req, res) => {
  try {
    const targetUserId = req.body.userId ? parseId(req.body.userId) : req.user.id;
    if (!targetUserId) {
      return sendError(res, 422, "ID người dùng không hợp lệ", "VALIDATION_ERROR");
    }
    const result = await resetUserWelcomeSeen({
      targetUserId,
      actorId: req.user.id,
      ip: req.ip,
    });
    return res.json({
      success: true,
      data: result,
      message: "Đã đặt lại trạng thái màn hình mở đầu cho người dùng",
    });
  } catch (error) {
    if (error.message === "USER_NOT_FOUND") {
      return sendError(res, 404, "Không tìm thấy người dùng", "NOT_FOUND");
    }
    return handleDbError(res, error, "Không thể đặt lại trạng thái màn hình mở đầu");
  }
});

// ============================================================
// EMAIL DELIVERY REPORTS & ADMIN TEST EMAIL ROUTES
// ============================================================
router.get("/email-reports", ...adminOnly, async (req, res) => {
  try {
    const data = await listEmailDeliveryReports(pool, {
      page: req.query.page,
      limit: req.query.limit,
      status: req.query.status,
      category: req.query.category,
      classId: req.query.classId,
      recipientRole: req.query.recipientRole,
      triggerSource: req.query.triggerSource,
      from: req.query.from,
      to: req.query.to,
      search: req.query.search,
    });
    return res.json({
      success: true,
      data: {
        ...data,
        providerHealth: getBrevoHealthStatus(),
      },
    });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải báo cáo gửi email");
  }
});

router.get("/email-reports/export", ...adminOnly, async (req, res) => {
  try {
    const format = String(req.query.format || "xlsx").toLowerCase() === "csv" ? "csv" : "xlsx";
    const items = await fetchEmailDeliveryReportsForExport(pool, {
      status: req.query.status,
      category: req.query.category,
      classId: req.query.classId,
      recipientRole: req.query.recipientRole,
      triggerSource: req.query.triggerSource,
      from: req.query.from,
      to: req.query.to,
      search: req.query.search,
    });

    const formatVnDate = (value) => {
      if (!value) return "";
      const date = new Date(value);
      if (Number.isNaN(date.getTime())) return "";
      return date.toLocaleString("vi-VN", { timeZone: "Asia/Ho_Chi_Minh" });
    };

    const rows = [
      [
        "STT",
        "Thời gian",
        "Trạng thái",
        "Người nhận",
        "Email người nhận",
        "Vai trò",
        "Lớp học",
        "Khóa học",
        "Buổi học",
        "Phân loại",
        "Lý do gửi",
        "Tiêu đề email",
        "Đối tượng liên quan",
        "Nguồn gửi",
        "Người kích hoạt",
        "Mã Brevo",
        "Lỗi (nếu có)",
      ],
      ...items.map((item, idx) => [
        idx + 1,
        formatVnDate(item.sentAt || item.createdAt),
        item.statusLabel,
        item.recipientName || "",
        item.recipientEmail,
        item.recipientRoleLabel,
        item.classTitle || "Hệ thống / Không gắn lớp",
        item.courseTitle || "",
        item.sessionTitle || "",
        item.categoryLabel,
        item.reasonLabel,
        item.subject,
        item.entityTitle || "",
        item.triggerSourceLabel,
        item.actorName || (item.triggerSource === "worker" ? "Hệ thống tự động" : ""),
        item.providerMessageId || "",
        item.errorMessage || "",
      ]),
    ];

    const file = format === "csv" ? makeCsv(rows) : makeXlsx(rows, "Bao cao gui mail");
    res.set({
      "Content-Type": format === "csv"
        ? "text/csv; charset=utf-8"
        : "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="bao-cao-gui-mail-${Date.now()}.${format}"`,
      "Cache-Control": "no-store",
    });
    return res.send(file);
  } catch (error) {
    return handleDbError(res, error, "Không thể xuất báo cáo gửi email");
  }
});

router.get("/email-reports/:id", ...adminOnly, async (req, res) => {
  try {
    const id = parseId(req.params.id);
    if (!id) return sendError(res, 422, "Mã bản ghi email không hợp lệ", "VALIDATION_ERROR");
    const detail = await getEmailDeliveryReportDetail(pool, id);
    if (!detail) return sendError(res, 404, "Không tìm thấy bản ghi gửi email", "NOT_FOUND");
    return res.json({ success: true, data: detail });
  } catch (error) {
    return handleDbError(res, error, "Không thể tải chi tiết bản ghi email");
  }
});

router.post("/email-reports/test-send", ...adminOnly, async (req, res) => {
  try {
    const targetEmail = String(req.body?.email || req.user?.email || "").trim().toLowerCase();
    const note = typeof req.body?.note === "string" ? req.body.note.trim().slice(0, 500) : "";
    if (!isDeliverableEmail(targetEmail)) {
      return sendError(res, 422, "Địa chỉ email nhận kiểm tra không hợp lệ", "VALIDATION_ERROR");
    }

    const delivery = await sendAdminTestEmail({
      email: targetEmail,
      username: req.user?.username || "Quản trị viên",
      note,
      actorUserId: req.user.id,
    });

    await recordAuditEvent({
      actorId: req.user.id,
      action: "admin.email_test_sent",
      entityType: "email_delivery",
      entityId: req.user.id,
      afterState: {
        email: targetEmail,
        success: Boolean(delivery?.success),
        mock: Boolean(delivery?.mock),
        messageId: delivery?.messageId || null,
      },
      metadata: { ip: req.ip },
    });

    if (!isRealDeliverySuccess(delivery)) {
      return sendError(
        res,
        503,
        delivery?.mock
          ? "Hệ thống đang chạy ở chế độ Mock (chưa cấu hình BREVO_API_KEY)"
          : `Không thể gửi email kiểm tra: ${delivery?.error || "Brevo từ chối"}`,
        "EMAIL_DELIVERY_FAILED",
      );
    }

    return res.json({
      success: true,
      data: {
        email: targetEmail,
        messageId: delivery?.messageId || null,
        mock: Boolean(delivery?.mock),
      },
      message: delivery?.mock
        ? `Đã tạo bản ghi kiểm tra (chế độ Mock) cho ${targetEmail}`
        : `Đã gửi email kiểm tra thành công tới ${targetEmail}`,
    });
  } catch (error) {
    return handleDbError(res, error, "Không thể gửi email kiểm tra");
  }
});

router.post("/email-reports/sync-brevo", ...adminOnly, async (req, res) => {
  try {
    const days = Number.parseInt(req.body?.days, 10) || 90;
    const summary = await syncBrevoEmailHistory(pool, {
      days,
      actorUserId: req.user.id,
    });
    await recordAuditEvent({
      actorId: req.user.id,
      action: "admin.email_history_synced",
      entityType: "email_delivery",
      entityId: req.user.id,
      afterState: summary,
      metadata: { ip: req.ip },
    });
    return res.json({
      success: true,
      data: summary,
      message: summary.inserted > 0
        ? `Đã đồng bộ thêm ${summary.inserted} email từ Brevo (${summary.days} ngày gần nhất)`
        : `Lịch sử email đã đầy đủ (không có bản ghi mới trong ${summary.days} ngày gần nhất)`,
    });
  } catch (error) {
    return sendError(
      res,
      502,
      error?.message || "Không thể đồng bộ lịch sử gửi mail từ Brevo",
      "BREVO_SYNC_FAILED",
    );
  }
});

export default router;
