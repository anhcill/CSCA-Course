import assert from "node:assert/strict";
import test from "node:test";
import { getQuizClasses, quizManagementPath, sortClassesNewestFirst } from "./quizManagement.js";

test("Keep empty classes, separate duplicate titles, count live quizzes by ID, and sort newest classes first", () => {
  assert.deepEqual(getQuizClasses(
    [
      { id: 4, title: "Vật Lý CSCA- Lớp 02", createdAt: "2026-10-08T16:21:00Z" },
      { id: 11, title: "Vật lý tháng 1/2027 Lớp 01", createdAt: "2026-12-04T18:49:00Z" },
      { id: 6, title: "Lớp học thử toán CSCA", createdAt: "2026-10-19T08:40:00Z" },
    ],
    [
      { liveClassId: "4" },
      { classId: 4 },
      { live_class_id: 11 },
      { live_class_id: 99, classTitle: "Lớp mới từ quiz", createdAt: "2026-12-20T00:00:00Z" },
      { courseId: 999 },
    ],
  ), [
    { id: "11", title: "Vật lý tháng 1/2027 Lớp 01", count: 1 },
    { id: "6", title: "Lớp học thử toán CSCA", count: 0 },
    { id: "4", title: "Vật Lý CSCA- Lớp 02", count: 2 },
    { id: "99", title: "Lớp mới từ quiz", count: 1 },
  ]);

  assert.deepEqual(
    sortClassesNewestFirst([
      { id: "5", title: "Toán CSCA - Lớp 01", createdAt: "2026-10-08T16:21:00Z" },
      { id: "12", title: "Tiếng trung xã hội tháng 01/2027", createdAt: "2026-12-04T18:52:00Z" },
      { id: "11", title: "Vật lý tháng 1/2027 Lớp 01", createdAt: "2026-12-04T18:49:00Z" },
    ]).map((c) => c.id),
    ["12", "11", "5"],
  );
});

for (const [origin, base] of [["/admin/classes/7", "/admin/quizzes"], ["/lms/teach/classes/7", "/lms/teacher/quizzes"]]) {
  test("Open the source quiz and its own class from " + origin, () => {
    const options = { classId: 12, source: true };
    const query = "?tab=manage&classId=12&source=1";
    assert.equal(quizManagementPath(origin, options), base + query);
    assert.equal(quizManagementPath(origin, { ...options, quizId: 45 }), base + "/45/edit" + query);
  });
}
