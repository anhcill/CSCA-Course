import { query } from "../db/connect.js";
import {
  getEffectiveFrontendUrl,
  isDeliverableEmail,
  isRealDeliverySuccess,
  sendClassEnrollmentApprovedEmail,
  sendCourseEnrollmentEmail,
} from "./brevoEmail.service.js";

export { isDeliverableEmail };

const resolveGrantTriggerSource = (grantSource) => {
  if (grantSource === "moly_purchase") return "moly_webhook";
  if (grantSource === "internal_entitlement") return "management_sync";
  return "web";
};

export const notifyApprovedManagementEnrollment = async ({
  membershipId,
  db = { query },
  emailSender = sendClassEnrollmentApprovedEmail,
  frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173",
}) => {
  const result = await db.query(
    `SELECT ce.id, ce.user_id, ce.status, ce.management_approval_status, ce.learning_mode,
            u.email,
            COALESCE(u.is_locked, FALSE) AS is_locked,
            COALESCE(u.is_internal_test_account, FALSE) AS is_internal_test_account,
            COALESCE(ce.is_internal_test, FALSE) AS ce_is_internal_test,
            COALESCE(NULLIF(sp.full_name, ''), u.username, u.email) AS student_name,
            lc.id AS class_id,
            COALESCE(record_alias.title, lc.title, c.title, c.name) AS class_title,
            COALESCE(ce.course_id, record_alias.course_id, lc.course_id) AS course_id,
            COALESCE(c.title, c.name) AS course_title,
            COALESCE(
              NULLIF(lc.teacher_display_name, ''),
              instructor.username,
              instructor.email,
              NULLIF(course_author.management_display_name, ''),
              course_author.username
            ) AS instructor_name,
            vcp_match.recording_offering_id,
            vcp_match.recording_profile_mode
     FROM class_enrollments ce
     JOIN users u ON u.id = ce.user_id
     LEFT JOIN management_class_learning_aliases record_alias
       ON record_alias.id = ce.management_class_alias_id
     LEFT JOIN live_classes lc ON lc.id = ce.live_class_id
     LEFT JOIN courses c ON c.id = COALESCE(ce.course_id, record_alias.course_id, lc.course_id)
     LEFT JOIN users instructor ON instructor.id = lc.instructor_id
     LEFT JOIN users course_author ON course_author.id = c.author_id
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     LEFT JOIN LATERAL (
       SELECT COALESCE(NULLIF(vcp.management_class_id, ''), 'profile-' || vcp.id::text) AS recording_offering_id,
              vcp.mode AS recording_profile_mode
       FROM video_course_profiles vcp
       WHERE vcp.status = 'active'
         AND vcp.deleted_at IS NULL
         AND (
           (ce.video_course_profile_id IS NOT NULL AND vcp.id = ce.video_course_profile_id)
           OR (
             vcp.course_id = COALESCE(ce.course_id, record_alias.course_id, lc.course_id)
             AND (
               record_alias.alias_class_source_id IS NULL
               OR LOWER(vcp.management_class_id) = LOWER(record_alias.alias_class_source_id)
             )
           )
         )
       ORDER BY
         (ce.video_course_profile_id IS NOT NULL AND vcp.id = ce.video_course_profile_id) DESC,
         (record_alias.alias_class_source_id IS NOT NULL
          AND LOWER(vcp.management_class_id) = LOWER(record_alias.alias_class_source_id)) DESC,
         vcp.id ASC
       LIMIT 1
     ) vcp_match ON TRUE
     WHERE ce.id = $1`,
    [membershipId],
  );
  const membership = result.rows[0];
  if (!membership
      || membership.management_approval_status !== "approved"
      || membership.status !== "active"
      || membership.is_locked
      || membership.is_internal_test_account
      || membership.ce_is_internal_test
      || !isDeliverableEmail(membership.email)) {
    return { sent: false, reason: "not_active_or_missing_email" };
  }

  const baseUrl = getEffectiveFrontendUrl(frontendUrl);
  const isRecording = String(membership.learning_mode || "").toLowerCase() === "recording";
  const isIndependentRecord = isRecording
    && String(membership.recording_profile_mode || "").toUpperCase() === "INDEPENDENT";
  const classUrl = isRecording
    ? membership.recording_offering_id
      ? `${baseUrl}/video-courses/${encodeURIComponent(membership.recording_offering_id)}`
      : `${baseUrl}/courses`
    : membership.course_id && membership.class_id
      ? `${baseUrl}/lms/courses/${membership.course_id}/classes/${membership.class_id}`
      : `${baseUrl}/lms/courses`;
  const emailPayload = {
    email: membership.email,
    username: membership.student_name,
    className: membership.class_title,
    courseName: membership.course_title,
    instructorName: membership.instructor_name,
    classUrl,
    learningMode: membership.learning_mode || "live",
    ...(isIndependentRecord ? { isIndependentRecord: true } : {}),
  };
  const delivery = await emailSender(emailPayload, {
    category: "enrollment",
    eventType: isRecording
      ? (isIndependentRecord ? "course.record_granted" : "class.record_granted")
      : "class.membership_approved",
    triggerSource: "web",
    recipientUserId: membership.user_id || null,
    recipientRole: "student",
    liveClassId: membership.class_id || null,
    classTitle: membership.class_title || null,
    courseId: membership.course_id || null,
    courseTitle: membership.course_title || null,
    entityType: "class_enrollment",
    entityId: membership.id,
    entityTitle: membership.class_title || membership.course_title || null,
    actionUrl: classUrl,
    reasonLabel: isRecording
      ? (isIndependentRecord
        ? "Admin duyệt mở quyền khóa học Record độc lập"
        : "Admin duyệt thêm học viên vào khóa học Record")
      : "Admin duyệt ghi danh học viên vào lớp học",
    metadata: {
      learningMode: membership.learning_mode || "live",
      isIndependentRecord,
      membershipId: membership.id,
    },
  });
  if (!isRealDeliverySuccess(delivery)) {
    throw new Error(
      delivery?.mock
        ? "Nhà cung cấp email đang ở chế độ mock"
        : delivery?.error || "Nhà cung cấp email từ chối gửi thư xác nhận ghi danh",
    );
  }
  return { sent: true, messageId: delivery.messageId || null, membership };
};

/**
 * Gửi email thông báo cho học viên khi được mở quyền truy cập khóa học / khóa Record độc lập / lớp học
 * qua các luồng: Moly webhook (entitlement.granted), Internal entitlement sync, hoặc Admin thêm trực tiếp.
 */
export const notifyCourseAccessGranted = async ({
  userId,
  courseId,
  videoCourseProfileId = null,
  liveClassId = null,
  learningMode = null,
  grantSource = "internal_entitlement",
  skipIfPendingMembershipApproval = false,
  db = { query },
  emailSender = sendClassEnrollmentApprovedEmail,
  courseEmailSender = sendCourseEnrollmentEmail,
  frontendUrl = process.env.FRONTEND_URL || "http://localhost:5173",
}) => {
  if (!userId || !courseId) {
    return { sent: false, reason: "missing_identifiers" };
  }

  const userRes = await db.query(
    `SELECT u.id, u.email, u.role, u.is_locked,
            COALESCE(u.is_internal_test_account, FALSE) AS is_internal_test_account,
            COALESCE(NULLIF(sp.full_name, ''), NULLIF(u.management_display_name, ''), u.username, u.email) AS student_name
     FROM users u
     LEFT JOIN student_profiles sp ON sp.user_id = u.id
     WHERE u.id = $1`,
    [userId],
  );
  const learner = userRes.rows[0];
  if (
    !learner
    || learner.role !== "user"
    || learner.is_locked
    || learner.is_internal_test_account
    || !isDeliverableEmail(learner.email)
  ) {
    return { sent: false, reason: "undeliverable_or_ineligible_user" };
  }

  if (skipIfPendingMembershipApproval) {
    const pendingRes = await db.query(
      `SELECT 1
       FROM class_enrollments ce
       LEFT JOIN live_classes lc ON lc.id = ce.live_class_id
       LEFT JOIN management_class_learning_aliases alias_ref ON alias_ref.id = ce.management_class_alias_id
       WHERE ce.user_id = $1
         AND ce.management_approval_status = 'pending'
         AND COALESCE(ce.course_id, alias_ref.course_id, lc.course_id) = $2
       LIMIT 1`,
      [userId, courseId],
    );
    if (pendingRes.rows[0]) {
      return { sent: false, reason: "pending_membership_approval" };
    }
  }

  const courseRes = await db.query(
    `SELECT c.id, c.slug, COALESCE(c.title, c.name) AS course_title,
            COALESCE(NULLIF(author.management_display_name, ''), author.username, author.email) AS author_name
     FROM courses c
     LEFT JOIN users author ON author.id = c.author_id
     WHERE c.id = $1`,
    [courseId],
  );
  const course = courseRes.rows[0];
  if (!course) {
    return { sent: false, reason: "course_not_found" };
  }

  let liveClass = null;
  if (liveClassId) {
    const classRes = await db.query(
      `SELECT lc.id, lc.title, lc.course_id,
              COALESCE(NULLIF(lc.teacher_display_name, ''), NULLIF(u.management_display_name, ''), u.username, u.email) AS instructor_name
       FROM live_classes lc
       LEFT JOIN users u ON u.id = lc.instructor_id
       WHERE lc.id = $1`,
      [liveClassId],
    );
    liveClass = classRes.rows[0] || null;
  }

  const normalizedMode = learningMode ? String(learningMode).toLowerCase() : null;
  const shouldLookupRecordProfile = Boolean(videoCourseProfileId)
    || normalizedMode === "recording"
    || !liveClass;

  let recordProfile = null;
  if (shouldLookupRecordProfile) {
    const profileRes = await db.query(
      `SELECT vcp.id, vcp.course_id, vcp.management_class_id, vcp.mode, vcp.source_live_class_id,
              COALESCE(NULLIF(vcp.management_class_id, ''), 'profile-' || vcp.id::text) AS offering_id,
              COALESCE(
                NULLIF(src_lc.teacher_display_name, ''),
                NULLIF(src_teacher.management_display_name, ''),
                src_teacher.username,
                NULLIF(alias_ref.title, '')
              ) AS profile_instructor_or_alias,
              alias_ref.title AS alias_title,
              COALESCE(NULLIF(src_lc.teacher_display_name, ''), NULLIF(src_teacher.management_display_name, ''), src_teacher.username) AS source_instructor_name
       FROM video_course_profiles vcp
       LEFT JOIN live_classes src_lc ON src_lc.id = vcp.source_live_class_id
       LEFT JOIN users src_teacher ON src_teacher.id = src_lc.instructor_id
       LEFT JOIN management_class_learning_aliases alias_ref
         ON vcp.management_class_id IS NOT NULL
        AND LOWER(alias_ref.alias_class_source_id) = LOWER(vcp.management_class_id)
       WHERE vcp.status = 'active'
         AND vcp.deleted_at IS NULL
         AND (
           ($1::bigint IS NOT NULL AND vcp.id = $1)
           OR ($1::bigint IS NULL AND vcp.course_id = $2)
         )
       ORDER BY
         (vcp.mode = 'INDEPENDENT') DESC,
         vcp.id ASC
       LIMIT 1`,
      [videoCourseProfileId || null, courseId],
    );
    recordProfile = profileRes.rows[0] || null;
  }

  const baseUrl = getEffectiveFrontendUrl(frontendUrl);
  const isRecording = normalizedMode === "recording" || (!liveClass && Boolean(recordProfile));
  const triggerSource = resolveGrantTriggerSource(grantSource);

  if (isRecording) {
    const isIndependentRecord = String(recordProfile?.mode || "").toUpperCase() === "INDEPENDENT";
    const classUrl = recordProfile?.offering_id
      ? `${baseUrl}/video-courses/${encodeURIComponent(recordProfile.offering_id)}`
      : `${baseUrl}/courses`;
    const className = recordProfile?.alias_title || liveClass?.title || course.course_title;
    const instructorName = liveClass?.instructor_name
      || recordProfile?.source_instructor_name
      || course.author_name
      || null;
    const delivery = await emailSender(
      {
        email: learner.email,
        username: learner.student_name,
        className,
        courseName: course.course_title,
        instructorName,
        classUrl,
        learningMode: "recording",
        isIndependentRecord,
        grantSource,
      },
      {
        category: "enrollment",
        eventType: isIndependentRecord ? "course.record_granted" : "class.record_granted",
        triggerSource,
        recipientUserId: learner.id,
        recipientRole: "student",
        liveClassId: liveClass?.id || null,
        classTitle: className,
        courseId: course.id,
        courseTitle: course.course_title,
        entityType: "course",
        entityId: course.id,
        entityTitle: className,
        actionUrl: classUrl,
        reasonLabel: grantSource === "moly_purchase"
          ? "Mở quyền khóa học Record sau thanh toán Moly"
          : grantSource === "admin_direct"
            ? "Admin thêm học viên vào khóa học Record"
            : "Đồng bộ mở quyền khóa học Record",
        metadata: {
          learningMode: "recording",
          isIndependentRecord,
          grantSource,
        },
      },
    );
    if (!isRealDeliverySuccess(delivery)) {
      throw new Error(
        delivery?.mock
          ? "Nhà cung cấp email đang ở chế độ mock"
          : delivery?.error || "Nhà cung cấp email từ chối gửi thư xác nhận mở khóa học Record",
      );
    }
    return {
      sent: true,
      messageId: delivery.messageId || null,
      kind: isIndependentRecord ? "independent_record" : "recording",
      classUrl,
    };
  }

  if (liveClass) {
    const classUrl = `${baseUrl}/lms/courses/${course.id}/classes/${liveClass.id}`;
    const delivery = await emailSender(
      {
        email: learner.email,
        username: learner.student_name,
        className: liveClass.title,
        courseName: course.course_title,
        instructorName: liveClass.instructor_name || course.author_name || null,
        classUrl,
        learningMode: "live",
        grantSource,
      },
      {
        category: "enrollment",
        eventType: "class.access_granted",
        triggerSource,
        recipientUserId: learner.id,
        recipientRole: "student",
        liveClassId: liveClass.id,
        classTitle: liveClass.title,
        courseId: course.id,
        courseTitle: course.course_title,
        entityType: "class_enrollment",
        entityId: liveClass.id,
        entityTitle: liveClass.title,
        actionUrl: classUrl,
        reasonLabel: grantSource === "admin_direct"
          ? "Admin thêm học viên trực tiếp vào lớp học"
          : "Mở quyền truy cập lớp học trực tiếp",
        metadata: {
          learningMode: "live",
          grantSource,
        },
      },
    );
    if (!isRealDeliverySuccess(delivery)) {
      throw new Error(
        delivery?.mock
          ? "Nhà cung cấp email đang ở chế độ mock"
          : delivery?.error || "Nhà cung cấp email từ chối gửi thư xác nhận thêm vào lớp",
      );
    }
    return {
      sent: true,
      messageId: delivery.messageId || null,
      kind: "live_class",
      classUrl,
    };
  }

  const courseUrl = `${baseUrl}/learning/${encodeURIComponent(course.slug || String(course.id))}`;
  const delivery = await courseEmailSender(
    {
      email: learner.email,
      username: learner.student_name,
      courseName: course.course_title,
      courseUrl,
    },
    {
      category: "enrollment",
      eventType: "course.access_granted",
      triggerSource,
      recipientUserId: learner.id,
      recipientRole: "student",
      courseId: course.id,
      courseTitle: course.course_title,
      entityType: "course",
      entityId: course.id,
      entityTitle: course.course_title,
      actionUrl: courseUrl,
      reasonLabel: grantSource === "moly_purchase"
        ? "Mở quyền khóa học sau thanh toán Moly"
        : "Đồng bộ mở quyền truy cập khóa học",
    },
  );
  if (!isRealDeliverySuccess(delivery)) {
    throw new Error(
      delivery?.mock
        ? "Nhà cung cấp email đang ở chế độ mock"
        : delivery?.error || "Nhà cung cấp email từ chối gửi thư xác nhận đăng ký khóa học",
    );
  }
  return {
    sent: true,
    messageId: delivery.messageId || null,
    kind: "course",
    courseUrl,
  };
};

