import test from "node:test";
import assert from "node:assert/strict";
import { listSessionImports } from "./sessionImports.service.js";

test("Use only completed imports for the requested class and session, ignoring empty imports", async () => {
  const sources = [{ sourceSessionId: 6, items: { quizzes: [{ id: 17, title: "Quiz" }] } }];
  const db = { query: async (sql, args) => {
    assert.match(sql, /target_live_class_id = \$1 AND j.status = 'completed'/);
    assert.match(sql, /'targetSessionId', \$2/);
    assert.deepEqual(args, [7, 8]);
    return { rows: [{ id: 3, sources }, { id: 2, sources: [] }] };
  } };
  const result = await listSessionImports(db, 7, 8);
  assert.equal(result.length, 1);
  assert.deepEqual(result[0].sources, sources);
});

test("Never attribute class-wide legacy totals to one session", async () => {
  const mapping = { targetSessionId: 8, sources: [{ sourceSessionId: 6 }] };
  const old = { source_live_class_id: 4, summary_json: { files: { create: 2, skip: 3 } } };
  const db = { query: async sql => sql.includes("FROM class_sessions")
    ? { rows: [{ id: 6, live_class_id: 4, title: "Hàm số" }] }
    : { rows: [{ ...old, mappings: [mapping] }, { ...old, mappings: [mapping, { targetSessionId: 12 }] }] } };
  const [single, multi] = await listSessionImports(db, 7, 8);
  assert.equal(single.sources[0].title, "Hàm số");
  assert.deepEqual(single.counts, { files: 2 });
  assert.equal(multi.counts, null);
});
