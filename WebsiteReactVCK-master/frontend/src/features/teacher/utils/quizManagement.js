export const quizClassId = (quiz) => quiz.liveClassId ?? quiz.classId ?? quiz.live_class_id;

export function getQuizClasses(classes, quizzes) {
  const groups = new Map();
  for (const cls of classes) {
    const id = String(cls.id);
    groups.set(id, { id, title: cls.title || `Lớp #${id}`, count: 0 });
  }
  for (const quiz of quizzes) {
    const classId = quizClassId(quiz);
    if (!classId) continue;
    const id = String(classId);
    if (!groups.has(id)) groups.set(id, { id, title: quiz.classTitle || `Lớp #${id}`, count: 0 });
    groups.get(id).count++;
  }
  return [...groups.values()].sort((a, b) => a.title.localeCompare(b.title, "vi", { numeric: true }));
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
