import crypto from "crypto";
import os from "os";
import { getClient, query as defaultQuery } from "../db/connect.js";

const SOURCE_SYSTEM = "CSCA_COURSE";
const EVENT_TYPE = "lms.teacher_attendance.recorded";
const MAX_ERROR_LENGTH = 1500;

const text = (value, maxLength) => {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized && normalized.length <= maxLength ? normalized : null;
};

const asJson = (value) => (typeof value === "string" ? JSON.parse(value) : value);

const configuredEndpoint = () => {
  const rawUrl =
    text(process.env.MANAGEMENT_TEACHER_ATTENDANCE_WEBHOOK_URL, 1000) ||
    text(process.env.MANAGEMENT_ATTENDANCE_WEBHOOK_URL, 1000);
  const secret =
    text(process.env.MANAGEMENT_TEACHER_ATTENDANCE_WEBHOOK_SECRET, 1000) ||
    text(process.env.MANAGEMENT_ATTENDANCE_WEBHOOK_SECRET, 1000);
  if (!rawUrl || !secret) return null;
  try {
    const url = new URL(rawUrl);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    return { url: url.toString(), secret };
  } catch {
    return null;
  }
};

const deliveryError = (error) =>
  String(error?.message || error || "Không thể đồng bộ chấm công khuôn mặt sang InternalManagement")
    .replace(/\s+/g, " ")
    .slice(0, MAX_ERROR_LENGTH);

const retryDelaySeconds = (retryCount) => Math.min(60 * 60, 30 * (2 ** Math.min(retryCount, 7)));

const isMissingTableError = (err) =>
  err?.code === "42P01" || String(err?.message || "").includes("lms_management_teacher_attendance_outbox");

const updateDelivery = async (client, id, values) => {
  const fields = [];
  const params = [];
  Object.entries(values).forEach(([column, value]) => {
    params.push(value);
    fields.push(`${column} = $${params.length}`);
  });
  params.push(id);
  await client.query(
    `UPDATE lms_management_teacher_attendance_outbox
     SET ${fields.join(", ")}, updated_at = NOW()
     WHERE id = $${params.length}`,
    params,
  );
};

const markRetryableFailure = async (client, job, error, { incrementRetry = true } = {}) => {
  const retryCount = Number(job.retry_count || 0) + (incrementRetry ? 1 : 0);
  const maxRetries = Number(job.max_retries || 12);
  const exhausted = retryCount >= maxRetries;
  const delay = retryDelaySeconds(retryCount);
  await updateDelivery(client, job.id, {
    status: exhausted ? "DEAD_LETTER" : "PENDING",
    retry_count: retryCount,
    last_error: deliveryError(error),
    next_attempt_at: new Date(Date.now() + delay * 1000),
    locked_at: null,
    locked_by: null,
    processed_at: exhausted ? new Date() : null,
  });
  return exhausted ? "DEAD_LETTER" : "PENDING";
};

const markPermanentFailure = async (client, job, error) => {
  await updateDelivery(client, job.id, {
    status: "DEAD_LETTER",
    last_error: deliveryError(error),
    locked_at: null,
    locked_by: null,
    processed_at: new Date(),
  });
  return "DEAD_LETTER";
};

const claimDeliveryById = async (client, id, workerId) => {
  const result = await client.query(
    `UPDATE lms_management_teacher_attendance_outbox
     SET status = 'PROCESSING', locked_at = NOW(), locked_by = $2, last_attempt_at = NOW(), updated_at = NOW()
     WHERE id = $1
       AND (
         (status = 'PENDING' AND next_attempt_at <= NOW())
         OR (status = 'PROCESSING' AND locked_at < NOW() - INTERVAL '15 minutes')
       )
     RETURNING *`,
    [id, workerId],
  );
  return result.rows[0] || null;
};

const claimAvailableDeliveries = async (client, limit, workerId) => {
  const result = await client.query(
    `WITH claimable AS (
       SELECT id
       FROM lms_management_teacher_attendance_outbox
       WHERE (status = 'PENDING' AND next_attempt_at <= NOW())
          OR (status = 'PROCESSING' AND locked_at < NOW() - INTERVAL '15 minutes')
       ORDER BY next_attempt_at ASC, id ASC
       LIMIT $1
       FOR UPDATE SKIP LOCKED
     )
     UPDATE lms_management_teacher_attendance_outbox job
     SET status = 'PROCESSING', locked_at = NOW(), locked_by = $2, last_attempt_at = NOW(), updated_at = NOW()
     FROM claimable
     WHERE job.id = claimable.id
     RETURNING job.*`,
    [limit, workerId],
  );
  return result.rows;
};

const deliverClaimedJob = async (client, job) => {
  const endpoint = configuredEndpoint();
  if (!endpoint) {
    const status = await markRetryableFailure(
      client,
      job,
      "Chưa cấu hình MANAGEMENT_ATTENDANCE_WEBHOOK_URL hoặc MANAGEMENT_ATTENDANCE_WEBHOOK_SECRET",
      { incrementRetry: false },
    );
    return { id: job.id, status, reason: "NOT_CONFIGURED" };
  }

  const payload = asJson(job.payload);
  const payloadJson = JSON.stringify(payload);
  const signature = `sha256=${crypto.createHmac("sha256", endpoint.secret).update(payloadJson).digest("hex")}`;
  const abortController = new AbortController();
  const timeout = setTimeout(() => abortController.abort(), 12000);
  try {
    const response = await fetch(endpoint.url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Hub-Signature-256": signature,
      },
      signal: abortController.signal,
      body: JSON.stringify({
        eventId: job.event_id,
        eventType: job.event_type,
        payloadJson,
      }),
    });

    if (response.ok) {
      await updateDelivery(client, job.id, {
        status: "SUCCESS",
        last_error: null,
        locked_at: null,
        locked_by: null,
        processed_at: new Date(),
      });
      return { id: job.id, status: "SUCCESS" };
    }

    const responseText = (await response.text()).slice(0, 900);
    const error = `InternalManagement trả HTTP ${response.status}${responseText ? `: ${responseText}` : ""}`;
    if (response.status === 408 || response.status === 409 || response.status === 429 || response.status >= 500) {
      return { id: job.id, status: await markRetryableFailure(client, job, error) };
    }
    return { id: job.id, status: await markPermanentFailure(client, job, error) };
  } catch (error) {
    return { id: job.id, status: await markRetryableFailure(client, job, error) };
  } finally {
    clearTimeout(timeout);
  }
};

const calcDurationHours = (startTime, endTime, explicitDuration) => {
  if (explicitDuration !== null && explicitDuration !== undefined) {
    const n = Number(explicitDuration);
    if (Number.isFinite(n) && n > 0) return Number(Math.max(0.25, Math.min(12, n)).toFixed(2));
  }
  const s = new Date(startTime).getTime();
  const e = new Date(endTime).getTime();
  if (!Number.isFinite(s) || !Number.isFinite(e) || e <= s) return 2.0;
  return Number(Math.max(0.25, Math.min(12, (e - s) / 3600000)).toFixed(2));
};

export const buildTeacherFaceAttendanceWebhookPayload = async ({
  sessionId,
  teacherId,
  trigger = "check_in",
  db = { query: defaultQuery },
}) => {
  const res = await db.query(
    `SELECT
       cs.id AS session_id,
       cs.management_session_source_id,
       COALESCE(cs.management_session_source_id, 'SESSION-' || cs.id::text) AS session_source_id,
       cs.title AS session_title,
       cs.start_time,
       cs.end_time,
       cs.status AS session_status,
       cs.duration_hours,
       cs.is_payable,
       lc.id AS class_id,
       lc.management_class_source_id,
       COALESCE(lc.management_class_source_id, 'LIVE-' || lc.id::text) AS class_source_id,
       lc.title AS class_title,
       lc.hourly_rate_override AS class_rate_override,
       COALESCE(lc.management_course_source_id, c.external_course_id) AS course_source_id,
       COALESCE(c.title, c.name) AS course_title,
       u.id AS teacher_id,
       u.management_staff_source_id,
       u.teacher_code,
       u.email AS teacher_email,
       u.username AS teacher_username,
       COALESCE(u.management_display_name, sp.full_name, u.username) AS teacher_name,
       u.hourly_rate AS teacher_hourly_rate,
       ct.management_teacher_source_id,
       ct.hourly_rate_override AS teacher_class_rate_override,
       tfe.status AS face_enrollment_status,
       COALESCE(tfe.first_approved_at, tfe.reviewed_at) AS face_enrollment_approved_at,
       tsa.check_in_at,
       tsa.check_in_status,
       COALESCE(tsa.late_minutes, 0) AS late_minutes,
       tsa.check_in_liveness_score,
       tsa.check_in_face_similarity,
       tsa.check_in_provider,
       tsa.check_out_at,
       tsa.check_out_status,
       COALESCE(tsa.early_leave_minutes, 0) AS early_leave_minutes,
       tsa.check_out_liveness_score,
       tsa.check_out_face_similarity,
       tsa.check_out_provider,
       COALESCE(tsa.payroll_eligible, FALSE) AS payroll_eligible,
       tsa.admin_override_status,
       tsa.admin_override_note,
       tsa.updated_at AS attendance_updated_at
     FROM class_sessions cs
     JOIN live_classes lc ON lc.id = cs.live_class_id
     LEFT JOIN courses c ON c.id = lc.course_id
     JOIN users u ON u.id = $2
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     LEFT JOIN class_teachers ct
       ON ct.live_class_id = lc.id AND ct.teacher_id = u.id AND ct.status = 'active'
     LEFT JOIN teacher_face_enrollments tfe ON tfe.teacher_id = u.id
     LEFT JOIN teacher_session_attendance tsa
       ON tsa.session_id = cs.id AND tsa.teacher_id = u.id
     WHERE cs.id = $1`,
    [sessionId, teacherId],
  );

  const row = res.rows[0];
  if (!row) return null;

  const durationHours = calcDurationHours(row.start_time, row.end_time, row.duration_hours);
  const effectiveHourlyRate = Number(
    row.teacher_class_rate_override ?? row.class_rate_override ?? row.teacher_hourly_rate ?? 0,
  );
  const actualDurationMinutes =
    row.check_in_at && row.check_out_at
      ? Math.max(0, Math.round((new Date(row.check_out_at).getTime() - new Date(row.check_in_at).getTime()) / 60000))
      : null;

  const approvedMs = row.face_enrollment_approved_at ? new Date(row.face_enrollment_approved_at).getTime() : NaN;
  const startMs = new Date(row.start_time).getTime();
  const faceRequired =
    (row.face_enrollment_status === "approved" ||
      (row.face_enrollment_status === "unlocked" && Number.isFinite(approvedMs))) &&
    Number.isFinite(approvedMs) &&
    Number.isFinite(startMs) &&
    startMs >= approvedMs;

  return {
    sourceSystem: SOURCE_SYSTEM,
    eventType: EVENT_TYPE,
    trigger,
    occurredAt: new Date().toISOString(),
    teacherLmsId: Number(row.teacher_id),
    teacherSourceId: row.management_staff_source_id || row.management_teacher_source_id || null,
    teacherCode: row.teacher_code || null,
    teacherEmail: row.teacher_email || null,
    teacherUsername: row.teacher_username || null,
    teacherName: row.teacher_name || row.teacher_username || "",
    courseSourceId: row.course_source_id || null,
    courseTitle: row.course_title || null,
    classLmsId: Number(row.class_id),
    classSourceId: row.class_source_id,
    classTitle: row.class_title || "",
    sessionLmsId: Number(row.session_id),
    sessionSourceId: row.session_source_id,
    sessionTitle: row.session_title || "",
    startTime: row.start_time,
    endTime: row.end_time,
    status: row.session_status,
    isPayable: row.is_payable !== false,
    durationHours,
    effectiveHourlyRate,
    actualDurationMinutes,
    attendance: {
      required: faceRequired,
      faceEnrollmentStatus: row.face_enrollment_status || "not_enrolled",
      checkInAt: row.check_in_at || null,
      checkInStatus: row.check_in_status || null,
      lateMinutes: Number(row.late_minutes || 0),
      checkInLivenessScore: row.check_in_liveness_score !== null && row.check_in_liveness_score !== undefined ? Number(row.check_in_liveness_score) : null,
      checkInFaceSimilarity: row.check_in_face_similarity !== null && row.check_in_face_similarity !== undefined ? Number(row.check_in_face_similarity) : null,
      checkInProvider: row.check_in_provider || null,
      checkOutAt: row.check_out_at || null,
      checkOutStatus: row.check_out_status || null,
      earlyLeaveMinutes: Number(row.early_leave_minutes || 0),
      checkOutLivenessScore: row.check_out_liveness_score !== null && row.check_out_liveness_score !== undefined ? Number(row.check_out_liveness_score) : null,
      checkOutFaceSimilarity: row.check_out_face_similarity !== null && row.check_out_face_similarity !== undefined ? Number(row.check_out_face_similarity) : null,
      checkOutProvider: row.check_out_provider || null,
      payrollEligible: Boolean(row.payroll_eligible),
      adminOverrideStatus: row.admin_override_status || null,
      adminOverrideNote: row.admin_override_note || "",
      updatedAt: row.attendance_updated_at || new Date().toISOString(),
    },
  };
};

export const enqueueTeacherFaceAttendanceDelivery = async ({
  sessionId,
  teacherId,
  trigger = "check_in",
  db = { query: defaultQuery },
  attemptImmediateDelivery = true,
}) => {
  try {
    const payload = await buildTeacherFaceAttendanceWebhookPayload({ sessionId, teacherId, trigger, db });
    if (!payload) return null;

    const eventId = `teacher-att:${sessionId}:${teacherId}:${trigger}:${Date.now()}:${crypto.randomBytes(4).toString("hex")}`;
    const ins = await db.query(
      `INSERT INTO lms_management_teacher_attendance_outbox (
         session_id, teacher_id, event_id, event_type, payload, status, next_attempt_at
       )
       VALUES ($1, $2, $3, $4, $5::jsonb, 'PENDING', NOW())
       RETURNING id, event_id`,
      [sessionId, teacherId, eventId, EVENT_TYPE, JSON.stringify(payload)],
    );
    const outboxRow = ins.rows[0];

    if (attemptImmediateDelivery && outboxRow?.id && configuredEndpoint()) {
      void deliverTeacherAttendanceOutboxById(outboxRow.id).catch(() => {});
    }
    return outboxRow;
  } catch (err) {
    if (isMissingTableError(err)) return null;
    // Outbox failure must never break the teacher's recorded attendance; pull reconciliation remains active.
    return null;
  }
};

export const deliverTeacherAttendanceOutboxById = async (outboxId, { workerId = `inline-${os.hostname()}-${process.pid}` } = {}) => {
  const client = await getClient();
  try {
    const job = await claimDeliveryById(client, outboxId, workerId);
    if (!job) return null;
    return await deliverClaimedJob(client, job);
  } catch (err) {
    if (isMissingTableError(err)) return null;
    throw err;
  } finally {
    client.release();
  }
};

export const processAvailableManagementTeacherAttendanceDeliveries = async ({
  workerId = `worker-${os.hostname()}-${process.pid}`,
  limit = 10,
} = {}) => {
  const client = await getClient();
  try {
    const jobs = await claimAvailableDeliveries(client, limit, workerId);
    const results = [];
    for (const job of jobs) {
      results.push(await deliverClaimedJob(client, job));
    }
    return results;
  } catch (err) {
    if (isMissingTableError(err)) return [];
    throw err;
  } finally {
    client.release();
  }
};
