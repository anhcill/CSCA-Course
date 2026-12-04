import express from "express";
import protectRoute from "../middleware/protectRoute.js";
import requireTeacher from "../middleware/requireTeacher.js";
import requirePermission from "../middleware/requirePermission.js";
import { query, getClient } from "../db/connect.js";
import { getMeetingProvider } from "../services/liveClass.service.js";
import { recordAuditEvent } from "../services/audit.service.js";
import { assertGradebookOpen, assertManagedClass, notifyWorkflow, workflowError } from "../services/lmsWorkflow.service.js";
import { canTeacherViewOwnSalary, getTeacherSalaryDetail } from "../services/salary.service.js";
import { getDeterministicClassCover } from "../utils/classWallpapers.js";

const router = express.Router();

const validationError = (res, message) => res.status(422).json({
  success: false,
  message,
  errorCode: "VALIDATION_ERROR",
});

const notFound = (res, message) => res.status(404).json({
  success: false,
  message,
  errorCode: "NOT_FOUND",
});

const forbidden = (res, message) => res.status(403).json({
  success: false,
  message,
  errorCode: "FORBIDDEN",
});

const internalError = (res, message) => res.status(500).json({
  success: false,
  message,
  errorCode: "INTERNAL_ERROR",
});

const parsePositiveId = (value) => {
  if (!/^\d+$/.test(String(value || ""))) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

const parsePage = (value, fallback, max) => {
  const parsed = Number(value);
  if (!Number.isInteger(parsed) || parsed < 1) return fallback;
  return Math.min(parsed, max);
};

const classScope = (user, classId = null, alias = "lc") => {
  const params = [user.id];
  const clauses = [`${alias}.status = 'active'`];
  if (user.role !== "admin") {
    clauses.push(`((${alias}.instructor_id = $1 AND NOT EXISTS (
      SELECT 1 FROM class_teachers former
      WHERE former.live_class_id = ${alias}.id AND former.teacher_id = $1
    )) OR EXISTS (
      SELECT 1 FROM class_teachers ct
      WHERE ct.live_class_id = ${alias}.id
        AND ct.teacher_id = $1
        AND ct.status = 'active'
    ))`);
  }
  else clauses.push("$1::bigint IS NOT NULL");
  if (classId) {
    params.push(classId);
    clauses.push(`${alias}.id = $${params.length}`);
  }
  return { clause: clauses.join(" AND "), params };
};

const ensureManagedClass = async (classId, user) => {
  const result = await query(
    `SELECT lc.id, lc.title, lc.course_id, lc.instructor_id, lc.description,
            lc.max_students, lc.status, lc.created_at, lc.updated_at,
            COALESCE(c.title, c.name) AS course_title,
            u.username AS instructor_name
     FROM live_classes lc
     LEFT JOIN courses c ON c.id = lc.course_id
     LEFT JOIN users u ON u.id = lc.instructor_id
     WHERE lc.id = $1`,
    [classId],
  );
  const liveClass = result.rows[0];
  if (!liveClass) return { error: "not_found" };
  if (user.role !== "admin") {
    const teachingAssignment = await query(
      `SELECT status FROM class_teachers
       WHERE live_class_id = $1 AND teacher_id = $2`,
      [classId, user.id],
    );
    if (teachingAssignment.rows.length
      ? teachingAssignment.rows[0].status !== "active"
      : String(liveClass.instructor_id) !== String(user.id)) return { error: "forbidden" };
  }
  return { liveClass };
};

const serializeClass = (row) => ({
  id: row.id,
  code: `LIVE-${row.id}`,
  title: row.title,
  description: row.description || "",
  coverImageUrl: row.cover_image_url || getDeterministicClassCover(row.id || row.title),
  cover_image_url: row.cover_image_url || getDeterministicClassCover(row.id || row.title),
  teacherDisplayName: row.teacher_display_name || null,
  teacher_display_name: row.teacher_display_name || null,
  courseId: row.course_id,
  courseTitle: row.course_title || null,
  status: row.status,
  totalStudents: Number(row.enrolled_count || 0),
  attendanceRate: row.attendance_rate === null ? null : Number(row.attendance_rate),
  progressPct: row.progress_pct === null ? null : Number(row.progress_pct),
  totalSessions: Number(row.total_sessions || 0),
  completedSessions: Number(row.completed_sessions || 0),
  schedule: row.schedule || "Chưa thiết lập lịch",
  nextSession: row.next_session_start || null,
  nextSessionTitle: row.next_session_title || null,
  isLiveNow: row.next_session_status === "live",
  hasMeetingLink: Boolean(row.next_meet_url),
  provider: getMeetingProvider(row.next_meet_url),
});

const serializeRisk = (row) => ({
  id: row.user_id,
  name: row.student_name || row.email,
  email: row.email,
  avatar: row.avatar_url || null,
  className: row.class_name,
  classId: row.class_id,
  riskReason: row.risk_reason,
  riskLevel: row.risk_level,
  gpa: row.gpa === null ? null : Number(row.gpa),
  attendanceRate: row.attendance_rate === null ? null : `${Number(row.attendance_rate)}%`,
  missedSessionsCount: Number(row.absent_sessions || 0),
  progressPct: row.progress_pct === null ? null : Number(row.progress_pct),
  assignmentsSubmitted: Number(row.submitted_assignments || 0),
  totalAssignments: Number(row.total_assignments || 0),
  lastActive: row.last_active || null,
  note: row.risk_reason,
});

const serializeSubmission = (row) => ({
  id: row.id,
  assignmentId: row.assignment_id,
  revision: Number(row.revision || 1),
  classId: row.class_id,
  studentName: row.student_name || row.email,
  studentEmail: row.email,
  studentAvatar: row.avatar_url || null,
  assignmentTitle: row.assignment_title,
  className: row.class_name,
  track: row.track || row.assignment_type,
  submittedAt: row.submitted_at,
  type: row.assignment_type,
  status: row.status,
  maxScore: Number(row.max_score),
  dueDate: row.due_date,
});

const buildDashboardClassesQuery = (scope) => `
  SELECT lc.id, lc.title, lc.course_id, lc.instructor_id, lc.description, lc.status,
         lc.cover_image_url,
         COALESCE(NULLIF(lc.teacher_display_name, ''), u_inst.username, u_inst.email) AS teacher_display_name,
         COALESCE(c.title, c.name) AS course_title,
         roster.enrolled_count,
         session_stats.total_sessions,
         session_stats.completed_sessions,
         session_stats.attendance_rate,
         COALESCE(
           CASE
             WHEN session_stats.total_sessions > 0
               THEN ROUND((100.0 * session_stats.completed_sessions / session_stats.total_sessions), 1)
             ELSE progress.progress_pct
           END,
           0
         ) AS progress_pct,
         schedules.schedule,
         next_session.start_time AS next_session_start,
         next_session.title AS next_session_title,
         next_session.status AS next_session_status,
         next_session.meet_url AS next_meet_url
  FROM live_classes lc
  LEFT JOIN courses c ON c.id = lc.course_id
  LEFT JOIN users u_inst ON u_inst.id = lc.instructor_id
  LEFT JOIN LATERAL (
    SELECT COUNT(*) FILTER (WHERE ce.status = 'active' AND ce.is_internal_test = FALSE)::int AS enrolled_count
    FROM class_enrollments ce
    WHERE ce.live_class_id = lc.id
  ) roster ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(DISTINCT cs.id) FILTER (WHERE cs.status <> 'cancelled')::int AS total_sessions,
           COUNT(DISTINCT cs.id) FILTER (WHERE cs.status = 'ended' OR cs.end_time <= NOW())::int AS completed_sessions,
           ROUND(
             100.0 * COUNT(ca.id) FILTER (WHERE ca.status = 'present') /
             NULLIF(COUNT(ca.id) FILTER (WHERE ca.status IN ('present', 'absent', 'excused')), 0), 1
           ) AS attendance_rate
    FROM class_sessions cs
    LEFT JOIN class_attendance ca ON ca.session_id = cs.id
    WHERE cs.live_class_id = lc.id AND cs.status <> 'cancelled'
  ) session_stats ON true
  LEFT JOIN LATERAL (
    SELECT COALESCE(ROUND(AVG(
      CASE WHEN totals.total_lessons > 0
        THEN 100.0 * completed.completed_lessons / totals.total_lessons
        ELSE NULL END
    ), 1), 0) AS progress_pct
    FROM class_enrollments ce
    CROSS JOIN LATERAL (
      SELECT COUNT(*)::numeric AS total_lessons
      FROM lessons l
      WHERE lc.course_id IS NOT NULL AND l.course_id = lc.course_id AND COALESCE(l.is_published, true) = true
    ) totals
    LEFT JOIN LATERAL (
      SELECT COUNT(*) FILTER (WHERE lp.is_completed)::numeric AS completed_lessons
      FROM lesson_progress lp
      JOIN lessons l ON l.id = lp.lesson_id
      WHERE ce.user_id = lp.user_id AND lp.course_id = lc.course_id
        AND l.course_id = lc.course_id AND COALESCE(l.is_published, true) = true
    ) completed ON true
    WHERE ce.live_class_id = lc.id AND ce.status = 'active' AND ce.is_internal_test = FALSE
  ) progress ON true
  LEFT JOIN LATERAL (
    SELECT STRING_AGG(
      CASE cs.day_of_week
        WHEN 1 THEN 'T2' WHEN 2 THEN 'T3' WHEN 3 THEN 'T4' WHEN 4 THEN 'T5'
        WHEN 5 THEN 'T6' WHEN 6 THEN 'T7' WHEN 7 THEN 'CN' ELSE 'Ngày khác'
      END || ' ' || TO_CHAR(cs.start_time, 'HH24:MI') || '-' || TO_CHAR(cs.end_time, 'HH24:MI'),
      ', ' ORDER BY cs.day_of_week, cs.start_time
    ) AS schedule
    FROM class_schedules cs
    WHERE cs.live_class_id = lc.id
  ) schedules ON true
  LEFT JOIN LATERAL (
    SELECT cs.start_time, cs.title, cs.status, cs.meet_url
    FROM class_sessions cs
    WHERE cs.live_class_id = lc.id
      AND cs.status <> 'cancelled'
      AND (cs.status = 'live' OR cs.end_time >= NOW())
    ORDER BY CASE WHEN cs.status = 'live' THEN 0 ELSE 1 END, cs.start_time ASC
    LIMIT 1
  ) next_session ON true
  WHERE ${scope.clause}
  ORDER BY CASE WHEN next_session.status = 'live' THEN 0 ELSE 1 END, next_session.start_time NULLS LAST, lc.created_at DESC
`;

const buildRiskQuery = (scope) => `
  WITH managed_classes AS (
    SELECT lc.id, lc.title, lc.course_id, lc.instructor_id
    FROM live_classes lc
    WHERE ${scope.clause}
  )
  SELECT ce.user_id, mc.id AS class_id, mc.title AS class_name,
         u.username AS student_name, u.email, u.avatar_url,
         attendance.present_sessions, attendance.absent_sessions,
         attendance.attendance_rate,
         progress.progress_pct, progress.last_active,
         grades.gpa,
         assignments.total_assignments, assignments.submitted_assignments,
         assignments.overdue_missing,
         CASE
           WHEN attendance.absent_sessions >= 3 OR attendance.attendance_rate < 70
             OR grades.gpa < 5 OR progress.progress_pct < 20 THEN 'danger'
           ELSE 'warning'
         END AS risk_level,
         CONCAT_WS(', ',
           CASE WHEN attendance.absent_sessions >= 2 THEN 'Vắng ' || attendance.absent_sessions || ' buổi' END,
           CASE WHEN attendance.attendance_rate < 70 THEN 'Chuyên cần dưới 70%' END,
           CASE WHEN grades.gpa < 5 THEN 'Điểm trung bình dưới 5' END,
           CASE WHEN assignments.overdue_missing > 0 THEN 'Thiếu ' || assignments.overdue_missing || ' bài quá hạn' END,
           CASE WHEN progress.progress_pct < 30 THEN 'Tiến độ học dưới 30%' END
         ) AS risk_reason
  FROM class_enrollments ce
  JOIN managed_classes mc ON mc.id = ce.live_class_id
  JOIN users u ON u.id = ce.user_id
  LEFT JOIN LATERAL (
    SELECT COUNT(DISTINCT cs.id) FILTER (WHERE cs.end_time <= NOW())::int AS total_sessions,
           COUNT(DISTINCT ca.session_id) FILTER (WHERE cs.end_time <= NOW() AND ca.status = 'present')::int AS present_sessions,
           COUNT(DISTINCT ca.session_id) FILTER (WHERE cs.end_time <= NOW() AND ca.status = 'absent')::int AS absent_sessions,
           COALESCE(ROUND(
             100.0 * COUNT(DISTINCT ca.session_id) FILTER (WHERE cs.end_time <= NOW() AND ca.status = 'present') /
             NULLIF(COUNT(DISTINCT cs.id) FILTER (WHERE cs.end_time <= NOW()), 0), 1
           ), 100) AS attendance_rate
    FROM class_sessions cs
    LEFT JOIN class_attendance ca ON ca.session_id = cs.id AND ca.user_id = ce.user_id
    WHERE cs.live_class_id = mc.id AND cs.status <> 'cancelled'
  ) attendance ON true
  LEFT JOIN LATERAL (
    SELECT CASE WHEN COUNT(l.id) > 0
      THEN ROUND(100.0 * COUNT(lp.id) FILTER (WHERE lp.is_completed) / COUNT(l.id), 1)
      ELSE NULL END AS progress_pct,
      MAX(lp.updated_at) AS last_active
    FROM lessons l
    LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = ce.user_id
    WHERE mc.course_id IS NOT NULL AND l.course_id = mc.course_id AND COALESCE(l.is_published, true) = true
  ) progress ON true
  LEFT JOIN LATERAL (
    SELECT ROUND(AVG(latest_grade.score), 1) AS gpa
    FROM assignment_submissions s
    JOIN assignments a ON a.id = s.assignment_id
    JOIN LATERAL (
      SELECT sg.score FROM submission_grades sg
      WHERE sg.submission_id = s.id AND sg.submission_revision = s.revision ORDER BY sg.graded_at DESC, sg.id DESC LIMIT 1
    ) latest_grade ON true
    WHERE s.user_id = ce.user_id
      AND (a.live_class_id = mc.id OR (a.live_class_id IS NULL AND mc.course_id IS NOT NULL AND a.course_id = mc.course_id))
      AND (a.live_class_id IS NOT NULL OR a.course_id IS NOT NULL)
  ) grades ON true
  LEFT JOIN LATERAL (
    SELECT COUNT(DISTINCT a.id)::int AS total_assignments,
           COUNT(DISTINCT s.id) FILTER (WHERE s.id IS NOT NULL)::int AS submitted_assignments,
           COUNT(DISTINCT a.id) FILTER (WHERE COALESCE(CASE WHEN s.return_requested THEN s.resubmit_until END, ac.due_at, a.due_date) < NOW() AND (s.id IS NULL OR s.return_requested))::int AS overdue_missing
    FROM assignments a
    LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.user_id = ce.user_id
    LEFT JOIN assessment_accommodations ac ON ac.assessment_type = 'assignment' AND ac.assessment_id = a.id AND ac.user_id = ce.user_id AND ac.status = 'active'
    WHERE (a.live_class_id = mc.id OR (a.live_class_id IS NULL AND mc.course_id IS NOT NULL AND a.course_id = mc.course_id))
      AND (a.live_class_id IS NOT NULL OR a.course_id IS NOT NULL)
  ) assignments ON true
  WHERE ce.status = 'active' AND ce.is_internal_test = FALSE
    AND (attendance.absent_sessions >= 2 OR attendance.attendance_rate < 70 OR grades.gpa < 5
      OR progress.progress_pct < 30 OR assignments.overdue_missing > 0)
  ORDER BY CASE WHEN attendance.absent_sessions >= 3 OR attendance.attendance_rate < 70 OR grades.gpa < 5 THEN 0 ELSE 1 END,
           assignments.overdue_missing DESC, ce.user_id
  LIMIT 50
`;

const buildPendingQuery = (scope, statusFilter = "all", page = 1, limit = 8) => {
  const params = [...scope.params];
  const filters = [
    scope.clause,
    "s.status IN ('submitted', 'late')",
    "NOT s.return_requested",
    "COALESCE(u.is_internal_test_account, FALSE) = FALSE",
    `(a.live_class_id = lc.id OR (
      a.live_class_id IS NULL AND lc.course_id IS NOT NULL AND a.course_id = lc.course_id
      AND EXISTS (
        SELECT 1 FROM class_enrollments ce_sub
        WHERE ce_sub.live_class_id = lc.id AND ce_sub.user_id = s.user_id AND ce_sub.status = 'active'
      )
    ))`,
  ];
  if (statusFilter === "late") filters.push("s.status = 'late'");
  if (statusFilter === "submitted") filters.push("s.status = 'submitted'");
  params.push(limit);
  const limitParam = `$${params.length}`;
  params.push((page - 1) * limit);
  const offsetParam = `$${params.length}`;
  return {
    params,
    text: `
      SELECT DISTINCT ON (s.id)
             s.id, s.assignment_id, s.status, s.submitted_at, s.revision,
             a.title AS assignment_title, a.assignment_type, a.max_score, a.due_date,
             lc.id AS class_id, lc.title AS class_name,
             u.username AS student_name, u.email, u.avatar_url,
             COALESCE(c.category, a.assignment_type) AS track
      FROM assignment_submissions s
      JOIN assignments a ON a.id = s.assignment_id
      JOIN users u ON u.id = s.user_id
      JOIN live_classes lc ON ${scope.clause}
      LEFT JOIN courses c ON c.id = COALESCE(a.course_id, lc.course_id)
      WHERE ${filters.join(" AND ")}
      ORDER BY s.id, s.submitted_at DESC
      LIMIT ${limitParam} OFFSET ${offsetParam}`,
  };
};

// GET /api/teacher/dashboard-stats — one aggregation payload for Teacher Hub.
router.get("/dashboard-stats", protectRoute, requireTeacher, requirePermission("lms.student.view"), async (req, res) => {
  try {
    const classId = req.query.classId ? parsePositiveId(req.query.classId) : null;
    if (req.query.classId && !classId) return validationError(res, "classId không hợp lệ");
    if (classId) {
      const access = await ensureManagedClass(classId, req.user);
      if (access.error === "not_found") return notFound(res, "Không tìm thấy lớp học");
      if (access.error === "forbidden") return forbidden(res, "Bạn không có quyền xem lớp học này");
    }

    const page = parsePage(req.query.page, 1, 100000);
    const limit = parsePage(req.query.limit, 8, 50);
    const statusFilter = ["all", "submitted", "late"].includes(req.query.status) ? req.query.status : "all";
    const scope = classScope(req.user, classId);
    const pendingQuery = buildPendingQuery(scope, statusFilter, page, limit);
    const pendingCountParams = [...scope.params];

    const [classesResult, riskResult, pendingResult, pendingCountResult, todayResult, salaryData] = await Promise.all([
      query(buildDashboardClassesQuery(scope), scope.params),
      query(buildRiskQuery(scope), scope.params),
      query(pendingQuery.text, pendingQuery.params),
      query(
        `SELECT COUNT(DISTINCT s.id)::int AS count
         FROM assignment_submissions s
         JOIN assignments a ON a.id = s.assignment_id
         JOIN live_classes lc ON (
           a.live_class_id = lc.id OR (
             a.live_class_id IS NULL AND lc.course_id IS NOT NULL AND a.course_id = lc.course_id
             AND EXISTS (
               SELECT 1 FROM class_enrollments ce_sub
               WHERE ce_sub.live_class_id = lc.id AND ce_sub.user_id = s.user_id AND ce_sub.status = 'active'
             )
           )
         )
         JOIN users submission_user ON submission_user.id = s.user_id
         WHERE ${scope.clause} AND s.status IN ('submitted', 'late') AND NOT s.return_requested
           AND COALESCE(submission_user.is_internal_test_account, FALSE) = FALSE`,
        pendingCountParams,
      ),
      query(
        `SELECT cs.id, cs.live_class_id AS class_id, cs.title, cs.start_time, cs.end_time, cs.status, cs.meet_url,
                lc.title AS class_name
         FROM class_sessions cs
         JOIN live_classes lc ON lc.id = cs.live_class_id
         WHERE ${scope.clause}
           AND cs.status <> 'cancelled'
           AND (cs.start_time AT TIME ZONE 'Asia/Ho_Chi_Minh')::date = (NOW() AT TIME ZONE 'Asia/Ho_Chi_Minh')::date
         ORDER BY cs.start_time ASC`,
        scope.params,
      ),
      canTeacherViewOwnSalary(req.user.id).then((allowed) => (allowed ? getTeacherSalaryDetail(req.user.id) : null)),
    ]);

    const classes = classesResult.rows.map(serializeClass);
    const classesWithAttendance = classes.filter((item) => item.attendanceRate !== null);
    const averageAttendance = classesWithAttendance.length > 0
      ? Number((classesWithAttendance.reduce((sum, item) => sum + item.attendanceRate, 0) / classesWithAttendance.length).toFixed(1))
      : 100;
    const totalStudentsResult = await query(
      `SELECT COUNT(DISTINCT ce.user_id)::int AS count
       FROM class_enrollments ce
       JOIN live_classes lc ON lc.id = ce.live_class_id
       WHERE ${scope.clause} AND ce.status = 'active' AND ce.is_internal_test = FALSE`,
      scope.params,
    );

    return res.json({
      success: true,
      data: {
        stats: {
          activeClassesCount: classes.length,
          totalStudentsCount: Number(totalStudentsResult.rows[0]?.count || 0),
          pendingGradingCount: Number(pendingCountResult.rows[0]?.count || 0),
          attendanceRate: averageAttendance,
          todaySessionsCount: todayResult.rows.length,
        },
        salary: salaryData || null,
        classes,
        todaySessions: todayResult.rows.map((row) => ({
          id: row.id,
          classId: row.class_id,
          className: row.class_name,
          title: row.title,
          startTime: row.start_time,
          endTime: row.end_time,
          status: row.status,
          hasMeetingLink: Boolean(row.meet_url),
          provider: getMeetingProvider(row.meet_url),
        })),
        atRiskStudents: riskResult.rows.map(serializeRisk),
        pendingSubmissions: pendingResult.rows.map(serializeSubmission),
        pagination: {
          page,
          limit,
          total: Number(pendingCountResult.rows[0]?.count || 0),
          totalPages: Math.ceil(Number(pendingCountResult.rows[0]?.count || 0) / limit),
        },
      },
    });
  } catch (error) {
    console.error("Error fetching teacher dashboard:", error);
    return internalError(res, "Lỗi khi tổng hợp bảng điều khiển giảng viên");
  }
});

// GET /api/teacher/salary-summary — full salary breakdown by class and session.
// Locked by default for non-admin teachers until Admin explicitly opens visibility for them.
router.get("/salary-summary", protectRoute, requireTeacher, async (req, res) => {
  try {
    if (req.user.role !== "admin") {
      const canView = await canTeacherViewOwnSalary(req.user.id);
      if (!canView) {
        return res.status(403).json({
          success: false,
          message: "Bảng lương hiện đang tạm khóa và sẽ được quản trị viên mở vào dịp tổng kết cuối kỳ.",
          errorCode: "SALARY_LOCKED",
        });
      }
    }

    const targetTeacherId = (req.user.role === "admin" && req.query.teacherId)
      ? parsePositiveId(req.query.teacherId) || req.user.id
      : req.user.id;
    const salaryData = await getTeacherSalaryDetail(targetTeacherId);
    if (!salaryData) return notFound(res, "Không tìm thấy dữ liệu bảng lương giảng viên");
    return res.json({ success: true, data: salaryData });
  } catch (error) {
    console.error("Error fetching teacher salary summary:", error);
    return internalError(res, "Không thể tải bảng lương giảng viên");
  }
});

// GET /api/teacher/classes/:classId/student-progress — one compact gradebook
// for a class. Quiz attempts are already auto-graded; written-work scores are
// read from the latest teacher grade. The UI groups both by lesson session.
router.get("/classes/:classId/student-progress", protectRoute, requireTeacher, requirePermission("lms.student.view"), async (req, res) => {
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");
    const access = await ensureManagedClass(classId, req.user);
    if (access.error === "not_found") return notFound(res, "Không tìm thấy lớp học");
    if (access.error === "forbidden") return forbidden(res, "Bạn không có quyền xem lớp học này");

    const [sessionsResult, studentsResult, attendanceResult, activitiesResult, scoreResult] = await Promise.all([
      query(
        `SELECT id, title, start_time, end_time, status
         FROM class_sessions
         WHERE live_class_id = $1 AND status <> 'cancelled'
         ORDER BY start_time DESC, id DESC`,
        [classId],
      ),
      query(
        `SELECT u.id, u.username, u.email, u.avatar_url
         FROM class_enrollments ce
         JOIN users u ON u.id = ce.user_id
         WHERE ce.live_class_id = $1 AND ce.status = 'active' AND ce.is_internal_test = FALSE
         ORDER BY LOWER(COALESCE(u.username, u.email)), u.id`,
        [classId],
      ),
      query(
        `SELECT ca.session_id, ca.user_id, ca.status, ca.checked_at
         FROM class_attendance ca
         JOIN class_sessions cs ON cs.id = ca.session_id
         JOIN class_enrollments ce ON ce.live_class_id = cs.live_class_id AND ce.user_id = ca.user_id
         WHERE cs.live_class_id = $1 AND cs.status <> 'cancelled' AND ce.is_internal_test = FALSE`,
        [classId],
      ),
      query(
        `SELECT a.class_session_id AS session_id, CONCAT('assignment-', a.id) AS activity_id,
                a.title, 'assignment' AS activity_type, a.max_score
         FROM assignments a
         WHERE a.live_class_id = $1
         UNION ALL
         SELECT q.class_session_id AS session_id, CONCAT('quiz-', q.id) AS activity_id,
                q.title, 'quiz' AS activity_type,
                COALESCE(NULLIF((SELECT SUM(points) FROM quiz_questions qq WHERE qq.quiz_id = q.id), 0), 10)::numeric AS max_score
         FROM quizzes q
         WHERE q.live_class_id = $1
         ORDER BY session_id DESC, activity_type, title`,
        [classId],
      ),
      query(
        `SELECT a.class_session_id AS session_id, s.user_id,
                CONCAT('assignment-', a.id) AS activity_id, 'assignment' AS activity_type,
                s.status, latest_grade.score, a.max_score, s.submitted_at
         FROM assignment_submissions s
         JOIN assignments a ON a.id = s.assignment_id
         JOIN users assignment_user ON assignment_user.id = s.user_id
         LEFT JOIN LATERAL (
           SELECT sg.score FROM submission_grades sg
           WHERE sg.submission_id = s.id AND sg.submission_revision = s.revision
           ORDER BY sg.graded_at DESC, sg.id DESC LIMIT 1
         ) latest_grade ON true
         WHERE a.live_class_id = $1 AND a.class_session_id IS NOT NULL
           AND COALESCE(assignment_user.is_internal_test_account, FALSE) = FALSE
         UNION ALL
         SELECT latest.class_session_id AS session_id, latest.user_id,
                CONCAT('quiz-', latest.quiz_id) AS activity_id, 'quiz' AS activity_type,
                latest.status, latest.score, latest.max_score, latest.submitted_at
         FROM (
           SELECT DISTINCT ON (qa.user_id, q.id)
                  q.class_session_id, q.id AS quiz_id, qa.user_id, qa.status,
                  qa.score, qa.max_score, qa.submitted_at, qa.attempt_number, qa.id
           FROM quiz_attempts qa
           JOIN quizzes q ON q.id = qa.quiz_id
           JOIN users quiz_user ON quiz_user.id = qa.user_id
           WHERE q.live_class_id = $1 AND q.class_session_id IS NOT NULL AND qa.status = 'submitted'
             AND COALESCE(quiz_user.is_internal_test_account, FALSE) = FALSE
           ORDER BY qa.user_id, q.id, qa.attempt_number DESC, qa.submitted_at DESC, qa.id DESC
         ) latest`,
        [classId],
      ),
    ]);

    return res.json({
      success: true,
      data: {
        classInfo: {
          id: access.liveClass.id,
          title: access.liveClass.title,
          courseId: access.liveClass.course_id,
          courseTitle: access.liveClass.course_title || null,
        },
        sessions: sessionsResult.rows.map((row) => ({
          id: String(row.id), title: row.title, startTime: row.start_time, endTime: row.end_time, status: row.status,
        })),
        students: studentsResult.rows.map((row) => ({
          id: String(row.id), name: row.username || row.email, email: row.email, avatar: row.avatar_url || null,
        })),
        attendance: attendanceResult.rows.map((row) => ({
          sessionId: String(row.session_id), userId: String(row.user_id), status: row.status, checkedAt: row.checked_at,
        })),
        activities: activitiesResult.rows.map((row) => ({
          sessionId: String(row.session_id), id: row.activity_id, title: row.title,
          type: row.activity_type, maxScore: row.max_score === null ? null : Number(row.max_score),
        })),
        scores: scoreResult.rows.map((row) => ({
          sessionId: String(row.session_id), userId: String(row.user_id), activityId: row.activity_id,
          type: row.activity_type, status: row.status, score: row.score === null ? null : Number(row.score),
          maxScore: row.max_score === null ? null : Number(row.max_score), submittedAt: row.submitted_at,
        })),
      },
    });
  } catch (error) {
    console.error("Error fetching teacher student progress:", error);
    return internalError(res, "Không thể tải sổ theo dõi học viên");
  }
});

// PUT /api/teacher/classes/:classId/grades — directly update or override a student's score for an activity
router.put("/classes/:classId/grades", protectRoute, requireTeacher, requirePermission("lms.assignment.grade"), async (req, res) => {
  const client = await getClient();
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");

    const studentId = parsePositiveId(req.body.studentId);
    if (!studentId) return validationError(res, "studentId không hợp lệ");

    const activityId = String(req.body.activityId || "").trim();
    const [activityType, rawIdStr] = activityId.split("-");
    const rawId = parsePositiveId(rawIdStr);
    if (!activityType || !rawId || !["assignment", "quiz"].includes(activityType)) {
      return validationError(res, "activityId không hợp lệ (phải có định dạng assignment-{id} hoặc quiz-{id})");
    }

    const numericScore = Number(req.body.score);
    if (!Number.isFinite(numericScore) || numericScore < 0) {
      return validationError(res, "Điểm số phải là số lớn hơn hoặc bằng 0");
    }

    const reason = typeof req.body.reason === "string" && req.body.reason.trim()
      ? req.body.reason.trim()
      : "Giáo viên cập nhật điểm từ sổ theo dõi";
    const feedbackText = typeof req.body.feedbackText === "string" ? req.body.feedbackText.trim() : "";

    await client.query("BEGIN");
    await assertManagedClass(client, classId, req.user);
    await assertGradebookOpen(client, classId);

    const enrollment = await client.query(
      `SELECT u.id, u.username, u.email, COALESCE(u.is_internal_test_account, FALSE) AS is_internal_test_account
       FROM class_enrollments ce
       JOIN users u ON u.id = ce.user_id
       WHERE ce.live_class_id = $1 AND ce.user_id = $2 AND ce.status = 'active'`,
      [classId, studentId],
    );
    if (!enrollment.rows[0]) {
      await client.query("ROLLBACK");
      return notFound(res, "Học viên không thuộc lớp này hoặc chưa được kích hoạt");
    }
    if (req.user.role !== "admin" && enrollment.rows[0].is_internal_test_account) {
      await client.query("ROLLBACK");
      return notFound(res, "Học viên không thuộc lớp này hoặc chưa được kích hoạt");
    }

    let maxScore = 10;
    let targetTitle = "";

    if (activityType === "assignment") {
      const assignmentRes = await client.query(
        `SELECT id, title, max_score, instructor_id
         FROM assignments
         WHERE id = $1 AND (
           live_class_id = $2 OR (
             live_class_id IS NULL AND course_id = (
               SELECT course_id FROM live_classes WHERE id = $2
             )
           )
         )`,
        [rawId, classId],
      );
      if (!assignmentRes.rows[0]) {
        await client.query("ROLLBACK");
        return notFound(res, "Không tìm thấy bài tập trong lớp học này");
      }
      const assignment = assignmentRes.rows[0];
      maxScore = Number(assignment.max_score) > 0 ? Number(assignment.max_score) : 10;
      targetTitle = assignment.title;

      if (numericScore > maxScore) {
        await client.query("ROLLBACK");
        return validationError(res, `Điểm số không được vượt quá điểm tối đa (${maxScore})`);
      }

      const subRes = await client.query(
        `SELECT id, revision, status
         FROM assignment_submissions
         WHERE assignment_id = $1 AND user_id = $2
         ORDER BY id DESC LIMIT 1 FOR UPDATE`,
        [rawId, studentId],
      );

      let submissionId;
      let revision = 1;
      if (subRes.rows[0]) {
        submissionId = subRes.rows[0].id;
        revision = Number(subRes.rows[0].revision || 1);
        await client.query(
          `UPDATE assignment_submissions SET status = 'graded' WHERE id = $1`,
          [submissionId],
        );
      } else {
        const newSub = await client.query(
          `INSERT INTO assignment_submissions (assignment_id, user_id, content_text, status, revision, return_requested, file_asset_ids, submitted_at)
           VALUES ($1, $2, 'Giáo viên cập nhật điểm từ sổ theo dõi.', 'graded', 1, FALSE, '{}', NOW())
           RETURNING id, revision`,
          [rawId, studentId],
        );
        submissionId = newSub.rows[0].id;
        revision = Number(newSub.rows[0].revision || 1);
      }

      await client.query(
        `INSERT INTO submission_grades (submission_id, grader_id, score, feedback_text, rubric_scores, submission_revision, annotations, change_reason)
         VALUES ($1, $2, $3, $4, '[]'::jsonb, $5, '[]'::jsonb, $6)`,
        [submissionId, req.user.id, numericScore, feedbackText, revision, reason],
      );

      await recordAuditEvent({
        db: client,
        actorId: req.user.id,
        action: "gradebook.score_updated",
        entityType: "assignment_submission",
        entityId: submissionId,
        afterState: { score: numericScore, maxScore, reason, activityId, studentId },
      });

      await notifyWorkflow(client, {
        userId: studentId,
        title: "Điểm bài tập đã được cập nhật",
        message: `Bài “${targetTitle}” đã có điểm: ${numericScore}/${maxScore}.`,
        link: `/lms/assignment/${rawId}/submit`,
        key: `gradebook-score:assignment:${submissionId}:${Date.now()}`,
        actorId: req.user.id,
      });
    } else if (activityType === "quiz") {
      const quizRes = await client.query(
        `SELECT q.id, q.title,
                COALESCE(NULLIF((SELECT SUM(points) FROM quiz_questions qq WHERE qq.quiz_id = q.id), 0), 10)::numeric AS max_score
         FROM quizzes q
         WHERE q.id = $1 AND q.live_class_id = $2`,
        [rawId, classId],
      );
      if (!quizRes.rows[0]) {
        await client.query("ROLLBACK");
        return notFound(res, "Không tìm thấy bài quiz trong lớp học này");
      }
      const quiz = quizRes.rows[0];
      maxScore = Number(quiz.max_score) > 0 ? Number(quiz.max_score) : 10;
      targetTitle = quiz.title;

      if (numericScore > maxScore) {
        await client.query("ROLLBACK");
        return validationError(res, `Điểm số không được vượt quá điểm tối đa (${maxScore})`);
      }

      const attemptRes = await client.query(
        `SELECT id, attempt_number, max_score
         FROM quiz_attempts
         WHERE quiz_id = $1 AND user_id = $2
         ORDER BY attempt_number DESC, id DESC LIMIT 1 FOR UPDATE`,
        [rawId, studentId],
      );

      let attemptId;
      if (attemptRes.rows[0]) {
        attemptId = attemptRes.rows[0].id;
        const effectiveMaxScore = Number(attemptRes.rows[0].max_score) > 0 ? Number(attemptRes.rows[0].max_score) : maxScore;
        await client.query(
          `UPDATE quiz_attempts
           SET score = $1, max_score = $2, status = 'submitted',
               submitted_at = COALESCE(submitted_at, NOW()), updated_at = NOW()
           WHERE id = $3`,
          [numericScore, effectiveMaxScore, attemptId],
        );
      } else {
        const newAttempt = await client.query(
          `INSERT INTO quiz_attempts (quiz_id, user_id, answers_json, score, max_score, status, started_at, submitted_at, attempt_number, auto_submitted, question_snapshot)
           VALUES ($1, $2, '{}'::jsonb, $3, $4, 'submitted', NOW(), NOW(), 1, FALSE, '[]'::jsonb)
           RETURNING id`,
          [rawId, studentId, numericScore, maxScore],
        );
        attemptId = newAttempt.rows[0].id;
      }

      await recordAuditEvent({
        db: client,
        actorId: req.user.id,
        action: "gradebook.quiz_score_updated",
        entityType: "quiz_attempt",
        entityId: attemptId,
        afterState: { score: numericScore, maxScore, reason, activityId, studentId },
      });

      await notifyWorkflow(client, {
        userId: studentId,
        title: "Điểm quiz đã được cập nhật",
        message: `Quiz “${targetTitle}” đã có điểm: ${numericScore}/${maxScore}.`,
        link: `/lms/quiz/${rawId}`,
        key: `gradebook-score:quiz:${attemptId}:${Date.now()}`,
        actorId: req.user.id,
      });
    }

    await client.query("COMMIT");
    return res.json({
      success: true,
      message: "Cập nhật điểm thành công",
      data: {
        score: numericScore,
        maxScore,
        studentId: String(studentId),
        activityId,
      },
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Error updating gradebook score:", error);
    if (error.status) return res.status(error.status).json({ success: false, message: error.message });
    return internalError(res, "Không thể cập nhật điểm học viên");
  } finally {
    client.release();
  }
});

// GET /api/teacher/classes/:classId/detail — roster/progress/attendance/assignment status.
router.get("/classes/:classId/detail", protectRoute, requireTeacher, requirePermission("lms.student.view"), async (req, res) => {
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");
    const access = await ensureManagedClass(classId, req.user);
    if (access.error === "not_found") return notFound(res, "Không tìm thấy lớp học");
    if (access.error === "forbidden") return forbidden(res, "Bạn không có quyền xem lớp học này");
    const liveClass = access.liveClass;
    // Access to this endpoint is already restricted to an assigned teacher of
    // the class. All teachers of the class need the same class work overview,
    // regardless of which teacher created an activity.
    // Keep the third bind parameter referenced because all detail queries use
    // the same parameter tuple: [classId, courseId, currentUserId].
    const ownerFilter = "$3::bigint IS NOT NULL";
    const quizOwnerFilter = "$3::bigint IS NOT NULL";
    const baseParams = [classId, liveClass.course_id, req.user.id];

    const [studentsResult, assignmentsResult, quizRowsResult, summaryResult] = await Promise.all([
      query(
        `SELECT ce.user_id AS id, u.username AS name, u.email, u.avatar_url AS avatar,
                ce.enrolled_at, ce.status,
                attendance.present_sessions, attendance.absent_sessions, attendance.excused_sessions,
                attendance.attendance_rate,
                progress.lessons_completed, progress.total_lessons, progress.progress_pct, progress.last_active,
                grades.gpa,
                assignments.submitted_assignments, assignments.total_assignments
         FROM class_enrollments ce
         JOIN users u ON u.id = ce.user_id
         LEFT JOIN LATERAL (
           SELECT COUNT(DISTINCT cs.id) FILTER (WHERE cs.end_time <= NOW() AND ca.status = 'present')::int AS present_sessions,
                  COUNT(DISTINCT cs.id) FILTER (WHERE cs.end_time <= NOW() AND ca.status = 'absent')::int AS absent_sessions,
                  COUNT(DISTINCT cs.id) FILTER (WHERE cs.end_time <= NOW() AND ca.status = 'excused')::int AS excused_sessions,
                  COALESCE(ROUND(100.0 * COUNT(DISTINCT cs.id) FILTER (WHERE cs.end_time <= NOW() AND ca.status = 'present') /
                    NULLIF(COUNT(DISTINCT cs.id) FILTER (WHERE cs.end_time <= NOW()), 0), 1), 100) AS attendance_rate
           FROM class_sessions cs
           LEFT JOIN class_attendance ca ON ca.session_id = cs.id AND ca.user_id = ce.user_id
           WHERE cs.live_class_id = $1 AND cs.status <> 'cancelled'
         ) attendance ON true
         LEFT JOIN LATERAL (
           SELECT COUNT(l.id)::int AS total_lessons,
                  COUNT(lp.id) FILTER (WHERE lp.is_completed)::int AS lessons_completed,
                  CASE WHEN COUNT(l.id) > 0 THEN ROUND(100.0 * COUNT(lp.id) FILTER (WHERE lp.is_completed) / COUNT(l.id), 1) ELSE NULL END AS progress_pct,
                  MAX(lp.updated_at) AS last_active
           FROM lessons l
           LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = ce.user_id
           WHERE $2::bigint IS NOT NULL AND l.course_id = $2::bigint AND COALESCE(l.is_published, true) = true
         ) progress ON true
         LEFT JOIN LATERAL (
           SELECT ROUND(AVG(latest_grade.score), 1) AS gpa
           FROM assignment_submissions s
           JOIN assignments a ON a.id = s.assignment_id
           JOIN LATERAL (SELECT sg.score FROM submission_grades sg WHERE sg.submission_id = s.id AND sg.submission_revision = s.revision ORDER BY sg.graded_at DESC, sg.id DESC LIMIT 1) latest_grade ON true
           WHERE s.user_id = ce.user_id
             AND (a.live_class_id = $1 OR (a.live_class_id IS NULL AND $2::bigint IS NOT NULL AND a.course_id = $2::bigint))
             AND ${ownerFilter}
         ) grades ON true
         LEFT JOIN LATERAL (
           SELECT COUNT(DISTINCT a.id)::int AS total_assignments,
                  COUNT(DISTINCT s.id) FILTER (WHERE s.id IS NOT NULL)::int AS submitted_assignments
           FROM assignments a
           LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.user_id = ce.user_id
           WHERE (a.live_class_id = $1 OR (a.live_class_id IS NULL AND $2::bigint IS NOT NULL AND a.course_id = $2::bigint))
             AND ${ownerFilter}
         ) assignments ON true
         WHERE ce.live_class_id = $1 AND ce.status = 'active' AND ce.is_internal_test = FALSE
         ORDER BY LOWER(COALESCE(u.username, u.email)), ce.user_id`,
        baseParams,
      ),
      query(
        `SELECT a.id, a.title, a.assignment_type, a.due_date, a.class_session_id,
                cs.title AS session_title, cs.start_time AS session_start,
                COUNT(DISTINCT ce.user_id)::int AS total_count,
                COUNT(DISTINCT s.id) FILTER (WHERE s.status IN ('submitted', 'late', 'graded'))::int AS submitted_count,
                COUNT(DISTINCT s.id) FILTER (WHERE s.status IN ('submitted', 'late') AND NOT s.return_requested)::int AS pending_grading_count,
                ROUND(AVG(latest_grade.score), 1) AS avg_score
         FROM assignments a
         LEFT JOIN class_sessions cs ON cs.id = a.class_session_id
         LEFT JOIN class_enrollments ce ON ce.live_class_id = $1 AND ce.status = 'active' AND ce.is_internal_test = FALSE
         LEFT JOIN assignment_submissions s ON s.assignment_id = a.id AND s.user_id = ce.user_id
         LEFT JOIN LATERAL (SELECT sg.score FROM submission_grades sg WHERE sg.submission_id = s.id AND sg.submission_revision = s.revision ORDER BY sg.graded_at DESC, sg.id DESC LIMIT 1) latest_grade ON true
         WHERE (a.live_class_id = $1 OR (a.live_class_id IS NULL AND $2::bigint IS NOT NULL AND a.course_id = $2::bigint))
           AND ${ownerFilter}
         GROUP BY a.id, cs.id
         ORDER BY a.due_date NULLS LAST, a.created_at DESC`,
        baseParams,
      ),
      query(
        `SELECT q.id, q.title, 'quiz' AS assignment_type, q.status, q.activity_scope,
                q.due_date, q.available_from, q.available_until,
                cs.id AS class_session_id, cs.title AS session_title, cs.start_time AS session_start,
                (SELECT COUNT(*)::int FROM class_enrollments ce WHERE ce.live_class_id = $1 AND ce.status = 'active' AND ce.is_internal_test = FALSE) AS total_count,
                COUNT(DISTINCT qa.id) FILTER (WHERE qa.status = 'submitted')::int AS submitted_count,
                0::int AS pending_grading_count,
                ROUND(AVG(qa.score), 1) AS avg_score
         FROM quizzes q
         JOIN class_sessions cs ON cs.id = q.class_session_id
         LEFT JOIN quiz_attempts qa ON qa.quiz_id = q.id AND EXISTS (
           SELECT 1 FROM users quiz_user
           WHERE quiz_user.id = qa.user_id AND COALESCE(quiz_user.is_internal_test_account, FALSE) = FALSE
         )
         WHERE q.live_class_id = $1 AND q.course_id = $2 AND ${quizOwnerFilter}
         GROUP BY q.id, cs.id
         ORDER BY CASE WHEN cs.start_time >= NOW() THEN 0 ELSE 1 END, cs.start_time ASC, q.created_at DESC`,
        baseParams,
      ),
      query(
        `SELECT COUNT(DISTINCT cs.id) FILTER (WHERE cs.status <> 'cancelled')::int AS total_sessions,
                COUNT(DISTINCT cs.id) FILTER (WHERE cs.status = 'ended' OR cs.end_time <= NOW())::int AS completed_sessions,
                ROUND(100.0 * COUNT(ca.id) FILTER (WHERE ca.status = 'present') /
                  NULLIF(COUNT(ca.id) FILTER (WHERE ca.status IN ('present', 'absent', 'excused')), 0), 1) AS attendance_rate,
                COALESCE(ROUND(AVG(student_progress.progress_pct), 1), 0) AS progress_pct,
                ROUND(AVG(student_grades.gpa), 1) AS avg_gpa,
                next_session.start_time AS next_session_start,
                next_session.meet_url AS next_meet_url
         FROM class_sessions cs
         LEFT JOIN class_attendance ca ON ca.session_id = cs.id AND EXISTS (
           SELECT 1 FROM class_enrollments attendance_enrollment
           WHERE attendance_enrollment.live_class_id = $1
             AND attendance_enrollment.user_id = ca.user_id
             AND attendance_enrollment.is_internal_test = FALSE
         )
         LEFT JOIN LATERAL (
           SELECT CASE WHEN COUNT(l.id) > 0 THEN ROUND(100.0 * COUNT(lp.id) FILTER (WHERE lp.is_completed) / COUNT(l.id), 1) ELSE NULL END AS progress_pct
           FROM class_enrollments ce2
           JOIN lessons l ON $2::bigint IS NOT NULL AND l.course_id = $2::bigint AND COALESCE(l.is_published, true) = true
           LEFT JOIN lesson_progress lp ON lp.lesson_id = l.id AND lp.user_id = ce2.user_id
           WHERE ce2.live_class_id = $1 AND ce2.status = 'active' AND ce2.is_internal_test = FALSE
         ) student_progress ON true
         LEFT JOIN LATERAL (
           SELECT ROUND(AVG(sg.score), 1) AS gpa
           FROM assignment_submissions s
           JOIN assignments a ON a.id = s.assignment_id
           JOIN users grade_user ON grade_user.id = s.user_id
           JOIN LATERAL (SELECT sg2.score FROM submission_grades sg2 WHERE sg2.submission_id = s.id AND sg2.submission_revision = s.revision ORDER BY sg2.graded_at DESC, sg2.id DESC LIMIT 1) sg ON true
           WHERE (a.live_class_id = $1 OR (a.live_class_id IS NULL AND $2::bigint IS NOT NULL AND a.course_id = $2::bigint))
             AND COALESCE(grade_user.is_internal_test_account, FALSE) = FALSE
         ) student_grades ON true
         LEFT JOIN LATERAL (
           SELECT start_time, meet_url FROM class_sessions
           WHERE live_class_id = $1 AND status <> 'cancelled' AND (status = 'live' OR end_time >= NOW())
           ORDER BY CASE WHEN status = 'live' THEN 0 ELSE 1 END, start_time LIMIT 1
         ) next_session ON true
         WHERE cs.live_class_id = $1 AND cs.status <> 'cancelled'
         GROUP BY next_session.start_time, next_session.meet_url`,
        [classId, liveClass.course_id],
      ),
    ]);

    const students = studentsResult.rows.map((row) => {
      const attendanceRate = row.attendance_rate === null ? null : Number(row.attendance_rate);
      const gpa = row.gpa === null ? null : Number(row.gpa);
      const progressPct = row.progress_pct === null ? null : Number(row.progress_pct);
      const absent = Number(row.absent_sessions || 0);
      const hasRisk = absent >= 2 || (attendanceRate !== null && attendanceRate < 70) || (gpa !== null && gpa < 5) || (progressPct !== null && progressPct < 30);
      const danger = absent >= 3 || (attendanceRate !== null && attendanceRate < 70) || (gpa !== null && gpa < 5) || (progressPct !== null && progressPct < 20);
      return {
        id: row.id,
        name: row.name || row.email,
        email: row.email,
        avatar: row.avatar || null,
        enrolledAt: row.enrolled_at,
        status: row.status,
        riskLevel: hasRisk ? (danger ? "danger" : "warning") : "good",
        gpa,
        attendanceRate,
        attendedCount: Number(row.present_sessions || 0),
        absentCount: absent,
        excusedCount: Number(row.excused_sessions || 0),
        lessonsCompleted: Number(row.lessons_completed || 0),
        totalLessons: Number(row.total_lessons || 0),
        assignmentsSubmitted: Number(row.submitted_assignments || 0),
        totalAssignments: Number(row.total_assignments || 0),
        progressPct,
        lastActive: row.last_active,
        note: hasRisk ? "Học viên cần được theo dõi thêm dựa trên dữ liệu chuyên cần, tiến độ và bài tập." : null,
      };
    });

    const summary = summaryResult.rows[0] || {};
    const detail = {
      id: liveClass.id,
      code: `LIVE-${liveClass.id}`,
      title: liveClass.title,
      description: liveClass.description || "",
      courseId: liveClass.course_id,
      courseTitle: liveClass.course_title || null,
      instructor: liveClass.instructor_name || "Giảng viên phụ trách",
      totalSessions: Number(summary.total_sessions || 0),
      completedSessions: Number(summary.completed_sessions || 0),
      progressPct: summary.progress_pct === null ? 0 : Number(summary.progress_pct),
      avgAttendance: summary.attendance_rate === null || summary.attendance_rate === undefined
        ? null
        : `${Number(summary.attendance_rate)}%`,
      avgGpa: summary.avg_gpa === null ? null : Number(summary.avg_gpa),
      hasMeetingLink: Boolean(summary.next_meet_url),
      provider: getMeetingProvider(summary.next_meet_url),
      nextSession: summary.next_session_start || null,
      schedule: null,
      students,
      assignments: [
        ...assignmentsResult.rows.map((row) => ({
          id: row.id,
          title: row.title,
          type: row.assignment_type,
          dueDate: row.due_date,
          sessionId: row.class_session_id || null,
          sessionTitle: row.session_title || null,
          sessionStart: row.session_start || null,
          activityScope: "homework",
          submittedCount: Number(row.submitted_count || 0),
          totalCount: Number(row.total_count || 0),
          pendingGradingCount: Number(row.pending_grading_count || 0),
          avgScore: row.avg_score === null ? null : Number(row.avg_score),
        })),
        ...quizRowsResult.rows.map((row) => ({
          id: row.id,
          title: row.title,
          type: "quiz",
          status: row.status || "PUBLISHED",
          sessionId: row.class_session_id || null,
          activityScope: row.activity_scope || "session",
          dueDate: row.due_date,
          availableFrom: row.available_from || null,
          availableUntil: row.available_until || null,
          sessionTitle: row.session_title || "Buổi học",
          sessionStart: row.session_start,
          submittedCount: Number(row.submitted_count || 0),
          totalCount: Number(row.total_count || 0),
          pendingGradingCount: 0,
          avgScore: row.avg_score === null ? null : Number(row.avg_score),
        })),
      ].sort((left, right) => {
        const leftStart = left.sessionStart ? new Date(left.sessionStart).getTime() : null;
        const rightStart = right.sessionStart ? new Date(right.sessionStart).getTime() : null;
        const now = Date.now();
        const priority = (start) => (start && start >= now ? 0 : start ? 2 : 1);
        const priorityDiff = priority(leftStart) - priority(rightStart);
        if (priorityDiff) return priorityDiff;
        if (leftStart && rightStart) return leftStart - rightStart;
        return new Date(left.dueDate || 0).getTime() - new Date(right.dueDate || 0).getTime();
      }),
    };

    detail.stats = {
      totalStudents: students.length,
      attendanceRate: summary.attendance_rate === null || summary.attendance_rate === undefined
        ? null
        : Number(summary.attendance_rate),
      pendingGrading: detail.assignments.reduce(
        (total, activity) => total + Number(activity.pendingGradingCount || 0),
        0,
      ),
      completedSessions: Number(summary.completed_sessions || 0),
    };

    const scheduleResult = await query(
      `SELECT STRING_AGG(
         CASE day_of_week WHEN 1 THEN 'T2' WHEN 2 THEN 'T3' WHEN 3 THEN 'T4' WHEN 4 THEN 'T5'
              WHEN 5 THEN 'T6' WHEN 6 THEN 'T7' WHEN 7 THEN 'CN' ELSE 'Ngày khác' END
         || ' ' || TO_CHAR(start_time, 'HH24:MI') || '-' || TO_CHAR(end_time, 'HH24:MI'),
         ', ' ORDER BY day_of_week, start_time
       ) AS schedule
       FROM class_schedules WHERE live_class_id = $1`,
      [classId],
    );
    detail.schedule = scheduleResult.rows[0]?.schedule || "Chưa thiết lập lịch";
    return res.json({ success: true, data: detail });
  } catch (error) {
    console.error("Error fetching teacher class detail:", error);
    return internalError(res, "Lỗi khi tổng hợp chi tiết lớp học");
  }
});

export default router;
