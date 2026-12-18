import test from "node:test";
import assert from "node:assert/strict";
import { start, end, watchWaiverUntil } from "./recordWatchWindow.js";
import { activityState } from "./recordActivities.service.js";

test("Record watch waiver lasts exactly five days, with an exclusive end", () => {
  assert.equal(end - start, 120 * 60 * 60 * 1000);
  assert.equal(watchWaiverUntil(start - 1), null);
  assert.equal(watchWaiverUntil(start), end);
  assert.equal(watchWaiverUntil(end - 1), end);
  assert.equal(watchWaiverUntil(end), null);
});

test("the waiver preserves watch history, quiz requirements and pending surveys", (t) => {
  t.mock.method(Date, "now", () => start);
  const unit = { hasVideo: true, isVideoCompleted: false, progressPercent: 12, quizCount: 1, isQuizCompleted: false };
  const state = activityState(unit, { gates: [{ id: "1", mode: "submit" }], survey_id: 4 });
  assert.equal(state.watchWaiverUntil, end);
  assert.equal(state.progressPercent, 12);
  assert.equal(state.isVideoCompleted, false);
  assert.equal(state.isQuizCompleted, false);
  assert.equal(state.isCompleted, false);
  assert.equal(state.videoRequirements.length, 1);
  assert.ok(state.pendingActivity);
  assert.equal(activityState({ ...unit, hasVideo: false }, {}).watchWaiverUntil, null);
});
