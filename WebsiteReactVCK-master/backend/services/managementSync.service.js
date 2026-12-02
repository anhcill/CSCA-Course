import crypto from "crypto";
import { getClient } from "../db/connect.js";
import { recordAuditEvent } from "./audit.service.js";
import {
  enqueueCurriculumShiftCalendarDeliveries,
  enqueueManagementCalendarDelivery,
} from "./managementCalendarDelivery.service.js";
import { normalizeSessionKind, shiftCancelledSessionCurriculum } from "./sessionCurriculumShift.service.js";
import { notifyClassStudents } from "./liveClass.service.js";
import { notifyCourseAccessGranted } from "./managementEnrollmentNotification.service.js";
import { createManagedUsername } from "../utils/usernameGenerator.js";
import {
  recordCourseCatalogMutation,
  recordProfileCatalogMutation,
} from "./courseCatalogSync.service.js";
import { safeRecordCurriculumMutation } from "./courseCurriculumSync.service.js";
import { shouldHideRecordLessonByDefault } from "./videoCourseLessonMetadata.service.js";

const EVENT_TYPES = new Set([
  "teacher.upserted",
  "course.upserted",
  "class.upserted",
  "class.curriculum.linked",
  "class.schedule.upserted",
  "class.schedule.archived",
  "class.session.upserted",
  "class.session.cancelled",
  "class.teacher.assigned",
  "student.provisioned",
  "class.membership.changed",
  "entitlement.changed",
  "payment.refunded",
]);

const ACCOUNT_STATUSES = new Set(["pending_payment", "active", "suspended", "revoked"]);
const CLASS_STATUSES = new Set(["active", "completed", "cancelled"]);
const MEMBERSHIP_STATUSES = new Set(["active", "suspended", "revoked"]);
const LEARNING_MODES = new Set(["live", "recording"]);
const RECORDING_CONTENT_MODES = new Set(["MIRROR", "INDEPENDENT"]);
const COURSE_LEVELS = new Set(["beginner", "intermediate", "advanced"]);
const TEACHING_ROLES = new Set(["lead", "co_teacher", "assistant"]);

export class SyncValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = "SyncValidationError";
  }
}

export class SyncDependencyError extends Error {
  constructor(message) {
    super(message);
    this.name = "SyncDependencyError";
  }
}

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);

const text = (value, maxLength, field) => {
  if (typeof value !== "string") throw new SyncValidationError(`${field} phải là chuỗi`);
  const normalized = value.trim();
  if (!normalized || normalized.length > maxLength) throw new SyncValidationError(`${field} không hợp lệ`);
  return normalized;
};

const optionalText = (value, maxLength, field) => {
  if (value === undefined || value === null || value === "") return null;
  return text(value, maxLength, field);
};

const optionalPrice = (value, field = "priceVnd") => {
  if (value === undefined || value === null || value === "") return null;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0 || parsed > 999_999_999_999) {
    throw new SyncValidationError(`${field} không hợp lệ`);
  }
  return Math.round(parsed);
};

// Descriptions supplied by the management integration are shown to learners.
// Strip operational/test labels instead of persisting them into learner-facing data.
const learnerSafeDescription = (value) => {
  const description = optionalText(value, 5000, "description") || "";
  return /\b(?:internal\s*management|management|lms\s*-?\s*pilot|pilot)\b/i.test(description)
    ? ""
    : description;
};

const email = (value, field = "email") => {
  const normalized = text(value, 255, field).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) throw new SyncValidationError(`${field} không hợp lệ`);
  return normalized;
};

const date = (value, field) => {
  if (typeof value !== "string") throw new SyncValidationError(`${field} phải là ISO date`);
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) throw new SyncValidationError(`${field} không hợp lệ`);
  return parsed;
};

const enumValue = (value, values, fallback, field) => {
  if (value === undefined || value === null || value === "") return fallback;
  const normalized = text(value, 40, field).toLowerCase().replace(/[\s-]/g, "_");
  if (!values.has(normalized)) throw new SyncValidationError(`${field} không hợp lệ`);
  return normalized;
};

const sourceDate = (payload, fallback) => date(payload.sourceUpdatedAt || fallback.toISOString(), "sourceUpdatedAt");
const sourceId = (value, field) => text(value, 128, field);
const sameOrNewer = (stored, incoming) => !stored || new Date(stored).getTime() <= incoming.getTime();
const lower = (value) => String(value).toLowerCase();

const calendarDate = (value, field) => {
  const parsed = typeof value === "string" ? new Date(`${value}T00:00:00.000Z`) : null;
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)
    || !parsed || Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) {
    throw new SyncValidationError(`${field} phải có dạng yyyy-MM-dd`);
  }
  return value;
};

const calendarTime = (value, field) => {
  if (typeof value !== "string" || !/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?$/.test(value)) {
    throw new SyncValidationError(`${field} phải có dạng HH:mm:ss`);
  }
  return value.length === 5 ? `${value}:00` : value;
};

const calendarTimezone = (value) => {
  const timezone = optionalText(value, 64, "timezone") || "Asia/Ho_Chi_Minh";
  try { Intl.DateTimeFormat("en-US", { timeZone: timezone }); }
  catch { throw new SyncValidationError("timezone không hợp lệ"); }
  return timezone;
};
const dbDateOnly = (value) => value instanceof Date ? value.toISOString().slice(0, 10) : String(value).slice(0, 10);
const optionalLmsId = (value, field) => {
  if (value === undefined || value === null || value === "") return null;
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new SyncValidationError(`${field} không hợp lệ`);
  return id;
};

const hash = (rawBody) => crypto.createHash("sha256").update(rawBody).digest("hex");
const safeSlug = (prefix, value) => {
  const body = String(value)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 220) || "source";
  const suffix = crypto.createHash("sha1").update(String(value)).digest("hex").slice(0, 8);
  return `${prefix}-${body}-${suffix}`.slice(0, 300);
};

// createManagedUsername is imported from usernameGenerator.js

const parseCourseSourceIds = (value) => {
  if (!Array.isArray(value) || value.length === 0 || value.length > 100) {
    throw new SyncValidationError("courseSourceIds không hợp lệ");
  }
  const ids = value.map((item) => sourceId(item, "courseSourceId"));
  if (new Set(ids.map(lower)).size !== ids.length) throw new SyncValidationError("courseSourceIds bị trùng");
  return ids;
};

const parseCurriculumReference = (payload, occurredAt) => {
  const classSourceId = sourceId(payload.classSourceId, "classSourceId");
  const contentSourceClassSourceId = sourceId(
    payload.contentSourceClassSourceId,
    "contentSourceClassSourceId",
  );
  if (lower(classSourceId) === lower(contentSourceClassSourceId)) {
    throw new SyncValidationError("Lớp Record không thể tự tham chiếu nội dung của chính nó");
  }
  if (payload.includeVideos !== false) {
    throw new SyncValidationError("includeVideos phải là false; video của khóa Record luôn độc lập");
  }
  const rawExcluded = payload.excludedSessionSourceIds ?? [];
  if (!Array.isArray(rawExcluded) || rawExcluded.length > 500) {
    throw new SyncValidationError("excludedSessionSourceIds không hợp lệ");
  }
  const excludedSessionSourceIds = rawExcluded.map((item) => sourceId(item, "excludedSessionSourceId"));
  if (new Set(excludedSessionSourceIds.map(lower)).size !== excludedSessionSourceIds.length) {
    throw new SyncValidationError("excludedSessionSourceIds bị trùng");
  }
  return {
    classSourceId,
    contentSourceClassSourceId,
    includeVideos: false,
    excludedSessionSourceIds,
    sourceUpdatedAt: sourceDate(payload, occurredAt),
  };
};

export const parseManagementEvent = (body) => {
  if (!isPlainObject(body)) throw new SyncValidationError("Event phải là JSON object");
  const eventId = text(body.eventId, 128, "eventId");
  const eventType = text(body.eventType, 100, "eventType").toLowerCase();
  if (!EVENT_TYPES.has(eventType)) throw new SyncValidationError("eventType chưa được LMS hỗ trợ");
  const occurredAt = date(body.occurredAt, "occurredAt");
  const source = text(body.source, 100, "source").toLowerCase();
  if (source !== "internal-management") throw new SyncValidationError("source không hợp lệ");
  if (!isPlainObject(body.payload)) throw new SyncValidationError("payload phải là JSON object");
  return { eventId, eventType, occurredAt, source, payload: body.payload };
};

export const enqueueManagementEvent = async ({ event, rawBody, idempotencyKey, correlationId }) => {
  const payloadHash = hash(rawBody);
  const client = await getClient();
  try {
    await client.query("BEGIN");
    const existing = await client.query(
      `SELECT i.id, i.event_id, i.idempotency_key, i.payload_hash, i.status, j.id AS job_id
       FROM lms_sync_inbox i
       LEFT JOIN lms_sync_jobs j ON j.inbox_id = i.id
       WHERE i.event_id = $1 OR i.idempotency_key = $2
       FOR UPDATE OF i`,
      [event.eventId, idempotencyKey],
    );
    const row = existing.rows[0];
    if (row) {
      if (row.event_id !== event.eventId || row.idempotency_key !== idempotencyKey || row.payload_hash !== payloadHash) {
        await client.query("ROLLBACK");
        return { conflict: true };
      }
      if (String(row.status || "").toUpperCase() === "DEAD_LETTER") {
        await client.query(
          `UPDATE lms_sync_inbox
           SET status = 'PENDING', processed_at = NULL, last_error = NULL
           WHERE id = $1`,
          [row.id],
        );
        let requeuedJobId = row.job_id ? Number(row.job_id) : null;
        if (requeuedJobId) {
          await client.query(
            `UPDATE lms_sync_jobs
             SET status = 'PENDING', retry_count = 0, next_attempt_at = NOW(),
                 locked_at = NULL, processed_at = NULL, last_error = NULL, updated_at = NOW()
             WHERE id = $1`,
            [requeuedJobId],
          );
        } else {
          const newJob = await client.query(
            `INSERT INTO lms_sync_jobs
               (inbox_id, event_type, entity_type, entity_id, status, payload, idempotency_key, correlation_id, next_attempt_at)
             VALUES ($1, $2, 'management_event', $3, 'PENDING', $4::jsonb, $5, $6, NOW())
             RETURNING id`,
            [row.id, event.eventType, event.eventId, JSON.stringify({ eventId: event.eventId }), `management-event:${event.eventId}`, correlationId],
          );
          requeuedJobId = Number(newJob.rows[0].id);
        }
        await client.query("COMMIT");
        return { duplicate: false, requeued: true, inboxId: Number(row.id), jobId: requeuedJobId, status: "PENDING" };
      }
      await client.query("COMMIT");
      return { duplicate: true, inboxId: Number(row.id), jobId: row.job_id ? Number(row.job_id) : null, status: row.status };
    }

    const inbox = await client.query(
      `INSERT INTO lms_sync_inbox
         (event_id, event_type, source, occurred_at, payload, payload_hash, idempotency_key, correlation_id)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7, $8)
       RETURNING id, status`,
      [event.eventId, event.eventType, event.source, event.occurredAt, JSON.stringify(event.payload), payloadHash, idempotencyKey, correlationId],
    );
    const job = await client.query(
      `INSERT INTO lms_sync_jobs
         (inbox_id, event_type, entity_type, entity_id, status, payload, idempotency_key, correlation_id, next_attempt_at)
       VALUES ($1, $2, 'management_event', $3, 'PENDING', $4::jsonb, $5, $6, NOW())
       RETURNING id, status`,
      [inbox.rows[0].id, event.eventType, event.eventId, JSON.stringify({ eventId: event.eventId }), `management-event:${event.eventId}`, correlationId],
    );
    await client.query("COMMIT");
    return { duplicate: false, inboxId: Number(inbox.rows[0].id), jobId: Number(job.rows[0].id), status: job.rows[0].status };
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    client.release();
  }
};

const findTeacher = async (client, teacherSourceId) => {
  const result = await client.query(
    `SELECT id, role, management_staff_source_id
     FROM users WHERE LOWER(management_staff_source_id) = LOWER($1) FOR UPDATE`,
    [teacherSourceId],
  );
  const teacher = result.rows[0];
  if (!teacher) throw new SyncDependencyError(`Chưa có giáo viên Management ${teacherSourceId}`);
  if (teacher.role !== "creator" && teacher.role !== "admin") throw new SyncDependencyError(`Giáo viên ${teacherSourceId} chưa có role dạy học`);
  return teacher;
};

const findCourse = async (client, courseSourceId) => {
  const result = await client.query(
    `SELECT id, external_course_id, management_source_updated_at
     FROM courses WHERE LOWER(external_course_id) = LOWER($1) FOR UPDATE`,
    [courseSourceId],
  );
  const course = result.rows[0];
  if (!course) throw new SyncDependencyError(`Chưa có mapping khóa Management ${courseSourceId}`);
  return course;
};

const findClass = async (client, classSourceId) => {
  const result = await client.query(
    `SELECT id, title, instructor_id, management_source_updated_at
     FROM live_classes WHERE LOWER(management_class_source_id) = LOWER($1) FOR UPDATE`,
    [classSourceId],
  );
  const liveClass = result.rows[0];
  if (!liveClass) throw new SyncDependencyError(`Chưa có mapping lớp Management ${classSourceId}`);
  return liveClass;
};

const resolveMembershipClass = async (client, classSourceId) => {
  const direct = await client.query(
    `SELECT id, title, instructor_id, course_id, management_source_updated_at,
            'live'::text AS default_learning_mode,
            NULL::text AS recording_content_mode,
            NULL::bigint AS management_class_alias_id,
            NULL::text AS management_alias_title
     FROM live_classes WHERE LOWER(management_class_source_id) = LOWER($1) FOR UPDATE`,
    [classSourceId],
  );
  if (direct.rows[0]) return direct.rows[0];
  const alias = await client.query(
    `SELECT lc.id, COALESCE(lc.title, alias.title) AS title, lc.instructor_id,
            COALESCE(lc.course_id, alias.course_id) AS course_id,
            alias.management_source_updated_at,
            alias.learning_mode AS default_learning_mode,
            alias.recording_content_mode,
            alias.status AS alias_status,
            alias.id AS management_class_alias_id,
            alias.title AS management_alias_title
     FROM management_class_learning_aliases alias
     LEFT JOIN live_classes lc ON lc.id = alias.live_class_id
     WHERE LOWER(alias.alias_class_source_id) = LOWER($1)
     FOR UPDATE OF alias`,
    [classSourceId],
  );
  if (!alias.rows[0] || alias.rows[0].alias_status === "cancelled") {
    throw new SyncDependencyError(`Chưa có mapping lớp Management ${classSourceId}`);
  }
  return alias.rows[0];
};

const migrateRecordingAliasEnrollments = async (client, {
  aliasId,
  previousLiveClassId,
  nextLiveClassId,
}) => {
  if (!previousLiveClassId || Number(previousLiveClassId) === Number(nextLiveClassId)) return 0;
  const enrollments = await client.query(
    `SELECT id, user_id, status, learning_mode
     FROM class_enrollments
     WHERE management_class_alias_id = $1 AND learning_mode = 'recording'
     ORDER BY id ASC FOR UPDATE`,
    [aliasId],
  );
  let migrated = 0;
  for (const enrollment of enrollments.rows) {
    const target = await client.query(
      `SELECT id, status, learning_mode
       FROM class_enrollments
       WHERE user_id = $1 AND live_class_id = $2
       FOR UPDATE`,
      [enrollment.user_id, nextLiveClassId],
    );
    if (!target.rows[0]) {
      await client.query(
        "UPDATE class_enrollments SET live_class_id = $1 WHERE id = $2",
        [nextLiveClassId, enrollment.id],
      );
      migrated += 1;
      continue;
    }
    if (target.rows[0].learning_mode === "live" && target.rows[0].status === "active") {
      // The learner already has stronger Live access to the new source. Remove
      // the obsolete Record projection so the unique class enrollment remains valid.
      await client.query("DELETE FROM class_enrollments WHERE id = $1", [enrollment.id]);
      migrated += 1;
      continue;
    }
    throw new SyncValidationError(
      `Không thể đổi lớp nguồn RECORDING vì học viên ${enrollment.user_id} đã có ghi danh khác ở lớp đích`,
    );
  }
  return migrated;
};

const assertEmailAvailableForUser = async (client, nextEmail, userId, identityLabel) => {
  const conflict = await client.query(
    "SELECT id FROM users WHERE LOWER(email) = LOWER($1) AND id <> $2 FOR UPDATE",
    [nextEmail, userId],
  );
  if (conflict.rows[0]) throw new SyncValidationError(`${identityLabel} đang thuộc tài khoản LMS khác`);
};

const parseTeacher = (payload, occurredAt) => {
  const legacyIds = payload.legacyTeacherSourceIds === undefined ? [] : payload.legacyTeacherSourceIds;
  if (!Array.isArray(legacyIds) || legacyIds.length > 100) {
    throw new SyncValidationError("legacyTeacherSourceIds không hợp lệ");
  }
  const rawHourlyRate = payload.hourlyRate ?? payload.hourly_rate ?? payload.partTimeUnitRate;
  let hourlyRate = null;
  if (rawHourlyRate !== undefined && rawHourlyRate !== null && rawHourlyRate !== "") {
    const parsedRate = Number(rawHourlyRate);
    if (!Number.isFinite(parsedRate) || parsedRate < 0 || parsedRate > 100000000) {
      throw new SyncValidationError("hourlyRate không hợp lệ");
    }
    hourlyRate = parsedRate;
  }
  return {
    teacherSourceId: sourceId(payload.teacherSourceId || payload.externalTeacherId, "teacherSourceId"),
    legacyTeacherSourceIds: legacyIds.map((id) => sourceId(id, "legacyTeacherSourceIds")),
    teacherCode: optionalText(payload.teacherCode || payload.employeeCode, 50, "teacherCode"),
    fullName: text(payload.fullName, 160, "fullName"),
    email: email(payload.email),
    phone: optionalText(payload.phone, 50, "phone"),
    position: optionalText(payload.position, 100, "position"),
    department: optionalText(payload.department, 100, "department"),
    hourlyRate,
    status: enumValue(payload.accountStatus, ACCOUNT_STATUSES, "active", "accountStatus"),
    sourceUpdatedAt: sourceDate(payload, occurredAt),
  };
};

const syncTeacher = async (client, event) => {
  const input = parseTeacher(event.payload, event.occurredAt);
  const sourceIds = [input.teacherSourceId, ...input.legacyTeacherSourceIds].map(lower);
  const bySource = await client.query(
    `SELECT id, role, email, management_staff_source_id, management_source_updated_at
     FROM users WHERE LOWER(management_staff_source_id) = ANY($1::text[])
     ORDER BY CASE WHEN LOWER(management_staff_source_id) = LOWER($2) THEN 0 ELSE 1 END, id
     LIMIT 1 FOR UPDATE`,
    [sourceIds, input.teacherSourceId],
  );
  let user = bySource.rows[0];
  if (!user) {
    const byEmail = await client.query(
      `SELECT id, role, management_staff_source_id, management_source_updated_at
       FROM users WHERE LOWER(email) = LOWER($1) FOR UPDATE`,
      [input.email],
    );
    user = byEmail.rows[0] || null;
    if (user?.management_staff_source_id && lower(user.management_staff_source_id) !== lower(input.teacherSourceId) &&
        !input.legacyTeacherSourceIds.some((id) => lower(id) === lower(user.management_staff_source_id))) {
      throw new SyncValidationError("Email đã liên kết với giáo viên Management khác");
    }
  }

  if (user && !sameOrNewer(user.management_source_updated_at, input.sourceUpdatedAt)) {
    return { action: "teacher.stale_ignored", entityType: "user", entityId: Number(user.id), data: { teacherSourceId: input.teacherSourceId } };
  }

  const locked = input.status !== "active";
  if (user) {
    await assertEmailAvailableForUser(client, input.email, user.id, "Email giáo viên");
    const updated = await client.query(
      `UPDATE users
       SET google_id = CASE WHEN LOWER(email) <> LOWER($1) THEN NULL ELSE google_id END,
           oauth_provider = CASE WHEN LOWER(email) <> LOWER($1) THEN 'local'::oauth_provider ELSE oauth_provider END,
           email_verified = CASE WHEN LOWER(email) <> LOWER($1) THEN FALSE ELSE email_verified END,
           email = $1, management_staff_source_id = $2, management_display_name = $3,
           is_management_managed = TRUE, lms_account_status = $4,
           management_source_updated_at = $5, is_locked = $6,
           role = (CASE WHEN role = 'admin' THEN 'admin' ELSE 'creator' END)::user_role,
           teacher_code = COALESCE($7, teacher_code),
           management_phone = COALESCE($8, management_phone),
           position = COALESCE($9, position),
           department = COALESCE($10, department),
           hourly_rate = COALESCE($11, hourly_rate),
           updated_at = NOW()
       WHERE id = $12
       RETURNING id, role, management_staff_source_id, management_display_name, lms_account_status, teacher_code, position, department, management_phone, hourly_rate`,
      [input.email, input.teacherSourceId, input.fullName, input.status, input.sourceUpdatedAt, locked, input.teacherCode, input.phone, input.position, input.department, input.hourlyRate, user.id],
    );
    return { action: "teacher.synced", entityType: "user", entityId: Number(user.id), data: updated.rows[0] };
  }

  const username = await createManagedUsername(client, "teacher", input.teacherSourceId, { email: input.email, fullName: input.fullName });
  const created = await client.query(
    `INSERT INTO users
       (username, email, password_hash, role, email_verified, is_locked,
        management_staff_source_id, management_display_name, is_management_managed,
        lms_account_status, management_source_updated_at, lms_provisioned_at,
        teacher_code, management_phone, position, department, hourly_rate)
     VALUES ($1, $2, NULL, 'creator', FALSE, $3, $4, $5, TRUE, $6, $7, NOW(), $8, $9, $10, $11, COALESCE($12, 0))
     RETURNING id, role, management_staff_source_id, management_display_name, lms_account_status, teacher_code, position, department, management_phone, hourly_rate`,
    [username, input.email, locked, input.teacherSourceId, input.fullName, input.status, input.sourceUpdatedAt, input.teacherCode, input.phone, input.position, input.department, input.hourlyRate],
  );
  return { action: "teacher.synced", entityType: "user", entityId: Number(created.rows[0].id), data: created.rows[0] };
};

const parseCourse = (payload, occurredAt) => ({
  courseSourceId: sourceId(payload.courseSourceId, "courseSourceId"),
  title: text(payload.title, 255, "title"),
  description: learnerSafeDescription(payload.description),
  category: optionalText(payload.category, 50, "category") || "CSCA",
  level: enumValue(payload.level, COURSE_LEVELS, "beginner", "level"),
  price: optionalPrice(payload.priceVnd ?? payload.price, payload.priceVnd !== undefined ? "priceVnd" : "price"),
  teacherSourceId: sourceId(payload.teacherSourceId || payload.ownerTeacherSourceId, "teacherSourceId"),
  isPublished: payload.isPublished !== undefined ? payload.isPublished === true : undefined,
  sourceUpdatedAt: sourceDate(payload, occurredAt),
});

const syncCourse = async (client, event) => {
  const input = parseCourse(event.payload, event.occurredAt);
  const teacher = await findTeacher(client, input.teacherSourceId);
  const existing = await client.query(
    `SELECT id, management_source_updated_at
     FROM courses WHERE LOWER(external_course_id) = LOWER($1) FOR UPDATE`,
    [input.courseSourceId],
  );
  const course = existing.rows[0];
  if (course && !sameOrNewer(course.management_source_updated_at, input.sourceUpdatedAt)) {
    return { action: "course.stale_ignored", entityType: "course", entityId: Number(course.id), data: { courseSourceId: input.courseSourceId } };
  }

  if (course) {
    const updated = await client.query(
      `UPDATE courses
       SET name = $1, title = $1, description = $2, category = $3, level = $4,
           author_id = $5, is_published = $6, is_free = FALSE,
           price = COALESCE($7, price),
           is_management_managed = TRUE, management_source_updated_at = $8
       WHERE id = $9
       RETURNING id, external_course_id, title, is_published`,
      [input.title, input.description, input.category, input.level, teacher.id, input.isPublished, input.price, input.sourceUpdatedAt, course.id],
    );
    await recordCourseCatalogMutation({
      db: client,
      courseId: course.id,
      eventType: updated.rows[0]?.is_published ? "course.published" : "course.upserted",
      correlationId: event.eventId || event.idempotencyKey || null,
    });
    return { action: "course.synced", entityType: "course", entityId: Number(course.id), data: updated.rows[0] };
  }

  const created = await client.query(
    `INSERT INTO courses
     (name, title, slug, description, category, level, author_id, is_published,
        is_free, price, external_course_id, is_management_managed, management_source_updated_at)
     VALUES ($1, $1, $2, $3, $4, $5, $6, $7, FALSE, $8, $9, TRUE, $10)
     RETURNING id, external_course_id, title, is_published`,
    [input.title, safeSlug("moly", input.courseSourceId), input.description, input.category,
      input.level, teacher.id, input.isPublished, input.price ?? 0, input.courseSourceId, input.sourceUpdatedAt],
  );
  await recordCourseCatalogMutation({
    db: client,
    courseId: created.rows[0].id,
    eventType: created.rows[0]?.is_published ? "course.published" : "course.upserted",
    correlationId: event.eventId || event.idempotencyKey || null,
  });
  return { action: "course.synced", entityType: "course", entityId: Number(created.rows[0].id), data: created.rows[0] };
};

const parseClass = (payload, occurredAt) => {
  const learningMode = enumValue(
    String(payload.learningMode || payload.classType || "live").toLowerCase(),
    LEARNING_MODES,
    "live",
    "learningMode",
  );
  const sourceClassSourceId = optionalText(
    payload.sourceClassSourceId || payload.mainClassSourceId,
    128,
    "sourceClassSourceId",
  );
  const rawRecordingContentMode = optionalText(
    payload.recordingContentMode,
    30,
    "recordingContentMode",
  );
  let recordingContentMode = null;
  if (learningMode === "live") {
    if (rawRecordingContentMode) {
      throw new SyncValidationError("Lớp LIVE không được cấu hình recordingContentMode");
    }
    if (sourceClassSourceId) {
      throw new SyncValidationError("Lớp LIVE không được cấu hình sourceClassSourceId");
    }
  } else {
    recordingContentMode = rawRecordingContentMode
      ? rawRecordingContentMode.toUpperCase()
      : "MIRROR";
    if (!RECORDING_CONTENT_MODES.has(recordingContentMode)) {
      throw new SyncValidationError("recordingContentMode không hợp lệ (chỉ chấp nhận MIRROR hoặc INDEPENDENT)");
    }
    if (recordingContentMode === "MIRROR" && !sourceClassSourceId) {
      throw new SyncValidationError("Lớp RECORDING phải chọn sourceClassSourceId của lớp chính");
    }
    if (recordingContentMode === "INDEPENDENT" && sourceClassSourceId) {
      throw new SyncValidationError("Lớp RECORDING chế độ INDEPENDENT không được có sourceClassSourceId");
    }
  }
  return {
    classSourceId: sourceId(payload.classSourceId, "classSourceId"),
    courseSourceId: sourceId(payload.courseSourceId, "courseSourceId"),
    title: text(payload.title, 255, "title"),
    description: learnerSafeDescription(payload.description),
    price: optionalPrice(payload.priceVnd ?? payload.price, payload.priceVnd !== undefined ? "priceVnd" : "price"),
    maxStudents: payload.maxStudents === undefined ? 30 : Number(payload.maxStudents),
    status: enumValue(payload.status, CLASS_STATUSES, "active", "status"),
    leadTeacherSourceId: optionalText(payload.leadTeacherSourceId || payload.teacherSourceId, 128, "leadTeacherSourceId"),
    learningMode,
    recordingContentMode,
    sourceClassSourceId,
    sourceUpdatedAt: sourceDate(payload, occurredAt),
  };
};

const setClassTeacher = async (client, {
  liveClassId,
  teacher,
  teacherSourceId,
  teachingRole,
  status,
  sourceUpdatedAt,
  hasHourlyRateOverride = false,
  hourlyRateOverride = null,
}) => {
  if (status === "active" && teachingRole === "lead") {
    const newerLead = await client.query(
      `SELECT id FROM class_teachers
       WHERE live_class_id = $1 AND teacher_id <> $2 AND teaching_role = 'lead' AND status = 'active'
         AND management_source_updated_at > $3
       ORDER BY management_source_updated_at DESC LIMIT 1 FOR UPDATE`,
      [liveClassId, teacher.id, sourceUpdatedAt],
    );
    if (newerLead.rows[0]) return null;
  }
  const result = await client.query(
    `INSERT INTO class_teachers
       (live_class_id, teacher_id, management_teacher_source_id, teaching_role, status, management_source_updated_at, hourly_rate_override)
     VALUES ($1, $2, $3, $4, $5, $6, CASE WHEN $7 THEN $8::numeric(12,2) ELSE NULL END)
     ON CONFLICT (live_class_id, teacher_id) DO UPDATE SET
       management_teacher_source_id = EXCLUDED.management_teacher_source_id,
       teaching_role = EXCLUDED.teaching_role, status = EXCLUDED.status,
       management_source_updated_at = EXCLUDED.management_source_updated_at,
       hourly_rate_override = CASE WHEN $7 THEN $8::numeric(12,2) ELSE class_teachers.hourly_rate_override END
     WHERE class_teachers.management_source_updated_at IS NULL
        OR class_teachers.management_source_updated_at <= EXCLUDED.management_source_updated_at
     RETURNING id, live_class_id, teacher_id, teaching_role, status, hourly_rate_override`,
    [liveClassId, teacher.id, teacherSourceId, teachingRole, status, sourceUpdatedAt, Boolean(hasHourlyRateOverride), hourlyRateOverride],
  );
  const mapping = result.rows[0];
  if (!mapping) return null;

  if (status === "active" && teachingRole === "lead") {
    await client.query(
      `UPDATE class_teachers
       SET status = 'revoked', management_source_updated_at = $3
       WHERE live_class_id = $1 AND teacher_id <> $2
         AND teaching_role = 'lead' AND status = 'active'
         AND (management_source_updated_at IS NULL OR management_source_updated_at <= $3)`,
      [liveClassId, teacher.id, sourceUpdatedAt],
    );
    await client.query("UPDATE live_classes SET instructor_id = $1 WHERE id = $2", [teacher.id, liveClassId]);
  } else {
    const current = await client.query("SELECT instructor_id FROM live_classes WHERE id = $1 FOR UPDATE", [liveClassId]);
    if (String(current.rows[0]?.instructor_id || "") === String(teacher.id)) {
      const replacement = await client.query(
        `SELECT teacher_id FROM class_teachers
         WHERE live_class_id = $1 AND status = 'active' AND teaching_role = 'lead'
         ORDER BY id ASC LIMIT 1`,
        [liveClassId],
      );
      await client.query("UPDATE live_classes SET instructor_id = $1 WHERE id = $2", [replacement.rows[0]?.teacher_id || null, liveClassId]);
    }
  }
  return mapping;
};

const syncClass = async (client, event) => {
  const input = parseClass(event.payload, event.occurredAt);
  const course = await findCourse(client, input.courseSourceId);
  if (!Number.isInteger(input.maxStudents) || input.maxStudents < 1 || input.maxStudents > 1000) {
    throw new SyncValidationError("maxStudents phải từ 1 đến 1000");
  }
  if (input.learningMode === "recording") {
    if (input.price !== null) {
      await client.query(
        "UPDATE courses SET price = $1, is_free = FALSE WHERE id = $2",
        [input.price, course.id],
      );
      await recordCourseCatalogMutation({
        db: client,
        courseId: course.id,
        eventType: "course.upserted",
        correlationId: event.eventId || event.idempotencyKey || null,
      });
    }
    const conflictingLiveClass = await client.query(
      "SELECT id FROM live_classes WHERE LOWER(management_class_source_id) = LOWER($1)",
      [input.classSourceId],
    );
    if (conflictingLiveClass.rows[0]) {
      throw new SyncValidationError("classSourceId đã được dùng cho một lớp LIVE");
    }
    const existingAlias = await client.query(
      `SELECT id, live_class_id, course_id, recording_content_mode, management_source_updated_at
       FROM management_class_learning_aliases
       WHERE LOWER(alias_class_source_id) = LOWER($1) FOR UPDATE`,
      [input.classSourceId],
    );
    if (existingAlias.rows[0] && !sameOrNewer(existingAlias.rows[0].management_source_updated_at, input.sourceUpdatedAt)) {
      return { action: "class.recording_alias.stale_ignored", entityType: "class_learning_alias", entityId: Number(existingAlias.rows[0].id), data: { classSourceId: input.classSourceId } };
    }

    const profileStatus = input.status === "cancelled" ? "archived" : "active";

    if (input.recordingContentMode === "INDEPENDENT") {
      const alias = await client.query(
        `INSERT INTO management_class_learning_aliases
           (alias_class_source_id, source_class_source_id, live_class_id, course_id,
            learning_mode, recording_content_mode, title, status, management_source_updated_at)
         VALUES ($1, NULL, NULL, $2, 'recording', 'INDEPENDENT', $3, $4, $5)
         ON CONFLICT (LOWER(alias_class_source_id)) DO UPDATE SET
           source_class_source_id = NULL,
           live_class_id = NULL,
           course_id = EXCLUDED.course_id,
           recording_content_mode = 'INDEPENDENT',
           title = EXCLUDED.title,
           status = EXCLUDED.status,
           management_source_updated_at = EXCLUDED.management_source_updated_at
         RETURNING id, alias_class_source_id, source_class_source_id, live_class_id,
                   course_id, learning_mode, recording_content_mode, title, status`,
        [input.classSourceId, course.id, input.title, input.status, input.sourceUpdatedAt],
      );
      const profileRes = await client.query(
        `INSERT INTO video_course_profiles
           (course_id, management_class_id, mode, source_live_class_id, status)
         VALUES ($1, $2, 'INDEPENDENT', NULL, $3)
         ON CONFLICT (LOWER(management_class_id)) WHERE management_class_id IS NOT NULL DO UPDATE SET
           course_id = EXCLUDED.course_id,
           mode = 'INDEPENDENT',
           source_live_class_id = NULL,
           status = EXCLUDED.status,
           updated_at = NOW()
         RETURNING id`,
        [course.id, input.classSourceId, profileStatus],
      );
      if (profileRes.rows[0]?.id) {
        await recordProfileCatalogMutation({
          db: client,
          profileId: profileRes.rows[0].id,
          courseId: course.id,
          eventType: profileStatus === "archived" ? "profile.tombstoned" : "profile.upserted",
          deleted: profileStatus === "archived",
          correlationId: event.eventId || event.idempotencyKey || null,
        });
      }
      return {
        action: "class.recording_alias.synced",
        entityType: "class_learning_alias",
        entityId: Number(alias.rows[0].id),
        data: { ...alias.rows[0], migratedEnrollmentCount: 0 },
      };
    }

    const sourceClass = await findClass(client, input.sourceClassSourceId);
    const sourceCourse = await client.query("SELECT course_id, status FROM live_classes WHERE id = $1", [sourceClass.id]);
    if (sourceCourse.rows[0]?.status === "cancelled") {
      throw new SyncValidationError("Lớp RECORDING không được ánh xạ tới lớp nguồn đã hủy");
    }
    const alias = await client.query(
      `INSERT INTO management_class_learning_aliases
         (alias_class_source_id, source_class_source_id, live_class_id, course_id,
          learning_mode, recording_content_mode, title, status, management_source_updated_at)
       VALUES ($1, $2, $3, $4, 'recording', 'MIRROR', $5, $6, $7)
       ON CONFLICT (LOWER(alias_class_source_id)) DO UPDATE SET
         source_class_source_id = EXCLUDED.source_class_source_id,
         live_class_id = EXCLUDED.live_class_id,
         course_id = EXCLUDED.course_id,
         recording_content_mode = 'MIRROR',
         title = EXCLUDED.title,
         status = EXCLUDED.status,
         management_source_updated_at = EXCLUDED.management_source_updated_at
       RETURNING id, alias_class_source_id, source_class_source_id, live_class_id,
                 course_id, learning_mode, recording_content_mode, title, status`,
      [input.classSourceId, input.sourceClassSourceId, sourceClass.id, course.id, input.title, input.status, input.sourceUpdatedAt],
    );
    const mirrorProfileRes = await client.query(
      `INSERT INTO video_course_profiles
         (course_id, management_class_id, mode, source_live_class_id, status)
       VALUES ($1, $2, 'MIRROR', $3, $4)
       ON CONFLICT (LOWER(management_class_id)) WHERE management_class_id IS NOT NULL DO UPDATE SET
         course_id = EXCLUDED.course_id,
         mode = 'MIRROR',
         source_live_class_id = EXCLUDED.source_live_class_id,
         status = EXCLUDED.status,
         updated_at = NOW()
       RETURNING id`,
      [course.id, input.classSourceId, sourceClass.id, profileStatus],
    );
    if (mirrorProfileRes.rows[0]?.id) {
      await recordProfileCatalogMutation({
        db: client,
        profileId: mirrorProfileRes.rows[0].id,
        courseId: course.id,
        eventType: profileStatus === "archived" ? "profile.tombstoned" : "profile.upserted",
        deleted: profileStatus === "archived",
        correlationId: event.eventId || event.idempotencyKey || null,
      });
    }
    const migratedEnrollmentCount = await migrateRecordingAliasEnrollments(client, {
      aliasId: alias.rows[0].id,
      previousLiveClassId: existingAlias.rows[0]?.live_class_id,
      nextLiveClassId: sourceClass.id,
    });
    return {
      action: "class.recording_alias.synced",
      entityType: "class_learning_alias",
      entityId: Number(alias.rows[0].id),
      data: { ...alias.rows[0], migratedEnrollmentCount },
    };
  }

  const conflictingAlias = await client.query(
    "SELECT id FROM management_class_learning_aliases WHERE LOWER(alias_class_source_id) = LOWER($1)",
    [input.classSourceId],
  );
  if (conflictingAlias.rows[0]) throw new SyncValidationError("classSourceId đã được dùng cho một lớp RECORDING");
  const leadTeacher = input.leadTeacherSourceId ? await findTeacher(client, input.leadTeacherSourceId) : null;
  const existing = await client.query(
    `SELECT id, management_source_updated_at, management_approval_status
     FROM live_classes WHERE LOWER(management_class_source_id) = LOWER($1) FOR UPDATE`,
    [input.classSourceId],
  );
  const liveClass = existing.rows[0];
  if (liveClass && !sameOrNewer(liveClass.management_source_updated_at, input.sourceUpdatedAt)) {
    return { action: "class.stale_ignored", entityType: "live_class", entityId: Number(liveClass.id), data: { classSourceId: input.classSourceId } };
  }

  let row;
  if (liveClass) {
    const effectiveStatus = liveClass.management_approval_status === "pending" ? "pending_approval"
      : liveClass.management_approval_status === "rejected" ? "cancelled" : input.status;
    const updated = await client.query(
      `UPDATE live_classes
       SET title = $1, course_id = $2, description = $3, max_students = $4, status = $5,
           management_course_source_id = $6, management_source_updated_at = $7,
           management_requested_status = $9
       WHERE id = $8
       RETURNING id, title, course_id, management_class_source_id, management_course_source_id, status`,
      [input.title, course.id, input.description, input.maxStudents, effectiveStatus,
        input.courseSourceId, input.sourceUpdatedAt, liveClass.id, input.status],
    );
    row = updated.rows[0];
  } else {
    const created = await client.query(
      `INSERT INTO live_classes
         (title, course_id, instructor_id, description, max_students, status,
          management_class_source_id, management_course_source_id, management_source_updated_at,
          management_approval_status, management_requested_status)
       VALUES ($1, $2, $3, $4, $5, 'pending_approval', $6, $7, $8, 'pending', $9)
       RETURNING id, title, course_id, management_class_source_id, management_course_source_id, status`,
      [input.title, course.id, leadTeacher?.id || null, input.description, input.maxStudents,
        input.classSourceId, input.courseSourceId, input.sourceUpdatedAt, input.status],
    );
    row = created.rows[0];
  }
  if (leadTeacher) {
    await setClassTeacher(client, {
      liveClassId: row.id, teacher: leadTeacher, teacherSourceId: input.leadTeacherSourceId,
      teachingRole: "lead", status: "active", sourceUpdatedAt: input.sourceUpdatedAt,
    });
  }
  return { action: "class.synced", entityType: "live_class", entityId: Number(row.id), data: row };
};

const syncCurriculumReference = async (client, event) => {
  const input = parseCurriculumReference(event.payload, event.occurredAt);
  const profile = (
    await client.query(
      `SELECT id, course_id, mode, source_live_class_id, status
       FROM video_course_profiles
       WHERE LOWER(management_class_id) = LOWER($1)
         AND deleted_at IS NULL
       LIMIT 1
       FOR UPDATE`,
      [input.classSourceId],
    )
  ).rows[0];
  if (!profile) {
    throw new SyncDependencyError(`Thiếu profile Record độc lập ${input.classSourceId}`);
  }
  if (profile.mode !== "INDEPENDENT" || profile.source_live_class_id !== null) {
    throw new SyncValidationError("Chỉ profile INDEPENDENT không gắn lớp nguồn mới được tái sử dụng giáo trình");
  }

  const sourceClass = (
    await client.query(
      `SELECT id, status
       FROM live_classes
       WHERE LOWER(management_class_source_id) = LOWER($1)
       LIMIT 1`,
      [input.contentSourceClassSourceId],
    )
  ).rows[0];
  if (!sourceClass) {
    throw new SyncDependencyError(`Thiếu lớp nội dung nguồn ${input.contentSourceClassSourceId}`);
  }
  if (sourceClass.status === "cancelled") {
    throw new SyncValidationError("Không thể tái sử dụng giáo trình của lớp đã hủy");
  }

  const existing = (
    await client.query(
      `SELECT id, source_updated_at
       FROM recording_curriculum_references
       WHERE video_course_profile_id = $1
       FOR UPDATE`,
      [profile.id],
    )
  ).rows[0];
  if (existing && !sameOrNewer(existing.source_updated_at, input.sourceUpdatedAt)) {
    return {
      action: "class.curriculum.link.stale_ignored",
      entityType: "recording_curriculum_reference",
      entityId: Number(existing.id),
      data: { classSourceId: input.classSourceId },
    };
  }

  const saved = (
    await client.query(
      `INSERT INTO recording_curriculum_references
         (video_course_profile_id, destination_management_class_id,
          source_live_class_id, source_management_class_id, include_videos,
          excluded_session_source_ids, source_updated_at)
       VALUES ($1, $2, $3, $4, FALSE, $5::jsonb, $6)
       ON CONFLICT (video_course_profile_id) DO UPDATE SET
         destination_management_class_id = EXCLUDED.destination_management_class_id,
         source_live_class_id = EXCLUDED.source_live_class_id,
         source_management_class_id = EXCLUDED.source_management_class_id,
         include_videos = FALSE,
         excluded_session_source_ids = EXCLUDED.excluded_session_source_ids,
         source_updated_at = EXCLUDED.source_updated_at
       WHERE recording_curriculum_references.source_updated_at <= EXCLUDED.source_updated_at
       RETURNING id, video_course_profile_id, destination_management_class_id,
                 source_live_class_id, source_management_class_id, include_videos,
                 excluded_session_source_ids, source_updated_at`,
      [
        profile.id,
        input.classSourceId,
        sourceClass.id,
        input.contentSourceClassSourceId,
        JSON.stringify(input.excludedSessionSourceIds),
        input.sourceUpdatedAt,
      ],
    )
  ).rows[0];

  const excludedKeys = new Set(input.excludedSessionSourceIds.map((id) => lower(id)));
  const sourceSessions = await client.query(
    `SELECT id, management_session_source_id, title
     FROM class_sessions
     WHERE live_class_id = $1 AND status <> 'cancelled'`,
    [sourceClass.id],
  );
  for (const session of sourceSessions.rows) {
    if (excludedKeys.has(lower(session.management_session_source_id))) continue;
    await client.query(
      `INSERT INTO recording_curriculum_unit_overrides
         (curriculum_reference_id, source_class_session_id, slice_key, is_published_override)
       VALUES ($1, $2, 'default', $3)
       ON CONFLICT (curriculum_reference_id, source_class_session_id, slice_key) DO UPDATE SET
         is_published_override = FALSE
       WHERE EXCLUDED.is_published_override = FALSE
         AND recording_curriculum_unit_overrides.is_published_override IS DISTINCT FROM FALSE`,
      [
        saved.id,
        session.id,
        shouldHideRecordLessonByDefault(session.title) ? false : null,
      ],
    );
  }

  await safeRecordCurriculumMutation({
    db: client,
    courseId: profile.course_id,
    profileId: profile.id,
    correlationId: event.eventId || event.correlationId || null,
  });

  return {
    action: "class.curriculum.linked",
    entityType: "recording_curriculum_reference",
    entityId: Number(saved.id),
    data: saved,
  };
};

const parseCalendarSchedule = (payload, event) => {
  const startDate = calendarDate(payload.startDate, "startDate");
  const endDate = calendarDate(payload.endDate, "endDate");
  const startTime = calendarTime(payload.startTime, "startTime");
  const endTime = calendarTime(payload.endTime, "endTime");
  const day = Number(payload.dayOfWeek);
  if (endDate < startDate) throw new SyncValidationError("endDate phải sau startDate");
  if (endTime <= startTime) throw new SyncValidationError("endTime phải sau startTime");
  if (payload.dayOfWeek === null || payload.dayOfWeek === undefined
    || !Number.isInteger(day) || day < 0 || day > 6) {
    throw new SyncValidationError("dayOfWeek phải từ 0 đến 6");
  }
  return {
    classSourceId: sourceId(payload.classSourceId, "classSourceId"),
    scheduleSourceId: sourceId(payload.scheduleSourceId, "scheduleSourceId"),
    lmsScheduleId: optionalLmsId(payload.lmsScheduleId, "lmsScheduleId"),
    title: optionalText(payload.title, 255, "title"),
    dayOfWeek: day === 0 ? 7 : day,
    startTime, endTime, startDate, endDate,
    timezone: calendarTimezone(payload.timezone),
    meetingUrl: optionalText(payload.meetingUrl, 1000, "meetingUrl"),
    sourceUpdatedAt: sourceDate(payload, event.occurredAt),
  };
};

const syncCalendarSchedule = async (client, event) => {
  const input = parseCalendarSchedule(event.payload, event);
  const liveClass = await findClass(client, input.classSourceId);
  const existingResult = await client.query(
    `SELECT * FROM class_schedules WHERE LOWER(management_schedule_source_id) = LOWER($1) FOR UPDATE`,
    [input.scheduleSourceId],
  );
  let existing = existingResult.rows[0];
  if (!existing && input.lmsScheduleId) {
    const adoption = await client.query(
      `SELECT * FROM class_schedules WHERE id = $1 AND live_class_id = $2
         AND management_schedule_source_id IS NULL FOR UPDATE`,
      [input.lmsScheduleId, liveClass.id],
    );
    existing = adoption.rows[0];
  }
  if (existing && Number(existing.live_class_id) !== Number(liveClass.id)) {
    throw new SyncValidationError("scheduleSourceId đã thuộc lớp khác");
  }
  if (existing && new Date(existing.management_source_updated_at).getTime() >= input.sourceUpdatedAt.getTime()) {
    return { action: "class.schedule.stale_ignored", entityType: "class_schedule", entityId: Number(existing.id), data: { scheduleSourceId: input.scheduleSourceId } };
  }
  const archived = event.eventType === "class.schedule.archived";
  if (archived && !existing) throw new SyncDependencyError(`Chưa có lịch Management ${input.scheduleSourceId}`);
  const title = input.title || `${liveClass.title} — Lịch học định kỳ`;
  const changed = !existing || Number(existing.day_of_week) !== input.dayOfWeek
    || existing.start_time !== input.startTime || existing.end_time !== input.endTime
    || dbDateOnly(existing.start_date) !== input.startDate
    || dbDateOnly(existing.end_date) !== input.endDate
    || existing.timezone !== input.timezone;
  const result = existing
    ? await client.query(
      `UPDATE class_schedules SET title = $1, day_of_week = $2, start_time = $3, end_time = $4,
         start_date = $5, end_date = $6, timezone = $7, status = $8,
         management_meeting_url = $9, management_source_updated_at = $10,
         management_schedule_source_id = $11, version = version + 1
       WHERE id = $12 RETURNING *`,
      [title, input.dayOfWeek, input.startTime, input.endTime, input.startDate, input.endDate,
        input.timezone, archived ? "archived" : "active", input.meetingUrl, input.sourceUpdatedAt,
        input.scheduleSourceId, existing.id],
    )
    : await client.query(
      `INSERT INTO class_schedules
         (live_class_id, title, day_of_week, start_time, end_time, start_date, end_date,
          timezone, management_meeting_url, management_schedule_source_id, management_source_updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING *`,
      [liveClass.id, title, input.dayOfWeek, input.startTime, input.endTime, input.startDate,
        input.endDate, input.timezone, input.meetingUrl, input.scheduleSourceId, input.sourceUpdatedAt],
    );
  const schedule = result.rows[0];
  if (archived || changed) {
    // Keep attended and completed lessons as history. Replace only untouched future occurrences.
    await client.query(
      `UPDATE class_sessions cs SET status = 'cancelled', version = version + 1,
         change_reason = 'Lịch quản lý đã thay đổi', changed_at = NOW()
       WHERE cs.schedule_id = $1 AND cs.start_time >= NOW() AND cs.status = 'scheduled'
         AND ($2::boolean OR cs.management_session_source_id IS NULL)
         AND NOT EXISTS (SELECT 1 FROM class_attendance ca WHERE ca.session_id = cs.id)`,
      [schedule.id, archived],
    );
  }
  if (!archived) {
    await client.query(
      `WITH occurrences AS (
         SELECT occurrence::date AS lesson_date FROM generate_series(
           GREATEST($3::date, (CURRENT_TIMESTAMP AT TIME ZONE $8)::date), $4::date,
           INTERVAL '1 day') occurrence
         WHERE EXTRACT(ISODOW FROM occurrence)::int = $5
       )
       INSERT INTO class_sessions
         (live_class_id, schedule_id, title, meet_url, start_time, end_time, status,
          original_start_at, original_end_at)
       SELECT $1, $2, $9, $10,
         ((lesson_date + $6::time) AT TIME ZONE $8),
         ((lesson_date + $7::time) AT TIME ZONE $8), 'scheduled',
         ((lesson_date + $6::time) AT TIME ZONE $8),
         ((lesson_date + $7::time) AT TIME ZONE $8)
       FROM occurrences
       WHERE NOT EXISTS (
         SELECT 1 FROM class_sessions cs WHERE cs.live_class_id = $1 AND (
           (cs.status <> 'cancelled' AND cs.start_time = ((lesson_date + $6::time) AT TIME ZONE $8))
           OR (cs.management_session_source_id IS NOT NULL
             AND COALESCE(cs.original_start_at, cs.start_time) = ((lesson_date + $6::time) AT TIME ZONE $8))
         ))`,
      [liveClass.id, schedule.id, input.startDate, input.endDate, input.dayOfWeek,
        input.startTime, input.endTime, input.timezone, title, input.meetingUrl],
    );
    await client.query(
      `UPDATE class_sessions SET title = $2, meet_url = $3, version = version + 1
       WHERE schedule_id = $1 AND management_session_source_id IS NULL
         AND status = 'scheduled' AND start_time >= NOW()
         AND (title IS DISTINCT FROM $2 OR meet_url IS DISTINCT FROM $3)`,
      [schedule.id, title, input.meetingUrl],
    );
  }
  return { action: archived ? "class.schedule.archived" : "class.schedule.synced", entityType: "class_schedule", entityId: Number(schedule.id), data: { scheduleSourceId: input.scheduleSourceId } };
};

export const syncCalendarSession = async (client, event) => {
  const payload = event.payload;
  const previousTimingValues = [payload.previousLessonDate, payload.previousStartTime, payload.previousEndTime];
  const hasPreviousTiming = previousTimingValues.some((value) => value !== undefined && value !== null && value !== "");
  if (hasPreviousTiming && !previousTimingValues.every((value) => value !== undefined && value !== null && value !== "")) {
    throw new SyncValidationError("Ngày và giờ cũ của buổi học phải được gửi đầy đủ");
  }
  const input = {
    classSourceId: sourceId(payload.classSourceId, "classSourceId"),
    sessionSourceId: sourceId(payload.sessionSourceId, "sessionSourceId"),
    lmsSessionId: optionalLmsId(payload.lmsSessionId, "lmsSessionId"),
    expectedLmsVersion: payload.expectedLmsVersion == null ? null : Number(payload.expectedLmsVersion),
    scheduleSourceId: payload.scheduleSourceId == null ? null : sourceId(payload.scheduleSourceId, "scheduleSourceId"),
    lmsScheduleId: optionalLmsId(payload.lmsScheduleId, "lmsScheduleId"),
    lessonDate: calendarDate(payload.lessonDate, "lessonDate"),
    startTime: calendarTime(payload.startTime, "startTime"),
    endTime: calendarTime(payload.endTime, "endTime"),
    previousLessonDate: hasPreviousTiming ? calendarDate(payload.previousLessonDate, "previousLessonDate") : null,
    previousStartTime: hasPreviousTiming ? calendarTime(payload.previousStartTime, "previousStartTime") : null,
    previousEndTime: hasPreviousTiming ? calendarTime(payload.previousEndTime, "previousEndTime") : null,
    timezone: calendarTimezone(payload.timezone),
    title: optionalText(payload.title, 255, "title"),
    meetingUrl: optionalText(payload.meetingUrl, 1000, "meetingUrl"),
    changeReason: optionalText(payload.changeReason, 2000, "changeReason"),
    sessionKind: normalizeSessionKind(payload.sessionKind),
    replacementForSessionSourceId: payload.replacementForSessionSourceId == null
      ? null : sourceId(payload.replacementForSessionSourceId, "replacementForSessionSourceId"),
    curriculumAction: String(payload.curriculumAction || "none").trim().toLowerCase(),
    extendCourse: payload.extendCourse !== false,
    sourceUpdatedAt: sourceDate(payload, event.occurredAt),
  };
  if (!input.sessionKind) throw new SyncValidationError("sessionKind không hợp lệ");
  if (input.sessionKind === "curriculum_insert" || input.curriculumAction === "insert") {
    throw new SyncValidationError("Chèn buổi giáo trình chưa được hỗ trợ; hãy dùng supplemental hoặc makeup");
  }
  if (!["none", "append", "fillcancelled", "shiftforward"].includes(input.curriculumAction)) {
    throw new SyncValidationError("curriculumAction không hợp lệ");
  }
  if (input.endTime <= input.startTime) throw new SyncValidationError("endTime phải sau startTime");
  if (input.previousEndTime && input.previousEndTime <= input.previousStartTime) {
    throw new SyncValidationError("previousEndTime phải sau previousStartTime");
  }
  if (input.expectedLmsVersion !== null && (!Number.isSafeInteger(input.expectedLmsVersion) || input.expectedLmsVersion < 1)) {
    throw new SyncValidationError("expectedLmsVersion không hợp lệ");
  }
  const liveClass = await findClass(client, input.classSourceId);
  let schedule = null;
  if (input.scheduleSourceId) {
    const result = await client.query(
      `SELECT id, live_class_id FROM class_schedules WHERE LOWER(management_schedule_source_id) = LOWER($1) FOR UPDATE`,
      [input.scheduleSourceId],
    );
    schedule = result.rows[0];
    if (!schedule) throw new SyncDependencyError(`Chưa có lịch Management ${input.scheduleSourceId}`);
    if (Number(schedule.live_class_id) !== Number(liveClass.id)) throw new SyncValidationError("Lịch không thuộc lớp này");
  }
  if (input.lmsScheduleId) {
    const result = await client.query(
      `SELECT id, live_class_id FROM class_schedules WHERE id = $1 FOR UPDATE`,
      [input.lmsScheduleId],
    );
    if (!result.rows[0] || Number(result.rows[0].live_class_id) !== Number(liveClass.id)) {
      throw new SyncValidationError("Lịch LMS không thuộc lớp này");
    }
    if (schedule && Number(schedule.id) !== Number(result.rows[0].id)) {
      throw new SyncValidationError("Hai mã lịch cố định không khớp");
    }
    schedule = result.rows[0];
  }
  const timing = await client.query(
    `SELECT (($1::date + $2::time) AT TIME ZONE $4) AS starts_at,
            (($1::date + $3::time) AT TIME ZONE $4) AS ends_at`,
    [input.lessonDate, input.startTime, input.endTime, input.timezone],
  );
  const startsAt = timing.rows[0].starts_at;
  const endsAt = timing.rows[0].ends_at;
  let previousStartsAt = null;
  let previousEndsAt = null;
  if (input.previousLessonDate) {
    const previousTiming = await client.query(
      `SELECT (($1::date + $2::time) AT TIME ZONE $4) AS starts_at,
              (($1::date + $3::time) AT TIME ZONE $4) AS ends_at`,
      [input.previousLessonDate, input.previousStartTime, input.previousEndTime, input.timezone],
    );
    previousStartsAt = previousTiming.rows[0].starts_at;
    previousEndsAt = previousTiming.rows[0].ends_at;
  }
  const existingResult = await client.query(
    `SELECT * FROM class_sessions WHERE LOWER(management_session_source_id) = LOWER($1) FOR UPDATE`,
    [input.sessionSourceId],
  );
  let existing = existingResult.rows[0];
  if (!existing && input.lmsSessionId) {
    const adoption = await client.query(
      `SELECT * FROM class_sessions WHERE id = $1 AND live_class_id = $2
         AND management_session_source_id IS NULL FOR UPDATE`,
      [input.lmsSessionId, liveClass.id],
    );
    existing = adoption.rows[0];
  }
  if (!existing && schedule && previousStartsAt) {
    // Adopt the generated occurrence at its old time so moving 17 -> 16
    // updates one row instead of leaving the 17th behind and inserting another.
    const previousOccurrence = await client.query(
      `SELECT * FROM class_sessions WHERE live_class_id = $1 AND schedule_id = $2
         AND (start_time = $3 OR original_start_at = $3)
         AND management_session_source_id IS NULL
       ORDER BY CASE WHEN status = 'scheduled' THEN 0 ELSE 1 END, id LIMIT 1 FOR UPDATE`,
      [liveClass.id, schedule.id, previousStartsAt],
    );
    existing = previousOccurrence.rows[0];
  }
  if (!existing && schedule) {
    // A schedule event already generated this occurrence; attach its source identity.
    const generated = await client.query(
      `SELECT * FROM class_sessions WHERE live_class_id = $1 AND schedule_id = $2
         AND start_time = $3 AND management_session_source_id IS NULL
       ORDER BY CASE WHEN status = 'scheduled' THEN 0 ELSE 1 END, id LIMIT 1 FOR UPDATE`,
      [liveClass.id, schedule.id, startsAt],
    );
    existing = generated.rows[0];
  }
  if (existing && Number(existing.live_class_id) !== Number(liveClass.id)) throw new SyncValidationError("sessionSourceId đã thuộc lớp khác");
  if (existing && input.lmsSessionId && Number(existing.id) !== Number(input.lmsSessionId)) {
    throw new SyncValidationError("lmsSessionId không khớp với sessionSourceId");
  }
  if (existing && input.expectedLmsVersion !== null && Number(existing.version) !== input.expectedLmsVersion) {
    await enqueueManagementCalendarDelivery(client, {
      managementClassId: input.classSourceId,
      eventType: existing.status === "cancelled" ? "lms.session.cancelled" : "lms.session.upserted",
      lmsSession: existing,
      correlationId: `management-session-conflict:${existing.id}:v${existing.version || 1}`,
    });
    return { action: "class.session.version_conflict", entityType: "class_session", entityId: Number(existing.id), data: { sessionSourceId: input.sessionSourceId } };
  }
  if (existing?.management_source_updated_at
    && new Date(existing.management_source_updated_at).getTime() >= input.sourceUpdatedAt.getTime()) {
    return { action: "class.session.stale_ignored", entityType: "class_session", entityId: Number(existing.id), data: { sessionSourceId: input.sessionSourceId } };
  }
  const status = event.eventType === "class.session.cancelled" ? "cancelled"
    : enumValue(payload.status, new Set(["scheduled", "live", "ended", "cancelled", "rescheduled"]), "scheduled", "status");
  const title = input.title || existing?.title || `${liveClass.title} — Buổi học`;
  const scheduleId = schedule?.id || existing?.schedule_id || null;
  if (schedule && previousStartsAt && new Date(previousStartsAt).getTime() !== new Date(startsAt).getTime()) {
    // Retire any untouched duplicate at the old slot. The moved Management row
    // keeps original_start_at so recurring materialization cannot revive it.
    await client.query(
      `UPDATE class_sessions cs SET status = 'cancelled', version = version + 1,
         change_reason = COALESCE($5, 'Buổi học Management đã được đổi lịch'), changed_at = NOW()
       WHERE cs.live_class_id = $1 AND cs.schedule_id = $2
         AND (cs.start_time = $3 OR cs.original_start_at = $3)
         AND ($4::bigint IS NULL OR cs.id <> $4)
         AND cs.management_session_source_id IS NULL AND cs.status = 'scheduled'
         AND NOT EXISTS (SELECT 1 FROM class_attendance ca WHERE ca.session_id = cs.id)`,
      [liveClass.id, schedule.id, previousStartsAt, existing?.id || null, input.changeReason],
    );
  }
  if (existing && schedule && status !== "cancelled") {
    // A changed recurring pattern can pre-generate the new occurrence before
    // its explicit Management session arrives. Retire that placeholder.
    await client.query(
      `UPDATE class_sessions cs SET status = 'cancelled', version = version + 1,
         change_reason = 'Thay bằng buổi học Management', changed_at = NOW()
       WHERE cs.live_class_id = $1 AND cs.schedule_id = $2 AND cs.start_time = $3
         AND cs.id <> $4 AND cs.management_session_source_id IS NULL AND cs.status = 'scheduled'
         AND NOT EXISTS (SELECT 1 FROM class_attendance ca WHERE ca.session_id = cs.id)`,
      [liveClass.id, schedule.id, startsAt, existing.id],
    );
  }
  const originalStartsAt = existing?.management_session_source_id
    ? (existing.original_start_at || previousStartsAt || startsAt)
    : (previousStartsAt || existing?.original_start_at || startsAt);
  const originalEndsAt = existing?.management_session_source_id
    ? (existing.original_end_at || previousEndsAt || endsAt)
    : (previousEndsAt || existing?.original_end_at || endsAt);
  let replacementForSessionId = existing?.replacement_for_session_id || null;
  if (input.replacementForSessionSourceId) {
    const replacementResult = await client.query(
      `SELECT id, status FROM class_sessions
       WHERE live_class_id = $1 AND LOWER(management_session_source_id) = LOWER($2)
       FOR UPDATE`,
      [liveClass.id, input.replacementForSessionSourceId],
    );
    const replacement = replacementResult.rows[0];
    if (!replacement || replacement.status !== "cancelled") {
      throw new SyncDependencyError("Buổi gốc của buổi học bù chưa được hủy hoặc chưa đồng bộ");
    }
    replacementForSessionId = replacement.id;
  }
  if (input.sessionKind === "makeup" && !replacementForSessionId) {
    throw new SyncValidationError("Buổi học bù phải tham chiếu một buổi đã hủy");
  }
  if (input.sessionKind !== "makeup" && replacementForSessionId) {
    throw new SyncValidationError("Chỉ buổi học bù mới được tham chiếu một buổi đã hủy");
  }
  if (replacementForSessionId && status !== "cancelled") {
    const activeMakeup = await client.query(
      `SELECT 1 FROM class_sessions
       WHERE replacement_for_session_id = $1 AND status <> 'cancelled'
         AND ($2::bigint IS NULL OR id <> $2)
       LIMIT 1`,
      [replacementForSessionId, existing?.id || null],
    );
    if (activeMakeup.rows.length) {
      throw new SyncValidationError("Buổi đã hủy này đã có một buổi học bù đang hoạt động");
    }
  }
  const result = existing
    ? await client.query(
      `UPDATE class_sessions SET schedule_id = $1, title = $2, meet_url = $3,
         start_time = $4, end_time = $5, status = $6::varchar,
         management_session_source_id = $7, management_source_updated_at = $8,
         change_reason = COALESCE($10, change_reason), changed_at = NOW(),
         original_start_at = $11, original_end_at = $12,
         session_kind = $13, replacement_for_session_id = $14,
         is_payable = CASE WHEN $6::varchar = 'cancelled' THEN FALSE ELSE TRUE END,
         cancel_reason = CASE WHEN $6::varchar = 'cancelled' THEN COALESCE($10, cancel_reason) ELSE cancel_reason END,
         cancelled_at = CASE WHEN $6::varchar = 'cancelled' THEN COALESCE(cancelled_at, NOW()) ELSE cancelled_at END,
         version = version + 1, updated_at = NOW()
       WHERE id = $9 RETURNING *`,
      [scheduleId, title, input.meetingUrl, startsAt, endsAt, status,
        input.sessionSourceId, input.sourceUpdatedAt, existing.id, input.changeReason,
        originalStartsAt, originalEndsAt, input.sessionKind, replacementForSessionId],
    )
    : await client.query(
      `INSERT INTO class_sessions
         (live_class_id, schedule_id, title, meet_url, start_time, end_time, status,
          original_start_at, original_end_at, management_session_source_id, management_source_updated_at,
          session_kind, replacement_for_session_id, is_payable, cancel_reason, cancelled_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7::varchar,$10,$11,$8,$9,$12,$13,($7::varchar <> 'cancelled'),$14,
          CASE WHEN $7::varchar = 'cancelled' THEN NOW() ELSE NULL END) RETURNING *`,
      [liveClass.id, scheduleId, title, input.meetingUrl, startsAt, endsAt, status,
        input.sessionSourceId, input.sourceUpdatedAt, originalStartsAt, originalEndsAt,
        input.sessionKind, replacementForSessionId, input.changeReason],
    );
  const session = result.rows[0];
  let curriculumShift = null;
  if (status === "cancelled" && input.curriculumAction === "shiftforward") {
    curriculumShift = await shiftCancelledSessionCurriculum(client, {
      sessionId: session.id,
      operationKey: `management:cancel-shift:${input.sessionSourceId.toLowerCase()}`,
      actorId: null,
      extendCourse: input.extendCourse,
    });
    await enqueueCurriculumShiftCalendarDeliveries(client, {
      managementClassId: input.classSourceId,
      sessionIds: curriculumShift.shiftedSessionIds,
      correlationPrefix: `curriculum-shift:${session.id}`,
    });
  }
  const scheduleChanged = existing && (new Date(existing.start_time).getTime() !== new Date(startsAt).getTime()
    || new Date(existing.end_time).getTime() !== new Date(endsAt).getTime());
  if (scheduleChanged) {
    await client.query(
      `INSERT INTO class_session_change_logs (session_id, schedule_id, scope, before_state, after_state, reason)
       VALUES ($1, $2, 'single', $3::jsonb, $4::jsonb, $5)`,
      [session.id, scheduleId,
        JSON.stringify({ startTime: existing.start_time, endTime: existing.end_time, status: existing.status }),
        JSON.stringify({ startTime: startsAt, endTime: endsAt, status }), input.changeReason],
    );
  }
  await enqueueManagementCalendarDelivery(client, {
    managementClassId: input.classSourceId,
    eventType: status === "cancelled" ? "lms.session.cancelled" : "lms.session.upserted",
    lmsSession: session,
    correlationId: `management-session:${session.id}:v${session.version || 1}`,
  });
  return { action: "class.session.synced", entityType: "class_session", entityId: Number(result.rows[0].id), data: { sessionSourceId: input.sessionSourceId, status, scheduleChanged: Boolean(scheduleChanged), curriculumShift } };
};

const syncClassTeacher = async (client, event) => {
  const payload = event.payload;
  const hasHourlyRateOverride =
    Object.prototype.hasOwnProperty.call(payload, "hourlyRateOverride") ||
    Object.prototype.hasOwnProperty.call(payload, "compensationRate");
  let hourlyRateOverride = null;
  if (hasHourlyRateOverride) {
    const rawOverride = payload.hourlyRateOverride !== undefined
      ? payload.hourlyRateOverride
      : payload.compensationRate;
    if (rawOverride !== null && rawOverride !== undefined && rawOverride !== "") {
      const parsedOverride = Number(rawOverride);
      if (!Number.isFinite(parsedOverride) || parsedOverride < 0 || parsedOverride > 100000000) {
        throw new SyncValidationError("hourlyRateOverride không hợp lệ");
      }
      hourlyRateOverride = parsedOverride > 0 ? parsedOverride : null;
    }
  }
  const input = {
    classSourceId: sourceId(payload.classSourceId, "classSourceId"),
    teacherSourceId: sourceId(payload.teacherSourceId || payload.externalTeacherId, "teacherSourceId"),
    teachingRole: enumValue(payload.teachingRole, TEACHING_ROLES, "co_teacher", "teachingRole"),
    status: enumValue(payload.status, new Set(["active", "revoked"]), "active", "status"),
    sourceUpdatedAt: sourceDate(payload, event.occurredAt),
    hasHourlyRateOverride,
    hourlyRateOverride,
  };
  const liveClass = await findClass(client, input.classSourceId);
  const teacher = await findTeacher(client, input.teacherSourceId);
  const row = await setClassTeacher(client, {
    liveClassId: liveClass.id, teacher, teacherSourceId: input.teacherSourceId,
    teachingRole: input.teachingRole, status: input.status, sourceUpdatedAt: input.sourceUpdatedAt,
    hasHourlyRateOverride: input.hasHourlyRateOverride, hourlyRateOverride: input.hourlyRateOverride,
  });
  return { action: "class.teacher.synced", entityType: "live_class", entityId: Number(liveClass.id), data: row || { staleIgnored: true } };
};

const parseStudent = (payload, occurredAt) => {
  const legacyIds = payload.legacyStudentSourceIds === undefined ? [] : payload.legacyStudentSourceIds;
  if (!Array.isArray(legacyIds) || legacyIds.length > 100) {
    throw new SyncValidationError("legacyStudentSourceIds không hợp lệ");
  }
  return {
    studentSourceId: sourceId(payload.studentSourceId || payload.externalStudentId, "studentSourceId"),
    legacyStudentSourceIds: legacyIds.map((id) => sourceId(id, "legacyStudentSourceIds")),
    studentCode: optionalText(payload.studentCode, 50, "studentCode"),
    classCode: optionalText(payload.classCode, 100, "classCode"),
    classSourceId: optionalText(payload.classSourceId, 128, "classSourceId"),
    fullName: text(payload.fullName, 120, "fullName"),
    email: email(payload.email),
    phone: optionalText(payload.phone, 50, "phone"),
    department: optionalText(payload.department, 100, "department"),
    accountStatus: enumValue(payload.accountStatus, ACCOUNT_STATUSES, "pending_payment", "accountStatus"),
    sourceUpdatedAt: sourceDate(payload, occurredAt),
  };
};

const syncStudent = async (client, event) => {
  const input = parseStudent(event.payload, event.occurredAt);
  const effectiveStudentCode = input.studentCode || input.studentSourceId;
  const effectiveClassId = input.classSourceId || input.classCode;
  const sourceIds = [input.studentSourceId, ...input.legacyStudentSourceIds, input.studentCode].filter(Boolean).map(lower);
  const bySource = await client.query(
    `SELECT id, role, email, external_student_id, management_source_updated_at
     FROM users WHERE LOWER(external_student_id) = ANY($1::text[])
     ORDER BY CASE WHEN LOWER(external_student_id) = LOWER($2) THEN 0 ELSE 1 END, id
     LIMIT 1 FOR UPDATE`,
    [sourceIds, effectiveStudentCode],
  );
  let user = bySource.rows[0];
  if (!user) {
    const byEmail = await client.query(
      `SELECT id, role, external_student_id, management_source_updated_at
       FROM users WHERE LOWER(email) = LOWER($1) FOR UPDATE`,
      [input.email],
    );
    user = byEmail.rows[0] || null;
    if (user?.external_student_id && lower(user.external_student_id) !== lower(effectiveStudentCode) &&
        !input.legacyStudentSourceIds.some((id) => lower(id) === lower(user.external_student_id))) {
      throw new SyncValidationError("Email đã liên kết với học viên Management khác");
    }
  }
  if (user && (user.role === "creator" || user.role === "admin")) {
    throw new SyncValidationError("Tài khoản giáo viên hoặc quản trị viên cần rà soát trước khi liên kết học viên");
  }
  if (user && !sameOrNewer(user.management_source_updated_at, input.sourceUpdatedAt)) {
    return { action: "student.stale_ignored", entityType: "user", entityId: Number(user.id), data: { studentSourceId: input.studentSourceId } };
  }
  let row;
  if (user) {
    await assertEmailAvailableForUser(client, input.email, user.id, "Email học viên");
    const updated = await client.query(
      `UPDATE users
       SET google_id = CASE WHEN LOWER(email) <> LOWER($1) THEN NULL ELSE google_id END,
           oauth_provider = CASE WHEN LOWER(email) <> LOWER($1) THEN 'local'::oauth_provider ELSE oauth_provider END,
           email_verified = CASE WHEN LOWER(email) <> LOWER($1) THEN FALSE ELSE email_verified END,
           email = $1, external_student_id = $2, management_phone = $3,
           management_display_name = $4,
           management_class_source_id = COALESCE($5, management_class_source_id),
           department = COALESCE($6, department),
           is_management_managed = TRUE,
           lms_account_status = CASE WHEN role IN ('creator', 'admin') THEN lms_account_status ELSE $7 END,
           management_source_updated_at = $8, lms_provisioned_at = COALESCE(lms_provisioned_at, NOW())
       WHERE id = $9
       RETURNING id, external_student_id, lms_account_status`,
      [input.email, effectiveStudentCode, input.phone, input.fullName, effectiveClassId, input.department, input.accountStatus, input.sourceUpdatedAt, user.id],
    );
    row = updated.rows[0];
  } else {
    const username = await createManagedUsername(client, "student", effectiveStudentCode, { email: input.email, fullName: input.fullName });
    const created = await client.query(
      `INSERT INTO users
         (username, email, password_hash, email_verified, external_student_id,
          management_phone, management_display_name, management_class_source_id,
          department, is_management_managed, lms_account_status,
          management_source_updated_at, lms_provisioned_at)
       VALUES ($1, $2, NULL, FALSE, $3, $4, $5, $6, $7, TRUE, $8, $9, NOW())
       RETURNING id, external_student_id, lms_account_status`,
      [username, input.email, effectiveStudentCode, input.phone, input.fullName, effectiveClassId, input.department, input.accountStatus, input.sourceUpdatedAt],
    );
    row = created.rows[0];
  }
  await client.query(
    `INSERT INTO student_profiles (user_id, full_name, student_code)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET
       full_name = EXCLUDED.full_name,
       student_code = COALESCE(EXCLUDED.student_code, student_profiles.student_code),
       updated_at = NOW()`,
    [row.id, input.fullName, effectiveStudentCode],
  );
  return { action: "student.synced", entityType: "user", entityId: Number(row.id), data: row };
};

const parseMembership = (payload, occurredAt) => ({
  membershipSourceId: sourceId(payload.membershipSourceId || payload.classMembershipSourceId, "membershipSourceId"),
  classSourceId: sourceId(payload.classSourceId, "classSourceId"),
  studentSourceId: sourceId(payload.studentSourceId || payload.externalStudentId, "studentSourceId"),
  status: enumValue(payload.status, MEMBERSHIP_STATUSES, "active", "status"),
  learningMode: payload.learningMode === undefined
    ? null
    : enumValue(String(payload.learningMode).toLowerCase(), LEARNING_MODES, null, "learningMode"),
  sourceUpdatedAt: sourceDate(payload, occurredAt),
});

const syncMembership = async (client, event) => {
  const input = parseMembership(event.payload, event.occurredAt);
  const liveClass = await resolveMembershipClass(client, input.classSourceId);
  const learningMode = input.learningMode || liveClass.default_learning_mode || "live";
  if (liveClass.default_learning_mode === "recording" && learningMode !== "recording") {
    throw new SyncValidationError("Membership của lớp RECORDING phải có learningMode=recording");
  }
  const studentResult = await client.query(
    `SELECT id FROM users WHERE LOWER(external_student_id) = LOWER($1) FOR UPDATE`,
    [input.studentSourceId],
  );
  const student = studentResult.rows[0];
  if (!student) throw new SyncDependencyError(`Chưa có học viên Management ${input.studentSourceId}`);
  const existing = await client.query(
    `SELECT id, user_id, live_class_id, course_id, status, management_membership_source_id,
            management_source_updated_at, management_approval_status, learning_mode,
            management_class_alias_id
     FROM class_enrollments
     WHERE LOWER(management_membership_source_id) = LOWER($1)
        OR ($2::bigint IS NOT NULL AND live_class_id = $2 AND user_id = $3)
        OR ($2::bigint IS NULL AND $4::bigint IS NOT NULL AND management_class_alias_id = $4 AND user_id = $3)
     ORDER BY id ASC LIMIT 1 FOR UPDATE`,
    [input.membershipSourceId, liveClass.id || null, student.id, liveClass.management_class_alias_id || null],
  );
  const membership = existing.rows[0];
  if (membership && !sameOrNewer(membership.management_source_updated_at, input.sourceUpdatedAt)) {
    return { action: "class.membership.stale_ignored", entityType: "class_enrollment", entityId: Number(membership.id), data: { membershipSourceId: input.membershipSourceId } };
  }
  // A RECORDING alias resolves to the same LMS class row as its LIVE source.
  // Preserve an active LIVE enrollment instead of letting the alias remove
  // meeting, schedule and attendance access. This also protects legacy test
  // learners such as khlyp06 and makes a later RECORDING revoke a no-op for
  // their independent LIVE membership. A LIVE event may still upgrade RECORD.
  if (membership && learningMode === "recording"
      && membership.learning_mode === "live" && membership.status === "active") {
    return {
      action: "class.membership.live_preserved",
      entityType: "class_enrollment",
      entityId: Number(membership.id),
      data: {
        id: membership.id,
        user_id: membership.user_id,
        live_class_id: membership.live_class_id,
        status: membership.status,
        management_membership_source_id: membership.management_membership_source_id,
        learning_mode: membership.learning_mode,
      },
    };
  }
  const approval = membership?.management_approval_status || "pending";
  const effectiveStatus = approval === "pending" ? "suspended"
    : approval === "rejected" ? "revoked" : input.status;
  const endedAt = effectiveStatus === "active" || approval === "pending" ? null : input.sourceUpdatedAt;
  let row;
  if (membership) {
    const updated = await client.query(
      `UPDATE class_enrollments
       SET user_id = $1, live_class_id = $2, course_id = $11, status = $3,
           management_membership_source_id = $4, management_membership_status = $5,
           management_source_updated_at = $6, ended_at = $7, learning_mode = $9,
           management_class_alias_id = $10
       WHERE id = $8
       RETURNING id, user_id, live_class_id, course_id, status, management_membership_source_id,
                 learning_mode, management_class_alias_id`,
      [student.id, liveClass.id || null, effectiveStatus, input.membershipSourceId, input.status,
        input.sourceUpdatedAt, endedAt, membership.id, learningMode,
        liveClass.management_class_alias_id, liveClass.course_id || null],
    );
    row = updated.rows[0];
  } else {
    const created = await client.query(
      `INSERT INTO class_enrollments
         (user_id, live_class_id, course_id, status, management_membership_source_id,
          management_membership_status, management_source_updated_at, ended_at,
          management_approval_status, learning_mode, management_class_alias_id)
       VALUES ($1, $2, $8, 'suspended', $3, $4, $5, NULL, 'pending', $6, $7)
       RETURNING id, user_id, live_class_id, course_id, status, management_membership_source_id,
                 learning_mode, management_class_alias_id`,
      [student.id, liveClass.id || null, input.membershipSourceId, input.status, input.sourceUpdatedAt,
        learningMode, liveClass.management_class_alias_id, liveClass.course_id || null],
    );
    row = created.rows[0];
  }
  return { action: "class.membership.synced", entityType: "class_enrollment", entityId: Number(row.id), data: row };
};

const parseEntitlement = (payload, occurredAt, forceRevoked = false) => {
  const accessStatus = forceRevoked ? "revoked" : enumValue(payload.accessStatus, MEMBERSHIP_STATUSES, null, "accessStatus");
  if (!accessStatus) throw new SyncValidationError("accessStatus không hợp lệ");
  const validFrom = date(payload.validFrom || occurredAt.toISOString(), "validFrom");
  const validUntil = payload.validUntil === undefined || payload.validUntil === null ? null : date(payload.validUntil, "validUntil");
  if (validUntil && validUntil <= validFrom) throw new SyncValidationError("validUntil phải sau validFrom");
  return {
    studentSourceId: sourceId(payload.studentSourceId || payload.externalStudentId, "studentSourceId"),
    courseSourceIds: parseCourseSourceIds(payload.courseSourceIds),
    accessStatus,
    reason: optionalText(payload.reason, 500, "reason") || (forceRevoked ? "payment_refunded" : "management_entitlement"),
    sourcePaymentId: optionalText(payload.sourcePaymentId || payload.paymentSourceId, 128, "sourcePaymentId"),
    validFrom,
    validUntil,
    sourceUpdatedAt: sourceDate(payload, occurredAt),
  };
};

const effectiveEnrollmentStatus = (accessStatus, validUntil) => {
  if (accessStatus === "active" && (!validUntil || validUntil.getTime() > Date.now())) return "active";
  if (accessStatus === "suspended") return "suspended";
  return "revoked";
};

const deriveAccountStatus = async (client, userId, fallback) => {
  const result = await client.query(
    "SELECT access_status, valid_until FROM lms_access_grants WHERE user_id = $1",
    [userId],
  );
  if (result.rows.some((grant) => effectiveEnrollmentStatus(grant.access_status, grant.valid_until ? new Date(grant.valid_until) : null) === "active")) return "active";
  if (result.rows.some((grant) => grant.access_status === "suspended")) return "suspended";
  return result.rows.length > 0 ? "revoked" : fallback || "pending_payment";
};

const syncEntitlement = async (client, event, forceRevoked = false) => {
  const input = parseEntitlement(event.payload, event.occurredAt, forceRevoked);
  const userResult = await client.query(
    `SELECT id, lms_account_status, is_management_managed
     FROM users WHERE LOWER(external_student_id) = LOWER($1) FOR UPDATE`,
    [input.studentSourceId],
  );
  const user = userResult.rows[0];
  if (!user) throw new SyncDependencyError(`Học viên ${input.studentSourceId} chưa được provision`);

  const courseResult = await client.query(
    `SELECT id, external_course_id
     FROM courses WHERE LOWER(external_course_id) = ANY($1::text[]) FOR UPDATE`,
    [input.courseSourceIds.map(lower)],
  );
  const bySourceId = new Map(courseResult.rows.map((course) => [lower(course.external_course_id), course]));
  const missing = input.courseSourceIds.filter((id) => !bySourceId.has(lower(id)));
  if (missing.length > 0) throw new SyncDependencyError(`Thiếu mapping khóa: ${missing.join(", ")}`);

  const grants = [];
  for (const courseSourceId of input.courseSourceIds) {
    const course = bySourceId.get(lower(courseSourceId));
    const existing = await client.query(
      `SELECT id, access_status, source_updated_at FROM lms_access_grants
       WHERE user_id = $1 AND course_id = $2 FOR UPDATE`,
      [user.id, course.id],
    );
    const grant = existing.rows[0];
    if (grant && !sameOrNewer(grant.source_updated_at, input.sourceUpdatedAt)) {
      grants.push({ courseSourceId, lmsCourseId: Number(course.id), staleIgnored: true });
      continue;
    }
    const revokedAt = ["revoked", "suspended"].includes(input.accessStatus)
      ? input.sourceUpdatedAt
      : null;

    const saved = await client.query(
      `INSERT INTO lms_access_grants
         (user_id, course_id, access_status, source_payment_id, reason, valid_from,
          valid_until, source_updated_at, revoked_at, correlation_id)
       VALUES ($1::bigint, $2::bigint, $3::varchar, $4::varchar, $5::varchar,
               $6::timestamptz, $7::timestamptz, $8::timestamptz,
               $9::timestamptz, $10::varchar)
       ON CONFLICT (user_id, course_id) DO UPDATE SET
         access_status = EXCLUDED.access_status, source_payment_id = EXCLUDED.source_payment_id,
         reason = EXCLUDED.reason, valid_from = EXCLUDED.valid_from, valid_until = EXCLUDED.valid_until,
         source_updated_at = EXCLUDED.source_updated_at, revoked_at = EXCLUDED.revoked_at,
         correlation_id = EXCLUDED.correlation_id
       RETURNING id, access_status, valid_until`,
      [user.id, course.id, input.accessStatus, input.sourcePaymentId, input.reason,
        input.validFrom, input.validUntil, input.sourceUpdatedAt, revokedAt, event.correlationId],
    );
    const enrollmentStatus = effectiveEnrollmentStatus(saved.rows[0].access_status, saved.rows[0].valid_until ? new Date(saved.rows[0].valid_until) : null);
    await client.query(
      `INSERT INTO enrollments (user_id, course_id, status)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id, course_id) DO UPDATE SET status = EXCLUDED.status`,
      [user.id, course.id, enrollmentStatus],
    );
    const newlyActivated = !forceRevoked
      && enrollmentStatus === "active"
      && (!grant || grant.access_status !== "active");
    grants.push({
      courseSourceId,
      lmsCourseId: Number(course.id),
      accessStatus: saved.rows[0].access_status,
      enrollmentStatus,
      newlyActivated,
    });
  }
  const accountStatus = await deriveAccountStatus(client, user.id, user.lms_account_status);
  await client.query(
    `UPDATE users
     SET lms_account_status = CASE WHEN role IN ('creator', 'admin') THEN lms_account_status ELSE $1 END
     WHERE id = $2`,
    [accountStatus, user.id],
  );
  return { action: forceRevoked ? "payment.refunded" : "entitlement.synced", entityType: "user", entityId: Number(user.id), data: { accountStatus, grants } };
};

export const applyManagementEvent = async (client, event) => {
  switch (event.eventType) {
    case "teacher.upserted": return syncTeacher(client, event);
    case "course.upserted": return syncCourse(client, event);
    case "class.upserted": return syncClass(client, event);
    case "class.curriculum.linked": return syncCurriculumReference(client, event);
    case "class.schedule.upserted":
    case "class.schedule.archived": return syncCalendarSchedule(client, event);
    case "class.session.upserted":
    case "class.session.cancelled": return syncCalendarSession(client, event);
    case "class.teacher.assigned": return syncClassTeacher(client, event);
    case "student.provisioned": return syncStudent(client, event);
    case "class.membership.changed": return syncMembership(client, event);
    case "entitlement.changed": return syncEntitlement(client, event);
    case "payment.refunded": return syncEntitlement(client, event, true);
    default: throw new SyncValidationError("eventType chưa được LMS hỗ trợ");
  }
};

const lockSeconds = () => {
  const configured = Number.parseInt(process.env.LMS_SYNC_JOB_LOCK_SECONDS || "900", 10);
  return Number.isFinite(configured) ? Math.min(Math.max(configured, 60), 3600) : 900;
};

const retryDelaySeconds = (retryCount) => Math.min(900, 10 * (2 ** Math.max(0, retryCount - 1)));
const publicError = (error) => String(error?.message || "Đồng bộ Management thất bại").slice(0, 2000);

const claimNextJob = async (client, workerId) => {
  await client.query("BEGIN");
  try {
    await client.query(
      `UPDATE lms_sync_jobs
       SET status = 'DEAD_LETTER', processed_at = NOW(), locked_at = NULL, locked_by = NULL,
           last_error = COALESCE(last_error, 'Đã vượt quá số lần retry')
       WHERE inbox_id IS NOT NULL AND status IN ('PENDING', 'PROCESSING')
         AND retry_count >= max_retries`,
    );
    await client.query(
      `UPDATE lms_sync_inbox i
       SET status = 'DEAD_LETTER', processed_at = NOW(), last_error = j.last_error
       FROM lms_sync_jobs j
       WHERE j.inbox_id = i.id AND j.status = 'DEAD_LETTER' AND i.status <> 'DEAD_LETTER'`,
    );
    const claimed = await client.query(
      `WITH candidate AS (
         SELECT j.id
         FROM lms_sync_jobs j
         WHERE j.inbox_id IS NOT NULL
           AND j.retry_count < j.max_retries
           AND (
             (j.status = 'PENDING' AND COALESCE(j.next_attempt_at, NOW()) <= NOW())
             OR (j.status = 'PROCESSING' AND j.locked_at <= NOW() - ($1 * INTERVAL '1 second'))
           )
         ORDER BY j.created_at ASC, j.id ASC
         FOR UPDATE SKIP LOCKED
         LIMIT 1
       )
       UPDATE lms_sync_jobs j
       SET status = 'PROCESSING', retry_count = j.retry_count + 1,
           locked_at = NOW(), locked_by = $2, last_attempt_at = NOW(), updated_at = NOW()
       FROM candidate c, lms_sync_inbox i
       WHERE j.id = c.id AND i.id = j.inbox_id
       RETURNING j.id, j.inbox_id, j.retry_count, j.max_retries, j.correlation_id,
                 j.event_type, i.event_id, i.event_type AS inbox_event_type, i.source,
                 i.occurred_at, i.payload, i.correlation_id AS inbox_correlation_id`,
      [lockSeconds(), workerId],
    );
    if (claimed.rows[0]) {
      await client.query("UPDATE lms_sync_inbox SET status = 'PROCESSING' WHERE id = $1", [claimed.rows[0].inbox_id]);
    }
    await client.query("COMMIT");
    return claimed.rows[0] || null;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  }
};

const markJobFailure = async (client, job, error) => {
  const retryable = !(error instanceof SyncValidationError);
  const isDeadLetter = !retryable || Number(job.retry_count) >= Number(job.max_retries);
  const status = isDeadLetter ? "DEAD_LETTER" : "PENDING";
  const nextDelay = isDeadLetter ? null : retryDelaySeconds(Number(job.retry_count));
  const message = publicError(error);
  await client.query("BEGIN");
  try {
    await client.query(
      `UPDATE lms_sync_jobs
       SET status = $1::varchar, last_error = $2, locked_at = NULL, locked_by = NULL,
           next_attempt_at = CASE WHEN $3::int IS NULL THEN NULL ELSE NOW() + ($3::int * INTERVAL '1 second') END,
           processed_at = CASE WHEN $1::varchar = 'DEAD_LETTER' THEN NOW() ELSE NULL END
       WHERE id = $4`,
      [status, message, nextDelay, job.id],
    );
    await client.query(
      `UPDATE lms_sync_inbox
       SET status = $1::varchar, last_error = $2,
           processed_at = CASE WHEN $1::varchar = 'DEAD_LETTER' THEN NOW() ELSE NULL END
       WHERE id = $3`,
      [status, message, job.inbox_id],
    );
    await recordAuditEvent({
      db: client,
      actorId: null,
      action: isDeadLetter ? "sync.job.dead_letter" : "sync.job.retry_scheduled",
      entityType: "lms_sync_job",
      entityId: Number(job.id),
      afterState: { status, retryCount: Number(job.retry_count), maxRetries: Number(job.max_retries) },
      metadata: { eventId: job.event_id, correlationId: job.inbox_correlation_id, error: message },
    });
    await client.query("COMMIT");
    return { status, retryAfterSeconds: nextDelay, error: message };
  } catch (markError) {
    await client.query("ROLLBACK").catch(() => {});
    throw markError;
  }
};

export const processNextManagementSyncJob = async ({ workerId }) => {
  const client = await getClient();
  try {
    const job = await claimNextJob(client, workerId);
    if (!job) return null;
    const event = {
      eventId: job.event_id,
      eventType: job.inbox_event_type,
      source: job.source,
      occurredAt: new Date(job.occurred_at),
      payload: job.payload,
      correlationId: job.inbox_correlation_id,
    };
    try {
      await client.query("BEGIN");
      const outcome = await applyManagementEvent(client, event);
      await client.query(
        `UPDATE lms_sync_jobs
         SET status = 'SUCCESS', last_error = NULL, locked_at = NULL, locked_by = NULL,
             processed_at = NOW(), next_attempt_at = NULL
         WHERE id = $1`,
        [job.id],
      );
      await client.query(
        `UPDATE lms_sync_inbox
         SET status = 'SUCCESS', last_error = NULL, processed_at = NOW()
         WHERE id = $1`,
        [job.inbox_id],
      );
      await recordAuditEvent({
        db: client,
        actorId: null,
        action: outcome.action,
        entityType: outcome.entityType,
        entityId: outcome.entityId,
        afterState: outcome.data,
        metadata: { eventId: event.eventId, correlationId: event.correlationId, source: event.source },
      });
      await client.query("COMMIT");
      if (outcome.action === "class.session.synced" && outcome.data.scheduleChanged) {
        try {
          const changed = await client.query("SELECT id, live_class_id, title, start_time, end_time, change_reason, updated_at FROM class_sessions WHERE id = $1", [outcome.entityId]);
          if (changed.rows[0]) await notifyClassStudents(changed.rows[0], "rescheduled");
        } catch (notifyError) {
          console.error("Failed to notify students after Management session update:", notifyError);
        }
      }
      if (outcome.action === "entitlement.synced" && Array.isArray(outcome.data?.grants)) {
        const newlyActivatedGrants = outcome.data.grants.filter((g) => g.newlyActivated && g.lmsCourseId);
        for (const grantItem of newlyActivatedGrants) {
          notifyCourseAccessGranted({
            userId: outcome.entityId,
            courseId: grantItem.lmsCourseId,
            grantSource: "internal_entitlement",
            skipIfPendingMembershipApproval: true,
          }).catch((notifyError) => {
            console.error("[MANAGEMENT ENTITLEMENT EMAIL WARNING]", notifyError?.message || notifyError);
          });
        }
      }
      return { id: Number(job.id), status: "SUCCESS", eventType: event.eventType, outcome };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => {});
      const failure = await markJobFailure(client, job, error);
      return { id: Number(job.id), eventType: event.eventType, ...failure };
    }
  } finally {
    client.release();
  }
};

export const processAvailableManagementSyncJobs = async ({ workerId, limit = 10 }) => {
  const safeLimit = Math.min(Math.max(Number(limit) || 1, 1), 100);
  const results = [];
  for (let index = 0; index < safeLimit; index += 1) {
    const result = await processNextManagementSyncJob({ workerId });
    if (!result) break;
    results.push(result);
  }
  return results;
};
