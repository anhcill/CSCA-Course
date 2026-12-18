import requireAdmin from "../middleware/requireAdmin.js";
import protectRoute from "../middleware/protectRoute.js";

const positive = (value) =>
  Number.isSafeInteger(Number(value)) && Number(value) > 0;
const text = (value) => (typeof value === "string" ? value.trim() : "");
const invalid = (res, message) =>
  res.status(400).json({ success: false, message });
const missing = (res) =>
  res
    .status(404)
    .json({ success: false, message: "Không tìm thấy nội dung cần báo lỗi." });
const ok = (res, data) => res.json({ success: true, data });

export function registerRecordReports(
  router,
  { query, resolveNativeAuthorizedUnit, sendNativeNotesQaError },
) {
  const handle = (fn) => async (req, res) => {
    res.set("Cache-Control", "private, no-store");
    try {
      await fn(req, res);
    } catch (err) {
      if (err.code === "23505")
        return res
          .status(409)
          .json({
            success: false,
            message: "Bạn đã gửi báo lỗi này. Báo lỗi đang được xử lý.",
          });
      return sendNativeNotesQaError(res, err, "Không thể xử lý báo lỗi.");
    }
  };

  router.post(
    "/reports",
    protectRoute,
    handle(async (req, res) => {
      const body = req.body || {};
      const message = text(body.message);
      const category = text(body.category);
      if (
        !message ||
        message.length > 2000 ||
        ![
          "answer",
          "question",
          "solution",
          "video",
          "material",
          "other",
        ].includes(category)
      )
        return invalid(
          res,
          "Chọn loại lỗi và nhập mô tả từ 1 đến 2.000 ký tự.",
        );
      let courseId, profileId, unitType, unitId, questionNumber, quizId;
      if (body.questionId != null || body.attemptId != null) {
        if (!positive(body.attemptId) || !positive(body.questionId))
          return missing(res);
        const {
          rows: [row],
        } = await query(
          `SELECT a.question_snapshot, a.video_course_profile_id, q.id quiz_id, q.class_session_id,q.lesson_id,
                p.course_id,
                qq.sort_order
         FROM quiz_attempts a JOIN quizzes q ON q.id=a.quiz_id
         JOIN quiz_questions qq ON qq.quiz_id=q.id AND qq.id=$3
         JOIN video_course_profiles p ON p.id=a.video_course_profile_id
         WHERE a.id=$1 AND a.user_id=$2 AND a.submitted_at IS NOT NULL`,
          [body.attemptId, req.user.id, body.questionId],
        );
        if (!row?.course_id || !row.video_course_profile_id)
          return missing(res);
        const snapshot = Array.isArray(row.question_snapshot)
          ? row.question_snapshot
          : [];
        const position = snapshot.findIndex(
          (item) => String(item.id) === String(body.questionId),
        );
        if (snapshot.length && position < 0) return missing(res);
        questionNumber = position < 0 ? row.sort_order : position + 1;
        quizId = row.quiz_id;
        profileId = row.video_course_profile_id;
        courseId = row.course_id;
        unitType = row.class_session_id
          ? "class_session"
          : row.lesson_id
            ? "lesson"
            : "quiz";
        unitId = row.class_session_id || row.lesson_id || quizId;
      } else {
        if (
          !positive(body.unitId) ||
          !["class_session", "lesson"].includes(body.unitType) ||
          !body.offeringId
        )
          return invalid(res, "Buổi học không hợp lệ.");
        const ctx = await resolveNativeAuthorizedUnit({
          req,
          offeringId: body.offeringId,
          unitId: body.unitId,
          requestedUnitType: body.unitType,
          forReport: true,
        });
        courseId = ctx.course.id;
        profileId = ctx.profileId;
        unitType = ctx.unitType;
        unitId = ctx.unitId;
      }
      const {
        rows: [saved],
      } = await query(
        `INSERT INTO record_issue_reports
      (reporter_id,course_id,profile_id,unit_type,unit_id,quiz_id,attempt_id,question_id,question_number,category,message)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) RETURNING id,status`,
        [
          req.user.id,
          courseId,
          profileId,
          unitType,
          unitId,
          quizId,
          body.attemptId,
          body.questionId,
          questionNumber,
          category,
          message,
        ],
      );
      return ok(res, saved);
    }),
  );

  const list = (admin) =>
    handle(async (req, res) => {
      const id = admin ? req.params.courseId : req.params.profileId;
      if (!positive(id)) return missing(res);
      const { rows } = await query(
        `SELECT r.id,r.category,r.message,r.status,r.reply,r.created_at,r.question_number,
        q.title quiz_title, COALESCE(s.title,l.title) unit_title
        ${admin ? ",u.username reporter,r.quiz_id,r.question_id,qq.question_text,qq.options_json,qq.correct_answer,qq.explanation,g.passage_text" : ""}
      FROM record_issue_reports r
      LEFT JOIN quizzes q ON q.id=r.quiz_id
      LEFT JOIN class_sessions s ON r.unit_type='class_session' AND s.id=r.unit_id
      LEFT JOIN lessons l ON r.unit_type='lesson' AND l.id=r.unit_id
      ${admin ? "JOIN users u ON u.id=r.reporter_id LEFT JOIN quiz_questions qq ON qq.id=r.question_id AND qq.quiz_id=r.quiz_id LEFT JOIN quiz_question_groups g ON g.id=qq.group_id" : ""}
      WHERE ${admin ? "r.course_id=$1" : "r.profile_id=$1 AND r.reporter_id=$2"}
      ORDER BY r.status='resolved',r.created_at DESC,r.id DESC LIMIT 101 OFFSET ${admin ? "$2" : "$3"}`,
        [
          ...(admin ? [id] : [id, req.user.id]),
          Math.max(0, Math.min(100000, parseInt(req.query.offset, 10) || 0)),
        ],
      );
      return ok(res, { items: rows.slice(0, 100), more: rows.length > 100 });
    });
  router.get("/reports/mine/:profileId", protectRoute, list(false));
  router.get(
    "/admin/courses/:courseId/reports",
    protectRoute,
    requireAdmin,
    list(true),
  );
  router.patch(
    "/admin/courses/:courseId/reports/:id",
    protectRoute,
    requireAdmin,
    handle(async (req, res) => {
      const { status } = req.body || {};
      const reply = text(req.body?.reply);
      if (
        !positive(req.params.id) ||
        !positive(req.params.courseId) ||
        !["open", "reviewing", "resolved"].includes(status) ||
        reply.length > 2000
      )
        return invalid(res, "Trạng thái hoặc phản hồi không hợp lệ.");
      const {
        rows: [saved],
      } = await query(
        `UPDATE record_issue_reports SET status=$1,reply=$2,handled_by=$3,updated_at=now()
       WHERE id=$4 AND course_id=$5 RETURNING id,status,reply`,
        [
          status,
          reply || null,
          req.user.id,
          req.params.id,
          req.params.courseId,
        ],
      );
      return saved ? ok(res, saved) : missing(res);
    }),
  );
}
