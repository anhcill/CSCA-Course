import { query as defaultQuery } from "../db/connect.js";
import { recordAuditEvent } from "./audit.service.js";
import { getPrivateFacePreviewUrl } from "./teacherFaceAttendance.service.js";

/**
 * Determines whether Cách 1 facial attendance enforcement applies to a specific session.
 * Historical sessions before the teacher's face enrollment was approved retain legacy behavior.
 */
export const isFaceAttendanceRequiredForSession = ({ sessionStartTime, enrollment }) => {
  if (!enrollment) return false;
  const effectiveApprovedAt = enrollment.first_approved_at || enrollment.reviewed_at;
  const isEnforcedStatus =
    enrollment.status === "approved" ||
    (enrollment.status === "unlocked" && Boolean(enrollment.first_approved_at));
  if (!isEnforcedStatus || !effectiveApprovedAt) {
    return false;
  }
  const startMs = new Date(sessionStartTime).getTime();
  const approvedMs = new Date(effectiveApprovedAt).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(approvedMs)) return false;
  return startMs >= approvedMs;
};

/**
 * Calculates duration in hours between two timestamps, with safe rounding, explicit override support, and fallbacks.
 */
export const calculateSessionDurationHours = (startTime, endTime, explicitDuration) => {
  if (explicitDuration !== undefined && explicitDuration !== null) {
    const explicitNum = Number(explicitDuration);
    if (Number.isFinite(explicitNum) && explicitNum > 0) {
      return Number(Math.max(0.25, Math.min(12, explicitNum)).toFixed(2));
    }
  }
  if (!startTime || !endTime) return 2.0;
  const start = new Date(startTime).getTime();
  const end = new Date(endTime).getTime();
  if (Number.isNaN(start) || Number.isNaN(end) || end <= start) return 2.0;
  const hours = (end - start) / (1000 * 60 * 60);
  return Number(Math.max(0.25, Math.min(12, hours)).toFixed(2));
};

/**
 * Determines whether a session counts as completed/taught.
 */
export const isSessionCompleted = (session) => {
  if (!session || session.status === "cancelled" || session.is_payable === false) return false;
  if (session.status === "ended") return true;
  if (session.end_time) {
    const end = new Date(session.end_time).getTime();
    if (!Number.isNaN(end) && end <= Date.now()) return true;
  }
  return false;
};

const hasSalaryVisibilityColumns = async (db = { query: defaultQuery }) => {
  try {
    const res = await db.query(
      `SELECT 1 FROM information_schema.columns
       WHERE table_schema = 'public'
         AND table_name = 'users'
         AND column_name = 'salary_visible_to_teacher'
       LIMIT 1`,
    );
    return res.rows.length > 0;
  } catch {
    return false;
  }
};

/**
 * Checks whether a user is allowed to view their own teacher salary summary.
 * Admins can always view; teachers can only view when Admin has explicitly unlocked them.
 */
export const canTeacherViewOwnSalary = async (userId, db = { query: defaultQuery }) => {
  const hasCol = await hasSalaryVisibilityColumns(db);
  const res = await db.query(
    hasCol
      ? `SELECT role, COALESCE(salary_visible_to_teacher, FALSE) AS salary_visible_to_teacher FROM users WHERE id = $1`
      : `SELECT role, FALSE AS salary_visible_to_teacher FROM users WHERE id = $1`,
    [userId],
  );
  const row = res.rows[0];
  if (!row) return false;
  if (row.role === "admin") return true;
  return Boolean(row.salary_visible_to_teacher);
};

/**
 * Updates salary visibility lock for a single designated teacher.
 */
export const updateTeacherSalaryVisibility = async ({
  teacherId,
  visible,
  actorId,
  db = { query: defaultQuery },
}) => {
  const isVisible = Boolean(visible);
  const res = await db.query(
    `UPDATE users
     SET salary_visible_to_teacher = $2,
         salary_visibility_updated_at = NOW(),
         salary_visibility_updated_by = $3
     WHERE id = $1
     RETURNING id, username, email, role, salary_visible_to_teacher, salary_visibility_updated_at`,
    [teacherId, isVisible, actorId || null],
  );
  const updated = res.rows[0];
  if (!updated) throw new Error("TEACHER_NOT_FOUND");

  await recordAuditEvent({
    actorId,
    action: isVisible ? "teacher.salary.unlocked" : "teacher.salary.locked",
    entityType: "user",
    entityId: teacherId,
    details: { salaryVisibleToTeacher: isVisible },
    db,
  }).catch(() => {});

  return {
    id: updated.id,
    username: updated.username,
    email: updated.email,
    role: updated.role,
    salaryVisibleToTeacher: Boolean(updated.salary_visible_to_teacher),
    salaryVisibilityUpdatedAt: updated.salary_visibility_updated_at || null,
  };
};

/**
 * Bulk updates salary visibility lock for designated teacher IDs or all non-admin teachers.
 */
export const bulkUpdateTeacherSalaryVisibility = async ({
  teacherIds = null,
  visible,
  actorId,
  db = { query: defaultQuery },
}) => {
  const isVisible = Boolean(visible);
  const hasFilter = Array.isArray(teacherIds) && teacherIds.length > 0;
  const res = hasFilter
    ? await db.query(
      `UPDATE users
       SET salary_visible_to_teacher = $1,
           salary_visibility_updated_at = NOW(),
           salary_visibility_updated_by = $2
       WHERE id = ANY($3::bigint[]) AND role <> 'admin'
       RETURNING id`,
      [isVisible, actorId || null, teacherIds],
    )
    : await db.query(
      `UPDATE users
       SET salary_visible_to_teacher = $1,
           salary_visibility_updated_at = NOW(),
           salary_visibility_updated_by = $2
       WHERE role <> 'admin'
         AND (role = 'creator'
           OR EXISTS (SELECT 1 FROM live_classes lc WHERE lc.instructor_id = users.id)
           OR EXISTS (SELECT 1 FROM class_teachers ct WHERE ct.teacher_id = users.id AND ct.status = 'active'))
       RETURNING id`,
      [isVisible, actorId || null],
    );

  const updatedIds = res.rows.map((r) => r.id);
  await recordAuditEvent({
    actorId,
    action: isVisible ? "teacher.salary.bulk_unlocked" : "teacher.salary.bulk_locked",
    entityType: "user",
    entityId: actorId || 0,
    details: { salaryVisibleToTeacher: isVisible, updatedCount: updatedIds.length, teacherIds: updatedIds },
    db,
  }).catch(() => {});

  return {
    salaryVisibleToTeacher: isVisible,
    updatedCount: updatedIds.length,
    updatedIds,
  };
};

const VALID_SETTLEMENT_STATUSES = ["pending", "processing", "partial", "paid", "hold"];

export const parseClassIdFromPeriod = (period) => {
  if (typeof period !== "string") return null;
  const match = /^class:(\d+)$/.exec(period.trim());
  if (!match) return null;
  const num = Number(match[1]);
  return Number.isSafeInteger(num) && num > 0 ? num : null;
};

export const buildClassSettlementPeriod = (classId) => `class:${Number(classId)}`;

export const resolveSettlementScope = ({ classId = null, liveClassId = null, period = "all", sourceSystem = null } = {}) => {
  const rawClassId = classId ?? liveClassId ?? null;
  if (rawClassId !== null && rawClassId !== undefined && rawClassId !== "") {
    const parsed = Number(rawClassId);
    if (!Number.isSafeInteger(parsed) || parsed <= 0) {
      throw new Error("INVALID_CLASS_ID");
    }
    return {
      liveClassId: parsed,
      targetPeriod: buildClassSettlementPeriod(parsed),
    };
  }
  const fromPeriod = parseClassIdFromPeriod(period);
  if (fromPeriod) {
    return {
      liveClassId: fromPeriod,
      targetPeriod: buildClassSettlementPeriod(fromPeriod),
    };
  }
  return {
    liveClassId: null,
    targetPeriod: sourceSystem === "internal_management" ? "all" : (period || "all"),
  };
};

const hasSettlementHasMeaningfulData = (row) => {
  if (!row) return false;
  return (
    Number(row.bonus_amount || 0) > 0
    || Number(row.deduction_amount || 0) > 0
    || Number(row.paid_amount || 0) > 0
    || Number(row.advance_applied_amount || 0) > 0
    || (row.payment_status && row.payment_status !== "pending")
    || Boolean(String(row.notes || "").trim())
    || Boolean(row.proof_url)
  );
};

const computeEffectiveSettlement = ({
  accruedSalary = 0,
  bonusAmount = 0,
  deductionAmount = 0,
  rawStatus = "pending",
  rawPaidAmount = null,
  rawAdvanceApplied = 0,
}) => {
  const accrued = Math.max(0, Math.round(Number(accruedSalary) || 0));
  const bonus = Math.max(0, Math.round(Number(bonusAmount) || 0));
  const deduction = Math.max(0, Math.round(Number(deductionAmount) || 0));
  const netAccruedSalary = Math.max(0, accrued + bonus - deduction);

  const hasExplicitPaidAmount = rawPaidAmount !== null && rawPaidAmount !== undefined;
  const numericPaid = hasExplicitPaidAmount ? Math.max(0, Math.round(Number(rawPaidAmount) || 0)) : 0;
  // Preserve compatibility with pre-090 rows marked 'paid' before paid_amount existed.
  const paidAmount = numericPaid > 0
    ? numericPaid
    : (rawStatus === "paid" ? netAccruedSalary : 0);
  const advanceAppliedAmount = Math.max(0, Math.round(Number(rawAdvanceApplied) || 0));
  const remainingAmount = Math.max(0, netAccruedSalary - paidAmount);

  let effectivePaymentStatus;
  if (rawStatus === "hold") {
    effectivePaymentStatus = "hold";
  } else if (paidAmount > 0 && remainingAmount > 0) {
    effectivePaymentStatus = "partial";
  } else if (remainingAmount === 0 && (rawStatus === "paid" || (netAccruedSalary > 0 && paidAmount >= netAccruedSalary))) {
    effectivePaymentStatus = "paid";
  } else if (rawStatus === "processing") {
    effectivePaymentStatus = "processing";
  } else {
    effectivePaymentStatus = "pending";
  }

  const isCleared = effectivePaymentStatus === "paid";
  return {
    bonusAmount: bonus,
    deductionAmount: deduction,
    netAccruedSalary,
    paidAmount,
    advanceAppliedAmount,
    remainingAmount,
    paymentStatus: effectivePaymentStatus,
    isCleared,
  };
};

const serializePaymentHistoryRow = (row) => {
  const classId = row.live_class_id ? Number(row.live_class_id) : parseClassIdFromPeriod(row.period);
  return {
    id: Number(row.id),
    teacherId: Number(row.teacher_id),
    classId: classId || null,
    externalPaymentId: row.external_payment_id || null,
    period: row.period || "all",
    cashAmount: Math.round(Number(row.cash_amount || 0)),
    advanceAppliedAmount: Math.round(Number(row.advance_applied_amount || 0)),
    totalSettledAmount: Math.round(Number(row.total_settled_amount || 0)),
    bonusAmount: Math.round(Number(row.bonus_amount || 0)),
    deductionAmount: Math.round(Number(row.deduction_amount || 0)),
    remainingAfter: Math.round(Number(row.remaining_after || 0)),
    paymentStatus: row.payment_status || "paid",
    paymentMethod: row.payment_method || null,
    transferReference: row.transfer_reference || null,
    receiptCode: row.receipt_code || null,
    notes: row.notes || "",
    proofUrl: row.proof_url || null,
    proofFileName: row.proof_file_name || null,
    paidAt: row.paid_at || row.created_at || null,
  };
};

const fetchTeacherPaymentHistory = async (teacherId, db = { query: defaultQuery }) => {
  try {
    const res = await db.query(
      `SELECT id, teacher_id, live_class_id, external_payment_id, period, cash_amount, advance_applied_amount,
              total_settled_amount, bonus_amount, deduction_amount, remaining_after, payment_status,
              payment_method, transfer_reference, receipt_code, notes, proof_url, proof_file_name,
              paid_at, created_at
       FROM teacher_salary_payments
       WHERE teacher_id = $1
       ORDER BY paid_at DESC, id DESC`,
      [teacherId],
    );
    return res.rows.map(serializePaymentHistoryRow);
  } catch {
    try {
      const legacyRes = await db.query(
        `SELECT id, teacher_id, external_payment_id, period, cash_amount, advance_applied_amount,
                total_settled_amount, bonus_amount, deduction_amount, remaining_after, payment_status,
                payment_method, transfer_reference, receipt_code, notes, proof_url, proof_file_name,
                paid_at, created_at
         FROM teacher_salary_payments
         WHERE teacher_id = $1
         ORDER BY paid_at DESC, id DESC`,
        [teacherId],
      );
      return legacyRes.rows.map(serializePaymentHistoryRow);
    } catch {
      return [];
    }
  }
};

const resolveSessionSalaryOverride = (
  overrideRow,
  {
    baseDurationHours,
    baseHourlyRate,
    baseCompleted,
    baseIsPayable = true,
  },
) => {
  if (!overrideRow) {
    const amount = baseIsPayable ? Math.round(baseDurationHours * baseHourlyRate) : 0;
    return {
      durationHours: baseDurationHours,
      effectiveHourlyRate: baseHourlyRate,
      isPayable: baseIsPayable,
      isCompleted: baseCompleted,
      earnedAmount: baseCompleted && baseIsPayable ? amount : 0,
      projectedAmount: baseIsPayable ? amount : 0,
      hasOverride: false,
      customAmount: null,
      overrideNote: "",
      salaryOverride: null,
    };
  }

  const durationHours = overrideRow.duration_hours !== null && overrideRow.duration_hours !== undefined
    ? Number(Math.max(0.25, Math.min(16, Number(overrideRow.duration_hours))).toFixed(2))
    : baseDurationHours;
  const effectiveHourlyRate = overrideRow.hourly_rate_override !== null && overrideRow.hourly_rate_override !== undefined
    ? Math.max(0, Number(overrideRow.hourly_rate_override))
    : baseHourlyRate;
  const isPayable = overrideRow.is_payable !== null && overrideRow.is_payable !== undefined
    ? Boolean(overrideRow.is_payable)
    : baseIsPayable;
  const isCompleted = !isPayable
    ? false
    : (overrideRow.is_completed_override !== null && overrideRow.is_completed_override !== undefined
      ? Boolean(overrideRow.is_completed_override)
      : baseCompleted);
  const customAmount = overrideRow.custom_amount !== null && overrideRow.custom_amount !== undefined
    ? Math.max(0, Math.round(Number(overrideRow.custom_amount)))
    : null;
  const baseAmount = !isPayable
    ? 0
    : (customAmount !== null ? customAmount : Math.round(durationHours * effectiveHourlyRate));
  const note = String(overrideRow.note || "").trim();

  return {
    durationHours,
    effectiveHourlyRate,
    isPayable,
    isCompleted,
    earnedAmount: isCompleted && isPayable ? baseAmount : 0,
    projectedAmount: isPayable ? baseAmount : 0,
    hasOverride: true,
    customAmount,
    overrideNote: note,
    salaryOverride: {
      durationHours: overrideRow.duration_hours !== null && overrideRow.duration_hours !== undefined
        ? Number(overrideRow.duration_hours) : null,
      hourlyRateOverride: overrideRow.hourly_rate_override !== null && overrideRow.hourly_rate_override !== undefined
        ? Number(overrideRow.hourly_rate_override) : null,
      customAmount,
      isPayable: overrideRow.is_payable !== null && overrideRow.is_payable !== undefined
        ? Boolean(overrideRow.is_payable) : null,
      isCompletedOverride: overrideRow.is_completed_override !== null && overrideRow.is_completed_override !== undefined
        ? Boolean(overrideRow.is_completed_override) : null,
      note,
      sourceSystem: overrideRow.source_system || null,
      updatedAt: overrideRow.updated_at || null,
    },
  };
};

/**
 * Retrieves the full salary detail for a specific teacher, including breakdown by class, session, and settlement.
 */
export const getTeacherSalaryDetail = async (teacherId, db = { query: defaultQuery }) => {
  const hasVisibilityCols = await hasSalaryVisibilityColumns(db);
  const userResult = await db.query(
    `SELECT u.id, u.username, u.email, u.avatar_url, u.role,
            COALESCE(u.hourly_rate, 0)::numeric(12,2) AS hourly_rate,
            ${hasVisibilityCols ? "COALESCE(u.salary_visible_to_teacher, FALSE)" : "FALSE"} AS salary_visible_to_teacher,
            ${hasVisibilityCols ? "u.salary_visibility_updated_at" : "NULL::timestamptz"} AS salary_visibility_updated_at,
            COALESCE(sp.full_name, u.username) AS full_name
     FROM users u
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     WHERE u.id = $1`,
    [teacherId],
  );

  const teacher = userResult.rows[0];
  if (!teacher) return null;

  const teacherHourlyRate = Number(teacher.hourly_rate || 0);

  // Get active classes taught by this teacher
  const classesResult = await db.query(
    `SELECT lc.id, lc.title, lc.course_id, lc.status AS class_status, lc.created_at AS class_created_at,
            lc.hourly_rate_override AS class_rate_override,
            COALESCE(c.title, c.name) AS course_title,
            ct.hourly_rate_override AS teacher_class_rate_override,
            ct.teaching_role
     FROM live_classes lc
     LEFT JOIN courses c ON c.id = lc.course_id
     LEFT JOIN class_teachers ct ON ct.live_class_id = lc.id AND ct.teacher_id = $1
       AND ct.status = 'active' AND ct.teaching_role IN ('lead', 'co_teacher')
     WHERE lc.status <> 'cancelled'
       AND ((lc.instructor_id = $1 AND NOT EXISTS (
         SELECT 1 FROM class_teachers mapping
         WHERE mapping.live_class_id = lc.id AND mapping.teacher_id = $1
       )) OR ct.id IS NOT NULL)
     ORDER BY lc.created_at DESC`,
    [teacherId],
  );

  const classRows = classesResult.rows;
  const classIds = classRows.map((c) => c.id);

  let sessionsByClass = {};
  if (classIds.length > 0) {
    let sessionsResult;
    try {
      sessionsResult = await db.query(
        `SELECT cs.id, cs.live_class_id, cs.title, cs.start_time, cs.end_time, cs.status,
                cs.duration_hours, cs.is_payable
         FROM class_sessions cs
         WHERE cs.live_class_id = ANY($1::bigint[])
           AND cs.status <> 'cancelled'
         ORDER BY cs.start_time ASC, cs.id ASC`,
        [classIds],
      );
    } catch {
      sessionsResult = await db.query(
        `SELECT cs.id, cs.live_class_id, cs.title, cs.start_time, cs.end_time, cs.status,
                NULL::numeric(4,2) AS duration_hours, cs.is_payable
         FROM class_sessions cs
         WHERE cs.live_class_id = ANY($1::bigint[])
           AND cs.status <> 'cancelled'
         ORDER BY cs.start_time ASC, cs.id ASC`,
        [classIds],
      );
    }

    for (const session of sessionsResult.rows) {
      if (!sessionsByClass[session.live_class_id]) {
        sessionsByClass[session.live_class_id] = [];
      }
      sessionsByClass[session.live_class_id].push(session);
    }
  }

  // Load ALL settlement records for this teacher (per-class + optional legacy 'all')
  let allSettlementRows = [];
  try {
    const settlementResult = await db.query(
      `SELECT period, live_class_id, bonus_amount, deduction_amount, paid_amount, advance_applied_amount,
              remaining_amount, payment_status, notes, paid_at, proof_url, proof_file_name,
              last_payment_reference, source_system, source_updated_at, settled_by, updated_at
       FROM teacher_salary_settlements
       WHERE teacher_id = $1`,
      [teacherId],
    );
    allSettlementRows = settlementResult.rows || [];
  } catch {
    try {
      const noClassColRes = await db.query(
        `SELECT period, NULL::bigint AS live_class_id, bonus_amount, deduction_amount, paid_amount,
                advance_applied_amount, remaining_amount, payment_status, notes, paid_at, proof_url,
                proof_file_name, last_payment_reference, source_system, source_updated_at, settled_by, updated_at
         FROM teacher_salary_settlements
         WHERE teacher_id = $1`,
        [teacherId],
      );
      allSettlementRows = noClassColRes.rows || [];
    } catch {
      try {
        const legacyResult = await db.query(
          `SELECT period, NULL::bigint AS live_class_id, bonus_amount, deduction_amount,
                  payment_status, notes, paid_at, settled_by, updated_at
           FROM teacher_salary_settlements
           WHERE teacher_id = $1`,
          [teacherId],
        );
        allSettlementRows = legacyResult.rows || [];
      } catch {
        allSettlementRows = [];
      }
    }
  }

  const classSettlementByClassId = new Map();
  let settlement = null; // legacy 'all' settlement row (unassigned to any specific class)
  for (const row of allSettlementRows) {
    const rowClassId = row.live_class_id ? Number(row.live_class_id) : parseClassIdFromPeriod(row.period);
    if (rowClassId) {
      classSettlementByClassId.set(String(rowClassId), row);
    } else if (row.period === "all") {
      settlement = row;
    }
  }

  const paymentHistory = await fetchTeacherPaymentHistory(teacherId, db);
  const classPaymentsByClassId = new Map();
  const unassignedPaymentHistory = [];
  for (const pay of paymentHistory) {
    if (pay.classId) {
      const key = String(pay.classId);
      if (!classPaymentsByClassId.has(key)) classPaymentsByClassId.set(key, []);
      classPaymentsByClassId.get(key).push(pay);
    } else {
      unassignedPaymentHistory.push(pay);
    }
  }

  // Load optional facial enrollment & per-session face attendance records (Cách 1)
  let faceEnrollment = null;
  const faceAttendanceBySessionId = new Map();
  const salaryOverrideBySessionId = new Map();
  const allSessionIds = Object.values(sessionsByClass)
    .flat()
    .map((s) => s.id);
  try {
    const enrollmentRes = await db.query(
      `SELECT id, teacher_id, status, reviewed_at, submitted_at, review_note
       FROM teacher_face_enrollments
       WHERE teacher_id = $1`,
      [teacherId],
    );
    faceEnrollment = enrollmentRes.rows[0] || null;

    if (allSessionIds.length > 0) {
      const attRes = await db.query(
        `SELECT *
         FROM teacher_session_attendance
         WHERE teacher_id = $1 AND session_id = ANY($2::bigint[])`,
        [teacherId, allSessionIds],
      );
      for (const row of attRes.rows) {
        faceAttendanceBySessionId.set(String(row.session_id), row);
      }
    }
  } catch {
    // Graceful fallback if migration 087 hasn't run in a test sandbox
    faceEnrollment = null;
  }

  if (allSessionIds.length > 0) {
    try {
      const ovRes = await db.query(
        `SELECT session_id, duration_hours, hourly_rate_override, custom_amount,
                is_payable, is_completed_override, note, source_system, updated_at
         FROM teacher_session_salary_overrides
         WHERE teacher_id = $1 AND session_id = ANY($2::bigint[])`,
        [teacherId, allSessionIds],
      );
      for (const row of ovRes.rows) {
        salaryOverrideBySessionId.set(String(row.session_id), row);
      }
    } catch {
      // Graceful fallback if migration 091 hasn't run in a test sandbox
    }
  }

  let totalScheduledSessions = 0;
  let totalCompletedSessions = 0;
  let totalCompletedHours = 0;
  let totalProjectedHours = 0;
  let totalAccruedSalary = 0;
  let totalProjectedSalary = 0;
  let attendancePendingSessions = 0;
  let lateSessionsCount = 0;
  let earlyLeaveSessionsCount = 0;

  const classes = await Promise.all(classRows.map(async (cls) => {
    // Effective rate: check teacher-class override, then class override, then teacher default
    const effectiveRate = Number(
      cls.teacher_class_rate_override ?? cls.class_rate_override ?? teacherHourlyRate,
    );

    const rawSessions = sessionsByClass[cls.id] || [];
    let classCompletedSessions = 0;
    let classCompletedHours = 0;
    let classTotalHours = 0;
    let classAccruedSalary = 0;
    let classProjectedSalary = 0;
    let classAttendancePending = 0;
    let classLateCount = 0;
    let classEarlyLeaveCount = 0;
    let firstSessionAt = null;
    let lastSessionAt = null;

    const sessions = await Promise.all(rawSessions.map(async (session, index) => {
      if (session.start_time) {
        const sMs = new Date(session.start_time).getTime();
        if (Number.isFinite(sMs)) {
          if (!firstSessionAt || sMs < new Date(firstSessionAt).getTime()) firstSessionAt = session.start_time;
        }
      }
      const endCandidate = session.end_time || session.start_time;
      if (endCandidate) {
        const eMs = new Date(endCandidate).getTime();
        if (Number.isFinite(eMs)) {
          if (!lastSessionAt || eMs > new Date(lastSessionAt).getTime()) lastSessionAt = endCandidate;
        }
      }
      const durationHours = calculateSessionDurationHours(session.start_time, session.end_time, session.duration_hours);
      const timeCompleted = isSessionCompleted(session);
      const isLive = session.status === "live";

      const attRow = faceAttendanceBySessionId.get(String(session.id)) || null;
      const faceRequired = isFaceAttendanceRequiredForSession({
        sessionStartTime: session.start_time,
        enrollment: faceEnrollment,
      });

      const payrollEligibleByFace = attRow ? Boolean(attRow.payroll_eligible) : false;
      const isExplicitlyRejected = attRow?.admin_override_status === "rejected";
      const isExplicitlyApproved = attRow?.admin_override_status === "approved";

      let completed = timeCompleted;
      let isAttendancePending = false;

      if (isExplicitlyRejected) {
        completed = false;
      } else if (isExplicitlyApproved && session.status !== "cancelled" && session.is_payable !== false) {
        completed = timeCompleted || Boolean(attRow?.check_in_at || attRow?.check_out_at || attRow?.admin_override_status === "approved");
      } else if (payrollEligibleByFace && session.status !== "cancelled" && session.is_payable !== false) {
        // Real-time flexible attendance: once teacher completes BOTH real Check-in + Check-out,
        // the session counts as completed immediately even if taught earlier than scheduled end_time.
        completed = true;
      } else if (faceRequired && timeCompleted) {
        completed = false;
        isAttendancePending = true;
      }

      const lateMinutes = Number(attRow?.late_minutes || 0);
      const earlyLeaveMinutes = Number(attRow?.early_leave_minutes || 0);
      if (isAttendancePending) {
        attendancePendingSessions += 1;
        classAttendancePending += 1;
      }
      if (attRow?.check_in_status === "late" || lateMinutes > 0) {
        lateSessionsCount += 1;
        classLateCount += 1;
      }
      if (attRow?.check_out_status === "early_leave" || earlyLeaveMinutes > 0) {
        earlyLeaveSessionsCount += 1;
        classEarlyLeaveCount += 1;
      }

      const resolved = resolveSessionSalaryOverride(
        salaryOverrideBySessionId.get(String(session.id)) || null,
        {
          baseDurationHours: durationHours,
          baseHourlyRate: effectiveRate,
          baseCompleted: completed,
          baseIsPayable: session.is_payable !== false,
        },
      );
      const effectiveDurationHours = resolved.durationHours;
      const effectiveSessionRate = resolved.effectiveHourlyRate;
      const effectiveCompleted = resolved.isCompleted;
      const sessionSalary = resolved.earnedAmount;
      const projectedSalary = resolved.projectedAmount;

      if (effectiveCompleted) {
        classCompletedSessions += 1;
        classCompletedHours += effectiveDurationHours;
        classAccruedSalary += sessionSalary;
      }

      classTotalHours += effectiveDurationHours;
      classProjectedSalary += projectedSalary;

      const [checkInPhotoUrl, checkOutPhotoUrl] = attRow
        ? await Promise.all([
            attRow.check_in_r2_key ? getPrivateFacePreviewUrl(attRow.check_in_r2_key) : null,
            attRow.check_out_r2_key ? getPrivateFacePreviewUrl(attRow.check_out_r2_key) : null,
          ])
        : [null, null];

      return {
        id: session.id,
        sessionNumber: index + 1,
        title: session.title,
        startTime: session.start_time,
        endTime: session.end_time,
        status: session.status,
        durationHours: effectiveDurationHours,
        effectiveHourlyRate: effectiveSessionRate,
        isPayable: resolved.isPayable,
        isCustomDuration: (session.duration_hours !== null && session.duration_hours !== undefined) || resolved.salaryOverride?.durationHours != null,
        isCompleted: effectiveCompleted,
        isTimeCompleted: timeCompleted,
        isAttendancePending: resolved.hasOverride && resolved.salaryOverride?.isCompletedOverride != null ? false : isAttendancePending,
        isLive,
        earnedAmount: sessionSalary,
        projectedAmount: projectedSalary,
        salaryOverride: resolved.salaryOverride,
        faceAttendance: {
          required: faceRequired,
          hasRecord: Boolean(attRow),
          checkInAt: attRow?.check_in_at || null,
          checkInStatus: attRow?.check_in_status || null,
          lateMinutes,
          checkInLivenessScore: attRow?.check_in_liveness_score !== null && attRow?.check_in_liveness_score !== undefined
            ? Number(attRow.check_in_liveness_score)
            : null,
          checkInFaceSimilarity: attRow?.check_in_face_similarity !== null && attRow?.check_in_face_similarity !== undefined
            ? Number(attRow.check_in_face_similarity)
            : null,
          checkInPhotoUrl,
          checkOutAt: attRow?.check_out_at || null,
          checkOutStatus: attRow?.check_out_status || null,
          earlyLeaveMinutes,
          checkOutLivenessScore: attRow?.check_out_liveness_score !== null && attRow?.check_out_liveness_score !== undefined
            ? Number(attRow.check_out_liveness_score)
            : null,
          checkOutFaceSimilarity: attRow?.check_out_face_similarity !== null && attRow?.check_out_face_similarity !== undefined
            ? Number(attRow.check_out_face_similarity)
            : null,
          checkOutPhotoUrl,
          payrollEligible: payrollEligibleByFace,
          adminOverrideStatus: attRow?.admin_override_status || null,
          adminOverrideNote: attRow?.admin_override_note || "",
        },
      };
    }));

    const totalSessions = sessions.length;
    const remainingSessions = Math.max(0, totalSessions - classCompletedSessions);
    const progressPct = totalSessions > 0 ? Math.round((classCompletedSessions / totalSessions) * 100) : 0;
    const avgDurationHours = totalSessions > 0 ? Number((classTotalHours / totalSessions).toFixed(1)) : 2.0;

    const clsSettlementRow = classSettlementByClassId.get(String(cls.id)) || null;
    const clsPayments = classPaymentsByClassId.get(String(cls.id)) || [];
    const clsEffective = computeEffectiveSettlement({
      accruedSalary: classAccruedSalary,
      bonusAmount: clsSettlementRow?.bonus_amount || 0,
      deductionAmount: clsSettlementRow?.deduction_amount || 0,
      rawStatus: clsSettlementRow?.payment_status || "pending",
      rawPaidAmount: clsSettlementRow?.paid_amount,
      rawAdvanceApplied: clsSettlementRow?.advance_applied_amount || 0,
    });
    const clsProofUrl = clsSettlementRow?.proof_url || clsPayments.find((p) => p.proofUrl)?.proofUrl || null;
    const clsProofFileName = clsSettlementRow?.proof_file_name || clsPayments.find((p) => p.proofFileName)?.proofFileName || null;
    const clsSettlementObj = {
      classId: Number(cls.id),
      period: buildClassSettlementPeriod(cls.id),
      accruedSalary: Math.round(classAccruedSalary),
      bonusAmount: clsEffective.bonusAmount,
      deductionAmount: clsEffective.deductionAmount,
      netAccruedSalary: clsEffective.netAccruedSalary,
      paidAmount: clsEffective.paidAmount,
      advanceAppliedAmount: clsEffective.advanceAppliedAmount,
      remainingAmount: clsEffective.remainingAmount,
      paymentStatus: clsEffective.paymentStatus,
      isCleared: clsEffective.isCleared,
      notes: clsSettlementRow?.notes || "",
      paidAt: clsSettlementRow?.paid_at || null,
      proofUrl: clsProofUrl,
      proofFileName: clsProofFileName,
      lastPaymentReference: clsSettlementRow?.last_payment_reference || null,
      sourceSystem: clsSettlementRow?.source_system || null,
      sourceUpdatedAt: clsSettlementRow?.source_updated_at || null,
      settledBy: clsSettlementRow?.settled_by || null,
      updatedAt: clsSettlementRow?.updated_at || null,
    };

    totalScheduledSessions += totalSessions;
    totalCompletedSessions += classCompletedSessions;
    totalCompletedHours += classCompletedHours;
    totalProjectedHours += classTotalHours;
    totalAccruedSalary += classAccruedSalary;
    totalProjectedSalary += classProjectedSalary;

    return {
      classId: cls.id,
      code: `LIVE-${cls.id}`,
      title: cls.title,
      courseTitle: cls.course_title || "Khóa học trực tuyến",
      classStatus: cls.class_status || "active",
      createdAt: cls.class_created_at || null,
      firstSessionAt,
      lastSessionAt,
      teachingRole: cls.teaching_role || "lead",
      effectiveHourlyRate: effectiveRate,
      teacherClassRateOverride: cls.teacher_class_rate_override ? Number(cls.teacher_class_rate_override) : null,
      classRateOverride: cls.class_rate_override ? Number(cls.class_rate_override) : null,
      hasCustomRate: effectiveRate !== teacherHourlyRate,
      totalSessions,
      completedSessions: classCompletedSessions,
      remainingSessions,
      attendancePendingSessions: classAttendancePending,
      lateSessionsCount: classLateCount,
      earlyLeaveSessionsCount: classEarlyLeaveCount,
      avgDurationHours,
      completedHours: Number(classCompletedHours.toFixed(1)),
      totalHours: Number(classTotalHours.toFixed(1)),
      accruedSalary: Math.round(classAccruedSalary),
      projectedSalary: Math.round(classProjectedSalary),
      progressPct,
      bonusAmount: clsEffective.bonusAmount,
      deductionAmount: clsEffective.deductionAmount,
      netAccruedSalary: clsEffective.netAccruedSalary,
      paidAmount: clsEffective.paidAmount,
      advanceAppliedAmount: clsEffective.advanceAppliedAmount,
      remainingAmount: clsEffective.remainingAmount,
      paymentStatus: clsEffective.paymentStatus,
      isCleared: clsEffective.isCleared,
      paymentNotes: clsSettlementObj.notes,
      paidAt: clsSettlementObj.paidAt,
      proofUrl: clsProofUrl,
      proofFileName: clsProofFileName,
      settlement: clsSettlementObj,
      paymentHistory: clsPayments,
      sessions,
    };
  }));

  const totalRemainingSessions = Math.max(0, totalScheduledSessions - totalCompletedSessions);
  const overallProgressPct = totalScheduledSessions > 0
    ? Math.round((totalCompletedSessions / totalScheduledSessions) * 100)
    : 0;

  const hasPerClassSettlements = classSettlementByClassId.size > 0;
  const hasLegacyUnassignedSettlement = hasSettlementHasMeaningfulData(settlement);

  const paidClassesCount = classes.filter((c) => c.paymentStatus === "paid" && Number(c.remainingAmount || 0) === 0).length;
  const partialClassesCount = classes.filter((c) => c.paymentStatus === "partial").length;
  const unpaidClassesCount = classes.length - paidClassesCount;
  const unpaidClassesRemainingAmount = classes
    .filter((c) => !(c.paymentStatus === "paid" && Number(c.remainingAmount || 0) === 0))
    .reduce((sum, c) => sum + Number(c.remainingAmount || 0), 0);
  const paidClassesTotalAmount = classes
    .filter((c) => c.paymentStatus === "paid" && Number(c.remainingAmount || 0) === 0)
    .reduce((sum, c) => sum + Number(c.paidAmount || 0), 0);

  let effectiveSettlement;
  let notes;
  let paidAt;
  let proofUrl;
  let proofFileName;

  if (hasPerClassSettlements) {
    const classBonusSum = classes.reduce((s, c) => s + Number(c.bonusAmount || 0), 0);
    const classDedSum = classes.reduce((s, c) => s + Number(c.deductionAmount || 0), 0);
    const classNetSum = classes.reduce((s, c) => s + Number(c.netAccruedSalary || 0), 0);
    const classPaidSum = classes.reduce((s, c) => s + Number(c.paidAmount || 0), 0);
    const classAdvSum = classes.reduce((s, c) => s + Number(c.advanceAppliedAmount || 0), 0);
    const classRemSum = classes.reduce((s, c) => s + Number(c.remainingAmount || 0), 0);

    const legacyBonus = hasLegacyUnassignedSettlement ? Math.max(0, Math.round(Number(settlement?.bonus_amount || 0))) : 0;
    const legacyDed = hasLegacyUnassignedSettlement ? Math.max(0, Math.round(Number(settlement?.deduction_amount || 0))) : 0;
    const legacyPaid = hasLegacyUnassignedSettlement ? Math.max(0, Math.round(Number(settlement?.paid_amount || 0))) : 0;
    const legacyAdv = hasLegacyUnassignedSettlement ? Math.max(0, Math.round(Number(settlement?.advance_applied_amount || 0))) : 0;

    const totalBonus = classBonusSum + legacyBonus;
    const totalDed = classDedSum + legacyDed;
    const totalNet = Math.max(0, classNetSum + legacyBonus - legacyDed);
    const totalPaid = classPaidSum + legacyPaid;
    const totalRemaining = Math.max(0, classRemSum + Math.max(0, legacyBonus - legacyDed - legacyPaid));

    let aggStatus = "pending";
    if (classes.length > 0 && unpaidClassesCount === 0 && totalRemaining === 0) {
      aggStatus = "paid";
    } else if (classes.some((c) => c.paymentStatus === "hold")) {
      aggStatus = "hold";
    } else if (totalPaid > 0 && totalRemaining > 0) {
      aggStatus = "partial";
    } else if (classes.some((c) => c.paymentStatus === "processing")) {
      aggStatus = "processing";
    }

    effectiveSettlement = {
      bonusAmount: totalBonus,
      deductionAmount: totalDed,
      netAccruedSalary: totalNet,
      paidAmount: totalPaid,
      advanceAppliedAmount: classAdvSum + legacyAdv,
      remainingAmount: totalRemaining,
      paymentStatus: aggStatus,
      isCleared: aggStatus === "paid",
    };
    const latestPaidClass = classes
      .filter((c) => c.paidAt)
      .sort((a, b) => new Date(b.paidAt).getTime() - new Date(a.paidAt).getTime())[0];
    notes = settlement?.notes || "";
    paidAt = latestPaidClass?.paidAt || settlement?.paid_at || null;
    proofUrl = latestPaidClass?.proofUrl || settlement?.proof_url || paymentHistory.find((p) => p.proofUrl)?.proofUrl || null;
    proofFileName = latestPaidClass?.proofFileName || settlement?.proof_file_name || paymentHistory.find((p) => p.proofFileName)?.proofFileName || null;
  } else {
    effectiveSettlement = computeEffectiveSettlement({
      accruedSalary: totalAccruedSalary,
      bonusAmount: settlement?.bonus_amount || 0,
      deductionAmount: settlement?.deduction_amount || 0,
      rawStatus: settlement?.payment_status || "pending",
      rawPaidAmount: settlement?.paid_amount,
      rawAdvanceApplied: settlement?.advance_applied_amount || 0,
    });
    notes = settlement?.notes || "";
    paidAt = settlement?.paid_at || null;
    proofUrl = settlement?.proof_url || paymentHistory.find((p) => p.proofUrl)?.proofUrl || null;
    proofFileName = settlement?.proof_file_name || paymentHistory.find((p) => p.proofFileName)?.proofFileName || null;
  }

  const legacySettlementObj = hasLegacyUnassignedSettlement
    ? {
        period: "all",
        bonusAmount: Math.max(0, Math.round(Number(settlement?.bonus_amount || 0))),
        deductionAmount: Math.max(0, Math.round(Number(settlement?.deduction_amount || 0))),
        paidAmount: Math.max(0, Math.round(Number(settlement?.paid_amount || 0))),
        advanceAppliedAmount: Math.max(0, Math.round(Number(settlement?.advance_applied_amount || 0))),
        remainingAmount: Math.max(0, Math.round(Number(settlement?.remaining_amount || 0))),
        paymentStatus: settlement?.payment_status || "pending",
        notes: settlement?.notes || "",
        paidAt: settlement?.paid_at || null,
        proofUrl: settlement?.proof_url || null,
        proofFileName: settlement?.proof_file_name || null,
        updatedAt: settlement?.updated_at || null,
      }
    : null;

  return {
    teacher: {
      id: teacher.id,
      username: teacher.username,
      fullName: teacher.full_name,
      email: teacher.email,
      avatarUrl: teacher.avatar_url,
      role: teacher.role,
      hourlyRate: teacherHourlyRate,
      salaryVisibleToTeacher: Boolean(teacher.salary_visible_to_teacher),
      salaryVisibilityUpdatedAt: teacher.salary_visibility_updated_at || null,
      faceEnrollmentStatus: faceEnrollment?.status || "not_enrolled",
      faceEnrollmentApprovedAt: faceEnrollment?.reviewed_at || null,
    },
    settlement: {
      bonusAmount: effectiveSettlement.bonusAmount,
      deductionAmount: effectiveSettlement.deductionAmount,
      netAccruedSalary: effectiveSettlement.netAccruedSalary,
      paidAmount: effectiveSettlement.paidAmount,
      advanceAppliedAmount: effectiveSettlement.advanceAppliedAmount,
      remainingAmount: effectiveSettlement.remainingAmount,
      paymentStatus: effectiveSettlement.paymentStatus,
      isCleared: effectiveSettlement.isCleared,
      notes,
      paidAt,
      proofUrl,
      proofFileName,
      lastPaymentReference: settlement?.last_payment_reference || null,
      sourceSystem: settlement?.source_system || null,
      sourceUpdatedAt: settlement?.source_updated_at || null,
      settledBy: settlement?.settled_by || null,
      updatedAt: settlement?.updated_at || null,
    },
    legacySettlement: legacySettlementObj,
    unassignedPaymentHistory,
    summary: {
      hourlyRate: teacherHourlyRate,
      totalClasses: classes.length,
      paidClassesCount,
      unpaidClassesCount,
      partialClassesCount,
      unpaidClassesRemainingAmount: Math.round(unpaidClassesRemainingAmount),
      paidClassesTotalAmount: Math.round(paidClassesTotalAmount),
      hasPerClassSettlements,
      hasLegacyUnassignedSettlement,
      totalSessions: totalScheduledSessions,
      completedSessions: totalCompletedSessions,
      remainingSessions: totalRemainingSessions,
      attendancePendingSessions,
      lateSessionsCount,
      earlyLeaveSessionsCount,
      completedHours: Number(totalCompletedHours.toFixed(1)),
      totalHours: Number(totalProjectedHours.toFixed(1)),
      accruedSalary: Math.round(totalAccruedSalary),
      bonusAmount: effectiveSettlement.bonusAmount,
      deductionAmount: effectiveSettlement.deductionAmount,
      netAccruedSalary: effectiveSettlement.netAccruedSalary,
      paidAmount: effectiveSettlement.paidAmount,
      advanceAppliedAmount: effectiveSettlement.advanceAppliedAmount,
      remainingAmount: effectiveSettlement.remainingAmount,
      paymentStatus: effectiveSettlement.paymentStatus,
      isCleared: effectiveSettlement.isCleared,
      proofUrl,
      proofFileName,
      projectedSalary: Math.round(totalProjectedSalary),
      progressPct: overallProgressPct,
      formulaNote: faceEnrollment?.status === "approved"
        ? "Thực nhận mỗi lớp = (Số buổi đủ chấm công Ra/Vào hoặc Admin duyệt × Số giờ/buổi × Đơn giá lớp) + Thưởng lớp - Khấu trừ lớp"
        : "Thực nhận mỗi lớp = (Số buổi đã dạy × Số giờ/buổi × Đơn giá lớp) + Thưởng lớp - Khấu trừ lớp",
    },
    paymentHistory,
    classes,
  };
};

/**
 * Retrieves high-level salary summary for all teachers (for Admin Payroll Console).
 */
export const getAllTeachersSalaryOverview = async (
  db = { query: defaultQuery },
  { search = "", rateStatus = "all", paymentStatus = "all" } = {},
) => {
  const params = [];
  const filters = [];

  if (search && typeof search === "string" && search.trim()) {
    params.push(`%${search.trim()}%`);
    filters.push(`(u.username ILIKE $${params.length} OR u.email ILIKE $${params.length} OR COALESCE(sp.full_name, '') ILIKE $${params.length})`);
  }

  if (rateStatus === "assigned") {
    filters.push("u.hourly_rate > 0");
  } else if (rateStatus === "unassigned") {
    filters.push("(u.hourly_rate IS NULL OR u.hourly_rate = 0)");
  }

  const whereClause = filters.length ? `AND ${filters.join(" AND ")}` : "";

  // Check if teacher_salary_settlements, payment ledger, session overrides & face attendance tables exist, fallback gracefully if not
  let hasSettlementTable = true;
  let hasSettlementLedgerCols = false;
  let hasPaymentsTable = false;
  let hasSessionOverridesTable = false;
  let hasFaceAttendanceTables = false;
  let hasSessionDurationCol = false;
  const hasVisibilityCols = await hasSalaryVisibilityColumns(db);
  try {
    const regRes = await db.query(
      `SELECT to_regclass('public.teacher_salary_settlements') AS settlement_tbl,
              to_regclass('public.teacher_salary_payments') AS payments_tbl,
              to_regclass('public.teacher_session_salary_overrides') AS session_override_tbl,
              to_regclass('public.teacher_face_enrollments') AS face_enroll_tbl,
              to_regclass('public.teacher_session_attendance') AS face_att_tbl,
              EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'teacher_salary_settlements' AND column_name = 'paid_amount'
              ) AS has_ledger_cols,
              EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'class_sessions' AND column_name = 'duration_hours'
              ) AS has_duration_col`,
    );
    hasSettlementTable = Boolean(regRes.rows[0]?.settlement_tbl);
    hasPaymentsTable = Boolean(regRes.rows[0]?.payments_tbl);
    hasSessionOverridesTable = Boolean(regRes.rows[0]?.session_override_tbl);
    hasSettlementLedgerCols = Boolean(regRes.rows[0]?.has_ledger_cols);
    hasFaceAttendanceTables = Boolean(regRes.rows[0]?.face_enroll_tbl && regRes.rows[0]?.face_att_tbl);
    hasSessionDurationCol = Boolean(regRes.rows[0]?.has_duration_col);
  } catch {
    hasSettlementTable = false;
    hasSettlementLedgerCols = false;
    hasPaymentsTable = false;
    hasSessionOverridesTable = false;
    hasFaceAttendanceTables = false;
    hasSessionDurationCol = false;
  }

  const settlementJoin = hasSettlementTable
    ? "LEFT JOIN teacher_salary_settlements tss ON tss.teacher_id = u.id AND tss.period = 'all'"
    : "LEFT JOIN (SELECT NULL::bigint AS teacher_id, 0::numeric AS bonus_amount, 0::numeric AS deduction_amount, 0::numeric AS paid_amount, 0::numeric AS advance_applied_amount, 0::numeric AS remaining_amount, 'pending'::text AS payment_status, NULL::text AS notes, NULL::timestamptz AS paid_at, NULL::text AS proof_url, NULL::text AS proof_file_name, NULL::text AS last_payment_reference, NULL::text AS source_system) tss ON false";

  const faceEnrollmentJoin = hasFaceAttendanceTables
    ? "LEFT JOIN teacher_face_enrollments tfe ON tfe.teacher_id = u.id"
    : "LEFT JOIN (SELECT NULL::bigint AS teacher_id, NULL::text AS status, NULL::timestamptz AS reviewed_at) tfe ON false";

  const faceAttendanceJoin = hasFaceAttendanceTables
    ? "LEFT JOIN teacher_session_attendance tsa ON tsa.session_id = cs.id AND tsa.teacher_id = u.id"
    : "LEFT JOIN (SELECT NULL::bigint AS session_id, NULL::bigint AS teacher_id, FALSE AS payroll_eligible, NULL::text AS admin_override_status, NULL::text AS check_in_status, 0::int AS late_minutes, NULL::text AS check_out_status, 0::int AS early_leave_minutes) tsa ON false";

  const sessionOverrideJoin = hasSessionOverridesTable
    ? "LEFT JOIN teacher_session_salary_overrides tso ON tso.session_id = cs.id AND tso.teacher_id = u.id"
    : "LEFT JOIN (SELECT NULL::bigint AS session_id, NULL::bigint AS teacher_id, NULL::numeric(5,2) AS duration_hours, NULL::numeric(12,2) AS hourly_rate_override, NULL::numeric(14,2) AS custom_amount, NULL::boolean AS is_payable, NULL::boolean AS is_completed_override) tso ON false";

  const baseDurationExpr = hasSessionDurationCol
    ? "COALESCE(cs.duration_hours, GREATEST(0.25, LEAST(12, ROUND((EXTRACT(EPOCH FROM (cs.end_time - cs.start_time)) / 3600.0)::numeric, 2))))"
    : "GREATEST(0.25, LEAST(12, ROUND((EXTRACT(EPOCH FROM (cs.end_time - cs.start_time)) / 3600.0)::numeric, 2)))";
  const durationExpr = `COALESCE(tso.duration_hours, ${baseDurationExpr})`;
  const effectiveRateExpr = "COALESCE(tso.hourly_rate_override, ct_rate.hourly_rate_override, lc.hourly_rate_override, u.hourly_rate, 0)";
  const sessionAmountExpr = `COALESCE(ROUND(tso.custom_amount::numeric, 0), ROUND((${durationExpr} * ${effectiveRateExpr})::numeric, 0))`;
  const effectiveIsPayableCond = "COALESCE(tso.is_payable, cs.is_payable, TRUE) = TRUE";

  // Cách 1 completion condition in SQL:
  const sessionTimeDoneCond = "(cs.status = 'ended' OR (cs.status <> 'cancelled' AND cs.end_time <= NOW()))";
  const faceRequiredCond = "(tfe.status = 'approved' AND tfe.reviewed_at IS NOT NULL AND cs.start_time >= tfe.reviewed_at)";
  const basePayableCompletedCond = `(
    COALESCE(tsa.admin_override_status, '') <> 'rejected'
    AND (
      tsa.admin_override_status = 'approved'
      OR (
        ${sessionTimeDoneCond}
        AND (NOT ${faceRequiredCond} OR COALESCE(tsa.payroll_eligible, FALSE) = TRUE)
      )
    )
  )`;
  const payableCompletedCond = `(
    ${effectiveIsPayableCond}
    AND cs.status <> 'cancelled'
    AND (
      tso.is_completed_override = TRUE
      OR (tso.is_completed_override IS NULL AND ${basePayableCompletedCond})
    )
  )`;
  const attendancePendingCond = `(
    ${effectiveIsPayableCond}
    AND cs.status <> 'cancelled'
    AND tso.is_completed_override IS NULL
    AND ${sessionTimeDoneCond}
    AND ${faceRequiredCond}
    AND COALESCE(tsa.payroll_eligible, FALSE) = FALSE
    AND COALESCE(tsa.admin_override_status, '') <> 'rejected'
  )`;

  const sql = `
    SELECT u.id, u.username, u.email, u.avatar_url, u.role,
           COALESCE(u.hourly_rate, 0)::numeric(12,2) AS hourly_rate,
           ${hasVisibilityCols ? "COALESCE(u.salary_visible_to_teacher, FALSE)" : "FALSE"} AS salary_visible_to_teacher,
           ${hasVisibilityCols ? "u.salary_visibility_updated_at" : "NULL::timestamptz"} AS salary_visibility_updated_at,
           COALESCE(sp.full_name, u.username) AS full_name,
           u.created_at,
           COALESCE(tfe.status, 'not_enrolled') AS face_enrollment_status,
           COALESCE(stats.classes_count, 0)::int AS classes_count,
           COALESCE(stats.total_sessions, 0)::int AS total_sessions,
           COALESCE(stats.completed_sessions, 0)::int AS completed_sessions,
           COALESCE(stats.attendance_pending_sessions, 0)::int AS attendance_pending_sessions,
           COALESCE(stats.late_sessions_count, 0)::int AS late_sessions_count,
           COALESCE(stats.early_leave_sessions_count, 0)::int AS early_leave_sessions_count,
           COALESCE(stats.completed_hours, 0)::numeric(10,2) AS completed_hours,
           COALESCE(stats.total_hours, 0)::numeric(10,2) AS total_hours,
           COALESCE(stats.accrued_salary_exact, 0)::numeric(14,2) AS accrued_salary_exact,
           COALESCE(stats.projected_salary_exact, 0)::numeric(14,2) AS projected_salary_exact,
           COALESCE(tss.bonus_amount, 0)::numeric(12,2) AS bonus_amount,
           COALESCE(tss.deduction_amount, 0)::numeric(12,2) AS deduction_amount,
           ${hasSettlementLedgerCols ? "tss.paid_amount::numeric(14,2)" : "NULL::numeric(14,2)"} AS paid_amount,
           ${hasSettlementLedgerCols ? "COALESCE(tss.advance_applied_amount, 0)::numeric(14,2)" : "0::numeric(14,2)"} AS advance_applied_amount,
           ${hasSettlementLedgerCols ? "tss.proof_url" : "NULL::text"} AS proof_url,
           ${hasSettlementLedgerCols ? "tss.proof_file_name" : "NULL::text"} AS proof_file_name,
           ${hasSettlementLedgerCols ? "tss.last_payment_reference" : "NULL::text"} AS last_payment_reference,
           ${hasSettlementLedgerCols ? "tss.source_system" : "NULL::text"} AS source_system,
           COALESCE(tss.payment_status, 'pending') AS payment_status,
           tss.notes AS payment_notes,
           tss.paid_at
    FROM users u
    LEFT JOIN student_profiles sp ON sp.user_id = u.id
    ${settlementJoin}
    ${faceEnrollmentJoin}
    LEFT JOIN LATERAL (
      SELECT COUNT(DISTINCT lc.id)::int AS classes_count,
             COUNT(cs.id) FILTER (WHERE cs.status <> 'cancelled' AND ${effectiveIsPayableCond})::int AS total_sessions,
             COUNT(cs.id) FILTER (WHERE ${payableCompletedCond})::int AS completed_sessions,
             COUNT(cs.id) FILTER (WHERE ${attendancePendingCond})::int AS attendance_pending_sessions,
             COUNT(cs.id) FILTER (WHERE cs.status <> 'cancelled' AND (tsa.check_in_status = 'late' OR COALESCE(tsa.late_minutes, 0) > 0))::int AS late_sessions_count,
             COUNT(cs.id) FILTER (WHERE cs.status <> 'cancelled' AND (tsa.check_out_status = 'early_leave' OR COALESCE(tsa.early_leave_minutes, 0) > 0))::int AS early_leave_sessions_count,
             COALESCE(SUM(${durationExpr}) FILTER (WHERE ${payableCompletedCond}), 0)::numeric(10,2) AS completed_hours,
             COALESCE(SUM(${durationExpr}) FILTER (WHERE cs.status <> 'cancelled' AND ${effectiveIsPayableCond}), 0)::numeric(10,2) AS total_hours,
             COALESCE(SUM(${sessionAmountExpr}) FILTER (WHERE ${payableCompletedCond}), 0)::numeric(14,2) AS accrued_salary_exact,
             COALESCE(SUM(${sessionAmountExpr}) FILTER (WHERE cs.status <> 'cancelled' AND ${effectiveIsPayableCond}), 0)::numeric(14,2) AS projected_salary_exact
      FROM live_classes lc
      LEFT JOIN class_teachers ct_rate
        ON ct_rate.live_class_id = lc.id AND ct_rate.teacher_id = u.id
        AND ct_rate.status = 'active' AND ct_rate.teaching_role IN ('lead', 'co_teacher')
      LEFT JOIN class_sessions cs ON cs.live_class_id = lc.id
      ${faceAttendanceJoin}
      ${sessionOverrideJoin}
      WHERE lc.status <> 'cancelled' AND (
        (lc.instructor_id = u.id AND NOT EXISTS (
          SELECT 1 FROM class_teachers mapping
          WHERE mapping.live_class_id = lc.id AND mapping.teacher_id = u.id
        )) OR ct_rate.id IS NOT NULL
      )
    ) stats ON true
    WHERE (u.role IN ('creator', 'admin')
       OR EXISTS (SELECT 1 FROM live_classes lc2 WHERE lc2.instructor_id = u.id)
       OR EXISTS (SELECT 1 FROM class_teachers ct2
                  WHERE ct2.teacher_id = u.id AND ct2.status = 'active'
                    AND ct2.teaching_role IN ('lead', 'co_teacher')))
       ${whereClause}
    ORDER BY stats.completed_sessions DESC, u.created_at DESC
  `;

  const result = await db.query(sql, params);

  const teacherIds = result.rows.map((r) => Number(r.id));
  const paymentsByTeacherId = new Map();
  const paymentsByTeacherClassKey = new Map();
  if (hasPaymentsTable && teacherIds.length > 0) {
    try {
      let payRes;
      try {
        payRes = await db.query(
          `SELECT id, teacher_id, live_class_id, external_payment_id, period, cash_amount, advance_applied_amount,
                  total_settled_amount, bonus_amount, deduction_amount, remaining_after, payment_status,
                  payment_method, transfer_reference, receipt_code, notes, proof_url, proof_file_name,
                  paid_at, created_at
           FROM teacher_salary_payments
           WHERE teacher_id = ANY($1::bigint[])
           ORDER BY paid_at DESC, id DESC`,
          [teacherIds],
        );
      } catch {
        payRes = await db.query(
          `SELECT id, teacher_id, NULL::bigint AS live_class_id, external_payment_id, period, cash_amount, advance_applied_amount,
                  total_settled_amount, bonus_amount, deduction_amount, remaining_after, payment_status,
                  payment_method, transfer_reference, receipt_code, notes, proof_url, proof_file_name,
                  paid_at, created_at
           FROM teacher_salary_payments
           WHERE teacher_id = ANY($1::bigint[])
           ORDER BY paid_at DESC, id DESC`,
          [teacherIds],
        );
      }
      for (const pRow of payRes.rows) {
        const serialized = serializePaymentHistoryRow(pRow);
        const tKey = String(pRow.teacher_id);
        if (!paymentsByTeacherId.has(tKey)) paymentsByTeacherId.set(tKey, []);
        paymentsByTeacherId.get(tKey).push(serialized);
        if (serialized.classId) {
          const tcKey = `${tKey}:${serialized.classId}`;
          if (!paymentsByTeacherClassKey.has(tcKey)) paymentsByTeacherClassKey.set(tcKey, []);
          paymentsByTeacherClassKey.get(tcKey).push(serialized);
        }
      }
    } catch {
      // Ignore if payment ledger table is absent
    }
  }

  // Load per-class settlements for all matched teachers
  const classSettlementByKey = new Map();
  const teachersWithPerClassSettlement = new Set();
  if (hasSettlementTable && teacherIds.length > 0) {
    try {
      let clsSetRes;
      try {
        clsSetRes = await db.query(
          `SELECT teacher_id, period, live_class_id, bonus_amount, deduction_amount,
                  ${hasSettlementLedgerCols ? "paid_amount::numeric(14,2) AS paid_amount," : "NULL::numeric(14,2) AS paid_amount,"}
                  ${hasSettlementLedgerCols ? "COALESCE(advance_applied_amount, 0)::numeric(14,2) AS advance_applied_amount," : "0::numeric(14,2) AS advance_applied_amount,"}
                  ${hasSettlementLedgerCols ? "proof_url, proof_file_name, last_payment_reference, source_system," : "NULL::text AS proof_url, NULL::text AS proof_file_name, NULL::text AS last_payment_reference, NULL::text AS source_system,"}
                  COALESCE(payment_status, 'pending') AS payment_status,
                  notes, paid_at, updated_at
           FROM teacher_salary_settlements
           WHERE teacher_id = ANY($1::bigint[])
             AND (live_class_id IS NOT NULL OR period LIKE 'class:%')`,
          [teacherIds],
        );
      } catch {
        clsSetRes = await db.query(
          `SELECT teacher_id, period, NULL::bigint AS live_class_id, bonus_amount, deduction_amount,
                  ${hasSettlementLedgerCols ? "paid_amount::numeric(14,2) AS paid_amount," : "NULL::numeric(14,2) AS paid_amount,"}
                  ${hasSettlementLedgerCols ? "COALESCE(advance_applied_amount, 0)::numeric(14,2) AS advance_applied_amount," : "0::numeric(14,2) AS advance_applied_amount,"}
                  ${hasSettlementLedgerCols ? "proof_url, proof_file_name, last_payment_reference, source_system," : "NULL::text AS proof_url, NULL::text AS proof_file_name, NULL::text AS last_payment_reference, NULL::text AS source_system,"}
                  COALESCE(payment_status, 'pending') AS payment_status,
                  notes, paid_at, updated_at
           FROM teacher_salary_settlements
           WHERE teacher_id = ANY($1::bigint[])
             AND period LIKE 'class:%'`,
          [teacherIds],
        );
      }
      for (const sRow of clsSetRes.rows) {
        const cId = sRow.live_class_id ? Number(sRow.live_class_id) : parseClassIdFromPeriod(sRow.period);
        if (!cId) continue;
        classSettlementByKey.set(`${sRow.teacher_id}:${cId}`, sRow);
        teachersWithPerClassSettlement.add(String(sRow.teacher_id));
      }
    } catch {
      // Ignore if settlements table does not support per-class query
    }
  }

  // Load separated per-class stats for all matched teachers in one SQL query
  const classesByTeacherId = new Map();
  if (teacherIds.length > 0) {
    try {
      const classStatsSql = `
        SELECT u.id AS teacher_id,
               lc.id AS class_id,
               lc.title AS class_title,
               lc.status AS class_status,
               lc.created_at AS class_created_at,
               COALESCE(c.title, c.name, 'Khóa học trực tuyến') AS course_title,
               COALESCE(ct_rate.teaching_role, 'lead') AS teaching_role,
               COALESCE(ct_rate.hourly_rate_override, lc.hourly_rate_override, u.hourly_rate, 0)::numeric(12,2) AS effective_hourly_rate,
               ct_rate.hourly_rate_override AS teacher_class_rate_override,
               lc.hourly_rate_override AS class_rate_override,
               COALESCE(u.hourly_rate, 0)::numeric(12,2) AS teacher_base_rate,
               MIN(cs.start_time) FILTER (WHERE cs.status <> 'cancelled') AS first_session_at,
               MAX(COALESCE(cs.end_time, cs.start_time)) FILTER (WHERE cs.status <> 'cancelled') AS last_session_at,
               COUNT(cs.id) FILTER (WHERE cs.status <> 'cancelled' AND ${effectiveIsPayableCond})::int AS total_sessions,
               COUNT(cs.id) FILTER (WHERE ${payableCompletedCond})::int AS completed_sessions,
               COUNT(cs.id) FILTER (WHERE ${attendancePendingCond})::int AS attendance_pending_sessions,
               COUNT(cs.id) FILTER (WHERE cs.status <> 'cancelled' AND (tsa.check_in_status = 'late' OR COALESCE(tsa.late_minutes, 0) > 0))::int AS late_sessions_count,
               COUNT(cs.id) FILTER (WHERE cs.status <> 'cancelled' AND (tsa.check_out_status = 'early_leave' OR COALESCE(tsa.early_leave_minutes, 0) > 0))::int AS early_leave_sessions_count,
               COALESCE(SUM(${durationExpr}) FILTER (WHERE ${payableCompletedCond}), 0)::numeric(10,2) AS completed_hours,
               COALESCE(SUM(${durationExpr}) FILTER (WHERE cs.status <> 'cancelled' AND ${effectiveIsPayableCond}), 0)::numeric(10,2) AS total_hours,
               COALESCE(SUM(${sessionAmountExpr}) FILTER (WHERE ${payableCompletedCond}), 0)::numeric(14,2) AS accrued_salary_exact,
               COALESCE(SUM(${sessionAmountExpr}) FILTER (WHERE cs.status <> 'cancelled' AND ${effectiveIsPayableCond}), 0)::numeric(14,2) AS projected_salary_exact
        FROM users u
        ${faceEnrollmentJoin}
        JOIN live_classes lc ON lc.status <> 'cancelled'
        LEFT JOIN courses c ON c.id = lc.course_id
        LEFT JOIN class_teachers ct_rate
          ON ct_rate.live_class_id = lc.id AND ct_rate.teacher_id = u.id
          AND ct_rate.status = 'active' AND ct_rate.teaching_role IN ('lead', 'co_teacher')
        LEFT JOIN class_sessions cs ON cs.live_class_id = lc.id
        ${faceAttendanceJoin}
        ${sessionOverrideJoin}
        WHERE u.id = ANY($1::bigint[])
          AND (
            (lc.instructor_id = u.id AND NOT EXISTS (
              SELECT 1 FROM class_teachers mapping
              WHERE mapping.live_class_id = lc.id AND mapping.teacher_id = u.id
            )) OR ct_rate.id IS NOT NULL
          )
        GROUP BY u.id, lc.id, lc.title, lc.status, lc.created_at, c.title, c.name,
                 ct_rate.teaching_role, ct_rate.hourly_rate_override, lc.hourly_rate_override, u.hourly_rate
        ORDER BY lc.created_at DESC, lc.id DESC
      `;
      const clsRes = await db.query(classStatsSql, [teacherIds]);
      for (const cRow of clsRes.rows) {
        const tKey = String(cRow.teacher_id);
        const tcKey = `${tKey}:${cRow.class_id}`;
        const clsSet = classSettlementByKey.get(tcKey) || null;
        const clsPays = paymentsByTeacherClassKey.get(tcKey) || [];
        const cAccrued = Math.round(Number(cRow.accrued_salary_exact || 0));
        const cProjected = Math.round(Number(cRow.projected_salary_exact || 0));
        const cTotSess = Number(cRow.total_sessions || 0);
        const cCompSess = Number(cRow.completed_sessions || 0);
        const cCompHrs = Number(cRow.completed_hours || 0);
        const cTotHrs = Number(cRow.total_hours || 0);
        const effRate = Number(cRow.effective_hourly_rate || 0);
        const baseRate = Number(cRow.teacher_base_rate || 0);
        const clsEff = computeEffectiveSettlement({
          accruedSalary: cAccrued,
          bonusAmount: clsSet?.bonus_amount || 0,
          deductionAmount: clsSet?.deduction_amount || 0,
          rawStatus: clsSet?.payment_status || "pending",
          rawPaidAmount: clsSet?.paid_amount,
          rawAdvanceApplied: clsSet?.advance_applied_amount || 0,
        });
        const item = {
          classId: Number(cRow.class_id),
          code: `LIVE-${cRow.class_id}`,
          title: cRow.class_title,
          courseTitle: cRow.course_title || "Khóa học trực tuyến",
          classStatus: cRow.class_status || "active",
          createdAt: cRow.class_created_at || null,
          firstSessionAt: cRow.first_session_at || null,
          lastSessionAt: cRow.last_session_at || null,
          teachingRole: cRow.teaching_role || "lead",
          effectiveHourlyRate: effRate,
          teacherClassRateOverride: cRow.teacher_class_rate_override !== null && cRow.teacher_class_rate_override !== undefined
            ? Number(cRow.teacher_class_rate_override) : null,
          classRateOverride: cRow.class_rate_override !== null && cRow.class_rate_override !== undefined
            ? Number(cRow.class_rate_override) : null,
          hasCustomRate: effRate !== baseRate,
          totalSessions: cTotSess,
          completedSessions: cCompSess,
          remainingSessions: Math.max(0, cTotSess - cCompSess),
          attendancePendingSessions: Number(cRow.attendance_pending_sessions || 0),
          lateSessionsCount: Number(cRow.late_sessions_count || 0),
          earlyLeaveSessionsCount: Number(cRow.early_leave_sessions_count || 0),
          completedHours: Number(cCompHrs.toFixed(1)),
          totalHours: Number(cTotHrs.toFixed(1)),
          progressPct: cTotSess > 0 ? Math.round((cCompSess / cTotSess) * 100) : 0,
          accruedSalary: cAccrued,
          projectedSalary: cProjected,
          bonusAmount: clsEff.bonusAmount,
          deductionAmount: clsEff.deductionAmount,
          netAccruedSalary: clsEff.netAccruedSalary,
          paidAmount: clsEff.paidAmount,
          advanceAppliedAmount: clsEff.advanceAppliedAmount,
          remainingAmount: clsEff.remainingAmount,
          isCleared: clsEff.isCleared,
          paymentStatus: clsEff.paymentStatus,
          paymentNotes: clsSet?.notes || "",
          paidAt: clsSet?.paid_at || null,
          proofUrl: clsSet?.proof_url || clsPays.find((p) => p.proofUrl)?.proofUrl || null,
          proofFileName: clsSet?.proof_file_name || clsPays.find((p) => p.proofFileName)?.proofFileName || null,
          paymentsCount: clsPays.length,
        };
        if (!classesByTeacherId.has(tKey)) classesByTeacherId.set(tKey, []);
        classesByTeacherId.get(tKey).push(item);
      }
    } catch {
      // Graceful fallback if optional columns/tables missing in unit test
    }
  }

  let totalTeachersCount = result.rows.length;
  let assignedHourlyRateCount = 0;
  let totalAccruedSalary = 0;
  let totalNetSalary = 0;
  let totalPaidAmount = 0;
  let totalRemainingDebt = 0;
  let totalProjectedSalary = 0;
  let totalCompletedHours = 0;
  let totalCompletedSessions = 0;
  let totalAttendancePendingSessions = 0;
  let totalLateSessions = 0;
  let totalEarlyLeaveSessions = 0;
  let paidCount = 0;
  let partialCount = 0;
  let pendingCount = 0;
  let salaryVisibleCount = 0;
  let nonAdminTeachersCount = 0;

  const allClassPayrolls = [];

  const allTeachers = result.rows.map((row) => {
    const rate = Number(row.hourly_rate || 0);
    const compHours = Number(row.completed_hours || 0);
    const totHours = Number(row.total_hours || 0);
    const compSessions = Number(row.completed_sessions || 0);
    const totSessions = Number(row.total_sessions || 0);
    const attPending = Number(row.attendance_pending_sessions || 0);
    const lateCount = Number(row.late_sessions_count || 0);
    const earlyCount = Number(row.early_leave_sessions_count || 0);
    const rawStatus = row.payment_status || "pending";
    const salaryVisibleToTeacher = Boolean(row.salary_visible_to_teacher);
    const teacherClasses = classesByTeacherId.get(String(row.id)) || [];
    const hasPerClassSettlements = teachersWithPerClassSettlement.has(String(row.id));
    const hasLegacyUnassignedSettlement = hasSettlementHasMeaningfulData(row);

    const accruedSalary = Math.round(Number(row.accrued_salary_exact ?? compHours * rate));
    const paidClassesCount = teacherClasses.filter((c) => c.paymentStatus === "paid" && Number(c.remainingAmount || 0) === 0).length;
    const partialClassesCount = teacherClasses.filter((c) => c.paymentStatus === "partial").length;
    const unpaidClassesCount = teacherClasses.length - paidClassesCount;
    const unpaidClassesRemainingAmount = teacherClasses
      .filter((c) => !(c.paymentStatus === "paid" && Number(c.remainingAmount || 0) === 0))
      .reduce((sum, c) => sum + Number(c.remainingAmount || 0), 0);
    const paidClassesTotalAmount = teacherClasses
      .filter((c) => c.paymentStatus === "paid" && Number(c.remainingAmount || 0) === 0)
      .reduce((sum, c) => sum + Number(c.paidAmount || 0), 0);

    let effective;
    if (hasPerClassSettlements) {
      const classBonusSum = teacherClasses.reduce((s, c) => s + Number(c.bonusAmount || 0), 0);
      const classDedSum = teacherClasses.reduce((s, c) => s + Number(c.deductionAmount || 0), 0);
      const classNetSum = teacherClasses.reduce((s, c) => s + Number(c.netAccruedSalary || 0), 0);
      const classPaidSum = teacherClasses.reduce((s, c) => s + Number(c.paidAmount || 0), 0);
      const classAdvSum = teacherClasses.reduce((s, c) => s + Number(c.advanceAppliedAmount || 0), 0);
      const classRemSum = teacherClasses.reduce((s, c) => s + Number(c.remainingAmount || 0), 0);
      const legacyBonus = hasLegacyUnassignedSettlement ? Math.max(0, Math.round(Number(row.bonus_amount || 0))) : 0;
      const legacyDed = hasLegacyUnassignedSettlement ? Math.max(0, Math.round(Number(row.deduction_amount || 0))) : 0;
      const legacyPaid = hasLegacyUnassignedSettlement ? Math.max(0, Math.round(Number(row.paid_amount || 0))) : 0;
      const legacyAdv = hasLegacyUnassignedSettlement ? Math.max(0, Math.round(Number(row.advance_applied_amount || 0))) : 0;
      const totalPaid = classPaidSum + legacyPaid;
      const totalRemaining = Math.max(0, classRemSum + Math.max(0, legacyBonus - legacyDed - legacyPaid));
      let aggStatus = "pending";
      if (teacherClasses.length > 0 && unpaidClassesCount === 0 && totalRemaining === 0) {
        aggStatus = "paid";
      } else if (teacherClasses.some((c) => c.paymentStatus === "hold")) {
        aggStatus = "hold";
      } else if (totalPaid > 0 && totalRemaining > 0) {
        aggStatus = "partial";
      } else if (teacherClasses.some((c) => c.paymentStatus === "processing")) {
        aggStatus = "processing";
      }
      effective = {
        bonusAmount: classBonusSum + legacyBonus,
        deductionAmount: classDedSum + legacyDed,
        netAccruedSalary: Math.max(0, classNetSum + legacyBonus - legacyDed),
        paidAmount: totalPaid,
        advanceAppliedAmount: classAdvSum + legacyAdv,
        remainingAmount: totalRemaining,
        paymentStatus: aggStatus,
        isCleared: aggStatus === "paid",
      };
    } else {
      effective = computeEffectiveSettlement({
        accruedSalary,
        bonusAmount: row.bonus_amount || 0,
        deductionAmount: row.deduction_amount || 0,
        rawStatus,
        rawPaidAmount: row.paid_amount,
        rawAdvanceApplied: row.advance_applied_amount || 0,
      });
    }

    const bonus = effective.bonusAmount;
    const deduction = effective.deductionAmount;
    const netAccruedSalary = effective.netAccruedSalary;
    const pStatus = effective.paymentStatus;
    const projectedSalary = Math.round(Number(row.projected_salary_exact ?? totHours * rate));
    const progressPct = totSessions > 0 ? Math.round((compSessions / totSessions) * 100) : 0;
    const teacherPayments = paymentsByTeacherId.get(String(row.id)) || [];

    for (const clsItem of teacherClasses) {
      allClassPayrolls.push({
        ...clsItem,
        teacherId: Number(row.id),
        teacherName: row.full_name || row.username,
        teacherUsername: row.username,
        teacherEmail: row.email,
        teacherAvatarUrl: row.avatar_url,
        teacherRole: row.role,
        teacherBaseHourlyRate: rate,
        salaryVisibleToTeacher,
      });
    }

    if (rate > 0) assignedHourlyRateCount += 1;
    if (pStatus === "paid") paidCount += 1;
    else {
      pendingCount += 1;
      if (pStatus === "partial") partialCount += 1;
    }
    if (row.role !== "admin") {
      nonAdminTeachersCount += 1;
      if (salaryVisibleToTeacher) salaryVisibleCount += 1;
    }

    totalAccruedSalary += accruedSalary;
    totalNetSalary += netAccruedSalary;
    totalPaidAmount += effective.paidAmount;
    totalRemainingDebt += effective.remainingAmount;
    totalProjectedSalary += projectedSalary;
    totalCompletedHours += compHours;
    totalCompletedSessions += compSessions;
    totalAttendancePendingSessions += attPending;
    totalLateSessions += lateCount;
    totalEarlyLeaveSessions += earlyCount;

    return {
      id: row.id,
      username: row.username,
      fullName: row.full_name,
      email: row.email,
      avatarUrl: row.avatar_url,
      role: row.role,
      hourlyRate: rate,
      hasHourlyRate: rate > 0,
      salaryVisibleToTeacher,
      salaryVisibilityUpdatedAt: row.salary_visibility_updated_at || null,
      classesCount: Number(row.classes_count || 0),
      paidClassesCount,
      unpaidClassesCount,
      partialClassesCount,
      unpaidClassesRemainingAmount: Math.round(unpaidClassesRemainingAmount),
      paidClassesTotalAmount: Math.round(paidClassesTotalAmount),
      hasPerClassSettlements,
      hasLegacyUnassignedSettlement,
      classes: teacherClasses,
      totalSessions: totSessions,
      completedSessions: compSessions,
      attendancePendingSessions: attPending,
      lateSessionsCount: lateCount,
      earlyLeaveSessionsCount: earlyCount,
      faceEnrollmentStatus: row.face_enrollment_status || "not_enrolled",
      remainingSessions: Math.max(0, totSessions - compSessions),
      completedHours: compHours,
      totalHours: totHours,
      accruedSalary,
      bonusAmount: bonus,
      deductionAmount: deduction,
      netAccruedSalary,
      paidAmount: effective.paidAmount,
      advanceAppliedAmount: effective.advanceAppliedAmount,
      remainingAmount: effective.remainingAmount,
      isCleared: effective.isCleared,
      paymentStatus: pStatus,
      paymentNotes: row.payment_notes || "",
      paidAt: row.paid_at || null,
      proofUrl: row.proof_url || teacherPayments.find((p) => p.proofUrl)?.proofUrl || null,
      proofFileName: row.proof_file_name || teacherPayments.find((p) => p.proofFileName)?.proofFileName || null,
      lastPaymentReference: row.last_payment_reference || null,
      sourceSystem: row.source_system || null,
      paymentsCount: teacherPayments.length,
      paymentHistory: teacherPayments,
      projectedSalary,
      progressPct,
    };
  });

  const teachers = allTeachers.filter((t) => {
    if (!paymentStatus || paymentStatus === "all") return true;
    if (paymentStatus === "unpaid") return t.paymentStatus !== "paid" || t.remainingAmount > 0;
    return t.paymentStatus === paymentStatus;
  });

  const classPayrolls = allClassPayrolls
    .filter((cp) => {
      if (!paymentStatus || paymentStatus === "all") return true;
      if (paymentStatus === "unpaid") return cp.paymentStatus !== "paid" || cp.remainingAmount > 0;
      return cp.paymentStatus === paymentStatus;
    })
    .sort((a, b) => {
      const aUnpaid = a.paymentStatus !== "paid" || a.remainingAmount > 0 ? 0 : 1;
      const bUnpaid = b.paymentStatus !== "paid" || b.remainingAmount > 0 ? 0 : 1;
      if (aUnpaid !== bUnpaid) return aUnpaid - bUnpaid;
      const tA = a.createdAt ? new Date(a.createdAt).getTime() : 0;
      const tB = b.createdAt ? new Date(b.createdAt).getTime() : 0;
      return tB - tA || b.classId - a.classId;
    });

  const classKpis = {
    totalClassPayrollsCount: allClassPayrolls.length,
    unpaidClassesCount: allClassPayrolls.filter((c) => c.paymentStatus !== "paid" || c.remainingAmount > 0).length,
    paidClassesCount: allClassPayrolls.filter((c) => c.paymentStatus === "paid" && c.remainingAmount === 0).length,
    partialClassesCount: allClassPayrolls.filter((c) => c.paymentStatus === "partial").length,
    pendingClassesCount: allClassPayrolls.filter((c) => c.paymentStatus === "pending").length,
    totalUnpaidRemainingDebt: Math.round(
      allClassPayrolls
        .filter((c) => c.paymentStatus !== "paid" || c.remainingAmount > 0)
        .reduce((sum, c) => sum + Number(c.remainingAmount || 0), 0),
    ),
    totalPaidClassesAmount: Math.round(
      allClassPayrolls
        .filter((c) => c.paymentStatus === "paid" && c.remainingAmount === 0)
        .reduce((sum, c) => sum + Number(c.paidAmount || 0), 0),
    ),
    totalClassAccruedSalary: Math.round(
      allClassPayrolls.reduce((sum, c) => sum + Number(c.accruedSalary || 0), 0),
    ),
  };

  return {
    kpis: {
      totalTeachersCount,
      assignedHourlyRateCount,
      unassignedHourlyRateCount: totalTeachersCount - assignedHourlyRateCount,
      totalAccruedSalary: Math.round(totalAccruedSalary),
      totalNetSalary: Math.round(totalNetSalary),
      totalPaidAmount: Math.round(totalPaidAmount),
      totalRemainingDebt: Math.round(totalRemainingDebt),
      totalProjectedSalary: Math.round(totalProjectedSalary),
      totalCompletedHours: Number(totalCompletedHours.toFixed(1)),
      totalCompletedSessions,
      totalAttendancePendingSessions,
      totalLateSessions,
      totalEarlyLeaveSessions,
      salaryVisibleCount,
      nonAdminTeachersCount,
      paidCount,
      partialCount,
      pendingCount,
    },
    classKpis,
    teachers,
    classPayrolls,
  };
};

/**
 * Read-only payroll projection for InternalManagement. The LMS remains the
 * source of session facts and configured hourly rates; Management can use the
 * returned source IDs to reconcile costs without entering salaries manually.
 */
export const getManagementPayrollReport = async (
  {
    from = null,
    to = null,
    courseSourceId = null,
    classSourceId = null,
    teacherSourceId = null,
    includeProjected = true,
  } = {},
  db = { query: defaultQuery },
) => {
  const params = [];
  const filters = ["cs.status <> 'cancelled'"];
  const addParam = (value) => {
    params.push(value);
    return `$${params.length}`;
  };

  if (from) filters.push(`cs.start_time >= ${addParam(from)}::timestamptz`);
  if (to) filters.push(`cs.start_time < ${addParam(to)}::timestamptz`);
  if (courseSourceId) filters.push(`LOWER(COALESCE(lc.management_course_source_id, c.external_course_id)) = LOWER(${addParam(courseSourceId)})`);
  if (classSourceId) filters.push(`LOWER(COALESCE(lc.management_class_source_id, 'LIVE-' || lc.id::text)) = LOWER(${addParam(classSourceId)})`);
  if (teacherSourceId) filters.push(`LOWER(COALESCE(u.management_staff_source_id, ta.management_teacher_source_id)) = LOWER(${addParam(teacherSourceId)})`);

  const hasVisibilityCols = await hasSalaryVisibilityColumns(db);
  let hasSessionOverridesTable = false;
  const colSet = new Set();
  try {
    const [ovTbl, colRes] = await Promise.all([
      db.query("SELECT to_regclass('public.teacher_session_salary_overrides') AS tbl"),
      db.query(
        `SELECT table_name, column_name
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name IN ('users', 'teacher_face_enrollments', 'teacher_session_attendance')`,
      ),
    ]);
    hasSessionOverridesTable = Boolean(ovTbl.rows[0]?.tbl);
    for (const r of colRes.rows) colSet.add(`${r.table_name}.${r.column_name}`);
  } catch {
    hasSessionOverridesTable = false;
  }
  const hasCol = (tbl, col) => colSet.has(`${tbl}.${col}`);
  const hasFirstApprovedAtCol = hasCol("teacher_face_enrollments", "first_approved_at");
  const hasTeacherCodeCol = hasCol("users", "teacher_code");
  const hasTfeUpdatedAt = hasCol("teacher_face_enrollments", "updated_at");
  const hasTsaUpdatedAt = hasCol("teacher_session_attendance", "updated_at");
  const hasTsaProviders = hasCol("teacher_session_attendance", "check_in_provider")
    && hasCol("teacher_session_attendance", "check_out_provider");

  const buildManagementPayrollQuery = (withExtendedSettlementCols) => `
    WITH teacher_assignments AS (
      SELECT ct.live_class_id, ct.teacher_id, ct.teaching_role,
             ct.hourly_rate_override AS teacher_class_rate_override,
             ct.management_teacher_source_id
      FROM class_teachers ct
      WHERE ct.status = 'active' AND ct.teaching_role IN ('lead', 'co_teacher')
      UNION ALL
      SELECT lc.id, lc.instructor_id, 'lead', NULL, NULL
      FROM live_classes lc
      WHERE lc.instructor_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM class_teachers existing
          WHERE existing.live_class_id = lc.id AND existing.teacher_id = lc.instructor_id
        )
    )
    SELECT
      u.id AS teacher_id,
      u.management_staff_source_id,
      ta.management_teacher_source_id,
      ${hasTeacherCodeCol ? "u.teacher_code," : "NULL::text AS teacher_code,"}
      u.email AS teacher_email,
      COALESCE(u.management_display_name, sp.full_name, u.username) AS teacher_name,
      u.username AS teacher_username,
      u.hourly_rate AS teacher_hourly_rate,
      ${hasVisibilityCols ? "COALESCE(u.salary_visible_to_teacher, FALSE)" : "FALSE"} AS salary_visible_to_teacher,
      ta.teaching_role,
      lc.id AS class_id,
      lc.management_class_source_id,
      COALESCE(lc.management_class_source_id, 'LIVE-' || lc.id::text) AS class_source_id,
      lc.management_source_updated_at AS class_source_updated_at,
      lc.title AS class_title,
      COALESCE(lc.management_course_source_id, c.external_course_id) AS course_source_id,
      lc.management_course_source_id,
      c.external_course_id,
      c.title AS course_title,
      c.name AS course_name,
      c.management_source_updated_at AS course_source_updated_at,
      lc.hourly_rate_override AS class_rate_override,
      ta.teacher_class_rate_override,
      cs.id AS session_id,
      cs.management_session_source_id,
      COALESCE(cs.management_session_source_id, 'SESSION-' || cs.id::text) AS session_source_id,
      cs.title AS session_title,
      cs.start_time,
      cs.end_time,
      cs.status,
      cs.duration_hours,
      cs.is_payable,
      cs.management_source_updated_at AS session_source_updated_at,
      u.updated_at AS teacher_updated_at,
      COALESCE(tss.bonus_amount, 0) AS bonus_amount,
      COALESCE(tss.deduction_amount, 0) AS deduction_amount,
      COALESCE(tss.notes, '') AS settlement_notes,
      ${withExtendedSettlementCols ? "tss.paid_amount," : "NULL::numeric AS paid_amount,"}
      ${withExtendedSettlementCols ? "COALESCE(tss.advance_applied_amount, 0) AS advance_applied_amount," : "0::numeric AS advance_applied_amount,"}
      ${withExtendedSettlementCols ? "tss.remaining_amount," : "NULL::numeric AS remaining_amount,"}
      COALESCE(tss.payment_status, 'pending') AS payment_status,
      tss.paid_at,
      tss.updated_at AS settlement_updated_at,
      tfe.status AS face_enrollment_status,
      tfe.reviewed_at AS face_enrollment_reviewed_at,
      ${hasFirstApprovedAtCol ? "tfe.first_approved_at AS face_enrollment_first_approved_at," : "NULL::timestamptz AS face_enrollment_first_approved_at,"}
      ${hasTfeUpdatedAt ? "tfe.updated_at AS face_enrollment_updated_at," : "NULL::timestamptz AS face_enrollment_updated_at,"}
      tsa.check_in_at,
      tsa.check_in_status,
      COALESCE(tsa.late_minutes, 0) AS late_minutes,
      ${hasTsaProviders ? "tsa.check_in_provider," : "NULL::text AS check_in_provider,"}
      tsa.check_out_at,
      tsa.check_out_status,
      COALESCE(tsa.early_leave_minutes, 0) AS early_leave_minutes,
      ${hasTsaProviders ? "tsa.check_out_provider," : "NULL::text AS check_out_provider,"}
      tsa.check_in_liveness_score,
      tsa.check_in_face_similarity,
      tsa.check_out_liveness_score,
      tsa.check_out_face_similarity,
      tsa.payroll_eligible,
      tsa.admin_override_status,
      tsa.admin_override_note,
      ${hasTsaUpdatedAt ? "tsa.updated_at AS attendance_updated_at," : "NULL::timestamptz AS attendance_updated_at,"}
      ${hasSessionOverridesTable ? "tso.duration_hours AS override_duration_hours," : "NULL::numeric AS override_duration_hours,"}
      ${hasSessionOverridesTable ? "tso.hourly_rate_override AS override_hourly_rate," : "NULL::numeric AS override_hourly_rate,"}
      ${hasSessionOverridesTable ? "tso.custom_amount AS override_custom_amount," : "NULL::numeric AS override_custom_amount,"}
      ${hasSessionOverridesTable ? "tso.is_payable AS override_is_payable," : "NULL::boolean AS override_is_payable,"}
      ${hasSessionOverridesTable ? "tso.is_completed_override AS override_is_completed," : "NULL::boolean AS override_is_completed,"}
      ${hasSessionOverridesTable ? "tso.note AS override_note," : "''::text AS override_note,"}
      ${hasSessionOverridesTable ? "tso.updated_at AS override_updated_at" : "NULL::timestamptz AS override_updated_at"}
    FROM teacher_assignments ta
    JOIN users u ON u.id = ta.teacher_id
    JOIN live_classes lc ON lc.id = ta.live_class_id AND lc.status <> 'cancelled'
    LEFT JOIN courses c ON c.id = lc.course_id
    JOIN class_sessions cs ON cs.live_class_id = lc.id
    LEFT JOIN student_profiles sp ON sp.user_id = u.id
    LEFT JOIN teacher_salary_settlements tss ON tss.teacher_id = u.id AND tss.period = 'all'
    LEFT JOIN teacher_face_enrollments tfe ON tfe.teacher_id = u.id
    LEFT JOIN teacher_session_attendance tsa ON tsa.session_id = cs.id AND tsa.teacher_id = u.id
    ${hasSessionOverridesTable ? "LEFT JOIN teacher_session_salary_overrides tso ON tso.session_id = cs.id AND tso.teacher_id = u.id" : ""}
    WHERE ${filters.join(" AND ")}
    ORDER BY u.id, lc.id, cs.start_time, cs.id
  `;

  let result;
  try {
    result = await db.query(buildManagementPayrollQuery(true), params);
  } catch (err) {
    if (err?.code === "42703" || String(err?.message || "").includes("paid_amount")) {
      result = await db.query(buildManagementPayrollQuery(false), params);
    } else {
      throw err;
    }
  }

  const items = result.rows.map((row) => {
    const baseHourlyRate = Number(row.teacher_class_rate_override ?? row.class_rate_override ?? row.teacher_hourly_rate ?? 0);
    const baseDurationHours = calculateSessionDurationHours(row.start_time, row.end_time, row.duration_hours);
    const timeCompleted = isSessionCompleted(row);
    const faceRequired = isFaceAttendanceRequiredForSession({
      sessionStartTime: row.start_time,
      enrollment: row.face_enrollment_status
        ? {
            status: row.face_enrollment_status,
            reviewed_at: row.face_enrollment_reviewed_at,
            first_approved_at: row.face_enrollment_first_approved_at,
          }
        : null,
    });
    let baseCompleted = timeCompleted;
    if (row.admin_override_status === "rejected") {
      baseCompleted = false;
    } else if (row.admin_override_status === "approved" && row.status !== "cancelled" && row.is_payable !== false) {
      baseCompleted = true;
    } else if (Boolean(row.payroll_eligible) && row.status !== "cancelled" && row.is_payable !== false) {
      baseCompleted = true;
    } else if (faceRequired && timeCompleted) {
      baseCompleted = false;
    }
    const hasOverrideRow =
      row.override_duration_hours !== null && row.override_duration_hours !== undefined
      || row.override_hourly_rate !== null && row.override_hourly_rate !== undefined
      || row.override_custom_amount !== null && row.override_custom_amount !== undefined
      || row.override_is_payable !== null && row.override_is_payable !== undefined
      || row.override_is_completed !== null && row.override_is_completed !== undefined
      || Boolean(row.override_note);
    const resolved = resolveSessionSalaryOverride(
      hasOverrideRow
        ? {
            duration_hours: row.override_duration_hours,
            hourly_rate_override: row.override_hourly_rate,
            custom_amount: row.override_custom_amount,
            is_payable: row.override_is_payable,
            is_completed_override: row.override_is_completed,
            note: row.override_note,
            updated_at: row.override_updated_at,
          }
        : null,
      {
        baseDurationHours,
        baseHourlyRate,
        baseCompleted,
        baseIsPayable: row.is_payable !== false,
      },
    );
    const effectiveHourlyRate = resolved.effectiveHourlyRate;
    const durationHours = resolved.durationHours;
    const isCompleted = resolved.isCompleted;
    const actualDurationMinutes = row.check_in_at && row.check_out_at
      ? Math.max(0, Math.round((new Date(row.check_out_at).getTime() - new Date(row.check_in_at).getTime()) / 60000))
      : null;
    const sourceUpdatedCandidates = [
      row.teacher_updated_at,
      row.class_source_updated_at,
      row.course_source_updated_at,
      row.session_source_updated_at,
      row.settlement_updated_at,
      row.override_updated_at,
      row.attendance_updated_at,
      row.face_enrollment_updated_at,
    ].filter(Boolean).map((value) => new Date(value).getTime()).filter(Number.isFinite);
    const sourceUpdatedAt = sourceUpdatedCandidates.length
      ? new Date(Math.max(...sourceUpdatedCandidates)).toISOString()
      : null;

    return {
      teacherSourceId: row.management_staff_source_id || null,
      teacherAssignmentSourceId: row.management_teacher_source_id || null,
      teacherLmsId: row.teacher_id,
      teacherCode: row.teacher_code || null,
      teacherEmail: row.teacher_email || null,
      teacherName: row.teacher_name,
      teacherUsername: row.teacher_username,
      salaryVisibleToTeacher: Boolean(row.salary_visible_to_teacher),
      courseSourceId: row.course_source_id || null,
      courseTitle: row.course_title || row.course_name || null,
      classSourceId: row.class_source_id,
      classLmsId: row.class_id,
      classTitle: row.class_title,
      teachingRole: row.teaching_role || "lead",
      sessionSourceId: row.session_source_id,
      sessionLmsId: row.session_id,
      sessionTitle: row.session_title,
      startTime: row.start_time,
      endTime: row.end_time,
      status: row.status,
      isPayable: resolved.isPayable,
      isCompleted,
      durationHours,
      actualDurationMinutes,
      effectiveHourlyRate,
      teacherHourlyRate: Number(row.teacher_hourly_rate || 0),
      classHourlyRateOverride:
        row.teacher_class_rate_override !== null && row.teacher_class_rate_override !== undefined
          ? Number(row.teacher_class_rate_override)
          : null,
      customAmount: resolved.customAmount,
      sessionOverrideNote: resolved.overrideNote || null,
      accruedAmount: resolved.earnedAmount,
      projectedAmount: includeProjected ? resolved.projectedAmount : null,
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
        updatedAt: row.attendance_updated_at || null,
      },
      bonusAmount: Number(row.bonus_amount || 0),
      deductionAmount: Number(row.deduction_amount || 0),
      settlementNotes: row.settlement_notes || "",
      paidAmount: row.paid_amount !== undefined && row.paid_amount !== null ? Number(row.paid_amount) : null,
      paymentStatus: row.payment_status || "pending",
      paidAt: row.paid_at || null,
      sourceUpdatedAt,
      sourceMappingComplete: Boolean(
        row.management_staff_source_id
        && (row.management_course_source_id || row.external_course_id)
        && row.management_class_source_id
        && row.management_session_source_id,
      ),
      sourceIdFallbacks: {
        teacher: !row.management_staff_source_id,
        course: !(row.management_course_source_id || row.external_course_id),
        class: !row.management_class_source_id,
        session: !row.management_session_source_id,
      },
    };
  });

  const teachers = new Map();
  const classes = new Map();
  for (const item of items) {
    const key = item.teacherSourceId || `lms:${item.teacherLmsId}`;
    if (!teachers.has(key)) {
      teachers.set(key, {
        teacherSourceId: item.teacherSourceId,
        teacherLmsId: item.teacherLmsId,
        accruedAmount: 0,
        projectedAmount: 0,
        bonusAmount: item.bonusAmount,
        deductionAmount: item.deductionAmount,
        paidAmount: item.paidAmount,
        paymentStatus: item.paymentStatus,
        paidAt: item.paidAt,
      });
    }
    const summary = teachers.get(key);
    summary.accruedAmount += item.accruedAmount;
    if (item.projectedAmount !== null) summary.projectedAmount += item.projectedAmount;

    const classKey = `${key}:${item.classSourceId || `lms:${item.classLmsId}`}`;
    if (!classes.has(classKey)) {
      classes.set(classKey, {
        teacherSourceId: item.teacherSourceId,
        teacherLmsId: item.teacherLmsId,
        teacherName: item.teacherName,
        courseSourceId: item.courseSourceId,
        courseTitle: item.courseTitle,
        classSourceId: item.classSourceId,
        classLmsId: item.classLmsId,
        classTitle: item.classTitle,
        sessionCount: 0,
        completedSessionCount: 0,
        totalHours: 0,
        completedHours: 0,
        accruedAmount: 0,
        projectedAmount: 0,
        settlementAdjustmentApplied: false,
      });
    }
    const classSummary = classes.get(classKey);
    classSummary.sessionCount += 1;
    classSummary.completedSessionCount += item.isCompleted ? 1 : 0;
    classSummary.totalHours += item.durationHours;
    classSummary.completedHours += item.isCompleted ? item.durationHours : 0;
    classSummary.accruedAmount += item.accruedAmount;
    if (item.projectedAmount !== null) classSummary.projectedAmount += item.projectedAmount;
  }

  const teacherSummaries = [...teachers.values()].map((teacher) => {
    const effective = computeEffectiveSettlement({
      accruedSalary: teacher.accruedAmount,
      bonusAmount: teacher.bonusAmount,
      deductionAmount: teacher.deductionAmount,
      rawStatus: teacher.paymentStatus,
      rawPaidAmount: teacher.paidAmount,
    });
    return {
      ...teacher,
      paidAmount: effective.paidAmount,
      remainingAmount: effective.remainingAmount,
      paymentStatus: effective.paymentStatus,
      netAccruedAmount: effective.netAccruedSalary,
    };
  });
  const classSummaries = [...classes.values()].map((summary) => ({
    ...summary,
    totalHours: Number(summary.totalHours.toFixed(2)),
    completedHours: Number(summary.completedHours.toFixed(2)),
    costAmount: summary.accruedAmount,
    projectedCostAmount: summary.projectedAmount,
  }));
  const accruedAmount = items.reduce((sum, item) => sum + item.accruedAmount, 0);
  const projectedAmount = items.reduce((sum, item) => sum + (item.projectedAmount || 0), 0);
  const bonusAmount = teacherSummaries.reduce((sum, teacher) => sum + teacher.bonusAmount, 0);
  const deductionAmount = teacherSummaries.reduce((sum, teacher) => sum + teacher.deductionAmount, 0);

  return {
    sourceSystem: "CSCA_COURSE",
    calculatedAt: new Date().toISOString(),
    period: { from, to, settlementPeriod: "all" },
    includeProjected: Boolean(includeProjected),
    items,
    classSummaries,
    totals: {
      itemCount: items.length,
      teacherCount: teachers.size,
      classCount: classes.size,
      accruedAmount,
      projectedAmount,
      teachingAccruedAmount: accruedAmount,
      teachingProjectedAmount: projectedAmount,
      classCostAmount: accruedAmount,
      projectedClassCostAmount: projectedAmount,
      bonusAmount,
      deductionAmount,
      settlementAdjustmentScope: "teacher",
      netAccruedAmountScope: "teacher",
      netAccruedAmount: teacherSummaries.reduce((sum, teacher) => sum + teacher.netAccruedAmount, 0),
      paidAmount: teacherSummaries.reduce((sum, teacher) => sum + Number(teacher.paidAmount || 0), 0),
      remainingAmount: teacherSummaries.reduce((sum, teacher) => sum + Number(teacher.remainingAmount || 0), 0),
    },
    teacherSummaries,
  };
};

/**
 * Updates a teacher's base hourly rate and writes an audit event.
 */
export const updateTeacherHourlyRate = async ({
  teacherId,
  hourlyRate,
  actorId,
  db = { query: defaultQuery },
}) => {
  const numericRate = Number(hourlyRate);
  if (!Number.isFinite(numericRate) || numericRate < 0) {
    throw new Error("INVALID_HOURLY_RATE");
  }

  const beforeResult = await db.query(
    "SELECT id, username, email, hourly_rate FROM users WHERE id = $1",
    [teacherId],
  );
  const before = beforeResult.rows[0];
  if (!before) throw new Error("TEACHER_NOT_FOUND");

  const updateResult = await db.query(
    `UPDATE users
     SET hourly_rate = $1, updated_at = NOW()
     WHERE id = $2
     RETURNING id, username, email, role, hourly_rate`,
    [numericRate, teacherId],
  );

  const after = updateResult.rows[0];

  await recordAuditEvent({
    db,
    actorId,
    action: "teacher.hourly_rate_updated",
    entityType: "user",
    entityId: teacherId,
    beforeState: { hourlyRate: Number(before.hourly_rate || 0) },
    afterState: { hourlyRate: numericRate },
    metadata: { username: after.username },
  });

  return after;
};

/**
 * Updates a teacher's class-specific override hourly rate.
 */
export const updateTeacherClassHourlyRate = async ({
  teacherId,
  classId,
  hourlyRateOverride,
  actorId,
  db = { query: defaultQuery },
}) => {
  const tId = Number(teacherId);
  const cId = Number(classId);
  if (!Number.isFinite(tId) || !Number.isFinite(cId)) {
    throw new Error("INVALID_PARAMETERS");
  }

  let rate = null;
  if (hourlyRateOverride !== null && hourlyRateOverride !== undefined && hourlyRateOverride !== "") {
    rate = Number(hourlyRateOverride);
    if (!Number.isFinite(rate) || rate < 0) {
      throw new Error("INVALID_HOURLY_RATE");
    }
  }

  const existingMapping = await db.query(
    "SELECT id, hourly_rate_override FROM class_teachers WHERE live_class_id = $1 AND teacher_id = $2",
    [cId, tId],
  );

  let beforeRate = null;
  let after = null;

  if (existingMapping.rows.length > 0) {
    beforeRate = existingMapping.rows[0].hourly_rate_override;
    const upd = await db.query(
      `UPDATE class_teachers
       SET hourly_rate_override = $1
       WHERE live_class_id = $2 AND teacher_id = $3
       RETURNING id, live_class_id, teacher_id, hourly_rate_override`,
      [rate, cId, tId],
    );
    after = upd.rows[0];
  } else {
    const classCheck = await db.query("SELECT id, instructor_id, hourly_rate_override FROM live_classes WHERE id = $1", [cId]);
    if (!classCheck.rows.length) throw new Error("CLASS_NOT_FOUND");
    beforeRate = classCheck.rows[0].hourly_rate_override;

    const ins = await db.query(
      `INSERT INTO class_teachers (live_class_id, teacher_id, teaching_role, status, hourly_rate_override)
       VALUES ($1, $2, 'lead', 'active', $3)
       ON CONFLICT (live_class_id, teacher_id) DO UPDATE
       SET hourly_rate_override = EXCLUDED.hourly_rate_override
       RETURNING id, live_class_id, teacher_id, hourly_rate_override`,
      [cId, tId, rate],
    );
    after = ins.rows[0];
  }

  await recordAuditEvent({
    db,
    actorId,
    action: "teacher.class_hourly_rate_updated",
    entityType: "class_teacher",
    entityId: cId,
    beforeState: { hourlyRateOverride: beforeRate },
    afterState: { hourlyRateOverride: rate },
    metadata: { teacherId: tId, classId: cId },
  }).catch(() => {});

  return after;
};

/**
 * Updates a session's duration or completion status for accurate payroll.
 */
export const updateSessionSalaryParameters = async ({
  sessionId,
  durationHours,
  status,
  actorId,
  db = { query: defaultQuery },
}) => {
  const sId = Number(sessionId);
  if (!Number.isFinite(sId)) throw new Error("INVALID_SESSION_ID");

  const sessResult = await db.query(
    "SELECT id, live_class_id, title, duration_hours, status, start_time, end_time FROM class_sessions WHERE id = $1",
    [sId],
  );
  const before = sessResult.rows[0];
  if (!before) throw new Error("SESSION_NOT_FOUND");

  const updates = [];
  const params = [sId];

  if (durationHours !== undefined && durationHours !== null && durationHours !== "") {
    const numH = Number(durationHours);
    if (!Number.isFinite(numH) || numH <= 0 || numH > 16) {
      throw new Error("INVALID_DURATION_HOURS");
    }
    params.push(Number(numH.toFixed(2)));
    updates.push(`duration_hours = $${params.length}`);
  }

  if (status !== undefined && status !== null && status !== "") {
    const validStatuses = ["scheduled", "live", "ended"];
    if (!validStatuses.includes(status)) {
      throw new Error("INVALID_STATUS");
    }
    params.push(status);
    updates.push(`status = $${params.length}`);
  }

  if (updates.length === 0) return before;

  updates.push("updated_at = NOW()");

  const updateResult = await db.query(
    `UPDATE class_sessions
     SET ${updates.join(", ")}
     WHERE id = $1
     RETURNING id, live_class_id, title, duration_hours, status, start_time, end_time`,
    params,
  );

  const after = updateResult.rows[0];

  await recordAuditEvent({
    db,
    actorId,
    action: "teacher.session_salary_updated",
    entityType: "class_session",
    entityId: sId,
    beforeState: { durationHours: before.duration_hours, status: before.status },
    afterState: { durationHours: after.duration_hours, status: after.status },
    metadata: { sessionId: sId, classId: after.live_class_id },
  }).catch(() => {});

  return after;
};

/**
 * Updates or upserts a teacher's settlement adjustments, notes, payment totals, and payout history.
 * Supports per-class settlements via `classId` (stored as `period = 'class:<id>'` + `live_class_id`)
 * so finished/paid classes stay 100% separated from newly opened classes.
 */
export const updateTeacherSalarySettlement = async ({
  teacherId,
  classId = null,
  liveClassId = null,
  period = "all",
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
  proofUrl,
  proofFileName,
  lastPaymentReference,
  sourceSystem = null,
  sourceUpdatedAt = null,
  paymentEvent = null,
  actorId,
  db = { query: defaultQuery },
}) => {
  const tId = Number(teacherId);
  if (!Number.isFinite(tId) || tId <= 0) throw new Error("INVALID_TEACHER_ID");

  const { liveClassId: resolvedClassId, targetPeriod } = resolveSettlementScope({
    classId,
    liveClassId,
    period,
    sourceSystem,
  });

  if (resolvedClassId) {
    const clsCheck = await db.query("SELECT id FROM live_classes WHERE id = $1", [resolvedClassId]);
    if (!clsCheck.rows.length) throw new Error("CLASS_NOT_FOUND");
  }

  const requestedStatus = VALID_SETTLEMENT_STATUSES.includes(paymentStatus) ? paymentStatus : "pending";

  let hasLedgerCols = false;
  let hasPaymentsTable = false;
  let hasSettlementClassCol = false;
  let hasPaymentClassCol = false;
  try {
    const schemaCheck = await db.query(
      `SELECT to_regclass('public.teacher_salary_payments') AS payments_tbl,
              EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'teacher_salary_settlements' AND column_name = 'paid_amount'
              ) AS has_ledger_cols,
              EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'teacher_salary_settlements' AND column_name = 'live_class_id'
              ) AS has_settlement_class_col,
              EXISTS (
                SELECT 1 FROM information_schema.columns
                WHERE table_schema = 'public' AND table_name = 'teacher_salary_payments' AND column_name = 'live_class_id'
              ) AS has_payment_class_col`,
    );
    hasLedgerCols = Boolean(schemaCheck.rows[0]?.has_ledger_cols);
    hasPaymentsTable = Boolean(schemaCheck.rows[0]?.payments_tbl);
    hasSettlementClassCol = Boolean(schemaCheck.rows[0]?.has_settlement_class_col);
    hasPaymentClassCol = Boolean(schemaCheck.rows[0]?.has_payment_class_col);
  } catch {
    hasLedgerCols = false;
    hasPaymentsTable = false;
    hasSettlementClassCol = false;
    hasPaymentClassCol = false;
  }

  let existing = null;
  if (hasLedgerCols) {
    const existingRes = await db.query(
      `SELECT bonus_amount, deduction_amount, paid_amount, advance_applied_amount, remaining_amount,
              payment_status, notes, paid_at, proof_url, proof_file_name, last_payment_reference, source_updated_at
       FROM teacher_salary_settlements
       WHERE teacher_id = $1 AND period = $2`,
      [tId, targetPeriod],
    );
    existing = existingRes.rows[0] || null;
    if (existing?.source_updated_at && sourceUpdatedAt) {
      const existingMs = new Date(existing.source_updated_at).getTime();
      const incomingMs = new Date(sourceUpdatedAt).getTime();
      if (Number.isFinite(existingMs) && Number.isFinite(incomingMs) && existingMs > incomingMs) {
        return { ...existing, staleIgnored: true };
      }
    }
  } else {
    try {
      const existingRes = await db.query(
        `SELECT bonus_amount, deduction_amount, payment_status, notes, paid_at
         FROM teacher_salary_settlements
         WHERE teacher_id = $1 AND period = $2`,
        [tId, targetPeriod],
      );
      existing = existingRes.rows[0] || null;
    } catch {
      existing = null;
    }
  }

  const numBonus = bonusAmount !== undefined
    ? Math.max(0, Math.round(Number(bonusAmount) || 0))
    : Math.max(0, Math.round(Number(existing?.bonus_amount || 0)));
  const numDeduction = deductionAmount !== undefined
    ? Math.max(0, Math.round(Number(deductionAmount) || 0))
    : Math.max(0, Math.round(Number(existing?.deduction_amount || 0)));
  const finalNotes = notes !== undefined
    ? String(notes || "").trim()
    : String(existing?.notes || "");
  const finalAdvanceApplied = advanceAppliedAmount !== undefined
    ? Math.max(0, Math.round(Number(advanceAppliedAmount) || 0))
    : Math.max(0, Math.round(Number(existing?.advance_applied_amount || 0)));

  const extraPayment = recordPaymentAmount !== null && recordPaymentAmount !== undefined && recordPaymentAmount !== ""
    ? Math.max(0, Math.round(Number(recordPaymentAmount) || 0))
    : 0;

  let classAccruedSalary = null;
  if (resolvedClassId) {
    try {
      const detail = await getTeacherSalaryDetail(tId, db);
      const matchedCls = (detail?.classes || []).find((c) => Number(c.classId) === resolvedClassId);
      if (matchedCls) classAccruedSalary = Math.max(0, Math.round(Number(matchedCls.accruedSalary || 0)));
    } catch {
      classAccruedSalary = null;
    }
  }

  const prevPaidAmount = Math.max(0, Math.round(Number(existing?.paid_amount || 0)));
  let finalPaidAmount;
  let finalRemaining;
  let finalStatus = requestedStatus;

  if (resolvedClassId && classAccruedSalary !== null) {
    const classNetTotal = Math.max(0, classAccruedSalary + numBonus - numDeduction);
    if (extraPayment > 0) {
      finalPaidAmount = prevPaidAmount + extraPayment;
      finalRemaining = Math.max(0, classNetTotal - finalPaidAmount);
      if (finalStatus !== "hold") {
        finalStatus = finalRemaining === 0 ? "paid" : "partial";
      }
    } else if (paidAmount !== undefined && paidAmount !== null && paidAmount !== "") {
      finalPaidAmount = Math.max(0, Math.round(Number(paidAmount) || 0));
      finalRemaining = remainingAmount !== undefined && remainingAmount !== null
        ? Math.max(0, Math.round(Number(remainingAmount) || 0))
        : Math.max(0, classNetTotal - finalPaidAmount);
      if (finalStatus !== "hold") {
        if (finalPaidAmount > 0 && finalRemaining > 0) finalStatus = "partial";
        else if (finalRemaining === 0 && (finalPaidAmount > 0 || finalStatus === "paid")) finalStatus = "paid";
        else if (finalPaidAmount === 0 && finalStatus === "paid") {
          finalPaidAmount = classNetTotal;
          finalRemaining = 0;
        }
      }
    } else if (requestedStatus === "paid") {
      finalPaidAmount = classNetTotal;
      finalRemaining = 0;
      finalStatus = "paid";
    } else {
      finalPaidAmount = requestedStatus === "pending" && paidAmount === undefined ? prevPaidAmount : prevPaidAmount;
      finalRemaining = remainingAmount !== undefined && remainingAmount !== null
        ? Math.max(0, Math.round(Number(remainingAmount) || 0))
        : Math.max(0, classNetTotal - finalPaidAmount);
      if (finalStatus !== "hold" && finalPaidAmount > 0 && finalRemaining > 0 && finalStatus === "pending") {
        finalStatus = "partial";
      }
    }
  } else {
    finalPaidAmount = extraPayment > 0
      ? prevPaidAmount + extraPayment
      : (paidAmount !== undefined
        ? Math.max(0, Math.round(Number(paidAmount) || 0))
        : prevPaidAmount);
    finalRemaining = remainingAmount !== undefined
      ? Math.max(0, Math.round(Number(remainingAmount) || 0))
      : Math.max(0, Math.round(Number(existing?.remaining_amount || 0)) - extraPayment);

    if (finalStatus !== "hold") {
      if (paidAmount !== undefined && remainingAmount !== undefined) {
        if (finalPaidAmount > 0 && finalRemaining > 0) finalStatus = "partial";
        else if (finalRemaining === 0 && (finalPaidAmount > 0 || finalStatus === "paid")) finalStatus = "paid";
      } else if (finalPaidAmount > 0 && finalRemaining > 0 && finalStatus === "pending") {
        finalStatus = "partial";
      }
    }
  }

  const finalPaidAt = paidAt !== undefined
    ? (paidAt ? new Date(paidAt) : null)
    : (extraPayment > 0
      ? new Date()
      : ((finalStatus === "paid" || finalStatus === "partial")
        ? (existing?.paid_at ? new Date(existing.paid_at) : new Date())
        : (finalStatus === "pending" && finalPaidAmount === 0 ? null : (existing?.paid_at ? new Date(existing.paid_at) : null))));

  const finalProofUrl = proofUrl !== undefined
    ? (proofUrl || null)
    : (existing?.proof_url || paymentEvent?.proofUrl || null);
  const finalProofFileName = proofFileName !== undefined
    ? (proofFileName || null)
    : (existing?.proof_file_name || paymentEvent?.proofFileName || null);
  const finalRef = lastPaymentReference !== undefined
    ? (lastPaymentReference || null)
    : (transferReference || receiptCode || existing?.last_payment_reference || paymentEvent?.transferReference || paymentEvent?.receiptCode || null);
  const effectiveSourceUpdatedAt = sourceUpdatedAt ? new Date(sourceUpdatedAt) : new Date();

  const result = hasLedgerCols
    ? (hasSettlementClassCol
      ? await db.query(
        `INSERT INTO teacher_salary_settlements (
           teacher_id, live_class_id, period, bonus_amount, deduction_amount, paid_amount, advance_applied_amount,
           remaining_amount, payment_status, notes, paid_at, proof_url, proof_file_name,
           last_payment_reference, source_system, source_updated_at, settled_by, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, NOW())
         ON CONFLICT (teacher_id, period) DO UPDATE SET
           live_class_id = COALESCE(EXCLUDED.live_class_id, teacher_salary_settlements.live_class_id),
           bonus_amount = EXCLUDED.bonus_amount,
           deduction_amount = EXCLUDED.deduction_amount,
           paid_amount = EXCLUDED.paid_amount,
           advance_applied_amount = EXCLUDED.advance_applied_amount,
           remaining_amount = EXCLUDED.remaining_amount,
           payment_status = EXCLUDED.payment_status,
           notes = EXCLUDED.notes,
           paid_at = EXCLUDED.paid_at,
           proof_url = COALESCE(EXCLUDED.proof_url, teacher_salary_settlements.proof_url),
           proof_file_name = COALESCE(EXCLUDED.proof_file_name, teacher_salary_settlements.proof_file_name),
           last_payment_reference = COALESCE(EXCLUDED.last_payment_reference, teacher_salary_settlements.last_payment_reference),
           source_system = COALESCE(EXCLUDED.source_system, teacher_salary_settlements.source_system),
           source_updated_at = EXCLUDED.source_updated_at,
           settled_by = EXCLUDED.settled_by,
           updated_at = NOW()
         RETURNING *`,
        [
          tId,
          resolvedClassId,
          targetPeriod,
          numBonus,
          numDeduction,
          finalPaidAmount,
          finalAdvanceApplied,
          finalRemaining,
          finalStatus,
          finalNotes,
          finalPaidAt,
          finalProofUrl,
          finalProofFileName,
          finalRef,
          sourceSystem,
          effectiveSourceUpdatedAt,
          actorId || null,
        ],
      )
      : await db.query(
        `INSERT INTO teacher_salary_settlements (
           teacher_id, period, bonus_amount, deduction_amount, paid_amount, advance_applied_amount,
           remaining_amount, payment_status, notes, paid_at, proof_url, proof_file_name,
           last_payment_reference, source_system, source_updated_at, settled_by, updated_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, NOW())
         ON CONFLICT (teacher_id, period) DO UPDATE SET
           bonus_amount = EXCLUDED.bonus_amount,
           deduction_amount = EXCLUDED.deduction_amount,
           paid_amount = EXCLUDED.paid_amount,
           advance_applied_amount = EXCLUDED.advance_applied_amount,
           remaining_amount = EXCLUDED.remaining_amount,
           payment_status = EXCLUDED.payment_status,
           notes = EXCLUDED.notes,
           paid_at = EXCLUDED.paid_at,
           proof_url = COALESCE(EXCLUDED.proof_url, teacher_salary_settlements.proof_url),
           proof_file_name = COALESCE(EXCLUDED.proof_file_name, teacher_salary_settlements.proof_file_name),
           last_payment_reference = COALESCE(EXCLUDED.last_payment_reference, teacher_salary_settlements.last_payment_reference),
           source_system = COALESCE(EXCLUDED.source_system, teacher_salary_settlements.source_system),
           source_updated_at = EXCLUDED.source_updated_at,
           settled_by = EXCLUDED.settled_by,
           updated_at = NOW()
         RETURNING *`,
        [
          tId,
          targetPeriod,
          numBonus,
          numDeduction,
          finalPaidAmount,
          finalAdvanceApplied,
          finalRemaining,
          finalStatus,
          finalNotes,
          finalPaidAt,
          finalProofUrl,
          finalProofFileName,
          finalRef,
          sourceSystem,
          effectiveSourceUpdatedAt,
          actorId || null,
        ],
      ))
    : await db.query(
      `INSERT INTO teacher_salary_settlements (
         teacher_id, period, bonus_amount, deduction_amount,
         payment_status, notes, paid_at, settled_by, updated_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW())
       ON CONFLICT (teacher_id, period) DO UPDATE SET
         bonus_amount = EXCLUDED.bonus_amount,
         deduction_amount = EXCLUDED.deduction_amount,
         payment_status = EXCLUDED.payment_status,
         notes = EXCLUDED.notes,
         paid_at = EXCLUDED.paid_at,
         settled_by = EXCLUDED.settled_by,
         updated_at = NOW()
       RETURNING *`,
      [tId, targetPeriod, numBonus, numDeduction, finalStatus, finalNotes, finalPaidAt, actorId || null],
    );

  let recordedPayment = null;
  if (hasPaymentsTable && paymentEvent?.externalPaymentId) {
    const payClassId = paymentEvent.classId ? Number(paymentEvent.classId) : resolvedClassId;
    const payPeriod = payClassId ? buildClassSettlementPeriod(payClassId) : (paymentEvent.period || targetPeriod || "all");
    const payInsert = hasPaymentClassCol
      ? await db.query(
        `INSERT INTO teacher_salary_payments (
           teacher_id, live_class_id, external_payment_id, period, cash_amount, advance_applied_amount,
           total_settled_amount, bonus_amount, deduction_amount, remaining_after,
           payment_status, payment_method, transfer_reference, receipt_code, notes,
           proof_url, proof_file_name, paid_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
         ON CONFLICT (external_payment_id) WHERE external_payment_id IS NOT NULL DO UPDATE SET
           live_class_id = COALESCE(EXCLUDED.live_class_id, teacher_salary_payments.live_class_id),
           remaining_after = EXCLUDED.remaining_after,
           payment_status = EXCLUDED.payment_status,
           notes = CASE WHEN EXCLUDED.notes <> '' THEN EXCLUDED.notes ELSE teacher_salary_payments.notes END,
           proof_url = COALESCE(EXCLUDED.proof_url, teacher_salary_payments.proof_url),
           proof_file_name = COALESCE(EXCLUDED.proof_file_name, teacher_salary_payments.proof_file_name)
         RETURNING *`,
        [
          tId,
          payClassId || null,
          paymentEvent.externalPaymentId,
          payPeriod,
          Number(paymentEvent.cashAmount || 0),
          Number(paymentEvent.advanceAppliedAmount || 0),
          Number(paymentEvent.totalSettledAmount || 0),
          Number(paymentEvent.bonusAmount ?? numBonus),
          Number(paymentEvent.deductionAmount ?? numDeduction),
          Number(paymentEvent.remainingAfter ?? finalRemaining),
          paymentEvent.paymentStatus || finalStatus,
          paymentEvent.paymentMethod || null,
          paymentEvent.transferReference || null,
          paymentEvent.receiptCode || null,
          paymentEvent.notes || finalNotes,
          paymentEvent.proofUrl || finalProofUrl || null,
          paymentEvent.proofFileName || finalProofFileName || null,
          paymentEvent.paidAt ? new Date(paymentEvent.paidAt) : (finalPaidAt || new Date()),
        ],
      )
      : await db.query(
        `INSERT INTO teacher_salary_payments (
           teacher_id, external_payment_id, period, cash_amount, advance_applied_amount,
           total_settled_amount, bonus_amount, deduction_amount, remaining_after,
           payment_status, payment_method, transfer_reference, receipt_code, notes,
           proof_url, proof_file_name, paid_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
         ON CONFLICT (external_payment_id) WHERE external_payment_id IS NOT NULL DO UPDATE SET
           remaining_after = EXCLUDED.remaining_after,
           payment_status = EXCLUDED.payment_status,
           notes = CASE WHEN EXCLUDED.notes <> '' THEN EXCLUDED.notes ELSE teacher_salary_payments.notes END,
           proof_url = COALESCE(EXCLUDED.proof_url, teacher_salary_payments.proof_url),
           proof_file_name = COALESCE(EXCLUDED.proof_file_name, teacher_salary_payments.proof_file_name)
         RETURNING *`,
        [
          tId,
          paymentEvent.externalPaymentId,
          payPeriod,
          Number(paymentEvent.cashAmount || 0),
          Number(paymentEvent.advanceAppliedAmount || 0),
          Number(paymentEvent.totalSettledAmount || 0),
          Number(paymentEvent.bonusAmount ?? numBonus),
          Number(paymentEvent.deductionAmount ?? numDeduction),
          Number(paymentEvent.remainingAfter ?? finalRemaining),
          paymentEvent.paymentStatus || finalStatus,
          paymentEvent.paymentMethod || null,
          paymentEvent.transferReference || null,
          paymentEvent.receiptCode || null,
          paymentEvent.notes || finalNotes,
          paymentEvent.proofUrl || finalProofUrl || null,
          paymentEvent.proofFileName || finalProofFileName || null,
          paymentEvent.paidAt ? new Date(paymentEvent.paidAt) : (finalPaidAt || new Date()),
        ],
      );
    recordedPayment = payInsert.rows[0] ? serializePaymentHistoryRow(payInsert.rows[0]) : null;
  } else if (hasPaymentsTable && extraPayment > 0) {
    const payInsert = hasPaymentClassCol
      ? await db.query(
        `INSERT INTO teacher_salary_payments (
           teacher_id, live_class_id, external_payment_id, period, cash_amount, advance_applied_amount,
           total_settled_amount, bonus_amount, deduction_amount, remaining_after,
           payment_status, payment_method, transfer_reference, receipt_code, notes,
           proof_url, proof_file_name, paid_at
         )
         VALUES ($1, $2, NULL, $3, $4, 0, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15)
         RETURNING *`,
        [
          tId,
          resolvedClassId || null,
          targetPeriod,
          extraPayment,
          numBonus,
          numDeduction,
          finalRemaining,
          finalStatus,
          paymentMethod || "bank_transfer",
          transferReference || null,
          receiptCode || null,
          finalNotes,
          finalProofUrl || null,
          finalProofFileName || null,
          finalPaidAt || new Date(),
        ],
      )
      : await db.query(
        `INSERT INTO teacher_salary_payments (
           teacher_id, external_payment_id, period, cash_amount, advance_applied_amount,
           total_settled_amount, bonus_amount, deduction_amount, remaining_after,
           payment_status, payment_method, transfer_reference, receipt_code, notes,
           proof_url, proof_file_name, paid_at
         )
         VALUES ($1, NULL, $2, $3, 0, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
         RETURNING *`,
        [
          tId,
          targetPeriod,
          extraPayment,
          numBonus,
          numDeduction,
          finalRemaining,
          finalStatus,
          paymentMethod || "bank_transfer",
          transferReference || null,
          receiptCode || null,
          finalNotes,
          finalProofUrl || null,
          finalProofFileName || null,
          finalPaidAt || new Date(),
        ],
      );
    recordedPayment = payInsert.rows[0] ? serializePaymentHistoryRow(payInsert.rows[0]) : null;
  }

  await recordAuditEvent({
    db,
    actorId,
    action: resolvedClassId ? "teacher.class_salary_settlement_updated" : "teacher.salary_settlement_updated",
    entityType: "salary_settlement",
    entityId: tId,
    beforeState: existing,
    afterState: result.rows[0],
    metadata: {
      teacherId: tId,
      classId: resolvedClassId,
      period: targetPeriod,
      paymentStatus: finalStatus,
      paidAmount: finalPaidAmount,
      remainingAmount: finalRemaining,
      recordedExtraPayment: extraPayment || 0,
      externalPaymentId: paymentEvent?.externalPaymentId || null,
    },
  }).catch(() => {});

  return {
    ...result.rows[0],
    classId: resolvedClassId,
    ...(recordedPayment ? { recordedPayment } : {}),
  };
};

const formatVnDate = (value) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
  }).format(d);
};

const formatVnTime = (value, { withSeconds = false } = {}) => {
  if (!value) return "";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "";
  return new Intl.DateTimeFormat("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    hour: "2-digit",
    minute: "2-digit",
    ...(withSeconds ? { second: "2-digit" } : {}),
    hour12: false,
  }).format(d);
};

const formatVnDateTime = (value) => {
  if (!value) return "";
  const datePart = formatVnDate(value);
  const timePart = formatVnTime(value, { withSeconds: true });
  return datePart && timePart ? `${datePart} ${timePart}` : "";
};

const normalizeVnDayRange = ({ from = null, to = null } = {}) => {
  const isoDateRe = /^\d{4}-\d{2}-\d{2}$/;
  let fromMs = null;
  let toMs = null;

  if (from && typeof from === "string" && from.trim()) {
    const raw = from.trim();
    const parsed = isoDateRe.test(raw) ? new Date(`${raw}T00:00:00+07:00`) : new Date(raw);
    if (!Number.isNaN(parsed.getTime())) fromMs = parsed.getTime();
  }
  if (to && typeof to === "string" && to.trim()) {
    const raw = to.trim();
    const parsed = isoDateRe.test(raw) ? new Date(`${raw}T23:59:59.999+07:00`) : new Date(raw);
    if (!Number.isNaN(parsed.getTime())) toMs = parsed.getTime();
  }
  return { fromMs, toMs };
};

const describeCheckInStatus = (fa) => {
  if (!fa?.checkInAt) return fa?.required ? "Chưa chấm vào" : "—";
  if (fa.checkInStatus === "late" || Number(fa.lateMinutes || 0) > 0) {
    return `Đi muộn ${Number(fa.lateMinutes || 0)} phút`;
  }
  if (fa.checkInStatus === "manual_review") return "Chờ duyệt ảnh";
  if (fa.checkInStatus === "approved_manual") return "Duyệt tay";
  if (fa.checkInStatus === "rejected") return "Từ chối";
  return "Đúng giờ";
};

const describeCheckOutStatus = (fa) => {
  if (!fa?.checkOutAt) return fa?.checkInAt ? "Chưa chấm ra" : (fa?.required ? "Chưa chấm ra" : "—");
  if (fa.checkOutStatus === "early_leave" || Number(fa.earlyLeaveMinutes || 0) > 0) {
    return `Về sớm ${Number(fa.earlyLeaveMinutes || 0)} phút`;
  }
  if (fa.checkOutStatus === "manual_review") return "Chờ duyệt ảnh";
  if (fa.checkOutStatus === "approved_manual") return "Duyệt tay";
  if (fa.checkOutStatus === "rejected") return "Từ chối";
  return "Đúng giờ";
};

const describeReconciliation = (sess) => {
  const fa = sess.faceAttendance || {};
  if (fa.adminOverrideStatus === "approved") {
    return { code: "admin_approved", label: "Admin duyệt công" };
  }
  if (fa.adminOverrideStatus === "rejected") {
    return { code: "admin_rejected", label: "Admin từ chối" };
  }
  if (sess.isAttendancePending) {
    return { code: "pending", label: "Thiếu chấm công" };
  }
  if (sess.isCompleted) {
    return fa.payrollEligible
      ? { code: "eligible", label: "Đủ công (Face ID)" }
      : { code: "legacy_completed", label: "Đã dạy (Hoàn thành)" };
  }
  if (sess.isLive) {
    return { code: "live", label: "Đang diễn ra" };
  }
  return { code: "upcoming", label: "Chưa diễn ra" };
};

/**
 * Builds unified, detailed attendance & payroll reconciliation data for:
 * 1) Admin Excel (2-sheet) / CSV exports sent to Internal Management & accounting.
 * 2) Admin "Nhật ký chấm công" tab with real-time check-in/out vs planned schedule.
 */
export const getTeacherAttendancePayrollExportData = async (
  {
    teacherId = null,
    classId = null,
    from = null,
    to = null,
    search = "",
    rateStatus = "all",
    paymentStatus = "all",
    attendanceStatus = "all", // all | eligible | pending | late_or_early | overridden | checked_in
    includePhotoUrls = false,
  } = {},
  db = { query: defaultQuery },
) => {
  const { fromMs, toMs } = normalizeVnDayRange({ from, to });
  const targetClassId = classId ? Number(classId) : null;

  let targetTeacherIds = [];
  if (teacherId) {
    targetTeacherIds = [Number(teacherId)];
  } else {
    const overview = await getAllTeachersSalaryOverview(db, { search, rateStatus, paymentStatus });
    targetTeacherIds = overview.teachers.map((t) => Number(t.id));
  }

  const details = (await Promise.all(
    targetTeacherIds.map((id) => getTeacherSalaryDetail(id, db).catch(() => null)),
  )).filter(Boolean);

  const sessionRows = [];
  const teacherSummaries = [];
  const classSummaries = [];

  for (const detail of details) {
    const t = detail.teacher;
    const settlement = detail.settlement || {};
    const teacherClassIds = new Set();
    let totalSessions = 0;
    let completedSessions = 0;
    let attendancePendingSessions = 0;
    let lateSessionsCount = 0;
    let earlyLeaveSessionsCount = 0;
    let completedHours = 0;
    let totalHours = 0;
    let totalActualMinutes = 0;
    let accruedSalary = 0;
    let projectedSalary = 0;

    for (const cls of detail.classes || []) {
      if (targetClassId && Number(cls.classId) !== targetClassId) continue;
      let clsTotalSessions = 0;
      let clsCompletedSessions = 0;
      let clsAttendancePending = 0;
      let clsLateCount = 0;
      let clsEarlyCount = 0;
      let clsCompletedHours = 0;
      let clsTotalHours = 0;
      let clsAccruedSalary = 0;
      let clsProjectedSalary = 0;

      for (const sess of cls.sessions || []) {
        const startMs = sess.startTime ? new Date(sess.startTime).getTime() : null;
        if (fromMs !== null && (startMs === null || startMs < fromMs)) continue;
        if (toMs !== null && (startMs === null || startMs > toMs)) continue;

        const fa = sess.faceAttendance || {};
        const recon = describeReconciliation(sess);
        const actualDurationMinutes = fa.checkInAt && fa.checkOutAt
          ? Math.max(0, Math.round((new Date(fa.checkOutAt).getTime() - new Date(fa.checkInAt).getTime()) / 60000))
          : null;

        const isLate = fa.checkInStatus === "late" || Number(fa.lateMinutes || 0) > 0;
        const isEarly = fa.checkOutStatus === "early_leave" || Number(fa.earlyLeaveMinutes || 0) > 0;
        const hasCheckedIn = Boolean(fa.checkInAt || fa.checkOutAt);

        const matchesStatus = (() => {
          if (attendanceStatus === "all") return true;
          if (attendanceStatus === "eligible") return recon.code === "eligible" || recon.code === "admin_approved";
          if (attendanceStatus === "pending") return sess.isAttendancePending;
          if (attendanceStatus === "late_or_early") return isLate || isEarly;
          if (attendanceStatus === "overridden") return Boolean(fa.adminOverrideStatus);
          if (attendanceStatus === "checked_in") return hasCheckedIn;
          return true;
        })();

        teacherClassIds.add(cls.classId);
        totalSessions += 1;
        totalHours += Number(sess.durationHours || 0);
        projectedSalary += Number(sess.projectedAmount || 0);
        clsTotalSessions += 1;
        clsTotalHours += Number(sess.durationHours || 0);
        clsProjectedSalary += Number(sess.projectedAmount || 0);
        if (sess.isCompleted) {
          completedSessions += 1;
          completedHours += Number(sess.durationHours || 0);
          accruedSalary += Number(sess.earnedAmount || 0);
          clsCompletedSessions += 1;
          clsCompletedHours += Number(sess.durationHours || 0);
          clsAccruedSalary += Number(sess.earnedAmount || 0);
        }
        if (sess.isAttendancePending) {
          attendancePendingSessions += 1;
          clsAttendancePending += 1;
        }
        if (isLate) {
          lateSessionsCount += 1;
          clsLateCount += 1;
        }
        if (isEarly) {
          earlyLeaveSessionsCount += 1;
          clsEarlyCount += 1;
        }
        if (actualDurationMinutes !== null) totalActualMinutes += actualDurationMinutes;

        if (!matchesStatus) continue;

        const matchScoreParts = [];
        if (fa.checkInFaceSimilarity != null) matchScoreParts.push(`Vào: ${fa.checkInFaceSimilarity}%`);
        if (fa.checkOutFaceSimilarity != null) matchScoreParts.push(`Ra: ${fa.checkOutFaceSimilarity}%`);

        sessionRows.push({
          teacherId: Number(t.id),
          teacherName: t.fullName || t.username,
          teacherUsername: t.username,
          teacherEmail: t.email || "",
          teacherRole: t.role,
          faceEnrollmentStatus: t.faceEnrollmentStatus || "not_enrolled",
          classId: Number(cls.classId),
          classCode: cls.code,
          classTitle: cls.title,
          courseTitle: cls.courseTitle || "",
          teachingRole: cls.teachingRole || "lead",
          sessionId: Number(sess.id),
          sessionNumber: sess.sessionNumber,
          sessionTitle: sess.title,
          sessionStatus: sess.status,
          startTime: sess.startTime,
          endTime: sess.endTime,
          plannedDateVn: formatVnDate(sess.startTime),
          plannedStartHm: formatVnTime(sess.startTime),
          plannedEndHm: formatVnTime(sess.endTime),
          plannedDurationHours: Number(sess.durationHours || 0),
          checkInAt: fa.checkInAt || null,
          checkInDateTimeVn: formatVnDateTime(fa.checkInAt),
          checkInHm: formatVnTime(fa.checkInAt),
          checkInStatus: fa.checkInStatus || null,
          checkInStatusLabel: describeCheckInStatus(fa),
          lateMinutes: Number(fa.lateMinutes || 0),
          checkOutAt: fa.checkOutAt || null,
          checkOutDateTimeVn: formatVnDateTime(fa.checkOutAt),
          checkOutHm: formatVnTime(fa.checkOutAt),
          checkOutStatus: fa.checkOutStatus || null,
          checkOutStatusLabel: describeCheckOutStatus(fa),
          earlyLeaveMinutes: Number(fa.earlyLeaveMinutes || 0),
          actualDurationMinutes,
          checkInLivenessScore: fa.checkInLivenessScore ?? null,
          checkInFaceSimilarity: fa.checkInFaceSimilarity ?? null,
          checkOutLivenessScore: fa.checkOutLivenessScore ?? null,
          checkOutFaceSimilarity: fa.checkOutFaceSimilarity ?? null,
          verificationSummary: matchScoreParts.length > 0 ? matchScoreParts.join(" | ") : "—",
          checkInPhotoUrl: includePhotoUrls ? (fa.checkInPhotoUrl || null) : null,
          checkOutPhotoUrl: includePhotoUrls ? (fa.checkOutPhotoUrl || null) : null,
          faceRequired: Boolean(fa.required),
          hasRecord: Boolean(fa.hasRecord),
          payrollEligible: Boolean(fa.payrollEligible),
          isCompleted: Boolean(sess.isCompleted),
          isAttendancePending: Boolean(sess.isAttendancePending),
          adminOverrideStatus: fa.adminOverrideStatus || null,
          adminOverrideNote: fa.adminOverrideNote || "",
          reconciliationCode: recon.code,
          reconciliationLabel: recon.label,
          effectiveHourlyRate: Number(sess.effectiveHourlyRate ?? cls.effectiveHourlyRate ?? 0),
          earnedAmount: Number(sess.earnedAmount || 0),
          projectedAmount: Number(sess.projectedAmount || 0),
        });
      }

      const clsSet = cls.settlement || {};
      const clsEff = computeEffectiveSettlement({
        accruedSalary: clsAccruedSalary,
        bonusAmount: clsSet.bonusAmount || 0,
        deductionAmount: clsSet.deductionAmount || 0,
        rawStatus: clsSet.paymentStatus || "pending",
        rawPaidAmount: clsSet.paidAmount,
        rawAdvanceApplied: clsSet.advanceAppliedAmount || 0,
      });

      classSummaries.push({
        teacherId: Number(t.id),
        teacherName: t.fullName || t.username,
        teacherUsername: t.username,
        teacherEmail: t.email || "",
        classId: Number(cls.classId),
        classCode: cls.code,
        classTitle: cls.title,
        courseTitle: cls.courseTitle || "",
        classStatus: cls.classStatus || "active",
        teachingRole: cls.teachingRole || "lead",
        effectiveHourlyRate: Number(cls.effectiveHourlyRate || 0),
        totalSessions: clsTotalSessions,
        completedSessions: clsCompletedSessions,
        attendancePendingSessions: clsAttendancePending,
        lateSessionsCount: clsLateCount,
        earlyLeaveSessionsCount: clsEarlyCount,
        completedHours: Number(clsCompletedHours.toFixed(2)),
        totalHours: Number(clsTotalHours.toFixed(2)),
        accruedSalary: Math.round(clsAccruedSalary),
        projectedSalary: Math.round(clsProjectedSalary),
        bonusAmount: clsEff.bonusAmount,
        deductionAmount: clsEff.deductionAmount,
        netAccruedSalary: clsEff.netAccruedSalary,
        paidAmount: clsEff.paidAmount,
        remainingAmount: clsEff.remainingAmount,
        paymentStatus: clsEff.paymentStatus,
        paymentNotes: clsSet.notes || "",
        paidAt: clsSet.paidAt || null,
        proofUrl: clsSet.proofUrl || null,
        progressPct: clsTotalSessions > 0 ? Math.round((clsCompletedSessions / clsTotalSessions) * 100) : 0,
      });
    }

    const effective = targetClassId && classSummaries.length > 0
      ? (() => {
          const filtered = classSummaries.filter((c) => c.teacherId === Number(t.id));
          const b = filtered.reduce((s, c) => s + c.bonusAmount, 0);
          const d = filtered.reduce((s, c) => s + c.deductionAmount, 0);
          const p = filtered.reduce((s, c) => s + c.paidAmount, 0);
          const r = filtered.reduce((s, c) => s + c.remainingAmount, 0);
          return {
            bonusAmount: b,
            deductionAmount: d,
            netAccruedSalary: filtered.reduce((s, c) => s + c.netAccruedSalary, 0),
            paidAmount: p,
            remainingAmount: r,
            paymentStatus: filtered[0]?.paymentStatus || "pending",
          };
        })()
      : computeEffectiveSettlement({
          accruedSalary,
          bonusAmount: settlement.bonusAmount || 0,
          deductionAmount: settlement.deductionAmount || 0,
          rawStatus: settlement.paymentStatus || "pending",
          rawPaidAmount: settlement.paidAmount,
          rawAdvanceApplied: settlement.advanceAppliedAmount || 0,
        });

    teacherSummaries.push({
      teacherId: Number(t.id),
      teacherName: t.fullName || t.username,
      teacherUsername: t.username,
      teacherEmail: t.email || "",
      teacherRole: t.role,
      hourlyRate: Number(t.hourlyRate || 0),
      salaryVisibleToTeacher: Boolean(t.salaryVisibleToTeacher),
      faceEnrollmentStatus: t.faceEnrollmentStatus || "not_enrolled",
      classesCount: teacherClassIds.size,
      totalSessions,
      completedSessions,
      attendancePendingSessions,
      lateSessionsCount,
      earlyLeaveSessionsCount,
      completedHours: Number(completedHours.toFixed(2)),
      totalHours: Number(totalHours.toFixed(2)),
      totalActualMinutes,
      accruedSalary: Math.round(accruedSalary),
      projectedSalary: Math.round(projectedSalary),
      bonusAmount: effective.bonusAmount,
      deductionAmount: effective.deductionAmount,
      netAccruedSalary: effective.netAccruedSalary,
      paidAmount: effective.paidAmount,
      remainingAmount: effective.remainingAmount,
      paymentStatus: effective.paymentStatus,
      paymentNotes: settlement.notes || "",
      paidAt: settlement.paidAt || null,
      proofUrl: settlement.proofUrl || null,
      progressPct: totalSessions > 0 ? Math.round((completedSessions / totalSessions) * 100) : 0,
    });
  }

  // Sort session rows newest date first for Admin logs, or chronologically if exporting
  sessionRows.sort((a, b) => {
    const tA = a.startTime ? new Date(a.startTime).getTime() : 0;
    const tB = b.startTime ? new Date(b.startTime).getTime() : 0;
    return tB - tA || b.sessionId - a.sessionId;
  });

  const grandTotals = {
    teachersCount: teacherSummaries.length,
    sessionsCount: sessionRows.length,
    completedSessions: teacherSummaries.reduce((sum, item) => sum + item.completedSessions, 0),
    totalSessions: teacherSummaries.reduce((sum, item) => sum + item.totalSessions, 0),
    attendancePendingSessions: teacherSummaries.reduce((sum, item) => sum + item.attendancePendingSessions, 0),
    lateSessionsCount: teacherSummaries.reduce((sum, item) => sum + item.lateSessionsCount, 0),
    earlyLeaveSessionsCount: teacherSummaries.reduce((sum, item) => sum + item.earlyLeaveSessionsCount, 0),
    completedHours: Number(teacherSummaries.reduce((sum, item) => sum + item.completedHours, 0).toFixed(2)),
    totalHours: Number(teacherSummaries.reduce((sum, item) => sum + item.totalHours, 0).toFixed(2)),
    totalActualMinutes: sessionRows.reduce((sum, item) => sum + Number(item.actualDurationMinutes || 0), 0),
    accruedSalary: teacherSummaries.reduce((sum, item) => sum + item.accruedSalary, 0),
    bonusAmount: teacherSummaries.reduce((sum, item) => sum + item.bonusAmount, 0),
    deductionAmount: teacherSummaries.reduce((sum, item) => sum + item.deductionAmount, 0),
    netAccruedSalary: teacherSummaries.reduce((sum, item) => sum + item.netAccruedSalary, 0),
    paidAmount: teacherSummaries.reduce((sum, item) => sum + Number(item.paidAmount || 0), 0),
    remainingAmount: teacherSummaries.reduce((sum, item) => sum + Number(item.remainingAmount || 0), 0),
    sessionsEarnedAmount: sessionRows.reduce((sum, item) => sum + Number(item.earnedAmount || 0), 0),
    sessionsPlannedHours: Number(sessionRows.reduce((sum, item) => sum + Number(item.plannedDurationHours || 0), 0).toFixed(2)),
  };

  return {
    generatedAt: new Date().toISOString(),
    period: { from: from || null, to: to || null, classId: targetClassId },
    teacherSummaries,
    classSummaries,
    sessions: sessionRows,
    grandTotals,
  };
};

/**
 * Upserts or clears a per-teacher, per-session salary override.
 */
export const upsertTeacherSessionSalaryOverride = async ({
  teacherId,
  sessionId,
  durationHours = undefined,
  hourlyRateOverride = undefined,
  customAmount = undefined,
  isPayable = undefined,
  isCompletedOverride = undefined,
  note = "",
  reset = false,
  sourceSystem = "internal_management",
  actorId = null,
  db = { query: defaultQuery },
}) => {
  const tId = Number(teacherId);
  const sId = Number(sessionId);
  if (!Number.isFinite(tId) || tId <= 0 || !Number.isFinite(sId) || sId <= 0) {
    throw new Error("INVALID_PARAMETERS");
  }

  const sessCheck = await db.query("SELECT id FROM class_sessions WHERE id = $1", [sId]);
  if (!sessCheck.rows.length) throw new Error("SESSION_NOT_FOUND");

  if (reset) {
    await db.query(
      "DELETE FROM teacher_session_salary_overrides WHERE teacher_id = $1 AND session_id = $2",
      [tId, sId],
    );
    return { teacherId: tId, sessionId: sId, reset: true };
  }

  const normDuration = durationHours === null || durationHours === undefined || durationHours === ""
    ? null
    : Number(Math.max(0.25, Math.min(16, Number(durationHours))).toFixed(2));
  const normRate = hourlyRateOverride === null || hourlyRateOverride === undefined || hourlyRateOverride === ""
    ? null
    : Math.max(0, Number(hourlyRateOverride));
  const normCustomAmount = customAmount === null || customAmount === undefined || customAmount === ""
    ? null
    : Math.max(0, Math.round(Number(customAmount)));
  const normPayable = isPayable === null || isPayable === undefined ? null : Boolean(isPayable);
  const normCompleted = isCompletedOverride === null || isCompletedOverride === undefined ? null : Boolean(isCompletedOverride);
  const normNote = String(note || "").trim().slice(0, 1000);

  if (normDuration === null && normRate === null && normCustomAmount === null
    && normPayable === null && normCompleted === null && !normNote) {
    await db.query(
      "DELETE FROM teacher_session_salary_overrides WHERE teacher_id = $1 AND session_id = $2",
      [tId, sId],
    );
    return { teacherId: tId, sessionId: sId, reset: true };
  }

  const res = await db.query(
    `INSERT INTO teacher_session_salary_overrides (
       teacher_id, session_id, duration_hours, hourly_rate_override, custom_amount,
       is_payable, is_completed_override, note, source_system, updated_by, updated_at
     )
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
     ON CONFLICT (teacher_id, session_id) DO UPDATE SET
       duration_hours = EXCLUDED.duration_hours,
       hourly_rate_override = EXCLUDED.hourly_rate_override,
       custom_amount = EXCLUDED.custom_amount,
       is_payable = EXCLUDED.is_payable,
       is_completed_override = EXCLUDED.is_completed_override,
       note = EXCLUDED.note,
       source_system = EXCLUDED.source_system,
       updated_by = EXCLUDED.updated_by,
       updated_at = NOW()
     RETURNING *`,
    [tId, sId, normDuration, normRate, normCustomAmount, normPayable, normCompleted, normNote, sourceSystem, actorId || null],
  );
  return res.rows[0];
};

/**
 * Atomically applies a full payroll edit sent from Internal Management:
 * base hourly rate, teacher salary visibility, class rate overrides,
 * per-session salary overrides (hours/rate/amount/payability/completion/note),
 * and overall settlement (bonus, deduction, notes, status/balances).
 */
export const applyManagementPayrollFullEdit = async ({
  teacherId,
  teacherHourlyRate = undefined,
  salaryVisibleToTeacher = undefined,
  classOverrides = [],
  sessionOverrides = [],
  classSettlements = [],
  settlement = null,
  actorId = null,
  db = { query: defaultQuery },
}) => {
  const tId = Number(teacherId);
  if (!Number.isFinite(tId) || tId <= 0) throw new Error("INVALID_TEACHER_ID");

  const teacherCheck = await db.query("SELECT id FROM users WHERE id = $1", [tId]);
  if (!teacherCheck.rows.length) throw new Error("TEACHER_NOT_FOUND");

  if (teacherHourlyRate !== undefined && teacherHourlyRate !== null) {
    await updateTeacherHourlyRate({
      teacherId: tId,
      hourlyRate: teacherHourlyRate,
      actorId,
      db,
    });
  }

  if (typeof salaryVisibleToTeacher === "boolean") {
    const hasVis = await hasSalaryVisibilityColumns(db);
    if (hasVis) {
      await updateTeacherSalaryVisibility({
        teacherId: tId,
        visible: salaryVisibleToTeacher,
        actorId,
        db,
      });
    }
  }

  if (Array.isArray(classOverrides)) {
    for (const clsOv of classOverrides) {
      if (!clsOv || !Number.isFinite(Number(clsOv.classId)) || Number(clsOv.classId) <= 0) continue;
      await updateTeacherClassHourlyRate({
        teacherId: tId,
        classId: Number(clsOv.classId),
        hourlyRateOverride: clsOv.hourlyRateOverride,
        actorId,
        db,
      });
    }
  }

  if (Array.isArray(sessionOverrides) && sessionOverrides.length > 0) {
    const ovTbl = await db.query("SELECT to_regclass('public.teacher_session_salary_overrides') AS tbl");
    if (ovTbl.rows[0]?.tbl) {
      for (const sOv of sessionOverrides) {
        if (!sOv || !Number.isFinite(Number(sOv.sessionId)) || Number(sOv.sessionId) <= 0) continue;
        await upsertTeacherSessionSalaryOverride({
          teacherId: tId,
          sessionId: Number(sOv.sessionId),
          durationHours: sOv.durationHours,
          hourlyRateOverride: sOv.hourlyRateOverride,
          customAmount: sOv.customAmount,
          isPayable: sOv.isPayable,
          isCompletedOverride: sOv.isCompletedOverride,
          note: sOv.note ?? "",
          reset: Boolean(sOv.reset),
          sourceSystem: "internal_management",
          actorId,
          db,
        });
      }
    }
  }

  if (Array.isArray(classSettlements) && classSettlements.length > 0) {
    for (const clsSet of classSettlements) {
      if (!clsSet || !Number.isFinite(Number(clsSet.classId)) || Number(clsSet.classId) <= 0) continue;
      await updateTeacherSalarySettlement({
        teacherId: tId,
        classId: Number(clsSet.classId),
        bonusAmount: clsSet.bonusAmount,
        deductionAmount: clsSet.deductionAmount,
        paidAmount: clsSet.paidAmount,
        advanceAppliedAmount: clsSet.advanceAppliedAmount,
        remainingAmount: clsSet.remainingAmount,
        paymentStatus: clsSet.paymentStatus || "pending",
        notes: clsSet.notes,
        paidAt: clsSet.paidAt,
        sourceSystem: "internal_management",
        sourceUpdatedAt: clsSet.sourceUpdatedAt || new Date().toISOString(),
        actorId,
        db,
      });
    }
  }

  if (settlement && typeof settlement === "object") {
    await updateTeacherSalarySettlement({
      teacherId: tId,
      classId: settlement.classId ?? settlement.classLmsId ?? null,
      period: settlement.period || "all",
      bonusAmount: settlement.bonusAmount,
      deductionAmount: settlement.deductionAmount,
      paidAmount: settlement.paidAmount,
      advanceAppliedAmount: settlement.advanceAppliedAmount,
      remainingAmount: settlement.remainingAmount,
      paymentStatus: settlement.paymentStatus || "pending",
      notes: settlement.notes,
      paidAt: settlement.paidAt,
      sourceSystem: "internal_management",
      sourceUpdatedAt: settlement.sourceUpdatedAt || new Date().toISOString(),
      actorId,
      db,
    });
  }

  return getTeacherSalaryDetail(tId, db);
};
