import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import {
  computePayrollEligibility,
  evaluateTeacherCheckInPolicy,
  evaluateTeacherCheckOutPolicy,
  adminOverrideSessionAttendance,
  pickRecommendedSmartAttendanceAction,
  recordTeacherFaceVerificationEvent,
  listAdminFaceVerificationEvents,
  getAdminAwsAttendanceCostReport,
} from "./teacherFaceAttendance.service.js";
import {
  createActiveChallengeToken,
  estimateAwsVerificationCostUsd,
  evaluateActiveChallengePair,
  getAwsRekognitionConfig,
  getAwsRekognitionPricing,
  mapAwsRekognitionError,
  verifyActiveChallengeToken,
} from "./awsRekognition.service.js";
import {
  getAllTeachersSalaryOverview,
  getTeacherSalaryDetail,
  isFaceAttendanceRequiredForSession,
} from "./salary.service.js";

test("evaluateTeacherCheckInPolicy allows real-time check-in anytime (before, during, or after scheduled window) while tracking late/early minutes", () => {
  const startTime = "2026-11-22T10:00:00.000Z";
  const endTime = "2026-11-22T12:00:00.000Z";

  // 2 hours early -> ALLOWED with real-time earlyCheckInMinutes = 120
  const veryEarly = evaluateTeacherCheckInPolicy({
    startTime,
    endTime,
    status: "scheduled",
    now: "2026-11-22T08:00:00.000Z",
  });
  assert.equal(veryEarly.canCheckIn, true);
  assert.equal(veryEarly.isLate, false);
  assert.equal(veryEarly.earlyCheckInMinutes, 120);

  // 10 minutes after start -> allowed & on_time
  const graceOk = evaluateTeacherCheckInPolicy({
    startTime,
    endTime,
    status: "scheduled",
    now: "2026-11-22T10:10:00.000Z",
  });
  assert.equal(graceOk.canCheckIn, true);
  assert.equal(graceOk.isLate, false);

  // 15 minutes after start -> allowed, marked late with 15 minutes
  const lateOk = evaluateTeacherCheckInPolicy({
    startTime,
    endTime,
    status: "scheduled",
    now: "2026-11-22T10:15:00.000Z",
  });
  assert.equal(lateOk.canCheckIn, true);
  assert.equal(lateOk.isLate, true);
  assert.equal(lateOk.lateMinutes, 15);

  // After end_time (rescheduled/real-time teaching) -> STILL ALLOWED with real lateMinutes
  const afterEnd = evaluateTeacherCheckInPolicy({
    startTime,
    endTime,
    status: "scheduled",
    now: "2026-11-22T12:30:00.000Z",
  });
  assert.equal(afterEnd.canCheckIn, true);
  assert.equal(afterEnd.isLate, true);
  assert.equal(afterEnd.lateMinutes, 150);

  // Cancelled session -> still blocked
  assert.equal(
    evaluateTeacherCheckInPolicy({
      startTime,
      endTime,
      status: "cancelled",
      now: "2026-11-22T10:00:00.000Z",
    }).canCheckIn,
    false,
  );
});

test("evaluateTeacherCheckOutPolicy requires check-in first and flags early leave beyond 10 minutes", () => {
  const startTime = "2026-11-22T10:00:00.000Z";
  const endTime = "2026-11-22T12:00:00.000Z";

  // No check-in yet -> blocked
  assert.equal(
    evaluateTeacherCheckOutPolicy({
      startTime,
      endTime,
      status: "live",
      now: "2026-11-22T11:55:00.000Z",
      existingAttendance: null,
    }).canCheckOut,
    false,
  );

  // Checked in, leaving 20 minutes early -> allowed, flagged early_leave
  const earlyOut = evaluateTeacherCheckOutPolicy({
    startTime,
    endTime,
    status: "live",
    now: "2026-11-22T11:40:00.000Z",
    existingAttendance: { check_in_at: "2026-11-22T09:55:00.000Z", check_in_status: "on_time" },
  });
  assert.equal(earlyOut.canCheckOut, true);
  assert.equal(earlyOut.isEarlyLeave, true);
  assert.equal(earlyOut.earlyLeaveMinutes, 20);

  // Checked in, leaving 5 minutes before end -> on_time
  const normalOut = evaluateTeacherCheckOutPolicy({
    startTime,
    endTime,
    status: "live",
    now: "2026-11-22T11:55:00.000Z",
    existingAttendance: { check_in_at: "2026-11-22T09:55:00.000Z", check_in_status: "on_time" },
  });
  assert.equal(normalOut.canCheckOut, true);
  assert.equal(normalOut.isEarlyLeave, false);
});

test("computePayrollEligibility enforces Cách 1 (check-in + check-out or admin override)", () => {
  // Only check-in -> not eligible yet
  assert.equal(
    computePayrollEligibility({
      check_in_at: "2026-11-22T09:55:00.000Z",
      check_in_status: "on_time",
      check_out_at: null,
      check_out_status: null,
    }),
    false,
  );

  // Late check-in + early check-out -> still eligible under Cách 1 (full duration, admin sees minutes)
  assert.equal(
    computePayrollEligibility({
      check_in_at: "2026-11-22T10:15:00.000Z",
      check_in_status: "late",
      check_out_at: "2026-11-22T11:45:00.000Z",
      check_out_status: "early_leave",
    }),
    true,
  );

  // Manual review pending -> not eligible until admin approves
  assert.equal(
    computePayrollEligibility({
      check_in_at: "2026-11-22T09:55:00.000Z",
      check_in_status: "manual_review",
      check_out_at: "2026-11-22T12:00:00.000Z",
      check_out_status: "on_time",
    }),
    false,
  );

  // Admin approved overrides missing/manual check-in
  assert.equal(
    computePayrollEligibility({
      admin_override_status: "approved",
    }),
    true,
  );

  // Admin rejected overrides even valid check-in + check-out
  assert.equal(
    computePayrollEligibility({
      check_in_at: "2026-11-22T09:55:00.000Z",
      check_in_status: "on_time",
      check_out_at: "2026-11-22T12:00:00.000Z",
      check_out_status: "on_time",
      admin_override_status: "rejected",
    }),
    false,
  );
});

test("Cách 1 salary integration counts historical sessions, holds missing check-out post-enrollment, and unlocks on admin override", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());

  await db.exec(`
    CREATE TABLE users (
      id BIGSERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      email TEXT,
      avatar_url TEXT,
      role TEXT NOT NULL,
      hourly_rate NUMERIC(12,2) DEFAULT 0,
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE student_profiles (
      user_id BIGINT PRIMARY KEY,
      full_name TEXT
    );
    CREATE TABLE courses (
      id BIGSERIAL PRIMARY KEY,
      title TEXT,
      name TEXT
    );
    CREATE TABLE live_classes (
      id BIGSERIAL PRIMARY KEY,
      course_id BIGINT,
      instructor_id BIGINT,
      title TEXT NOT NULL,
      status TEXT DEFAULT 'active',
      hourly_rate_override NUMERIC(12,2),
      created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE class_teachers (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL,
      teacher_id BIGINT NOT NULL,
      teaching_role TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      hourly_rate_override NUMERIC(12,2)
    );
    CREATE TABLE class_sessions (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL,
      title TEXT NOT NULL,
      start_time TIMESTAMPTZ NOT NULL,
      end_time TIMESTAMPTZ NOT NULL,
      status TEXT NOT NULL DEFAULT 'scheduled',
      duration_hours NUMERIC(4,2),
      is_payable BOOLEAN NOT NULL DEFAULT TRUE
    );
    CREATE TABLE teacher_salary_settlements (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL,
      period TEXT NOT NULL DEFAULT 'all',
      bonus_amount NUMERIC(12,2) DEFAULT 0,
      deduction_amount NUMERIC(12,2) DEFAULT 0,
      payment_status TEXT DEFAULT 'pending',
      notes TEXT,
      paid_at TIMESTAMPTZ,
      settled_by BIGINT,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE teacher_face_enrollments (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL UNIQUE,
      status TEXT NOT NULL,
      r2_key TEXT NOT NULL,
      mime_type TEXT DEFAULT 'image/jpeg',
      consent_accepted_at TIMESTAMPTZ DEFAULT NOW(),
      liveness_confidence NUMERIC(5,2),
      submitted_at TIMESTAMPTZ DEFAULT NOW(),
      reviewed_by BIGINT,
      reviewed_at TIMESTAMPTZ,
      review_note TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE teacher_session_attendance (
      id BIGSERIAL PRIMARY KEY,
      session_id BIGINT NOT NULL,
      teacher_id BIGINT NOT NULL,
      check_in_at TIMESTAMPTZ,
      check_in_status TEXT,
      late_minutes INTEGER NOT NULL DEFAULT 0,
      check_in_liveness_session_id TEXT,
      check_in_liveness_score NUMERIC(5,2),
      check_in_face_similarity NUMERIC(5,2),
      check_in_r2_key TEXT,
      check_in_provider TEXT,
      check_in_ip TEXT,
      check_in_user_agent TEXT,
      check_out_at TIMESTAMPTZ,
      check_out_status TEXT,
      early_leave_minutes INTEGER NOT NULL DEFAULT 0,
      check_out_liveness_session_id TEXT,
      check_out_liveness_score NUMERIC(5,2),
      check_out_face_similarity NUMERIC(5,2),
      check_out_r2_key TEXT,
      check_out_provider TEXT,
      check_out_ip TEXT,
      check_out_user_agent TEXT,
      payroll_eligible BOOLEAN NOT NULL DEFAULT FALSE,
      admin_override_status TEXT,
      admin_override_by BIGINT,
      admin_override_at TIMESTAMPTZ,
      admin_override_note TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (session_id, teacher_id)
    );
  `);

  await db.query("INSERT INTO users (id, username, email, role, hourly_rate) VALUES (10, 'gv1', 'gv1@moly.vn', 'creator', 200000)");
  await db.query("INSERT INTO users (id, username, email, role, hourly_rate) VALUES (1, 'admin', 'admin@moly.vn', 'admin', 0)");
  await db.query("INSERT INTO courses (id, title) VALUES (1, 'HSK 4')");
  await db.query("INSERT INTO live_classes (id, course_id, instructor_id, title) VALUES (100, 1, 10, 'HSK4-A')");

  // Teacher approved face enrollment on Nov 10
  await db.query(
    "INSERT INTO teacher_face_enrollments (teacher_id, status, r2_key, reviewed_by, reviewed_at) VALUES (10, 'approved', 'local://teacher-face/enrollments/10/ref.jpg', 1, '2026-11-10T00:00:00.000Z')",
  );

  // Session 1: Historical (Nov 5, before enrollment approval) -> should still be paid!
  await db.query(
    "INSERT INTO class_sessions (id, live_class_id, title, start_time, end_time, status) VALUES (1001, 100, 'Buổi 1 (Cũ)', '2026-11-05T10:00:00.000Z', '2026-11-05T12:00:00.000Z', 'ended')",
  );
  // Session 2: Post-enrollment (Nov 12), has BOTH check-in (late 15m) + check-out -> PAID (full 2h)
  await db.query(
    "INSERT INTO class_sessions (id, live_class_id, title, start_time, end_time, status) VALUES (1002, 100, 'Buổi 2 (Đủ ra vào)', '2026-11-12T10:00:00.000Z', '2026-11-12T12:00:00.000Z', 'ended')",
  );
  await db.query(
    `INSERT INTO teacher_session_attendance (session_id, teacher_id, check_in_at, check_in_status, late_minutes, check_out_at, check_out_status, payroll_eligible)
     VALUES (1002, 10, '2026-11-12T10:15:00.000Z', 'late', 15, '2026-11-12T12:00:00.000Z', 'on_time', TRUE)`,
  );
  // Session 3: Post-enrollment (Nov 15), ONLY check-in (missing check-out) -> PENDING, NOT PAID YET
  await db.query(
    "INSERT INTO class_sessions (id, live_class_id, title, start_time, end_time, status) VALUES (1003, 100, 'Buổi 3 (Thiếu Ra)', '2026-11-15T10:00:00.000Z', '2026-11-15T12:00:00.000Z', 'ended')",
  );
  await db.query(
    `INSERT INTO teacher_session_attendance (session_id, teacher_id, check_in_at, check_in_status, payroll_eligible)
     VALUES (1003, 10, '2026-11-15T09:50:00.000Z', 'on_time', FALSE)`,
  );

  assert.equal(
    isFaceAttendanceRequiredForSession({
      sessionStartTime: "2026-11-05T10:00:00.000Z",
      enrollment: { status: "approved", reviewed_at: "2026-11-10T00:00:00.000Z" },
    }),
    false,
  );

  const detail = await getTeacherSalaryDetail(10, db);
  assert.equal(detail.summary.completedSessions, 2); // Session 1 + Session 2
  assert.equal(detail.summary.attendancePendingSessions, 1); // Session 3
  assert.equal(detail.summary.lateSessionsCount, 1);
  assert.equal(detail.summary.accruedSalary, 800000); // 4h * 200,000

  const overview = await getAllTeachersSalaryOverview(db);
  const gv1 = overview.teachers.find((item) => Number(item.id) === 10);
  assert.equal(gv1.completedSessions, 2);
  assert.equal(gv1.attendancePendingSessions, 1);
  assert.equal(gv1.faceEnrollmentStatus, "approved");

  // Admin approves Session 3 manually -> now all 3 sessions count!
  await adminOverrideSessionAttendance({
    sessionId: 1003,
    teacherId: 10,
    decision: "approved",
    note: "GV quên chấm công ra, đã xác nhận dạy đủ",
    adminId: 1,
    db,
  });

  const detailAfter = await getTeacherSalaryDetail(10, db);
  assert.equal(detailAfter.summary.completedSessions, 3);
  assert.equal(detailAfter.summary.attendancePendingSessions, 0);
  assert.equal(detailAfter.summary.accruedSalary, 1200000);
});

test("pickRecommendedSmartAttendanceAction prioritizes active check-out, then open check-in, then upcoming", () => {
  const now = "2026-11-22T10:00:00.000Z";
  const s1 = {
    id: 1,
    startTime: "2026-11-22T08:00:00.000Z",
    endTime: "2026-11-22T10:00:00.000Z",
    attendance: { checkInAt: "2026-11-22T07:55:00.000Z", checkOutAt: null },
    policies: { checkIn: { canCheckIn: false }, checkOut: { canCheckOut: true } },
  };
  const s2 = {
    id: 2,
    startTime: "2026-11-22T10:15:00.000Z",
    endTime: "2026-11-22T12:15:00.000Z",
    attendance: null,
    policies: { checkIn: { canCheckIn: true }, checkOut: { canCheckOut: false } },
  };
  const s3 = {
    id: 3,
    startTime: "2026-11-22T14:00:00.000Z",
    endTime: "2026-11-22T16:00:00.000Z",
    attendance: null,
    policies: { checkIn: { canCheckIn: false, opensAt: "2026-11-22T13:30:00.000Z" }, checkOut: { canCheckOut: false } },
  };

  // Both s1 (ready check_out) and s2 (ready check_in) -> picks s1 check_out first
  const pick1 = pickRecommendedSmartAttendanceAction([s1, s2, s3], now);
  assert.equal(pick1.actionType, "check_out");
  assert.equal(pick1.session.id, 1);

  // Only s2 (ready check_in) and s3 (upcoming) -> picks s2 check_in
  const pick2 = pickRecommendedSmartAttendanceAction([s2, s3], now);
  assert.equal(pick2.actionType, "check_in");
  assert.equal(pick2.session.id, 2);

  // Only s3 (upcoming) -> picks s3 upcoming
  const pick3 = pickRecommendedSmartAttendanceAction([s3], now);
  assert.equal(pick3.actionType, "upcoming");
  assert.equal(pick3.readyNow, false);
  assert.equal(pick3.session.id, 3);

  // Empty -> no_sessions_today
  assert.equal(pickRecommendedSmartAttendanceAction([], now).actionType, "no_sessions_today");
});

test("AWS Rekognition active_challenge mode selects automatically for ap-southeast-2 and validates gesture delta + signed tokens", () => {
  const cfg = getAwsRekognitionConfig({
    AWS_REKOGNITION_REGION: "ap-southeast-2",
    AWS_ACCESS_KEY_ID: "AKIA_TEST",
    AWS_SECRET_ACCESS_KEY: "SECRET_TEST",
    AWS_LIVENESS_ROLE_ARN: "arn:aws:iam::123:role/Test",
  });
  assert.equal(cfg.configured, true);
  assert.equal(cfg.mode, "active_challenge");

  const token = createActiveChallengeToken(
    { teacherId: 7, sessionId: 99, type: "check_in", challengeCode: "turn_left" },
    { JWT_SECRET: "test-secret-key-32-chars-minimum!!" },
  );
  const decoded = verifyActiveChallengeToken(
    { token, teacherId: 7, sessionId: 99, type: "check_in" },
    { JWT_SECRET: "test-secret-key-32-chars-minimum!!" },
  );
  assert.equal(decoded.c, "turn_left");

  // Smile challenge passes when smiling confidently
  assert.equal(
    evaluateActiveChallengePair({
      challengeCode: "smile",
      straightFace: { Pose: { Yaw: 1 }, Smile: { Value: false, Confidence: 95 } },
      challengeFace: { Pose: { Yaw: 2 }, Smile: { Value: true, Confidence: 92 } },
    }).passed,
    true,
  );

  // Turn challenge requires >= 10 deg yaw change
  assert.equal(
    evaluateActiveChallengePair({
      challengeCode: "turn_left",
      straightFace: { Pose: { Yaw: 2 } },
      challengeFace: { Pose: { Yaw: 5 } },
    }).passed,
    false,
  );
  assert.equal(
    evaluateActiveChallengePair({
      challengeCode: "turn_left",
      straightFace: { Pose: { Yaw: 2 } },
      challengeFace: { Pose: { Yaw: -18 } },
    }).passed,
    true,
  );
});

test("AWS Rekognition streaming_liveness selects in supported regions with IAM role and maps AWS SDK errors cleanly", () => {
  const streamingCfg = getAwsRekognitionConfig({
    AWS_REKOGNITION_REGION: "ap-northeast-1",
    AWS_ACCESS_KEY_ID: "AKIA_TEST",
    AWS_SECRET_ACCESS_KEY: "SECRET_TEST",
    AWS_LIVENESS_ROLE_ARN: "arn:aws:iam::123:role/MolyLivenessClientRole",
  });
  assert.equal(streamingCfg.configured, true);
  assert.equal(streamingCfg.supportsStreamingLiveness, true);
  assert.equal(streamingCfg.mode, "streaming_liveness");

  const invalidParam = mapAwsRekognitionError(
    Object.assign(new Error("Request has invalid parameters"), { name: "InvalidParameterException" }),
    { region: "ap-southeast-2" },
  );
  assert.equal(invalidParam.status, 422);
  assert.equal(invalidParam.code, "NO_FACE_IN_COMPARE_IMAGE");

  const scpDenied = mapAwsRekognitionError(
    Object.assign(new Error("explicit deny in a service control policy"), { name: "AccessDeniedException" }),
    { region: "ap-northeast-1" },
  );
  assert.equal(scpDenied.status, 503);
  assert.equal(scpDenied.code, "AWS_ACCESS_DENIED");
  assert.match(scpDenied.message, /ap-northeast-1/);
});

test("Admin Test scans and real Face ID / WebAuthn events are logged and metered accurately for ap-northeast-1 AWS costs", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());

  const pricing = getAwsRekognitionPricing("ap-northeast-1");
  assert.equal(pricing.livenessPerCheckUsd, 0.0195);
  assert.equal(pricing.compareFacesPerCallUsd, 0.0013);
  assert.equal(pricing.perScanAwsUsd, 0.0208);
  assert.equal(pricing.perSessionAwsUsd, 0.0416);
  assert.equal(
    estimateAwsVerificationCostUsd({ region: "ap-northeast-1", livenessChecks: 1, compareFacesCalls: 1 }),
    0.0208,
  );

  await db.exec(`
    CREATE TABLE users (id BIGSERIAL PRIMARY KEY, username TEXT NOT NULL);
    CREATE TABLE student_profiles (user_id BIGINT PRIMARY KEY, full_name TEXT);
    CREATE TABLE live_classes (id BIGSERIAL PRIMARY KEY, title TEXT NOT NULL);
    CREATE TABLE class_sessions (id BIGSERIAL PRIMARY KEY, live_class_id BIGINT, title TEXT, start_time TIMESTAMPTZ);
    CREATE TABLE teacher_session_attendance (
      id BIGSERIAL PRIMARY KEY,
      session_id BIGINT,
      teacher_id BIGINT,
      check_in_at TIMESTAMPTZ,
      check_in_provider TEXT,
      check_in_liveness_session_id TEXT,
      check_out_at TIMESTAMPTZ,
      check_out_provider TEXT,
      check_out_liveness_session_id TEXT
    );
    CREATE TABLE teacher_face_verification_events (
      id BIGSERIAL PRIMARY KEY,
      event_type VARCHAR(30) NOT NULL,
      is_test BOOLEAN NOT NULL DEFAULT FALSE,
      actor_user_id BIGINT,
      target_teacher_id BIGINT,
      session_id BIGINT,
      provider VARCHAR(40) NOT NULL,
      aws_region VARCHAR(40),
      liveness_session_id VARCHAR(160),
      passed BOOLEAN NOT NULL DEFAULT FALSE,
      liveness_passed BOOLEAN,
      liveness_confidence NUMERIC(5,2),
      face_matched BOOLEAN,
      face_similarity NUMERIC(5,2),
      reason TEXT NOT NULL DEFAULT '',
      latency_ms INT,
      photo_r2_key TEXT,
      aws_liveness_checks INT NOT NULL DEFAULT 0,
      aws_compare_faces_calls INT NOT NULL DEFAULT 0,
      aws_detect_faces_calls INT NOT NULL DEFAULT 0,
      estimated_cost_usd NUMERIC(10,6) NOT NULL DEFAULT 0,
      ip_address VARCHAR(80),
      user_agent TEXT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  await db.query("INSERT INTO users (id, username) VALUES (1, 'admin'), (2, 'ducanhle28072003')");
  await db.query("INSERT INTO student_profiles (user_id, full_name) VALUES (1, 'Admin'), (2, 'Lê Đức Anh')");

  // 1. Admin test scan (logged with is_test = TRUE, costs $0.0208 in Tokyo)
  const testEv = await recordTeacherFaceVerificationEvent({
    eventType: "admin_test",
    isTest: true,
    actorUserId: 1,
    targetTeacherId: 2,
    provider: "aws_streaming_liveness",
    awsRegion: "ap-northeast-1",
    livenessSessionId: "liv-test-1",
    passed: true,
    livenessPassed: true,
    livenessConfidence: 97.5,
    faceMatched: true,
    faceSimilarity: 98.2,
    reason: "Admin test đạt chuẩn",
    latencyMs: 850,
    awsLivenessChecks: 1,
    awsCompareFacesCalls: 1,
    db,
  });
  assert.ok(testEv.id > 0);
  assert.equal(testEv.estimatedCostUsd, 0.0208);

  // 2. Real check-in via device WebAuthn ($0 cost, saves $0.0208)
  await recordTeacherFaceVerificationEvent({
    eventType: "check_in",
    isTest: false,
    actorUserId: 2,
    targetTeacherId: 2,
    provider: "device_webauthn",
    awsRegion: "ap-northeast-1",
    livenessSessionId: "webauthn:9",
    passed: true,
    livenessPassed: true,
    livenessConfidence: 100,
    faceMatched: true,
    faceSimilarity: 100,
    db,
  });

  const testOnly = await listAdminFaceVerificationEvents({ scope: "test_only", includePhotoUrls: false }, db);
  assert.equal(testOnly.events.length, 1);
  assert.equal(testOnly.events[0].isTest, true);
  assert.equal(testOnly.events[0].targetTeacherName, "Lê Đức Anh");
  assert.equal(testOnly.summary.adminTestCount, 1);

  const costReport = await getAdminAwsAttendanceCostReport({}, db);
  assert.equal(costReport.summary.adminTestEvents, 1);
  assert.equal(costReport.summary.realCheckEvents, 1);
  assert.equal(costReport.summary.webauthnFreeEvents, 1);
  assert.equal(costReport.summary.livenessChecks, 1);
  assert.equal(costReport.summary.compareFacesCalls, 1);
  assert.equal(costReport.summary.totalCostUsd, 0.0208);
  assert.equal(costReport.summary.adminTestCostUsd, 0.0208);
  assert.ok(costReport.summary.savedByWebAuthnUsd > 0);
});

test("evaluateTeacherCheckOutPolicy allows flexible real-time check-out before start, short duration, or hours after end", () => {
  const startTime = "2026-11-22T10:00:00.000Z";
  const endTime = "2026-11-22T12:00:00.000Z";

  // Taught early (07:30 -> 09:30, before scheduled 10:00 start) -> ALLOWED with exact 120 real minutes
  const preStart = evaluateTeacherCheckOutPolicy({
    startTime,
    endTime,
    status: "scheduled",
    now: "2026-11-22T09:30:00.000Z",
    existingAttendance: { check_in_at: "2026-11-22T07:30:00.000Z", check_in_status: "on_time" },
  });
  assert.equal(preStart.canCheckOut, true);
  assert.equal(preStart.actualMinutes, 120);
  assert.equal(preStart.requiresManualReview, false);

  // Short actual duration (3 minutes) -> STILL ALLOWED with exact actualMinutes = 3
  const shortOut = evaluateTeacherCheckOutPolicy({
    startTime,
    endTime,
    status: "live",
    now: "2026-11-22T10:03:00.000Z",
    existingAttendance: { check_in_at: "2026-11-22T10:00:00.000Z", check_in_status: "on_time" },
  });
  assert.equal(shortOut.canCheckOut, true);
  assert.equal(shortOut.actualMinutes, 3);
  assert.equal(shortOut.requiresManualReview, false);

  // Checked out 4 hours after scheduled end -> STILL ALLOWED with exact overtimeMinutes = 240
  const lateOut = evaluateTeacherCheckOutPolicy({
    startTime,
    endTime,
    status: "ended",
    now: "2026-11-22T16:00:00.000Z",
    existingAttendance: { check_in_at: "2026-11-22T10:00:00.000Z", check_in_status: "on_time" },
  });
  assert.equal(lateOut.canCheckOut, true);
  assert.equal(lateOut.actualMinutes, 360);
  assert.equal(lateOut.overtimeMinutes, 240);
  assert.equal(lateOut.requiresManualReview, false);

  // Check-out timestamp earlier than check-in timestamp -> blocked (clock integrity)
  const inverted = evaluateTeacherCheckOutPolicy({
    startTime,
    endTime,
    status: "live",
    now: "2026-11-22T09:50:00.000Z",
    existingAttendance: { check_in_at: "2026-11-22T10:00:00.000Z", check_in_status: "on_time" },
  });
  assert.equal(inverted.canCheckOut, false);
});

test("isFaceAttendanceRequiredForSession preserves first_approved_at even after unlock or re-approval", () => {
  // Unlocked for re-capture after earlier approval -> still enforced for sessions after first_approved_at
  assert.equal(
    isFaceAttendanceRequiredForSession({
      sessionStartTime: "2026-11-20T10:00:00.000Z",
      enrollment: {
        status: "unlocked",
        first_approved_at: "2026-11-10T00:00:00.000Z",
        reviewed_at: "2026-11-25T00:00:00.000Z",
      },
    }),
    true,
  );
  // Re-approved later -> sessions between first_approved_at and new reviewed_at STILL require face attendance
  assert.equal(
    isFaceAttendanceRequiredForSession({
      sessionStartTime: "2026-11-20T10:00:00.000Z",
      enrollment: {
        status: "approved",
        first_approved_at: "2026-11-10T00:00:00.000Z",
        reviewed_at: "2026-11-25T00:00:00.000Z",
      },
    }),
    true,
  );
});
