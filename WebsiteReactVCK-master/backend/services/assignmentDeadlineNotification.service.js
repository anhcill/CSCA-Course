import { query } from "../db/connect.js";
import { createNotification } from "./notification.service.js";
import {
  escapeEmailHtml,
  getEffectiveFrontendUrl,
  isDeliverableEmail,
  isRealDeliverySuccess,
  runWithConcurrency,
  sendHomeworkAssignedEmail,
  sendHomeworkDueReminderEmail,
  sendNotificationEmail,
} from "./brevoEmail.service.js";

const HOUR_MS = 60 * 60 * 1000;
const MAX_REMINDER_ASSIGNMENTS = 200;
const TWELVE_HOURS_MS = 12 * HOUR_MS;
const EMAIL_SEND_CONCURRENCY = 5;
const MAX_REMINDER_RETRIES = 5;
const REMINDER_BACKOFF_MINUTES = [5, 15, 30, 60, 120];

const formatDeadline = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "chưa xác định";
  return date.toLocaleString("vi-VN", {
    timeZone: "Asia/Ho_Chi_Minh",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

export const getDeadlineReminderStage = (dueDate, now = Date.now()) => {
  const dueAt = new Date(dueDate).getTime();
  if (Number.isNaN(dueAt)) return null;
  const remainingMs = dueAt - now;
  if (remainingMs <= 0 && remainingMs >= -48 * HOUR_MS) return "overdue";
  if (remainingMs > 0 && remainingMs <= 3 * HOUR_MS) return "urgent";
  if (remainingMs > 3 * HOUR_MS && remainingMs <= 24 * HOUR_MS) return "due_soon";
  return null;
};

export const isTwelveHourReminderDue = (dueDate, now = Date.now()) => {
  const dueAt = new Date(dueDate).getTime();
  const nowAt = now instanceof Date ? now.getTime() : Number(now);
  if (Number.isNaN(dueAt) || !Number.isFinite(nowAt)) return false;
  const remainingMs = dueAt - nowAt;
  return remainingMs > 0 && remainingMs <= TWELVE_HOURS_MS;
};

const reminderCopy = (assignment, stage) => {
  const deadline = formatDeadline(assignment.due_date);
  if (stage === "overdue") {
    return {
      title: `Đã quá hạn: ${assignment.title}`,
      message: `Bài “${assignment.title}” đã đến hạn lúc ${deadline}. Hãy liên hệ giảng viên nếu cần hỗ trợ.`,
      eventType: "assignment.overdue",
    };
  }
  if (stage === "urgent") {
    return {
      title: `Sắp hết giờ nộp: ${assignment.title}`,
      message: `Bài “${assignment.title}” sẽ đến hạn lúc ${deadline}. Vui lòng nộp bài ngay để tránh trễ hạn.`,
      eventType: "assignment.due_urgent",
    };
  }
  return {
    title: `Sắp đến hạn: ${assignment.title}`,
    message: `Bài “${assignment.title}” sẽ đến hạn lúc ${deadline}. Hãy chủ động hoàn thành trước hạn.`,
    eventType: "assignment.due_soon",
  };
};

const assignmentLink = (assignmentId) => `/lms/assignment/${assignmentId}/submit`;
const quizLink = (quizId) => `/lms/quiz/${quizId}`;

const getAssignmentAudience = async ({ assignmentId, excludeSubmitted = false, db = { query } }) => {
  const result = await db.query(
    `WITH target AS (
       SELECT a.id, a.course_id, a.live_class_id,
              COALESCE(a.course_id, lc.course_id) AS resolved_course_id,
              COALESCE(c.is_published, class_course.is_published, TRUE) AS course_is_published,
              COALESCE(c.is_management_managed, class_course.is_management_managed, FALSE) AS course_is_management_managed
       FROM assignments a
       LEFT JOIN courses c ON c.id = a.course_id
       LEFT JOIN live_classes lc ON lc.id = a.live_class_id
       LEFT JOIN courses class_course ON class_course.id = lc.course_id
       WHERE a.id = $1
     )
     SELECT DISTINCT u.id AS user_id
     FROM target a
     JOIN users u ON u.role = 'user'
     WHERE (
       (
         a.resolved_course_id IS NOT NULL
         AND a.course_is_published = TRUE
         AND (
           EXISTS (
             SELECT 1 FROM lms_access_grants g
             WHERE g.user_id = u.id AND g.course_id = a.resolved_course_id
               AND g.access_status = 'active' AND g.valid_from <= NOW()
               AND (g.valid_until IS NULL OR g.valid_until > NOW())
           )
           OR (
             a.course_is_management_managed = FALSE
             AND (
               EXISTS (
                 SELECT 1 FROM enrollments e
                 WHERE e.user_id = u.id AND e.course_id = a.resolved_course_id AND e.status = 'active'
               )
               OR EXISTS (
                 SELECT 1
                 FROM class_enrollments course_enrollment
                 JOIN live_classes course_class ON course_class.id = course_enrollment.live_class_id
                 WHERE course_enrollment.user_id = u.id AND course_class.course_id = a.resolved_course_id
                   AND course_enrollment.status = 'active' AND course_class.status = 'active'
               )
             )
           )
         )
       )
       OR (a.resolved_course_id IS NULL AND a.live_class_id IS NOT NULL)
     )
       AND (
         a.live_class_id IS NULL
         OR EXISTS (
           SELECT 1 FROM class_enrollments class_enrollment
           JOIN live_classes scoped_class ON scoped_class.id = class_enrollment.live_class_id
           WHERE class_enrollment.live_class_id = a.live_class_id
             AND class_enrollment.user_id = u.id
             AND class_enrollment.status = 'active'
             AND scoped_class.status = 'active'
         )
       )
       AND (
         $2::boolean = FALSE
         OR NOT EXISTS (
           SELECT 1 FROM assignment_submissions submitted
           WHERE submitted.assignment_id = a.id AND submitted.user_id = u.id AND NOT submitted.return_requested
         )
       )`,
    [assignmentId, excludeSubmitted],
  );
  return result.rows.map((row) => row.user_id).filter(Boolean);
};

const getAssignmentForNotification = async (assignmentId, db = { query }) => {
  const result = await db.query(
    `SELECT a.id, a.title, a.description, a.assignment_type, a.max_score, a.due_date,
            a.course_id, a.live_class_id, a.class_session_id,
            COALESCE(c.title, c.name, class_course.title, class_course.name) AS course_title,
            lc.title AS class_title,
            cs.title AS session_title,
            COALESCE(NULLIF(lc.teacher_display_name, ''), instructor.username) AS instructor_name
     FROM assignments a
     LEFT JOIN courses c ON c.id = a.course_id
     LEFT JOIN live_classes lc ON lc.id = a.live_class_id
     LEFT JOIN courses class_course ON class_course.id = lc.course_id
     LEFT JOIN class_sessions cs ON cs.id = a.class_session_id
     LEFT JOIN users instructor ON instructor.id = COALESCE(a.instructor_id, lc.instructor_id)
     WHERE a.id = $1`,
    [assignmentId],
  );
  return result.rows[0] || null;
};

const getRecipientEmailProfiles = async (userIds, db = { query }) => {
  if (!Array.isArray(userIds) || userIds.length === 0) return [];
  const result = await db.query(
    `SELECT u.id AS user_id, u.email, u.username,
            COALESCE(NULLIF(sp.full_name, ''), u.username, u.email) AS display_name,
            COALESCE(u.is_internal_test_account, FALSE) AS is_internal_test_account,
            COALESCE(u.is_locked, FALSE) AS is_locked
     FROM users u
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     WHERE u.id = ANY($1::bigint[])
       AND COALESCE(u.is_internal_test_account, FALSE) = FALSE
       AND COALESCE(u.is_locked, FALSE) = FALSE
       AND u.email IS NOT NULL
       AND TRIM(u.email) <> ''`,
    [userIds],
  );
  return result.rows.filter(
    (row) => !row.is_internal_test_account && !row.is_locked && isDeliverableEmail(row.email),
  );
};

const notifyAudience = async ({
  assignment,
  recipients,
  title,
  message,
  eventType,
  actorId = null,
  dedupePrefix,
  data = {},
  notificationCreator = createNotification,
}) => {
  let delivered = 0;
  const newlyNotifiedUserIds = [];
  for (const userId of recipients) {
    const notification = await notificationCreator({
      userId,
      title,
      message,
      eventType,
      linkUrl: assignmentLink(assignment.id),
      data: { assignmentId: assignment.id, dueDate: assignment.due_date || null, ...data },
      actorId,
      dedupeKey: `${dedupePrefix}:user:${userId}`,
    });
    if (notification && !notification._deduped) {
      delivered += 1;
      newlyNotifiedUserIds.push(userId);
    }
  }
  return { delivered, newlyNotifiedUserIds };
};

export const notifyAssignmentPublished = async ({
  assignmentId,
  actorId,
  db = { query },
  emailSender = sendHomeworkAssignedEmail,
  notificationCreator = createNotification,
}) => {
  try {
    const assignment = await getAssignmentForNotification(assignmentId, db);
    if (!assignment) return 0;
    const recipients = await getAssignmentAudience({ assignmentId, db });
    const deadline = assignment.due_date ? ` Hạn nộp: ${formatDeadline(assignment.due_date)}.` : " Chưa đặt hạn nộp.";
    const { delivered, newlyNotifiedUserIds } = await notifyAudience({
      assignment,
      recipients,
      title: `Bài tập về nhà mới: ${assignment.title}`,
      message: `Bạn có bài tập về nhà mới “${assignment.title}”.${deadline}`,
      eventType: "assignment.published",
      actorId,
      dedupePrefix: `assignment:${assignment.id}:published`,
      data: { kind: "published", activityScope: "homework" },
      notificationCreator,
    });

    // Only email users who were newly notified (never re-email duplicates when already published)
    const targetEmailUserIds = newlyNotifiedUserIds;
    if (targetEmailUserIds.length > 0 && typeof emailSender === "function") {
      const profiles = await getRecipientEmailProfiles(targetEmailUserIds, db);
      const frontendUrl = getEffectiveFrontendUrl();
      const actionUrl = `${frontendUrl}${assignmentLink(assignment.id)}`;
      await runWithConcurrency(profiles, EMAIL_SEND_CONCURRENCY, async (profile) => {
        try {
          await emailSender(
            {
              email: profile.email,
              username: profile.display_name || profile.username,
              homeworkKind: "assignment",
              assignmentType: assignment.assignment_type || "homework",
              title: assignment.title,
              description: assignment.description || "",
              dueDate: assignment.due_date || null,
              classTitle: assignment.class_title || null,
              courseTitle: assignment.course_title || null,
              sessionTitle: assignment.session_title || null,
              instructorName: assignment.instructor_name || null,
              maxScore: assignment.max_score ?? null,
              actionUrl,
            },
            {
              category: "homework_assigned",
              eventType: "assignment.published",
              triggerSource: "web",
              recipientUserId: profile.user_id,
              recipientRole: "student",
              liveClassId: assignment.live_class_id || null,
              classTitle: assignment.class_title || null,
              courseId: assignment.course_id || null,
              courseTitle: assignment.course_title || null,
              classSessionId: assignment.class_session_id || null,
              sessionTitle: assignment.session_title || null,
              entityType: "assignment",
              entityId: assignment.id,
              entityTitle: assignment.title,
              actionUrl,
              actorUserId: actorId || null,
              reasonLabel: "Giao bài tập về nhà mới",
            },
          );
        } catch (emailErr) {
          console.error(`[AssignmentDeadlineNotification] Homework email failed for ${profile.email}:`, emailErr.message);
        }
      });
    }

    return delivered;
  } catch (error) {
    console.error("[AssignmentDeadlineNotification] Could not notify assignment publication:", error);
    return 0;
  }
};

const hasDeliveredOutboxEmail = async (db, dedupeKey) => {
  try {
    const existing = await db.query(
      `SELECT status FROM notification_outbox WHERE dedupe_key = $1 ORDER BY id DESC LIMIT 1`,
      [dedupeKey],
    );
    return existing?.rows?.[0]?.status === "delivered";
  } catch {
    return false;
  }
};

const recordDeliveredOutboxEmail = async (db, { eventType, userId, dedupeKey, payload, actorId = null }) => {
  try {
    await db.query(
      `INSERT INTO notification_outbox (event_type, recipient_ids, payload, dedupe_key, actor_id, status, delivered_at)
       VALUES ($1, $2::bigint[], $3::jsonb, $4, $5, 'delivered', NOW())
       ON CONFLICT DO NOTHING`,
      [eventType, [userId], JSON.stringify(payload || {}), dedupeKey, actorId],
    );
  } catch {
    // Non-fatal in mock/unit-test DBs without notification_outbox
  }
};

export const notifyHomeworkQuizPublished = async ({
  quizId,
  actorId = null,
  db = { query },
  emailSender = sendHomeworkAssignedEmail,
  triggerSource = "web",
  category = "quiz_published",
  reasonLabel = null,
}) => {
  try {
    const quizResult = await db.query(
      `SELECT q.id, q.title, q.description, q.activity_scope, q.status, q.due_date,
              q.duration_minutes, q.passing_score, q.attempt_limit,
              q.course_id, q.live_class_id, q.class_session_id,
              COALESCE(c.title, c.name, class_course.title, class_course.name) AS course_title,
              lc.title AS class_title,
              cs.title AS session_title,
              COALESCE(NULLIF(lc.teacher_display_name, ''), instructor.username) AS instructor_name
       FROM quizzes q
       LEFT JOIN courses c ON c.id = q.course_id
       LEFT JOIN live_classes lc ON lc.id = q.live_class_id
       LEFT JOIN courses class_course ON class_course.id = lc.course_id
       LEFT JOIN class_sessions cs ON cs.id = q.class_session_id
       LEFT JOIN users instructor ON instructor.id = COALESCE(q.instructor_id, lc.instructor_id)
       WHERE q.id = $1`,
      [quizId],
    );
    const quiz = quizResult.rows[0];
    if (!quiz || quiz.activity_scope !== "homework" || quiz.status !== "PUBLISHED") {
      return { emailed: 0, skipped: true };
    }

    let profiles = [];
    if (quiz.live_class_id) {
      const classMembers = await db.query(
        `SELECT DISTINCT u.id AS user_id, u.email, u.username,
                COALESCE(NULLIF(sp.full_name, ''), u.username, u.email) AS display_name,
                COALESCE(ce.is_internal_test, FALSE) AS is_internal_test,
                COALESCE(u.is_internal_test_account, FALSE) AS is_internal_test_account,
                COALESCE(u.is_locked, FALSE) AS is_locked
         FROM class_enrollments ce
         JOIN live_classes lc ON lc.id = ce.live_class_id
         LEFT JOIN courses c ON c.id = lc.course_id
         JOIN users u ON u.id = ce.user_id
         LEFT JOIN student_profiles sp ON sp.user_id = u.id
         WHERE ce.live_class_id = $1
           AND ce.status = 'active'
           AND COALESCE(ce.is_internal_test, FALSE) = FALSE
           AND COALESCE(u.is_internal_test_account, FALSE) = FALSE
           AND COALESCE(u.is_locked, FALSE) = FALSE
           AND u.email IS NOT NULL
           AND TRIM(u.email) <> ''
           AND (
             COALESCE(c.is_management_managed, FALSE) = FALSE
             OR EXISTS (
               SELECT 1 FROM lms_access_grants g
               WHERE g.user_id = u.id AND g.course_id = lc.course_id
                 AND g.access_status = 'active' AND g.valid_from <= NOW()
                 AND (g.valid_until IS NULL OR g.valid_until > NOW())
             )
           )`,
        [quiz.live_class_id],
      );
      profiles = classMembers.rows;
    } else if (quiz.course_id) {
      const courseMembers = await db.query(
        `SELECT DISTINCT u.id AS user_id, u.email, u.username,
                COALESCE(NULLIF(sp.full_name, ''), u.username, u.email) AS display_name,
                COALESCE(u.is_internal_test_account, FALSE) AS is_internal_test_account,
                COALESCE(u.is_locked, FALSE) AS is_locked
         FROM users u
         LEFT JOIN student_profiles sp ON sp.user_id = u.id
         WHERE u.role = 'user'
           AND COALESCE(u.is_internal_test_account, FALSE) = FALSE
           AND COALESCE(u.is_locked, FALSE) = FALSE
           AND u.email IS NOT NULL
           AND TRIM(u.email) <> ''
           AND (
             EXISTS (
               SELECT 1 FROM lms_access_grants g
               WHERE g.user_id = u.id AND g.course_id = $1
                 AND g.access_status = 'active' AND g.valid_from <= NOW()
                 AND (g.valid_until IS NULL OR g.valid_until > NOW())
             )
             OR EXISTS (
               SELECT 1 FROM enrollments e
               WHERE e.user_id = u.id AND e.course_id = $1 AND e.status = 'active'
             )
           )`,
        [quiz.course_id],
      );
      profiles = courseMembers.rows;
    }

    profiles = profiles.filter(
      (p) => !p.is_internal_test && !p.is_internal_test_account && !p.is_locked && isDeliverableEmail(p.email),
    );

    if (profiles.length === 0 || typeof emailSender !== "function") {
      return { emailed: 0, skipped: false };
    }

    const frontendUrl = getEffectiveFrontendUrl();
    const actionUrl = `${frontendUrl}${quizLink(quiz.id)}`;
    let emailed = 0;

    await runWithConcurrency(profiles, EMAIL_SEND_CONCURRENCY, async (profile) => {
      const emailDedupeKey = `quiz:${quiz.id}:published:email:user:${profile.user_id}`;
      if (await hasDeliveredOutboxEmail(db, emailDedupeKey)) return;
      try {
        const delivery = await emailSender(
          {
            email: profile.email,
            username: profile.display_name || profile.username,
            homeworkKind: "quiz",
            assignmentType: "quiz",
            title: quiz.title,
            description: quiz.description || "",
            dueDate: quiz.due_date || null,
            classTitle: quiz.class_title || null,
            courseTitle: quiz.course_title || null,
            sessionTitle: quiz.session_title || null,
            instructorName: quiz.instructor_name || null,
            durationMinutes: quiz.duration_minutes ?? null,
            attemptLimit: quiz.attempt_limit ?? null,
            passingScore: quiz.passing_score ?? null,
            actionUrl,
          },
          {
            category,
            eventType: "quiz.published",
            triggerSource,
            recipientUserId: profile.user_id,
            recipientRole: "student",
            liveClassId: quiz.live_class_id || null,
            classTitle: quiz.class_title || null,
            courseId: quiz.course_id || null,
            courseTitle: quiz.course_title || null,
            classSessionId: quiz.class_session_id || null,
            sessionTitle: quiz.session_title || null,
            entityType: "quiz",
            entityId: quiz.id,
            entityTitle: quiz.title,
            actionUrl,
            actorUserId: actorId || null,
            reasonLabel: reasonLabel || "Công bố Quiz về nhà mới cho học viên",
          },
        );
        if (isRealDeliverySuccess(delivery)) {
          emailed += 1;
          await recordDeliveredOutboxEmail(db, {
            eventType: "quiz.published.email",
            userId: profile.user_id,
            dedupeKey: emailDedupeKey,
            actorId,
            payload: { quizId: quiz.id, userId: profile.user_id, providerMessageId: delivery?.messageId || null },
          });
        } else {
          console.error(
            `[AssignmentDeadlineNotification] Homework quiz email rejected for ${profile.email}:`,
            delivery?.mock ? "mock mode in production" : delivery?.error || "unknown delivery error",
          );
        }
      } catch (emailErr) {
        console.error(`[AssignmentDeadlineNotification] Homework quiz email failed for ${profile.email}:`, emailErr.message);
      }
    });

    return { emailed, skipped: false };
  } catch (error) {
    console.error("[AssignmentDeadlineNotification] Could not notify homework quiz publication:", error);
    return { emailed: 0, error: error?.message || "unknown" };
  }
};

/**
 * Thông báo cho giảng viên phụ trách lớp khi Admin / người khác công bố Quiz mới cho lớp.
 * Không tự gửi lại cho chính người bấm công bố (actorId).
 */
export const notifyTeachersQuizPublished = async ({
  quizId,
  actorId = null,
  db = { query },
  emailSender = sendNotificationEmail,
  notificationCreator = createNotification,
}) => {
  try {
    const quizResult = await db.query(
      `SELECT q.id, q.title, q.activity_scope, q.status, q.due_date, q.available_from, q.available_until,
              q.duration_minutes, q.attempt_limit, q.course_id, q.live_class_id, q.class_session_id,
              COALESCE(c.title, c.name, class_course.title, class_course.name) AS course_title,
              lc.title AS class_title,
              cs.title AS session_title
       FROM quizzes q
       LEFT JOIN courses c ON c.id = q.course_id
       LEFT JOIN live_classes lc ON lc.id = q.live_class_id
       LEFT JOIN courses class_course ON class_course.id = lc.course_id
       LEFT JOIN class_sessions cs ON cs.id = q.class_session_id
       WHERE q.id = $1`,
      [quizId],
    );
    const quiz = quizResult.rows[0];
    if (!quiz || !quiz.live_class_id || quiz.status !== "PUBLISHED") {
      return { notified: 0, emailed: 0 };
    }

    const teacherRes = await db.query(
      `WITH candidate_teachers AS (
         SELECT instructor_id AS user_id FROM live_classes WHERE id = $1 AND instructor_id IS NOT NULL
         UNION
         SELECT teacher_id AS user_id FROM class_teachers WHERE live_class_id = $1 AND status = 'active'
       )
       SELECT DISTINCT u.id AS user_id, u.email,
              COALESCE(NULLIF(u.management_display_name, ''), u.username, u.email) AS display_name
       FROM candidate_teachers ct
       JOIN users u ON u.id = ct.user_id
       WHERE COALESCE(u.is_locked, FALSE) = FALSE
         AND COALESCE(u.is_internal_test_account, FALSE) = FALSE
         AND u.email IS NOT NULL AND TRIM(u.email) <> ''`,
      [quiz.live_class_id],
    );

    const seenEmails = new Set();
    const teachers = [];
    for (const row of teacherRes.rows) {
      if (actorId && Number(row.user_id) === Number(actorId)) continue;
      const normEmail = String(row.email || "").trim().toLowerCase();
      if (!isDeliverableEmail(normEmail) || seenEmails.has(normEmail)) continue;
      seenEmails.add(normEmail);
      teachers.push(row);
    }

    if (teachers.length === 0) return { notified: 0, emailed: 0 };

    const frontendUrl = getEffectiveFrontendUrl();
    const teacherLink = `/lms/teacher/quizzes?classId=${quiz.live_class_id}`;
    const actionUrl = `${frontendUrl}${teacherLink}`;
    const closeText = quiz.due_date || quiz.available_until
      ? formatDeadline(quiz.due_date || quiz.available_until)
      : "Chưa đặt hạn";
    const openText = quiz.available_from ? formatDeadline(quiz.available_from) : "Mở ngay";
    const title = `Quiz mới đã công bố: ${quiz.title} (${quiz.class_title || `Lớp #${quiz.live_class_id}`})`;
    const plainMessage = `Quiz "${quiz.title}" vừa được công bố cho lớp ${quiz.class_title || `#${quiz.live_class_id}`}. Thời lượng: ${quiz.duration_minutes || 0} phút · Tối đa ${quiz.attempt_limit || 1} lượt · Mở: ${openText} · Hạn đóng: ${closeText}.`;
    const htmlBody = `<p style="margin:0 0 12px 0;">Hệ thống vừa công bố bài Quiz <strong>${escapeEmailHtml(quiz.title)}</strong> cho lớp <strong>${escapeEmailHtml(quiz.class_title || `#${quiz.live_class_id}`)}</strong>:</p><ul style="margin:0;padding-left:18px;line-height:1.8;">${quiz.session_title ? `<li><strong>Buổi học:</strong> ${escapeEmailHtml(quiz.session_title)}</li>` : ""}<li><strong>Thời lượng:</strong> ${Number(quiz.duration_minutes) > 0 ? `${Number(quiz.duration_minutes)} phút` : "Không giới hạn"} • <strong>Số lượt:</strong> tối đa ${Number(quiz.attempt_limit) || 1} lượt</li><li><strong>Mở đề:</strong> ${escapeEmailHtml(openText)} • <strong>Hạn đóng:</strong> ${escapeEmailHtml(closeText)}</li></ul>`;

    let notified = 0;
    let emailed = 0;

    await runWithConcurrency(teachers, EMAIL_SEND_CONCURRENCY, async (teacher) => {
      const notif = await notificationCreator({
        userId: teacher.user_id,
        title,
        message: plainMessage,
        eventType: "quiz.published",
        linkUrl: teacherLink,
        data: { quizId: quiz.id, liveClassId: quiz.live_class_id, classSessionId: quiz.class_session_id },
        actorId,
        dedupeKey: `quiz:${quiz.id}:published:teacher:${teacher.user_id}`,
      }).catch(() => null);
      if (notif && !notif._deduped) notified += 1;

      const emailDedupeKey = `quiz:${quiz.id}:published:teacher_email:user:${teacher.user_id}`;
      if (await hasDeliveredOutboxEmail(db, emailDedupeKey)) return;

      try {
        const delivery = await emailSender(
          {
            email: teacher.email,
            username: teacher.display_name,
            title,
            message: plainMessage,
            htmlBody,
            actionUrl,
            actionText: "Mở quản lý Quiz của lớp →",
          },
          {
            category: "quiz_published",
            eventType: "quiz.published_teacher",
            triggerSource: "web",
            recipientUserId: teacher.user_id,
            recipientRole: "teacher",
            liveClassId: quiz.live_class_id,
            classTitle: quiz.class_title || null,
            courseId: quiz.course_id || null,
            courseTitle: quiz.course_title || null,
            classSessionId: quiz.class_session_id || null,
            sessionTitle: quiz.session_title || null,
            entityType: "quiz",
            entityId: quiz.id,
            entityTitle: quiz.title,
            actionUrl,
            actorUserId: actorId || null,
            reasonLabel: "Thông báo giảng viên phụ trách có Quiz mới được công bố",
          },
        );
        if (isRealDeliverySuccess(delivery)) {
          emailed += 1;
          await recordDeliveredOutboxEmail(db, {
            eventType: "quiz.published.teacher_email",
            userId: teacher.user_id,
            dedupeKey: emailDedupeKey,
            actorId,
            payload: { quizId: quiz.id, userId: teacher.user_id, providerMessageId: delivery?.messageId || null },
          });
        }
      } catch (err) {
        console.error(`[AssignmentDeadlineNotification] Teacher quiz email failed for ${teacher.email}:`, err.message);
      }
    });

    return { notified, emailed };
  } catch (error) {
    console.error("[AssignmentDeadlineNotification] Could not notify teachers on quiz publication:", error);
    return { notified: 0, emailed: 0 };
  }
};

export const notifyAssignmentDeadlineChanged = async ({ assignmentId, actorId, db = { query } }) => {
  try {
    const assignment = await getAssignmentForNotification(assignmentId, db);
    if (!assignment) return 0;
    const recipients = await getAssignmentAudience({ assignmentId, db });
    const dueKey = assignment.due_date ? new Date(assignment.due_date).toISOString() : "none";
    const deadline = assignment.due_date ? formatDeadline(assignment.due_date) : "đã được gỡ bỏ";
    const { delivered } = await notifyAudience({
      assignment,
      recipients,
      title: `Cập nhật hạn nộp: ${assignment.title}`,
      message: `Hạn nộp bài “${assignment.title}” ${assignment.due_date ? `đã đổi thành ${deadline}` : deadline}.`,
      eventType: "assignment.deadline_updated",
      actorId,
      dedupePrefix: `assignment:${assignment.id}:deadline:${dueKey}`,
      data: { kind: "deadline_updated" },
    });
    return delivered;
  } catch (error) {
    console.error("[AssignmentDeadlineNotification] Could not notify deadline change:", error);
    return 0;
  }
};

const deliverTwelveHourHomeworkReminder = async ({
  db,
  target,
  emailSender,
  notificationCreator,
}) => {
  if (!target?.userId || !target?.email || !target?.dueDate || !isDeliverableEmail(target.email)) {
    return { emailed: 0, notified: 0 };
  }
  const dueKey = new Date(target.dueDate).toISOString();
  const dedupeBase = `${target.kind}:${target.itemId}:user:${target.userId}:due:${dueKey}:12h`;
  const emailDedupeKey = `${dedupeBase}:email`;
  const notificationDedupeKey = `${dedupeBase}:notification`;

  const existingDelivery = await db.query(
    `SELECT id, status, COALESCE(retry_count, 0) AS retry_count, next_attempt_at
     FROM notification_outbox
     WHERE dedupe_key = $1 ORDER BY id DESC LIMIT 1`,
    [emailDedupeKey],
  );
  const existingRow = existingDelivery.rows[0];
  if (existingRow?.status === "delivered") return { emailed: 0, notified: 0 };
  if (existingRow?.status === "failed") {
    const retries = Number(existingRow.retry_count || 0);
    if (retries >= MAX_REMINDER_RETRIES) return { emailed: 0, notified: 0 };
    if (existingRow.next_attempt_at && new Date(existingRow.next_attempt_at).getTime() > Date.now()) {
      return { emailed: 0, notified: 0 };
    }
  }

  let outboxId = existingRow?.id;
  const previousRetryCount = Number(existingRow?.retry_count || 0);
  if (outboxId) {
    await db.query(
      `UPDATE notification_outbox
       SET status = 'pending', payload = $2::jsonb
       WHERE id = $1`,
      [outboxId, JSON.stringify({ kind: target.kind, itemId: target.itemId, userId: target.userId, dueDate: dueKey })],
    );
  } else {
    const inserted = await db.query(
      `INSERT INTO notification_outbox
         (event_type, recipient_ids, payload, dedupe_key, status)
       VALUES ($1, $2::bigint[], $3::jsonb, $4, 'pending')
       RETURNING id`,
      [
        target.kind === "quiz" ? "quiz.due_12h" : "assignment.due_12h",
        [target.userId],
        JSON.stringify({ kind: target.kind, itemId: target.itemId, userId: target.userId, dueDate: dueKey }),
        emailDedupeKey,
      ],
    );
    outboxId = inserted.rows[0]?.id;
  }

  let notified = 0;
  const existingNotification = await db.query(
    "SELECT id FROM notifications WHERE user_id = $1 AND dedupe_key = $2 LIMIT 1",
    [target.userId, notificationDedupeKey],
  );
  if (!existingNotification.rows[0]) {
    const notification = await notificationCreator({
      userId: target.userId,
      title: `Nhắc nhẹ: ${target.title} sắp đến hạn`,
      message: `Bạn chưa nộp bài này. Hạn hoàn thành: ${formatDeadline(target.dueDate)}. Vào làm khi thuận tiện nhé!`,
      eventType: target.kind === "quiz" ? "quiz.due_12h" : "assignment.due_12h",
      linkUrl: target.linkPath,
      data: { kind: "due_12h", itemId: target.itemId, dueDate: dueKey },
      dedupeKey: notificationDedupeKey,
    });
    if (notification && !notification._deduped) notified = 1;
  }

  const actionUrl = `${getEffectiveFrontendUrl()}${target.linkPath}`;
  try {
    const delivery = await emailSender(
      {
        email: target.email,
        username: target.displayName,
        homeworkKind: target.kind,
        title: target.title,
        dueDate: target.dueDate,
        classTitle: target.classTitle,
        courseTitle: target.courseTitle,
        sessionTitle: target.sessionTitle,
        actionUrl,
      },
      {
        category: target.kind === "quiz" ? "quiz_reminder_12h" : "assignment_reminder_12h",
        eventType: target.kind === "quiz" ? "quiz.due_12h" : "assignment.due_12h",
        triggerSource: "worker",
        recipientUserId: target.userId,
        recipientRole: "student",
        liveClassId: target.liveClassId || null,
        classTitle: target.classTitle || null,
        courseId: target.courseId || null,
        courseTitle: target.courseTitle || null,
        classSessionId: target.classSessionId || null,
        sessionTitle: target.sessionTitle || null,
        entityType: target.kind,
        entityId: target.itemId,
        entityTitle: target.title,
        actionUrl,
        reasonLabel: target.kind === "quiz"
          ? "Nhắc hạn nộp Quiz về nhà (trước 12 giờ)"
          : "Nhắc hạn nộp Bài tập về nhà (trước 12 giờ)",
        metadata: { dueDate: dueKey, outboxId },
      },
    );
    if (delivery?.success !== true || delivery?.mock === true) {
      throw new Error(delivery?.mock ? "Email provider is in mock mode" : delivery?.error || "Email provider rejected reminder");
    }
    await db.query(
      `UPDATE notification_outbox
       SET status = 'delivered', delivered_at = NOW(), next_attempt_at = NULL, payload = payload || $2::jsonb
       WHERE id = $1`,
      [outboxId, JSON.stringify({ providerMessageId: delivery.messageId || null })],
    );
    return { emailed: 1, notified };
  } catch (error) {
    const nextRetryCount = previousRetryCount + 1;
    const backoffMinutes = REMINDER_BACKOFF_MINUTES[Math.min(nextRetryCount - 1, REMINDER_BACKOFF_MINUTES.length - 1)];
    const nextAttemptAt = new Date(Date.now() + backoffMinutes * 60 * 1000);
    await db.query(
      `UPDATE notification_outbox
       SET status = 'failed',
           retry_count = $2,
           next_attempt_at = $3,
           payload = payload || $4::jsonb
       WHERE id = $1`,
      [outboxId, nextRetryCount, nextAttemptAt, JSON.stringify({ lastError: String(error?.message || error).slice(0, 500) })],
    );
    console.error(`[AssignmentDeadlineNotification] 12-hour reminder failed for ${target.email}:`, error.message);
    return { emailed: 0, notified };
  }
};

export const processAssignmentDeadlineReminders = async ({
  db = { query },
  emailSender = sendHomeworkDueReminderEmail,
  notificationCreator = createNotification,
  now = new Date(),
} = {}) => {
  try {
    const candidates = await db.query(
      `SELECT id, title, due_date
       FROM assignments a
       WHERE (due_date > NOW() - INTERVAL '48 hours' AND due_date <= NOW() + INTERVAL '24 hours')
         OR EXISTS (SELECT 1 FROM assessment_accommodations ac WHERE ac.assessment_type = 'assignment'
           AND ac.assessment_id = a.id AND ac.status = 'active'
           AND ac.due_at > NOW() - INTERVAL '48 hours' AND ac.due_at <= NOW() + INTERVAL '24 hours')
         OR EXISTS (SELECT 1 FROM assignment_submissions s WHERE s.assignment_id = a.id AND s.return_requested
           AND s.resubmit_until > NOW() - INTERVAL '48 hours' AND s.resubmit_until <= NOW() + INTERVAL '24 hours')
       ORDER BY due_date ASC
       LIMIT $1`,
      [MAX_REMINDER_ASSIGNMENTS],
    );

    let notifications = 0;
    let emails = 0;
    const nowMs = now instanceof Date ? now.getTime() : Number(now);
    for (const assignment of candidates.rows) {
      const fullAssignment = await getAssignmentForNotification(assignment.id, db);
      if (!fullAssignment) continue;
      const recipients = await getAssignmentAudience({ assignmentId: assignment.id, excludeSubmitted: true, db });
      if (recipients.length === 0) continue;
      const profiles = await getRecipientEmailProfiles(recipients, db);
      const profileById = new Map(profiles.map((profile) => [String(profile.user_id), profile]));
      const deadlines = await db.query(
        `SELECT u.id, COALESCE(CASE WHEN s.return_requested THEN s.resubmit_until END, ac.due_at, $3::timestamptz) AS due_at,
                COALESCE(s.revision, 0) AS revision
         FROM users u LEFT JOIN assessment_accommodations ac ON ac.user_id = u.id AND ac.assessment_id = $1
           AND ac.assessment_type = 'assignment' AND ac.status = 'active'
         LEFT JOIN assignment_submissions s ON s.user_id = u.id AND s.assignment_id = $1
         WHERE u.id = ANY($2::bigint[])`, [assignment.id, recipients, assignment.due_date],
      );
      for (const recipient of deadlines.rows) {
        if (!recipient.due_at) continue;
        const effective = { ...assignment, due_date: recipient.due_at };
        const stage = getDeadlineReminderStage(effective.due_date, nowMs);
        if (!stage) continue;
        const dueKey = new Date(effective.due_date).toISOString();
        const { delivered } = await notifyAudience({
          assignment: effective, recipients: [recipient.id], ...reminderCopy(effective, stage),
          dedupePrefix: `assignment:${assignment.id}:revision:${recipient.revision}:deadline:${dueKey}:${stage}`,
          data: { kind: stage, reminderStage: stage },
          notificationCreator,
        });
        notifications += delivered;

        if (isTwelveHourReminderDue(effective.due_date, nowMs)) {
          const profile = profileById.get(String(recipient.id));
          if (profile) {
            const reminder = await deliverTwelveHourHomeworkReminder({
              db,
              emailSender,
              notificationCreator,
              target: {
                kind: "assignment",
                itemId: assignment.id,
                userId: recipient.id,
                email: profile.email,
                displayName: profile.display_name || profile.username,
                title: fullAssignment.title,
                dueDate: effective.due_date,
                liveClassId: fullAssignment.live_class_id || null,
                classTitle: fullAssignment.class_title,
                courseId: fullAssignment.course_id || null,
                courseTitle: fullAssignment.course_title,
                classSessionId: fullAssignment.class_session_id || null,
                sessionTitle: fullAssignment.session_title,
                linkPath: assignmentLink(assignment.id),
              },
            });
            emails += reminder.emailed;
            notifications += reminder.notified;
          }
        }
      }
    }

    const quizCandidates = await db.query(
      `SELECT q.id, q.title, q.due_date, q.available_until, q.live_class_id,
              COALESCE(q.course_id, lc.course_id) AS course_id, q.class_session_id,
              COALESCE(c.title, c.name, lc_course.title, lc_course.name) AS course_title,
              lc.title AS class_title, cs.title AS session_title
       FROM quizzes q
       JOIN live_classes lc ON lc.id = q.live_class_id
       LEFT JOIN courses c ON c.id = q.course_id
       LEFT JOIN courses lc_course ON lc_course.id = lc.course_id
       LEFT JOIN class_sessions cs ON cs.id = q.class_session_id
       WHERE q.status = 'PUBLISHED' AND q.activity_scope = 'homework'
         AND (
           (COALESCE(q.available_until, q.due_date) > $1
             AND COALESCE(q.available_until, q.due_date) <= $1::timestamptz + INTERVAL '12 hours')
           OR EXISTS (
             SELECT 1 FROM assessment_accommodations candidate_ac
             WHERE candidate_ac.assessment_type = 'quiz' AND candidate_ac.assessment_id = q.id
               AND candidate_ac.status = 'active' AND candidate_ac.due_at > $1
               AND candidate_ac.due_at <= $1::timestamptz + INTERVAL '12 hours'
           )
         )
       ORDER BY COALESCE(q.available_until, q.due_date)
       LIMIT $2`,
      [new Date(nowMs), MAX_REMINDER_ASSIGNMENTS],
    );

    for (const quiz of quizCandidates.rows) {
      const recipients = await db.query(
        `SELECT u.id AS user_id, u.email, u.username,
                COALESCE(NULLIF(sp.full_name, ''), u.username, u.email) AS display_name,
                COALESCE(ac.due_at, $2::timestamptz) AS due_at
         FROM class_enrollments ce
         JOIN users u ON u.id = ce.user_id
         LEFT JOIN student_profiles sp ON sp.user_id = u.id
         LEFT JOIN assessment_accommodations ac ON ac.user_id = u.id
           AND ac.assessment_type = 'quiz' AND ac.assessment_id = $3 AND ac.status = 'active'
         WHERE ce.live_class_id = $1 AND ce.status = 'active'
           AND COALESCE(ce.is_internal_test, FALSE) = FALSE
           AND COALESCE(u.is_internal_test_account, FALSE) = FALSE
           AND COALESCE(u.is_locked, FALSE) = FALSE
           AND u.email IS NOT NULL AND TRIM(u.email) <> ''
           AND NOT EXISTS (
             SELECT 1 FROM quiz_attempts qa
             WHERE qa.quiz_id = $3 AND qa.user_id = u.id AND qa.status = 'submitted'
           )`,
        [quiz.live_class_id, quiz.available_until || quiz.due_date, quiz.id],
      );
      for (const recipient of recipients.rows) {
        if (!isTwelveHourReminderDue(recipient.due_at, nowMs)) continue;
        const reminder = await deliverTwelveHourHomeworkReminder({
          db,
          emailSender,
          notificationCreator,
          target: {
            kind: "quiz",
            itemId: quiz.id,
            userId: recipient.user_id,
            email: recipient.email,
            displayName: recipient.display_name || recipient.username,
            title: quiz.title,
            dueDate: recipient.due_at,
            liveClassId: quiz.live_class_id || null,
            classTitle: quiz.class_title,
            courseId: quiz.course_id || null,
            courseTitle: quiz.course_title,
            classSessionId: quiz.class_session_id || null,
            sessionTitle: quiz.session_title,
            linkPath: quizLink(quiz.id),
          },
        });
        emails += reminder.emailed;
        notifications += reminder.notified;
      }
    }

    return { scanned: candidates.rows.length, quizScanned: quizCandidates.rows.length, notifications, emails };
  } catch (error) {
    console.error("[AssignmentDeadlineNotification] Reminder processing failed:", error);
    return { scanned: 0, quizScanned: 0, notifications: 0, emails: 0, error: error?.message || "unknown" };
  }
};
