import assert from "node:assert/strict";
import test from "node:test";
import { getQuizClasses, quizManagementPath } from "./quizManagement.js";

test("Keep empty classes, separate duplicate titles, and count live quizzes by ID", () => {
  assert.deepEqual(getQuizClasses(
    [{ id: 1, title: "Lớp 10" }, { id: 2, title: "Lớp 2" }],
    [{ liveClassId: "1" }, { classId: 1 }, { live_class_id: 3, classTitle: "Lớp 2" }, { courseId: 4 }],
  ), [
    { id: "2", title: "Lớp 2", count: 0 },
    { id: "3", title: "Lớp 2", count: 1 },
    { id: "1", title: "Lớp 10", count: 2 },
  ]);
});

for (const [origin, base] of [["/admin/classes/7", "/admin/quizzes"], ["/lms/teach/classes/7", "/lms/teacher/quizzes"]]) {
  test("Open the source quiz and its own class from " + origin, () => {
    const options = { classId: 12, source: true };
    const query = "?tab=manage&classId=12&source=1";
    assert.equal(quizManagementPath(origin, options), base + query);
    assert.equal(quizManagementPath(origin, { ...options, quizId: 45 }), base + "/45/edit" + query);
  });
}
