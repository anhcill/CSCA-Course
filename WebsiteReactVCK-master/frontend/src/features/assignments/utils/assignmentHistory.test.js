import assert from "node:assert/strict";
import test from "node:test";
import {
  formatAttemptDuration,
  formatScoreCompact,
  getScorePolicyLabel,
  hasCompletedHistory,
  sortHistoryItems,
} from "./assignmentHistory.js";

test("hasCompletedHistory includes single-attempt quizzes, multi-attempt quizzes, and submitted homework", () => {
  assert.equal(hasCompletedHistory({ isQuiz: true, attemptCount: 1, normalizedStatus: "completed", raw: {} }), true);
  assert.equal(hasCompletedHistory({ isQuiz: true, attemptCount: 3, normalizedStatus: "todo", raw: {} }), true);
  assert.equal(hasCompletedHistory({ isQuiz: true, attemptCount: 0, normalizedStatus: "todo", raw: {} }), false);
  assert.equal(hasCompletedHistory({ isQuiz: false, normalizedStatus: "grading", raw: { submitted_at: "2026-12-08T10:00:00Z" } }), true);
  assert.equal(hasCompletedHistory({ isQuiz: false, normalizedStatus: "todo", raw: {} }), false);
});

test("sortHistoryItems orders by latest submission time descending", () => {
  const items = [
    { id: 1, raw: { submitted_at: "2026-12-01T08:00:00Z" } },
    { id: 2, raw: { submitted_at: "2026-12-08T09:00:00Z" } },
    { id: 3, raw: { submitted_at: "2026-12-05T12:00:00Z" } },
  ];
  assert.deepEqual(sortHistoryItems(items).map((item) => item.id), [2, 3, 1]);
});

test("formatScoreCompact trims trailing zeros cleanly", () => {
  assert.equal(formatScoreCompact(18, 22), "18 / 22");
  assert.equal(formatScoreCompact(18.5, 22), "18.5 / 22");
  assert.equal(formatScoreCompact(18.25, 22.0), "18.25 / 22");
  assert.equal(formatScoreCompact(null, 10), null);
});

test("formatAttemptDuration formats seconds, minutes, and hours cleanly", () => {
  assert.equal(formatAttemptDuration(42), "42 giây");
  assert.equal(formatAttemptDuration(120), "2 phút");
  assert.equal(formatAttemptDuration(125), "2 phút 5 giây");
  assert.equal(formatAttemptDuration(3900), "1 giờ 5 phút");
  assert.equal(formatAttemptDuration(null), null);
});

test("getScorePolicyLabel maps policy values to readable Vietnamese labels", () => {
  assert.equal(getScorePolicyLabel("best"), "Lấy điểm cao nhất");
  assert.equal(getScorePolicyLabel("latest"), "Lấy lần gần nhất");
  assert.equal(getScorePolicyLabel("first"), "Lấy lần đầu tiên");
});
