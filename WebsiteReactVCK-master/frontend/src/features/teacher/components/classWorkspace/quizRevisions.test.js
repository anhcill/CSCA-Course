import test from "node:test";
import assert from "node:assert/strict";
import { applyQuizRevisions, buildReusePayload } from "./contentReuseUtils.js";

const source = { sourceSessions: [{ id: 4, items: { quizzes: [
  { id: 17, title: "Chương VIII", status: "PUBLISHED" },
  { id: 18, title: "Bài khác" },
  { id: 29, title: "Chương VIII (Bản sửa)", status: "DRAFT", questionCount: 21 },
] } }] };
const { sourceSessions } = applyQuizRevisions(source, new Map([[17, 29]]));
const payload = itemIds => buildReusePayload({
  sourceSessions, sourceClassId: 2, quizConfig: { statusMode: "keep" },
  quizOverrides: { 17: { durationMinutes: 35 } },
  rowMappings: [{ targetSessionId: 9, sources: [
    { sourceSessionId: 4, resources: { quizzes: { enabled: true, itemIds } } },
  ] }],
});
const ids = result => result.mappings[0].sources[0].resources.quizzes.itemIds;

test("Select all copies the revision once and leaves the original unchanged", () => {
  assert.deepEqual(ids(payload(null)), [29, 18]);
  assert.equal(sourceSessions[0].items.quizzes[0].questionCount, 21);
  assert.equal(source.sourceSessions[0].items.quizzes.length, 3);
  assert.equal(source.sourceSessions[0].items.quizzes[0].revisionId, undefined);
});

test("Explicit selection keeps the source title, publish setting and per-quiz overrides", () => {
  const result = payload([17]);
  assert.deepEqual(ids(result), [29]);
  assert.deepEqual(result.quizOptions.quizOverrides[29], {
    title: "Chương VIII", durationMinutes: 35, status: "published",
  });
  assert.deepEqual(ids(payload([18])), [18]);
});
