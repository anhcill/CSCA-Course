import test from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import {
  applyManagementPayrollFullEdit,
  calculateSessionDurationHours,
  getAllTeachersSalaryOverview,
  getManagementPayrollReport,
  getTeacherAttendancePayrollExportData,
  getTeacherSalaryDetail,
  isSessionCompleted,
  updateTeacherHourlyRate,
  updateTeacherClassHourlyRate,
  updateSessionSalaryParameters,
  updateTeacherSalarySettlement,
} from "./salary.service.js";
import { makeMultiSheetXlsx } from "./spreadsheetExport.service.js";

test("management payroll report exposes source mappings and does not duplicate settlement adjustments", async () => {
  const db = {
    query: async () => ({ rows: [{
      teacher_id: 7,
      management_staff_source_id: "staff-7",
      management_teacher_source_id: null,
      teacher_name: "Teacher Seven",
      teacher_username: "teacher7",
      teacher_hourly_rate: "200000",
      teaching_role: "lead",
      class_id: 11,
      class_source_id: "class-11",
      class_source_updated_at: "2026-10-01T00:00:00.000Z",
      class_title: "CSCA Live",
      course_source_id: "course-1",
      course_title: "CSCA",
      course_name: null,
      course_source_updated_at: null,
      class_rate_override: null,
      teacher_class_rate_override: "250000",
      session_id: 101,
      session_source_id: "session-101",
      session_title: "Session 1",
      start_time: "2026-10-10T08:00:00.000Z",
      end_time: "2026-10-10T10:00:00.000Z",
      status: "ended",
      duration_hours: null,
      session_source_updated_at: "2026-10-10T10:00:00.000Z",
      teacher_updated_at: null,
      bonus_amount: "10000",
      deduction_amount: "5000",
      payment_status: "pending",
      paid_at: null,
      settlement_updated_at: "2026-10-11T00:00:00.000Z",
    }, {
      teacher_id: 7,
      management_staff_source_id: "staff-7",
      management_teacher_source_id: null,
      teacher_name: "Teacher Seven",
      teacher_username: "teacher7",
      teacher_hourly_rate: "200000",
      teaching_role: "lead",
      class_id: 11,
      class_source_id: "class-11",
      class_source_updated_at: null,
      class_title: "CSCA Live",
      course_source_id: "course-1",
      course_title: "CSCA",
      course_name: null,
      course_source_updated_at: null,
      class_rate_override: null,
      teacher_class_rate_override: "250000",
      session_id: 102,
      session_source_id: "session-102",
      session_title: "Session 2",
      start_time: "2099-10-17T08:00:00.000Z",
      end_time: "2099-10-17T10:00:00.000Z",
      status: "scheduled",
      duration_hours: null,
      session_source_updated_at: null,
      teacher_updated_at: null,
      bonus_amount: "10000",
      deduction_amount: "5000",
      payment_status: "pending",
      paid_at: null,
      settlement_updated_at: "2026-10-11T00:00:00.000Z",
    }] }),
  };

  const report = await getManagementPayrollReport({ from: "2026-10-01T00:00:00.000Z", to: "2026-11-01T00:00:00.000Z" }, db);
  assert.equal(report.sourceSystem, "CSCA_COURSE");
  assert.equal(report.items[0].effectiveHourlyRate, 250000);
  assert.equal(report.items[0].accruedAmount, 500000);
  assert.equal(report.items[1].accruedAmount, 0);
  assert.equal(report.totals.accruedAmount, 500000);
  assert.equal(report.totals.projectedAmount, 1000000);
  assert.equal(report.totals.classCostAmount, 500000);
  assert.equal(report.totals.projectedClassCostAmount, 1000000);
  assert.equal(report.totals.netAccruedAmountScope, "teacher");
  assert.equal(report.totals.bonusAmount, 10000);
  assert.equal(report.totals.deductionAmount, 5000);
  assert.equal(report.totals.netAccruedAmount, 505000);
  assert.equal(report.teacherSummaries[0].netAccruedAmount, 505000);
  assert.equal(report.classSummaries.length, 1);
  assert.equal(report.classSummaries[0].costAmount, 500000);
  assert.equal(report.classSummaries[0].projectedCostAmount, 1000000);
  assert.equal(report.classSummaries[0].settlementAdjustmentApplied, false);
  assert.equal(report.items[0].sourceMappingComplete, false);
});

test("calculateSessionDurationHours calculates exact hours based on start and end time", () => {
  const start = new Date("2026-10-15T08:00:00.000Z");
  const end = new Date("2026-10-15T10:00:00.000Z");
  const hours = calculateSessionDurationHours(start, end);
  assert.equal(hours, 2.0);

  // 1.5 hours test
  const end930 = new Date("2026-10-15T09:30:00.000Z");
  assert.equal(calculateSessionDurationHours(start, end930), 1.5);

  // Fallback to default 2.0 if missing
  assert.equal(calculateSessionDurationHours(null, null), 2.0);
  assert.equal(calculateSessionDurationHours(end, start), 2.0);
});

test("isSessionCompleted checks status and end_time correctly", () => {
  // Session with ended status is completed
  assert.equal(isSessionCompleted({ status: "ended", end_time: new Date("2099-01-01") }), true);

  // Past session is completed even if status not updated
  assert.equal(isSessionCompleted({ status: "scheduled", end_time: new Date("2020-01-01") }), true);

  // Future scheduled session is not completed
  assert.equal(isSessionCompleted({ status: "scheduled", end_time: new Date("2099-01-01") }), false);

  // Explicit non-payable policy always wins, even for ended sessions.
  assert.equal(isSessionCompleted({ status: "ended", is_payable: false }), false);
});

test("salary formula: 20 sessions, 2 taught sessions calculation verification", () => {
  const hourlyRate = 250000; // 250.000 đ/h
  const sessionHours = 2.0;
  const totalSessions = 20;
  const completedSessions = 2;

  const sessionFee = sessionHours * hourlyRate; // 500.000 đ / buổi
  assert.equal(sessionFee, 500000);

  const accruedSalary = completedSessions * sessionFee; // 2 * 500.000 = 1.000.000 đ
  assert.equal(accruedSalary, 1000000);

  const projectedSalary = totalSessions * sessionFee; // 20 * 500.000 = 10.000.000 đ
  assert.equal(projectedSalary, 10000000);

  const progressPct = Math.round((completedSessions / totalSessions) * 100);
  assert.equal(progressPct, 10);
});

test("salary counts lead/co-teacher work, preserves legacy instructors, and reflects session edits", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE users (
      id BIGSERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      email TEXT NOT NULL,
      avatar_url TEXT,
      role TEXT NOT NULL,
      hourly_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE student_profiles (user_id BIGINT PRIMARY KEY, full_name TEXT);
    CREATE TABLE courses (id BIGSERIAL PRIMARY KEY, name TEXT, title TEXT);
    CREATE TABLE live_classes (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      course_id BIGINT,
      instructor_id BIGINT,
      status TEXT NOT NULL DEFAULT 'active',
      hourly_rate_override NUMERIC(12,2),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE class_teachers (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL,
      teacher_id BIGINT NOT NULL,
      teaching_role TEXT NOT NULL,
      status TEXT NOT NULL,
      hourly_rate_override NUMERIC(12,2),
      UNIQUE (live_class_id, teacher_id)
    );
    CREATE TABLE class_sessions (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL,
      title TEXT NOT NULL,
      start_time TIMESTAMPTZ NOT NULL,
      end_time TIMESTAMPTZ NOT NULL,
      status TEXT NOT NULL,
      is_payable BOOLEAN NOT NULL DEFAULT TRUE
    );
  `);

  const teacher = (await db.query(
    "INSERT INTO users(username,email,role,hourly_rate) VALUES ('teacher','teacher@example.test','creator',100000) RETURNING id",
  )).rows[0];
  const course = (await db.query(
    "INSERT INTO courses(name,title) VALUES ('CSCA','CSCA') RETURNING id",
  )).rows[0];

  const insertClass = async (title, instructorId = null) => (await db.query(
    "INSERT INTO live_classes(title,course_id,instructor_id) VALUES ($1,$2,$3) RETURNING id",
    [title, course.id, instructorId],
  )).rows[0];
  const coTeacherClass = await insertClass("Co-teacher class");
  const assistantClass = await insertClass("Assistant class", teacher.id);
  const legacyClass = await insertClass("Legacy instructor class", teacher.id);
  const revokedClass = await insertClass("Revoked instructor class", teacher.id);

  await db.query(
    `INSERT INTO class_teachers(live_class_id,teacher_id,teaching_role,status) VALUES
       ($1,$4,'co_teacher','active'),
       ($2,$4,'assistant','active'),
       ($3,$4,'lead','revoked')`,
    [coTeacherClass.id, assistantClass.id, revokedClass.id, teacher.id],
  );
  await db.query(
    `INSERT INTO class_sessions(live_class_id,title,start_time,end_time,status) VALUES
       ($1,'Co session','2099-01-01T08:00:00Z','2099-01-01T09:00:00Z','scheduled'),
       ($2,'Assistant session','2099-01-02T08:00:00Z','2099-01-02T12:00:00Z','scheduled'),
       ($3,'Legacy session','2099-01-03T08:00:00Z','2099-01-03T10:00:00Z','scheduled'),
       ($4,'Revoked session','2099-01-04T08:00:00Z','2099-01-04T13:00:00Z','scheduled')`,
    [coTeacherClass.id, assistantClass.id, legacyClass.id, revokedClass.id],
  );

  const initialDetail = await getTeacherSalaryDetail(teacher.id, db);
  assert.equal(initialDetail.summary.totalClasses, 2);
  assert.equal(initialDetail.summary.totalSessions, 2);
  assert.equal(initialDetail.summary.totalHours, 3);
  assert.deepEqual(initialDetail.classes.map((item) => item.title).sort(), ["Co-teacher class", "Legacy instructor class"]);

  const initialOverview = await getAllTeachersSalaryOverview(db);
  const initialTeacher = initialOverview.teachers.find((item) => Number(item.id) === Number(teacher.id));
  assert.equal(initialTeacher.classesCount, 2);
  assert.equal(initialTeacher.totalSessions, 2);
  assert.equal(initialTeacher.totalHours, 3);

  await db.query(
    "UPDATE class_sessions SET end_time='2099-01-01T11:00:00Z' WHERE live_class_id=$1",
    [coTeacherClass.id],
  );
  await db.query(
    "UPDATE class_sessions SET status='cancelled' WHERE live_class_id=$1",
    [legacyClass.id],
  );

  const updatedDetail = await getTeacherSalaryDetail(teacher.id, db);
  assert.equal(updatedDetail.summary.totalClasses, 2);
  assert.equal(updatedDetail.summary.totalSessions, 1);
  assert.equal(updatedDetail.summary.totalHours, 3);

  const updatedOverview = await getAllTeachersSalaryOverview(db);
  const updatedTeacher = updatedOverview.teachers.find((item) => Number(item.id) === Number(teacher.id));
  assert.equal(updatedTeacher.classesCount, 2);
  assert.equal(updatedTeacher.totalSessions, 1);
  assert.equal(updatedTeacher.totalHours, 3);
});

test("admin can edit class override rate, session duration, and salary settlement adjustments", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE users (
      id BIGSERIAL PRIMARY KEY,
      username TEXT NOT NULL,
      email TEXT NOT NULL,
      avatar_url TEXT,
      role TEXT NOT NULL,
      hourly_rate NUMERIC(12,2) NOT NULL DEFAULT 0,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE student_profiles (user_id BIGINT PRIMARY KEY, full_name TEXT);
    CREATE TABLE courses (id BIGSERIAL PRIMARY KEY, name TEXT, title TEXT);
    CREATE TABLE live_classes (
      id BIGSERIAL PRIMARY KEY,
      title TEXT NOT NULL,
      course_id BIGINT,
      instructor_id BIGINT,
      status TEXT NOT NULL DEFAULT 'active',
      hourly_rate_override NUMERIC(12,2),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE class_teachers (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL,
      teacher_id BIGINT NOT NULL,
      teaching_role TEXT NOT NULL,
      status TEXT NOT NULL,
      hourly_rate_override NUMERIC(12,2),
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (live_class_id, teacher_id)
    );
    CREATE TABLE class_sessions (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL,
      title TEXT NOT NULL,
      start_time TIMESTAMPTZ NOT NULL,
      end_time TIMESTAMPTZ NOT NULL,
      status TEXT NOT NULL,
      duration_hours NUMERIC(4,2),
      is_payable BOOLEAN NOT NULL DEFAULT TRUE,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE teacher_salary_settlements (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL,
      period TEXT NOT NULL DEFAULT 'all',
      bonus_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
      deduction_amount NUMERIC(12,2) NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'pending',
      notes TEXT,
      paid_at TIMESTAMPTZ,
      settled_by BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (teacher_id, period)
    );
    CREATE TABLE audit_events (
      id BIGSERIAL PRIMARY KEY,
      actor_id BIGINT,
      action TEXT NOT NULL,
      entity_type TEXT NOT NULL,
      entity_id BIGINT,
      before_state JSONB,
      after_state JSONB,
      metadata JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const teacher = (await db.query(
    "INSERT INTO users(username,email,role,hourly_rate) VALUES ('teacher2','t2@example.test','creator',200000) RETURNING id",
  )).rows[0];

  const cls = (await db.query(
    "INSERT INTO live_classes(title,instructor_id) VALUES ('Lớp Nâng Cao', $1) RETURNING id",
    [teacher.id],
  )).rows[0];

  const sess = (await db.query(
    `INSERT INTO class_sessions(live_class_id,title,start_time,end_time,status)
     VALUES ($1,'Buổi 1','2026-10-01T08:00:00Z','2026-10-01T10:00:00Z','ended')
     RETURNING id`,
    [cls.id],
  )).rows[0];

  // 1. Initial salary detail: 1 session, 2.0h, rate 200,000 => accrued: 400,000
  let detail = await getTeacherSalaryDetail(teacher.id, db);
  assert.equal(detail.summary.accruedSalary, 400000);
  assert.equal(detail.summary.bonusAmount, 0);
  assert.equal(detail.summary.deductionAmount, 0);
  assert.equal(detail.summary.netAccruedSalary, 400000);
  assert.equal(detail.summary.paymentStatus, "pending");

  // 2. Admin edits class override rate to 300,000đ/h
  await updateTeacherClassHourlyRate({
    teacherId: teacher.id,
    classId: cls.id,
    hourlyRateOverride: 300000,
    actorId: 1,
    db,
  });

  detail = await getTeacherSalaryDetail(teacher.id, db);
  assert.equal(detail.classes[0].effectiveHourlyRate, 300000);
  assert.equal(detail.summary.accruedSalary, 600000); // 2h * 300,000

  // 3. Admin edits session duration to 2.5h
  await updateSessionSalaryParameters({
    sessionId: sess.id,
    durationHours: 2.5,
    actorId: 1,
    db,
  });

  detail = await getTeacherSalaryDetail(teacher.id, db);
  assert.equal(detail.summary.completedHours, 2.5);
  assert.equal(detail.summary.accruedSalary, 750000); // 2.5h * 300,000

  // 4. Admin updates settlement: bonus 100,000, deduction 50,000, paymentStatus 'paid'
  await updateTeacherSalarySettlement({
    teacherId: teacher.id,
    bonusAmount: 100000,
    deductionAmount: 50000,
    paymentStatus: "paid",
    notes: "Quyết toán lương qua VCB GD-9871",
    actorId: 1,
    db,
  });

  detail = await getTeacherSalaryDetail(teacher.id, db);
  assert.equal(detail.summary.bonusAmount, 100000);
  assert.equal(detail.summary.deductionAmount, 50000);
  assert.equal(detail.summary.netAccruedSalary, 800000); // 750k + 100k - 50k
  assert.equal(detail.summary.paymentStatus, "paid");
  assert.equal(detail.settlement.notes, "Quyết toán lương qua VCB GD-9871");

  // 5. Detailed attendance & payroll export data + 2-sheet XLSX generation
  const exportData = await getTeacherAttendancePayrollExportData(
    { teacherId: teacher.id, from: "2026-10-01", to: "2026-10-31" },
    db,
  );
  assert.equal(exportData.teacherSummaries.length, 1);
  assert.equal(exportData.sessions.length, 1);
  assert.equal(exportData.sessions[0].plannedDateVn, "01/10/2026");
  assert.equal(exportData.sessions[0].plannedDurationHours, 2.5);
  assert.equal(exportData.sessions[0].earnedAmount, 750000);
  assert.equal(exportData.grandTotals.netAccruedSalary, 800000);

  const xlsxBuf = makeMultiSheetXlsx([
    { name: "Tong hop luong GV", rows: [["GV", "Thuc linh"], ["teacher2", 800000]], highlightLastRow: true },
    { name: "Chi tiet cham cong", rows: [["Ngay", "Tien"], ["01/10/2026", 750000]], highlightLastRow: true },
  ]);
  assert.equal(Buffer.isBuffer(xlsxBuf), true);
  assert.equal(xlsxBuf.subarray(0, 2).toString("utf8"), "PK"); // Valid ZIP/XLSX signature
  assert.equal(xlsxBuf.includes("xl/worksheets/sheet2.xml"), true);
});

test("internal partial and full payouts sync debt, history, proof URL, and re-open debt on new sessions", async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE users (
      id BIGSERIAL PRIMARY KEY,
      username VARCHAR(100) NOT NULL,
      email VARCHAR(255) NOT NULL,
      avatar_url TEXT,
      role VARCHAR(50) NOT NULL DEFAULT 'creator',
      hourly_rate NUMERIC(12, 2) NOT NULL DEFAULT 0,
      salary_visible_to_teacher BOOLEAN NOT NULL DEFAULT TRUE,
      salary_visibility_updated_at TIMESTAMPTZ,
      management_staff_source_id VARCHAR(128),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE student_profiles (
      user_id BIGINT PRIMARY KEY REFERENCES users(id),
      full_name VARCHAR(255)
    );
    CREATE TABLE courses (
      id BIGSERIAL PRIMARY KEY,
      title VARCHAR(255),
      name VARCHAR(255),
      external_course_id VARCHAR(128),
      management_source_updated_at TIMESTAMPTZ
    );
    CREATE TABLE live_classes (
      id BIGSERIAL PRIMARY KEY,
      course_id BIGINT REFERENCES courses(id),
      title VARCHAR(255) NOT NULL,
      instructor_id BIGINT REFERENCES users(id),
      status VARCHAR(50) NOT NULL DEFAULT 'active',
      hourly_rate_override NUMERIC(12, 2),
      management_course_source_id VARCHAR(128),
      management_class_source_id VARCHAR(128),
      management_source_updated_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE class_teachers (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id),
      teacher_id BIGINT NOT NULL REFERENCES users(id),
      teaching_role VARCHAR(30) NOT NULL DEFAULT 'lead',
      status VARCHAR(30) NOT NULL DEFAULT 'active',
      hourly_rate_override NUMERIC(12, 2),
      management_teacher_source_id VARCHAR(128),
      UNIQUE (live_class_id, teacher_id)
    );
    CREATE TABLE class_sessions (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id),
      title VARCHAR(255) NOT NULL,
      start_time TIMESTAMPTZ NOT NULL,
      end_time TIMESTAMPTZ NOT NULL,
      status VARCHAR(50) NOT NULL DEFAULT 'ended',
      duration_hours NUMERIC(4, 2),
      is_payable BOOLEAN NOT NULL DEFAULT TRUE,
      management_session_source_id VARCHAR(128),
      management_source_updated_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE teacher_salary_settlements (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL REFERENCES users(id),
      period VARCHAR(40) NOT NULL DEFAULT 'all',
      bonus_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      deduction_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      advance_applied_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      remaining_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      payment_status VARCHAR(50) NOT NULL DEFAULT 'pending',
      notes TEXT,
      paid_at TIMESTAMPTZ,
      proof_url TEXT,
      proof_file_name VARCHAR(300),
      last_payment_reference VARCHAR(120),
      source_system VARCHAR(50),
      source_updated_at TIMESTAMPTZ,
      settled_by BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CONSTRAINT uq_teacher_salary_settlement_period UNIQUE (teacher_id, period)
    );
    CREATE TABLE teacher_salary_payments (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL REFERENCES users(id),
      external_payment_id VARCHAR(80),
      period VARCHAR(40) NOT NULL DEFAULT 'all',
      cash_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      advance_applied_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      total_settled_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      bonus_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      deduction_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      remaining_after NUMERIC(14, 2) NOT NULL DEFAULT 0,
      payment_status VARCHAR(50) NOT NULL DEFAULT 'paid',
      payment_method VARCHAR(50),
      transfer_reference VARCHAR(120),
      receipt_code VARCHAR(50),
      notes TEXT,
      proof_url TEXT,
      proof_file_name VARCHAR(300),
      paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX uq_teacher_salary_payments_external_id
      ON teacher_salary_payments (external_payment_id)
      WHERE external_payment_id IS NOT NULL;
  `);

  const teacher = (await db.query(
    `INSERT INTO users (username, email, role, hourly_rate, management_staff_source_id)
     VALUES ('gv_sync', 'gv_sync@example.com', 'creator', 250000, 'emp-sync-01') RETURNING id`,
  )).rows[0];
  const cls = (await db.query(
    `INSERT INTO live_classes (title, instructor_id) VALUES ('CSCA Sync Class', $1) RETURNING id`,
    [teacher.id],
  )).rows[0];
  await db.query(
    `INSERT INTO class_sessions (live_class_id, title, start_time, end_time, status, duration_hours)
     VALUES
       ($1, 'Buổi 1', '2026-10-05T11:00:00Z', '2026-10-05T13:00:00Z', 'ended', 2),
       ($1, 'Buổi 2', '2026-10-07T11:00:00Z', '2026-10-07T13:00:00Z', 'ended', 2)`,
    [cls.id],
  );

  // 1. Internal pushes partial payment (600k cash out of 1,100k net after +200k bonus - 100k deduction)
  await updateTeacherSalarySettlement({
    teacherId: teacher.id,
    period: "T10/2026",
    bonusAmount: 200000,
    deductionAmount: 100000,
    paidAmount: 600000,
    advanceAppliedAmount: 0,
    remainingAmount: 500000,
    paymentStatus: "partial",
    notes: "Chuyển đợt 1 T10",
    paidAt: "2026-10-20T09:00:00Z",
    proofUrl: "https://res.cloudinary.com/demo/image/upload/v1/bill1.jpg",
    proofFileName: "bill1.jpg",
    lastPaymentReference: "UNC-001",
    sourceSystem: "internal_management",
    sourceUpdatedAt: "2026-10-20T09:00:00Z",
    paymentEvent: {
      externalPaymentId: "pay-1",
      period: "T10/2026",
      cashAmount: 600000,
      advanceAppliedAmount: 0,
      totalSettledAmount: 600000,
      bonusAmount: 200000,
      deductionAmount: 100000,
      remainingAfter: 500000,
      paymentStatus: "partial",
      paymentMethod: "BankTransfer",
      transferReference: "UNC-001",
      receiptCode: "CL-20261020-001",
      notes: "Chuyển đợt 1 T10",
      proofUrl: "https://res.cloudinary.com/demo/image/upload/v1/bill1.jpg",
      proofFileName: "bill1.jpg",
      paidAt: "2026-10-20T09:00:00Z",
    },
    actorId: null,
    db,
  });

  let overview = await getAllTeachersSalaryOverview(db, {});
  assert.equal(overview.kpis.totalNetSalary, 1100000);
  assert.equal(overview.kpis.totalPaidAmount, 600000);
  assert.equal(overview.kpis.totalRemainingDebt, 500000);
  assert.equal(overview.kpis.partialCount, 1);
  assert.equal(overview.kpis.paidCount, 0);
  assert.equal(overview.teachers[0].paymentStatus, "partial");
  assert.equal(overview.teachers[0].isCleared, false);
  assert.equal(overview.teachers[0].proofUrl, "https://res.cloudinary.com/demo/image/upload/v1/bill1.jpg");

  // 2. Internal completes remaining 500k -> Course debt becomes 0 & status becomes 'paid'
  await updateTeacherSalarySettlement({
    teacherId: teacher.id,
    period: "T10/2026",
    bonusAmount: 200000,
    deductionAmount: 100000,
    paidAmount: 1100000,
    advanceAppliedAmount: 0,
    remainingAmount: 0,
    paymentStatus: "paid",
    notes: "Chuyển tất toán đợt 2",
    paidAt: "2026-10-30T10:00:00Z",
    proofUrl: "https://res.cloudinary.com/demo/image/upload/v1/bill2.jpg",
    proofFileName: "bill2.jpg",
    lastPaymentReference: "UNC-002",
    sourceSystem: "internal_management",
    sourceUpdatedAt: "2026-10-30T10:00:00Z",
    paymentEvent: {
      externalPaymentId: "pay-2",
      period: "T10/2026",
      cashAmount: 500000,
      advanceAppliedAmount: 0,
      totalSettledAmount: 500000,
      bonusAmount: 200000,
      deductionAmount: 100000,
      remainingAfter: 0,
      paymentStatus: "paid",
      paymentMethod: "BankTransfer",
      transferReference: "UNC-002",
      receiptCode: "CL-20261030-002",
      notes: "Chuyển tất toán đợt 2",
      proofUrl: "https://res.cloudinary.com/demo/image/upload/v1/bill2.jpg",
      proofFileName: "bill2.jpg",
      paidAt: "2026-10-30T10:00:00Z",
    },
    actorId: null,
    db,
  });

  // Re-sending same externalPaymentId with updated proof does not duplicate history
  await updateTeacherSalarySettlement({
    teacherId: teacher.id,
    paidAmount: 1100000,
    remainingAmount: 0,
    paymentStatus: "paid",
    proofUrl: "https://res.cloudinary.com/demo/image/upload/v1/bill2-updated.jpg",
    proofFileName: "bill2-updated.jpg",
    sourceSystem: "internal_management",
    sourceUpdatedAt: "2026-10-30T10:05:00Z",
    paymentEvent: {
      externalPaymentId: "pay-2",
      period: "T10/2026",
      cashAmount: 500000,
      advanceAppliedAmount: 0,
      totalSettledAmount: 500000,
      remainingAfter: 0,
      paymentStatus: "paid",
      proofUrl: "https://res.cloudinary.com/demo/image/upload/v1/bill2-updated.jpg",
      proofFileName: "bill2-updated.jpg",
      paidAt: "2026-10-30T10:00:00Z",
    },
    actorId: null,
    db,
  });

  overview = await getAllTeachersSalaryOverview(db, {});
  assert.equal(overview.kpis.totalRemainingDebt, 0);
  assert.equal(overview.kpis.paidCount, 1);
  assert.equal(overview.teachers[0].paymentStatus, "paid");
  assert.equal(overview.teachers[0].isCleared, true);

  let detail = await getTeacherSalaryDetail(teacher.id, db);
  assert.equal(detail.paymentHistory.length, 2);
  assert.equal(detail.paymentHistory[0].proofUrl, "https://res.cloudinary.com/demo/image/upload/v1/bill2-updated.jpg");

  // 3. New taught session (+500k) re-opens remaining debt automatically to 'partial'
  await db.query(
    `INSERT INTO class_sessions (live_class_id, title, start_time, end_time, status, duration_hours)
     VALUES ($1, 'Buổi 3 mới', '2026-11-02T11:00:00Z', '2026-11-02T13:00:00Z', 'ended', 2)`,
    [cls.id],
  );
  detail = await getTeacherSalaryDetail(teacher.id, db);
  assert.equal(detail.summary.netAccruedSalary, 1600000);
  assert.equal(detail.summary.paidAmount, 1100000);
  assert.equal(detail.summary.remainingAmount, 500000);
  assert.equal(detail.summary.paymentStatus, "partial");
  assert.equal(detail.summary.isCleared, false);
});

test("internal full payroll edit updates session overrides, class rates, visibility, bonus/deduction and syncs to teacher view", async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE users (
      id BIGSERIAL PRIMARY KEY,
      username VARCHAR(100) NOT NULL,
      email VARCHAR(255) NOT NULL,
      avatar_url TEXT,
      role VARCHAR(50) NOT NULL DEFAULT 'creator',
      hourly_rate NUMERIC(12, 2) NOT NULL DEFAULT 0,
      salary_visible_to_teacher BOOLEAN NOT NULL DEFAULT FALSE,
      salary_visibility_updated_at TIMESTAMPTZ,
      salary_visibility_updated_by BIGINT,
      management_staff_source_id VARCHAR(128),
      management_display_name VARCHAR(255),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE student_profiles (
      user_id BIGINT PRIMARY KEY REFERENCES users(id),
      full_name VARCHAR(255)
    );
    CREATE TABLE courses (
      id BIGSERIAL PRIMARY KEY,
      title VARCHAR(255),
      name VARCHAR(255),
      external_course_id VARCHAR(128),
      management_source_updated_at TIMESTAMPTZ
    );
    CREATE TABLE live_classes (
      id BIGSERIAL PRIMARY KEY,
      course_id BIGINT REFERENCES courses(id),
      title VARCHAR(255) NOT NULL,
      instructor_id BIGINT REFERENCES users(id),
      status VARCHAR(50) NOT NULL DEFAULT 'active',
      hourly_rate_override NUMERIC(12, 2),
      management_course_source_id VARCHAR(128),
      management_class_source_id VARCHAR(128),
      management_source_updated_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE class_teachers (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id),
      teacher_id BIGINT NOT NULL REFERENCES users(id),
      teaching_role VARCHAR(30) NOT NULL DEFAULT 'lead',
      status VARCHAR(30) NOT NULL DEFAULT 'active',
      hourly_rate_override NUMERIC(12, 2),
      management_teacher_source_id VARCHAR(128),
      UNIQUE (live_class_id, teacher_id)
    );
    CREATE TABLE class_sessions (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id),
      title VARCHAR(255) NOT NULL,
      start_time TIMESTAMPTZ NOT NULL,
      end_time TIMESTAMPTZ NOT NULL,
      status VARCHAR(50) NOT NULL DEFAULT 'ended',
      duration_hours NUMERIC(4, 2),
      is_payable BOOLEAN NOT NULL DEFAULT TRUE,
      management_session_source_id VARCHAR(128),
      management_source_updated_at TIMESTAMPTZ,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE teacher_salary_settlements (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL REFERENCES users(id),
      period VARCHAR(40) NOT NULL DEFAULT 'all',
      bonus_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      deduction_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      advance_applied_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      remaining_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      payment_status VARCHAR(50) NOT NULL DEFAULT 'pending',
      notes TEXT NOT NULL DEFAULT '',
      paid_at TIMESTAMPTZ,
      proof_url TEXT,
      proof_file_name VARCHAR(300),
      last_payment_reference VARCHAR(120),
      source_system VARCHAR(50),
      source_updated_at TIMESTAMPTZ,
      settled_by BIGINT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (teacher_id, period)
    );
    CREATE TABLE teacher_session_salary_overrides (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      session_id BIGINT NOT NULL REFERENCES class_sessions(id) ON DELETE CASCADE,
      duration_hours NUMERIC(5,2) NULL,
      hourly_rate_override NUMERIC(12,2) NULL,
      custom_amount NUMERIC(14,2) NULL,
      is_payable BOOLEAN NULL,
      is_completed_override BOOLEAN NULL,
      note TEXT NOT NULL DEFAULT '',
      source_system VARCHAR(50) NULL,
      updated_by BIGINT NULL,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (teacher_id, session_id)
    );
    CREATE TABLE teacher_face_enrollments (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL UNIQUE REFERENCES users(id),
      status VARCHAR(30) NOT NULL DEFAULT 'not_enrolled',
      reviewed_at TIMESTAMPTZ,
      submitted_at TIMESTAMPTZ,
      review_note TEXT
    );
    CREATE TABLE teacher_session_attendance (
      id BIGSERIAL PRIMARY KEY,
      session_id BIGINT NOT NULL REFERENCES class_sessions(id),
      teacher_id BIGINT NOT NULL REFERENCES users(id),
      check_in_at TIMESTAMPTZ,
      check_in_status VARCHAR(30),
      late_minutes INT NOT NULL DEFAULT 0,
      check_out_at TIMESTAMPTZ,
      check_out_status VARCHAR(30),
      early_leave_minutes INT NOT NULL DEFAULT 0,
      check_in_liveness_score NUMERIC(5,2),
      check_in_face_similarity NUMERIC(5,2),
      check_out_liveness_score NUMERIC(5,2),
      check_out_face_similarity NUMERIC(5,2),
      check_in_r2_key TEXT,
      check_out_r2_key TEXT,
      payroll_eligible BOOLEAN NOT NULL DEFAULT FALSE,
      admin_override_status VARCHAR(30),
      admin_override_note TEXT,
      UNIQUE (session_id, teacher_id)
    );
    CREATE TABLE audit_events (
      id BIGSERIAL PRIMARY KEY,
      actor_id BIGINT,
      action VARCHAR(100),
      entity_type VARCHAR(100),
      entity_id BIGINT,
      before_state JSONB,
      after_state JSONB,
      metadata JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const { rows: [teacher] } = await db.query(
    "INSERT INTO users (username, email, role, hourly_rate, salary_visible_to_teacher) VALUES ('gv_full', 'gv_full@csca.vn', 'creator', 200000, FALSE) RETURNING id",
  );
  const { rows: [cls] } = await db.query(
    "INSERT INTO live_classes (title, instructor_id) VALUES ('CSCA Full Edit', $1) RETURNING id",
    [teacher.id],
  );
  const { rows: [s1] } = await db.query(
    `INSERT INTO class_sessions (live_class_id, title, start_time, end_time, status, duration_hours)
     VALUES ($1, 'Buổi 1', '2026-11-05T11:00:00Z', '2026-11-05T13:00:00Z', 'ended', 2) RETURNING id`,
    [cls.id],
  );
  const { rows: [s2] } = await db.query(
    `INSERT INTO class_sessions (live_class_id, title, start_time, end_time, status, duration_hours)
     VALUES ($1, 'Buổi 2', '2026-11-07T11:00:00Z', '2026-11-07T13:00:00Z', 'ended', 2) RETURNING id`,
    [cls.id],
  );

  // Full edit from Internal:
  // - Base hourly rate -> 250k, unlock visibility -> true
  // - Session 1: custom fixed amount 650k (+note)
  // - Session 2: excluded (isPayable = false)
  // - Bonus 150k, Deduction 50k
  const detail = await applyManagementPayrollFullEdit({
    teacherId: teacher.id,
    teacherHourlyRate: 250000,
    salaryVisibleToTeacher: true,
    classOverrides: [{ classId: cls.id, hourlyRateOverride: 300000 }],
    sessionOverrides: [
      { sessionId: s1.id, durationHours: 2.5, hourlyRateOverride: 300000, customAmount: 650000, isPayable: true, isCompletedOverride: true, note: "Dạy thêm 30p chốt giá 650k" },
      { sessionId: s2.id, isPayable: false, isCompletedOverride: false, note: "Nghỉ đột xuất không tính công" },
    ],
    settlement: {
      bonusAmount: 150000,
      deductionAmount: 50000,
      paymentStatus: "pending",
      notes: "Đã chốt bảng lương từ Internal",
    },
    db,
  });

  assert.equal(detail.teacher.hourlyRate, 250000);
  assert.equal(detail.teacher.salaryVisibleToTeacher, true);
  assert.equal(detail.summary.accruedSalary, 650000);
  assert.equal(detail.summary.bonusAmount, 150000);
  assert.equal(detail.summary.deductionAmount, 50000);
  assert.equal(detail.summary.netAccruedSalary, 750000);
  assert.equal(detail.classes[0].sessions[0].earnedAmount, 650000);
  assert.equal(detail.classes[0].sessions[0].salaryOverride.note, "Dạy thêm 30p chốt giá 650k");
  assert.equal(detail.classes[0].sessions[1].earnedAmount, 0);
  assert.equal(detail.classes[0].sessions[1].isPayable, false);

  // Admin overview & Management payroll report must match 100%
  const overview = await getAllTeachersSalaryOverview(db, {});
  assert.equal(overview.teachers[0].accruedSalary, 650000);
  assert.equal(overview.teachers[0].netAccruedSalary, 750000);
  assert.equal(overview.teachers[0].salaryVisibleToTeacher, true);

  const report = await getManagementPayrollReport({}, db);
  assert.equal(report.items.length, 2);
  assert.equal(report.items[0].accruedAmount, 650000);
  assert.equal(report.items[0].customAmount, 650000);
  assert.equal(report.items[0].salaryVisibleToTeacher, true);
  assert.equal(report.items[1].accruedAmount, 0);
  assert.equal(report.items[1].isPayable, false);

  // Reset session 2 override -> restores default 2h * 300k class rate = 600k
  const afterReset = await applyManagementPayrollFullEdit({
    teacherId: teacher.id,
    sessionOverrides: [{ sessionId: s2.id, reset: true }],
    db,
  });
  assert.equal(afterReset.summary.accruedSalary, 1250000); // 650k + 600k
});

test("per-class salary settlements stay 100% isolated between finished paid class and new unpaid class", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());

  await db.exec(`
    CREATE TABLE users (
      id BIGSERIAL PRIMARY KEY,
      username VARCHAR(100) NOT NULL,
      email VARCHAR(255) NOT NULL,
      avatar_url TEXT,
      role VARCHAR(30) NOT NULL DEFAULT 'creator',
      hourly_rate NUMERIC(12, 2) NOT NULL DEFAULT 0,
      salary_visible_to_teacher BOOLEAN NOT NULL DEFAULT FALSE,
      salary_visibility_updated_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE student_profiles (user_id BIGINT PRIMARY KEY, full_name VARCHAR(255));
    CREATE TABLE courses (id BIGSERIAL PRIMARY KEY, title VARCHAR(255), name VARCHAR(255));
    CREATE TABLE live_classes (
      id BIGSERIAL PRIMARY KEY,
      course_id BIGINT REFERENCES courses(id),
      title VARCHAR(255) NOT NULL,
      instructor_id BIGINT REFERENCES users(id),
      status VARCHAR(50) NOT NULL DEFAULT 'active',
      hourly_rate_override NUMERIC(12, 2),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE class_teachers (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id),
      teacher_id BIGINT NOT NULL REFERENCES users(id),
      teaching_role VARCHAR(30) NOT NULL DEFAULT 'lead',
      status VARCHAR(30) NOT NULL DEFAULT 'active',
      hourly_rate_override NUMERIC(12, 2),
      UNIQUE (live_class_id, teacher_id)
    );
    CREATE TABLE class_sessions (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id),
      title VARCHAR(255) NOT NULL,
      start_time TIMESTAMPTZ NOT NULL,
      end_time TIMESTAMPTZ NOT NULL,
      status VARCHAR(50) NOT NULL DEFAULT 'ended',
      duration_hours NUMERIC(4, 2),
      is_payable BOOLEAN NOT NULL DEFAULT TRUE
    );
    CREATE TABLE teacher_salary_settlements (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL REFERENCES users(id),
      live_class_id BIGINT REFERENCES live_classes(id) ON DELETE CASCADE,
      period VARCHAR(40) NOT NULL DEFAULT 'all',
      bonus_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      deduction_amount NUMERIC(12, 2) NOT NULL DEFAULT 0,
      paid_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      advance_applied_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      remaining_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      payment_status VARCHAR(50) NOT NULL DEFAULT 'pending',
      notes TEXT NOT NULL DEFAULT '',
      paid_at TIMESTAMPTZ,
      proof_url TEXT,
      proof_file_name VARCHAR(300),
      last_payment_reference VARCHAR(120),
      source_system VARCHAR(50),
      source_updated_at TIMESTAMPTZ,
      settled_by BIGINT,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (teacher_id, period)
    );
    CREATE TABLE teacher_salary_payments (
      id BIGSERIAL PRIMARY KEY,
      teacher_id BIGINT NOT NULL REFERENCES users(id),
      live_class_id BIGINT REFERENCES live_classes(id) ON DELETE SET NULL,
      external_payment_id VARCHAR(80),
      period VARCHAR(40) NOT NULL DEFAULT 'all',
      cash_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      advance_applied_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      total_settled_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      bonus_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      deduction_amount NUMERIC(14, 2) NOT NULL DEFAULT 0,
      remaining_after NUMERIC(14, 2) NOT NULL DEFAULT 0,
      payment_status VARCHAR(50) NOT NULL DEFAULT 'paid',
      payment_method VARCHAR(50),
      transfer_reference VARCHAR(120),
      receipt_code VARCHAR(50),
      notes TEXT,
      proof_url TEXT,
      proof_file_name VARCHAR(300),
      paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE audit_events (
      id BIGSERIAL PRIMARY KEY,
      actor_id BIGINT,
      action VARCHAR(100),
      entity_type VARCHAR(100),
      entity_id BIGINT,
      before_state JSONB,
      after_state JSONB,
      metadata JSONB,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);

  const { rows: [teacher] } = await db.query(
    "INSERT INTO users (username, email, role, hourly_rate) VALUES ('quangsang', 'quangsang@csca.vn', 'creator', 200000) RETURNING id",
  );
  await db.query("INSERT INTO student_profiles (user_id, full_name) VALUES ($1, 'Lê Bá Quang Sang')", [teacher.id]);
  const { rows: [course] } = await db.query("INSERT INTO courses (title, name) VALUES ('CSCA Live', 'CSCA Live') RETURNING id");

  const { rows: [decClass] } = await db.query(
    "INSERT INTO live_classes (course_id, title, instructor_id, status) VALUES ($1, 'Lớp Tháng 12', $2, 'completed') RETURNING id",
    [course.id, teacher.id],
  );
  const { rows: [janClass] } = await db.query(
    "INSERT INTO live_classes (course_id, title, instructor_id, status) VALUES ($1, 'Lớp Tháng 1 (Mới)', $2, 'active') RETURNING id",
    [course.id, teacher.id],
  );

  // Lớp Tháng 12: 2 buổi x 2h x 200k = 800k
  await db.query(
    `INSERT INTO class_sessions (live_class_id, title, start_time, end_time, status, duration_hours) VALUES
       ($1, 'Buổi 1 T12', '2026-12-01T12:00:00Z', '2026-12-01T14:00:00Z', 'ended', 2),
       ($1, 'Buổi 2 T12', '2026-12-03T12:00:00Z', '2026-12-03T14:00:00Z', 'ended', 2)`,
    [decClass.id],
  );
  // Lớp Tháng 1: 1 buổi đã dạy x 2h x 200k = 400k + 1 buổi sắp tới
  await db.query(
    `INSERT INTO class_sessions (live_class_id, title, start_time, end_time, status, duration_hours) VALUES
       ($1, 'Buổi 1 T1', '2026-12-02T12:00:00Z', '2026-12-02T14:00:00Z', 'ended', 2),
       ($1, 'Buổi 2 T1', '2099-01-10T12:00:00Z', '2099-01-10T14:00:00Z', 'scheduled', 2)`,
    [janClass.id],
  );

  // Pay Lớp Tháng 12 completely (800k + 100k bonus = 900k)
  await updateTeacherSalarySettlement({
    teacherId: teacher.id,
    classId: decClass.id,
    bonusAmount: 100000,
    deductionAmount: 0,
    recordPaymentAmount: 900000,
    transferReference: "VCB-T12-FULL",
    notes: "Tất toán xong Lớp Tháng 12",
    db,
  });

  const detail = await getTeacherSalaryDetail(teacher.id, db);
  assert.equal(detail.classes.length, 2);

  const decDetail = detail.classes.find((c) => Number(c.classId) === Number(decClass.id));
  const janDetail = detail.classes.find((c) => Number(c.classId) === Number(janClass.id));

  // Dec class is PAID & cleared
  assert.equal(decDetail.accruedSalary, 800000);
  assert.equal(decDetail.bonusAmount, 100000);
  assert.equal(decDetail.netAccruedSalary, 900000);
  assert.equal(decDetail.paidAmount, 900000);
  assert.equal(decDetail.remainingAmount, 0);
  assert.equal(decDetail.paymentStatus, "paid");
  assert.equal(decDetail.paymentHistory.length, 1);
  assert.equal(decDetail.paymentHistory[0].transferReference, "VCB-T12-FULL");

  // Jan class is completely untouched & unpaid
  assert.equal(janDetail.accruedSalary, 400000);
  assert.equal(janDetail.bonusAmount, 0);
  assert.equal(janDetail.netAccruedSalary, 400000);
  assert.equal(janDetail.paidAmount, 0);
  assert.equal(janDetail.remainingAmount, 400000);
  assert.equal(janDetail.paymentStatus, "pending");
  assert.equal(janDetail.paymentHistory.length, 0);

  // Teacher summary separates paid vs unpaid classes clearly
  assert.equal(detail.summary.paidClassesCount, 1);
  assert.equal(detail.summary.unpaidClassesCount, 1);
  assert.equal(detail.summary.paidClassesTotalAmount, 900000);
  assert.equal(detail.summary.unpaidClassesRemainingAmount, 400000);

  // Admin overview exposes flat classPayrolls & separated classKpis
  const overview = await getAllTeachersSalaryOverview(db, {});
  assert.equal(overview.classPayrolls.length, 2);
  assert.equal(overview.classKpis.paidClassesCount, 1);
  assert.equal(overview.classKpis.unpaidClassesCount, 1);
  assert.equal(overview.classKpis.totalPaidClassesAmount, 900000);
  assert.equal(overview.classKpis.totalUnpaidRemainingDebt, 400000);
  assert.equal(overview.teachers[0].classes.length, 2);
  assert.equal(overview.teachers[0].unpaidClassesRemainingAmount, 400000);
  assert.equal(overview.teachers[0].paidClassesTotalAmount, 900000);

  // Single-class export filters strictly to Jan class
  const janExport = await getTeacherAttendancePayrollExportData({ teacherId: teacher.id, classId: janClass.id }, db);
  assert.equal(janExport.classSummaries.length, 1);
  assert.equal(janExport.classSummaries[0].classId, Number(janClass.id));
  assert.equal(janExport.classSummaries[0].remainingAmount, 400000);
  assert.equal(janExport.sessions.length, 2);
});
