import test from "node:test";
import assert from "node:assert/strict";
import fs from "fs";
import path from "path";
import express from "express";
import { PGlite } from "@electric-sql/pglite";
import {
  ContentReuseError,
  deliverReusedContentNotifications,
  executeContentReuse,
  getSourceClassBlueprint,
  listContentReuseHistory,
  listReusableSourceClasses,
  previewContentReuse,
  suggestSessionMappings,
  undoContentReuseJob,
} from "./classContentReuse.service.js";
import { createClassContentReuseRouter } from "../router/classContentReuse.router.js";

const migration094Sql = fs.readFileSync(
  path.resolve("database/migrations/094_class_content_import_jobs.sql"),
  "utf8",
);

const createTestDb = async () => {
  const db = new PGlite();
  await db.exec(`
    CREATE TABLE users (
      id BIGSERIAL PRIMARY KEY,
      username VARCHAR(100),
      management_display_name VARCHAR(255),
      email VARCHAR(150),
      role VARCHAR(32) NOT NULL DEFAULT 'user',
      is_locked BOOLEAN NOT NULL DEFAULT FALSE,
      is_internal_test_account BOOLEAN NOT NULL DEFAULT FALSE
    );
    CREATE TABLE courses (
      id BIGSERIAL PRIMARY KEY,
      name VARCHAR(255),
      title VARCHAR(255),
      is_management_managed BOOLEAN NOT NULL DEFAULT FALSE
    );
    CREATE TABLE lms_access_grants (
      id BIGSERIAL PRIMARY KEY,
      user_id BIGINT NOT NULL REFERENCES users(id),
      course_id BIGINT NOT NULL REFERENCES courses(id),
      access_status VARCHAR(32) NOT NULL DEFAULT 'active',
      valid_from TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      valid_until TIMESTAMPTZ
    );
    CREATE TABLE live_classes (
      id BIGSERIAL PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      course_id BIGINT REFERENCES courses(id),
      instructor_id BIGINT REFERENCES users(id),
      status VARCHAR(32) NOT NULL DEFAULT 'active',
      teacher_display_name VARCHAR(255),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE TABLE class_teachers (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id),
      teacher_id BIGINT NOT NULL REFERENCES users(id),
      status VARCHAR(32) NOT NULL DEFAULT 'active',
      can_manage_curriculum BOOLEAN NOT NULL DEFAULT FALSE
    );
    CREATE TABLE class_enrollments (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id),
      user_id BIGINT NOT NULL REFERENCES users(id),
      status VARCHAR(32) NOT NULL DEFAULT 'active',
      is_internal_test BOOLEAN NOT NULL DEFAULT FALSE
    );
    CREATE TABLE student_profiles (
      user_id BIGINT PRIMARY KEY REFERENCES users(id),
      full_name VARCHAR(255)
    );
    CREATE TABLE class_chapters (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
      title VARCHAR(255) NOT NULL CHECK (length(btrim(title)) > 0),
      description TEXT NOT NULL DEFAULT '',
      objectives TEXT NOT NULL DEFAULT '',
      position INTEGER NOT NULL DEFAULT 0 CHECK (position >= 0),
      is_system_default BOOLEAN NOT NULL DEFAULT FALSE,
      created_by BIGINT REFERENCES users(id),
      updated_by BIGINT REFERENCES users(id),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX uq_class_chapters_one_default
      ON class_chapters (live_class_id) WHERE is_system_default;

    CREATE TABLE class_sessions (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
      chapter_id BIGINT REFERENCES class_chapters(id),
      title VARCHAR(255) NOT NULL,
      start_time TIMESTAMPTZ NOT NULL,
      end_time TIMESTAMPTZ NOT NULL,
      status VARCHAR(32) NOT NULL DEFAULT 'scheduled',
      session_kind VARCHAR(32) NOT NULL DEFAULT 'regular',
      version INTEGER NOT NULL DEFAULT 1,
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      UNIQUE (id, live_class_id)
    );

    CREATE TABLE lms_learning_files (
      id BIGSERIAL PRIMARY KEY,
      live_class_id BIGINT REFERENCES live_classes(id),
      class_session_id BIGINT REFERENCES class_sessions(id),
      course_id BIGINT,
      uploaded_by BIGINT,
      original_name VARCHAR(255) NOT NULL,
      storage_key VARCHAR(255) NOT NULL DEFAULT 'key',
      storage_provider VARCHAR(32) NOT NULL DEFAULT 'r2',
      mime_type VARCHAR(120) NOT NULL DEFAULT 'application/pdf',
      size_bytes BIGINT NOT NULL DEFAULT 1024,
      visibility VARCHAR(32) NOT NULL DEFAULT 'CLASS_ONLY',
      status VARCHAR(32) NOT NULL DEFAULT 'ready',
      deleted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE lms_learning_file_placements (
      id BIGSERIAL PRIMARY KEY,
      file_id BIGINT NOT NULL REFERENCES lms_learning_files(id) ON DELETE CASCADE,
      live_class_id BIGINT NOT NULL REFERENCES live_classes(id) ON DELETE CASCADE,
      class_session_id BIGINT,
      attached_by BIGINT REFERENCES users(id),
      visibility VARCHAR(32) NOT NULL DEFAULT 'CLASS_ONLY' CHECK (visibility IN ('CLASS_ONLY', 'COURSE')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      deleted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (class_session_id, live_class_id) REFERENCES class_sessions(id, live_class_id) ON DELETE CASCADE
    );
    CREATE UNIQUE INDEX uq_learning_file_placement_session
      ON lms_learning_file_placements (file_id, live_class_id, class_session_id)
      WHERE class_session_id IS NOT NULL;

    CREATE TABLE quizzes (
      id BIGSERIAL PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      course_id BIGINT,
      lesson_id BIGINT,
      duration_minutes INTEGER NOT NULL DEFAULT 30,
      passing_score NUMERIC NOT NULL DEFAULT 60,
      description TEXT,
      status VARCHAR(32) NOT NULL DEFAULT 'DRAFT' CHECK (status IN ('DRAFT', 'PUBLISHED', 'ARCHIVED')),
      shuffle_questions BOOLEAN NOT NULL DEFAULT FALSE,
      instructor_id BIGINT,
      paper_file_id BIGINT REFERENCES lms_learning_files(id),
      solution_file_id BIGINT REFERENCES lms_learning_files(id),
      live_class_id BIGINT REFERENCES live_classes(id),
      class_session_id BIGINT REFERENCES class_sessions(id),
      activity_scope VARCHAR(32) NOT NULL DEFAULT 'homework',
      due_date TIMESTAMPTZ,
      attempt_limit SMALLINT NOT NULL DEFAULT 1 CHECK (attempt_limit BETWEEN 1 AND 5),
      available_from TIMESTAMPTZ,
      available_until TIMESTAMPTZ,
      review_policy VARCHAR(32) NOT NULL DEFAULT 'after_submit' CHECK (review_policy IN ('after_submit', 'after_close', 'never')),
      attempt_score_policy VARCHAR(32) NOT NULL DEFAULT 'best' CHECK (attempt_score_policy IN ('best', 'latest', 'first')),
      recording_curriculum_unit_override_id BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      CHECK (available_until IS NULL OR available_from IS NULL OR available_until > available_from)
    );

    CREATE TABLE quiz_question_groups (
      id BIGSERIAL PRIMARY KEY,
      quiz_id BIGINT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      group_type VARCHAR(32) NOT NULL CHECK (group_type IN ('reading_passage', 'fill_blank_pool')),
      passage_text TEXT NOT NULL,
      passage_text_cn TEXT,
      passage_text_en TEXT,
      passage_image_url TEXT,
      linked_options JSONB NOT NULL DEFAULT '[]'::jsonb,
      cloze_mode VARCHAR(32),
      sort_order INTEGER NOT NULL CHECK (sort_order > 0),
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE quiz_questions (
      id BIGSERIAL PRIMARY KEY,
      quiz_id BIGINT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      question_text TEXT NOT NULL,
      question_type VARCHAR(32) NOT NULL DEFAULT 'single_choice',
      options_json JSONB,
      correct_answer TEXT,
      explanation TEXT,
      points NUMERIC NOT NULL DEFAULT 1,
      sort_order INTEGER NOT NULL DEFAULT 1,
      group_id BIGINT REFERENCES quiz_question_groups(id) ON DELETE CASCADE,
      item_order INTEGER,
      question_text_cn TEXT,
      question_text_en TEXT,
      explanation_cn TEXT,
      explanation_en TEXT,
      image_url TEXT,
      explanation_image_url TEXT,
      sub_question_number INTEGER,
      ocr_metadata JSONB NOT NULL DEFAULT '{}'::jsonb
    );

    CREATE TABLE quiz_attempts (
      id BIGSERIAL PRIMARY KEY,
      quiz_id BIGINT NOT NULL REFERENCES quizzes(id) ON DELETE CASCADE,
      user_id BIGINT NOT NULL
    );

    CREATE TABLE assignments (
      id BIGSERIAL PRIMARY KEY,
      title VARCHAR(255) NOT NULL,
      course_id BIGINT,
      live_class_id BIGINT REFERENCES live_classes(id),
      instructor_id BIGINT,
      description TEXT,
      max_score NUMERIC NOT NULL DEFAULT 100,
      due_date TIMESTAMPTZ,
      attachment_url VARCHAR(500),
      assignment_type VARCHAR(32) NOT NULL DEFAULT 'homework',
      class_session_id BIGINT REFERENCES class_sessions(id),
      lesson_id BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE assignment_rubrics (
      assignment_id BIGINT PRIMARY KEY REFERENCES assignments(id) ON DELETE CASCADE,
      criteria_json JSONB NOT NULL,
      version INTEGER NOT NULL DEFAULT 1,
      created_by BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );

    CREATE TABLE assignment_submissions (
      id BIGSERIAL PRIMARY KEY,
      assignment_id BIGINT NOT NULL REFERENCES assignments(id) ON DELETE CASCADE,
      user_id BIGINT NOT NULL
    );

    CREATE TABLE session_vocabularies (
      id BIGSERIAL PRIMARY KEY,
      session_id BIGINT NOT NULL,
      class_id BIGINT NOT NULL,
      term VARCHAR(255) NOT NULL,
      pinyin VARCHAR(255),
      sino_vietnamese VARCHAR(255),
      meaning TEXT NOT NULL,
      part_of_speech VARCHAR(64),
      example_sentence TEXT,
      example_meaning TEXT,
      audio_url VARCHAR(500),
      order_index INTEGER NOT NULL DEFAULT 0,
      created_by BIGINT,
      updated_by BIGINT,
      topic VARCHAR(120) NOT NULL DEFAULT '',
      lesson_id BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (session_id, class_id) REFERENCES class_sessions(id, live_class_id) ON DELETE CASCADE
    );

    CREATE TABLE session_formulas (
      id BIGSERIAL PRIMARY KEY,
      session_id BIGINT NOT NULL,
      class_id BIGINT NOT NULL,
      subject VARCHAR(32) NOT NULL DEFAULT 'MATH',
      chapter_name VARCHAR(255) NOT NULL,
      name_vi VARCHAR(255) NOT NULL,
      name_zh VARCHAR(255),
      pinyin VARCHAR(255),
      latex_expression TEXT NOT NULL,
      description TEXT,
      variables_explanation JSONB NOT NULL DEFAULT '[]'::jsonb,
      conditions TEXT,
      example_problem TEXT,
      example_solution TEXT,
      order_index INTEGER NOT NULL DEFAULT 0,
      created_by BIGINT,
      updated_by BIGINT,
      lesson_id BIGINT,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      FOREIGN KEY (session_id, class_id) REFERENCES class_sessions(id, live_class_id) ON DELETE CASCADE
    );

    CREATE TABLE learning_unit_theory (
      id BIGSERIAL PRIMARY KEY,
      class_session_id BIGINT REFERENCES class_sessions(id) ON DELETE CASCADE,
      lesson_id BIGINT,
      title VARCHAR(255),
      content_html TEXT,
      summary TEXT,
      key_takeaways JSONB NOT NULL DEFAULT '[]'::jsonb,
      transcript TEXT,
      timestamps_json JSONB NOT NULL DEFAULT '[]'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX uq_learning_unit_theory_session
      ON learning_unit_theory (class_session_id) WHERE class_session_id IS NOT NULL;

    CREATE TABLE video_assets (
      id BIGSERIAL PRIMARY KEY,
      title VARCHAR(255)
    );

    CREATE TABLE class_session_videos (
      id BIGSERIAL PRIMARY KEY,
      class_session_id BIGINT REFERENCES class_sessions(id) ON DELETE CASCADE,
      lesson_id BIGINT,
      video_asset_id BIGINT NOT NULL REFERENCES video_assets(id) ON DELETE CASCADE,
      title VARCHAR(255),
      video_type VARCHAR(32) NOT NULL CHECK (video_type IN ('primary', 'supplemental')),
      sort_order INTEGER NOT NULL DEFAULT 0,
      is_published BOOLEAN NOT NULL DEFAULT TRUE,
      published_at TIMESTAMPTZ,
      available_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
    CREATE UNIQUE INDEX uq_class_session_videos_primary_session
      ON class_session_videos (class_session_id)
      WHERE class_session_id IS NOT NULL AND video_type = 'primary';

    CREATE TABLE audit_events (
      id BIGSERIAL PRIMARY KEY,
      actor_id BIGINT,
      action VARCHAR(120) NOT NULL,
      entity_type VARCHAR(80) NOT NULL,
      entity_id BIGINT,
      before_state JSONB,
      after_state JSONB,
      metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
      created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    );
  `);
  await db.exec(migration094Sql);
  return db;
};

const seedSampleClasses = async (db) => {
  await db.query(`INSERT INTO users (id, username, email, role) VALUES (1, 'admin', 'admin@moly.vn', 'admin'), (2, 'teacher_a', 'ta@moly.vn', 'creator'), (3, 'teacher_b', 'tb@moly.vn', 'creator'), (10, 'student_1', 'sv1@moly.vn', 'user'), (11, 'student_2', 'sv2@moly.vn', 'user')`);
  await db.query(`INSERT INTO student_profiles (user_id, full_name) VALUES (10, 'Nguyễn Văn A'), (11, 'Trần Thị B')`);
  await db.query(`INSERT INTO courses (id, name, title) VALUES (2, 'Toán CSCA', 'Toán CSCA')`);
  await db.query(`
    INSERT INTO live_classes (id, title, course_id, instructor_id, status)
    VALUES
      (5, 'Toán CSCA - Lớp 01 (Tháng 12)', 2, 2, 'active'),
      (9, 'Toán tháng 01/2027 Lớp 01', 2, 2, 'active')
  `);
  await db.query(`
    INSERT INTO class_teachers (live_class_id, teacher_id, status, can_manage_curriculum)
    VALUES (5, 2, 'active', TRUE), (9, 2, 'active', TRUE), (9, 3, 'active', FALSE)
  `);
  await db.query(`
    INSERT INTO class_enrollments (live_class_id, user_id, status)
    VALUES (9, 10, 'active'), (9, 11, 'active')
  `);

  await db.query(`
    INSERT INTO class_chapters (id, live_class_id, title, description, objectives, position, is_system_default)
    VALUES
      (10, 5, 'Mặc định', '', '', 0, TRUE),
      (11, 5, 'Tập hợp và Bất đẳng thức', 'Chương 1-2', 'Hiểu tập hợp', 1, FALSE),
      (12, 5, 'Hàm số', '', '', 2, FALSE),
      (13, 5, 'Hàm số (tiếp)', '', '', 3, FALSE),
      (14, 5, 'Giới hạn của dãy số và hàm số', '', '', 4, FALSE),
      (20, 9, 'Các buổi học hiện có', '', '', 0, TRUE)
  `);

  // Source sessions (class 5)
  await db.query(`
    INSERT INTO class_sessions (id, live_class_id, chapter_id, title, start_time, end_time, status)
    VALUES
      (121, 5, 11, 'Chương 1: Tập hợp; Chương 2: Bất đẳng thức', '2026-10-14T13:00:00Z', '2026-10-14T15:00:00Z', 'ended'),
      (88,  5, 12, 'Chương 3: Hàm số', '2026-10-17T13:00:00Z', '2026-10-17T15:00:00Z', 'scheduled'),
      (82,  5, 13, 'Chương 3: Hàm số (tiếp)', '2026-10-18T08:00:00Z', '2026-10-18T10:00:00Z', 'scheduled'),
      (98,  5, 14, 'Chương 14: Giới hạn của dãy số và hàm số', '2026-11-11T13:00:00Z', '2026-11-11T15:00:00Z', 'scheduled')
  `);

  // Target sessions (class 9)
  await db.query(`
    INSERT INTO class_sessions (id, live_class_id, chapter_id, title, start_time, end_time, status)
    VALUES
      (167, 9, 20, 'Tập hợp và bất đẳng thức', '2026-12-05T13:00:00Z', '2026-12-05T15:00:00Z', 'scheduled'),
      (168, 9, 20, 'Hàm số', '2026-12-08T13:00:00Z', '2026-12-08T15:00:00Z', 'scheduled'),
      (176, 9, 20, 'Giới hạn của dãy số và hàm số: Giới hạn cơ bản', '2026-12-24T13:00:00Z', '2026-12-24T15:00:00Z', 'scheduled'),
      (177, 9, 20, 'Giới hạn của dãy số và hàm số: Vô cùng bé tương đương, quy tắc L’Hôpital', '2026-12-26T13:00:00Z', '2026-12-26T15:00:00Z', 'scheduled')
  `);

  // Files (direct on session 121, 88, 98 + placement on 82)
  await db.query(`
    INSERT INTO lms_learning_files (id, live_class_id, class_session_id, original_name, mime_type, size_bytes)
    VALUES
      (501, 5, 121, 'Slide_Chuong1_TapHop.pdf', 'application/pdf', 204800),
      (502, 5, 88,  'Slide_HamSo_P1.pdf', 'application/pdf', 300000),
      (503, 5, NULL, 'Slide_HamSo_P2.pdf', 'application/pdf', 250000),
      (504, 5, 98,  'Slide_GioiHan_CoBan.pdf', 'application/pdf', 180000),
      (505, 5, 98,  'Slide_GioiHan_LHopital.pdf', 'application/pdf', 190000)
  `);
  await db.query(`
    INSERT INTO lms_learning_file_placements (file_id, live_class_id, class_session_id, visibility, sort_order)
    VALUES (503, 5, 82, 'CLASS_ONLY', 0)
  `);

  // Quizzes + Question Groups + Questions
  await db.query(`
    INSERT INTO quizzes (id, title, course_id, live_class_id, class_session_id, status, activity_scope, duration_minutes, passing_score, due_date, available_from, available_until, paper_file_id)
    VALUES
      (301, 'BTVN Tập hợp & BĐT', 2, 5, 121, 'PUBLISHED', 'homework', 45, 70, '2026-10-20T13:00:00Z', '2026-10-14T15:00:00Z', '2026-10-20T13:00:00Z', 501),
      (302, 'BTVN Hàm số P1', 2, 5, 88, 'PUBLISHED', 'homework', 30, 60, '2026-10-22T13:00:00Z', NULL, NULL, NULL),
      (303, 'BTVN Giới hạn cơ bản', 2, 5, 98, 'PUBLISHED', 'homework', 30, 60, NULL, NULL, NULL, NULL),
      (304, 'BTVN LHopital', 2, 5, 98, 'PUBLISHED', 'homework', 30, 60, NULL, NULL, NULL, NULL)
  `);
  await db.query(`
    INSERT INTO quiz_question_groups (id, quiz_id, group_type, passage_text, linked_options, sort_order)
    VALUES (401, 301, 'reading_passage', 'Đọc đoạn đề sau...', '["A","B"]'::jsonb, 1)
  `);
  await db.query(`
    INSERT INTO quiz_questions (quiz_id, question_text, question_type, options_json, correct_answer, explanation, points, sort_order, group_id, ocr_metadata)
    VALUES
      (301, 'Câu 1: Giao của 2 tập hợp?', 'single_choice', '["A","B","C","D"]'::jsonb, 'A', 'Giải thích 1', 1, 1, 401, '{"page":1}'::jsonb),
      (301, 'Câu 2: BĐT Cauchy?', 'single_choice', '["A","B"]'::jsonb, 'B', 'Giải thích 2', 1, 2, NULL, '{}'::jsonb),
      (302, 'Câu hàm số 1', 'single_choice', '["A","B"]'::jsonb, 'A', NULL, 1, 1, NULL, '{}'::jsonb),
      (303, 'Câu giới hạn cơ bản', 'single_choice', '["A","B"]'::jsonb, 'A', NULL, 1, 1, NULL, '{}'::jsonb),
      (304, 'Câu LHopital', 'single_choice', '["A","B"]'::jsonb, 'B', NULL, 1, 1, NULL, '{}'::jsonb)
  `);

  // Assignment + Rubric on session 121
  await db.query(`
    INSERT INTO assignments (id, title, course_id, live_class_id, class_session_id, max_score, due_date, assignment_type)
    VALUES (601, 'Bài tự luận Tập hợp', 2, 5, 121, 10, '2026-10-21T13:00:00Z', 'essay')
  `);
  await db.query(`
    INSERT INTO assignment_rubrics (assignment_id, criteria_json, version)
    VALUES (601, '[{"name":"Trình bày","max":10}]'::jsonb, 1)
  `);

  // Vocabularies (including 2 topics on session 98)
  await db.query(`
    INSERT INTO session_vocabularies (id, session_id, class_id, term, pinyin, meaning, topic, order_index)
    VALUES
      (701, 121, 5, '集合', 'jíhé', 'Tập hợp', 'Tập hợp', 0),
      (702, 88,  5, '函数', 'hánshù', 'Hàm số', 'Hàm số', 0),
      (703, 82,  5, '单调性', 'dāndiàoxìng', 'Tính đơn điệu', 'Hàm số', 0),
      (704, 82,  5, '函数', 'hánshù', 'Hàm số', 'Hàm số', 1),
      (705, 98,  5, '极限', 'jíxiàn', 'Giới hạn', 'Cơ bản', 0),
      (706, 98,  5, '无穷小', 'wúqióngxiǎo', 'Vô cùng bé', 'LHopital', 1)
  `);

  // Formulas
  await db.query(`
    INSERT INTO session_formulas (id, session_id, class_id, subject, chapter_name, name_vi, latex_expression, order_index)
    VALUES
      (801, 121, 5, 'MATH', 'BĐT', 'BĐT AM-GM', 'a+b \\ge 2\\sqrt{ab}', 0),
      (802, 88,  5, 'MATH', 'Hàm số', 'Đỉnh parabol', 'x = -b/(2a)', 0),
      (803, 82,  5, 'MATH', 'Hàm số', 'Hàm chẵn', 'f(-x) = f(x)', 0)
  `);

  // Theory on 88 and 82 (to test N->1 merge!)
  await db.query(`
    INSERT INTO learning_unit_theory (id, class_session_id, title, content_html, summary, key_takeaways)
    VALUES
      (901, 88, 'Lý thuyết Hàm số P1', '<p>Phần 1</p>', 'Tóm tắt P1', '["Tập xác định"]'::jsonb),
      (902, 82, 'Lý thuyết Hàm số P2', '<p>Phần 2</p>', 'Tóm tắt P2', '["Tính đơn điệu"]'::jsonb)
  `);

  // Videos on 88 and 82 (both primary -> must downgrade 2nd to supplemental on N->1!)
  await db.query(`INSERT INTO video_assets (id, title) VALUES (1001, 'Vid P1'), (1002, 'Vid P2')`);
  await db.query(`
    INSERT INTO class_session_videos (id, class_session_id, video_asset_id, title, video_type, sort_order)
    VALUES
      (1101, 88, 1001, 'Video Hàm số P1', 'primary', 0),
      (1102, 82, 1002, 'Video Hàm số P2', 'primary', 0)
  `);

  // Advance sequences so subsequent inserts do not collide with seeded explicit IDs
  await db.exec(`
    SELECT setval(pg_get_serial_sequence('class_chapters', 'id'), 100);
    SELECT setval(pg_get_serial_sequence('quizzes', 'id'), 500);
    SELECT setval(pg_get_serial_sequence('quiz_question_groups', 'id'), 500);
    SELECT setval(pg_get_serial_sequence('assignments', 'id'), 700);
    SELECT setval(pg_get_serial_sequence('session_vocabularies', 'id'), 900);
    SELECT setval(pg_get_serial_sequence('session_formulas', 'id'), 900);
    SELECT setval(pg_get_serial_sequence('learning_unit_theory', 'id'), 1000);
    SELECT setval(pg_get_serial_sequence('class_session_videos', 'id'), 1200);
  `);
};

test("suggestSessionMappings handles Vietnamese NFD normalization, 2->1 continuation merge, and 1->2 shared source hint", () => {
  const sources = [
    { id: 121, title: "Chương 1: Tập hợp; Chương 2: Bất đẳng thức", counts: { total: 10 } },
    { id: 88, title: "Chương 3: Hàm số", counts: { total: 5 } },
    { id: 82, title: "Chương 3: Hàm số (tiếp)", counts: { total: 5 } },
    { id: 97, title: "Chương 11: Vecto trong mặt phẳng", counts: { total: 5 } },
    { id: 85, title: "Chương 14: Giới hạn của dãy số và hàm số", counts: { total: 0 } }, // cancelled empty
    { id: 98, title: "Chương 14: Giới hạn của dãy số và hàm số", counts: { total: 6 } },
  ];
  const targets = [
    { id: 167, title: "Tập hợp và bất đẳng thức" },
    { id: 168, title: "Hàm số" },
    { id: 174, title: "Ve\u0301ctơ trong mặt phẳng" }, // NFD accent!
    { id: 176, title: "Giới hạn của dãy số và hàm số: Giới hạn cơ bản" },
    { id: 177, title: "Giới hạn của dãy số và hàm số: Vô cùng bé tương đương, quy tắc L’Hôpital" },
    { id: 183, title: "Chữa đề thi thử và tổng ôn các dạng bài hay sai" },
  ];

  const suggestions = suggestSessionMappings(sources, targets);
  const byTarget = new Map(suggestions.map((s) => [s.targetSessionId, s]));

  assert.deepEqual(byTarget.get(167).sourceSessionIds, [121]);
  assert.equal(byTarget.get(167).confidence, "high");

  // Automatically merges Hàm số + Hàm số (tiếp) into single target Hàm số
  assert.deepEqual(byTarget.get(168).sourceSessionIds, [88, 82]);

  // NFD "Véctơ" matches "Vecto"
  assert.deepEqual(byTarget.get(174).sourceSessionIds, [97]);
  assert.equal(byTarget.get(174).confidence, "high");

  // Skips empty source 85, maps both target Limit sessions to 98 and flags isSharedSource
  assert.deepEqual(byTarget.get(176).sourceSessionIds, [98]);
  assert.deepEqual(byTarget.get(177).sourceSessionIds, [98]);
  assert.equal(byTarget.get(176).isSharedSource, true);
  assert.equal(byTarget.get(177).isSharedSource, true);

  // Unmatched review session stays empty
  assert.deepEqual(byTarget.get(183).sourceSessionIds, []);
  assert.equal(byTarget.get(183).confidence, "none");
});

test("granular 1->1 copy: quizzes + slides + formulas + assignment without vocabularies, date shift, chapter sync, and undo", async (t) => {
  const db = await createTestDb();
  t.after(() => db.close());
  await seedSampleClasses(db);

  const blueprint = await getSourceClassBlueprint(db, { targetClassId: 9, sourceClassId: 5 });
  assert.equal(blueprint.targetClass.hasOnlyDefaultChapter, true);
  assert.equal(blueprint.sourceSessions.length, 4);
  const src121 = blueprint.sourceSessions.find((s) => s.id === 121);
  assert.equal(src121.counts.quizzes, 1);
  assert.equal(src121.items.quizzes[0].questionCount, 2);
  assert.equal(src121.counts.files, 1);

  const payload = {
    sourceClassId: 5,
    operationKey: "test-op-1-to-1",
    mode: "partial_sessions",
    conflictPolicy: "append_skip_duplicates",
    syncChapters: true,
    quizOptions: { statusMode: "draft", dateMode: "shift_by_session" },
    mappings: [
      {
        targetSessionId: 167,
        sources: [
          {
            sourceSessionId: 121,
            resources: {
              quizzes: { enabled: true, itemIds: null },
              assignments: { enabled: true, itemIds: null },
              vocabularies: { enabled: false }, // Explicitly skip vocabularies!
              formulas: { enabled: true, itemIds: null },
              files: { enabled: true, itemIds: null },
              theory: { enabled: false },
              videos: { enabled: false },
            },
          },
        ],
      },
    ],
  };

  // Dry-run preview must match execution exactly and write 0 rows
  const preview = await previewContentReuse(db, { targetClassId: 9, payload });
  assert.equal(preview.canExecute, true);
  assert.equal(preview.totals.quizzes.create, 1);
  assert.equal(preview.totals.quizzes.questions, 2);
  assert.equal(preview.totals.assignments.create, 1);
  assert.equal(preview.totals.vocabularies.create, 0);
  assert.equal(preview.totals.formulas.create, 1);
  assert.equal(preview.totals.files.create, 1);
  assert.equal(preview.totals.chapters.create, 1);

  const result = await executeContentReuse(db, { targetClassId: 9, payload, actorId: 1 });
  assert.equal(result.idempotent, false);
  assert.equal(result.summary.quizzes.create, 1);

  // Verify cloned quiz status is DRAFT, dates shifted from Oct 14 -> Dec 5 (+52 days), question group remapped!
  const clonedQuizzes = (await db.query("SELECT * FROM quizzes WHERE class_session_id = 167")).rows;
  assert.equal(clonedQuizzes.length, 1);
  assert.equal(clonedQuizzes[0].status, "DRAFT");
  assert.equal(clonedQuizzes[0].paper_file_id, 501);
  assert.equal(new Date(clonedQuizzes[0].due_date).toISOString(), "2026-12-11T13:00:00.000Z");

  const clonedGroups = (await db.query("SELECT * FROM quiz_question_groups WHERE quiz_id = $1", [clonedQuizzes[0].id])).rows;
  assert.equal(clonedGroups.length, 1);
  assert.notEqual(Number(clonedGroups[0].id), 401);

  const clonedQuestions = (await db.query("SELECT * FROM quiz_questions WHERE quiz_id = $1 ORDER BY sort_order", [clonedQuizzes[0].id])).rows;
  assert.equal(clonedQuestions.length, 2);
  assert.equal(Number(clonedQuestions[0].group_id), Number(clonedGroups[0].id));
  assert.equal(clonedQuestions[1].group_id, null);

  // Verify vocabularies were NOT copied, formulas & files & assignment rubric WERE copied
  assert.equal((await db.query("SELECT COUNT(*)::int AS c FROM session_vocabularies WHERE session_id = 167")).rows[0].c, 0);
  assert.equal((await db.query("SELECT COUNT(*)::int AS c FROM session_formulas WHERE session_id = 167")).rows[0].c, 1);
  assert.equal((await db.query("SELECT COUNT(*)::int AS c FROM lms_learning_file_placements WHERE class_session_id = 167 AND deleted_at IS NULL")).rows[0].c, 1);
  assert.equal((await db.query("SELECT COUNT(*)::int AS c FROM assignment_rubrics ar JOIN assignments a ON a.id = ar.assignment_id WHERE a.class_session_id = 167")).rows[0].c, 1);

  // Verify chapter created and assigned
  const sess167 = (await db.query("SELECT chapter_id FROM class_sessions WHERE id = 167")).rows[0];
  assert.notEqual(Number(sess167.chapter_id), 20);

  // Idempotency check with same operationKey
  const repeat = await executeContentReuse(db, { targetClassId: 9, payload, actorId: 1 });
  assert.equal(repeat.idempotent, true);
  assert.equal(repeat.jobId, result.jobId);

  // Duplicate skipping check with NEW operationKey
  const deduped = await executeContentReuse(db, {
    targetClassId: 9,
    payload: { ...payload, operationKey: "test-op-1-to-1-dedupe" },
    actorId: 1,
  });
  assert.equal(deduped.summary.quizzes.create, 0);
  assert.equal(deduped.summary.quizzes.skip, 1);
  assert.equal(deduped.summary.files.skip, 1);
  assert.equal(deduped.summary.formulas.skip, 1);

  // Undo restores class 9 session 167 cleanly back to empty & default chapter 20
  const undone = await undoContentReuseJob(db, { targetClassId: 9, jobId: result.jobId, actorId: 1 });
  assert.equal(undone.status, "undone");
  assert.equal((await db.query("SELECT COUNT(*)::int AS c FROM quizzes WHERE class_session_id = 167")).rows[0].c, 0);
  assert.equal((await db.query("SELECT COUNT(*)::int AS c FROM session_formulas WHERE session_id = 167")).rows[0].c, 0);
  assert.equal((await db.query("SELECT COUNT(*)::int AS c FROM lms_learning_file_placements WHERE class_session_id = 167")).rows[0].c, 0);
  assert.equal(Number((await db.query("SELECT chapter_id FROM class_sessions WHERE id = 167")).rows[0].chapter_id), 20);
  assert.equal((await db.query("SELECT COUNT(*)::int AS c FROM class_chapters WHERE live_class_id = 9")).rows[0].c, 1);

  // Source class 5 remains 100% intact
  assert.equal((await db.query("SELECT COUNT(*)::int AS c FROM quizzes WHERE class_session_id = 121")).rows[0].c, 1);
});

test("N->1 merge (2 sessions into 1) deduplicates vocab, merges theory, and safely downgrades 2nd primary video", async (t) => {
  const db = await createTestDb();
  t.after(() => db.close());
  await seedSampleClasses(db);

  const res = await executeContentReuse(db, {
    targetClassId: 9,
    actorId: 1,
    payload: {
      sourceClassId: 5,
      operationKey: "test-merge-2-to-1",
      conflictPolicy: "append_skip_duplicates",
      quizOptions: { statusMode: "keep", dateMode: "clear" },
      mappings: [
        {
          targetSessionId: 168,
          sources: [
            {
              sourceSessionId: 88,
              resources: {
                quizzes: { enabled: true },
                vocabularies: { enabled: true },
                formulas: { enabled: true },
                files: { enabled: true },
                theory: { enabled: true },
                videos: { enabled: true },
              },
            },
            {
              sourceSessionId: 82,
              resources: {
                quizzes: { enabled: true },
                vocabularies: { enabled: true },
                formulas: { enabled: true },
                files: { enabled: true },
                theory: { enabled: true },
                videos: { enabled: true },
              },
            },
          ],
        },
      ],
    },
  });

  // Vocab '函数' appeared in both 88 and 82 -> deduplicated! Total created = 2, skipped = 1
  assert.equal(res.summary.vocabularies.create, 2);
  assert.equal(res.summary.vocabularies.skip, 1);
  // Files: direct 502 from 88 + placement 503 from 82 -> both attached via placements!
  assert.equal(res.summary.files.create, 2);
  // Formulas: 802 + 803
  assert.equal(res.summary.formulas.create, 2);
  // Theory merged into 1 row containing both parts
  const theory = (await db.query("SELECT * FROM learning_unit_theory WHERE class_session_id = 168")).rows[0];
  assert.match(theory.content_html, /Phần 1/);
  assert.match(theory.content_html, /Phần 2/);
  assert.deepEqual(theory.key_takeaways, ["Tập xác định", "Tính đơn điệu"]);
  // Videos: first is primary, second downgraded to supplemental
  const videos = (await db.query("SELECT video_type FROM class_session_videos WHERE class_session_id = 168 ORDER BY sort_order")).rows;
  assert.deepEqual(videos.map((v) => v.video_type), ["primary", "supplemental"]);
});

test("1->N split with per-item quiz/file IDs and vocabulary topics filtering", async (t) => {
  const db = await createTestDb();
  t.after(() => db.close());
  await seedSampleClasses(db);

  const res = await executeContentReuse(db, {
    targetClassId: 9,
    actorId: 1,
    payload: {
      sourceClassId: 5,
      operationKey: "test-split-1-to-2",
      quizOptions: { statusMode: "published", dateMode: "clear" },
      mappings: [
        {
          targetSessionId: 176,
          sources: [
            {
              sourceSessionId: 98,
              resources: {
                quizzes: { enabled: true, itemIds: [303] },
                files: { enabled: true, itemIds: [504] },
                vocabularies: { enabled: true, topics: ["Cơ bản"] },
              },
            },
          ],
        },
        {
          targetSessionId: 177,
          sources: [
            {
              sourceSessionId: 98,
              resources: {
                quizzes: { enabled: true, itemIds: [304] },
                files: { enabled: true, itemIds: [505] },
                vocabularies: { enabled: true, topics: ["LHopital"] },
              },
            },
          ],
        },
      ],
    },
  });

  assert.equal(res.summary.quizzes.create, 2);
  assert.equal(res.summary.files.create, 2);
  assert.equal(res.summary.vocabularies.create, 2);

  const q176 = (await db.query("SELECT title, status FROM quizzes WHERE class_session_id = 176")).rows;
  const q177 = (await db.query("SELECT title, status FROM quizzes WHERE class_session_id = 177")).rows;
  assert.deepEqual(q176, [{ title: "BTVN Giới hạn cơ bản", status: "PUBLISHED" }]);
  assert.deepEqual(q177, [{ title: "BTVN LHopital", status: "PUBLISHED" }]);

  const v176 = (await db.query("SELECT term FROM session_vocabularies WHERE session_id = 176")).rows;
  const v177 = (await db.query("SELECT term FROM session_vocabularies WHERE session_id = 177")).rows;
  assert.deepEqual(v176, [{ term: "极限" }]);
  assert.deepEqual(v177, [{ term: "无穷小" }]);
});

test("safety guards block replace_selected_types and undo when students already attempted a quiz", async (t) => {
  const db = await createTestDb();
  t.after(() => db.close());
  await seedSampleClasses(db);

  const execRes = await executeContentReuse(db, {
    targetClassId: 9,
    actorId: 1,
    payload: {
      sourceClassId: 5,
      operationKey: "test-safety-initial",
      mappings: [
        {
          targetSessionId: 167,
          sources: [{ sourceSessionId: 121, resources: { quizzes: { enabled: true } } }],
        },
      ],
    },
  });

  const targetQuiz = (await db.query("SELECT id FROM quizzes WHERE class_session_id = 167")).rows[0];
  await db.query("INSERT INTO quiz_attempts (quiz_id, user_id) VALUES ($1, 999)", [targetQuiz.id]);

  // Preview reports blocking error for replace_selected_types
  const preview = await previewContentReuse(db, {
    targetClassId: 9,
    payload: {
      sourceClassId: 5,
      conflictPolicy: "replace_selected_types",
      mappings: [
        {
          targetSessionId: 167,
          sources: [{ sourceSessionId: 121, resources: { quizzes: { enabled: true } } }],
        },
      ],
    },
  });
  assert.equal(preview.canExecute, false);
  assert.equal(preview.blockingErrors[0].code, "REPLACE_BLOCKED_QUIZ_ATTEMPTS");

  // Execute rejects with 409
  await assert.rejects(
    () => executeContentReuse(db, {
      targetClassId: 9,
      actorId: 1,
      payload: {
        sourceClassId: 5,
        operationKey: "test-safety-replace",
        conflictPolicy: "replace_selected_types",
        mappings: [
          {
            targetSessionId: 167,
            sources: [{ sourceSessionId: 121, resources: { quizzes: { enabled: true } } }],
          },
        ],
      },
    }),
    (err) => err instanceof ContentReuseError && err.status === 409 && err.errorCode === "REPLACE_BLOCKED_QUIZ_ATTEMPTS",
  );

  // Undo also refuses because student attempted copied quiz
  await assert.rejects(
    () => undoContentReuseJob(db, { targetClassId: 9, jobId: execRes.jobId, actorId: 1 }),
    (err) => err instanceof ContentReuseError && err.status === 409 && err.errorCode === "UNDO_BLOCKED_STUDENT_ATTEMPTS",
  );
});

test("HTTP router enforces role & curriculum permissions and serves end-to-end reuse flow", async (t) => {
  const db = await createTestDb();
  t.after(() => db.close());
  await seedSampleClasses(db);

  let currentUser = { id: 1, role: "admin" };
  const app = express();
  app.use(express.json());

  const fakePool = {
    query: (sql, params) => db.query(sql, params),
    getClient: async () => ({
      query: (sql, params) => db.query(sql, params),
      release: () => {},
    }),
  };

  app.use("/api/live-classes", createClassContentReuseRouter({
    db: fakePool,
    authMiddleware: (req, _res, next) => { req.user = currentUser; next(); },
    roleMiddleware: (req, res, next) => (["admin", "creator"].includes(req.user?.role) ? next() : res.status(403).json({ success: false })),
    onCurriculumMutated: async () => {},
  }));

  const server = app.listen(0);
  t.after(() => server.close());
  const baseUrl = `http://127.0.0.1:${server.address().port}`;

  // 1. Unauthorized teacher (user 3 has can_manage_curriculum = FALSE) -> 403
  currentUser = { id: 3, role: "creator" };
  const forbiddenRes = await fetch(`${baseUrl}/api/live-classes/9/content-reuse/sources`);
  assert.equal(forbiddenRes.status, 403);

  // 2. Admin can list sources, fetch blueprint, execute, view history, and undo
  currentUser = { id: 1, role: "admin" };
  const sourcesRes = await fetch(`${baseUrl}/api/live-classes/9/content-reuse/sources`);
  assert.equal(sourcesRes.status, 200);
  const sourcesBody = await sourcesRes.json();
  assert.equal(sourcesBody.data.sources.some((s) => s.id === 5 && s.counts.quizzes === 4), true);

  const execRes = await fetch(`${baseUrl}/api/live-classes/9/content-reuse/execute`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      sourceClassId: 5,
      operationKey: "http-e2e-1",
      mappings: [
        {
          targetSessionId: 167,
          sources: [{ sourceSessionId: 121, resources: { quizzes: { enabled: true }, files: { enabled: true } } }],
        },
      ],
    }),
  });
  assert.equal(execRes.status, 201);
  const execBody = await execRes.json();
  assert.equal(execBody.data.summary.quizzes.create, 1);

  const histRes = await fetch(`${baseUrl}/api/live-classes/9/content-reuse/history`);
  const histBody = await histRes.json();
  assert.equal(histBody.data.length, 1);
  assert.equal(histBody.data[0].canUndo, true);

  const undoRes = await fetch(`${baseUrl}/api/live-classes/9/content-reuse/jobs/${execBody.data.jobId}/undo`, {
    method: "POST",
  });
  assert.equal(undoRes.status, 200);
});

test("quiz custom schedule, relative schedule, attemptLimit/policy overrides, per-quiz override, and student+teacher email notifications", async (t) => {
  const db = await createTestDb();
  t.after(() => db.close());
  await seedSampleClasses(db);

  // 1. Validation blocks invalid schedule (availableUntil <= availableFrom)
  const invalidPreview = await previewContentReuse(db, {
    targetClassId: 9,
    payload: {
      sourceClassId: 5,
      quizOptions: {
        statusMode: "published",
        dateMode: "custom",
        availableFrom: "2026-12-15T10:00:00.000Z",
        availableUntil: "2026-12-14T10:00:00.000Z",
      },
      mappings: [
        { targetSessionId: 167, sources: [{ sourceSessionId: 121, resources: { quizzes: { enabled: true } } }] },
      ],
    },
  });
  assert.equal(invalidPreview.canExecute, false);
  assert.equal(invalidPreview.blockingErrors[0].code, "INVALID_QUIZ_SCHEDULE");

  // 2. Custom schedule + attemptLimit=3 + policy overrides + per-quiz override
  const execRes = await executeContentReuse(db, {
    targetClassId: 9,
    actorId: 1,
    payload: {
      sourceClassId: 5,
      operationKey: "test-quiz-full-config-1",
      quizOptions: {
        statusMode: "published",
        dateMode: "custom",
        availableFrom: "2026-12-06T01:00:00.000Z",
        availableUntil: "2026-12-12T16:59:00.000Z",
        dueDate: "2026-12-12T16:59:00.000Z",
        attemptLimit: 3,
        attemptScorePolicy: "latest",
        durationMinutes: 60,
        passingScore: 75,
        reviewPolicy: "after_close",
        shuffleQuestions: true,
        notifyStudents: true,
        notifyTeachers: true,
        quizOverrides: {
          "301": {
            title: "BTVN Tập hợp & BĐT (Khóa T1)",
            attemptLimit: 4,
          },
        },
      },
      mappings: [
        { targetSessionId: 167, sources: [{ sourceSessionId: 121, resources: { quizzes: { enabled: true } } }] },
      ],
    },
  });

  const qRow = (await db.query("SELECT * FROM quizzes WHERE class_session_id = 167")).rows[0];
  assert.equal(qRow.title, "BTVN Tập hợp & BĐT (Khóa T1)");
  assert.equal(qRow.status, "PUBLISHED");
  assert.equal(Number(qRow.attempt_limit), 4);
  assert.equal(qRow.attempt_score_policy, "latest");
  assert.equal(Number(qRow.duration_minutes), 60);
  assert.equal(Number(qRow.passing_score), 75);
  assert.equal(qRow.review_policy, "after_close");
  assert.equal(qRow.shuffle_questions, true);
  assert.equal(new Date(qRow.available_from).toISOString(), "2026-12-06T01:00:00.000Z");
  assert.equal(new Date(qRow.available_until).toISOString(), "2026-12-12T16:59:00.000Z");
  assert.equal(new Date(qRow.due_date).toISOString(), "2026-12-12T16:59:00.000Z");

  // 3. Verify post-commit notification & email delivery for BOTH Students and Teachers!
  const studentBroadcasts = [];
  const studentEmails = [];
  const teacherNotifs = [];
  const teacherEmails = [];

  const notifyStats = await deliverReusedContentNotifications(db, {
    targetClassId: 9,
    jobId: execRes.jobId,
    actorId: 1,
    createdQuizzes: execRes._createdQuizzes,
    createdAssignments: execRes._createdAssignments,
    quizOptions: execRes._quizOptions,
    broadcastToClassFn: async (args) => {
      studentBroadcasts.push(args);
      return [{ id: 1 }, { id: 2 }];
    },
    homeworkEmailSenderFn: async (args) => {
      studentEmails.push(args);
      return { success: true };
    },
    createNotificationFn: async (args) => {
      teacherNotifs.push(args);
      return { id: 99 };
    },
    notificationEmailSenderFn: async (args) => {
      teacherEmails.push(args);
      return { success: true };
    },
  });

  assert.equal(notifyStats.publishedQuizCount, 1);
  assert.equal(studentBroadcasts.length, 1);
  assert.equal(studentBroadcasts[0].linkUrl, `/lms/quiz/${qRow.id}`);
  assert.equal(studentEmails.length, 2); // sv1@moly.vn + sv2@moly.vn
  assert.equal(studentEmails[0].attemptLimit, 4);
  assert.equal(studentEmails[0].durationMinutes, 60);
  assert.equal(teacherNotifs.length, 2); // teacher_a + teacher_b on class 9
  assert.equal(teacherEmails.length, 2); // ta@moly.vn + tb@moly.vn
  assert.match(teacherEmails[0].message, /BTVN Tập hợp & BĐT \(Khóa T1\)/);
  assert.match(teacherEmails[0].htmlBody, /BTVN Tập hợp &amp; BĐT \(Khóa T1\)/);
  assert.match(teacherEmails[0].htmlBody, /Tối đa 4 lượt/);

  // 4. Relative-to-session schedule computes exact VN 23:59 close +5 days after session date (Dec 8 -> Dec 13 23:59 +07:00 = Dec 13 16:59Z)
  const relRes = await executeContentReuse(db, {
    targetClassId: 9,
    actorId: 1,
    payload: {
      sourceClassId: 5,
      operationKey: "test-quiz-relative-schedule",
      quizOptions: {
        statusMode: "draft",
        dateMode: "relative_to_session",
        openAnchor: "session_end",
        dueAfterDays: 5,
        dueTimeVn: "23:59",
        attemptLimit: 2,
      },
      mappings: [
        { targetSessionId: 168, sources: [{ sourceSessionId: 88, resources: { quizzes: { enabled: true } } }] },
      ],
    },
  });
  const q168 = (await db.query("SELECT * FROM quizzes WHERE class_session_id = 168")).rows[0];
  assert.equal(q168.status, "DRAFT");
  assert.equal(Number(q168.attempt_limit), 2);
  assert.equal(new Date(q168.available_from).toISOString(), "2026-12-08T15:00:00.000Z"); // session_end of 168
  assert.equal(new Date(q168.due_date).toISOString(), "2026-12-13T16:59:00.000Z"); // Dec 13 23:59 +07:00

  // DRAFT quizzes send ZERO notifications/emails
  const draftNotify = await deliverReusedContentNotifications(db, {
    targetClassId: 9,
    jobId: relRes.jobId,
    actorId: 1,
    createdQuizzes: relRes._createdQuizzes,
    createdAssignments: [],
    quizOptions: relRes._quizOptions,
    broadcastToClassFn: async () => { throw new Error("Should not notify for DRAFT"); },
    notificationEmailSenderFn: async () => { throw new Error("Should not email teacher for DRAFT"); },
  });
  assert.equal(draftNotify.publishedQuizCount, 0);
});

test("merging 2 old sessions preserves ALL selected quizzes even when they share the same title, warns on existing DRAFT target quiz, and preserves global date on partial per-quiz override", async (t) => {
  const db = await createTestDb();
  t.after(() => db.close());
  await seedSampleClasses(db);

  // Add a quiz to session 82 ("Chương 3: Hàm số (tiếp)") with the EXACT same title as session 88's quiz #302
  await db.query(
    `INSERT INTO quizzes (
       id, title, course_id, duration_minutes, passing_score, status,
       instructor_id, live_class_id, class_session_id, activity_scope, attempt_limit
     ) VALUES (
       399, 'BTVN Chương 3: Hàm số', 2, 60, 60, 'PUBLISHED',
       13, 5, 82, 'homework', 2
     )`,
  );
  await db.query(
    `INSERT INTO quiz_questions (quiz_id, question_text, question_type, options_json, correct_answer, points, sort_order)
     VALUES (399, 'Câu hỏi buổi 3 tiếp', 'single_choice', '["A","B"]'::jsonb, 'A', 1, 1)`,
  );

  // 1. Merge BOTH old sessions (88 + 82) into target session 168 under append_skip_duplicates:
  //    BOTH distinct quizzes (#302 from session 88 AND #399 from session 82) MUST be cloned!
  //    Also test partial per-quiz date override (only availableUntil overridden -> keeps global availableFrom).
  const mergeRes = await executeContentReuse(db, {
    targetClassId: 9,
    actorId: 1,
    payload: {
      sourceClassId: 5,
      operationKey: "test-merge-two-sessions-same-title-quizzes",
      conflictPolicy: "append_skip_duplicates",
      quizOptions: {
        statusMode: "published",
        dateMode: "custom",
        availableFrom: "2026-12-06T01:00:00.000Z",
        availableUntil: "2026-12-12T16:59:00.000Z",
        quizOverrides: {
          "399": {
            availableUntil: "2026-12-15T16:59:00.000Z",
          },
        },
      },
      mappings: [
        {
          targetSessionId: 168,
          sources: [
            { sourceSessionId: 88, resources: { quizzes: { enabled: true } } },
            { sourceSessionId: 82, resources: { quizzes: { enabled: true } } },
          ],
        },
      ],
    },
  });

  assert.equal(mergeRes.summary.quizzes.create, 2);
  assert.equal(mergeRes.summary.quizzes.published, 2);
  assert.equal(mergeRes.summary.quizzes.draft, 0);
  assert.equal(mergeRes.summary.quizzes.skip, 0);

  const createdRows = (await db.query(
    "SELECT id, title, status, available_from, available_until, (SELECT COUNT(*)::int FROM quiz_questions qq WHERE qq.quiz_id = quizzes.id) AS q_cnt FROM quizzes WHERE class_session_id = 168 ORDER BY id ASC",
  )).rows;
  assert.equal(createdRows.length, 2);
  assert.equal(createdRows[0].status, "PUBLISHED");
  assert.equal(createdRows[1].status, "PUBLISHED");
  // Partial override on #399 preserved global availableFrom while applying custom availableUntil!
  assert.equal(new Date(createdRows[1].available_from).toISOString(), "2026-12-06T01:00:00.000Z");
  assert.equal(new Date(createdRows[1].available_until).toISOString(), "2026-12-15T16:59:00.000Z");

  // 2. If target session already has a DRAFT quiz with same title, re-importing warns EXISTING_TARGET_QUIZ_IS_DRAFT!
  await db.query("UPDATE quizzes SET status = 'DRAFT' WHERE id = $1", [createdRows[0].id]);
  const retryPreview = await previewContentReuse(db, {
    targetClassId: 9,
    payload: {
      sourceClassId: 5,
      conflictPolicy: "append_skip_duplicates",
      quizOptions: { statusMode: "published", dateMode: "clear" },
      mappings: [
        { targetSessionId: 168, sources: [{ sourceSessionId: 88, resources: { quizzes: { enabled: true } } }] },
      ],
    },
  });
  assert.equal(retryPreview.totals.quizzes.skip, 1);
  assert.equal(retryPreview.totals.quizzes.skippedDraft, 1);
  assert.ok(retryPreview.warnings.some((w) => w.code === "EXISTING_TARGET_QUIZ_IS_DRAFT"));
});
