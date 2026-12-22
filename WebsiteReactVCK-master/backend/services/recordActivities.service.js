import { watchWaiverUntil } from "./recordWatchWindow.js";

export const unitColumn = type => type === "lesson" ? "lesson_id" : "class_session_id";

// Identifiers are supplied only by static curriculum queries below.
export function materialSql(type, alias) {
  const lesson = type === "lesson";
  const column = unitColumn(type);
  const link = lesson ? "lesson_id" : "session_id";
  const placements = lesson ? "lesson_learning_file_placements" : "lms_learning_file_placements";
  return `(EXISTS (SELECT 1 FROM learning_unit_theory h WHERE h.${column}=${alias}.id
      AND COALESCE(NULLIF(trim(h.content_html),''),NULLIF(trim(h.summary),''),NULLIF(trim(h.transcript),'')) IS NOT NULL)
    ${lesson ? "OR EXISTS (SELECT 1 FROM lessons l WHERE l.id="+alias+".id AND l.learning_url ~* '^https?://')" :
      "OR EXISTS (SELECT 1 FROM lms_learning_files l WHERE l.class_session_id="+alias+".id AND l.status='ready' AND l.deleted_at IS NULL)"}
    OR EXISTS (SELECT 1 FROM ${placements} f JOIN lms_learning_files lf ON lf.id=f.file_id
      WHERE f.${column}=${alias}.id AND lf.status='ready' AND lf.deleted_at IS NULL ${lesson ? "" : "AND f.deleted_at IS NULL"})
    OR EXISTS (SELECT 1 FROM session_vocabularies v WHERE v.${link}=${alias}.id)
    OR EXISTS (SELECT 1 FROM session_formulas m WHERE m.${link}=${alias}.id))`;
}

export function nonVideoSql(type, alias) {
  const col = unitColumn(type);
  return `CASE WHEN EXISTS (SELECT 1 FROM record_unit_surveys s WHERE s.${col}=${alias}.id AND s.enabled) THEN 'survey'
    WHEN EXISTS (SELECT 1 FROM assignments a WHERE a.${col}=${alias}.id)
      OR EXISTS (SELECT 1 FROM quizzes q WHERE q.${col}=${alias}.id AND q.status='PUBLISHED'
        AND EXISTS (SELECT 1 FROM quiz_questions qq WHERE qq.quiz_id=q.id)) THEN 'exercise'
    WHEN ${materialSql(type,alias)} THEN 'material' END`;
}

export function activityState(unit, row) {
  const videoDone = !unit.hasVideo || unit.isVideoCompleted;
  const requiresAssignments = !unit.hasVideo && row.assignment_count > 0;
  const pendingAssignments = requiresAssignments && row.pending_count > 0;
  const pendingSurvey = Boolean(row.survey_id && !row.rating);
  const pendingActivity = pendingAssignments ? "Nộp bài tự luận" : pendingSurvey ? "Gửi khảo sát" : null;
  const hasTasks = unit.hasVideo || unit.quizCount > 0 || requiresAssignments || row.survey_id;
  return {
    ...unit, isVideoCompleted: videoDone, pendingActivity,
    watchWaiverUntil: unit.hasVideo ? watchWaiverUntil() : null,
    readingOnly: !hasTasks && Boolean(row.has_material),
    assignmentCount: Number(row.assignment_count), hasSurvey: Boolean(row.survey_id),
    videoRequirements: unit.hasVideo ? row.gates || [] : [],
    isCompleted: hasTasks ? Boolean(videoDone && unit.isQuizCompleted && !pendingActivity) : Boolean(row.has_material && row.confirmed),
  };
}

const pendingGateSql = `q.status='PUBLISHED' AND q.video_gate <> 'none'
  AND NOT EXISTS (
    SELECT 1 FROM quiz_attempts qa WHERE qa.quiz_id=q.id AND qa.user_id=$2
      AND (qa.video_course_profile_id=$3 OR qa.video_course_profile_id IS NULL)
      AND (lower(qa.status::text) IN ('submitted','graded','completed') OR qa.submitted_at IS NOT NULL)
      AND (q.video_gate='submit' OR (qa.max_score>0 AND qa.score*100.0/qa.max_score>=COALESCE(q.passing_score,60)))
  )`;

// Playback and heartbeat calls only need the gate, not the full learning materials.
export async function needsPretest(db, ctx, userId, profileId) {
  const column = ctx.classSessionId ? "class_session_id" : "lesson_id";
  const result = await db.query(`SELECT 1 FROM quizzes q WHERE q.${column}=$1 AND ${pendingGateSql} LIMIT 1`,
    [ctx.classSessionId || ctx.lessonId, userId, profileId]);
  return result.rows.length > 0;
}

// A single batch per curriculum. Reused sessions use the source ID for shared
// materials/surveys/gates while read confirmations stay isolated per slice/unit ID.
export async function withActivities(db, units, userId, profileId) {
  if (!units.length) return units;
  const unitType = units[0].type || units[0].unitType;
  const column = unitColumn(unitType);
  const sourceIds = units.map(u => u.sourceClassSessionId || u.id);
  const readUnitIds = units.map(u => u.id);
  const { rows } = await db.query(`
    SELECT t.ord, t.id, s.id AS survey_id, r.rating,
      ${materialSql(unitType, "t")} AS has_material,
      EXISTS(SELECT 1 FROM record_read_confirmations c WHERE c.profile_id=$3 AND c.user_id=$2
        AND c.unit_id=t.read_unit_id AND c.unit_type=$4) AS confirmed,
      a.assignment_count, a.pending_count, gates.items AS gates
    FROM unnest($1::bigint[], $5::bigint[]) WITH ORDINALITY AS t(id, read_unit_id, ord)
    LEFT JOIN record_unit_surveys s ON s.${column}=t.id AND s.enabled
    LEFT JOIN record_survey_responses r ON r.survey_id=s.id AND r.user_id=$2 AND r.profile_id=$3
    LEFT JOIN LATERAL (
      SELECT count(*)::int AS assignment_count, count(*) FILTER (WHERE NOT EXISTS (
        SELECT 1 FROM assignment_submissions sub WHERE sub.assignment_id=x.id
          AND sub.user_id=$2 AND sub.video_course_profile_id=$3 AND sub.submitted_at IS NOT NULL
      ))::int AS pending_count FROM assignments x WHERE x.${column}=t.id
    ) a ON true
    LEFT JOIN LATERAL (
      SELECT jsonb_agg(jsonb_build_object('id',q.id::text,'title',q.title,'mode',q.video_gate,
        'passingScore',COALESCE(q.passing_score,60)) ORDER BY q.id) AS items
      FROM quizzes q WHERE q.${column}=t.id AND ${pendingGateSql}
    ) gates ON true
    ORDER BY t.ord ASC`, [sourceIds, userId, profileId, unitType, readUnitIds]);
  const byOrd = new Map(rows.map(row => [Number(row.ord), row]));
  return units.map((unit, i) => activityState(unit, byOrd.get(i + 1) || rows[i] || {}));
}

export async function surveyDetail(db, unit, userId, profileId) {
  const col = unitColumn(unit.type || unit.unitType);
  const { rows } = await db.query(`
    SELECT s.id, s.prompt, r.rating, r.feedback FROM record_unit_surveys s
    LEFT JOIN record_survey_responses r ON r.survey_id=s.id AND r.user_id=$2 AND r.profile_id=$3
    WHERE s.${col}=$1 AND s.enabled`, [unit.sourceClassSessionId || unit.id, userId, profileId]);
  return rows[0] || null;
}

export async function submitSurvey(db, surveyId, userId, profileId, body) {
  if (!Number.isInteger(body.rating) || body.rating < 1 || body.rating > 5 ||
      typeof body.feedback !== "string" || body.feedback.length > 2000) return false;
  const result = await db.query(`
    INSERT INTO record_survey_responses(survey_id,profile_id,user_id,rating,feedback)
    SELECT id,$2,$3,$4,$5 FROM record_unit_surveys WHERE id=$1 AND enabled AND prompt=$6
    ON CONFLICT DO NOTHING RETURNING survey_id`,
    [surveyId,profileId,userId,body.rating,body.feedback.trim(),body.prompt]);
  return result.rows.length === 1;
}
