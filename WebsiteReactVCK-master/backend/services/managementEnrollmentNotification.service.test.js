import assert from "node:assert/strict";
import test from "node:test";
import {
  isDeliverableEmail,
  notifyApprovedManagementEnrollment,
  notifyCourseAccessGranted,
} from "./managementEnrollmentNotification.service.js";
import { sendClassEnrollmentApprovedEmail } from "./brevoEmail.service.js";

test("approved Record enrollment emails the student with the video course link", async () => {
  const sent = [];
  const result = await notifyApprovedManagementEnrollment({
    membershipId: 42,
    frontendUrl: "https://www.molycourse.online/",
    db: {
      query: async (sql, params) => {
        assert.deepEqual(params, [42]);
        assert.match(sql, /COALESCE\(record_alias\.title, lc\.title, c\.title, c\.name\) AS class_title/);
        assert.match(sql, /record_alias\.id = ce\.management_class_alias_id/);
        assert.match(sql, /FROM video_course_profiles vcp/);
        return { rows: [{
          id: 42,
          status: "active",
          management_approval_status: "approved",
          email: "student@example.com",
          student_name: "Nguyễn Văn A",
          class_id: 5,
          class_title: "Toán CSCA - Lớp 01",
          course_id: 2,
          course_title: "Toán CSCA",
          instructor_name: "Giảng viên Nguyễn Minh Đức",
          learning_mode: "recording",
          recording_offering_id: "record-class-source",
        }] };
      },
    },
    emailSender: async (payload) => {
      sent.push(payload);
      return { success: true, messageId: "email-42" };
    },
  });

  assert.equal(result.sent, true);
  assert.equal(result.messageId, "email-42");
  assert.deepEqual(sent, [{
    email: "student@example.com",
    username: "Nguyễn Văn A",
    className: "Toán CSCA - Lớp 01",
    courseName: "Toán CSCA",
    instructorName: "Giảng viên Nguyễn Minh Đức",
    classUrl: "https://www.molycourse.online/video-courses/record-class-source",
    learningMode: "recording",
  }]);
});

test("approved Live enrollment keeps the Live LMS class link", async () => {
  const sent = [];
  await notifyApprovedManagementEnrollment({
    membershipId: 43,
    frontendUrl: "https://www.molycourse.online/",
    db: { query: async () => ({ rows: [{
      id: 43,
      status: "active",
      management_approval_status: "approved",
      email: "live@example.com",
      student_name: "Học viên Live",
      class_id: 6,
      class_title: "Toán CSCA Live",
      course_id: 2,
      course_title: "Toán CSCA",
      instructor_name: "Giảng viên A",
      learning_mode: "live",
      recording_offering_id: null,
    }] }) },
    emailSender: async (payload) => { sent.push(payload); return { success: true }; },
  });

  assert.equal(sent[0].classUrl, "https://www.molycourse.online/lms/courses/2/classes/6");
  assert.equal(sent[0].learningMode, "live");
});

test("Record enrollment never falls back to a Live LMS link when its offering is unavailable", async () => {
  const sent = [];
  await notifyApprovedManagementEnrollment({
    membershipId: 44,
    frontendUrl: "https://www.molycourse.online",
    db: { query: async () => ({ rows: [{
      id: 44,
      status: "active",
      management_approval_status: "approved",
      email: "record@example.com",
      student_name: "Học viên Record",
      class_id: 6,
      class_title: "Khóa Record",
      course_id: 2,
      learning_mode: "recording",
      recording_offering_id: null,
    }] }) },
    emailSender: async (payload) => { sent.push(payload); return { success: true }; },
  });

  assert.equal(sent[0].classUrl, "https://www.molycourse.online/courses");
  assert.doesNotMatch(sent[0].classUrl, /\/lms\/courses/);
});

test("non-active or rejected Management enrollment does not send an email", async () => {
  let calls = 0;
  const result = await notifyApprovedManagementEnrollment({
    membershipId: 7,
    db: { query: async () => ({ rows: [{
      id: 7,
      status: "suspended",
      management_approval_status: "approved",
      email: "student@example.com",
    }] }) },
    emailSender: async () => { calls += 1; return { success: true }; },
  });
  assert.equal(result.sent, false);
  assert.equal(calls, 0);
});

test("email provider rejection is surfaced for operational logging", async () => {
  await assert.rejects(
    notifyApprovedManagementEnrollment({
      membershipId: 9,
      db: { query: async () => ({ rows: [{
        id: 9,
        status: "active",
        management_approval_status: "approved",
        email: "student@example.com",
        student_name: "Học viên",
        class_id: 5,
        class_title: "Lớp 01",
        course_id: 2,
      }] }) },
      emailSender: async () => ({ success: false, error: "provider unavailable" }),
    }),
    /provider unavailable/,
  );
});

test("class enrollment approval email supports Brevo sandbox mode", async () => {
  const previousKey = process.env.BREVO_API_KEY;
  process.env.BREVO_API_KEY = "";
  try {
    const result = await sendClassEnrollmentApprovedEmail({
      email: "student@example.com",
      username: "Học viên A",
      className: "Toán CSCA - Lớp 01",
      courseName: "Toán CSCA",
      instructorName: "Giảng viên A",
      classUrl: "https://www.molycourse.online/video-courses/record-class-source",
      learningMode: "recording",
    });
    assert.equal(result.success, true);
    assert.equal(result.mock, true);

    const independentResult = await sendClassEnrollmentApprovedEmail({
      email: "record-standalone@example.com",
      username: "Học viên Record",
      className: "Khóa Record Toán CSCA",
      courseName: "Khóa Record Toán CSCA",
      instructorName: "Giảng viên B",
      classUrl: "https://www.molycourse.online/video-courses/profile-88",
      learningMode: "recording",
      isIndependentRecord: true,
      grantSource: "moly_purchase",
    });
    assert.equal(independentResult.success, true);
    assert.equal(independentResult.mock, true);
  } finally {
    if (previousKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = previousKey;
  }
});

test("isDeliverableEmail filters synthetic placeholder domains", () => {
  assert.equal(isDeliverableEmail("student@gmail.com"), true);
  assert.equal(isDeliverableEmail("ext-moly-abc123@external.moly.invalid"), false);
  assert.equal(isDeliverableEmail("user@host.local"), false);
  assert.equal(isDeliverableEmail(""), false);
});

test("approved INDEPENDENT Record enrollment passes isIndependentRecord and filters deleted profiles", async () => {
  const sent = [];
  const result = await notifyApprovedManagementEnrollment({
    membershipId: 99,
    frontendUrl: "https://www.molycourse.online/",
    db: {
      query: async (sql) => {
        assert.match(sql, /vcp\.deleted_at IS NULL/);
        assert.match(sql, /ce\.video_course_profile_id/);
        return {
          rows: [{
            id: 99,
            status: "active",
            management_approval_status: "approved",
            email: "indep@example.com",
            student_name: "Trần Thị B",
            class_id: null,
            class_title: "Khóa Record Toán Độc Lập",
            course_id: 12,
            course_title: "Khóa Record Toán Độc Lập",
            instructor_name: "Cô Lan",
            learning_mode: "recording",
            recording_offering_id: "profile-77",
            recording_profile_mode: "INDEPENDENT",
          }],
        };
      },
    },
    emailSender: async (payload) => {
      sent.push(payload);
      return { success: true, messageId: "email-99" };
    },
  });

  assert.equal(result.sent, true);
  assert.equal(sent[0].isIndependentRecord, true);
  assert.equal(sent[0].classUrl, "https://www.molycourse.online/video-courses/profile-77");
});

test("notifyCourseAccessGranted emails learner when granted access to standalone INDEPENDENT Record course", async () => {
  const sent = [];
  const result = await notifyCourseAccessGranted({
    userId: 501,
    courseId: 22,
    videoCourseProfileId: 88,
    grantSource: "moly_purchase",
    frontendUrl: "https://www.molycourse.online/",
    db: {
      query: async (sql) => {
        if (sql.includes("FROM users u")) {
          return {
            rows: [{
              id: 501,
              email: "buyer@example.com",
              role: "user",
              is_locked: false,
              is_internal_test_account: false,
              student_name: "Lê Minh C",
            }],
          };
        }
        if (sql.includes("FROM courses c")) {
          return {
            rows: [{
              id: 22,
              slug: "record-toan-csca",
              course_title: "Khóa Record Toán CSCA",
              author_name: "Thầy Đức",
            }],
          };
        }
        if (sql.includes("FROM video_course_profiles vcp")) {
          return {
            rows: [{
              id: 88,
              course_id: 22,
              management_class_id: null,
              mode: "INDEPENDENT",
              source_live_class_id: null,
              offering_id: "profile-88",
              alias_title: null,
              source_instructor_name: null,
            }],
          };
        }
        return { rows: [] };
      },
    },
    emailSender: async (payload) => {
      sent.push(payload);
      return { success: true, messageId: "moly-grant-88" };
    },
  });

  assert.equal(result.sent, true);
  assert.equal(result.kind, "independent_record");
  assert.equal(sent.length, 1);
  assert.deepEqual(sent[0], {
    email: "buyer@example.com",
    username: "Lê Minh C",
    className: "Khóa Record Toán CSCA",
    courseName: "Khóa Record Toán CSCA",
    instructorName: "Thầy Đức",
    classUrl: "https://www.molycourse.online/video-courses/profile-88",
    learningMode: "recording",
    isIndependentRecord: true,
    grantSource: "moly_purchase",
  });
});

test("notifyCourseAccessGranted skips sending duplicate email when membership approval is still pending", async () => {
  let calls = 0;
  const result = await notifyCourseAccessGranted({
    userId: 502,
    courseId: 22,
    skipIfPendingMembershipApproval: true,
    db: {
      query: async (sql) => {
        if (sql.includes("FROM users u")) {
          return {
            rows: [{
              id: 502,
              email: "pending@example.com",
              role: "user",
              is_locked: false,
              is_internal_test_account: false,
              student_name: "Học viên chờ duyệt",
            }],
          };
        }
        if (sql.includes("FROM class_enrollments ce")) {
          return { rows: [{ "?column?": 1 }] };
        }
        return { rows: [] };
      },
    },
    emailSender: async () => {
      calls += 1;
      return { success: true };
    },
  });

  assert.equal(result.sent, false);
  assert.equal(result.reason, "pending_membership_approval");
  assert.equal(calls, 0);
});

test("notifyCourseAccessGranted skips synthetic .invalid emails and internal test accounts", async () => {
  let calls = 0;
  const syntheticRes = await notifyCourseAccessGranted({
    userId: 503,
    courseId: 22,
    db: {
      query: async () => ({
        rows: [{
          id: 503,
          email: "ext-moly-12345@external.moly.invalid",
          role: "user",
          is_locked: false,
          is_internal_test_account: false,
          student_name: "External User",
        }],
      }),
    },
    emailSender: async () => {
      calls += 1;
      return { success: true };
    },
  });
  assert.equal(syntheticRes.sent, false);
  assert.equal(calls, 0);
});

test("notifyCourseAccessGranted sends Live class link when admin adds learner directly", async () => {
  const sent = [];
  const result = await notifyCourseAccessGranted({
    userId: 504,
    courseId: 10,
    liveClassId: 33,
    learningMode: "live",
    grantSource: "admin_direct",
    frontendUrl: "https://www.molycourse.online",
    db: {
      query: async (sql) => {
        if (sql.includes("FROM users u")) {
          return {
            rows: [{
              id: 504,
              email: "direct@example.com",
              role: "user",
              is_locked: false,
              is_internal_test_account: false,
              student_name: "Học viên Live",
            }],
          };
        }
        if (sql.includes("FROM courses c")) {
          return {
            rows: [{
              id: 10,
              slug: "toan-csca",
              course_title: "Toán CSCA",
              author_name: "Thầy A",
            }],
          };
        }
        if (sql.includes("FROM live_classes lc")) {
          return {
            rows: [{
              id: 33,
              title: "Toán CSCA - Lớp 01",
              course_id: 10,
              instructor_name: "Thầy Đức",
            }],
          };
        }
        return { rows: [] };
      },
    },
    emailSender: async (payload) => {
      sent.push(payload);
      return { success: true, messageId: "admin-live-33" };
    },
  });

  assert.equal(result.sent, true);
  assert.equal(result.kind, "live_class");
  assert.equal(sent[0].classUrl, "https://www.molycourse.online/lms/courses/10/classes/33");
  assert.equal(sent[0].grantSource, "admin_direct");
});

test("Record enrollment emails use learner-facing wording for both course types", async () => {
  const previousKey = process.env.BREVO_API_KEY;
  const previousFetch = globalThis.fetch;
  const messages = [];
  process.env.BREVO_API_KEY = "test-api-key-long-enough";
  globalThis.fetch = async (_url, options) => {
    messages.push(JSON.parse(options.body));
    return { ok: true, json: async () => ({ messageId: "test-message" }) };
  };
  try {
    for (const isIndependentRecord of [true, false]) {
      await sendClassEnrollmentApprovedEmail({
        email: "student@example.com",
        username: "Học viên",
        className: isIndependentRecord ? "Toán - độc lập" : "Toán - kế thừa",
        courseName: "Toán CSCA (Mirror)",
        classUrl: "https://example.com/course",
        learningMode: "recording",
        isIndependentRecord,
      });
    }
    for (const message of messages) {
      for (const content of [message.subject, message.htmlContent, message.textContent]) {
        assert.doesNotMatch(content, /độc\s+lập|kế\s+thừa|\b(?:independent|inherited|mirror|internal)\b/i);
        assert.match(content, /Toán/);
      }
      assert.match(message.htmlContent, /Học qua bản ghi \(Record\)/);
      assert.match(message.textContent, /Học qua bản ghi \(Record\)/);
    }
  } finally {
    if (previousKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = previousKey;
    globalThis.fetch = previousFetch;
  }
});
