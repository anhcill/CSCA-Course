import express from "express";
import { listSessionImports } from "../services/sessionImports.service.js";
import { getClient, query } from "../db/connect.js";
import protectRoute from "../middleware/protectRoute.js";
import requireRole from "../middleware/requireRole.js";
import {
  ContentReuseError,
  canUserReadSourceClass,
  canUserReuseIntoClass,
  deliverReusedContentNotifications,
  executeContentReuse,
  getSourceClassBlueprint,
  listContentReuseHistory,
  listReusableSourceClasses,
  previewContentReuse,
  undoContentReuseJob,
} from "../services/classContentReuse.service.js";
import { safeRecordLiveClassCurriculumMutation } from "../services/courseCurriculumSync.service.js";

const parsePositiveId = (value) => {
  if (!/^\d+$/.test(String(value || ""))) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

const handleError = (res, error, fallbackMessage) => {
  if (error instanceof ContentReuseError) {
    return res.status(error.status).json({
      success: false,
      message: error.message,
      errorCode: error.errorCode,
      ...(error.details ? { details: error.details } : {}),
    });
  }
  console.error("[classContentReuse]", error);
  return res.status(500).json({
    success: false,
    message: fallbackMessage || "Không thể xử lý yêu cầu sao chép học liệu.",
    errorCode: "INTERNAL_ERROR",
  });
};

export const createClassContentReuseRouter = ({
  db = { query, getClient },
  authMiddleware = protectRoute,
  roleMiddleware = requireRole("admin", "creator"),
  onCurriculumMutated = safeRecordLiveClassCurriculumMutation,
  contentNotifier = deliverReusedContentNotifications,
} = {}) => {
  const router = express.Router();

  const ensureTargetAccess = async (req, res, targetClassId) => {
    const allowed = await canUserReuseIntoClass(db, targetClassId, req.user);
    if (!allowed) {
      res.status(403).json({
        success: false,
        message: "Bạn không có quyền nhập học liệu vào lớp học này (chỉ Admin hoặc giảng viên được cấp quyền quản lý chương trình).",
        errorCode: "FORBIDDEN",
      });
      return false;
    }
    return true;
  };

  const ensureSourceAccess = async (req, res, sourceClassId) => {
    const allowed = await canUserReadSourceClass(db, sourceClassId, req.user);
    if (!allowed) {
      res.status(403).json({
        success: false,
        message: "Bạn không có quyền đọc học liệu từ lớp nguồn này.",
        errorCode: "FORBIDDEN",
      });
      return false;
    }
    return true;
  };

  // GET /api/live-classes/:classId/content-reuse/sources
  router.get("/:classId/content-reuse/sources", authMiddleware, roleMiddleware, async (req, res) => {
    const targetClassId = parsePositiveId(req.params.classId);
    if (!targetClassId) {
      return res.status(422).json({ success: false, message: "Mã lớp đích không hợp lệ.", errorCode: "VALIDATION_ERROR" });
    }
    try {
      if (!(await ensureTargetAccess(req, res, targetClassId))) return;
      const data = await listReusableSourceClasses(db, {
        targetClassId,
        user: req.user,
        search: req.query.search || "",
      });
      return res.json({ success: true, data });
    } catch (error) {
      return handleError(res, error, "Không thể tải danh sách lớp nguồn.");
    }
  });

  // GET /api/live-classes/:classId/content-reuse/sources/:sourceClassId/blueprint
  router.get("/:classId/content-reuse/sources/:sourceClassId/blueprint", authMiddleware, roleMiddleware, async (req, res) => {
    const targetClassId = parsePositiveId(req.params.classId);
    const sourceClassId = parsePositiveId(req.params.sourceClassId);
    if (!targetClassId || !sourceClassId) {
      return res.status(422).json({ success: false, message: "Mã lớp nguồn hoặc lớp đích không hợp lệ.", errorCode: "VALIDATION_ERROR" });
    }
    try {
      if (!(await ensureTargetAccess(req, res, targetClassId))) return;
      if (!(await ensureSourceAccess(req, res, sourceClassId))) return;
      const data = await getSourceClassBlueprint(db, { targetClassId, sourceClassId });
      return res.json({ success: true, data });
    } catch (error) {
      return handleError(res, error, "Không thể tải cấu trúc học liệu lớp nguồn.");
    }
  });

  // POST /api/live-classes/:classId/content-reuse/preview
  router.post("/:classId/content-reuse/preview", authMiddleware, roleMiddleware, async (req, res) => {
    const targetClassId = parsePositiveId(req.params.classId);
    const sourceClassId = parsePositiveId(req.body?.sourceClassId);
    if (!targetClassId) {
      return res.status(422).json({ success: false, message: "Mã lớp đích không hợp lệ.", errorCode: "VALIDATION_ERROR" });
    }
    try {
      if (!(await ensureTargetAccess(req, res, targetClassId))) return;
      if (sourceClassId && !(await ensureSourceAccess(req, res, sourceClassId))) return;
      const data = await previewContentReuse(db, { targetClassId, payload: req.body });
      return res.json({ success: true, data });
    } catch (error) {
      return handleError(res, error, "Không thể xem trước kế hoạch nhập học liệu.");
    }
  });

  // POST /api/live-classes/:classId/content-reuse/execute
  router.post("/:classId/content-reuse/execute", authMiddleware, roleMiddleware, async (req, res) => {
    const targetClassId = parsePositiveId(req.params.classId);
    const sourceClassId = parsePositiveId(req.body?.sourceClassId);
    if (!targetClassId) {
      return res.status(422).json({ success: false, message: "Mã lớp đích không hợp lệ.", errorCode: "VALIDATION_ERROR" });
    }
    let client = null;
    try {
      if (!(await ensureTargetAccess(req, res, targetClassId))) return;
      if (sourceClassId && !(await ensureSourceAccess(req, res, sourceClassId))) return;

      client = await db.getClient();
      await client.query("BEGIN");
      const rawResult = await executeContentReuse(client, {
        targetClassId,
        payload: req.body,
        actorId: req.user?.id || null,
      });
      await client.query("COMMIT");

      const { _createdQuizzes, _createdAssignments, _quizOptions, ...data } = rawResult;

      if (!data.idempotent && typeof onCurriculumMutated === "function") {
        await onCurriculumMutated({ liveClassId: targetClassId, eventType: "curriculum.upserted" }).catch(() => {});
      }

      if (!data.idempotent && typeof contentNotifier === "function") {
        const notifications = await contentNotifier(db, {
          targetClassId,
          jobId: data.jobId,
          actorId: req.user?.id || null,
          createdQuizzes: _createdQuizzes || [],
          createdAssignments: _createdAssignments || [],
          quizOptions: _quizOptions || {},
        }).catch((notifyErr) => {
          console.error("[classContentReuse] post-commit notification warning:", notifyErr?.message || notifyErr);
          return null;
        });
        if (notifications) data.notifications = notifications;
      }

      return res.status(data.idempotent ? 200 : 201).json({ success: true, data });
    } catch (error) {
      if (client) await client.query("ROLLBACK").catch(() => {});
      return handleError(res, error, "Không thể thực thi nhập học liệu từ lớp cũ.");
    } finally {
      if (client) client.release();
    }
  });

  // GET /api/live-classes/:classId/content-reuse/history
  router.get("/:classId/content-reuse/history", authMiddleware, roleMiddleware, async (req, res) => {
    const targetClassId = parsePositiveId(req.params.classId);
    if (!targetClassId) {
      return res.status(422).json({ success: false, message: "Mã lớp đích không hợp lệ.", errorCode: "VALIDATION_ERROR" });
    }
    try {
      if (!(await ensureTargetAccess(req, res, targetClassId))) return;
      if (req.query.sessionId !== undefined) {
        const sessionId = parsePositiveId(req.query.sessionId);
        if (!sessionId) return res.status(422).json({ success: false, message: "Buổi học không hợp lệ." });
        const data = await listSessionImports(db, targetClassId, sessionId);
        return res.json({ success: true, data });
      }
      const data = await listContentReuseHistory(db, {
        targetClassId,
        limit: req.query.limit,
      });
      return res.json({ success: true, data });
    } catch (error) {
      return handleError(res, error, "Không thể tải lịch sử nhập học liệu.");
    }
  });

  // POST /api/live-classes/:classId/content-reuse/jobs/:jobId/undo
  router.post("/:classId/content-reuse/jobs/:jobId/undo", authMiddleware, roleMiddleware, async (req, res) => {
    const targetClassId = parsePositiveId(req.params.classId);
    const jobId = parsePositiveId(req.params.jobId);
    if (!targetClassId || !jobId) {
      return res.status(422).json({ success: false, message: "Mã lớp hoặc mã lần nhập không hợp lệ.", errorCode: "VALIDATION_ERROR" });
    }
    let client = null;
    try {
      if (!(await ensureTargetAccess(req, res, targetClassId))) return;

      client = await db.getClient();
      await client.query("BEGIN");
      const data = await undoContentReuseJob(client, {
        targetClassId,
        jobId,
        actorId: req.user?.id || null,
      });
      await client.query("COMMIT");

      if (typeof onCurriculumMutated === "function") {
        await onCurriculumMutated({ liveClassId: targetClassId, eventType: "curriculum.upserted" }).catch(() => {});
      }

      return res.json({ success: true, data });
    } catch (error) {
      if (client) await client.query("ROLLBACK").catch(() => {});
      return handleError(res, error, "Không thể hoàn tác lần nhập học liệu này.");
    } finally {
      if (client) client.release();
    }
  });

  return router;
};

export default createClassContentReuseRouter();
