export const quizClassId = (quiz) => quiz.liveClassId ?? quiz.classId ?? quiz.live_class_id;

const toTimestamp = (value) => {
  if (!value) return 0;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : 0;
};

const classLatestSessionTimestamp = (cls) => {
  if (!Array.isArray(cls?.sessions) || cls.sessions.length === 0) return 0;
  return cls.sessions.reduce(
    (latest, session) => Math.max(latest, toTimestamp(session?.startTime ?? session?.start_time)),
    0,
  );
};

export function sortClassesNewestFirst(classes = []) {
  return [...classes].sort((a, b) => {
    const createdDiff = toTimestamp(b?.createdAt ?? b?.created_at) - toTimestamp(a?.createdAt ?? a?.created_at);
    if (createdDiff !== 0) return createdDiff;
    const sessionDiff = classLatestSessionTimestamp(b) - classLatestSessionTimestamp(a);
    if (sessionDiff !== 0) return sessionDiff;
    const quizDiff = (b?.latestQuizAtMs || 0) - (a?.latestQuizAtMs || 0);
    if (quizDiff !== 0) return quizDiff;
    const idA = Number(a?.id);
    const idB = Number(b?.id);
    if (Number.isFinite(idA) && Number.isFinite(idB) && idA !== idB) return idB - idA;
    return String(a?.title || "").localeCompare(String(b?.title || ""), "vi", { numeric: true });
  });
}

export function getQuizClasses(classes, quizzes) {
  const groups = new Map();
  for (const cls of classes) {
    const id = String(cls.id);
    groups.set(id, {
      id,
      title: cls.title || `Lớp #${id}`,
      count: 0,
      createdAt: cls.createdAt ?? cls.created_at ?? null,
      sessions: cls.sessions || [],
      latestQuizAtMs: 0,
    });
  }
  for (const quiz of quizzes) {
    const classId = quizClassId(quiz);
    if (!classId) continue;
    const id = String(classId);
    if (!groups.has(id)) {
      groups.set(id, {
        id,
        title: quiz.classTitle || `Lớp #${id}`,
        count: 0,
        createdAt: null,
        sessions: [],
        latestQuizAtMs: 0,
      });
    }
    const entry = groups.get(id);
    entry.count++;
    entry.latestQuizAtMs = Math.max(entry.latestQuizAtMs, toTimestamp(quiz.createdAt ?? quiz.created_at));
  }
  return sortClassesNewestFirst([...groups.values()]).map(({ id, title, count }) => ({ id, title, count }));
}

export function quizManagementPath(pathname, { classId, quizId, source, record, reuseId } = {}) {
  const base = pathname.startsWith("/admin/") ? "/admin/quizzes" : "/lms/teacher/quizzes";
  const params = new URLSearchParams({ tab: "manage" });
  if (classId) params.set("classId", classId);
  if (source) params.set("source", "1");
  if (reuseId) params.set("reuseId", reuseId);
  if (record) params.set("delivery", "record");
  return base + (quizId ? "/" + encodeURIComponent(quizId) + "/edit" : "") + "?" + params;
}
