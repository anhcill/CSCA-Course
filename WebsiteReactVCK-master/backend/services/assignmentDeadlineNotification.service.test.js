import assert from "node:assert/strict";
import test from "node:test";
import {
  getDeadlineReminderStage,
  isTwelveHourReminderDue,
  notifyAssignmentPublished,
  notifyHomeworkQuizPublished,
} from "./assignmentDeadlineNotification.service.js";
import { sendHomeworkAssignedEmail, sendHomeworkDueReminderEmail, sendQuizClosedReportEmail } from "./brevoEmail.service.js";

const now = Date.parse("2026-09-26T10:00:00.000Z");

test("assignment deadline reminders use escalating stages", () => {
  assert.equal(getDeadlineReminderStage("2026-09-27T06:00:00.000Z", now), "due_soon");
  assert.equal(getDeadlineReminderStage("2026-09-26T12:00:00.000Z", now), "urgent");
  assert.equal(getDeadlineReminderStage("2026-09-25T12:00:00.000Z", now), "overdue");
});

test("assignment deadline reminders ignore dates outside their delivery window", () => {
  assert.equal(getDeadlineReminderStage("2026-09-28T10:00:00.000Z", now), null);
  assert.equal(getDeadlineReminderStage("2026-09-23T10:00:00.000Z", now), null);
  assert.equal(getDeadlineReminderStage("invalid-date", now), null);
});

test("12-hour homework reminder window includes only future deadlines within twelve hours", () => {
  assert.equal(isTwelveHourReminderDue("2026-09-26T22:00:00.000Z", now), true);
  assert.equal(isTwelveHourReminderDue("2026-09-26T22:00:01.000Z", now), false);
  assert.equal(isTwelveHourReminderDue("2026-09-26T09:59:59.000Z", now), false);
  assert.equal(isTwelveHourReminderDue("invalid-date", now), false);
});

test("notifyAssignmentPublished sends homework email with class, session, deadline and link", async () => {
  const sentEmails = [];
  const fakeDb = {
    query: async (sql) => {
      if (sql.includes("FROM assignments a") && sql.includes("a.assignment_type")) {
        return {
          rows: [{
            id: 42,
            title: "Bài tập Đạo hàm & Tích phân",
            description: "Làm đầy đủ 10 câu tự luận trong file đính kèm.",
            assignment_type: "homework",
            max_score: 10,
            due_date: "2026-10-30T16:59:00.000Z",
            course_id: 5,
            live_class_id: 12,
            class_session_id: 99,
            course_title: "Toán CSCA Chuyên Sâu",
            class_title: "CSCA-MATH-K12",
            session_title: "Buổi 8: Ứng dụng tích phân",
            instructor_name: "Thầy Minh",
          }],
        };
      }
      if (sql.includes("WITH target AS")) {
        return { rows: [{ user_id: 101 }, { user_id: 102 }] };
      }
      if (sql.includes("FROM users u") && sql.includes("student_profiles")) {
        return {
          rows: [
            { user_id: 101, email: "student1@example.com", username: "student1", display_name: "Nguyễn Văn A", is_internal_test_account: false },
            { user_id: 102, email: "student2@example.com", username: "student2", display_name: "Trần Thị B", is_internal_test_account: false },
          ],
        };
      }
      return { rows: [] };
    },
  };

  const delivered = await notifyAssignmentPublished({
    assignmentId: 42,
    actorId: 1,
    db: fakeDb,
    notificationCreator: async ({ userId, title }) => ({ id: userId, title }),
    emailSender: async (payload) => {
      sentEmails.push(payload);
    },
  });

  assert.equal(delivered, 2);

  assert.equal(sentEmails.length, 2);
  assert.equal(sentEmails[0].email, "student1@example.com");
  assert.equal(sentEmails[0].username, "Nguyễn Văn A");
  assert.equal(sentEmails[0].homeworkKind, "assignment");
  assert.equal(sentEmails[0].title, "Bài tập Đạo hàm & Tích phân");
  assert.equal(sentEmails[0].classTitle, "CSCA-MATH-K12");
  assert.equal(sentEmails[0].courseTitle, "Toán CSCA Chuyên Sâu");
  assert.equal(sentEmails[0].sessionTitle, "Buổi 8: Ứng dụng tích phân");
  assert.equal(sentEmails[0].instructorName, "Thầy Minh");
  assert.equal(sentEmails[0].dueDate, "2026-10-30T16:59:00.000Z");
  assert.match(sentEmails[0].actionUrl, /\/lms\/assignment\/42\/submit$/);
});

test("notifyHomeworkQuizPublished sends email ONLY for homework quizzes and skips session quizzes", async () => {
  const sentEmails = [];
  const createQuizDb = (activityScope) => ({
    query: async (sql) => {
      if (sql.includes("FROM quizzes q")) {
        return {
          rows: [{
            id: 77,
            title: "Quiz về nhà Hàm số mũ & Logarit",
            description: "Hoàn thành trước buổi học tiếp theo.",
            activity_scope: activityScope,
            status: "PUBLISHED",
            due_date: "2026-11-02T15:00:00.000Z",
            duration_minutes: 45,
            passing_score: 70,
            attempt_limit: 2,
            course_id: 5,
            live_class_id: 12,
            class_session_id: 100,
            course_title: "Toán CSCA Chuyên Sâu",
            class_title: "CSCA-MATH-K12",
            session_title: "Buổi 9: Hàm mũ và Logarit",
            instructor_name: "Thầy Minh",
          }],
        };
      }
      if (sql.includes("FROM class_enrollments ce")) {
        assert.match(sql, /ce\.is_internal_test/);
        assert.match(sql, /u\.is_internal_test_account/);
        assert.match(sql, /u\.is_locked/);
        return {
          rows: [
            { user_id: 101, email: "student1@example.com", username: "student1", display_name: "Nguyễn Văn A", is_internal_test: false, is_internal_test_account: false, is_locked: false },
            { user_id: 102, email: "test-account@example.com", username: "test-account", display_name: "Tài khoản Test", is_internal_test: true, is_internal_test_account: true, is_locked: false },
            { user_id: 103, email: "locked@example.com", username: "locked", display_name: "Tài khoản Khóa", is_internal_test: false, is_internal_test_account: false, is_locked: true },
            { user_id: 104, email: "fake@external.moly.invalid", username: "fake", display_name: "Email giả", is_internal_test: false, is_internal_test_account: false, is_locked: false },
          ],
        };
      }
      return { rows: [] };
    },
  });

  // 1. In-class quiz (activity_scope = 'session') -> MUST NOT send email
  const sessionResult = await notifyHomeworkQuizPublished({
    quizId: 77,
    actorId: 1,
    db: createQuizDb("session"),
    emailSender: async (payload) => {
      sentEmails.push(payload);
      return { success: true };
    },
  });
  assert.equal(sessionResult.skipped, true);
  assert.equal(sessionResult.emailed, 0);
  assert.equal(sentEmails.length, 0);

  // 2. Homework quiz (activity_scope = 'homework') -> MUST send email ONLY to real active unlocked learner
  const homeworkResult = await notifyHomeworkQuizPublished({
    quizId: 77,
    actorId: 1,
    db: createQuizDb("homework"),
    emailSender: async (payload) => {
      sentEmails.push(payload);
      return { success: true };
    },
  });
  assert.equal(homeworkResult.skipped, false);
  assert.equal(homeworkResult.emailed, 1);
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].email, "student1@example.com");
  assert.equal(sentEmails[0].homeworkKind, "quiz");
  assert.equal(sentEmails[0].title, "Quiz về nhà Hàm số mũ & Logarit");
  assert.equal(sentEmails[0].classTitle, "CSCA-MATH-K12");
  assert.equal(sentEmails[0].durationMinutes, 45);
  assert.equal(sentEmails[0].attemptLimit, 2);
  assert.equal(sentEmails[0].passingScore, 70);
  assert.match(sentEmails[0].actionUrl, /\/lms\/quiz\/77$/);

  const rejectedResult = await notifyHomeworkQuizPublished({
    quizId: 77,
    actorId: 1,
    db: createQuizDb("homework"),
    emailSender: async () => ({ success: false, error: "provider rejected" }),
  });
  assert.equal(rejectedResult.emailed, 0);
});

test("notifyAssignmentPublished never re-sends duplicate emails when notifications were already deduped", async () => {
  const sentEmails = [];
  const fakeDb = {
    query: async (sql) => {
      if (sql.includes("FROM assignments a") && sql.includes("a.assignment_type")) {
        return {
          rows: [{
            id: 99,
            title: "Bài tập Chương 1",
            description: "Làm bài tập",
            assignment_type: "homework",
            max_score: 10,
            due_date: "2026-10-30T16:59:00.000Z",
            course_id: 5,
            live_class_id: 12,
            class_session_id: 99,
            course_title: "Toán CSCA",
            class_title: "Toán 01",
            session_title: "Buổi 1",
            instructor_name: "Thầy Minh",
          }],
        };
      }
      if (sql.includes("WITH target AS")) return { rows: [{ user_id: 101 }] };
      if (sql.includes("FROM users u")) {
        return { rows: [{ user_id: 101, email: "student1@example.com", username: "student1", display_name: "A", is_internal_test_account: false, is_locked: false }] };
      }
      return { rows: [] };
    },
  };

  const delivered = await notifyAssignmentPublished({
    assignmentId: 99,
    actorId: 1,
    db: fakeDb,
    notificationCreator: async ({ userId }) => ({ id: userId, _deduped: true }),
    emailSender: async (payload) => { sentEmails.push(payload); return { success: true }; },
  });

  assert.equal(delivered, 0);
  assert.equal(sentEmails.length, 0);
});

test("sendHomeworkAssignedEmail runs in sandbox mode when BREVO_API_KEY is unset", async () => {
  const prevKey = process.env.BREVO_API_KEY;
  process.env.BREVO_API_KEY = "";
  try {
    const res = await sendHomeworkAssignedEmail({
      email: "student@example.com",
      username: "Học viên A",
      homeworkKind: "quiz",
      assignmentType: "quiz",
      title: "Quiz về nhà Tuần 4",
      description: "Ôn tập chương 4<!--MOLI_QUIZ_META:{\"essayConfig\":null}-->",
      dueDate: "2026-11-05T16:59:00.000Z",
      classTitle: "CSCA-K12",
      courseTitle: "Toán CSCA",
      sessionTitle: "Buổi 4",
      instructorName: "Giảng viên",
      durationMinutes: 30,
      attemptLimit: 2,
      passingScore: 60,
      actionUrl: "https://www.molycourse.online/lms/quiz/99",
    });
    assert.equal(res.success, true);
    assert.equal(res.mock, true);
  } finally {
    if (prevKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevKey;
  }
});

test("sendHomeworkDueReminderEmail renders a gentle test reminder with a direct action link", async () => {
  const previousKey = process.env.BREVO_API_KEY;
  const previousFetch = global.fetch;
  let payload;
  process.env.BREVO_API_KEY = "test-brevo-key-long-enough";
  global.fetch = async (_url, options) => {
    payload = JSON.parse(options.body);
    return { ok: true, json: async () => ({ messageId: "test-reminder-message" }) };
  };
  try {
    const res = await sendHomeworkDueReminderEmail({
      email: "student@example.com",
      username: "Học viên A",
      homeworkKind: "quiz",
      title: "Quiz Buổi 1",
      dueDate: "2026-11-10T10:00:00.000Z",
      classTitle: "Tiếng Trung xã hội",
      courseTitle: "CSCA tháng 10",
      sessionTitle: "Buổi 1",
      actionUrl: "https://www.molycourse.online/lms/quiz/24",
      isTest: true,
    });

    assert.equal(res.success, true);
    assert.match(payload.subject, /\[KIỂM TRA\] Nhắc nhẹ/);
    assert.match(payload.htmlContent, /Moly nhắc nhẹ/);
    assert.match(payload.htmlContent, /Hệ thống chưa ghi nhận bài nộp/);
    assert.match(payload.htmlContent, /Quiz Buổi 1/);
    assert.match(payload.htmlContent, /https:\/\/www\.molycourse\.online\/lms\/quiz\/24/);
  } finally {
    if (previousKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = previousKey;
    global.fetch = previousFetch;
  }
});

test("sendQuizClosedReportEmail renders a provisional report in sandbox mode", async () => {
  const prevKey = process.env.BREVO_API_KEY;
  process.env.BREVO_API_KEY = "";
  try {
    const res = await sendQuizClosedReportEmail({
      email: "teacher@example.com",
      username: "Giảng viên A",
      quizId: 99,
      reportKind: "provisional",
      report: {
        report: { provisional: true },
        quiz: { id: "99", title: "Quiz đường thẳng", classTitle: "Toán 01" },
        summary: {
          rosterTotal: 20,
          submitted: 18,
          fullyGraded: 15,
          pendingEssay: 3,
          passed: 12,
          failed: 3,
          averageScore: 74.5,
          minScore: 40,
          maxScore: 100,
          autoSubmitted: 2,
          averageDurationSeconds: 1320,
        },
        students: [{ userId: "1", name: "Học viên chưa làm", status: "not_started" }],
        questions: [{ questionId: "2", position: 2, text: "Phương trình đường thẳng", submitted: 18, correctRate: 38.9 }],
      },
    });
    assert.equal(res.success, true);
    assert.equal(res.mock, true);
  } finally {
    if (prevKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = prevKey;
  }
});

test("sendQuizClosedReportEmail renders a per-student submission and score table", async () => {
  const previousKey = process.env.BREVO_API_KEY;
  const previousFetch = global.fetch;
  let payload;
  process.env.BREVO_API_KEY = "test-brevo-key-long-enough";
  global.fetch = async (_url, options) => {
    payload = JSON.parse(options.body);
    return { ok: true, json: async () => ({ messageId: "test-report-message" }) };
  };
  try {
    const res = await sendQuizClosedReportEmail({
      email: "admin@example.com",
      username: "Admin",
      quizId: 99,
      recipientRole: "admin",
      reportKind: "close",
      report: {
        report: { provisional: false },
        quiz: { id: 99, title: "Quiz đường thẳng", classTitle: "Toán 01" },
        summary: {
          rosterTotal: 3,
          submitted: 1,
          fullyGraded: 1,
          pendingEssay: 0,
          passed: 1,
          failed: 0,
          averageScore: 80,
          minScore: 80,
          maxScore: 80,
          autoSubmitted: 0,
          averageDurationSeconds: 900,
        },
        students: [
          {
            userId: 1,
            name: "Nguyễn Đã Nộp",
            status: "graded",
            score: 8,
            maxScore: 10,
            percentage: 80,
            passed: true,
            attemptNumber: 2,
            submittedAt: "2026-11-09T03:00:00.000Z",
          },
          { userId: 2, name: "Trần Đang Làm", status: "in_progress", attemptNumber: 1 },
          { userId: 3, name: "Lê Chưa Nộp", status: "not_started" },
        ],
        questions: [{ questionId: 2, position: 2, text: "Nội dung không cần hiện", submitted: 1, correctRate: 0 }],
      },
    });

    assert.equal(res.success, true);
    assert.equal(payload.subject, "[Moly Course] Báo cáo hoàn tất quiz: Quiz đường thẳng - Toán 01");
    assert.match(payload.htmlContent, /Chi tiết tình trạng học viên/);
    assert.match(payload.htmlContent, /Nguyễn Đã Nộp/);
    assert.match(payload.htmlContent, /Đã nộp/);
    assert.match(payload.htmlContent, /8\/10/);
    assert.match(payload.htmlContent, /Trần Đang Làm/);
    assert.match(payload.htmlContent, /Lê Chưa Nộp/);
    assert.match(payload.htmlContent, /Chưa nộp/);
    assert.doesNotMatch(payload.htmlContent, /Các câu cần ôn lại/);
    assert.doesNotMatch(payload.htmlContent, /Nội dung không cần hiện/);
  } finally {
    if (previousKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = previousKey;
    global.fetch = previousFetch;
  }
});
