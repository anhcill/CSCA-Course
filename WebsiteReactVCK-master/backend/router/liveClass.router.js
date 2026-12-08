import express from "express";
import { getClient, query } from "../db/connect.js";
import protectRoute from "../middleware/protectRoute.js";
import requireRole from "../middleware/requireRole.js";
import requireActiveStudentLmsAccess from "../middleware/requireActiveStudentLmsAccess.js";
import requireTeacher from "../middleware/requireTeacher.js";
import requirePermission from "../middleware/requirePermission.js";
import {
  getMeetingAccessWindow,
  getMeetingProvider,
  notifyClassStudents,
  notifyUpcomingSessions,
  validateMeetingUrl,
} from "../services/liveClass.service.js";
import {
  enqueueCurriculumShiftCalendarDeliveries,
  enqueueManagementCalendarDelivery,
} from "../services/managementCalendarDelivery.service.js";
import { buildClassCalendarIcs } from "../services/calendarIcs.service.js";
import { getDeterministicClassCover } from "../utils/classWallpapers.js";
import { recordAuditEvent } from "../services/audit.service.js";
import { notifyCourseAccessGranted } from "../services/managementEnrollmentNotification.service.js";
import {
  normalizeSessionKind,
  shiftCancelledSessionCurriculum,
} from "../services/sessionCurriculumShift.service.js";
import {
  safeRecordCurriculumMutation,
  safeRecordLiveClassCurriculumMutation,
} from "../services/courseCurriculumSync.service.js";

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

// Teachers and administrators use the same endpoints for their workspaces.
// A public-site `user` must additionally hold an active Management LMS account.
const requireManagedLearner = (req, res, next) => (
  req.user?.role === "user" ? requireActiveStudentLmsAccess(req, res, next) : next()
);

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

const parseDateTime = (value) => {
  if (typeof value !== "string" || !value.trim()) return null;
  const timestamp = Date.parse(value);
  return Number.isNaN(timestamp) ? null : new Date(timestamp);
};

const parseTime = (value) => {
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) {
    return null;
  }
  // PostgreSQL returns TIME as HH:mm:ss while the UI submits HH:mm. Store and
  // compare one canonical representation so an unchanged schedule is not
  // accidentally regenerated.
  return value.length === 5 ? `${value}:00` : value;
};

const DEFAULT_CALENDAR_TIMEZONE = "Asia/Ho_Chi_Minh";
const DEFAULT_SCHEDULE_HORIZON_DAYS = 180;

const parseDateOnly = (value) => {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value ? null : value;
};

const dateOnlyInTimezoneAfterDays = (timezone, days) => {
  const dateParts = new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(new Date());
  const values = Object.fromEntries(
    dateParts.filter((part) => ["year", "month", "day"].includes(part.type))
      .map((part) => [part.type, part.value]),
  );
  const date = new Date(Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day)));
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const isValidTimezone = (value) => {
  try {
    Intl.DateTimeFormat("en-US", { timeZone: value });
    return true;
  } catch {
    return false;
  }
};

const normalizeScheduleDay = (value) => {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  // The legacy client used 0 for Sunday. Keep it compatible while storing
  // the database convention: ISO day-of-week, Monday = 1 through Sunday = 7.
  if (parsed === 0) return 7;
  return Number.isInteger(parsed) && parsed >= 1 && parsed <= 7 ? parsed : null;
};

const parseScheduleSeriesInput = (body = {}) => {
  const dayOfWeek = normalizeScheduleDay(body.dayOfWeek);
  const startTime = parseTime(body.startTime);
  const endTime = parseTime(body.endTime);
  const timezone = typeof body.timezone === "string" && body.timezone.trim()
    ? body.timezone.trim()
    : DEFAULT_CALENDAR_TIMEZONE;
  const timezoneIsValid = isValidTimezone(timezone);
  const dateDefaultTimezone = timezoneIsValid ? timezone : DEFAULT_CALENDAR_TIMEZONE;
  const startDateWasProvided = body.startDate !== undefined && body.startDate !== null && body.startDate !== "";
  const endDateWasProvided = body.endDate !== undefined && body.endDate !== null && body.endDate !== "";
  const parsedStartDate = parseDateOnly(body.startDate);
  const parsedEndDate = parseDateOnly(body.endDate);
  const startDate = parsedStartDate || dateOnlyInTimezoneAfterDays(dateDefaultTimezone, 0);
  const endDate = parsedEndDate || dateOnlyInTimezoneAfterDays(dateDefaultTimezone, DEFAULT_SCHEDULE_HORIZON_DAYS);
  const title = body.title === undefined || body.title === null || body.title === ""
    ? null
    : typeof body.title === "string" && body.title.trim().length <= 255
      ? body.title.trim()
      : undefined;

  const errors = [];
  if (!dayOfWeek) errors.push("dayOfWeek không hợp lệ");
  if (!startTime || !endTime || endTime <= startTime) errors.push("Khung giờ lịch định kỳ không hợp lệ");
  if ((startDateWasProvided && !parsedStartDate)
    || (endDateWasProvided && !parsedEndDate)
    || endDate < startDate) errors.push("Khoảng ngày lịch định kỳ không hợp lệ");
  if (!timezoneIsValid) errors.push("timezone không hợp lệ");
  if (title === undefined) errors.push("title không hợp lệ");

  return { errors, dayOfWeek, startTime, endTime, startDate, endDate, timezone, title };
};

const materializeScheduleSessions = async (client, schedule, liveClass) => {
  const result = await client.query(
    `WITH occurrences AS (
       SELECT occurrence::date AS session_date
       FROM generate_series(
         GREATEST($3::date, (CURRENT_TIMESTAMP AT TIME ZONE $8)::date),
         $4::date,
         INTERVAL '1 day'
       ) AS occurrence
       WHERE EXTRACT(ISODOW FROM occurrence)::int = $5
     )
     INSERT INTO class_sessions (
       live_class_id, schedule_id, title, start_time, end_time, status,
       original_start_at, original_end_at
     )
     SELECT
       $1,
       $2,
       COALESCE(NULLIF($9, ''), $10 || ' — Buổi học'),
       ((o.session_date + $6::time) AT TIME ZONE $8),
       ((o.session_date + $7::time) AT TIME ZONE $8),
       'scheduled',
       ((o.session_date + $6::time) AT TIME ZONE $8),
       ((o.session_date + $7::time) AT TIME ZONE $8)
     FROM occurrences o
     WHERE NOT EXISTS (
       SELECT 1
       FROM class_sessions existing
       WHERE existing.live_class_id = $1
         AND (
           (existing.status <> 'cancelled'
             AND existing.start_time = ((o.session_date + $6::time) AT TIME ZONE $8))
           OR (existing.management_session_source_id IS NOT NULL
             AND COALESCE(existing.original_start_at, existing.start_time)
               = ((o.session_date + $6::time) AT TIME ZONE $8))
         )
     )
     RETURNING id, live_class_id, schedule_id, title, start_time, end_time,
               status, original_start_at, original_end_at, created_at, updated_at`,
    [
      liveClass.id,
      schedule.id,
      schedule.start_date,
      schedule.end_date,
      schedule.day_of_week,
      schedule.start_time,
      schedule.end_time,
      schedule.timezone,
      schedule.title,
      liveClass.title,
    ],
  );
  return result.rows;
};

// Locally authored calendar changes are projected to Management. Rows whose
// source is Management never echo back, avoiding a two-way webhook loop.
const enqueueManagementCalendarEvents = async (client, {
  liveClass,
  schedule,
  scheduleEventType,
  createdOrUpdatedSessions = [],
  cancelledSessions = [],
}) => {
  if (!liveClass.management_class_source_id || schedule.management_schedule_source_id) return [];
  const correlationId = `calendar:${liveClass.id}:${schedule.id}:v${schedule.version || 1}`;
  const events = [];
  events.push(await enqueueManagementCalendarDelivery(client, {
    managementClassId: liveClass.management_class_source_id,
    eventType: scheduleEventType,
    lmsSchedule: schedule,
    correlationId,
  }));
  for (const session of createdOrUpdatedSessions) {
    events.push(await enqueueManagementCalendarDelivery(client, {
      managementClassId: liveClass.management_class_source_id,
      eventType: "lms.session.upserted",
      lmsSession: session,
      correlationId,
    }));
  }
  for (const session of cancelledSessions) {
    events.push(await enqueueManagementCalendarDelivery(client, {
      managementClassId: liveClass.management_class_source_id,
      eventType: "lms.session.cancelled",
      lmsSession: session,
      correlationId,
    }));
  }
  return events.filter(Boolean);
};

const safeClass = (row) => {
  const { meet_url: _meetUrl, passcode: _passcode, ...data } = row;
  const cover = data.cover_image_url || data.coverImageUrl || getDeterministicClassCover(data.id || data.title);
  data.cover_image_url = cover;
  data.coverImageUrl = cover;
  return data;
};

const safeSession = (row) => {
  const {
    meet_url: meetingUrl,
    passcode: _passcode,
    management_session_source_id: managementSessionSourceId,
    management_schedule_owner_id: managementScheduleOwnerId,
    ...data
  } = row;
  return {
    ...data,
    // A generated recurring session belongs to the fixed timetable. A NULL
    // schedule_id marks a teacher/admin supplemental lesson.
    session_type: row.schedule_id ? "recurring" : "supplemental",
    // Do not expose a join URL in calendar/list APIs. The client must use the
    // verified access endpoint immediately before opening the provider page.
    has_meeting_link: Boolean(meetingUrl),
    provider: getMeetingProvider(meetingUrl),
    meeting_managed_externally: Boolean(managementSessionSourceId || managementScheduleOwnerId),
  };
};

const parseSessionKind = (value, fallback = "supplemental") => normalizeSessionKind(value ?? fallback);

const isManagementOwnedSession = (session) => Boolean(
  session.management_session_source_id || session.management_schedule_owner_id,
);

const includesMeetingConfiguration = (body = {}) => (
  Object.prototype.hasOwnProperty.call(body, "meetUrl")
  || Object.prototype.hasOwnProperty.call(body, "passcode")
);

const getClassById = async (classId) => {
  const result = await query(
    `SELECT lc.id, lc.title, lc.course_id, lc.instructor_id, lc.description,
            lc.max_students, lc.status, lc.created_at, lc.updated_at,
            lc.management_class_source_id, lc.management_approval_status,
            lc.teacher_display_name, lc.cover_image_url,
            COALESCE(c.title, c.name) AS course_title,
            COALESCE(c.is_published, true) AS course_is_published
     FROM live_classes lc
     LEFT JOIN courses c ON c.id = lc.course_id
     WHERE lc.id = $1`,
    [classId],
  );
  return result.rows[0] || null;
};

const canViewClass = async (liveClass, user) => {
  if (!liveClass) return false;
  if (user.role === "admin") return true;
  if (user.role === "creator") return canManageClass(liveClass, user);
  if (user.role !== "user" || liveClass.status === "cancelled") return false;

  const result = await query(
    `SELECT 1
     FROM class_enrollments ce
     WHERE ce.live_class_id = $1 AND ce.user_id = $2 AND ce.status = 'active'
       AND ce.learning_mode = 'live' AND $4::text = 'active'
       AND EXISTS (
         SELECT 1 FROM lms_access_grants g
         WHERE g.user_id = $2 AND g.course_id = $3 AND g.access_status = 'active'
           AND g.valid_from <= NOW() AND (g.valid_until IS NULL OR g.valid_until > NOW())
       )`,
    [liveClass.id, user.id, liveClass.course_id, liveClass.status],
  );
  return result.rows.length > 0;
};

const canManageClass = async (liveClass, user) => {
  if (!liveClass || user.role === "user") return false;
  if (user.role === "admin") return true;
  const classId = liveClass.live_class_id || liveClass.id;
  const result = await query(
    `SELECT status FROM class_teachers
     WHERE live_class_id = $1 AND teacher_id = $2`,
    [classId, user.id],
  );
  if (result.rows.length) return result.rows[0].status === "active";
  return String(liveClass.instructor_id) === String(user.id);
};

const requireCourseBoundClass = (res, liveClass) => {
  if (liveClass?.course_id) return null;
  return validationError(res, "Lịch học phải thuộc một lớp đã gắn với khóa học cố định");
};

const classListVisibility = (user) => {
  if (user.role === "admin") return { clause: "TRUE", params: [] };
  if (user.role === "creator") {
    return {
      clause: `((lc.instructor_id = $1 AND NOT EXISTS (
        SELECT 1 FROM class_teachers former
        WHERE former.live_class_id = lc.id AND former.teacher_id = $1
      )) OR EXISTS (
        SELECT 1 FROM class_teachers ct
        WHERE ct.live_class_id = lc.id AND ct.teacher_id = $1 AND ct.status = 'active'
      ))`,
      params: [user.id],
    };
  }
  return {
    clause: `EXISTS (
      SELECT 1 FROM class_enrollments ce
      LEFT JOIN courses course_access ON course_access.id = lc.course_id
      WHERE ce.live_class_id = lc.id AND ce.user_id = $1 AND ce.status = 'active'
        AND ce.learning_mode = 'live'
        AND EXISTS (
          SELECT 1 FROM lms_access_grants g
          WHERE g.user_id = $1 AND g.course_id = course_access.id AND g.access_status = 'active'
            AND g.valid_from <= NOW() AND (g.valid_until IS NULL OR g.valid_until > NOW())
        )
    )`,
    params: [user.id],
  };
};

const sessionVisibility = (user) => {
  if (user.role === "admin") return { clause: "TRUE", params: [] };
  if (user.role === "creator") {
    return {
      clause: `((lc.instructor_id = $1 AND NOT EXISTS (
        SELECT 1 FROM class_teachers former
        WHERE former.live_class_id = lc.id AND former.teacher_id = $1
      )) OR EXISTS (
        SELECT 1 FROM class_teachers ct
        WHERE ct.live_class_id = lc.id AND ct.teacher_id = $1 AND ct.status = 'active'
      ))`,
      params: [user.id],
    };
  }
  return {
    clause: `EXISTS (
      SELECT 1 FROM class_enrollments ce
      LEFT JOIN courses course_access ON course_access.id = lc.course_id
      WHERE ce.live_class_id = lc.id AND ce.user_id = $1 AND ce.status = 'active'
        AND ce.learning_mode = 'live'
        AND EXISTS (
          SELECT 1 FROM lms_access_grants g
          WHERE g.user_id = $1 AND g.course_id = course_access.id AND g.access_status = 'active'
            AND g.valid_from <= NOW() AND (g.valid_until IS NULL OR g.valid_until > NOW())
        )
    )`,
    params: [user.id],
  };
};

const validateSessionInput = (body, { partial = false } = {}) => {
  const errors = [];
  if (!partial || body.title !== undefined) {
    if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 255) {
      errors.push("title không hợp lệ");
    }
  }

  let startTime;
  let endTime;
  if (!partial || body.startTime !== undefined) {
    startTime = parseDateTime(body.startTime);
    if (!startTime) errors.push("startTime phải là thời gian ISO hợp lệ");
  }
  if (!partial || body.endTime !== undefined) {
    endTime = parseDateTime(body.endTime);
    if (!endTime) errors.push("endTime phải là thời gian ISO hợp lệ");
  }
  if (startTime && endTime && endTime <= startTime) errors.push("endTime phải sau startTime");

  const meetingUrlError = validateMeetingUrl(body.meetUrl);
  if (meetingUrlError) errors.push(meetingUrlError);
  if (body.passcode !== undefined && body.passcode !== null && (typeof body.passcode !== "string" || body.passcode.length > 50)) {
    errors.push("passcode không hợp lệ");
  }
  if (body.status !== undefined && !["scheduled", "live", "ended", "cancelled", "rescheduled"].includes(body.status)) {
    errors.push("status không hợp lệ");
  }

  return { errors, startTime, endTime };
};

const validateChapterInput = (body, { partial = false } = {}) => {
  const errors = [];
  const values = {};
  if (!partial || body.title !== undefined) {
    if (typeof body.title !== "string" || !body.title.trim() || body.title.trim().length > 255) {
      errors.push("title không hợp lệ");
    } else values.title = body.title.trim();
  }
  for (const [field, maximum] of [["description", 10000], ["objectives", 5000]]) {
    if (!partial || body[field] !== undefined) {
      if (body[field] !== undefined && (typeof body[field] !== "string" || body[field].length > maximum)) {
        errors.push(`${field} không hợp lệ`);
      } else values[field] = body[field]?.trim() || "";
    }
  }
  if (body.position !== undefined) {
    const position = Number(body.position);
    if (!Number.isInteger(position) || position < 1 || position > 10000) errors.push("position không hợp lệ");
    else values.position = position;
  }
  if (body.teacherId !== undefined) {
    if (body.teacherId === null || body.teacherId === "") values.teacherId = null;
    else {
      const teacherId = parsePositiveId(body.teacherId);
      if (!teacherId) errors.push("teacherId không hợp lệ");
      else values.teacherId = teacherId;
    }
  }
  if (partial && Object.keys(values).length === 0 && errors.length === 0) errors.push("Không có nội dung chương để cập nhật");
  return { errors, values };
};

const nextChapterPosition = async (client, classId) => {
  const result = await client.query(
    "SELECT COALESCE(MAX(position), 0) + 1 AS position FROM class_chapters WHERE live_class_id = $1",
    [classId],
  );
  return result.rows[0].position;
};

const isClassTeacher = async (client, classId, teacherId) => {
  const result = await client.query(
    `SELECT 1 FROM users u JOIN live_classes lc ON lc.id = $1
     WHERE u.id = $2 AND u.role = 'creator'
       AND ((lc.instructor_id = u.id AND NOT EXISTS (
         SELECT 1 FROM class_teachers former
         WHERE former.live_class_id = lc.id AND former.teacher_id = u.id
       )) OR EXISTS (
         SELECT 1 FROM class_teachers ct
         WHERE ct.live_class_id = lc.id AND ct.teacher_id = u.id AND ct.status = 'active'
       ))`,
    [classId, teacherId],
  );
  return result.rows.length > 0;
};

const canManageClassCurriculum = async (client, classId, user) => {
  if (user.role === "admin") return true;
  if (user.role !== "creator") return false;
  const result = await client.query(
    `SELECT 1 FROM class_teachers
     WHERE live_class_id = $1 AND teacher_id = $2 AND status = 'active'
       AND can_manage_curriculum = TRUE`,
    [classId, user.id],
  );
  return result.rows.length > 0;
};

const canTeachSessionChapter = async (client, session, user) => {
  if (user.role === "admin") return true;
  if (!session.chapter_id) return false;
  const assigned = await client.query(
    `SELECT 1 FROM class_chapters
     WHERE id = $1 AND live_class_id = $2 AND assigned_teacher_id = $3`,
    [session.chapter_id, session.live_class_id, user.id],
  );
  return assigned.rows.length > 0;
};

// GET /api/live-classes — only classes visible to the current role.
router.get("/", protectRoute, requireManagedLearner, async (req, res) => {
  try {
    const visibility = classListVisibility(req.user);
    const classTitleSelect = "lc.title AS title";
    const classStatusVisibility = "lc.status = 'active'";
    const result = await query(
      `SELECT lc.id, ${classTitleSelect}, lc.course_id, lc.instructor_id, lc.description,
              lc.max_students, lc.status, lc.created_at, lc.updated_at,
              lc.teacher_display_name, lc.cover_image_url,
              COALESCE(c.title, c.name) AS course_title,
              COUNT(ce.id) FILTER (WHERE ce.status = 'active' AND ce.learning_mode = 'live' AND ce.is_internal_test = FALSE)::int AS enrolled_count
       FROM live_classes lc
       LEFT JOIN courses c ON c.id = lc.course_id
       LEFT JOIN class_enrollments ce ON ce.live_class_id = lc.id
       WHERE ${classStatusVisibility}
         AND (${req.user.role === 'admin' || req.user.role === 'creator' ? 'TRUE' : `(lc.course_id IS NULL OR COALESCE(c.is_published, false) = true OR EXISTS (SELECT 1 FROM class_enrollments ce_vis WHERE ce_vis.live_class_id = lc.id AND ce_vis.user_id = $1 AND ce_vis.status = 'active' AND ce_vis.learning_mode = 'live'))`})
         AND ${visibility.clause}
       GROUP BY lc.id, c.title, c.name, lc.teacher_display_name, lc.cover_image_url
       ORDER BY lc.created_at DESC`,
      visibility.params,
    );

    return res.json({ success: true, data: result.rows.map(safeClass) });
  } catch (error) {
    console.error("Error fetching live classes:", error);
    return internalError(res, "Lỗi khi lấy danh sách lớp học trực tuyến");
  }
});

// POST /api/live-classes — create a class container owned by the teacher/admin.
router.post("/", protectRoute, requireRole("admin"), async (req, res) => {
  try {
    const { title, courseId, description, maxStudents } = req.body;
    const parsedCourseId = courseId === undefined || courseId === null || courseId === ""
      ? null
      : parsePositiveId(courseId);
    if (courseId !== undefined && courseId !== null && courseId !== "" && !parsedCourseId) {
      return validationError(res, "courseId không hợp lệ");
    }
    if (typeof title !== "string" || !title.trim() || title.trim().length > 255) {
      return validationError(res, "title không hợp lệ");
    }

    const parsedMaxStudents = maxStudents === undefined ? 30 : Number(maxStudents);
    if (!Number.isInteger(parsedMaxStudents) || parsedMaxStudents < 1 || parsedMaxStudents > 1000) {
      return validationError(res, "maxStudents phải là số nguyên từ 1 đến 1000");
    }
    if (description !== undefined && (typeof description !== "string" || description.length > 5000)) {
      return validationError(res, "description không hợp lệ");
    }

    if (parsedCourseId) {
      const courseResult = await query(
        "SELECT author_id FROM courses WHERE id = $1",
        [parsedCourseId],
      );
      if (courseResult.rows.length === 0) return notFound(res, "Không tìm thấy khóa học");
      if (req.user.role !== "admin" && String(courseResult.rows[0].author_id) !== String(req.user.id)) {
        return forbidden(res, "Bạn không có quyền mở lớp cho khóa học này");
      }
    }

    const result = await query(
      `INSERT INTO live_classes (title, course_id, instructor_id, description, max_students)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id, title, course_id, instructor_id, description, max_students, status, created_at, updated_at`,
      [title.trim(), parsedCourseId, req.user.id, description?.trim() || "", parsedMaxStudents],
    );

    return res.status(201).json({
      success: true,
      data: result.rows[0],
      message: "Tạo lớp học trực tuyến thành công",
    });
  } catch (error) {
    console.error("Error creating live class:", error);
    return internalError(res, "Lỗi khi tạo lớp học trực tuyến");
  }
});

// PATCH /api/live-classes/:classId — owner/admin may close or rename a class.
router.patch("/:classId", protectRoute, requireRole("admin"), async (req, res) => {
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");
    const liveClass = await getClassById(classId);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học trực tuyến");
    if (!(await canManageClass(liveClass, req.user))) return forbidden(res, "Bạn không có quyền sửa lớp này");
    if (liveClass.management_class_source_id && liveClass.management_approval_status !== "approved") {
      return res.status(409).json({ success: false, errorCode: "CLASS_APPROVAL_REQUIRED", message: "Lớp từ hệ thống quản lý cần được quản trị viên duyệt trước khi chỉnh sửa." });
    }

    const body = req.body || {};
    const title = body.title === undefined ? liveClass.title : body.title;
    const description = body.description === undefined ? liveClass.description : body.description;
    const maxStudents = body.maxStudents === undefined ? liveClass.max_students : Number(body.maxStudents);
    const status = body.status === undefined ? liveClass.status : body.status;
    if (typeof title !== "string" || !title.trim() || title.trim().length > 255) return validationError(res, "title không hợp lệ");
    if (typeof description !== "string" || description.length > 5000) return validationError(res, "description không hợp lệ");
    if (!Number.isInteger(maxStudents) || maxStudents < 1 || maxStudents > 1000) return validationError(res, "maxStudents không hợp lệ");
    if (!["active", "completed", "cancelled"].includes(status)) return validationError(res, "status không hợp lệ");

    const result = await query(
      `UPDATE live_classes
       SET title = $1, description = $2, max_students = $3, status = $4
       WHERE id = $5
       RETURNING id, title, course_id, instructor_id, description, max_students, status, created_at, updated_at`,
      [title.trim(), description, maxStudents, status, classId],
    );
    return res.json({ success: true, data: result.rows[0] });
  } catch (error) {
    console.error("Error updating live class:", error);
    return internalError(res, "Lỗi khi cập nhật lớp học trực tuyến");
  }
});

// GET /api/live-classes/my-schedule — no meeting URL or passcode is returned here.
router.get("/my-schedule", protectRoute, requireManagedLearner, async (req, res) => {
  try {
    const courseId = req.query.courseId === undefined ? null : parsePositiveId(req.query.courseId);
    if (req.query.courseId !== undefined && !courseId) return validationError(res, "courseId không hợp lệ");
    const classId = req.query.classId === undefined ? null : parsePositiveId(req.query.classId);
    if (req.query.classId !== undefined && !classId) return validationError(res, "classId không hợp lệ");
    if (classId && !courseId) return validationError(res, "classId cần đi kèm courseId");
    const from = req.query.from === undefined ? null : parseDateTime(req.query.from);
    const to = req.query.to === undefined ? null : parseDateTime(req.query.to);
    if ((req.query.from !== undefined && !from) || (req.query.to !== undefined && !to)) {
      return validationError(res, "from/to phải là thời gian ISO hợp lệ");
    }
    if (from && to && (to <= from || to.getTime() - from.getTime() > 366 * 24 * 60 * 60 * 1000)) {
      return validationError(res, "Khoảng lịch phải lớn hơn 0 và không quá 366 ngày");
    }
    const visibility = sessionVisibility(req.user);
    const params = [...visibility.params];
    const courseScope = courseId ? `AND lc.course_id = $${params.length + 1}` : "";
    if (courseId) params.push(courseId);
    const classScope = classId ? `AND lc.id = $${params.length + 1}` : "";
    if (classId) params.push(classId);
    const fromScope = from ? `AND cs.start_time >= $${params.length + 1}` : "";
    if (from) params.push(from);
    const toScope = to ? `AND cs.start_time < $${params.length + 1}` : "";
    if (to) params.push(to);
    const result = await query(
      `SELECT cs.id, cs.live_class_id, cs.schedule_id, cs.title, cs.start_time, cs.end_time, cs.status,
              cs.original_start_at, cs.original_end_at, cs.change_reason, cs.changed_at,
              cs.course_section_id, course_section.title AS course_section_title,
              cs.lesson_id, COALESCE(lesson.title, lesson.name) AS lesson_title,
              lc.title AS class_title, lc.course_id, lc.instructor_id, lc.max_students,
              COALESCE(c.title, c.name) AS course_title,
              COUNT(ce2.id) FILTER (WHERE ce2.status = 'active' AND ce2.is_internal_test = FALSE)::int AS enrolled_count,
              cs.meet_url, cs.management_session_source_id,
              EXISTS (
                SELECT 1 FROM class_schedules managed_schedule
                WHERE managed_schedule.id = cs.schedule_id
                  AND managed_schedule.management_schedule_source_id IS NOT NULL
              ) AS management_schedule_owner_id
       FROM class_sessions cs
       JOIN live_classes lc ON cs.live_class_id = lc.id
       LEFT JOIN courses c ON c.id = lc.course_id
       LEFT JOIN sections course_section ON course_section.id = cs.course_section_id
       LEFT JOIN lessons lesson ON lesson.id = cs.lesson_id
       LEFT JOIN class_enrollments ce2 ON ce2.live_class_id = lc.id AND ce2.learning_mode = 'live'
       WHERE lc.status = 'active'
         AND cs.status <> 'cancelled'
         AND (${req.user.role === 'admin' || req.user.role === 'creator' ? 'TRUE' : `(lc.course_id IS NULL OR COALESCE(c.is_published, false) = true OR EXISTS (SELECT 1 FROM class_enrollments ce_vis WHERE ce_vis.live_class_id = lc.id AND ce_vis.user_id = $1 AND ce_vis.status = 'active' AND ce_vis.learning_mode = 'live'))`})
         AND ${visibility.clause}
         ${courseScope}
         ${classScope}
         ${fromScope}
         ${toScope}
       GROUP BY cs.id, lc.id, c.title, c.name, course_section.title, lesson.title, lesson.name
       ORDER BY cs.start_time ASC`,
      params,
    );

    const now = Date.now();
    const upcoming = result.rows.filter((session) => {
      const start = new Date(session.start_time).getTime();
      return start >= now && start <= now + 24 * 60 * 60 * 1000;
    });
    if (upcoming.length > 0) await notifyUpcomingSessions(upcoming);

    res.set("Cache-Control", "no-store, private, max-age=0");
    return res.json({
      success: true,
      data: result.rows.map(safeSession),
    });
  } catch (error) {
    console.error("Error fetching my live schedule:", error);
    return internalError(res, "Lỗi khi lấy lịch học trực tuyến");
  }
});

// POST /api/live-classes/:classId/join — a student may join only a published course class.
router.post("/:classId/join", protectRoute, requireRole("user"), requireActiveStudentLmsAccess, async (req, res) => {
  const classId = parsePositiveId(req.params.classId);
  if (!classId) return validationError(res, "classId không hợp lệ");

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const classResult = await client.query(
      `SELECT id, course_id, max_students, status
       FROM live_classes WHERE id = $1 FOR UPDATE`,
      [classId],
    );
    const liveClass = classResult.rows[0];
    if (!liveClass || liveClass.status !== "active") {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy lớp học trực tuyến đang hoạt động");
    }
    if (!liveClass.course_id) {
      await client.query("ROLLBACK");
      return forbidden(res, "Lớp này chỉ nhận học viên do giáo viên hoặc admin thêm vào");
    }

    const courseResult = await client.query(
      "SELECT is_published FROM courses WHERE id = $1",
      [liveClass.course_id],
    );
    if (!courseResult.rows[0]?.is_published) {
      await client.query("ROLLBACK");
      return forbidden(res, "Khóa học chưa được mở");
    }

    const accessGrant = await client.query(
      `SELECT 1 FROM lms_access_grants
       WHERE user_id = $1 AND course_id = $2 AND access_status = 'active'
         AND valid_from <= NOW() AND (valid_until IS NULL OR valid_until > NOW())`,
      [req.user.id, liveClass.course_id],
    );
    if (!accessGrant.rows.length) {
      await client.query("ROLLBACK");
      return forbidden(res, "Bạn chưa được cấp quyền học khóa học của lớp này");
    }

    const existing = await client.query(
      `SELECT id, status FROM class_enrollments
       WHERE live_class_id = $1 AND user_id = $2
       FOR UPDATE`,
      [classId, req.user.id],
    );
    if (existing.rows[0]?.status === "active") {
      await client.query("COMMIT");
      return res.json({ success: true, data: { classId, isEnrolled: true } });
    }

    const countResult = await client.query(
      `SELECT COUNT(*)::int AS count FROM class_enrollments
       WHERE live_class_id = $1 AND status = 'active' AND is_internal_test = FALSE
         AND learning_mode = 'live'`,
      [classId],
    );
    if (countResult.rows[0].count >= liveClass.max_students) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Lớp học đã đủ số lượng", errorCode: "CAPACITY_REACHED" });
    }

    if (existing.rows[0]) {
      await client.query(
        "UPDATE class_enrollments SET status = 'active', enrolled_at = NOW() WHERE id = $1",
        [existing.rows[0].id],
      );
    } else {
      await client.query(
        `INSERT INTO class_enrollments (user_id, live_class_id, status)
         VALUES ($1, $2, 'active')`,
        [req.user.id, classId],
      );
    }
    await client.query("COMMIT");
    return res.status(201).json({ success: true, data: { classId, isEnrolled: true } });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Error joining live class:", error);
    return internalError(res, "Lỗi khi tham gia lớp học trực tuyến");
  } finally {
    client.release();
  }
});

// GET /api/live-classes/:classId/enrollments — teacher/admin roster.
router.get("/:classId/enrollments", protectRoute, requireTeacher, requirePermission("lms.student.view"), async (req, res) => {
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");
    const liveClass = await getClassById(classId);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học trực tuyến");
    if (!(await canManageClass(liveClass, req.user))) return forbidden(res, "Bạn không có quyền xem danh sách lớp này");

    const result = await query(
      `SELECT u.id, u.username, u.email, u.avatar_url,
              ce.status AS enrollment_status, ce.enrolled_at, ce.is_internal_test, ce.learning_mode,
              COUNT(DISTINCT cs.id) FILTER (WHERE cs.status <> 'cancelled' AND ce.learning_mode = 'live')::int AS total_sessions,
              COUNT(DISTINCT ca.session_id) FILTER (WHERE ca.status = 'present')::int AS present_sessions
       FROM class_enrollments ce
       JOIN users u ON u.id = ce.user_id
       LEFT JOIN class_sessions cs ON cs.live_class_id = ce.live_class_id
       LEFT JOIN class_attendance ca ON ca.user_id = ce.user_id AND ca.session_id = cs.id
       WHERE ce.live_class_id = $1 AND ce.status = 'active' AND ce.learning_mode = 'live'
         AND ($2::boolean OR NOT ce.is_internal_test)
       GROUP BY u.id, ce.status, ce.enrolled_at, ce.is_internal_test, ce.learning_mode
       ORDER BY LOWER(COALESCE(u.username, u.email)) ASC`,
      [classId, req.user.role === 'admin'],
    );

    return res.json({ success: true, data: result.rows.map((row) => ({
      ...row,
      attendance_rate: Number(row.total_sessions) > 0
        ? Math.round((Number(row.present_sessions) / Number(row.total_sessions)) * 100)
        : 0,
      attendance_applicable: true,
    })) });
  } catch (error) {
    console.error("Error fetching live class roster:", error);
    return internalError(res, "Lỗi khi lấy danh sách học viên");
  }
});

// POST /api/live-classes/:classId/enrollments — teacher/admin can add a student.
router.post("/:classId/enrollments", protectRoute, requireRole("admin"), async (req, res) => {
  const classId = parsePositiveId(req.params.classId);
  const userId = parsePositiveId(req.body?.userId);
  const learningMode = String(req.body?.learningMode || "live").trim().toLowerCase();
  if (!classId || !userId) return validationError(res, "classId hoặc userId không hợp lệ");
  if (!["live", "recording"].includes(learningMode)) return validationError(res, "learningMode không hợp lệ");

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const classResult = await client.query(
      "SELECT id, course_id, instructor_id, max_students, status FROM live_classes WHERE id = $1 FOR UPDATE",
      [classId],
    );
    const liveClass = classResult.rows[0];
    if (!liveClass) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy lớp học trực tuyến");
    }
    if (!(await canManageClass(liveClass, req.user))) {
      await client.query("ROLLBACK");
      return forbidden(res, "Bạn không có quyền quản lý lớp này");
    }
    if (liveClass.status !== "active") {
      await client.query("ROLLBACK");
      return validationError(res, "Không thể thêm học viên vào lớp đã đóng");
    }
    if (!liveClass.course_id) {
      await client.query("ROLLBACK");
      return validationError(res, "Cần gắn lớp với khóa học trước khi thêm học viên");
    }

    const userResult = await client.query(
      "SELECT id, role, is_locked, is_management_managed, lms_account_status FROM users WHERE id = $1 FOR UPDATE",
      [userId],
    );
    if (!userResult.rows[0]) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy học viên");
    }
    if (userResult.rows[0].role !== "user") {
      await client.query("ROLLBACK");
      return validationError(res, "Chỉ tài khoản học viên mới được thêm vào lớp");
    }
    if (userResult.rows[0].is_locked) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, message: "Không thể ghi danh tài khoản đang bị khóa", errorCode: "STUDENT_ACCOUNT_LOCKED" });
    }

    const existing = await client.query(
      "SELECT id, status, learning_mode FROM class_enrollments WHERE user_id = $1 AND live_class_id = $2 FOR UPDATE",
      [userId, classId],
    );
    const alreadyActive = existing.rows[0]?.status === "active";
    const needsLiveSeat = learningMode === "live"
      && (!alreadyActive || existing.rows[0]?.learning_mode !== "live");
    let enrollmentId = existing.rows[0]?.id || null;
    if (needsLiveSeat) {
      const countResult = await client.query(
        `SELECT COUNT(*)::int AS count FROM class_enrollments
         WHERE live_class_id = $1 AND status = 'active' AND is_internal_test = FALSE
           AND learning_mode = 'live'`,
        [classId],
      );
      if (countResult.rows[0].count >= liveClass.max_students) {
        await client.query("ROLLBACK");
        return res.status(409).json({ success: false, message: "Lớp học đã đủ số lượng", errorCode: "CAPACITY_REACHED" });
      }

    }

    if (!alreadyActive) {
      if (existing.rows[0]) {
        const restored = await client.query(
          `UPDATE class_enrollments
           SET status = 'active', enrolled_at = NOW(), ended_at = NULL, learning_mode = $2
           WHERE id = $1 RETURNING id`,
          [existing.rows[0].id, learningMode],
        );
        enrollmentId = restored.rows[0].id;
      } else {
        const inserted = await client.query(
          `INSERT INTO class_enrollments (user_id, live_class_id, status, learning_mode)
           VALUES ($1, $2, 'active', $3) RETURNING id`,
          [userId, classId, learningMode],
        );
        enrollmentId = inserted.rows[0].id;
      }
    } else if (existing.rows[0].learning_mode !== learningMode) {
      await client.query("UPDATE class_enrollments SET learning_mode = $2 WHERE id = $1", [enrollmentId, learningMode]);
    }

    // Admin enrollment is an explicit LMS access override. Keep the course and
    // class projections in sync so the learner does not receive a 403 after a
    // successful roster operation.
    await client.query(
      `UPDATE users
       SET is_management_managed = TRUE, lms_account_status = 'active', updated_at = NOW()
       WHERE id = $1`,
      [userId],
    );
    await client.query(
      `INSERT INTO lms_access_grants
         (user_id, course_id, access_status, reason, valid_from, source_updated_at)
       VALUES ($1, $2, 'active', 'ADMIN_CLASS_ENROLLMENT', NOW(), NOW())
       ON CONFLICT (user_id, course_id) DO UPDATE SET
         access_status = 'active', valid_until = NULL, revoked_at = NULL,
         reason = CASE WHEN lms_access_grants.access_status = 'active'
                            AND lms_access_grants.valid_from <= NOW()
                            AND (lms_access_grants.valid_until IS NULL OR lms_access_grants.valid_until > NOW())
                       THEN lms_access_grants.reason ELSE EXCLUDED.reason END,
         source_updated_at = NOW()`,
      [userId, liveClass.course_id],
    );
    await client.query(
      `INSERT INTO enrollments (user_id, course_id, status)
       VALUES ($1, $2, 'active')
       ON CONFLICT (user_id, course_id) DO UPDATE SET status = 'active'`,
      [userId, liveClass.course_id],
    );
    await recordAuditEvent({
      db: client,
      actorId: req.user.id,
      action: "class.enrollment.added",
      entityType: "class_enrollment",
      entityId: enrollmentId,
      afterState: { classId, userId, courseId: Number(liveClass.course_id), status: "active", learningMode },
      metadata: { ip: req.ip, accessSource: "admin_override" },
    });
    await client.query("COMMIT");
    if (!alreadyActive || existing.rows[0]?.learning_mode !== learningMode) {
      notifyCourseAccessGranted({
        userId,
        courseId: Number(liveClass.course_id),
        liveClassId: Number(classId),
        learningMode,
        grantSource: "admin_direct",
      }).catch((notifyError) => {
        console.error("[ADMIN CLASS ENROLLMENT EMAIL WARNING]", notifyError?.message || notifyError);
      });
    }
    return res.status(alreadyActive ? 200 : 201).json({ success: true, data: { userId, classId, isEnrolled: true, learningMode } });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Error enrolling student in live class:", error);
    return internalError(res, "Lỗi khi thêm học viên vào lớp");
  } finally {
    client.release();
  }
});

router.delete("/:classId/enrollments/:userId", protectRoute, requireRole("admin"), async (req, res) => {
  const client = await getClient();
  try {
    const classId = parsePositiveId(req.params.classId);
    const userId = parsePositiveId(req.params.userId);
    if (!classId || !userId) return validationError(res, "classId hoặc userId không hợp lệ");
    await client.query("BEGIN");
    const liveClass = (await client.query(
      "SELECT id, course_id, instructor_id FROM live_classes WHERE id = $1 FOR UPDATE",
      [classId],
    )).rows[0];
    if (!liveClass) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy lớp học trực tuyến");
    }
    if (!(await canManageClass(liveClass, req.user))) {
      await client.query("ROLLBACK");
      return forbidden(res, "Bạn không có quyền quản lý lớp này");
    }
    const removed = await client.query(
      `UPDATE class_enrollments SET status = 'removed', ended_at = COALESCE(ended_at, NOW())
       WHERE live_class_id = $1 AND user_id = $2 AND status = 'active'
       RETURNING id`,
      [classId, userId],
    );

    if (removed.rowCount && liveClass.course_id) {
      const otherClass = await client.query(
        `SELECT 1
         FROM class_enrollments ce
         JOIN live_classes lc ON lc.id = ce.live_class_id
         WHERE ce.user_id = $1 AND lc.course_id = $2 AND ce.status = 'active'
         LIMIT 1`,
        [userId, liveClass.course_id],
      );
      if (!otherClass.rows.length) {
        const revokedGrant = await client.query(
          `UPDATE lms_access_grants
           SET access_status = 'revoked', revoked_at = NOW(), source_updated_at = NOW()
           WHERE user_id = $1 AND course_id = $2 AND access_status = 'active'
             AND reason = 'ADMIN_CLASS_ENROLLMENT'`,
          [userId, liveClass.course_id],
        );
        if (revokedGrant.rowCount) {
          await client.query(
            "UPDATE enrollments SET status = 'revoked' WHERE user_id = $1 AND course_id = $2 AND status = 'active'",
            [userId, liveClass.course_id],
          );
          await client.query(
            `UPDATE users
             SET lms_account_status = CASE
               WHEN EXISTS (
                 SELECT 1 FROM lms_access_grants active_grant
                 WHERE active_grant.user_id = users.id AND active_grant.access_status = 'active'
                   AND active_grant.valid_from <= NOW()
                   AND (active_grant.valid_until IS NULL OR active_grant.valid_until > NOW())
               ) THEN 'active'
               WHEN EXISTS (
                 SELECT 1 FROM lms_access_grants suspended_grant
                 WHERE suspended_grant.user_id = users.id AND suspended_grant.access_status = 'suspended'
               ) THEN 'suspended'
               ELSE 'revoked'
             END,
             updated_at = NOW()
             WHERE id = $1 AND role = 'user'`,
            [userId],
          );
        }
      }
    }
    if (removed.rows.length) {
      await recordAuditEvent({
        db: client,
        actorId: req.user.id,
        action: "class.enrollment.removed",
        entityType: "class_enrollment",
        entityId: removed.rows[0].id,
        afterState: { classId, userId, courseId: liveClass.course_id ? Number(liveClass.course_id) : null, status: "removed" },
        metadata: { ip: req.ip },
      });
    }
    await client.query("COMMIT");
    return res.json({ success: true, data: { classId, userId, isEnrolled: false } });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Error removing live class enrollment:", error);
    return internalError(res, "Lỗi khi xóa học viên khỏi lớp");
  } finally {
    client.release();
  }
});

// Weekly recurring schedule CRUD. Times are stored as TIME; session timestamps are UTC TIMESTAMPTZ.
router.get("/:classId/schedules", protectRoute, requireManagedLearner, async (req, res) => {
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");
    const liveClass = await getClassById(classId);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học trực tuyến");
    if (!(await canViewClass(liveClass, req.user))) return forbidden(res, "Bạn không có quyền xem lịch lớp này");
    if (req.user.role === "user") {
      const enrollment = await query(
        `SELECT learning_mode FROM class_enrollments
         WHERE live_class_id = $1 AND user_id = $2 AND status = 'active'`,
        [classId, req.user.id],
      );
      if (enrollment.rows[0]?.learning_mode === "recording") {
        return res.status(403).json({
          success: false,
          message: "Học viên Record không sử dụng lịch học trực tuyến",
          errorCode: "RECORDING_ONLY",
        });
      }
    }
    const result = await query(
      `SELECT id, live_class_id, title, day_of_week, start_time, end_time,
              timezone, start_date, end_date, status, version,
              management_schedule_source_id, created_at, updated_at
       FROM class_schedules WHERE live_class_id = $1 AND status = 'active'
       ORDER BY day_of_week ASC, start_time ASC, id ASC`,
      [classId],
    );
    return res.json({ success: true, data: result.rows });
  } catch (error) {
    console.error("Error fetching class schedules:", error);
    return internalError(res, "Lỗi khi lấy lịch định kỳ");
  }
});

// A fixed recurring schedule defines the course timetable. Only administrators
// can create, edit or archive it; teachers can add one-off supplemental lessons.
router.post("/:classId/schedules", protectRoute, requireRole("admin"), requirePermission("lms.schedule.manage"), async (req, res) => {
  let client;
  try {
    const classId = parsePositiveId(req.params.classId);
    const scheduleInput = parseScheduleSeriesInput(req.body);
    if (!classId) return validationError(res, "classId không hợp lệ");
    if (scheduleInput.errors.length > 0) return validationError(res, scheduleInput.errors.join("; "));
    const liveClass = await getClassById(classId);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học trực tuyến");
    const courseBindingError = requireCourseBoundClass(res, liveClass);
    if (courseBindingError) return courseBindingError;

    client = await getClient();
    await client.query("BEGIN");
    const result = await client.query(
      `INSERT INTO class_schedules (
         live_class_id, title, day_of_week, start_time, end_time,
         timezone, start_date, end_date, created_by, updated_by
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $9)
       RETURNING id, live_class_id, title, day_of_week, start_time, end_time,
                 timezone, start_date, end_date, status, version, created_at, updated_at`,
      [
        classId,
        scheduleInput.title || `${liveClass.title} — Lịch học định kỳ`,
        scheduleInput.dayOfWeek,
        scheduleInput.startTime,
        scheduleInput.endTime,
        scheduleInput.timezone,
        scheduleInput.startDate,
        scheduleInput.endDate,
        req.user.id,
      ],
    );
    const schedule = result.rows[0];
    const materializedSessions = await materializeScheduleSessions(client, schedule, liveClass);
    await enqueueManagementCalendarEvents(client, {
      liveClass,
      schedule,
      scheduleEventType: "lms.schedule.upserted",
      createdOrUpdatedSessions: materializedSessions,
    });
    await client.query("COMMIT");
    return res.status(201).json({
      success: true,
      data: {
        ...schedule,
        materializedSessions: materializedSessions.map(safeSession),
      },
      message: `Đã tạo lịch cố định và ${materializedSessions.length} buổi học`,
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Error creating class schedule:", error);
    return internalError(res, "Lỗi khi tạo lịch định kỳ");
  } finally {
    client?.release();
  }
});

router.patch("/:classId/schedules/:scheduleId", protectRoute, requireRole("admin"), requirePermission("lms.schedule.manage"), async (req, res) => {
  let client;
  try {
    const classId = parsePositiveId(req.params.classId);
    const scheduleId = parsePositiveId(req.params.scheduleId);
    if (!classId || !scheduleId) return validationError(res, "classId hoặc scheduleId không hợp lệ");

    const liveClass = await getClassById(classId);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học trực tuyến");
    const courseBindingError = requireCourseBoundClass(res, liveClass);
    if (courseBindingError) return courseBindingError;

    const body = req.body || {};
    const expectedVersion = body.version === undefined ? null : Number(body.version);
    if (expectedVersion !== null && (!Number.isInteger(expectedVersion) || expectedVersion < 1)) {
      return validationError(res, "version không hợp lệ");
    }
    if (body.changeReason !== undefined && body.changeReason !== null
      && (typeof body.changeReason !== "string" || body.changeReason.trim().length > 2000)) {
      return validationError(res, "changeReason không hợp lệ");
    }

    client = await getClient();
    await client.query("BEGIN");
    const currentResult = await client.query(
      `SELECT id, live_class_id, title, day_of_week, start_time, end_time,
              timezone, start_date, end_date, status, version, management_schedule_source_id
       FROM class_schedules
       WHERE id = $1 AND live_class_id = $2 AND status = 'active'
       FOR UPDATE`,
      [scheduleId, classId],
    );
    const current = currentResult.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy lịch định kỳ");
    }
    if (current.management_schedule_source_id) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, errorCode: "MANAGEMENT_OWNED_SCHEDULE", message: "Lịch này được quản lý từ hệ thống nội bộ. Vui lòng sửa lịch tại đó." });
    }
    if (expectedVersion !== null && expectedVersion !== current.version) {
      await client.query("ROLLBACK");
      return res.status(409).json({
        success: false,
        message: "Lịch đã được người khác cập nhật. Vui lòng tải lại trước khi lưu.",
        errorCode: "SCHEDULE_VERSION_CONFLICT",
      });
    }

    const scheduleInput = parseScheduleSeriesInput({
      dayOfWeek: body.dayOfWeek === undefined ? current.day_of_week : body.dayOfWeek,
      startTime: body.startTime === undefined ? current.start_time : body.startTime,
      endTime: body.endTime === undefined ? current.end_time : body.endTime,
      timezone: body.timezone === undefined ? current.timezone : body.timezone,
      startDate: body.startDate === undefined ? current.start_date : body.startDate,
      endDate: body.endDate === undefined ? current.end_date : body.endDate,
      title: body.title === undefined ? current.title : body.title,
    });
    if (scheduleInput.errors.length > 0) {
      await client.query("ROLLBACK");
      return validationError(res, scheduleInput.errors.join("; "));
    }

    const nextTitle = scheduleInput.title || `${liveClass.title} — Lịch học định kỳ`;
    const patternChanged = Number(current.day_of_week) !== scheduleInput.dayOfWeek
      || current.start_time !== scheduleInput.startTime
      || current.end_time !== scheduleInput.endTime
      || current.timezone !== scheduleInput.timezone
      || String(current.start_date).slice(0, 10) !== scheduleInput.startDate
      || String(current.end_date).slice(0, 10) !== scheduleInput.endDate;
    const titleChanged = current.title !== nextTitle;
    const updateResult = await client.query(
      `UPDATE class_schedules
       SET title = $1, day_of_week = $2, start_time = $3, end_time = $4,
           timezone = $5, start_date = $6, end_date = $7, updated_by = $8,
           version = version + 1
       WHERE id = $9
       RETURNING id, live_class_id, title, day_of_week, start_time, end_time,
                 timezone, start_date, end_date, status, version, created_at, updated_at`,
      [
        nextTitle, scheduleInput.dayOfWeek, scheduleInput.startTime, scheduleInput.endTime,
        scheduleInput.timezone, scheduleInput.startDate, scheduleInput.endDate, req.user.id, scheduleId,
      ],
    );
    const schedule = updateResult.rows[0];
    const changeReason = body.changeReason?.trim() || "Điều chỉnh lịch học định kỳ";
    let cancelledSessions = [];
    let materializedSessions = [];
    let updatedTitleSessions = [];
    if (patternChanged) {
      const cancelledResult = await client.query(
        `UPDATE class_sessions cs
         SET status = 'cancelled', change_reason = $1, changed_by = $2,
             changed_at = NOW(), version = version + 1
         WHERE cs.schedule_id = $3
           AND cs.start_time >= NOW()
           AND cs.status = 'scheduled'
           AND NOT EXISTS (
             SELECT 1 FROM class_attendance ca WHERE ca.session_id = cs.id
           )
         RETURNING cs.id, cs.live_class_id, cs.schedule_id, cs.title, cs.start_time, cs.end_time,
                   cs.status, cs.meet_url, cs.change_reason, cs.version`,
        [changeReason, req.user.id, scheduleId],
      );
      cancelledSessions = cancelledResult.rows;
      materializedSessions = await materializeScheduleSessions(client, schedule, liveClass);
    } else if (titleChanged) {
      const titleUpdateResult = await client.query(
        `UPDATE class_sessions
         SET title = $1, version = version + 1
         WHERE schedule_id = $2 AND start_time >= NOW() AND status = 'scheduled'
         RETURNING id, live_class_id, schedule_id, title, start_time, end_time, status,
                   meet_url, change_reason, version`,
        [nextTitle, scheduleId],
      );
      updatedTitleSessions = titleUpdateResult.rows;
    }

    if (patternChanged || titleChanged) {
      await client.query(
        `INSERT INTO class_session_change_logs (
           schedule_id, scope, before_state, after_state, reason, actor_id
         )
         VALUES ($1, 'all_future', $2::jsonb, $3::jsonb, $4, $5)`,
        [
          scheduleId,
          JSON.stringify({
            title: current.title, dayOfWeek: current.day_of_week, startTime: current.start_time,
            endTime: current.end_time, timezone: current.timezone,
            startDate: current.start_date, endDate: current.end_date,
          }),
          JSON.stringify({
            title: schedule.title, dayOfWeek: schedule.day_of_week, startTime: schedule.start_time,
            endTime: schedule.end_time, timezone: schedule.timezone,
            startDate: schedule.start_date, endDate: schedule.end_date,
          }),
          changeReason,
          req.user.id,
        ],
      );
    }
    await enqueueManagementCalendarEvents(client, {
      liveClass,
      schedule,
      scheduleEventType: "lms.schedule.upserted",
      createdOrUpdatedSessions: [...materializedSessions, ...updatedTitleSessions],
      cancelledSessions,
    });
    await client.query("COMMIT");
    return res.json({
      success: true,
      data: {
        ...schedule,
        cancelledSessionCount: cancelledSessions.length,
        materializedSessionCount: materializedSessions.length,
      },
      message: patternChanged
        ? `Đã cập nhật lịch và tạo ${materializedSessions.length} buổi học thay thế`
        : "Đã cập nhật lịch định kỳ",
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Error updating class schedule:", error);
    return internalError(res, "Lỗi khi cập nhật lịch định kỳ");
  } finally {
    client?.release();
  }
});

router.delete("/:classId/schedules/:scheduleId", protectRoute, requireRole("admin"), requirePermission("lms.schedule.manage"), async (req, res) => {
  let client;
  try {
    const classId = parsePositiveId(req.params.classId);
    const scheduleId = parsePositiveId(req.params.scheduleId);
    if (!classId || !scheduleId) return validationError(res, "classId hoặc scheduleId không hợp lệ");
    const liveClass = await getClassById(classId);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học trực tuyến");
    const courseBindingError = requireCourseBoundClass(res, liveClass);
    if (courseBindingError) return courseBindingError;
    const reason = req.body?.changeReason === undefined ? "Ngừng lịch học định kỳ" : req.body.changeReason;
    if (typeof reason !== "string" || !reason.trim() || reason.trim().length > 2000) {
      return validationError(res, "changeReason không hợp lệ");
    }

    client = await getClient();
    await client.query("BEGIN");
    const archiveResult = await client.query(
      `UPDATE class_schedules
       SET status = 'archived', updated_by = $1, version = version + 1
       WHERE id = $2 AND live_class_id = $3 AND status = 'active'
       RETURNING id, live_class_id, title, day_of_week, start_time, end_time,
                 timezone, start_date, end_date, status, version, management_schedule_source_id`,
      [req.user.id, scheduleId, classId],
    );
    if (!archiveResult.rows[0]) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy lịch định kỳ");
    }
    if (archiveResult.rows[0].management_schedule_source_id) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, errorCode: "MANAGEMENT_OWNED_SCHEDULE", message: "Lịch này được quản lý từ hệ thống nội bộ. Vui lòng sửa lịch tại đó." });
    }
    const cancelledResult = await client.query(
      `UPDATE class_sessions cs
       SET status = 'cancelled', change_reason = $1, changed_by = $2,
           changed_at = NOW(), version = version + 1
       WHERE cs.schedule_id = $3 AND cs.start_time >= NOW() AND cs.status = 'scheduled'
       RETURNING cs.id, cs.live_class_id, cs.schedule_id, cs.title, cs.start_time, cs.end_time,
                 cs.status, cs.meet_url, cs.change_reason, cs.version`,
      [reason.trim(), req.user.id, scheduleId],
    );
    await client.query(
      `INSERT INTO class_session_change_logs (
         schedule_id, scope, before_state, after_state, reason, actor_id
       )
       VALUES ($1, 'all_future', $2::jsonb, $3::jsonb, $4, $5)`,
      [scheduleId, JSON.stringify({ status: "active" }), JSON.stringify({ status: "archived" }), reason.trim(), req.user.id],
    );
    await enqueueManagementCalendarEvents(client, {
      liveClass,
      schedule: archiveResult.rows[0],
      scheduleEventType: "lms.schedule.archived",
      cancelledSessions: cancelledResult.rows,
    });
    await client.query("COMMIT");
    await safeRecordLiveClassCurriculumMutation({ liveClassId: classId, correlationId: req.get?.("X-Correlation-ID") || null });
    return res.json({ success: true, data: { id: scheduleId, cancelledSessionCount: cancelledResult.rows.length } });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Error deleting class schedule:", error);
    return internalError(res, "Lỗi khi xóa lịch định kỳ");
  } finally {
    client?.release();
  }
});

// Specific session CRUD. Sessions created here have no schedule_id and are
// explicit supplemental lessons for an already course-bound class.
// GET /api/live-classes/:classId/calendar.ics — authenticated full-class export.
// A feed deliberately contains LMS workspace URLs, never meeting-room secrets.
router.get("/:classId/calendar.ics", protectRoute, requireManagedLearner, async (req, res) => {
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");
    const liveClass = await getClassById(classId);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học trực tuyến");
    if (!(await canViewClass(liveClass, req.user))) return forbidden(res, "Bạn không có quyền xuất lịch của lớp này");
    if (req.user.role === "user") {
      const enrollment = await query(
        `SELECT learning_mode
         FROM class_enrollments
         WHERE live_class_id = $1 AND user_id = $2 AND status = 'active'`,
        [classId, req.user.id],
      );
      if (enrollment.rows[0]?.learning_mode === "recording") {
        return res.status(403).json({
          success: false,
          message: "Học viên Record không sử dụng lịch học trực tuyến",
          errorCode: "RECORDING_ONLY",
        });
      }
    }
    const sessions = await query(
      `SELECT id, title, start_time, end_time, status, change_reason
       FROM class_sessions
       WHERE live_class_id = $1 AND status <> 'cancelled'
       ORDER BY start_time ASC`,
      [classId],
    );
    const frontendBase = (process.env.FRONTEND_URL || "").split(",")[0].trim();
    const workspaceBase = liveClass.course_id
      ? `${frontendBase}/lms/courses/${liveClass.course_id}/classes/${classId}`
      : `${frontendBase}/lms/live-schedule`;
    const ics = buildClassCalendarIcs({ classTitle: liveClass.title, sessions: sessions.rows, calendarUrlBase: workspaceBase });
    const filename = `csca-lop-${classId}.ics`;
    res.set({
      "Content-Type": "text/calendar; charset=utf-8",
      "Content-Disposition": `attachment; filename=\"${filename}\"`,
      "Cache-Control": "private, no-store",
    });
    return res.send(ics);
  } catch (error) {
    console.error("Error exporting class calendar:", error.message);
    return internalError(res, "Không thể xuất lịch học");
  }
});

// Chapters are the class syllabus. A learner must have the same enrollment and
// Management entitlement required to open the class itself.
router.get("/:classId/chapters", protectRoute, requireManagedLearner, async (req, res) => {
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");
    const liveClass = await getClassById(classId);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học trực tuyến");
    if (!(await canViewClass(liveClass, req.user))) return forbidden(res, "Bạn không có quyền xem chương của lớp này");

    const [chapters, sessions, teachers] = await Promise.all([
      query(
        `SELECT cc.id, cc.live_class_id, cc.title, cc.description, cc.objectives,
                cc.position, cc.is_system_default, cc.assigned_teacher_id,
                u.username AS assigned_teacher_name,
                cc.created_at, cc.updated_at
         FROM class_chapters cc
         LEFT JOIN users u ON u.id = cc.assigned_teacher_id
         WHERE cc.live_class_id = $1
         ORDER BY cc.position ASC, cc.id ASC`,
        [classId],
      ),
      query(
        `SELECT cs.id, cs.live_class_id, cs.chapter_id, cs.schedule_id, cs.title,
                cs.start_time, cs.end_time, cs.status, cs.original_start_at,
                cs.original_end_at, cs.change_reason, cs.changed_at, cs.meet_url,
                cs.course_section_id, course_section.title AS course_section_title,
                cs.lesson_id, COALESCE(lesson.title, lesson.name) AS lesson_title,
                cs.created_at, cs.updated_at
         FROM class_sessions cs
         LEFT JOIN sections course_section ON course_section.id = cs.course_section_id
         LEFT JOIN lessons lesson ON lesson.id = cs.lesson_id
         WHERE cs.live_class_id = $1 AND cs.status <> 'cancelled'
         ORDER BY cs.start_time ASC, cs.id ASC`,
        [classId],
      ),
      req.user.role === "admin" ? query(
        `SELECT u.id, u.username AS name, u.email
         FROM users u
         JOIN live_classes lc ON lc.id = $1
         WHERE u.role = 'creator' AND (
           lc.instructor_id = u.id OR EXISTS (
             SELECT 1 FROM class_teachers ct
             WHERE ct.live_class_id = lc.id AND ct.teacher_id = u.id AND ct.status = 'active'
           )
         )
         ORDER BY name, u.id`,
        [classId],
      ) : Promise.resolve({ rows: [] }),
    ]);
    const byChapter = new Map();
    for (const session of sessions.rows) {
      const key = String(session.chapter_id);
      if (!byChapter.has(key)) byChapter.set(key, []);
      byChapter.get(key).push(safeSession(session));
    }
    return res.json({
      success: true,
      teachers: teachers.rows,
      canManageCurriculum: await canManageClassCurriculum({ query }, classId, req.user),
      data: chapters.rows.map((chapter) => ({
        ...chapter,
        sessions: byChapter.get(String(chapter.id)) || [],
      })),
    });
  } catch (error) {
    console.error("Error fetching class chapters:", error);
    return internalError(res, "Lỗi khi lấy các chương của lớp học");
  }
});

router.post("/:classId/chapters", protectRoute, requireTeacher, async (req, res) => {
  let client;
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");
    const { errors, values } = validateChapterInput(req.body || {});
    if (errors.length) return validationError(res, errors.join("; "));
    client = await getClient();
    await client.query("BEGIN");
    if (!(await canManageClassCurriculum(client, classId, req.user))) {
      await client.query("ROLLBACK");
      return forbidden(res, "Admin chưa cấp quyền quản lý chương cho bạn ở lớp này");
    }
    const classResult = await client.query(
      "SELECT id, instructor_id FROM live_classes WHERE id = $1 FOR UPDATE",
      [classId],
    );
    if (!classResult.rows.length) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy lớp học trực tuyến");
    }
    if (req.user.role !== "admin" && values.teacherId !== undefined) {
      await client.query("ROLLBACK");
      return forbidden(res, "Chỉ quản trị viên được phân công giáo viên cho chương");
    }
    if (values.teacherId && !(await isClassTeacher(client, classId, values.teacherId))) {
      await client.query("ROLLBACK");
      return validationError(res, "Giáo viên chưa được phân công vào lớp này");
    }
    const position = values.position ?? await nextChapterPosition(client, classId);
    const result = await client.query(
      `INSERT INTO class_chapters (live_class_id, title, description, objectives, position,
         assigned_teacher_id, created_by, updated_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $7)
       RETURNING id, live_class_id, title, description, objectives, position,
                 is_system_default, assigned_teacher_id, created_at, updated_at`,
      [classId, values.title, values.description, values.objectives, position,
        values.teacherId ?? classResult.rows[0].instructor_id ?? null, req.user.id],
    );
    await client.query("COMMIT");
    return res.status(201).json({ success: true, data: { ...result.rows[0], sessions: [] } });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Error creating class chapter:", error);
    return internalError(res, "Lỗi khi tạo chương học");
  } finally {
    client?.release();
  }
});

router.patch("/:classId/chapters/:chapterId", protectRoute, requireTeacher, async (req, res) => {
  let client;
  try {
    const classId = parsePositiveId(req.params.classId);
    const chapterId = parsePositiveId(req.params.chapterId);
    if (!classId || !chapterId) return validationError(res, "classId hoặc chapterId không hợp lệ");
    const { errors, values } = validateChapterInput(req.body || {}, { partial: true });
    if (errors.length) return validationError(res, errors.join("; "));
    if (req.user.role !== "admin" && values.teacherId !== undefined) {
      return forbidden(res, "Chỉ quản trị viên được phân công giáo viên cho chương");
    }
    client = await getClient();
    await client.query("BEGIN");
    const liveClassResult = await client.query(
      "SELECT id, management_class_source_id FROM live_classes WHERE id = $1 FOR UPDATE",
      [classId],
    );
    if (!liveClassResult.rows.length) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy lớp học trực tuyến");
    }
    if (!(await canManageClassCurriculum(client, classId, req.user))) {
      await client.query("ROLLBACK");
      return forbidden(res, "Admin chưa cấp quyền quản lý chương cho bạn ở lớp này");
    }
    const chapter = await client.query(
      `SELECT assigned_teacher_id, is_system_default
       FROM class_chapters WHERE id = $1 AND live_class_id = $2 FOR UPDATE`,
      [chapterId, classId],
    );
    if (!chapter.rows.length) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy chương của lớp này");
    }
    if (values.teacherId && !(await isClassTeacher(client, classId, values.teacherId))) {
      await client.query("ROLLBACK");
      return validationError(res, "Giáo viên chưa được phân công vào lớp này");
    }
    const result = await client.query(
      `UPDATE class_chapters
       SET title = COALESCE($3, title), description = COALESCE($4, description),
           objectives = COALESCE($5, objectives), position = COALESCE($6, position),
           assigned_teacher_id = CASE WHEN $8::boolean THEN $9 ELSE assigned_teacher_id END,
           updated_by = $7, updated_at = NOW()
       WHERE id = $1 AND live_class_id = $2
       RETURNING id, live_class_id, title, description, objectives, position,
                 is_system_default, assigned_teacher_id, created_at, updated_at`,
      [chapterId, classId, values.title ?? null, values.description ?? null,
        values.objectives ?? null, values.position ?? null, req.user.id,
        values.teacherId !== undefined, values.teacherId ?? null],
    );
    let renamedSessions = [];
    if (values.title !== undefined && !chapter.rows[0].is_system_default) {
      const renamed = await client.query(
        `WITH updated AS (
           UPDATE class_sessions
           SET title = $3, version = version + 1, updated_at = NOW()
           WHERE live_class_id = $1 AND chapter_id = $2 AND title IS DISTINCT FROM $3
           RETURNING id, live_class_id, chapter_id, schedule_id, title, start_time, end_time,
                     status, original_start_at, original_end_at, change_reason, changed_at,
                     meet_url, version, management_session_source_id, created_at, updated_at
         )
         SELECT updated.*, recurring_schedule.management_schedule_source_id AS management_schedule_owner_id
         FROM updated
         LEFT JOIN class_schedules recurring_schedule ON recurring_schedule.id = updated.schedule_id`,
        [classId, chapterId, result.rows[0].title],
      );
      renamedSessions = renamed.rows;
      for (const session of renamedSessions) {
        if (!isManagementOwnedSession(session)) {
          await enqueueManagementCalendarDelivery(client, {
            managementClassId: liveClassResult.rows[0].management_class_source_id,
            eventType: "lms.session.upserted",
            lmsSession: session,
            correlationId: `session:${session.id}:v${session.version || 1}`,
          });
        }
      }
    }
    await client.query("COMMIT");
    await safeRecordLiveClassCurriculumMutation({ liveClassId: classId, correlationId: req.get?.("X-Correlation-ID") || null });
    return res.json({ success: true, data: result.rows[0], renamedSessionCount: renamedSessions.length });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Error updating class chapter:", error);
    return internalError(res, "Lỗi khi cập nhật chương học");
  } finally {
    client?.release();
  }
});

router.patch("/sessions/:sessionId/chapter", protectRoute, requireTeacher, async (req, res) => {
  const sessionId = parsePositiveId(req.params.sessionId);
  const chapterId = parsePositiveId(req.body?.chapterId);
  if (!sessionId || !chapterId) return validationError(res, "sessionId hoặc chapterId không hợp lệ");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const sessionResult = await client.query(
      `SELECT cs.id, cs.live_class_id, cs.chapter_id, cs.title, cs.version,
              cs.management_session_source_id,
              recurring_schedule.management_schedule_source_id AS management_schedule_owner_id,
              lc.management_class_source_id
       FROM class_sessions cs
       JOIN live_classes lc ON lc.id = cs.live_class_id
       LEFT JOIN class_schedules recurring_schedule ON recurring_schedule.id = cs.schedule_id
       WHERE cs.id = $1 FOR UPDATE OF cs`,
      [sessionId],
    );
    const session = sessionResult.rows[0];
    if (!session) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy buổi học");
    }
    if (!(await canManageClassCurriculum(client, session.live_class_id, req.user))) {
      await client.query("ROLLBACK");
      return forbidden(res, "Admin chưa cấp quyền quản lý chương cho bạn ở lớp này");
    }
    const chapter = await client.query(
      "SELECT id, title, is_system_default FROM class_chapters WHERE id = $1 AND live_class_id = $2",
      [chapterId, session.live_class_id],
    );
    if (!chapter.rows.length) {
      await client.query("ROLLBACK");
      return validationError(res, "Chương học không thuộc lớp này");
    }
    if (req.body?.expectedVersion !== undefined && Number(req.body.expectedVersion) !== Number(session.version)) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, errorCode: "SESSION_VERSION_CONFLICT", message: "Buổi học đã được sửa ở nơi khác. Hãy tải lại trước khi lưu." });
    }
    const result = await client.query(
      `UPDATE class_sessions
       SET chapter_id = $2, title = $3, version = version + 1, updated_at = NOW()
       WHERE id = $1
       RETURNING id, live_class_id, chapter_id, schedule_id, title, start_time, end_time, status,
                 original_start_at, original_end_at, change_reason, changed_at,
                 meet_url, version, management_session_source_id, created_at, updated_at`,
      [sessionId, chapterId, chapter.rows[0].is_system_default ? session.title : chapter.rows[0].title],
    );
    if (!isManagementOwnedSession(session)) {
      await enqueueManagementCalendarDelivery(client, {
        managementClassId: session.management_class_source_id,
        eventType: "lms.session.upserted",
        lmsSession: result.rows[0],
        correlationId: `session:${result.rows[0].id}:v${result.rows[0].version || 1}`,
      });
    }
    await client.query("COMMIT");
    await safeRecordCurriculumMutation({ unitType: "class_session", unitId: sessionId, correlationId: req.get?.("X-Correlation-ID") || null });
    return res.json({
      success: true,
      data: safeSession({
        ...result.rows[0],
        management_schedule_owner_id: session.management_schedule_owner_id,
      }),
      message: "Đã gắn chương cho buổi học",
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Error assigning session chapter:", error);
    return internalError(res, "Không thể gắn chương cho buổi học");
  } finally {
    client.release();
  }
});

router.get("/:classId/sessions", protectRoute, requireManagedLearner, async (req, res) => {
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");
    const liveClass = await getClassById(classId);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học trực tuyến");
    if (!(await canViewClass(liveClass, req.user))) return forbidden(res, "Bạn không có quyền xem session của lớp này");
    const result = await query(
      `SELECT cs.id, cs.live_class_id, cs.chapter_id, cs.schedule_id, cs.title, cs.start_time, cs.end_time, cs.status, cs.version,
              cs.original_start_at, cs.original_end_at, cs.change_reason, cs.changed_at,
              cs.course_section_id, course_section.title AS course_section_title,
              cs.lesson_id, COALESCE(lesson.title, lesson.name) AS lesson_title,
              cs.meet_url, cs.management_session_source_id,
              recurring_schedule.management_schedule_source_id AS management_schedule_owner_id,
              cs.created_at, cs.updated_at
       FROM class_sessions cs
       LEFT JOIN class_schedules recurring_schedule ON recurring_schedule.id = cs.schedule_id
       LEFT JOIN sections course_section ON course_section.id = cs.course_section_id
       LEFT JOIN lessons lesson ON lesson.id = cs.lesson_id
       WHERE cs.live_class_id = $1 AND cs.status <> 'cancelled'
       ORDER BY cs.start_time ASC`,
      [classId],
    );
    return res.json({ success: true, data: result.rows.map(safeSession) });
  } catch (error) {
    console.error("Error fetching class sessions:", error);
    return internalError(res, "Lỗi khi lấy các buổi học");
  }
});

router.post("/:classId/sessions", protectRoute, requireTeacher, requirePermission("lms.schedule.manage"), async (req, res) => {
  let client;
  try {
    const classId = parsePositiveId(req.params.classId);
    if (!classId) return validationError(res, "classId không hợp lệ");
    const liveClass = await getClassById(classId);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học trực tuyến");
    if (!(await canManageClass(liveClass, req.user))) return forbidden(res, "Bạn không có quyền tạo session cho lớp này");
    const courseBindingError = requireCourseBoundClass(res, liveClass);
    if (courseBindingError) return courseBindingError;

    const { errors, startTime, endTime } = validateSessionInput(req.body || {});
    if (errors.length > 0) return validationError(res, errors.join("; "));
    if (req.body?.status === "cancelled") {
      return validationError(res, "Không thể tạo trực tiếp một buổi đã hủy");
    }
    const sessionKind = parseSessionKind(req.body?.sessionKind);
    if (!sessionKind) return validationError(res, "sessionKind không hợp lệ");
    if (sessionKind === "curriculum_insert") {
      return validationError(res, "Chèn buổi giáo trình chưa hỗ trợ trên LMS; hãy thêm buổi supplemental hoặc thao tác từ InternalManagement");
    }
    const curriculumAction = String(req.body?.curriculumAction || (sessionKind === "curriculum_insert" ? "insert" : "none"))
      .trim().toLowerCase();
    if (!["none", "append", "insert"].includes(curriculumAction)) {
      return validationError(res, "curriculumAction không hợp lệ");
    }
    if (sessionKind === "curriculum_insert" && curriculumAction !== "insert") {
      return validationError(res, "Buổi chèn giáo trình phải dùng curriculumAction=insert");
    }
    if (sessionKind !== "curriculum_insert" && curriculumAction === "insert") {
      return validationError(res, "Chỉ buổi curriculum_insert mới được chèn thêm nội dung giáo trình");
    }
    const replacementForSessionId = req.body?.replacementForSessionId == null
      ? null : parsePositiveId(req.body.replacementForSessionId);
    if (req.body?.replacementForSessionId != null && !replacementForSessionId) {
      return validationError(res, "replacementForSessionId không hợp lệ");
    }
    if (sessionKind === "makeup" && !replacementForSessionId) {
      return validationError(res, "Buổi học bù phải tham chiếu buổi đã hủy");
    }
    if (sessionKind !== "makeup" && replacementForSessionId) {
      return validationError(res, "Chỉ buổi học bù mới được tham chiếu buổi đã hủy");
    }
    const chapterId = req.body?.chapterId === undefined || req.body?.chapterId === null || req.body?.chapterId === ""
      ? null : parsePositiveId(req.body.chapterId);
    if (req.body?.chapterId !== undefined && req.body?.chapterId !== null && req.body?.chapterId !== "" && !chapterId) {
      return validationError(res, "chapterId không hợp lệ");
    }
    if (chapterId && req.body?.newChapter) return validationError(res, "Chỉ chọn một chương hiện có hoặc tạo chương mới");
    let chapterValues;
    if (req.body?.newChapter !== undefined) {
      if (!req.body.newChapter || typeof req.body.newChapter !== "object" || Array.isArray(req.body.newChapter)) {
        return validationError(res, "newChapter không hợp lệ");
      }
      const chapterValidation = validateChapterInput(req.body.newChapter);
      if (chapterValidation.errors.length) return validationError(res, chapterValidation.errors.join("; "));
      chapterValues = chapterValidation.values;
      if (req.user.role !== "admin" && chapterValues.teacherId !== undefined
        && String(chapterValues.teacherId) !== String(req.user.id)) {
        return forbidden(res, "Giáo viên chỉ được tạo chương do mình phụ trách");
      }
      if (!(await canManageClassCurriculum({ query }, classId, req.user))) {
        return forbidden(res, "Admin chưa cấp quyền quản lý chương cho bạn ở lớp này");
      }
    }
    client = await getClient();
    await client.query("BEGIN");
    if (replacementForSessionId) {
      const replacement = await client.query(
        `SELECT id FROM class_sessions
         WHERE id = $1 AND live_class_id = $2 AND status = 'cancelled'
         FOR UPDATE`,
        [replacementForSessionId, classId],
      );
      if (!replacement.rows.length) {
        await client.query("ROLLBACK");
        return validationError(res, "Buổi gốc của buổi học bù chưa được hủy hoặc không thuộc lớp này");
      }
      const existingMakeup = await client.query(
        `SELECT 1 FROM class_sessions
         WHERE replacement_for_session_id = $1 AND status <> 'cancelled'
         LIMIT 1`,
        [replacementForSessionId],
      );
      if (existingMakeup.rows.length) {
        await client.query("ROLLBACK");
        return validationError(res, "Buổi đã hủy này đã có một buổi học bù đang hoạt động");
      }
    }
    let selectedChapterId = chapterId;
    let selectedChapterTitle = null;
    if (chapterId) {
      const chapterResult = await client.query(
        "SELECT id, title, is_system_default, assigned_teacher_id FROM class_chapters WHERE id = $1 AND live_class_id = $2",
        [chapterId, classId],
      );
      if (!chapterResult.rows.length) {
        await client.query("ROLLBACK");
        return validationError(res, "Chương học không thuộc lớp này");
      }
      if (req.user.role !== "admin"
        && String(chapterResult.rows[0].assigned_teacher_id) !== String(req.user.id)) {
        await client.query("ROLLBACK");
        return forbidden(res, "Bạn chưa được phân công dạy chương này");
      }
      if (!chapterResult.rows[0].is_system_default) selectedChapterTitle = chapterResult.rows[0].title;
    } else if (chapterValues) {
      // Serialize position allocation with other chapter creation requests.
      const lockedClass = await client.query(
        "SELECT id, instructor_id FROM live_classes WHERE id = $1 FOR UPDATE",
        [classId],
      );
      if (chapterValues.teacherId && !(await isClassTeacher(client, classId, chapterValues.teacherId))) {
        await client.query("ROLLBACK");
        return validationError(res, "Giáo viên chưa được phân công vào lớp này");
      }
      const position = await nextChapterPosition(client, classId);
      const chapterResult = await client.query(
        `INSERT INTO class_chapters (live_class_id, title, description, objectives, position,
           assigned_teacher_id, created_by, updated_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $7) RETURNING id, title`,
        [classId, chapterValues.title, chapterValues.description, chapterValues.objectives,
          position, chapterValues.teacherId ?? lockedClass.rows[0].instructor_id ?? null, req.user.id],
      );
      selectedChapterId = chapterResult.rows[0].id;
      selectedChapterTitle = chapterResult.rows[0].title;
    }
    const result = await client.query(
      `INSERT INTO class_sessions (
         live_class_id, chapter_id, title, meet_url, passcode, start_time, end_time, status,
         original_start_at, original_end_at, session_kind, replacement_for_session_id, is_payable
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $6, $7, $9, $10, TRUE)
       RETURNING id, live_class_id, chapter_id, schedule_id, title, start_time, end_time, status,
                 original_start_at, original_end_at, change_reason, changed_at,
                 meet_url, version, management_session_source_id, session_kind,
                 replacement_for_session_id, is_payable, created_at, updated_at`,
      [classId, selectedChapterId, selectedChapterTitle || req.body.title.trim(), req.body.meetUrl || null,
        req.body.passcode || null, startTime, endTime, req.body.status || "scheduled",
        sessionKind, replacementForSessionId],
    );
    const session = result.rows[0];
    await enqueueManagementCalendarDelivery(client, {
      managementClassId: liveClass.management_class_source_id,
      eventType: "lms.session.upserted",
      lmsSession: session,
      correlationId: `session:${session.id}:v${session.version || 1}`,
    });
    await client.query("COMMIT");
    await safeRecordCurriculumMutation({ unitType: "class_session", unitId: session.id, correlationId: req.get?.("X-Correlation-ID") || null });
    if (new Date(session.start_time).getTime() <= Date.now() + 24 * 60 * 60 * 1000) {
      await notifyClassStudents(session, "upcoming");
    }
    return res.status(201).json({ success: true, data: safeSession(session), message: "Đã bổ sung buổi học cho khóa học" });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Error creating class session:", error);
    return internalError(res, "Lỗi khi tạo buổi học");
  } finally {
    client?.release();
  }
});

// PATCH /api/live-classes/sessions/:sessionId/meeting-link
// Locally-authored sessions can be configured here. Management-owned sessions
// remain read-only so the two systems never disagree about the room URL.
router.patch("/sessions/:sessionId/meeting-link", protectRoute, requireTeacher, requirePermission("lms.schedule.manage"), async (req, res) => {
  let client;
  try {
    const sessionId = parsePositiveId(req.params.sessionId);
    if (!sessionId) return validationError(res, "sessionId không hợp lệ");

    const body = req.body || {};
    if (!Object.prototype.hasOwnProperty.call(body, "meetUrl")) {
      return validationError(res, "meetUrl là bắt buộc");
    }
    const meetingUrl = typeof body.meetUrl === "string" ? body.meetUrl.trim() : body.meetUrl;
    const meetingUrlError = validateMeetingUrl(meetingUrl);
    if (meetingUrlError) return validationError(res, meetingUrlError);
    if (body.passcode !== undefined && body.passcode !== null
      && (typeof body.passcode !== "string" || body.passcode.length > 50)) {
      return validationError(res, "passcode không hợp lệ");
    }

    client = await getClient();
    await client.query("BEGIN");
    const currentResult = await client.query(
      `SELECT cs.id, cs.live_class_id, cs.chapter_id, cs.schedule_id, cs.title, cs.meet_url, cs.passcode,
              cs.start_time, cs.end_time, cs.status, cs.change_reason, cs.version,
              cs.management_session_source_id,
              recurring_schedule.management_schedule_source_id AS management_schedule_owner_id,
              lc.instructor_id, lc.management_class_source_id, lc.course_id
       FROM class_sessions cs
       JOIN live_classes lc ON lc.id = cs.live_class_id
       LEFT JOIN class_schedules recurring_schedule ON recurring_schedule.id = cs.schedule_id
       WHERE cs.id = $1
       FOR UPDATE OF cs`,
      [sessionId],
    );
    const current = currentResult.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy buổi học");
    }
    if (isManagementOwnedSession(current) && req.user.role !== "admin") {
      await client.query("ROLLBACK");
      return forbidden(res, "Link phòng học của buổi đồng bộ chỉ được thay đổi bởi quản trị viên hoặc trong InternalManagement");
    }
    if (current.status === "cancelled") {
      await client.query("ROLLBACK");
      return validationError(res, "Không thể cấu hình phòng cho buổi học đã hủy");
    }
    if (!(await canManageClass(current, req.user))) {
      await client.query("ROLLBACK");
      return forbidden(res, "Bạn không có quyền cấu hình phòng học này");
    }
    if (!(await canTeachSessionChapter(client, current, req.user))) {
      await client.query("ROLLBACK");
      return forbidden(res, "Bạn chưa được phân công dạy chương của buổi học này");
    }
    const courseBindingError = requireCourseBoundClass(res, current);
    if (courseBindingError) {
      await client.query("ROLLBACK");
      return courseBindingError;
    }

    const nextPasscode = body.passcode === undefined
      ? current.passcode
      : typeof body.passcode === "string" ? body.passcode.trim() || null : null;
    const result = await client.query(
      `UPDATE class_sessions
       SET meet_url = $1, passcode = $2, changed_by = $3, changed_at = NOW(), version = version + 1
       WHERE id = $4
       RETURNING id, live_class_id, schedule_id, title, start_time, end_time, status,
                 original_start_at, original_end_at, change_reason, changed_at,
                 meet_url, version, created_at, updated_at`,
      [meetingUrl || null, nextPasscode, req.user.id, sessionId],
    );
    const session = result.rows[0];
    await client.query(
      `INSERT INTO class_session_change_logs (
         session_id, schedule_id, scope, before_state, after_state, reason, actor_id
       )
       VALUES ($1, $2, 'single', $3::jsonb, $4::jsonb, $5, $6)`,
      [
        session.id,
        current.schedule_id,
        JSON.stringify({
          hasMeetingLink: Boolean(current.meet_url),
          provider: getMeetingProvider(current.meet_url),
        }),
        JSON.stringify({
          hasMeetingLink: Boolean(session.meet_url),
          provider: getMeetingProvider(session.meet_url),
        }),
        "Cập nhật link phòng học trực tuyến",
        req.user.id,
      ],
    );
    if (current.management_class_source_id) {
      await enqueueManagementCalendarDelivery(client, {
        managementClassId: current.management_class_source_id,
        eventType: "lms.session.upserted",
        lmsSession: session,
        correlationId: `session:${session.id}:v${session.version || 1}`,
      });
    }
    await client.query("COMMIT");

    if (current.meet_url !== session.meet_url || current.passcode !== nextPasscode) {
      await notifyClassStudents(session, "link-changed");
    }
    return res.json({ success: true, data: safeSession(session), message: "Đã cập nhật link phòng học" });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Error updating session meeting link:", error);
    return internalError(res, "Lỗi khi cập nhật link phòng học");
  } finally {
    client?.release();
  }
});

router.post("/sessions/:sessionId/cancel", protectRoute, requireTeacher, requirePermission("lms.schedule.manage"), async (req, res) => {
  let client;
  try {
    const sessionId = parsePositiveId(req.params.sessionId);
    if (!sessionId) return validationError(res, "sessionId không hợp lệ");
    const reason = typeof req.body?.reason === "string" ? req.body.reason.trim() : "";
    if (!reason || reason.length > 2000) return validationError(res, "Lý do hủy buổi là bắt buộc và không quá 2000 ký tự");
    const requestedShiftCurriculum = req.body?.shiftCurriculum;
    const extendCourse = req.body?.extendCourse !== false;

    client = await getClient();
    await client.query("BEGIN");
    const currentResult = await client.query(
      `SELECT cs.*, recurring_schedule.management_schedule_source_id AS management_schedule_owner_id,
              lc.instructor_id, lc.management_class_source_id, lc.course_id
       FROM class_sessions cs
       JOIN live_classes lc ON lc.id = cs.live_class_id
       LEFT JOIN class_schedules recurring_schedule ON recurring_schedule.id = cs.schedule_id
       WHERE cs.id = $1 FOR UPDATE OF cs`,
      [sessionId],
    );
    const current = currentResult.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy buổi học");
    }
    const isExtraSession = ["supplemental", "makeup"].includes(current.session_kind);
    const shiftCurriculum = !isExtraSession && (requestedShiftCurriculum === undefined
      ? true
      : requestedShiftCurriculum !== false);
    if (shiftCurriculum && !extendCourse) {
      await client.query("ROLLBACK");
      return validationError(res, "Dồn giáo trình cần cho phép kéo dài khóa học thêm một buổi");
    }
    if (isManagementOwnedSession(current)) {
      await client.query("ROLLBACK");
      return forbidden(res, "Buổi đồng bộ phải được hủy từ InternalManagement");
    }
    if (!(await canManageClass(current, req.user))) {
      await client.query("ROLLBACK");
      return forbidden(res, "Bạn không có quyền hủy buổi học này");
    }
    if (current.schedule_id && req.user.role !== "admin") {
      await client.query("ROLLBACK");
      return forbidden(res, "Chỉ quản trị viên được hủy buổi thuộc lịch cố định");
    }
    if (["live", "ended"].includes(current.status)) {
      await client.query("ROLLBACK");
      return validationError(res, "Không thể hủy buổi đang diễn ra hoặc đã kết thúc");
    }
    if (current.status === "cancelled") {
      const previousOperation = await client.query(
        "SELECT result FROM session_curriculum_operations WHERE operation_key = $1",
        [`lms:cancel-shift:${sessionId}`],
      );
      const previousShift = previousOperation.rows[0]?.result || null;
      const previousExtension = previousShift?.extensionSessionId
        ? await client.query("SELECT * FROM class_sessions WHERE id = $1", [previousShift.extensionSessionId])
        : { rows: [] };
      await client.query("COMMIT");
      return res.json({
        success: true,
        idempotent: true,
        data: {
          cancelledSession: safeSession(current),
          extensionSession: previousExtension.rows[0] ? safeSession(previousExtension.rows[0]) : null,
          curriculumShift: previousShift,
        },
        message: "Buổi học đã được hủy trước đó",
      });
    }
    const attendance = await client.query(
      "SELECT 1 FROM class_attendance WHERE session_id = $1 LIMIT 1",
      [sessionId],
    );
    if (attendance.rows.length) {
      await client.query("ROLLBACK");
      return validationError(res, "Buổi học đã có dữ liệu điểm danh nên không thể hủy");
    }

    const cancelledResult = await client.query(
      `UPDATE class_sessions
       SET status = 'cancelled', is_payable = FALSE, cancel_reason = $1,
           cancelled_at = NOW(), cancelled_by = $2, change_reason = $1,
           changed_by = $2, changed_at = NOW(), version = version + 1, updated_at = NOW()
       WHERE id = $3 RETURNING *`,
      [reason, req.user.id, sessionId],
    );
    const cancelled = cancelledResult.rows[0];
    let curriculumShift = null;
    let extension = null;
    if (shiftCurriculum) {
      curriculumShift = await shiftCancelledSessionCurriculum(client, {
        sessionId,
        operationKey: `lms:cancel-shift:${sessionId}`,
        actorId: req.user.id,
        extendCourse,
      });
      const extensionResult = await client.query(
        "SELECT * FROM class_sessions WHERE id = $1",
        [curriculumShift.extensionSessionId],
      );
      extension = extensionResult.rows[0] || null;
    }
    await client.query(
      `INSERT INTO class_session_change_logs
         (session_id, schedule_id, scope, before_state, after_state, reason, actor_id)
       VALUES ($1, $2, 'single', $3::jsonb, $4::jsonb, $5, $6)`,
      [sessionId, current.schedule_id,
        JSON.stringify({ status: current.status, isPayable: current.is_payable !== false }),
        JSON.stringify({ status: "cancelled", isPayable: false, curriculumShift }),
        reason, req.user.id],
    );
    await enqueueManagementCalendarDelivery(client, {
      managementClassId: current.management_class_source_id,
      eventType: "lms.session.cancelled",
      lmsSession: cancelled,
      correlationId: `session:${sessionId}:v${cancelled.version || 1}`,
    });
    if (curriculumShift) {
      await enqueueCurriculumShiftCalendarDeliveries(client, {
        managementClassId: current.management_class_source_id,
        sessionIds: curriculumShift.shiftedSessionIds,
        correlationPrefix: `curriculum-shift:${sessionId}`,
      });
    }
    await recordAuditEvent({
      db: client,
      actorId: req.user.id,
      action: "live_class.session_cancelled",
      entityType: "class_session",
      entityId: sessionId,
      beforeState: { status: current.status, isPayable: current.is_payable !== false },
      afterState: { status: "cancelled", isPayable: false, curriculumShift },
      metadata: { reason, extensionSessionId: extension?.id || null },
    });
    await client.query("COMMIT");
    await safeRecordLiveClassCurriculumMutation({ liveClassId: current.live_class_id, correlationId: req.get?.("X-Correlation-ID") || null });
    await notifyClassStudents(cancelled, "cancelled");
    return res.json({
      success: true,
      data: {
        cancelledSession: safeSession(cancelled),
        extensionSession: extension ? safeSession(extension) : null,
        curriculumShift,
      },
      message: shiftCurriculum
        ? "Đã hủy buổi, không tính lương và dồn giáo trình sang các buổi sau"
        : "Đã hủy buổi và không tính lương",
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Error cancelling class session:", error);
    return internalError(res, "Lỗi khi hủy buổi học");
  } finally {
    client?.release();
  }
});

router.patch("/sessions/:sessionId", protectRoute, requireTeacher, requirePermission("lms.schedule.manage"), async (req, res) => {
  let client;
  try {
    const sessionId = parsePositiveId(req.params.sessionId);
    if (!sessionId) return validationError(res, "sessionId không hợp lệ");
    client = await getClient();
    await client.query("BEGIN");
    const currentResult = await client.query(
      `SELECT cs.id, cs.live_class_id, cs.chapter_id, cs.schedule_id, cs.title, cs.meet_url, cs.passcode,
              cs.start_time, cs.end_time, cs.status, cs.original_start_at, cs.original_end_at,
              cs.change_reason, cs.changed_by, cs.changed_at, cs.version, cs.created_at, cs.updated_at,
              cs.management_session_source_id,
              recurring_schedule.management_schedule_source_id AS management_schedule_owner_id,
              lc.instructor_id, lc.management_class_source_id, lc.course_id
       FROM class_sessions cs
       JOIN live_classes lc ON lc.id = cs.live_class_id
       LEFT JOIN class_schedules recurring_schedule ON recurring_schedule.id = cs.schedule_id
       WHERE cs.id = $1 FOR UPDATE OF cs`,
      [sessionId],
    );
    const current = currentResult.rows[0];
    if (!current) {
      await client.query("ROLLBACK");
      return notFound(res, "Không tìm thấy buổi học");
    }
    const body = req.body || {};
    if (body.status === "cancelled") {
      await client.query("ROLLBACK");
      return validationError(res, "Hãy dùng chức năng hủy buổi để bảo đảm dồn giáo trình và không tính lương");
    }
    if (current.status === "cancelled") {
      await client.query("ROLLBACK");
      return validationError(res, "Không thể mở lại hoặc chỉnh sửa buổi học đã hủy");
    }
    if (isManagementOwnedSession(current) && req.user.role !== "admin" && includesMeetingConfiguration(body)) {
      await client.query("ROLLBACK");
      return forbidden(res, "Link phòng học của buổi đồng bộ chỉ được thay đổi bởi quản trị viên hoặc trong InternalManagement");
    }
    if (isManagementOwnedSession(current) && req.user.role !== "admin") {
      await client.query("ROLLBACK");
      return res.status(403).json({ success: false, errorCode: "FORBIDDEN", message: "Chỉ quản trị viên được đổi lịch buổi học đồng bộ từ hệ thống nội bộ." });
    }
    if (!(await canManageClass(current, req.user))) {
      await client.query("ROLLBACK");
      return forbidden(res, "Bạn không có quyền sửa buổi học này");
    }
    if (!(await canTeachSessionChapter(client, current, req.user))) {
      await client.query("ROLLBACK");
      return forbidden(res, "Bạn chưa được phân công dạy chương của buổi học này");
    }
    const courseBindingError = requireCourseBoundClass(res, current);
    if (courseBindingError) {
      await client.query("ROLLBACK");
      return courseBindingError;
    }
    if (current.schedule_id && req.user.role !== "admin") {
      await client.query("ROLLBACK");
      return forbidden(res, "Lịch cố định chỉ do quản trị viên chỉnh sửa. Giáo viên chỉ được bổ sung buổi học riêng.");
    }

    if (body.expectedVersion !== undefined && Number(body.expectedVersion) !== Number(current.version)) {
      await client.query("ROLLBACK");
      return res.status(409).json({ success: false, errorCode: "SESSION_VERSION_CONFLICT", message: "Buổi học đã được sửa ở nơi khác. Hãy tải lại lịch trước khi lưu." });
    }
    const merged = {
      title: body.title === undefined ? current.title : body.title,
      startTime: body.startTime === undefined ? new Date(current.start_time).toISOString() : body.startTime,
      endTime: body.endTime === undefined ? new Date(current.end_time).toISOString() : body.endTime,
      meetUrl: body.meetUrl === undefined ? current.meet_url : body.meetUrl,
      passcode: body.passcode === undefined ? current.passcode : body.passcode,
      status: body.status === undefined ? current.status : body.status,
    };
    const changeReason = body.changeReason === undefined ? current.change_reason : body.changeReason;
    if (changeReason !== null && changeReason !== undefined
      && (typeof changeReason !== "string" || changeReason.trim().length > 2000)) {
      await client.query("ROLLBACK");
      return validationError(res, "changeReason không hợp lệ");
    }
    const { errors, startTime, endTime } = validateSessionInput(merged);
    if (errors.length > 0) {
      await client.query("ROLLBACK");
      return validationError(res, errors.join("; "));
    }

    const scheduleChanged = startTime.getTime() !== new Date(current.start_time).getTime()
      || endTime.getTime() !== new Date(current.end_time).getTime();
    if (scheduleChanged && (!body.changeReason || !String(body.changeReason).trim())) {
      await client.query("ROLLBACK");
      return validationError(res, "Vui lòng nhập lý do đổi lịch buổi học.");
    }
    if (scheduleChanged && ["ended", "cancelled"].includes(current.status)) {
      await client.query("ROLLBACK");
      return validationError(res, "Không thể đổi lịch buổi đã kết thúc hoặc đã hủy.");
    }
    if (scheduleChanged) {
      const overlap = await client.query(
        `SELECT other.id, other.live_class_id
         FROM class_sessions other
         JOIN live_classes other_class ON other_class.id = other.live_class_id
         WHERE other.id <> $1 AND other.status IN ('scheduled', 'rescheduled', 'live')
           AND other.start_time < $3 AND other.end_time > $2
           AND (other.live_class_id = $4 OR ($5::bigint IS NOT NULL AND other_class.instructor_id = $5))
         LIMIT 1`,
        [sessionId, startTime, endTime, current.live_class_id, current.instructor_id],
      );
      if (overlap.rows.length) {
        await client.query("ROLLBACK");
        return res.status(409).json({ success: false, errorCode: "SESSION_OVERLAP", message: "Giờ mới trùng với buổi khác của lớp hoặc giáo viên." });
      }
    }
    const nextStatus = body.status === undefined && scheduleChanged && current.status === "scheduled"
      ? "rescheduled"
      : merged.status;

    let selectedChapterId = current.chapter_id;
    if (body.chapterId !== undefined) {
      selectedChapterId = parsePositiveId(body.chapterId);
      if (!selectedChapterId) {
        await client.query("ROLLBACK");
        return validationError(res, "chapterId không hợp lệ");
      }
      const chapter = await client.query(
        `SELECT id, title, is_system_default, assigned_teacher_id
         FROM class_chapters WHERE id = $1 AND live_class_id = $2`,
        [selectedChapterId, current.live_class_id],
      );
      if (!chapter.rows.length) {
        await client.query("ROLLBACK");
        return validationError(res, "Chương học không thuộc lớp này");
      }
      if (req.user.role !== "admin" && String(chapter.rows[0].assigned_teacher_id) !== String(req.user.id)) {
        await client.query("ROLLBACK");
        return forbidden(res, "Bạn chưa được phân công dạy chương này");
      }
      if (!chapter.rows[0].is_system_default) merged.title = chapter.rows[0].title;
    } else if (body.title !== undefined) {
      const chapter = await client.query(
        "SELECT title, is_system_default FROM class_chapters WHERE id = $1 AND live_class_id = $2",
        [selectedChapterId, current.live_class_id],
      );
      if (chapter.rows.length && !chapter.rows[0].is_system_default) merged.title = chapter.rows[0].title;
    }

    const result = await client.query(
      `UPDATE class_sessions
       SET title = $1, meet_url = $2, passcode = $3, start_time = $4, end_time = $5,
           status = $6, change_reason = $7, changed_by = $8,
           changed_at = CASE WHEN $9 THEN NOW() ELSE changed_at END,
           chapter_id = $10, version = version + 1, updated_at = NOW()
       WHERE id = $11
       RETURNING id, live_class_id, chapter_id, schedule_id, title, start_time, end_time, status,
                 original_start_at, original_end_at, change_reason, changed_at,
                 meet_url, version, management_session_source_id, created_at, updated_at`,
      [
        merged.title.trim(), merged.meetUrl || null, merged.passcode || null,
        startTime, endTime, nextStatus, changeReason?.trim() || null, req.user.id,
        scheduleChanged, selectedChapterId, sessionId,
      ],
    );
    const session = result.rows[0];
    if (scheduleChanged) {
      await client.query(
        `INSERT INTO class_session_change_logs (
           session_id, schedule_id, scope, before_state, after_state, reason, actor_id
         )
         VALUES ($1, $2, 'single', $3::jsonb, $4::jsonb, $5, $6)`,
        [
          session.id,
          current.schedule_id,
          JSON.stringify({ startTime: current.start_time, endTime: current.end_time, status: current.status }),
          JSON.stringify({ startTime: session.start_time, endTime: session.end_time, status: session.status }),
          changeReason?.trim() || null,
          req.user.id,
        ],
      );
    }
    await enqueueManagementCalendarDelivery(client, {
      managementClassId: current.management_class_source_id,
      eventType: nextStatus === "cancelled" ? "lms.session.cancelled" : "lms.session.upserted",
      lmsSession: session,
      correlationId: `session:${session.id}:v${session.version || 1}`,
    });
    await client.query("COMMIT");
    await safeRecordCurriculumMutation({ unitType: "class_session", unitId: session.id, correlationId: req.get?.("X-Correlation-ID") || null });
    if (current.meet_url !== session.meet_url) await notifyClassStudents(session, "link-changed");
    if (scheduleChanged) await notifyClassStudents(session, "rescheduled");
    return res.json({ success: true, data: safeSession(session), message: "Cập nhật buổi học thành công" });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Error updating class session:", error);
    return internalError(res, "Lỗi khi cập nhật buổi học");
  } finally {
    client?.release();
  }
});

// GET /api/live-classes/sessions/:sessionId/access — verified access only.
router.get("/sessions/:sessionId/access", protectRoute, requireManagedLearner, async (req, res) => {
  try {
    const sessionId = parsePositiveId(req.params.sessionId);
    if (!sessionId) return validationError(res, "sessionId không hợp lệ");
    const result = await query(
      `SELECT cs.id, cs.title AS session_title, cs.live_class_id, cs.meet_url, cs.status, cs.start_time, cs.end_time,
              lc.title AS class_title, lc.status AS class_status, lc.instructor_id,
              COALESCE(c.is_published, true) AS course_is_published,
              COALESCE(c.is_management_managed, false) AS course_is_management_managed,
              EXISTS (
                SELECT 1 FROM class_enrollments ce
                WHERE ce.live_class_id = cs.live_class_id
                  AND ce.user_id = $2 AND ce.status = 'active'
              ) AS is_enrolled,
              EXISTS (
                SELECT 1 FROM class_enrollments ce
                WHERE ce.live_class_id = cs.live_class_id
                  AND ce.user_id = $2 AND ce.status = 'active' AND ce.learning_mode = 'live'
              ) AS is_live_enrolled,
              EXISTS (
                SELECT 1 FROM lms_access_grants g
                WHERE g.user_id = $2 AND g.course_id = lc.course_id AND g.access_status = 'active'
                  AND g.valid_from <= NOW() AND (g.valid_until IS NULL OR g.valid_until > NOW())
              ) AS has_management_entitlement,
              EXISTS (
                SELECT 1 FROM class_teachers ct
                WHERE ct.live_class_id = lc.id AND ct.teacher_id = $2 AND ct.status = 'active'
              ) AS is_class_teacher
       FROM class_sessions cs
       JOIN live_classes lc ON cs.live_class_id = lc.id
       LEFT JOIN courses c ON c.id = lc.course_id
       WHERE cs.id = $1`,
      [sessionId, req.user.id],
    );
    const session = result.rows[0];
    if (!session || session.class_status !== "active" || session.status === "cancelled") {
      return notFound(res, "Không tìm thấy buổi học");
    }

    const isAdmin = req.user.role === "admin";
    const isOwner = isAdmin
      || (req.user.role === "creator" && (String(session.instructor_id) === String(req.user.id) || session.is_class_teacher));
    const canAccess = isOwner || (req.user.role === "user" && session.is_live_enrolled && session.course_is_published
      && session.has_management_entitlement);
    if (!canAccess) {
      if (req.user.role === "user" && session.is_enrolled && !session.is_live_enrolled) {
        return res.status(403).json({ success: false, message: "Học viên Record chỉ xem bản ghi và không vào phòng học trực tuyến", errorCode: "RECORDING_ONLY" });
      }
      return forbidden(res, "Bạn không có quyền vào buổi học này");
    }
    if (!session.meet_url) return notFound(res, "Buổi học chưa có link tham gia");

    const accessWindow = getMeetingAccessWindow(session.start_time, session.end_time);
    if (!isAdmin && accessWindow.isClosed) {
      return res.status(410).json({ success: false, message: "Phòng học đã đóng sau giờ học 30 phút", errorCode: "SESSION_ENDED" });
    }
    if (!isAdmin && accessWindow.isTooEarly) {
      return res.status(403).json({ success: false, message: "Phòng học chỉ mở trước giờ bắt đầu 15 phút", errorCode: "MEETING_NOT_OPEN" });
    }

    return res.json({
      success: true,
      data: {
        sessionId: session.id,
        sessionTitle: session.session_title,
        classTitle: session.class_title,
        meetUrl: session.meet_url,
        provider: getMeetingProvider(session.meet_url),
        status: session.status,
        startTime: session.start_time,
        endTime: session.end_time,
      },
    });
  } catch (error) {
    console.error("Error getting session access:", error);
    return internalError(res, "Lỗi khi lấy link vào lớp học trực tuyến");
  }
});

// GET /api/live-classes/sessions/:sessionId/history — Get session change history
router.get("/sessions/:sessionId/history", protectRoute, requireManagedLearner, async (req, res) => {
  try {
    const sessionId = parsePositiveId(req.params.sessionId);
    if (!sessionId) return validationError(res, "sessionId không hợp lệ");
    const sessionRes = await query(
      `SELECT cs.id, cs.live_class_id, cs.title, cs.status, cs.start_time, cs.end_time
       FROM class_sessions cs WHERE cs.id = $1`,
      [sessionId],
    );
    if (sessionRes.rows.length === 0) return notFound(res, "Không tìm thấy buổi học");
    const session = sessionRes.rows[0];
    const liveClass = await getClassById(session.live_class_id);
    if (!liveClass) return notFound(res, "Không tìm thấy lớp học");
    if (!(await canViewClass(liveClass, req.user))) {
      return forbidden(res, "Bạn không có quyền xem lịch sử thay đổi của buổi học này");
    }

    const logsRes = await query(
      `SELECT cl.id, cl.session_id, cl.schedule_id, cl.scope,
              cl.before_state, cl.after_state, cl.reason, cl.created_at,
              u.id AS actor_id, u.full_name AS actor_name, u.role AS actor_role
       FROM class_session_change_logs cl
       LEFT JOIN users u ON u.id = cl.actor_id
       WHERE cl.session_id = $1 OR (cl.schedule_id IS NOT NULL AND cl.schedule_id = (SELECT schedule_id FROM class_sessions WHERE id = $1))
       ORDER BY cl.created_at DESC`,
      [sessionId],
    );

    return res.json({
      success: true,
      data: {
        session,
        history: logsRes.rows,
      },
    });
  } catch (error) {
    console.error("Error getting session history:", error);
    return internalError(res, "Lỗi khi lấy lịch sử thay đổi của buổi học");
  }
});

export default router;
