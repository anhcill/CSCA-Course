import { createManagedUsername } from "../utils/usernameGenerator.js";
import crypto from "crypto";
import express from "express";
import { getClient, query } from "../db/connect.js";
import requireManagementIntegration from "../middleware/requireManagementIntegration.js";
import { enqueueManagementEvent, parseManagementEvent, SyncValidationError } from "../services/managementSync.service.js";
import { notifyCourseAccessGranted } from "../services/managementEnrollmentNotification.service.js";
import {
  applyManagementPayrollFullEdit,
  getManagementPayrollReport,
  updateTeacherSalarySettlement,
} from "../services/salary.service.js";

const router = express.Router();

// POST /api/integrations/v1/events
// Durable ingress for the Management outbox. The API acknowledges only after
// the event and its executable sync job share one committed transaction; the
// separate worker applies the projection with retries and a dead-letter state.
router.post("/events", requireManagementIntegration, async (req, res) => {
  try {
    const event = parseManagementEvent(req.body);
    const queued = await enqueueManagementEvent({
      event,
      rawBody: req.rawBody,
      idempotencyKey: req.managementIntegration.idempotencyKey,
      correlationId: req.managementIntegration.correlationId,
    });
    if (queued.conflict) {
      return res.status(409).json(errorBody("eventId hoặc Idempotency-Key đã được dùng cho dữ liệu khác", "IDEMPOTENCY_CONFLICT"));
    }
    return res.status(queued.duplicate ? 200 : 202).json({
      success: true,
      data: {
        eventId: event.eventId,
        eventType: event.eventType,
        inboxId: queued.inboxId,
        jobId: queued.jobId,
        status: queued.status,
        duplicate: queued.duplicate,
        correlationId: req.managementIntegration.correlationId,
      },
    });
  } catch (error) {
    if (error instanceof SyncValidationError) return validationError(res, error.message);
    if (error?.code === "23505") return res.status(409).json(errorBody("Event đồng bộ bị trùng", "IDEMPOTENCY_CONFLICT"));
    console.error("Management event enqueue error:", error.message);
    return internalError(res);
  }
});

// The ingress returns 202 after durable enqueue. Management must consult this
// endpoint before treating a course/class projection as ready for learner access.
router.post("/events/status", requireManagementIntegration, async (req, res) => {
  const eventId = typeof req.body?.eventId === "string" ? req.body.eventId.trim() : "";
  if (!/^[A-Za-z0-9._:-]{1,128}$/.test(eventId)) {
    return res.status(422).json({ success: false, message: "eventId không hợp lệ", errorCode: "VALIDATION_ERROR" });
  }
  try {
    const result = await query(
      `SELECT j.status, j.retry_count, j.max_retries, j.last_error
       FROM lms_sync_inbox i
       JOIN lms_sync_jobs j ON j.inbox_id = i.id
       WHERE i.event_id = $1
       ORDER BY j.id DESC LIMIT 1`,
      [eventId],
    );
    const job = result.rows[0];
    if (!job) return res.status(404).json({ success: false, message: "Không tìm thấy event", errorCode: "NOT_FOUND" });
    return res.json({ success: true, data: {
      eventId,
      status: job.status,
      retryCount: Number(job.retry_count || 0),
      maxRetries: Number(job.max_retries || 0),
      lastError: job.last_error || null,
    } });
  } catch (error) {
    console.error("Management event status error:", error.message);
    return res.status(500).json({ success: false, message: "Không thể kiểm tra trạng thái đồng bộ", errorCode: "INTERNAL_ERROR" });
  }
});

const parsePayrollFilters = (body) => {
  if (!isPlainObject(body)) return null;
  const from = body.from === undefined || body.from === null || body.from === "" ? null : parseDate(body.from);
  const to = body.to === undefined || body.to === null || body.to === "" ? null : parseDate(body.to);
  const courseSourceId = body.courseSourceId === undefined || body.courseSourceId === null || body.courseSourceId === ""
    ? null : normalizedText(body.courseSourceId, 128);
  const classSourceId = body.classSourceId === undefined || body.classSourceId === null || body.classSourceId === ""
    ? null : normalizedText(body.classSourceId, 128);
  const teacherSourceId = body.teacherSourceId === undefined || body.teacherSourceId === null || body.teacherSourceId === ""
    ? null : normalizedText(body.teacherSourceId, 128);
  const includeProjected = body.includeProjected === undefined ? true : body.includeProjected;
  if ((body.from !== undefined && body.from !== null && body.from !== "" && !from)
    || (body.to !== undefined && body.to !== null && body.to !== "" && !to)
    || (body.courseSourceId !== undefined && body.courseSourceId !== null && body.courseSourceId !== "" && !courseSourceId)
    || (body.classSourceId !== undefined && body.classSourceId !== null && body.classSourceId !== "" && !classSourceId)
    || (body.teacherSourceId !== undefined && body.teacherSourceId !== null && body.teacherSourceId !== "" && !teacherSourceId)
    || typeof includeProjected !== "boolean") return null;
  if (from && to && to <= from) return null;
  if (from && to && to.getTime() - from.getTime() > 366 * 24 * 60 * 60 * 1000) return null;
  return {
    from: from?.toISOString() || null,
    to: to?.toISOString() || null,
    courseSourceId,
    classSourceId,
    teacherSourceId,
    includeProjected,
  };
};

// Read-only payroll projection for InternalManagement. POST is intentional:
// the existing HMAC contract signs the JSON body and does not sign query text.
router.post("/payroll/teacher-costs/query", requireManagementIntegration, async (req, res) => {
  const filters = parsePayrollFilters(req.body);
  if (!filters) return validationError(res, "Bộ lọc payroll không hợp lệ");
  try {
    const report = await getManagementPayrollReport(filters);
    return res.json({
      success: true,
      correlationId: req.managementIntegration.correlationId,
      data: report,
    });
  } catch (error) {
    console.error("Management payroll report error:", error.message);
    return res.status(500).json(errorBody("Không thể đọc dữ liệu payroll từ LMS", "INTERNAL_ERROR"));
  }
});

const parseOptionalNonNegativeMoney = (value) => {
  if (value === undefined || value === null || value === "") return undefined;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : NaN;
};

const parseProofUrl = (value) => {
  if (value === undefined) return undefined;
  if (value === null || value === "") return null;
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (!trimmed) return null;
  if (trimmed.length > 1000 || !/^https?:\/\/\S+$/i.test(trimmed)) return false;
  return trimmed;
};

const parsePaymentEvent = (rawEvent, fallbackPeriod, fallbackStatus, fallbackPaidAt) => {
  if (rawEvent === undefined || rawEvent === null) return null;
  if (!isPlainObject(rawEvent)) return false;
  const externalPaymentId = normalizedText(rawEvent.externalPaymentId, 80);
  if (!externalPaymentId) return false;

  const cashAmount = parseOptionalNonNegativeMoney(rawEvent.cashAmount ?? 0);
  const advanceAppliedAmount = parseOptionalNonNegativeMoney(rawEvent.advanceAppliedAmount ?? 0);
  const totalSettledAmount = parseOptionalNonNegativeMoney(
    rawEvent.totalSettledAmount ?? ((Number(cashAmount) || 0) + (Number(advanceAppliedAmount) || 0)),
  );
  const bonusAmount = parseOptionalNonNegativeMoney(rawEvent.bonusAmount ?? 0);
  const deductionAmount = parseOptionalNonNegativeMoney(rawEvent.deductionAmount ?? 0);
  const remainingAfter = parseOptionalNonNegativeMoney(rawEvent.remainingAfter ?? 0);
  const paymentStatus = normalizedText(rawEvent.paymentStatus ?? fallbackStatus, 40)?.toLowerCase();
  const period = rawEvent.period === undefined || rawEvent.period === null || rawEvent.period === ""
    ? fallbackPeriod
    : normalizedText(rawEvent.period, 40);
  const proofUrl = parseProofUrl(rawEvent.proofUrl);
  const paidAt = rawEvent.paidAt === undefined || rawEvent.paidAt === null || rawEvent.paidAt === ""
    ? fallbackPaidAt
    : parseDate(rawEvent.paidAt);

  if (Number.isNaN(cashAmount) || Number.isNaN(advanceAppliedAmount) || Number.isNaN(totalSettledAmount)
    || Number.isNaN(bonusAmount) || Number.isNaN(deductionAmount) || Number.isNaN(remainingAfter)
    || !period || !["pending", "processing", "partial", "paid", "hold"].includes(paymentStatus)
    || proofUrl === false
    || (rawEvent.paidAt !== undefined && rawEvent.paidAt !== null && rawEvent.paidAt !== "" && !paidAt)) {
    return false;
  }

  const notes = rawEvent.notes === undefined || rawEvent.notes === null ? "" : String(rawEvent.notes).trim();
  if (notes.length > 2000) return false;

  return {
    externalPaymentId,
    period,
    cashAmount: cashAmount ?? 0,
    advanceAppliedAmount: advanceAppliedAmount ?? 0,
    totalSettledAmount: totalSettledAmount ?? 0,
    bonusAmount: bonusAmount ?? 0,
    deductionAmount: deductionAmount ?? 0,
    remainingAfter: remainingAfter ?? 0,
    paymentStatus,
    paymentMethod: normalizedText(rawEvent.paymentMethod ?? "", 50) || null,
    transferReference: normalizedText(rawEvent.transferReference ?? "", 120) || null,
    receiptCode: normalizedText(rawEvent.receiptCode ?? "", 50) || null,
    notes,
    proofUrl: proofUrl ?? null,
    proofFileName: rawEvent.proofFileName ? normalizedText(String(rawEvent.proofFileName), 300) : null,
    paidAt: paidAt || new Date(),
  };
};

const parsePayrollSettlement = (body) => {
  if (!isPlainObject(body)) return null;
  const rawTeacherLmsId = body.teacherLmsId === undefined || body.teacherLmsId === null || body.teacherLmsId === ""
    ? null : Number(body.teacherLmsId);
  const teacherSourceId = body.teacherSourceId === undefined || body.teacherSourceId === null || body.teacherSourceId === ""
    ? null : normalizedText(String(body.teacherSourceId), 128);
  if ((rawTeacherLmsId === null && !teacherSourceId)
    || (rawTeacherLmsId !== null && (!Number.isSafeInteger(rawTeacherLmsId) || rawTeacherLmsId <= 0))
    || (body.teacherSourceId !== undefined && body.teacherSourceId !== null && body.teacherSourceId !== "" && !teacherSourceId)) {
    return null;
  }

  const rawClassLmsId = body.classLmsId ?? body.classId;
  const parsedClassId = rawClassLmsId === undefined || rawClassLmsId === null || rawClassLmsId === ""
    ? null : Number(rawClassLmsId);
  if (parsedClassId !== null && (!Number.isSafeInteger(parsedClassId) || parsedClassId <= 0)) {
    return null;
  }

  const period = body.period === undefined || body.period === null || body.period === ""
    ? (parsedClassId ? `class:${parsedClassId}` : "all")
    : normalizedText(body.period, 40);
  const bonusAmount = parseOptionalNonNegativeMoney(body.bonusAmount);
  const deductionAmount = parseOptionalNonNegativeMoney(body.deductionAmount);
  const paidAmount = parseOptionalNonNegativeMoney(body.paidAmount);
  const advanceAppliedAmount = parseOptionalNonNegativeMoney(body.advanceAppliedAmount);
  const remainingAmount = parseOptionalNonNegativeMoney(body.remainingAmount);
  const paymentStatus = normalizedText(body.paymentStatus ?? "pending", 40)?.toLowerCase();
  const notes = body.notes === undefined ? undefined : (body.notes === null ? "" : String(body.notes).trim());
  const paidAt = body.paidAt === undefined ? undefined : (body.paidAt === null || body.paidAt === "" ? null : parseDate(body.paidAt));
  const sourceUpdatedAt = body.sourceUpdatedAt === undefined || body.sourceUpdatedAt === null || body.sourceUpdatedAt === ""
    ? undefined : parseDate(body.sourceUpdatedAt);
  const proofUrl = parseProofUrl(body.proofUrl);
  const proofFileName = body.proofFileName === undefined ? undefined
    : (body.proofFileName === null || body.proofFileName === "" ? null : normalizedText(String(body.proofFileName), 300));
  const lastPaymentReference = body.lastPaymentReference === undefined ? undefined
    : (body.lastPaymentReference === null || body.lastPaymentReference === "" ? null : normalizedText(String(body.lastPaymentReference), 120));
  const sourceSystem = body.sourceSystem === undefined || body.sourceSystem === null || body.sourceSystem === ""
    ? "internal_management"
    : normalizedText(String(body.sourceSystem), 50);

  if (!period || !sourceSystem
    || Number.isNaN(bonusAmount) || Number.isNaN(deductionAmount)
    || Number.isNaN(paidAmount) || Number.isNaN(advanceAppliedAmount) || Number.isNaN(remainingAmount)
    || !["pending", "processing", "partial", "paid", "hold"].includes(paymentStatus)
    || (notes !== undefined && notes.length > 2000)
    || (body.paidAt !== undefined && body.paidAt !== null && body.paidAt !== "" && !paidAt)
    || (body.sourceUpdatedAt !== undefined && body.sourceUpdatedAt !== null && body.sourceUpdatedAt !== "" && !sourceUpdatedAt)
    || proofUrl === false
    || (body.proofFileName !== undefined && body.proofFileName !== null && body.proofFileName !== "" && !proofFileName)
    || (body.lastPaymentReference !== undefined && body.lastPaymentReference !== null && body.lastPaymentReference !== "" && !lastPaymentReference)) {
    return null;
  }

  const paymentEvent = parsePaymentEvent(body.paymentEvent, period, paymentStatus, paidAt ?? null);
  if (paymentEvent === false) return null;

  return {
    teacherLmsId: rawTeacherLmsId,
    teacherSourceId,
    classId: parsedClassId,
    period,
    bonusAmount,
    deductionAmount,
    paidAmount,
    advanceAppliedAmount,
    remainingAmount,
    paymentStatus,
    notes,
    paidAt,
    proofUrl,
    proofFileName,
    lastPaymentReference,
    sourceSystem,
    sourceUpdatedAt,
    paymentEvent,
  };
};

// Finance administrators can update the same settlement record used by the LMS
// salary screen. InternalManagement re-queries payroll immediately afterwards.
router.post("/payroll/teacher-settlements/update", requireManagementIntegration, async (req, res) => {
  const settlement = parsePayrollSettlement(req.body);
  if (!settlement) return validationError(res, "Dữ liệu quyết toán lương giáo viên không hợp lệ");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    let targetTeacherId = settlement.teacherLmsId;
    if (!targetTeacherId && settlement.teacherSourceId) {
      const lookup = await client.query(
        `SELECT id FROM users
         WHERE LOWER(COALESCE(management_staff_source_id, '')) = LOWER($1)
         ORDER BY id ASC LIMIT 1`,
        [settlement.teacherSourceId],
      );
      targetTeacherId = lookup.rows[0]?.id ? Number(lookup.rows[0].id) : null;
    }
    if (!targetTeacherId) {
      await client.query("ROLLBACK");
      return res.status(404).json(errorBody("Không tìm thấy giáo viên trên LMS để đồng bộ quyết toán", "TEACHER_NOT_FOUND"));
    }

    const updated = await updateTeacherSalarySettlement({
      teacherId: targetTeacherId,
      classId: settlement.classId ?? null,
      period: settlement.period,
      bonusAmount: settlement.bonusAmount,
      deductionAmount: settlement.deductionAmount,
      paidAmount: settlement.paidAmount,
      advanceAppliedAmount: settlement.advanceAppliedAmount,
      remainingAmount: settlement.remainingAmount,
      paymentStatus: settlement.paymentStatus,
      notes: settlement.notes,
      paidAt: settlement.paidAt,
      proofUrl: settlement.proofUrl,
      proofFileName: settlement.proofFileName,
      lastPaymentReference: settlement.lastPaymentReference,
      sourceSystem: settlement.sourceSystem,
      sourceUpdatedAt: settlement.sourceUpdatedAt,
      paymentEvent: settlement.paymentEvent,
      actorId: null,
      db: client,
    });
    await client.query("COMMIT");
    return res.json({
      success: true,
      correlationId: req.managementIntegration.correlationId,
      data: updated,
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Management payroll settlement update error:", error.message);
    return res.status(500).json(errorBody("Không thể cập nhật quyết toán lương trên LMS", "INTERNAL_ERROR"));
  } finally {
    client.release();
  }
});

const parseTeacherPayrollFullEdit = (body) => {
  if (!isPlainObject(body)) return null;
  const rawTeacherLmsId = body.teacherLmsId === undefined || body.teacherLmsId === null || body.teacherLmsId === ""
    ? null : Number(body.teacherLmsId);
  const teacherSourceId = body.teacherSourceId === undefined || body.teacherSourceId === null || body.teacherSourceId === ""
    ? null : normalizedText(String(body.teacherSourceId), 128);
  if ((rawTeacherLmsId === null && !teacherSourceId)
    || (rawTeacherLmsId !== null && (!Number.isSafeInteger(rawTeacherLmsId) || rawTeacherLmsId <= 0))
    || (body.teacherSourceId !== undefined && body.teacherSourceId !== null && body.teacherSourceId !== "" && !teacherSourceId)) {
    return null;
  }

  const teacherHourlyRate = parseOptionalNonNegativeMoney(body.teacherHourlyRate);
  if (Number.isNaN(teacherHourlyRate)) return null;

  if (body.salaryVisibleToTeacher !== undefined && body.salaryVisibleToTeacher !== null && typeof body.salaryVisibleToTeacher !== "boolean") {
    return null;
  }
  const salaryVisibleToTeacher = typeof body.salaryVisibleToTeacher === "boolean"
    ? body.salaryVisibleToTeacher
    : undefined;

  const classOverrides = [];
  if (body.classOverrides !== undefined && body.classOverrides !== null) {
    if (!Array.isArray(body.classOverrides) || body.classOverrides.length > 200) return null;
    for (const item of body.classOverrides) {
      if (!isPlainObject(item)) return null;
      const classId = Number(item.classLmsId ?? item.classId);
      if (!Number.isSafeInteger(classId) || classId <= 0) return null;
      let rate = null;
      if (item.hourlyRateOverride !== undefined && item.hourlyRateOverride !== null && item.hourlyRateOverride !== "") {
        rate = Number(item.hourlyRateOverride);
        if (!Number.isFinite(rate) || rate < 0) return null;
      }
      classOverrides.push({ classId, hourlyRateOverride: rate });
    }
  }

  const sessionOverrides = [];
  if (body.sessionOverrides !== undefined && body.sessionOverrides !== null) {
    if (!Array.isArray(body.sessionOverrides) || body.sessionOverrides.length > 1000) return null;
    for (const item of body.sessionOverrides) {
      if (!isPlainObject(item)) return null;
      const sessionId = Number(item.sessionLmsId ?? item.sessionId);
      if (!Number.isSafeInteger(sessionId) || sessionId <= 0) return null;

      let durationHours = null;
      if (item.durationHours !== undefined && item.durationHours !== null && item.durationHours !== "") {
        durationHours = Number(item.durationHours);
        if (!Number.isFinite(durationHours) || durationHours <= 0 || durationHours > 16) return null;
      }
      const hourlyRateOverride = parseOptionalNonNegativeMoney(item.hourlyRateOverride);
      const customAmount = parseOptionalNonNegativeMoney(item.customAmount);
      if (Number.isNaN(hourlyRateOverride) || Number.isNaN(customAmount)) return null;

      if (item.isPayable !== undefined && item.isPayable !== null && typeof item.isPayable !== "boolean") return null;
      if (item.isCompletedOverride !== undefined && item.isCompletedOverride !== null && typeof item.isCompletedOverride !== "boolean") return null;
      const note = item.note === undefined || item.note === null ? "" : String(item.note).trim();
      if (note.length > 1000) return null;

      sessionOverrides.push({
        sessionId,
        durationHours,
        hourlyRateOverride: hourlyRateOverride ?? null,
        customAmount: customAmount ?? null,
        isPayable: item.isPayable ?? null,
        isCompletedOverride: item.isCompletedOverride ?? null,
        note,
        reset: Boolean(item.reset),
      });
    }
  }

  let settlement = null;
  if (body.settlement !== undefined && body.settlement !== null) {
    if (!isPlainObject(body.settlement)) return null;
    const bonusAmount = parseOptionalNonNegativeMoney(body.settlement.bonusAmount);
    const deductionAmount = parseOptionalNonNegativeMoney(body.settlement.deductionAmount);
    const paidAmount = parseOptionalNonNegativeMoney(body.settlement.paidAmount);
    const advanceAppliedAmount = parseOptionalNonNegativeMoney(body.settlement.advanceAppliedAmount);
    const remainingAmount = parseOptionalNonNegativeMoney(body.settlement.remainingAmount);
    const paymentStatus = normalizedText(body.settlement.paymentStatus ?? "pending", 40)?.toLowerCase();
    const notes = body.settlement.notes === undefined ? undefined : (body.settlement.notes === null ? "" : String(body.settlement.notes).trim());
    const sourceUpdatedAt = body.settlement.sourceUpdatedAt ? parseDate(body.settlement.sourceUpdatedAt) : null;
    if (Number.isNaN(bonusAmount) || Number.isNaN(deductionAmount)
      || Number.isNaN(paidAmount) || Number.isNaN(advanceAppliedAmount) || Number.isNaN(remainingAmount)
      || !["pending", "processing", "partial", "paid", "hold"].includes(paymentStatus)
      || (notes !== undefined && notes.length > 2000)) {
      return null;
    }
    settlement = {
      bonusAmount,
      deductionAmount,
      paidAmount,
      advanceAppliedAmount,
      remainingAmount,
      paymentStatus,
      notes,
      sourceUpdatedAt: sourceUpdatedAt ? sourceUpdatedAt.toISOString() : new Date().toISOString(),
    };
  }

  return {
    teacherLmsId: rawTeacherLmsId,
    teacherSourceId,
    teacherHourlyRate,
    salaryVisibleToTeacher,
    classOverrides,
    sessionOverrides,
    settlement,
  };
};

// Full payroll editor endpoint called from Internal Management Desktop:
// edits base rate, teacher salary visibility, class rate overrides, per-session overrides,
// and overall bonus/deduction/notes in one atomic transaction so teachers see exact figures.
router.post("/payroll/teacher-full-edit", requireManagementIntegration, async (req, res) => {
  const payload = parseTeacherPayrollFullEdit(req.body);
  if (!payload) return validationError(res, "Dữ liệu chỉnh sửa bảng lương giáo viên không hợp lệ");
  const client = await getClient();
  try {
    await client.query("BEGIN");
    let targetTeacherId = payload.teacherLmsId;
    if (!targetTeacherId && payload.teacherSourceId) {
      const lookup = await client.query(
        `SELECT id FROM users
         WHERE LOWER(COALESCE(management_staff_source_id, '')) = LOWER($1)
         ORDER BY id ASC LIMIT 1`,
        [payload.teacherSourceId],
      );
      targetTeacherId = lookup.rows[0]?.id ? Number(lookup.rows[0].id) : null;
    }
    if (!targetTeacherId) {
      await client.query("ROLLBACK");
      return res.status(404).json(errorBody("Không tìm thấy giáo viên trên LMS để đồng bộ bảng lương", "TEACHER_NOT_FOUND"));
    }

    const detail = await applyManagementPayrollFullEdit({
      teacherId: targetTeacherId,
      teacherHourlyRate: payload.teacherHourlyRate,
      salaryVisibleToTeacher: payload.salaryVisibleToTeacher,
      classOverrides: payload.classOverrides,
      sessionOverrides: payload.sessionOverrides,
      settlement: payload.settlement,
      actorId: null,
      db: client,
    });
    await client.query("COMMIT");
    return res.json({
      success: true,
      correlationId: req.managementIntegration.correlationId,
      data: {
        teacherLmsId: targetTeacherId,
        salaryVisibleToTeacher: Boolean(detail?.teacher?.salaryVisibleToTeacher),
        teacherHourlyRate: Number(detail?.teacher?.hourlyRate || 0),
        summary: detail?.summary || null,
        settlement: detail?.settlement || null,
      },
    });
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    if (error.message === "TEACHER_NOT_FOUND" || error.message === "SESSION_NOT_FOUND" || error.message === "CLASS_NOT_FOUND") {
      return res.status(404).json(errorBody("Không tìm thấy dữ liệu giáo viên / lớp / buổi học trên LMS", error.message));
    }
    console.error("Management payroll full edit error:", error.message);
    return res.status(500).json(errorBody("Không thể đồng bộ chỉnh sửa bảng lương lên LMS", "INTERNAL_ERROR"));
  } finally {
    client.release();
  }
});

const ACCOUNT_STATUS_MAP = new Map([
  ["pendingpayment", "pending_payment"],
  ["pending_payment", "pending_payment"],
  ["active", "active"],
  ["suspended", "suspended"],
  ["revoked", "revoked"],
]);
const ACCESS_STATUS_MAP = new Map([
  ["active", "active"],
  ["suspended", "suspended"],
  ["revoked", "revoked"],
]);

const errorBody = (message, errorCode, data) => ({
  success: false,
  message,
  errorCode,
  ...(data ? { data } : {}),
});

const validationError = (res, message) => res.status(422).json(errorBody(message, "VALIDATION_ERROR"));
const internalError = (res) => res.status(500).json(errorBody("Không thể đồng bộ dữ liệu quản lý vào LMS", "INTERNAL_ERROR"));

const isPlainObject = (value) => value !== null && typeof value === "object" && !Array.isArray(value);
const normalizedText = (value, maxLength) => {
  if (typeof value !== "string") return null;
  const normalized = value.trim();
  return normalized && normalized.length <= maxLength ? normalized : null;
};
const normalizedEmail = (value) => {
  const email = normalizedText(value, 255)?.toLowerCase();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
};
const parseDate = (value) => {
  const date = new Date(value);
  return typeof value === "string" && !Number.isNaN(date.getTime()) ? date : null;
};
const parseStatus = (value, map) => map.get(normalizedText(value, 40)?.replace(/[\s-]/g, "").toLowerCase()) || null;
const publicAccountStatus = (status) => ({
  pending_payment: "PendingPayment",
  active: "Active",
  suspended: "Suspended",
  revoked: "Revoked",
  unmanaged: "Unmanaged",
}[status] || status);

const parseCourseSourceIds = (value) => {
  if (!Array.isArray(value) || value.length > 100) return null;
  const ids = value.map((item) => normalizedText(item, 128)?.toLowerCase());
  return ids.every(Boolean) && new Set(ids).size === ids.length ? ids : null;
};

const parseProvision = (body) => {
  if (!isPlainObject(body)) return null;
  const externalStudentId = normalizedText(body.externalStudentId, 128);
  const externalPartyId = body.externalPartyId === null || body.externalPartyId === undefined
    ? null
    : normalizedText(body.externalPartyId, 128);
  const fullName = normalizedText(body.fullName, 160);
  const email = normalizedEmail(body.email);
  const phone = body.phone === null || body.phone === undefined ? null : normalizedText(body.phone, 50);
  const studentCode = body.studentCode === null || body.studentCode === undefined ? null : normalizedText(body.studentCode, 50);
  const classCode = body.classCode === null || body.classCode === undefined ? null : normalizedText(body.classCode, 100);
  const department = body.department === null || body.department === undefined ? null : normalizedText(body.department, 100);
  const accountStatus = parseStatus(body.accountStatus, ACCOUNT_STATUS_MAP);
  const paymentStatus = normalizedText(body.paymentStatus, 40);
  const courseSourceIds = parseCourseSourceIds(body.courseSourceIds);
  const classSourceId = normalizedText(body.classSourceId, 128);
  const sourceUpdatedAt = parseDate(body.sourceUpdatedAt);
  if (!externalStudentId || !fullName || !email || !accountStatus || !paymentStatus || !courseSourceIds || !classSourceId || !sourceUpdatedAt) return null;
  return { externalStudentId, externalPartyId, fullName, email, phone, studentCode, classCode, department, accountStatus, paymentStatus, courseSourceIds, classSourceId, sourceUpdatedAt };
};

const parseAccess = (body) => {
  if (!isPlainObject(body)) return null;
  const accessStatus = parseStatus(body.accessStatus, ACCESS_STATUS_MAP);
  const reason = normalizedText(body.reason, 500);
  const sourcePaymentId = body.sourcePaymentId === null || body.sourcePaymentId === undefined
    ? null
    : normalizedText(body.sourcePaymentId, 128);
  const validFrom = parseDate(body.validFrom);
  const validUntil = body.validUntil === null || body.validUntil === undefined ? null : parseDate(body.validUntil);
  const courseSourceIds = parseCourseSourceIds(body.courseSourceIds);
  if (!accessStatus || !reason || !validFrom || !courseSourceIds || courseSourceIds.length === 0 || (body.validUntil !== null && body.validUntil !== undefined && !validUntil)) return null;
  if (validUntil && validUntil <= validFrom) return null;
  return { accessStatus, reason, sourcePaymentId, validFrom, validUntil, courseSourceIds };
};

const requestHash = (rawBody) => crypto.createHash("sha256").update(rawBody).digest("hex");

const beginIdempotentRequest = async (client, req, endpoint) => {
  const hash = requestHash(req.rawBody);
  const inserted = await client.query(
    `INSERT INTO management_integration_requests (idempotency_key, endpoint, request_hash, correlation_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (idempotency_key) DO NOTHING
     RETURNING id`,
    [req.managementIntegration.idempotencyKey, endpoint, hash, req.managementIntegration.correlationId],
  );
  if (inserted.rows[0]) return { id: inserted.rows[0].id, replay: null };

  const existing = await client.query(
    `SELECT id, endpoint, request_hash, response_status, response_body
     FROM management_integration_requests
     WHERE idempotency_key = $1 FOR UPDATE`,
    [req.managementIntegration.idempotencyKey],
  );
  const row = existing.rows[0];
  if (!row || row.endpoint !== endpoint || !safeHashEqual(row.request_hash, hash)) {
    return { conflict: true };
  }
  if (row.response_status && row.response_body) {
    return { replay: { status: Number(row.response_status), body: row.response_body } };
  }
  return { id: row.id, replay: null };
};

const safeHashEqual = (left, right) => {
  const leftBuffer = Buffer.from(String(left || ""));
  const rightBuffer = Buffer.from(String(right || ""));
  return leftBuffer.length === rightBuffer.length && crypto.timingSafeEqual(leftBuffer, rightBuffer);
};

const completeIdempotentRequest = async (client, id, status, body) => {
  await client.query(
    `UPDATE management_integration_requests
     SET response_status = $1, response_body = $2::jsonb, completed_at = NOW()
     WHERE id = $3`,
    [status, JSON.stringify(body), id],
  );
};

const respondTransaction = async (client, res, requestId, status, body) => {
  await client.query(
    `INSERT INTO lms_sync_jobs
       (event_type, entity_type, entity_id, status, retry_count, last_error, payload, idempotency_key, correlation_id, processed_at)
     VALUES ($1, 'management_integration_request', $2, $3, 0, $4, $5::jsonb, $6, $7, NOW())
     ON CONFLICT (idempotency_key) DO NOTHING`,
    [
      body?.errorCode || "MANAGEMENT_REQUEST",
      String(requestId),
      status >= 200 && status < 300 ? "SUCCESS" : "FAILED",
      status >= 200 && status < 300 ? null : body?.message || "Management integration request failed",
      JSON.stringify({ status, success: status >= 200 && status < 300, correlationId: body?.correlationId || null }),
      `management-request:${requestId}`,
      body?.correlationId || null,
    ],
  );
  await completeIdempotentRequest(client, requestId, status, body);
  await client.query("COMMIT");
  return res.status(status).json(body);
};

// createManagedUsername is imported from usernameGenerator.js

const shouldApplySourceUpdate = (stored, incoming) => !stored || new Date(stored).getTime() <= incoming.getTime();

const effectiveEnrollmentStatus = (grant) => {
  const validUntil = grant.valid_until ? new Date(grant.valid_until) : null;
  if (grant.access_status === "active" && (!validUntil || validUntil.getTime() > Date.now())) return "active";
  if (grant.access_status === "suspended") return "suspended";
  return "revoked";
};

const deriveAccountStatus = async (client, userId, fallback) => {
  const result = await client.query(
    `SELECT access_status, valid_until
     FROM lms_access_grants
     WHERE user_id = $1`,
    [userId],
  );
  const grants = result.rows;
  if (grants.some((grant) => effectiveEnrollmentStatus(grant) === "active")) return "active";
  if (grants.some((grant) => grant.access_status === "suspended")) return "suspended";
  if (grants.length > 0) return "revoked";
  return fallback || "pending_payment";
};

const mapCourses = async (client, courseSourceIds) => {
  const result = await client.query(
    `SELECT id, external_course_id
     FROM courses
     WHERE LOWER(external_course_id) = ANY($1::text[])`,
    [courseSourceIds],
  );
  const bySourceId = new Map(result.rows.map((row) => [String(row.external_course_id).toLowerCase(), row]));
  const missing = courseSourceIds.filter((sourceId) => !bySourceId.has(sourceId));
  return { courses: courseSourceIds.map((sourceId) => bySourceId.get(sourceId)).filter(Boolean), missing };
};

// POST /api/integrations/v1/students/provision
// Creates or links an LMS identity only. Content access is granted exclusively
// by the separate access endpoint after Management records payment as paid.
router.post("/students/provision", requireManagementIntegration, async (req, res) => {
  const payload = parseProvision(req.body);
  if (!payload) return validationError(res, "Dữ liệu provision học viên không hợp lệ");

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const request = await beginIdempotentRequest(client, req, "/api/integrations/v1/students/provision");
    if (request.conflict) {
      await client.query("ROLLBACK");
      return res.status(409).json(errorBody("Idempotency-Key đang được dùng cho yêu cầu khác", "IDEMPOTENCY_CONFLICT"));
    }
    if (request.replay) {
      await client.query("COMMIT");
      return res.status(request.replay.status).json(request.replay.body);
    }

    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [payload.externalStudentId]);
    let user = (await client.query(
      `SELECT id, role, email, external_student_id, management_party_id,
              is_management_managed, lms_account_status, management_source_updated_at
       FROM users WHERE external_student_id = $1 FOR UPDATE`,
      [payload.externalStudentId],
    )).rows[0];
    if (!user && payload.externalPartyId) {
      user = (await client.query(
        `SELECT id, role, email, external_student_id, management_party_id,
                is_management_managed, lms_account_status, management_source_updated_at
         FROM users WHERE management_party_id = $1 FOR UPDATE`,
        [payload.externalPartyId],
      )).rows[0] || null;
    }

    if (!user) {
      const sameEmail = (await client.query(
        `SELECT id, role, email, external_student_id, management_party_id,
                is_management_managed, lms_account_status, management_source_updated_at
         FROM users WHERE LOWER(email) = $1 FOR UPDATE`,
        [payload.email],
      )).rows[0];
      if (sameEmail?.external_student_id && sameEmail.external_student_id !== payload.externalStudentId &&
          (!payload.externalPartyId || sameEmail.management_party_id !== payload.externalPartyId)) {
        const body = errorBody("Email đã liên kết với một học viên Management khác", "STUDENT_IDENTITY_CONFLICT");
        return respondTransaction(client, res, request.id, 409, body);
      }
      user = sameEmail || null;
    }
    const alreadyExists = Boolean(user);

    if (user && (user.role === "creator" || user.role === "admin")) {
      return respondTransaction(client, res, request.id, 409,
        errorBody("Tài khoản này đang là giáo viên hoặc quản trị viên; cần rà soát danh tính học viên", "STUDENT_TEACHER_IDENTITY_CONFLICT"));
    }
    if (user) {
      const emailOwner = (await client.query(
        `SELECT id FROM users WHERE LOWER(email) = $1 AND id <> $2 FOR UPDATE`,
        [payload.email, user.id],
      )).rows[0];
      if (emailOwner) return respondTransaction(client, res, request.id, 409,
        errorBody("Email đang thuộc tài khoản LMS khác", "STUDENT_EMAIL_CONFLICT"));
    }

    const effectiveStudentId = payload.studentCode || payload.externalStudentId;

    if (user) {
      if (shouldApplySourceUpdate(user.management_source_updated_at, payload.sourceUpdatedAt)) {
        const updated = await client.query(
          `UPDATE users
           SET google_id = CASE WHEN LOWER(email) <> $1 THEN NULL ELSE google_id END,
               oauth_provider = CASE WHEN LOWER(email) <> $1 THEN 'local'::oauth_provider ELSE oauth_provider END,
               email_verified = CASE WHEN LOWER(email) <> $1 THEN FALSE ELSE email_verified END,
               email = $1,
               external_student_id = $2,
               management_party_id = $3,
               management_phone = $4,
               management_class_source_id = $5,
               department = COALESCE($6, department),
               management_display_name = $7,
               is_management_managed = TRUE,
               lms_account_status = $8,
               lms_last_payment_status = $9,
               management_source_updated_at = $10,
               lms_provisioned_at = COALESCE(lms_provisioned_at, NOW())
           WHERE id = $11
           RETURNING id, lms_account_status, is_management_managed`,
          [payload.email, effectiveStudentId, payload.externalPartyId, payload.phone, payload.classSourceId,
            payload.department, payload.fullName,
            payload.accountStatus, payload.paymentStatus, payload.sourceUpdatedAt, user.id],
        );
        user = { ...user, ...updated.rows[0] };
        await client.query(
          `INSERT INTO student_profiles (user_id, full_name, student_code)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id) DO UPDATE SET
             full_name = EXCLUDED.full_name,
             student_code = COALESCE(EXCLUDED.student_code, student_profiles.student_code),
             updated_at = NOW()`,
          [user.id, payload.fullName, effectiveStudentId],
        );
      }
    } else {
      const username = await createManagedUsername(client, "student", effectiveStudentId, { email: payload.email, fullName: payload.fullName });
      const created = await client.query(
        `INSERT INTO users
           (username, email, password_hash, email_verified, external_student_id,
            management_party_id, management_phone, management_class_source_id,
            department, management_display_name,
            is_management_managed, lms_account_status, lms_last_payment_status,
            management_source_updated_at, lms_provisioned_at)
         VALUES ($1, $2, NULL, FALSE, $3, $4, $5, $6, $7, $8, TRUE, $9, $10, $11, NOW())
         RETURNING id, lms_account_status, is_management_managed`,
        [username, payload.email, effectiveStudentId,
          payload.externalPartyId, payload.phone, payload.classSourceId,
          payload.department, payload.fullName,
          payload.accountStatus, payload.paymentStatus, payload.sourceUpdatedAt],
      );
      user = created.rows[0];
      await client.query(
        `INSERT INTO student_profiles (user_id, full_name, student_code)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id) DO UPDATE SET
           full_name = EXCLUDED.full_name,
           student_code = COALESCE(EXCLUDED.student_code, student_profiles.student_code),
           updated_at = NOW()`,
        [user.id, payload.fullName, effectiveStudentId],
      );
    }

    const body = {
      alreadyExists,
      lmsUserId: Number(user.id),
      provisionStatus: publicAccountStatus(user.lms_account_status),
      correlationId: req.managementIntegration.correlationId,
    };
    return respondTransaction(client, res, request.id, alreadyExists ? 200 : 201, body);
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Management provision integration error:", error.message);
    return internalError(res);
  } finally {
    client.release();
  }
});

// PATCH /api/integrations/v1/students/:externalStudentId/access
// Writes the entitlement projection and the existing enrollment record in one
// transaction, so all current classroom, video and progress guards enforce it.
router.patch("/students/:externalStudentId/access", requireManagementIntegration, async (req, res) => {
  const externalStudentId = normalizedText(req.params.externalStudentId, 128);
  const payload = parseAccess(req.body);
  if (!externalStudentId || !payload) return validationError(res, "Dữ liệu cấp quyền LMS không hợp lệ");

  const client = await getClient();
  try {
    await client.query("BEGIN");
    const endpoint = "/api/integrations/v1/students/:externalStudentId/access";
    const request = await beginIdempotentRequest(client, req, endpoint);
    if (request.conflict) {
      await client.query("ROLLBACK");
      return res.status(409).json(errorBody("Idempotency-Key đang được dùng cho yêu cầu khác", "IDEMPOTENCY_CONFLICT"));
    }
    if (request.replay) {
      await client.query("COMMIT");
      return res.status(request.replay.status).json(request.replay.body);
    }

    await client.query("SELECT pg_advisory_xact_lock(hashtext($1))", [externalStudentId]);
    const userResult = await client.query(
      `SELECT id, is_management_managed, lms_account_status
       FROM users WHERE external_student_id = $1 FOR UPDATE`,
      [externalStudentId],
    );
    const user = userResult.rows[0];
    if (!user) {
      const body = errorBody("Học viên chưa được provision vào LMS", "STUDENT_NOT_PROVISIONED");
      return respondTransaction(client, res, request.id, 409, body);
    }

    const mapping = await mapCourses(client, payload.courseSourceIds);
    if (mapping.missing.length > 0) {
      const body = errorBody("Chưa có mapping khóa học Management - LMS", "COURSE_MAPPING_MISSING", {
        missingCourseSourceIds: mapping.missing,
      });
      return respondTransaction(client, res, request.id, 422, body);
    }

    const courseAccess = [];
    const newlyActivatedCourseIds = [];
    for (const course of mapping.courses) {
      const existingGrantResult = await client.query(
        `SELECT id, access_status, source_payment_id, reason, valid_from, valid_until, source_updated_at
         FROM lms_access_grants
         WHERE user_id = $1 AND course_id = $2 FOR UPDATE`,
        [user.id, course.id],
      );
      const existingGrant = existingGrantResult.rows[0];
      let grant = existingGrant;
      let staleIgnored = false;
      if (existingGrant && new Date(existingGrant.source_updated_at).getTime() > payload.validFrom.getTime()) {
        staleIgnored = true;
      } else {
        const upserted = await client.query(
          `INSERT INTO lms_access_grants
             (user_id, course_id, access_status, source_payment_id, reason, valid_from,
              valid_until, source_updated_at, revoked_at, correlation_id)
           VALUES ($1, $2, $3::varchar, $4, $5, $6::timestamptz, $7, $6::timestamptz,
                   CASE WHEN $3::varchar IN ('revoked', 'suspended') THEN $6::timestamptz ELSE NULL END, $8)
           ON CONFLICT (user_id, course_id) DO UPDATE SET
             access_status = EXCLUDED.access_status,
             source_payment_id = EXCLUDED.source_payment_id,
             reason = EXCLUDED.reason,
             valid_from = EXCLUDED.valid_from,
             valid_until = EXCLUDED.valid_until,
             source_updated_at = EXCLUDED.source_updated_at,
             revoked_at = EXCLUDED.revoked_at,
             correlation_id = EXCLUDED.correlation_id
           RETURNING id, access_status, source_payment_id, reason, valid_from, valid_until, source_updated_at`,
          [user.id, course.id, payload.accessStatus, payload.sourcePaymentId, payload.reason,
            payload.validFrom, payload.validUntil, req.managementIntegration.correlationId],
        );
        grant = upserted.rows[0];
      }

      const enrollmentStatus = effectiveEnrollmentStatus(grant);
      await client.query(
        `INSERT INTO enrollments (user_id, course_id, status)
         VALUES ($1, $2, $3)
         ON CONFLICT (user_id, course_id) DO UPDATE SET status = EXCLUDED.status`,
        [user.id, course.id, enrollmentStatus],
      );
      if (!staleIgnored && enrollmentStatus === "active" && (!existingGrant || existingGrant.access_status !== "active")) {
        newlyActivatedCourseIds.push(Number(course.id));
      }
      courseAccess.push({
        courseSourceId: course.external_course_id,
        lmsCourseId: Number(course.id),
        accessStatus: grant.access_status,
        enrollmentStatus,
        staleIgnored,
      });
    }

    const accountStatus = await deriveAccountStatus(client, user.id, user.lms_account_status);
    await client.query(
      `UPDATE users
       SET lms_account_status = CASE WHEN role IN ('creator', 'admin') THEN lms_account_status ELSE $1 END
       WHERE id = $2`,
      [accountStatus, user.id],
    );

    const body = {
      success: true,
      externalStudentId,
      lmsUserId: Number(user.id),
      accountStatus: publicAccountStatus(accountStatus),
      accessStatus: payload.accessStatus,
      courseAccess,
      correlationId: req.managementIntegration.correlationId,
    };
    const response = await respondTransaction(client, res, request.id, 200, body);
    for (const activatedCourseId of newlyActivatedCourseIds) {
      notifyCourseAccessGranted({
        userId: Number(user.id),
        courseId: activatedCourseId,
        grantSource: "internal_entitlement",
        skipIfPendingMembershipApproval: true,
      }).catch((notifyError) => {
        console.error("[MANAGEMENT ACCESS EMAIL WARNING]", notifyError?.message || notifyError);
      });
    }
    return response;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => {});
    console.error("Management access integration error:", error.message);
    return internalError(res);
  } finally {
    client.release();
  }
});

export default router;
