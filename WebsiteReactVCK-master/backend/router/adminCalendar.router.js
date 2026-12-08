import express from "express";
import { getClient, query } from "../db/connect.js";
import protectRoute from "../middleware/protectRoute.js";
import requireAdmin from "../middleware/requireAdmin.js";
import {
  getMeetingProvider,
  notifyClassStudents,
  validateMeetingUrl,
} from "../services/liveClass.service.js";
import { enqueueManagementCalendarDelivery } from "../services/managementCalendarDelivery.service.js";
import { recordAuditEvent } from "../services/audit.service.js";
import { resolveSubjectMeta } from "../utils/subjectClassifier.js";

const router = express.Router();
const adminOnly = [protectRoute, requireAdmin];

const VIETNAM_TZ = "Asia/Ho_Chi_Minh";

const getVietnamTodayStart = (now = new Date()) => {
  const dateStr = new Intl.DateTimeFormat("en-CA", {
    timeZone: VIETNAM_TZ,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  return new Date(`${dateStr}T00:00:00+07:00`);
};

const parseOptionalDate = (raw, fieldName) => {
  if (!raw) return null;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) {
    const error = new Error(`${fieldName} không hợp lệ`);
    error.statusCode = 422;
    throw error;
  }
  return parsed;
};

const parsePositiveId = (value) => {
  if (!/^\d+$/.test(String(value || ""))) return null;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
};

// Helper to detect overlaps between two active sessions
const isOverlapping = (aStart, aEnd, bStart, bEnd) => {
  const as = new Date(aStart).getTime();
  const ae = new Date(aEnd).getTime();
  const bs = new Date(bStart).getTime();
  const be = new Date(bEnd).getTime();
  return as < be && ae > bs;
};

const buildNonDateFilters = ({ courseId, classId, teacherId, status }) => {
  const values = [];
  const filters = ["lc.status <> 'cancelled'"];

  if (courseId && /^\d+$/.test(String(courseId))) {
    values.push(Number(courseId));
    filters.push(`lc.course_id = $${values.length}`);
  }
  if (classId && /^\d+$/.test(String(classId))) {
    values.push(Number(classId));
    filters.push(`cs.live_class_id = $${values.length}`);
  }
  if (teacherId && /^\d+$/.test(String(teacherId))) {
    values.push(Number(teacherId));
    filters.push(`(
      (lc.instructor_id = $${values.length} AND NOT EXISTS (
        SELECT 1 FROM class_teachers former
        WHERE former.live_class_id = lc.id AND former.teacher_id = $${values.length}
      )) OR EXISTS (
        SELECT 1 FROM class_teachers ct
        WHERE ct.live_class_id = lc.id AND ct.teacher_id = $${values.length} AND ct.status = 'active'
      )
    )`);
  }
  if (status && ["scheduled", "live", "completed", "cancelled", "rescheduled"].includes(status)) {
    // Session storage uses `ended`; the UI uses the learner-friendly `completed`.
    values.push(status === "completed" ? "ended" : status);
    filters.push(`cs.status = $${values.length}`);
  }

  return { values, filters };
};

// GET /api/admin/calendar — Overview of class sessions separated by subject with conflict detection
router.get("/", adminOnly, async (req, res) => {
  try {
    const { from, to, bucket, courseId, classId, teacherId, status } = req.query;
    const requestedBucket = ["upcoming", "past", "all"].includes(bucket) ? bucket : "";

    const parsedFrom = parseOptionalDate(from, "from");
    const parsedTo = parseOptionalDate(to, "to");
    const todayStart = getVietnamTodayStart();

    let fromDate = parsedFrom;
    let toDate = parsedTo;

    if (requestedBucket === "upcoming") {
      fromDate = parsedFrom && parsedFrom > todayStart ? parsedFrom : todayStart;
    } else if (requestedBucket === "past") {
      const pastCeiling = new Date(todayStart.getTime() - 1);
      toDate = parsedTo && parsedTo < pastCeiling ? parsedTo : pastCeiling;
    } else if (!requestedBucket && !parsedFrom && !parsedTo) {
      fromDate = new Date(Date.now() - 7 * 86400000);
      toDate = new Date(Date.now() + 35 * 86400000);
    }

    if (fromDate && toDate && toDate < fromDate) {
      return res.status(422).json({ success: false, message: "Khoảng thời gian lọc không hợp lệ" });
    }

    const { values: sharedValues, filters: sharedFilters } = buildNonDateFilters({
      courseId,
      classId,
      teacherId,
      status,
    });

    const values = [...sharedValues];
    const filters = [...sharedFilters];
    if (fromDate) {
      values.push(fromDate.toISOString());
      filters.push(`cs.start_time >= $${values.length}`);
    }
    if (toDate) {
      values.push(toDate.toISOString());
      filters.push(`cs.start_time <= $${values.length}`);
    }

    const orderClause = requestedBucket === "past"
      ? "ORDER BY cs.start_time DESC, cs.id DESC"
      : "ORDER BY cs.start_time ASC, cs.id ASC";

    const sessionsSql = `
      SELECT 
        cs.id, cs.live_class_id, cs.title,
        cs.start_time, cs.end_time, cs.meet_url AS meeting_url,
        (cs.passcode IS NOT NULL AND cs.passcode <> '') AS has_passcode,
        CASE WHEN cs.status = 'ended' THEN 'completed' ELSE cs.status END AS status,
        cs.original_start_at, cs.original_end_at, cs.change_reason,
        cs.schedule_id, cs.version, cs.session_kind,
        lc.title AS live_class_title,
        (lc.management_class_source_id IS NOT NULL) AS is_management_synced,
        c.id AS course_id, c.title AS course_title, c.category AS course_category,
        (cs.management_session_source_id IS NOT NULL OR sched.management_schedule_source_id IS NOT NULL) AS meeting_managed_externally,
        u.id AS teacher_id, COALESCE(u.username, u.email) AS teacher_name, u.email AS teacher_email,
        ARRAY(
          SELECT DISTINCT assigned.teacher_id
          FROM (
            SELECT lc.instructor_id AS teacher_id
            WHERE lc.instructor_id IS NOT NULL AND NOT EXISTS (
              SELECT 1 FROM class_teachers former
              WHERE former.live_class_id = lc.id AND former.teacher_id = lc.instructor_id
            )
            UNION ALL
            SELECT ct.teacher_id FROM class_teachers ct
            WHERE ct.live_class_id = lc.id AND ct.status = 'active'
          ) assigned
          WHERE assigned.teacher_id IS NOT NULL
        ) AS teacher_ids,
        ARRAY(
          SELECT COALESCE(assigned_user.username, assigned_user.email)
          FROM users assigned_user
          WHERE assigned_user.id = ANY(ARRAY(
            SELECT DISTINCT assigned.teacher_id
            FROM (
              SELECT lc.instructor_id AS teacher_id
              WHERE lc.instructor_id IS NOT NULL AND NOT EXISTS (
                SELECT 1 FROM class_teachers former
                WHERE former.live_class_id = lc.id AND former.teacher_id = lc.instructor_id
              )
              UNION ALL
              SELECT ct.teacher_id FROM class_teachers ct
              WHERE ct.live_class_id = lc.id AND ct.status = 'active'
            ) assigned
            WHERE assigned.teacher_id IS NOT NULL
          ))
          ORDER BY COALESCE(assigned_user.username, assigned_user.email)
        ) AS teacher_names,
        (SELECT COUNT(*)::int FROM class_enrollments ce
         WHERE ce.live_class_id = cs.live_class_id AND ce.status = 'active' AND ce.is_internal_test = FALSE) AS enrolled_count,
        (SELECT COUNT(*)::int
         FROM class_session_change_logs cl
         WHERE cl.session_id = cs.id
            OR (cs.schedule_id IS NOT NULL AND cl.schedule_id = cs.schedule_id)) AS change_log_count
      FROM class_sessions cs
      JOIN live_classes lc ON lc.id = cs.live_class_id
      LEFT JOIN courses c ON c.id = lc.course_id
      LEFT JOIN class_schedules sched ON sched.id = cs.schedule_id
      LEFT JOIN users u ON u.id = lc.instructor_id
      WHERE ${filters.join(" AND ")}
      ${orderClause}
    `;

    const tabCountValues = [...sharedValues, todayStart.toISOString()];
    const tabCountIdx = tabCountValues.length;
    const tabCountsSql = `
      SELECT
        COUNT(*) FILTER (WHERE cs.start_time >= $${tabCountIdx})::int AS upcoming_count,
        COUNT(*) FILTER (WHERE cs.start_time < $${tabCountIdx})::int AS past_count
      FROM class_sessions cs
      JOIN live_classes lc ON lc.id = cs.live_class_id
      WHERE ${sharedFilters.join(" AND ")}
    `;

    const [sessionsRes, tabCountsRes, classesRes, teachersRes] = await Promise.all([
      query(sessionsSql, values),
      query(tabCountsSql, tabCountValues),
      query(`
        SELECT lc.id, lc.title, c.id AS course_id, c.title AS course_title, c.category AS course_category,
               COALESCE(u.username, u.email) AS teacher_name
        FROM live_classes lc
        LEFT JOIN courses c ON c.id = lc.course_id
        LEFT JOIN users u ON u.id = lc.instructor_id
        WHERE lc.status <> 'cancelled'
        ORDER BY lc.title ASC
      `),
      query(`
        SELECT DISTINCT u.id, COALESCE(u.username, u.email) AS full_name, u.email
        FROM users u
        JOIN (
          SELECT lc.instructor_id AS teacher_id
          FROM live_classes lc
          WHERE lc.status <> 'cancelled' AND lc.instructor_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM class_teachers former
            WHERE former.live_class_id = lc.id AND former.teacher_id = lc.instructor_id
          )
          UNION
          SELECT ct.teacher_id
          FROM class_teachers ct
          JOIN live_classes lc2 ON lc2.id = ct.live_class_id
          WHERE ct.status = 'active' AND lc2.status <> 'cancelled'
        ) assigned ON assigned.teacher_id = u.id
        WHERE u.role = 'creator'
        ORDER BY COALESCE(u.username, u.email) ASC
      `),
    ]);

    const sessions = sessionsRes.rows.map((row) => {
      const subject = resolveSubjectMeta({
        liveClassTitle: row.live_class_title,
        courseTitle: row.course_title,
        courseCategory: row.course_category,
        courseId: row.course_id,
      });
      const meetingProvider = getMeetingProvider(row.meeting_url);
      return {
        ...row,
        subject_key: subject.key,
        subject_label: subject.label,
        subject_short_label: subject.shortLabel,
        subject_order: subject.order,
        has_meeting_link: Boolean(row.meeting_url),
        meeting_provider: meetingProvider,
      };
    });

    const classes = classesRes.rows.map((cls) => {
      const subject = resolveSubjectMeta({
        liveClassTitle: cls.title,
        courseTitle: cls.course_title,
        courseCategory: cls.course_category,
        courseId: cls.course_id,
      });
      return {
        ...cls,
        subject_key: subject.key,
        subject_label: subject.label,
        subject_short_label: subject.shortLabel,
        subject_order: subject.order,
      };
    });

    // Run conflict detection on active sessions
    const conflicts = [];
    for (let i = 0; i < sessions.length; i++) {
      for (let j = i + 1; j < sessions.length; j++) {
        const sA = sessions[i];
        const sB = sessions[j];
        if (["cancelled", "completed"].includes(sA.status) || ["cancelled", "completed"].includes(sB.status)) {
          continue;
        }

        if (isOverlapping(sA.start_time, sA.end_time, sB.start_time, sB.end_time)) {
          const teacherIdsA = (sA.teacher_ids || (sA.teacher_id ? [sA.teacher_id] : [])).map(String);
          const teacherIdsB = new Set((sB.teacher_ids || (sB.teacher_id ? [sB.teacher_id] : [])).map(String));
          const sharedTeacherId = teacherIdsA.find((id) => teacherIdsB.has(id));
          if (sharedTeacherId) {
            const teacherName = (sA.teacher_names || []).join(", ") || sA.teacher_name || "được phân công";
            conflicts.push({
              type: "teacher_conflict",
              message: `Giáo viên ${teacherName} bị trùng lịch dạy giữa lớp "${sA.live_class_title}" và "${sB.live_class_title}"`,
              sessionA: { id: sA.id, title: sA.title, classTitle: sA.live_class_title, start: sA.start_time, end: sA.end_time },
              sessionB: { id: sB.id, title: sB.title, classTitle: sB.live_class_title, start: sB.start_time, end: sB.end_time },
            });
          } else if (sA.live_class_id === sB.live_class_id) {
            conflicts.push({
              type: "class_overlap",
              message: `Lớp "${sA.live_class_title}" có 2 buổi học bị trùng thời gian (${sA.title} & ${sB.title})`,
              sessionA: { id: sA.id, title: sA.title, classTitle: sA.live_class_title, start: sA.start_time, end: sA.end_time },
              sessionB: { id: sB.id, title: sB.title, classTitle: sB.live_class_title, start: sB.start_time, end: sB.end_time },
            });
          }
        }
      }
    }

    const countsRow = tabCountsRes.rows[0] || {};
    const summary = {
      total: sessions.length,
      scheduled: sessions.filter((s) => s.status === "scheduled" || s.status === "live").length,
      rescheduled: sessions.filter((s) => s.status === "rescheduled" || Boolean(s.change_reason)).length,
      cancelled: sessions.filter((s) => s.status === "cancelled").length,
      completed: sessions.filter((s) => s.status === "completed").length,
      withMeetingLink: sessions.filter((s) => Boolean(s.meeting_url)).length,
      missingMeetingLink: sessions.filter((s) => s.status !== "cancelled" && !s.meeting_url).length,
      googleMeetCount: sessions.filter((s) => s.meeting_provider === "Google Meet" || s.meeting_provider === "Google Calendar").length,
      jitsiCount: sessions.filter((s) => s.meeting_provider === "Jitsi").length,
      conflictCount: conflicts.length,
      tabCounts: {
        upcoming: Number(countsRow.upcoming_count || 0),
        past: Number(countsRow.past_count || 0),
      },
      todayStart: todayStart.toISOString(),
    };

    return res.json({
      success: true,
      data: {
        sessions,
        conflicts,
        classes,
        teachers: teachersRes.rows,
        summary,
      },
    });
  } catch (error) {
    if (error?.statusCode === 422) {
      return res.status(422).json({ success: false, message: error.message });
    }
    console.error("Error in GET /api/admin/calendar:", error);
    return res.status(500).json({ success: false, message: "Lỗi khi lấy lịch tổng thể" });
  }
});

// PATCH /api/admin/calendar/meeting-links — Admin configures Google Meet/Zoom/Jitsi links
// for a single session or batch of upcoming class sessions, and projects updates to InternalManagement.
router.patch("/meeting-links", adminOnly, async (req, res) => {
  let client;
  try {
    const body = req.body || {};
    const scope = ["single", "class_following", "class_upcoming"].includes(body.scope)
      ? body.scope
      : "single";
    const sessionId = parsePositiveId(body.sessionId);
    const requestedClassId = parsePositiveId(body.liveClassId);

    if ((scope === "single" || scope === "class_following") && !sessionId) {
      return res.status(422).json({ success: false, message: "sessionId không hợp lệ", errorCode: "VALIDATION_ERROR" });
    }
    if (scope === "class_upcoming" && !requestedClassId && !sessionId) {
      return res.status(422).json({ success: false, message: "liveClassId hoặc sessionId là bắt buộc", errorCode: "VALIDATION_ERROR" });
    }
    if (!Object.prototype.hasOwnProperty.call(body, "meetUrl")) {
      return res.status(422).json({ success: false, message: "meetUrl là bắt buộc", errorCode: "VALIDATION_ERROR" });
    }

    const meetUrl = typeof body.meetUrl === "string" ? body.meetUrl.trim() : "";
    const meetUrlError = validateMeetingUrl(meetUrl);
    if (meetUrlError) {
      return res.status(422).json({ success: false, message: meetUrlError, errorCode: "VALIDATION_ERROR" });
    }

    const hasPasscodeField = Object.prototype.hasOwnProperty.call(body, "passcode");
    let nextPasscode = null;
    if (hasPasscodeField && body.passcode !== null && body.passcode !== undefined) {
      if (typeof body.passcode !== "string" || body.passcode.trim().length > 50) {
        return res.status(422).json({ success: false, message: "passcode không hợp lệ", errorCode: "VALIDATION_ERROR" });
      }
      nextPasscode = body.passcode.trim() || null;
    }

    client = await getClient();
    await client.query("BEGIN");

    let targetSession = null;
    if (sessionId) {
      const targetRes = await client.query(
        `SELECT cs.id, cs.live_class_id, cs.schedule_id, cs.start_time, cs.status, cs.meet_url, cs.passcode,
                lc.title AS live_class_title, lc.management_class_source_id, lc.status AS class_status
         FROM class_sessions cs
         JOIN live_classes lc ON lc.id = cs.live_class_id
         WHERE cs.id = $1
         FOR UPDATE OF cs`,
        [sessionId],
      );
      targetSession = targetRes.rows[0] || null;
      if (!targetSession) {
        await client.query("ROLLBACK");
        return res.status(404).json({ success: false, message: "Không tìm thấy buổi học", errorCode: "NOT_FOUND" });
      }
      if (scope === "single" && targetSession.status === "cancelled") {
        await client.query("ROLLBACK");
        return res.status(422).json({ success: false, message: "Không thể cấu hình phòng cho buổi học đã hủy", errorCode: "VALIDATION_ERROR" });
      }
    }

    const effectiveClassId = targetSession?.live_class_id || requestedClassId;
    const classRes = await client.query(
      `SELECT id, title, status, management_class_source_id
       FROM live_classes
       WHERE id = $1
       FOR UPDATE`,
      [effectiveClassId],
    );
    const liveClass = classRes.rows[0];
    if (!liveClass || liveClass.status === "cancelled") {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Không tìm thấy lớp học đang hoạt động", errorCode: "NOT_FOUND" });
    }

    const todayStart = getVietnamTodayStart();
    let whereSql;
    let selectParams;
    if (scope === "single") {
      whereSql = "id = $1 AND status <> 'cancelled'";
      selectParams = [targetSession.id];
    } else if (scope === "class_following") {
      whereSql = "live_class_id = $1 AND status NOT IN ('cancelled', 'ended') AND start_time >= $2";
      selectParams = [effectiveClassId, targetSession.start_time];
    } else {
      whereSql = "live_class_id = $1 AND status NOT IN ('cancelled', 'ended') AND start_time >= $2";
      selectParams = [effectiveClassId, todayStart.toISOString()];
    }

    const beforeRes = await client.query(
      `SELECT id, live_class_id, schedule_id, title, start_time, end_time, meet_url, passcode,
              management_session_source_id, version
       FROM class_sessions
       WHERE ${whereSql}
       ORDER BY start_time ASC, id ASC
       FOR UPDATE`,
      selectParams,
    );
    const existingRows = beforeRes.rows;
    if (existingRows.length === 0) {
      await client.query("ROLLBACK");
      return res.status(404).json({ success: false, message: "Không có buổi học phù hợp để cập nhật link", errorCode: "NOT_FOUND" });
    }

    const normalizedUrlValue = meetUrl || null;
    const rowsToChange = existingRows.filter((row) => (
      (row.meet_url || null) !== normalizedUrlValue ||
      (hasPasscodeField && (row.passcode || null) !== nextPasscode)
    ));

    if (rowsToChange.length === 0) {
      await client.query("COMMIT");
      return res.json({
        success: true,
        data: {
          updatedCount: 0,
          updatedSessionIds: [],
          meetUrl: normalizedUrlValue,
          provider: getMeetingProvider(normalizedUrlValue),
        },
        message: "Link phòng học đã giống với cấu hình hiện tại.",
      });
    }

    const targetIds = rowsToChange.map((row) => row.id);
    const updateRes = await client.query(
      `UPDATE class_sessions
       SET meet_url = $1,
           passcode = CASE WHEN $2::boolean THEN $3 ELSE passcode END,
           changed_by = $4,
           changed_at = NOW(),
           version = version + 1,
           updated_at = NOW()
       WHERE id = ANY($5::bigint[])
       RETURNING *`,
      [normalizedUrlValue, hasPasscodeField, nextPasscode, req.user.id, targetIds],
    );
    const updatedSessions = updateRes.rows.sort((a, b) => new Date(a.start_time) - new Date(b.start_time));
    const beforeById = new Map(rowsToChange.map((row) => [String(row.id), row]));
    const provider = getMeetingProvider(normalizedUrlValue);
    const changeReason = normalizedUrlValue
      ? `Cập nhật link ${provider || "phòng học"} từ Lịch Admin (${scope === "single" ? "1 buổi" : `${updatedSessions.length} buổi`})`
      : `Gỡ link phòng học từ Lịch Admin`;

    for (const updated of updatedSessions) {
      const prev = beforeById.get(String(updated.id));
      await client.query(
        `INSERT INTO class_session_change_logs (
           session_id, schedule_id, scope, before_state, after_state, reason, actor_id
         )
         VALUES ($1, $2, $3, $4::jsonb, $5::jsonb, $6, $7)`,
        [
          updated.id,
          updated.schedule_id,
          scope === "single" ? "single" : "all_future",
          JSON.stringify({
            hasMeetingLink: Boolean(prev?.meet_url),
            provider: getMeetingProvider(prev?.meet_url),
          }),
          JSON.stringify({
            hasMeetingLink: Boolean(updated.meet_url),
            provider,
          }),
          changeReason,
          req.user.id,
        ],
      );

      if (liveClass.management_class_source_id) {
        await enqueueManagementCalendarDelivery(client, {
          managementClassId: liveClass.management_class_source_id,
          eventType: "lms.session.upserted",
          lmsSession: updated,
          correlationId: `admin-meeting-link:${updated.id}:v${updated.version || 1}`,
        });
      }
    }

    await recordAuditEvent({
      db: client,
      actorId: req.user.id,
      action: "admin_calendar.meeting_links_updated",
      entityType: "live_class",
      entityId: liveClass.id,
      beforeState: { updatedSessionIds: targetIds },
      afterState: {
        scope,
        updatedCount: updatedSessions.length,
        hasMeetingLink: Boolean(normalizedUrlValue),
        provider,
      },
      metadata: { ip: req.ip, classTitle: liveClass.title },
    });

    await client.query("COMMIT");

    const representativeSession = updatedSessions.find((item) => new Date(item.end_time || item.start_time) >= new Date()) || updatedSessions[0];
    if (representativeSession && normalizedUrlValue) {
      await notifyClassStudents(representativeSession, "link-changed").catch((err) => {
        console.warn("Failed to notify students on admin meeting link update:", err?.message || err);
      });
    }

    return res.json({
      success: true,
      data: {
        updatedCount: updatedSessions.length,
        updatedSessionIds: updatedSessions.map((item) => item.id),
        meetUrl: normalizedUrlValue,
        provider,
      },
      message: normalizedUrlValue
        ? `Đã gắn link ${provider || "phòng học"} cho ${updatedSessions.length} buổi học.`
        : `Đã gỡ link phòng học cho ${updatedSessions.length} buổi học.`,
    });
  } catch (error) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Error in PATCH /api/admin/calendar/meeting-links:", error);
    return res.status(500).json({ success: false, message: "Không thể cập nhật link phòng học" });
  } finally {
    client?.release();
  }
});

// GET /api/admin/calendar/sessions/:sessionId/history — Get audit history of session changes
router.get("/sessions/:sessionId/history", adminOnly, async (req, res) => {
  try {
    const sessionId = Number(req.params.sessionId);
    if (!sessionId) return res.status(422).json({ success: false, message: "sessionId không hợp lệ" });

    const logsRes = await query(`
      SELECT 
        cl.id, cl.session_id, cl.schedule_id, cl.scope,
        cl.before_state, cl.after_state, cl.reason, cl.created_at,
        u.id AS actor_id, COALESCE(u.username, u.email) AS actor_name,
        u.email AS actor_email, u.role AS actor_role
      FROM class_session_change_logs cl
      LEFT JOIN users u ON u.id = cl.actor_id
      WHERE cl.session_id = $1
         OR cl.schedule_id = (SELECT schedule_id FROM class_sessions WHERE id = $1)
      ORDER BY cl.created_at DESC
    `, [sessionId]);

    const sessionRes = await query(`
      SELECT cs.id, cs.title, cs.start_time, cs.end_time,
             CASE WHEN cs.status = 'ended' THEN 'completed' ELSE cs.status END AS status,
             lc.id AS live_class_id, lc.title AS live_class_title
      FROM class_sessions cs
      JOIN live_classes lc ON lc.id = cs.live_class_id
      WHERE cs.id = $1
    `, [sessionId]);

    return res.json({
      success: true,
      data: {
        session: sessionRes.rows[0] || null,
        history: logsRes.rows,
      },
    });
  } catch (error) {
    console.error("Error in GET session change history:", error);
    return res.status(500).json({ success: false, message: "Lỗi khi lấy lịch sử thay đổi" });
  }
});

export default router;
