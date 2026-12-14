export async function listSessionImports(db, classId, sessionId) {
  const { rows } = await db.query(
    `SELECT j.id, j.created_at, j.source_live_class_id, c.title AS class_title,
            j.created_manifest->'sessionImports'->($2::bigint::text) AS sources,
            j.request_payload->'mappings' AS mappings, j.summary_json
       FROM class_content_import_jobs j
       LEFT JOIN live_classes c ON c.id = j.source_live_class_id
      WHERE j.target_live_class_id = $1 AND j.status = 'completed'
        AND (j.request_payload->'mappings') @> jsonb_build_array(jsonb_build_object('targetSessionId', $2::bigint))
      ORDER BY j.created_at DESC, j.id DESC`,
    [classId, sessionId],
  );
  const history = [];
  const legacyIds = new Set();
  for (const row of rows) {
    const entry = {
      id: Number(row.id), createdAt: row.created_at,
      sourceClassId: Number(row.source_live_class_id), sourceClassTitle: row.class_title,
    };
    if (Array.isArray(row.sources)) {
      if (row.sources.length) history.push({ ...entry, sources: row.sources });
      continue;
    }
    // Older imports only recorded counts for the whole job, not per source.
    const mapping = row.mappings.find(m => Number(m.targetSessionId) === Number(sessionId));
    if (!mapping) continue;
    const counts = {};
    for (const type of ["quizzes", "assignments", "files", "vocabularies", "formulas", "theory", "videos"]) {
      const totals = row.summary_json?.[type];
      const count = Number(totals?.create || 0) + Number(totals?.update || 0);
      if (count) counts[type] = count;
    }
    if (!Object.keys(counts).length) continue;
    const sources = mapping.sources.map(({ sourceSessionId }) => {
      legacyIds.add(Number(sourceSessionId));
      return { sourceSessionId: Number(sourceSessionId) };
    });
    history.push({ ...entry, sources, legacy: true, counts: row.mappings.length === 1 ? counts : null });
  }
  if (legacyIds.size) {
    const sessions = await db.query(
      "SELECT id, live_class_id, title FROM class_sessions WHERE id = ANY($1::bigint[])", [[...legacyIds]],
    );
    const titles = new Map(sessions.rows.map(s => [s.live_class_id + "/" + s.id, s.title]));
    for (const entry of history.filter(e => e.legacy)) {
      for (const src of entry.sources) src.title = titles.get(entry.sourceClassId + "/" + src.sourceSessionId);
    }
  }
  return history;
}
