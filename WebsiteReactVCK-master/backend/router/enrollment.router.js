import express from "express";
import { query } from "../db/connect.js";
import protectRoute from "../middleware/protectRoute.js";
import requireRole from "../middleware/requireRole.js";
import { requireStudentOrAdminPreview } from "../middleware/requireActiveStudentLmsAccess.js";
import { EFFECTIVE_COURSE_GRANT_EXISTS_SQL } from "../services/externalEntitlementAccess.service.js";
import {
  getEffectiveFrontendUrl,
  isDeliverableEmail,
  sendCourseEnrollmentEmail,
} from "../services/brevoEmail.service.js";
import { getDeterministicClassCover } from "../utils/classWallpapers.js";

const router = express.Router();

const validationError = (res, message) => res.status(422).json({
  success: false,
  message,
  errorCode: "VALIDATION_ERROR",
});

const internalError = (res, message) => res.status(500).json({
  success: false,
  message,
  errorCode: "INTERNAL_ERROR",
});

// GET /api/enrollments/check/:courseId - Check if user is enrolled in a course
router.get("/check/:courseId", protectRoute, async (req, res) => {
  try {
    const { courseId } = req.params;
    const userId = req.user.id;
    if (!/^\d+$/.test(String(courseId)) || Number(courseId) < 1) return validationError(res, "courseId không hợp lệ");

    const result = await query(
      `SELECT
         EXISTS (
           SELECT 1
           FROM courses c
           WHERE c.id = $2
             AND (
               ${EFFECTIVE_COURSE_GRANT_EXISTS_SQL("$1", "c.id")}
               OR (
                 COALESCE(c.is_management_managed, FALSE) = FALSE
                 AND (
                   EXISTS (SELECT 1 FROM enrollments e WHERE e.user_id = $1 AND e.course_id = c.id AND e.status = 'active')
                   OR EXISTS (
                     SELECT 1 FROM class_enrollments ce
                     JOIN live_classes lc ON lc.id = ce.live_class_id
                     WHERE ce.user_id = $1 AND lc.course_id = c.id
                       AND ce.status = 'active' AND lc.status = 'active'
                   )
                 )
               )
             )
         ) AS is_enrolled,
         ${EFFECTIVE_COURSE_GRANT_EXISTS_SQL("$1", "$2")} AS has_lms_access`,
      [userId, courseId],
    );
    const isEnrolled = Boolean(result.rows[0]?.is_enrolled);
    const hasLmsAccess = Boolean(result.rows[0]?.has_lms_access);

    return res.json({
      success: true,
      data: { isEnrolled, hasLmsAccess }
    });
  } catch (error) {
    console.error("Error checking enrollment status:", error);
    return internalError(res, "Lỗi khi kiểm tra đăng ký khóa học");
  }
});

// POST /api/enrollments - Enroll in a free course
router.post("/", protectRoute, async (req, res) => {
  try {
    const { courseId } = req.body;
    const userId = req.user.id;

    if (!/^\d+$/.test(String(courseId || "")) || Number(courseId) < 1) return validationError(res, "courseId không hợp lệ");

    const courseResult = await query(
      "SELECT id, name, slug, is_published, COALESCE(is_free, true) AS is_free, external_course_id, COALESCE(is_management_managed, false) AS is_management_managed FROM courses WHERE id = $1",
      [courseId],
    );
    if (courseResult.rows.length === 0) {
      return res.status(404).json({ success: false, message: "Không tìm thấy khóa học", errorCode: "NOT_FOUND" });
    }
    if (!courseResult.rows[0].is_published) {
      return res.status(403).json({ success: false, message: "Khóa học chưa được mở đăng ký", errorCode: "FORBIDDEN" });
    }
    if (!courseResult.rows[0].is_free || courseResult.rows[0].external_course_id || courseResult.rows[0].is_management_managed) {
      return res.status(403).json({
        success: false,
        message: "Khóa học này cần được cấp quyền từ hệ thống quản lý",
        errorCode: "MANAGEMENT_ACCESS_REQUIRED",
      });
    }

    const enrollmentRes = await query(
      `INSERT INTO enrollments (user_id, course_id, status)
       VALUES ($1, $2, 'active')
       ON CONFLICT (user_id, course_id) DO UPDATE SET status = 'active'
       RETURNING *`,
      [userId, courseId],
    );

    if (req.user?.email && isDeliverableEmail(req.user.email)) {
      const course = courseResult.rows[0];
      const frontendUrl = getEffectiveFrontendUrl();
      const courseUrl = `${frontendUrl}/learning/${course.slug || courseId}`;
      sendCourseEnrollmentEmail(
        {
          email: req.user.email,
          username: req.user.username,
          courseName: course.name,
          courseUrl,
        },
        {
          category: "enrollment",
          eventType: "course.enrolled_free",
          triggerSource: "web",
          recipientUserId: userId,
          recipientRole: "student",
          courseId: Number(courseId),
          courseTitle: course.name,
          entityType: "course",
          entityId: Number(courseId),
          entityTitle: course.name,
          actionUrl: courseUrl,
          reasonLabel: "Xác nhận đăng ký khóa học miễn phí",
        },
      ).catch((err) => console.error("[ENROLLMENT EMAIL WARNING]", err.message));
    }

    return res.status(201).json({
      success: true,
      data: enrollmentRes.rows[0],
      message: "Đăng ký khóa học thành công",
    });
  } catch (error) {
    console.error("Error enrolling in course:", error);
    if (error.code === "23505") return res.status(409).json({ success: false, message: "Bạn đã đăng ký khóa học này", errorCode: "CONFLICT" });
    return internalError(res, "Lỗi khi đăng ký khóa học");
  }
});

// GET /api/enrollments/my - Get user's enrolled courses (admin can preview active courses)
router.get("/my", protectRoute, requireRole(["user", "admin"]), requireStudentOrAdminPreview, async (req, res) => {
  try {
    const userId = req.user.id;
    const result = req.user.role === "admin"
      ? await query(
        `SELECT DISTINCT c.id AS enrollment_id, c.created_at AS enrolled_at, c.*
         FROM courses c
         JOIN live_classes lc ON lc.course_id = c.id AND lc.status = 'active'
         ORDER BY c.created_at DESC`,
      )
      : await query(
        `WITH accessible_courses AS (
           SELECT course_id, MIN(valid_from) AS access_granted_at
           FROM (
             SELECT course_id, valid_from
             FROM lms_access_grants
           WHERE user_id = $1 AND access_status = 'active'
               AND valid_from <= NOW() AND (valid_until IS NULL OR valid_until > NOW())
             UNION ALL
             SELECT local_course_id AS course_id, valid_from
             FROM external_entitlements
             WHERE user_id = $1 AND local_course_id IS NOT NULL AND status = 'active'
               AND valid_from <= NOW() AND (valid_until IS NULL OR valid_until > NOW())
           ) combined_grants
           GROUP BY course_id
         )
         SELECT c.id AS enrollment_id, ac.access_granted_at AS enrolled_at, c.*
         FROM accessible_courses ac
         JOIN courses c ON c.id = ac.course_id
         WHERE ${EFFECTIVE_COURSE_GRANT_EXISTS_SQL("$1", "c.id")}
         ORDER BY ac.access_granted_at DESC`,
        [userId],
      );

    return res.json({
      success: true,
      data: result.rows,
    });
  } catch (error) {
    console.error("Error fetching user enrollments:", error);
    return internalError(res, "Lỗi khi lấy danh sách khóa học đã đăng ký");
  }
});

// GET /api/enrollments/my-courses - Get detailed user enrolled courses with progress
router.get("/my-courses", protectRoute, requireRole(["user", "admin"]), requireStudentOrAdminPreview, async (req, res) => {
  try {
    const userId = req.user.id;
    const isAdminPreview = req.user.role === "admin";
    const result = isAdminPreview
      ? await query(
        `WITH accessible_courses AS (
           SELECT lc_live.course_id, MAX(lc_live.created_at) AS access_granted_at
           FROM live_classes lc_live
           WHERE lc_live.status = 'active' AND lc_live.course_id IS NOT NULL
           GROUP BY lc_live.course_id
         )
         SELECT
          c.id AS enrollment_id,
          ac.access_granted_at AS enrolled_at,
          c.id AS course_id,
          COALESCE(c.title, c.name) AS title,
          c.slug,
          COALESCE(c.thumbnail_url, c.image_url) AS thumbnail_url,
          c.category,
          c.level,
          c.description,
          COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'id', lc.id,
                  'title', lc.title,
                  'description', lc.description,
                  'cover_image_url', lc.cover_image_url,
                  'coverImageUrl', lc.cover_image_url,
                  'instructor_id', lc.instructor_id,
                  'instructor_name', COALESCE(NULLIF(lc.teacher_display_name, ''), instructor.username, instructor.email),
                  'progress_total', (
                    SELECT COUNT(*)
                    FROM class_sessions class_session
                    WHERE class_session.live_class_id = lc.id
                      AND class_session.status <> 'cancelled'
                  ),
                  'progress_completed', (
                    SELECT COUNT(*)
                    FROM class_sessions class_session
                    WHERE class_session.live_class_id = lc.id
                      AND class_session.status <> 'cancelled'
                      AND (class_session.status = 'ended' OR class_session.end_time <= NOW())
                  ),
                  'progress_source', 'sessions',
                  'progress_percent', CASE
                    WHEN (
                      SELECT COUNT(*)
                      FROM class_sessions class_session
                      WHERE class_session.live_class_id = lc.id
                        AND class_session.status <> 'cancelled'
                    ) > 0 THEN ROUND(100.0 * (
                      SELECT COUNT(*)
                      FROM class_sessions class_session
                      WHERE class_session.live_class_id = lc.id
                        AND class_session.status <> 'cancelled'
                        AND (class_session.status = 'ended' OR class_session.end_time <= NOW())
                    ) / (
                      SELECT COUNT(*)
                      FROM class_sessions class_session
                      WHERE class_session.live_class_id = lc.id
                        AND class_session.status <> 'cancelled'
                    ))
                    ELSE 0
                  END
                )
                ORDER BY lc.created_at DESC, lc.id DESC
              )
              FROM live_classes lc
              LEFT JOIN users instructor ON instructor.id = lc.instructor_id
              WHERE lc.course_id = c.id AND lc.status = 'active'
            ),
            '[]'::json
          ) AS classes,
          COALESCE((SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.is_published = true), 0) AS total_lessons,
          0 AS completed_lessons,
          COALESCE(
            (
              SELECT COUNT(*)
              FROM class_sessions cs
              JOIN live_classes lc ON lc.id = cs.live_class_id
              WHERE lc.course_id = c.id AND lc.status = 'active' AND cs.status <> 'cancelled'
            ),
            0
          ) AS total_sessions,
          COALESCE(
            (
              SELECT COUNT(*)
              FROM class_sessions cs
              JOIN live_classes lc ON lc.id = cs.live_class_id
              WHERE lc.course_id = c.id AND lc.status = 'active' AND cs.status <> 'cancelled'
                AND (cs.status = 'ended' OR cs.end_time <= NOW())
            ),
            0
          ) AS completed_sessions,
          NULL::json AS last_lesson
        FROM accessible_courses ac
        JOIN courses c ON c.id = ac.course_id
        ORDER BY ac.access_granted_at DESC`,
      )
      : await query(
        `WITH accessible_courses AS (
           SELECT g.course_id, MIN(g.valid_from) AS access_granted_at
           FROM lms_access_grants g
           WHERE g.user_id = $1 AND g.access_status = 'active'
             AND g.valid_from <= NOW() AND (g.valid_until IS NULL OR g.valid_until > NOW())
             AND EXISTS (
               SELECT 1
               FROM class_enrollments ce_live
               JOIN live_classes lc_live ON lc_live.id = ce_live.live_class_id
               WHERE ce_live.user_id = g.user_id
                 AND ce_live.status = 'active'
                 AND ce_live.learning_mode = 'live'
                 AND lc_live.course_id = g.course_id
                 AND lc_live.status = 'active'
             )
           GROUP BY g.course_id
         )
         SELECT
          c.id AS enrollment_id,
          ac.access_granted_at AS enrolled_at,
          c.id AS course_id,
          COALESCE(c.title, c.name) AS title,
          c.slug,
          COALESCE(c.thumbnail_url, c.image_url) AS thumbnail_url,
          c.category,
          c.level,
          c.description,
          COALESCE(
            (
              SELECT json_agg(
                json_build_object(
                  'id', lc.id,
                  'title', lc.title,
                  'description', lc.description,
                  'cover_image_url', lc.cover_image_url,
                  'coverImageUrl', lc.cover_image_url,
                  'instructor_id', lc.instructor_id,
                  'instructor_name', COALESCE(NULLIF(lc.teacher_display_name, ''), instructor.username, instructor.email),
                  'progress_total', (
                    SELECT COUNT(*)
                    FROM class_sessions class_session
                    WHERE class_session.live_class_id = lc.id
                      AND class_session.status <> 'cancelled'
                  ),
                  'progress_completed', (
                    SELECT COUNT(*)
                    FROM class_sessions class_session
                    WHERE class_session.live_class_id = lc.id
                      AND class_session.status <> 'cancelled'
                      AND (
                        class_session.status = 'ended'
                        OR class_session.end_time <= NOW()
                        OR EXISTS (
                          SELECT 1 FROM class_attendance ca
                          WHERE ca.session_id = class_session.id AND ca.user_id = $1 AND ca.status = 'present'
                        )
                      )
                  ),
                  'progress_source', 'sessions',
                  'progress_percent', CASE
                    WHEN (
                      SELECT COUNT(*)
                      FROM class_sessions class_session
                      WHERE class_session.live_class_id = lc.id
                        AND class_session.status <> 'cancelled'
                    ) > 0 THEN ROUND(100.0 * (
                      SELECT COUNT(*)
                      FROM class_sessions class_session
                      WHERE class_session.live_class_id = lc.id
                        AND class_session.status <> 'cancelled'
                        AND (
                        class_session.status = 'ended'
                        OR class_session.end_time <= NOW()
                        OR EXISTS (
                          SELECT 1 FROM class_attendance ca
                          WHERE ca.session_id = class_session.id AND ca.user_id = $1 AND ca.status = 'present'
                        )
                      )
                    ) / (
                      SELECT COUNT(*)
                      FROM class_sessions class_session
                      WHERE class_session.live_class_id = lc.id
                        AND class_session.status <> 'cancelled'
                    ))
                    ELSE 0
                  END
                )
                ORDER BY lc.created_at DESC, lc.id DESC
              )
              FROM class_enrollments ce
              JOIN live_classes lc ON lc.id = ce.live_class_id
              LEFT JOIN users instructor ON instructor.id = lc.instructor_id
              WHERE ce.user_id = $1
                AND ce.status = 'active'
                AND ce.learning_mode = 'live'
                AND lc.course_id = c.id
                AND lc.status = 'active'
            ),
            '[]'::json
          ) AS classes,
          COALESCE(
            (SELECT COUNT(*) FROM lessons l WHERE l.course_id = c.id AND l.is_published = true),
            0
          ) AS total_lessons,
          COALESCE(
            (SELECT COUNT(*) FROM lesson_progress lp WHERE lp.user_id = $1 AND lp.course_id = c.id AND lp.is_completed = true),
            0
          ) AS completed_lessons,
          COALESCE(
            (
              SELECT COUNT(*)
              FROM class_sessions cs
              JOIN live_classes lc ON lc.id = cs.live_class_id
              JOIN class_enrollments ce ON ce.live_class_id = lc.id
              WHERE ce.user_id = $1
                AND ce.status = 'active'
                AND ce.learning_mode = 'live'
                AND lc.course_id = c.id
                AND lc.status = 'active'
                AND cs.status <> 'cancelled'
            ),
            0
          ) AS total_sessions,
          COALESCE(
            (
              SELECT COUNT(*)
              FROM class_sessions cs
              JOIN live_classes lc ON lc.id = cs.live_class_id
              JOIN class_enrollments ce ON ce.live_class_id = lc.id
              WHERE ce.user_id = $1
                AND ce.status = 'active'
                AND ce.learning_mode = 'live'
                AND lc.course_id = c.id
                AND lc.status = 'active'
                AND cs.status <> 'cancelled'
                AND (
                  cs.status = 'ended'
                  OR cs.end_time <= NOW()
                  OR EXISTS (
                    SELECT 1 FROM class_attendance ca
                    WHERE ca.session_id = cs.id AND ca.user_id = $1 AND ca.status = 'present'
                  )
                )
            ),
            0
          ) AS completed_sessions,
          (
            SELECT json_build_object(
              'lesson_id', lp.lesson_id,
              'title', l.title,
              'last_position_seconds', lp.last_position_seconds,
              'updated_at', lp.updated_at
            )
            FROM lesson_progress lp
            JOIN lessons l ON lp.lesson_id = l.id
            WHERE lp.user_id = $1 AND lp.course_id = c.id
            ORDER BY lp.updated_at DESC
            LIMIT 1
          ) AS last_lesson
        FROM accessible_courses ac
        JOIN courses c ON c.id = ac.course_id
        ORDER BY ac.access_granted_at DESC`,
        [userId]
      );

    const courses = result.rows.map(row => {
        const totalLessons = parseInt(row.total_lessons) || 0;
        const completedLessons = parseInt(row.completed_lessons) || 0;
        const totalSessions = parseInt(row.total_sessions) || 0;
        const completedSessions = parseInt(row.completed_sessions) || 0;
        const usesLessonProgress = totalLessons > 0;
        const progressTotal = usesLessonProgress ? totalLessons : totalSessions;
        const progressCompleted = usesLessonProgress ? completedLessons : completedSessions;
        const progress_percent = progressTotal > 0
          ? Math.round((progressCompleted / progressTotal) * 100)
          : 0;
        return {
          ...row,
          total_lessons: totalLessons,
          completed_lessons: completedLessons,
          total_sessions: totalSessions,
          completed_sessions: completedSessions,
          progress_total: progressTotal,
          progress_completed: progressCompleted,
          progress_source: usesLessonProgress ? "lessons" : "sessions",
          progress_percent,
          classes: (Array.isArray(row.classes) ? row.classes : []).map(cls => ({
            ...cls,
            cover_image_url: cls.cover_image_url || getDeterministicClassCover(cls.id || cls.title),
          })),
          thumbnail_url: row.thumbnail_url || getDeterministicClassCover(row.course_id || row.title),
        };
      });

    return res.json({
      success: true,
      data: courses
    });
  } catch (error) {
    console.error("Error fetching detailed user enrollments:", error);
    return internalError(res, "Lỗi khi lấy tiến độ học tập chi tiết");
  }
});

export default router;
