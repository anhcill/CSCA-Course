-- Migration 094: Class Content Reuse Import Jobs (Audit, Idempotency & Undo)
-- Tracks flexible class-to-class and session-to-session content reuse runs
-- (quizzes, assignments, vocabularies, formulas, files/slides, theory, videos, chapters).

CREATE TABLE IF NOT EXISTS class_content_import_jobs (
  id BIGSERIAL PRIMARY KEY,
  operation_key VARCHAR(160) NOT NULL UNIQUE,
  source_live_class_id BIGINT REFERENCES live_classes(id) ON DELETE SET NULL,
  target_live_class_id BIGINT NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
  actor_id BIGINT REFERENCES users(id) ON DELETE SET NULL,
  mode VARCHAR(32) NOT NULL DEFAULT 'full_class'
    CHECK (mode IN ('full_class', 'partial_sessions', 'single_session')),
  conflict_policy VARCHAR(40) NOT NULL DEFAULT 'append_skip_duplicates'
    CHECK (conflict_policy IN ('append_skip_duplicates', 'append_all', 'replace_selected_types')),
  request_payload JSONB NOT NULL DEFAULT '{}'::jsonb,
  summary_json JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_manifest JSONB NOT NULL DEFAULT '{}'::jsonb,
  status VARCHAR(24) NOT NULL DEFAULT 'completed'
    CHECK (status IN ('completed', 'undone')),
  undone_at TIMESTAMPTZ,
  undone_by BIGINT REFERENCES users(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_class_content_import_jobs_target_created
  ON class_content_import_jobs (target_live_class_id, created_at DESC, id DESC);

CREATE INDEX IF NOT EXISTS idx_class_content_import_jobs_source
  ON class_content_import_jobs (source_live_class_id)
  WHERE source_live_class_id IS NOT NULL;
