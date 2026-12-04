import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import {
  getEffectiveFrontendUrl,
  isRealDeliverySuccess,
  runWithConcurrency,
  sendAdminTestEmail,
  sendNotificationEmail,
} from "./brevoEmail.service.js";
import {
  classifyMolyCourseSubject,
  getEmailDeliveryReportDetail,
  listEmailDeliveryReports,
  recordEmailDeliveryLog,
  syncBrevoEmailHistory,
} from "./emailDeliveryLog.service.js";
import { processQuizCloseReports } from "./quizCloseReport.service.js";

const loadDatabase = async () => {
  const db = new PGlite();
  await db.exec(await fs.readFile("database/schema.sql", "utf8"));
  const registry = await fs.readFile("run_sql.js", "utf8");
  const migrations = [...registry.matchAll(/"database\/migrations\/[^\"]+\.sql"/g)]
    .map((match) => JSON.parse(match[0]));
  for (const migration of migrations) {
    await db.exec(await fs.readFile(migration, "utf8"));
  }
  return db;
};

test("getEffectiveFrontendUrl strips trailing slashes and picks first origin from comma-separated list", () => {
  assert.equal(
    getEffectiveFrontendUrl("https://www.molycourse.online/, https://admin.molycourse.online"),
    "https://www.molycourse.online",
  );
  assert.equal(getEffectiveFrontendUrl("https://www.molycourse.online///"), "https://www.molycourse.online");
});

test("isRealDeliverySuccess rejects mock responses in production mode", () => {
  const prevEnv = process.env.NODE_ENV;
  try {
    process.env.NODE_ENV = "production";
    assert.equal(isRealDeliverySuccess({ success: true, mock: true }), false);
    assert.equal(isRealDeliverySuccess({ success: true, messageId: "<real@brevo>" }), true);
    assert.equal(isRealDeliverySuccess({ success: false, error: "429" }), false);

    process.env.NODE_ENV = "development";
    assert.equal(isRealDeliverySuccess({ success: true, mock: true }), true);
    assert.equal(isRealDeliverySuccess({ success: true, mock: true }, { requireNonMock: true }), false);
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
});

test("sendNotificationEmail escapes HTML math symbols (<, >) in plain message and supports trusted htmlBody", async () => {
  const prevKey = process.env.BREVO_API_KEY;
  const prevFetch = global.fetch;
  const payloads = [];
  process.env.BREVO_API_KEY = "xkeysib-test-key-for-escaping-123456";
  global.fetch = async (_url, options) => {
    payloads.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ messageId: "<msg-escape-1@brevo>" }) };
  };

  try {
    const res1 = await sendNotificationEmail(
      {
        email: "student@example.com",
        username: "<b>Học viên</b>",
        title: "Chấm điểm <Toán>",
        message: "Lưu ý bất đẳng thức x < 5 và y > 3 nhé!",
        actionUrl: "https://www.molycourse.online/lms/quiz/1",
      },
      { db: null },
    );
    assert.equal(res1.success, true);
    assert.match(payloads[0].htmlContent, /x &lt; 5 và y &gt; 3/);
    assert.match(payloads[0].htmlContent, /&lt;b&gt;Học viên&lt;\/b&gt;/);
    assert.doesNotMatch(payloads[0].htmlContent, /<b>Học viên<\/b>/);

    const res2 = await sendNotificationEmail(
      {
        email: "teacher@example.com",
        username: "Giảng viên",
        title: "Tổng hợp Quiz",
        message: "2 bài Quiz mới",
        htmlBody: "<ul><li><strong>Quiz 1</strong></li></ul>",
      },
      { db: null },
    );
    assert.equal(res2.success, true);
    assert.match(payloads[1].htmlContent, /<ul><li><strong>Quiz 1<\/strong><\/li><\/ul>/);
  } finally {
    if (prevKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevKey;
    global.fetch = prevFetch;
  }
});

test("runWithConcurrency preserves ordering and limits simultaneous execution", async () => {
  let active = 0;
  let peak = 0;
  const out = await runWithConcurrency([1, 2, 3, 4, 5, 6, 7], 3, async (item) => {
    active += 1;
    peak = Math.max(peak, active);
    await new Promise((r) => setTimeout(r, 10));
    active -= 1;
    return item * 10;
  });
  assert.deepEqual(out, [10, 20, 30, 40, 50, 60, 70]);
  assert.ok(peak <= 3);
});

test("email_delivery_logs stores full context and listEmailDeliveryReports filters by class, category, status, role, and search", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());

  const admin = (await db.query(
    `INSERT INTO users(username, email, role) VALUES ('admin_mail', 'admin@example.com', 'admin') RETURNING id`,
  )).rows[0];
  const teacher = (await db.query(
    `INSERT INTO users(username, email, role) VALUES ('teacher_mail', 'teacher@example.com', 'creator') RETURNING id`,
  )).rows[0];
  const student = (await db.query(
    `INSERT INTO users(username, email, role) VALUES ('student_mail', 'student@example.com', 'user') RETURNING id`,
  )).rows[0];
  const course = (await db.query(
    `INSERT INTO courses(name, slug, author_id, is_published) VALUES ('Toán CSCA', 'toan-csca', $1, TRUE) RETURNING id`,
    [teacher.id],
  )).rows[0];
  const liveClass = (await db.query(
    `INSERT INTO live_classes(title, course_id, instructor_id, status) VALUES ('Toán tháng 01/2027 Lớp 01', $1, $2, 'active') RETURNING id`,
    [course.id, teacher.id],
  )).rows[0];

  const log1 = await recordEmailDeliveryLog(
    {
      recipientEmail: "student@example.com",
      recipientName: "Nguyễn Minh",
      recipientUserId: student.id,
      recipientRole: "student",
      liveClassId: liveClass.id,
      classTitle: "Toán tháng 01/2027 Lớp 01",
      courseId: course.id,
      courseTitle: "Toán CSCA",
      entityType: "quiz",
      entityId: 50,
      entityTitle: "Quiz Buổi 1: Tập hợp",
      category: "content_reuse",
      eventType: "quiz.reused_published",
      triggerSource: "reuse",
      reasonLabel: "Tái sử dụng và công bố Quiz về nhà từ lớp cũ",
      subject: "[Moly Course] Quiz về nhà mới: Quiz Buổi 1: Tập hợp - Lớp Toán tháng 01/2027 Lớp 01",
      status: "sent",
      providerMessageId: "<real-1@smtp-relay.mailin.fr>",
      actorUserId: admin.id,
    },
    { db },
  );

  await recordEmailDeliveryLog(
    {
      recipientEmail: "teacher@example.com",
      recipientName: "Thầy Sang",
      recipientUserId: teacher.id,
      recipientRole: "lead_instructor",
      liveClassId: liveClass.id,
      classTitle: "Toán tháng 01/2027 Lớp 01",
      category: "quiz_close_report",
      eventType: "quiz.close_report",
      triggerSource: "worker",
      reasonLabel: "Báo cáo tổng kết khi Quiz đóng",
      subject: "[Moly Course] Báo cáo hoàn tất quiz: Quiz Buổi 1",
      status: "failed",
      errorMessage: "Brevo API error: 429",
    },
    { db },
  );

  await recordEmailDeliveryLog(
    {
      recipientEmail: "newuser@example.com",
      recipientRole: "guest",
      category: "auth",
      eventType: "auth.signup_otp",
      triggerSource: "web",
      reasonLabel: "Gửi mã OTP xác thực đăng ký tài khoản",
      subject: "[Moly Course] Mã xác thực đăng ký tài khoản: 123456",
      status: "sent",
      providerMessageId: "<real-2@smtp-relay.mailin.fr>",
    },
    { db },
  );

  // Full list
  const all = await listEmailDeliveryReports(db, {});
  assert.equal(all.summary.total, 3);
  assert.equal(all.summary.sent, 2);
  assert.equal(all.summary.failed, 1);
  assert.equal(all.summary.uniqueRecipients, 3);

  // Filter by classId
  const byClass = await listEmailDeliveryReports(db, { classId: String(liveClass.id) });
  assert.equal(byClass.summary.total, 2);
  assert.equal(byClass.logs.every((l) => l.liveClassId === Number(liveClass.id)), true);

  // Filter by system (no class)
  const noClass = await listEmailDeliveryReports(db, { classId: "none" });
  assert.equal(noClass.summary.total, 1);
  assert.equal(noClass.logs[0].category, "auth");

  // Filter by role (lead_instructor normalized -> teacher)
  const byTeacher = await listEmailDeliveryReports(db, { recipientRole: "teacher" });
  assert.equal(byTeacher.summary.total, 1);
  assert.equal(byTeacher.logs[0].recipientRole, "teacher");
  assert.equal(byTeacher.logs[0].status, "failed");

  // Search by entity title / error
  const searched = await listEmailDeliveryReports(db, { search: "Tập hợp" });
  assert.equal(searched.summary.total, 1);
  assert.equal(searched.logs[0].id, Number(log1.id));

  // Detail endpoint helper
  const detail = await getEmailDeliveryReportDetail(db, log1.id);
  assert.equal(detail.recipientEmail, "student@example.com");
  assert.equal(detail.actorName, "admin_mail");

  // Test sendAdminTestEmail logs skipped for synthetic email
  const skipRes = await sendAdminTestEmail(
    { email: "bad@external.moly.invalid", username: "Admin", actorUserId: admin.id },
    { db },
  );
  assert.equal(skipRes.success, false);
  assert.equal(skipRes.skipped, true);
  const skippedList = await listEmailDeliveryReports(db, { status: "skipped" });
  assert.equal(skippedList.summary.total, 1);
});

test("processQuizCloseReports rejects mock delivery and excludes locked/internal-test recipients", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());

  const teacher = (await db.query(
    `INSERT INTO users(username, email, role) VALUES ('real_teacher', 'real-teacher@example.test', 'creator') RETURNING id`,
  )).rows[0];
  await db.query(
    `INSERT INTO users(username, email, role, is_locked) VALUES ('locked_admin', 'locked-admin@example.test', 'admin', TRUE)`,
  );
  await db.query(
    `INSERT INTO users(username, email, role, is_internal_test_account) VALUES ('test_admin', 'test-admin@example.test', 'admin', TRUE)`,
  );
  const realAdmin = (await db.query(
    `INSERT INTO users(username, email, role) VALUES ('real_admin', 'real-admin@example.test', 'admin') RETURNING id`,
  )).rows[0];

  const course = (await db.query(
    `INSERT INTO courses(name, slug, author_id, is_published) VALUES ('Course M', 'course-m', $1, TRUE) RETURNING id`,
    [teacher.id],
  )).rows[0];
  const liveClass = (await db.query(
    `INSERT INTO live_classes(title, course_id, instructor_id, status) VALUES ('Class M', $1, $2, 'active') RETURNING id`,
    [course.id, teacher.id],
  )).rows[0];
  await db.query(
    `INSERT INTO quizzes(
       title, course_id, live_class_id, instructor_id, status, activity_scope, duration_minutes,
       passing_score, attempt_limit, available_from, available_until, review_policy
     ) VALUES ('Closed Quiz M', $1, $2, $3, 'PUBLISHED', 'homework', 30, 60, 1,
       NOW() - interval '2 hours', NOW() - interval '1 hour', 'after_close')`,
    [course.id, liveClass.id, teacher.id],
  );

  const attemptedEmails = [];
  const mockRun = await processQuizCloseReports({
    db,
    emailSender: async (payload) => {
      attemptedEmails.push(payload.email);
      return { success: true, mock: true, messageId: "mock-123" };
    },
    now: new Date(),
  });

  // Must ONLY target real_teacher & real_admin (NOT locked_admin or test_admin)
  assert.deepEqual(
    attemptedEmails.sort(),
    ["real-admin@example.test", "real-teacher@example.test"],
  );
  // Mock delivery MUST be rejected as failed, NOT delivered!
  assert.equal(mockRun.delivered, 0);
  assert.equal(mockRun.failed, 2);

  const statuses = (await db.query(
    `SELECT status, last_error FROM quiz_close_report_deliveries ORDER BY id`,
  )).rows;
  assert.equal(statuses.length, 2);
  assert.ok(statuses.every((s) => s.status === "failed" && s.last_error.includes("mock mode")));
  assert.ok(realAdmin.id > 0);
});

test("classifyMolyCourseSubject and syncBrevoEmailHistory import Record course & Quiz emails without duplicates", async (t) => {
  // Pure classifier assertions
  assert.equal(classifyMolyCourseSubject("🎉 Welcome to MOLY.STUDIO, bắt đầu học thôi!").isMolyCourse, false);
  const rec1 = classifyMolyCourseSubject("[Moly Course] Chúc mừng bạn đã được thêm vào lớp Khóa record toán csca");
  assert.equal(rec1.isMolyCourse, true);
  assert.equal(rec1.category, "enrollment");
  assert.equal(rec1.isRecord, true);
  assert.equal(rec1.extractedTarget, "Khóa record toán csca");

  const rec2 = classifyMolyCourseSubject("[Moly Course] Chúc mừng bạn đã được mở khóa học Record: Khóa học mẫu");
  assert.equal(rec2.category, "enrollment");
  assert.equal(rec2.isRecord, true);

  const db = await loadDatabase();
  t.after(() => db.close());

  const student = (await db.query(
    `INSERT INTO users(username, email, role) VALUES ('hv_record', 'hv.record@example.com', 'user') RETURNING id`,
  )).rows[0];
  const teacher = (await db.query(
    `INSERT INTO users(username, email, role) VALUES ('gv_record', 'gv.record@example.com', 'creator') RETURNING id`,
  )).rows[0];
  const recordCourse = (await db.query(
    `INSERT INTO courses(name, title, slug, author_id, is_published)
     VALUES ('Khóa record toán csca', 'Khóa record toán csca', 'khoa-record-toan-csca', $1, TRUE) RETURNING id`,
    [teacher.id],
  )).rows[0];

  // Pre-seed 1 existing log with messageId so sync skips it
  await recordEmailDeliveryLog(
    {
      recipientEmail: "hv.record@example.com",
      category: "quiz_reminder_12h",
      subject: "[Moly Course] Nhắc nhẹ: Quiz 1 sắp đến hạn rồi",
      status: "sent",
      providerMessageId: "<existing-msg-1@smtp-relay.mailin.fr>",
    },
    { db },
  );

  const fakeFetch = async (url) => {
    const parsed = new URL(url);
    const event = parsed.searchParams.get("event");
    if (event === "delivered") {
      return {
        ok: true,
        json: async () => ({
          events: [
            {
              date: "2026-12-02T18:05:49.000Z",
              event: "delivered",
              email: "hv.record@example.com",
              subject: "[Moly Course] Chúc mừng bạn đã được thêm vào lớp Khóa record toán csca",
              messageId: "<record-msg-1@smtp-relay.mailin.fr>",
            },
            {
              date: "2026-12-01T10:00:00.000Z",
              event: "delivered",
              email: "hv.record@example.com",
              subject: "[Moly Course] Nhắc nhẹ: Quiz 1 sắp đến hạn rồi",
              messageId: "<existing-msg-1@smtp-relay.mailin.fr>",
            },
            {
              date: "2026-12-04T15:00:00.000Z",
              event: "delivered",
              email: "other@example.com",
              subject: "🎉 Welcome to MOLY.STUDIO, bắt đầu học thôi!",
              messageId: "<unrelated-studio@smtp-relay.mailin.fr>",
            },
          ],
        }),
      };
    }
    return { ok: true, json: async () => ({ events: [] }) };
  };

  const syncResult = await syncBrevoEmailHistory(db, {
    days: 30,
    apiKey: "xkeysib-test-brevo-sync-key-123456",
    fetchImpl: fakeFetch,
  });

  assert.equal(syncResult.inserted, 1);
  assert.equal(syncResult.skippedExisting, 1);
  assert.equal(syncResult.skippedUnrelated, 1);
  assert.equal(syncResult.byCategory.enrollment, 1);

  // Verify classId='record' filter returns the synced Record course email with matched course_id and user_id
  const recordReport = await listEmailDeliveryReports(db, { classId: "record" });
  assert.equal(recordReport.summary.total, 1);
  assert.equal(recordReport.logs[0].recipientUserId, Number(student.id));
  assert.equal(recordReport.logs[0].courseId, Number(recordCourse.id));
  assert.equal(recordReport.logs[0].isRecord, true);
  assert.equal(recordReport.logs[0].category, "enrollment");

  // Running sync a second time must be 100% idempotent
  const secondRun = await syncBrevoEmailHistory(db, {
    days: 30,
    apiKey: "xkeysib-test-brevo-sync-key-123456",
    fetchImpl: fakeFetch,
  });
  assert.equal(secondRun.inserted, 0);
  assert.equal(secondRun.skippedExisting, 2);
});
