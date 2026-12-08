import assert from "node:assert/strict";
import { once } from "node:events";
import fs from "node:fs/promises";
import test, { after } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import cookieParser from "cookie-parser";
import express from "express";
import quizPlayerRouter from "./quizPlayer.router.js";
import { pool } from "../db/connect.js";
import { buildGradebook } from "../services/gradebook.service.js";

after(() => pool.end());

const withServer = async (callback) => {
  const app = express();
  app.use(express.json());
  app.use(cookieParser());
  app.use("/api/assignments", quizPlayerRouter);
  const server = app.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    return await callback(`http://127.0.0.1:${server.address().port}`);
  } finally {
    await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
};

const invoke = async (method, path, { params = {}, query = {}, body = {}, user } = {}) => {
  const layer = quizPlayerRouter.stack.find((item) => item.route?.path === path && item.route.methods[method]);
  assert.ok(layer, `${method} ${path}`);
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
  await layer.route.stack.at(-1).handle({ params, query, body, user, ip: "127.0.0.1" }, response);
  return response;
};

const invokeWithMiddleware = async (method, path, { params = {}, query = {}, body = {}, user } = {}) => {
  const layer = quizPlayerRouter.stack.find((item) => item.route?.path === path && item.route.methods[method]);
  assert.ok(layer, `${method} ${path}`);
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
  const stack = layer.route.stack;
  let idx = 1; // start after protectRoute
  const next = async (err) => {
    if (err) throw err;
    idx++;
    if (idx < stack.length) {
      if (response.body !== null && response.statusCode !== 200) return;
      await stack[idx].handle({ params, query, body, user, ip: "127.0.0.1" }, response, next);
    }
  };
  await stack[1].handle({ params, query, body, user, ip: "127.0.0.1" }, response, next);
  return response;
};

const loadDatabase = async () => {
  const db = new PGlite();
  await db.exec(await fs.readFile("database/schema.sql", "utf8"));
  const registry = await fs.readFile("run_sql.js", "utf8");
  const migrations = [...registry.matchAll(/"database\/migrations\/[^"]+\.sql"/g)].map((match) => JSON.parse(match[0]));
  for (const migration of migrations) await db.exec(await fs.readFile(migration, "utf8"));
  pool.query = (sql, params) => db.query(sql, params);
  pool.connect = async () => ({ query: (sql, params) => db.query(sql, params), release() {} });
  return db;
};

test("new player endpoints require authentication", async () => {
  await withServer(async (baseUrl) => {
    const responses = await Promise.all([
      fetch(`${baseUrl}/api/assignments/quizzes/1/start`),
      fetch(`${baseUrl}/api/assignments/quizzes/1/my-attempts`),
      fetch(`${baseUrl}/api/assignments/attempts/1/answers`, { method: "PUT", headers: { "content-type": "application/json" }, body: "{}" }),
      fetch(`${baseUrl}/api/assignments/attempts/1/submit`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" }),
    ]);
    assert.deepEqual(responses.map((response) => response.status), [401, 401, 401, 401]);
  });
});

test("Record quiz follows the same sequential unit lock as video and learning materials", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());
  const teacher = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('locked-quiz-teacher','locked-quiz-teacher@example.test','creator') RETURNING id",
  )).rows[0];
  const admin = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('locked-quiz-admin','locked-quiz-admin@example.test','admin') RETURNING id,role",
  )).rows[0];
  const learner = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('locked-quiz-learner','locked-quiz-learner@example.test','user') RETURNING id,role",
  )).rows[0];
  const sourceCourse = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Locked Live Source','locked-live-source',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  const recordCourse = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Locked Record','locked-record',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  const liveClass = (await db.query(
    "INSERT INTO live_classes(title,course_id,instructor_id,status) VALUES ('Locked Record Source',$1,$2,'active') RETURNING id",
    [sourceCourse.id, teacher.id],
  )).rows[0];
  const firstSession = (await db.query(
    "INSERT INTO class_sessions(live_class_id,title,start_time,end_time,status) VALUES ($1,'Buổi 1',NOW(),NOW() + interval '1 hour','ended') RETURNING id",
    [liveClass.id],
  )).rows[0];
  const secondSession = (await db.query(
    "INSERT INTO class_sessions(live_class_id,title,start_time,end_time,status) VALUES ($1,'Buổi 2',NOW() + interval '1 day',NOW() + interval '1 day 1 hour','scheduled') RETURNING id",
    [liveClass.id],
  )).rows[0];
  const firstVideo = (await db.query(
    `INSERT INTO video_assets(title,provider,provider_library_id,provider_video_id,playback_status,duration_seconds)
     VALUES ('Buổi 1','bunny_stream','test','locked-unit-video','ready',100) RETURNING id`,
  )).rows[0];
  await db.query(
    "INSERT INTO class_session_videos(class_session_id,video_asset_id,video_type,is_published) VALUES ($1,$2,'primary',TRUE)",
    [firstSession.id, firstVideo.id],
  );
  const videoProfile = (await db.query(
    `INSERT INTO video_course_profiles(course_id,management_class_id,mode,source_live_class_id,status)
     VALUES ($1,'cross-course-record-offering','MIRROR',$2,'active') RETURNING id`,
    [recordCourse.id, liveClass.id],
  )).rows[0];
  await db.query(
    "INSERT INTO class_enrollments(user_id,live_class_id,status,learning_mode) VALUES ($1,$2,'active','recording')",
    [learner.id, liveClass.id],
  );
  await db.query(
    `INSERT INTO lms_access_grants(user_id,course_id,access_status,valid_from,source_updated_at)
     VALUES ($1,$2,'active',NOW() - interval '1 day',NOW())`,
    [learner.id, recordCourse.id],
  );
  const quiz = (await db.query(
    `INSERT INTO quizzes(title,course_id,live_class_id,class_session_id,instructor_id,status,duration_minutes,passing_score,available_until,review_policy)
     VALUES ('Quiz Buổi 2',$1,$2,$3,$4,'PUBLISHED',15,60,NOW() - interval '1 day','after_close') RETURNING id`,
    [sourceCourse.id, liveClass.id, secondSession.id, teacher.id],
  )).rows[0];
  await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'Câu hỏi buổi 2','single_choice',$2::jsonb,'A',1,1)`,
    [quiz.id, JSON.stringify([{ key: "A", text: "Đúng" }, { key: "B", text: "Sai" }])],
  );

  const adminPreview = await invoke("get", "/quizzes/:quizId/start", {
    user: admin,
    params: { quizId: quiz.id },
    query: { videoCourseProfileId: `profile-${videoProfile.id}` },
  });
  assert.equal(adminPreview.statusCode, 200, JSON.stringify(adminPreview.body));

  const adminWithStaleOffering = await invoke("get", "/quizzes/:quizId/start", {
    user: admin,
    params: { quizId: quiz.id },
    query: { videoCourseProfileId: "offering-khong-con-ton-tai" },
  });
  assert.equal(adminWithStaleOffering.statusCode, 200, JSON.stringify(adminWithStaleOffering.body));

  const learnerWithUnrelatedOffering = await invoke("get", "/quizzes/:quizId/start", {
    user: learner,
    params: { quizId: quiz.id },
    query: { videoCourseProfileId: "offering-khong-con-ton-tai" },
  });
  assert.equal(learnerWithUnrelatedOffering.statusCode, 400, JSON.stringify(learnerWithUnrelatedOffering.body));
  assert.equal(learnerWithUnrelatedOffering.body.message, "videoCourseProfileId không hợp lệ");

  const locked = await invoke("get", "/quizzes/:quizId/start", {
    user: learner,
    params: { quizId: quiz.id },
    query: { videoCourseProfileId: "cross-course-record-offering" },
  });
  assert.equal(locked.statusCode, 403, JSON.stringify(locked.body));
  assert.match(locked.body.message, /hoàn thành buổi học trước/);

  await db.query(
    `INSERT INTO video_watch_progress
       (user_id,video_asset_id,course_id,live_class_id,class_session_id,last_position_seconds,watched_seconds,completion_percent,is_completed)
     VALUES ($1,$2,$3,$4,$5,60,60,60,TRUE)`,
    [learner.id, firstVideo.id, recordCourse.id, liveClass.id, firstSession.id],
  );
  const unlocked = await invoke("get", "/quizzes/:quizId/start", {
    user: learner,
    params: { quizId: quiz.id },
    query: { videoCourseProfileId: "cross-course-record-offering" },
  });
  assert.equal(unlocked.statusCode, 200, JSON.stringify(unlocked.body));
  assert.equal(unlocked.body.data.quiz.availableUntil, null);
  assert.equal(unlocked.body.data.quiz.dueDate, null);
  assert.equal(unlocked.body.data.quiz.reviewPolicy, "after_submit");
  const storedAttempt = (await db.query(
    "SELECT video_course_profile_id FROM quiz_attempts WHERE id=$1",
    [unlocked.body.data.attempt.id],
  )).rows[0];
  assert.equal(String(storedAttempt.video_course_profile_id), String(videoProfile.id));
});

test("player resumes one attempt, protects review, submits idempotently and feeds the gradebook", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());

  const addUser = async (username, role) => (await db.query(
    "INSERT INTO users(username,email,role) VALUES ($1,$2,$3) RETURNING id,username,email,role",
    [username, `${username}@example.test`, role],
  )).rows[0];
  const teacher = await addUser("player-teacher", "creator");
  const learner = await addUser("player-learner", "user");
  const outsider = await addUser("player-outsider", "user");
  const course = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Player course','player-course',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  const liveClass = (await db.query(
    "INSERT INTO live_classes(title,course_id,instructor_id,status) VALUES ('Player class',$1,$2,'active') RETURNING id",
    [course.id, teacher.id],
  )).rows[0];
  const classSession = (await db.query(
    `INSERT INTO class_sessions(live_class_id,title,start_time,end_time,status,is_public_preview)
     VALUES ($1,'Preview session',NOW(),NOW() + interval '1 hour','scheduled',FALSE) RETURNING id`,
    [liveClass.id],
  )).rows[0];
  await db.query("INSERT INTO class_enrollments(user_id,live_class_id,status) VALUES ($1,$2,'active')", [learner.id, liveClass.id]);
  await db.query(
    `INSERT INTO lms_access_grants(user_id,course_id,access_status,valid_from,source_updated_at)
     VALUES ($1,$2,'active',NOW() - interval '1 day',NOW())`,
    [learner.id, course.id],
  );
  const quiz = (await db.query(
    `INSERT INTO quizzes(
       title,description,course_id,live_class_id,class_session_id,instructor_id,status,activity_scope,
       duration_minutes,passing_score,attempt_limit,available_from,available_until,review_policy
     ) VALUES ('Player quiz','Review later',$1,$2,$3,$4,'PUBLISHED','homework',30,60,1,
       NOW() - interval '1 hour',NOW() + interval '1 hour','after_close') RETURNING id`,
    [course.id, liveClass.id, classSession.id, teacher.id],
  )).rows[0];
  const question = (await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,explanation,points,sort_order)
     VALUES ($1,'One plus one?','single_choice',$2::jsonb,'A','Secret explanation',1,1) RETURNING id`,
    [quiz.id, JSON.stringify([{ key: "A", text: "2" }, { key: "B", text: "3" }])],
  )).rows[0];

  const denied = await invoke("get", "/quizzes/:quizId/start", { user: outsider, params: { quizId: quiz.id } });
  assert.equal(denied.statusCode, 403);

  await db.query("UPDATE class_sessions SET is_public_preview = TRUE WHERE id = $1", [classSession.id]);
  const previewRoute = quizPlayerRouter.stack.find((item) => item.route?.path === "/quizzes/:quizId/start" && item.route.methods.get);
  let previewMiddlewarePassed = false;
  await previewRoute.route.stack.at(-2).handle(
    { params: { quizId: String(quiz.id) }, user: outsider },
    { status() { return this; }, json() { return this; } },
    () => { previewMiddlewarePassed = true; },
  );
  assert.equal(previewMiddlewarePassed, true, "public preview quiz must bypass paid LMS middleware");
  const previewAttempt = await invoke("get", "/quizzes/:quizId/start", { user: outsider, params: { quizId: quiz.id } });
  assert.equal(previewAttempt.statusCode, 200, JSON.stringify(previewAttempt.body));
  const previewAttemptId = previewAttempt.body.data.attempt.id;
  const previewSaved = await invoke("put", "/attempts/:attemptId/answers", {
    user: outsider,
    params: { attemptId: previewAttemptId },
    body: { questionId: question.id, answer: "A" },
  });
  assert.equal(previewSaved.statusCode, 200, JSON.stringify(previewSaved.body));
  const previewSubmitted = await invoke("post", "/attempts/:attemptId/submit", {
    user: outsider,
    params: { attemptId: previewAttemptId },
    body: { answers: {} },
  });
  assert.equal(previewSubmitted.statusCode, 200, JSON.stringify(previewSubmitted.body));
  assert.equal(previewSubmitted.body.data.score, 1);
  await db.query("DELETE FROM quiz_attempts WHERE user_id = $1 AND quiz_id = $2", [outsider.id, quiz.id]);

  const first = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  const second = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  assert.equal(first.statusCode, 200, JSON.stringify(first.body));
  assert.equal(second.statusCode, 200, JSON.stringify(second.body));
  assert.equal(second.body.data.attempt.id, first.body.data.attempt.id);
  assert.equal(first.body.data.quiz.items[0].correctAnswer, undefined);
  assert.equal(first.body.data.quiz.items[0].explanation, undefined);
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1", [quiz.id])).rows[0].count, 1);

  const attemptId = first.body.data.attempt.id;
  const saved = await invoke("put", "/attempts/:attemptId/answers", {
    user: learner,
    params: { attemptId },
    body: { questionId: question.id, answer: "A" },
  });
  assert.equal(saved.statusCode, 200, JSON.stringify(saved.body));

  const submitted = await invoke("post", "/attempts/:attemptId/submit", {
    user: learner,
    params: { attemptId },
    body: { answers: {} },
  });
  assert.equal(submitted.statusCode, 200, JSON.stringify(submitted.body));
  assert.equal(submitted.body.data.score, 1);
  assert.equal(submitted.body.data.reviewAvailable, false);
  assert.deepEqual(submitted.body.data.review, []);

  const retried = await invoke("post", "/attempts/:attemptId/submit", {
    user: learner,
    params: { attemptId },
    body: { answers: { [question.id]: "B" } },
  });
  assert.equal(retried.statusCode, 200, JSON.stringify(retried.body));
  assert.equal(retried.body.data.score, 1);
  assert.equal(retried.body.data.alreadySubmitted, true);
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM xp_events WHERE user_id=$1", [learner.id])).rows[0].count, 1);

  const limited = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  assert.equal(limited.body.data.attempt.id, attemptId);
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1", [quiz.id])).rows[0].count, 1);

  await db.query("UPDATE quizzes SET available_until=NOW() - interval '1 minute' WHERE id=$1", [quiz.id]);
  const reviewed = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  assert.equal(reviewed.body.data.result.reviewAvailable, true);
  assert.equal(reviewed.body.data.result.review[0].correctAnswer, "A");
  assert.equal(reviewed.body.data.result.review[0].explanation, "Secret explanation");

  const gradebook = await buildGradebook(db, liveClass.id);
  const quizCell = gradebook.rows[0].cells.find((cell) => cell.activityId === `quiz-${quiz.id}`);
  assert.equal(quizCell.value, 100);
});

test("a shortened server deadline auto-submits saved answers and rejects a late tab", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());
  const teacher = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('timeout-teacher','timeout-teacher@example.test','creator') RETURNING id",
  )).rows[0];
  const learner = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('timeout-learner','timeout-learner@example.test','user') RETURNING id",
  )).rows[0];
  const course = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Timeout course','timeout-course',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  await db.query(
    `INSERT INTO lms_access_grants(user_id,course_id,access_status,valid_from,source_updated_at)
     VALUES ($1,$2,'active',NOW() - interval '1 day',NOW())`,
    [learner.id, course.id],
  );
  const quiz = (await db.query(
    `INSERT INTO quizzes(title,course_id,instructor_id,status,duration_minutes,passing_score,attempt_limit,available_until,review_policy)
     VALUES ('Timeout quiz',$1,$2,'PUBLISHED',60,60,1,NOW() + interval '2 hours','never') RETURNING id`,
    [course.id, teacher.id],
  )).rows[0];
  const question = (await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'Saved answer wins','single_choice',$2::jsonb,'A',1,1) RETURNING id`,
    [quiz.id, JSON.stringify([{ key: "A", text: "Yes" }, { key: "B", text: "No" }])],
  )).rows[0];

  const started = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  const attemptId = started.body.data.attempt.id;
  await invoke("put", "/attempts/:attemptId/answers", {
    user: learner,
    params: { attemptId },
    body: { questionId: question.id, answer: "A" },
  });
  await db.query("UPDATE quizzes SET available_until=NOW() - interval '1 minute' WHERE id=$1", [quiz.id]);

  const lateSave = await invoke("put", "/attempts/:attemptId/answers", {
    user: learner,
    params: { attemptId },
    body: { questionId: question.id, answer: "B" },
  });
  assert.equal(lateSave.statusCode, 409);
  assert.equal(lateSave.body.errorCode, "QUIZ_ATTEMPT_EXPIRED");
  const stored = (await db.query("SELECT answers_json,score,status,auto_submitted FROM quiz_attempts WHERE id=$1", [attemptId])).rows[0];
  assert.equal(stored.answers_json[String(question.id)], "A");
  assert.equal(Number(stored.score), 1);
  assert.equal(stored.status, "submitted");
  assert.equal(stored.auto_submitted, true);
});

test("reviewing a submitted multi-attempt quiz does not consume another attempt", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());
  const teacher = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('retry-teacher','retry-teacher@example.test','creator') RETURNING id",
  )).rows[0];
  const learner = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('retry-learner','retry-learner@example.test','user') RETURNING id",
  )).rows[0];
  const course = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Retry course','retry-course',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  await db.query(
    `INSERT INTO lms_access_grants(user_id,course_id,access_status,valid_from,source_updated_at)
     VALUES ($1,$2,'active',NOW() - interval '1 day',NOW())`,
    [learner.id, course.id],
  );
  const quiz = (await db.query(
    `INSERT INTO quizzes(title,course_id,instructor_id,status,duration_minutes,passing_score,attempt_limit,available_until,review_policy)
     VALUES ('Retry quiz',$1,$2,'PUBLISHED',30,60,2,NOW() + interval '2 hours','after_submit') RETURNING id`,
    [course.id, teacher.id],
  )).rows[0];
  const question = (await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'Retry question','single_choice',$2::jsonb,'A',1,1) RETURNING id`,
    [quiz.id, JSON.stringify([{ key: "A", text: "Yes" }, { key: "B", text: "No" }])],
  )).rows[0];

  const started = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  const firstAttemptId = started.body.data.attempt.id;
  await invoke("post", "/attempts/:attemptId/submit", {
    user: learner,
    params: { attemptId: firstAttemptId },
    body: { answers: { [question.id]: "A" } },
  });

  const reviewed = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  assert.equal(reviewed.body.data.attempt.id, firstAttemptId);
  assert.equal(reviewed.body.data.result.alreadySubmitted, true);
  assert.equal(reviewed.body.data.canStartNewAttempt, true);
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1", [quiz.id])).rows[0].count, 1);

  const retried = await invoke("get", "/quizzes/:quizId/start", {
    user: learner,
    params: { quizId: quiz.id },
    query: { newAttempt: "1" },
  });
  assert.notEqual(retried.body.data.attempt.id, firstAttemptId);
  assert.equal(retried.body.data.attempt.number, 2);
  assert.equal(retried.body.data.result, null);
  assert.equal((await db.query("SELECT COUNT(*)::int AS count FROM quiz_attempts WHERE quiz_id=$1", [quiz.id])).rows[0].count, 2);
});

test("overdue unsubmitted quiz allows learner to review questions, answers and explanations without being locked out", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());
  const teacher = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('overdue-teacher','overdue-teacher@example.test','creator') RETURNING id",
  )).rows[0];
  const learner = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('overdue-learner','overdue-learner@example.test','user') RETURNING id",
  )).rows[0];
  const course = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Overdue course','overdue-course',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  await db.query(
    `INSERT INTO lms_access_grants(user_id,course_id,access_status,valid_from,source_updated_at)
     VALUES ($1,$2,'active',NOW() - interval '1 day',NOW())`,
    [learner.id, course.id],
  );
  const quiz = (await db.query(
    `INSERT INTO quizzes(title,course_id,instructor_id,status,duration_minutes,passing_score,attempt_limit,available_until,review_policy)
     VALUES ('Overdue quiz',$1,$2,'PUBLISHED',30,60,1,NOW() - interval '1 hour','after_submit') RETURNING id`,
    [course.id, teacher.id],
  )).rows[0];
  await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,explanation,points,sort_order)
     VALUES ($1,'Câu hỏi quá hạn','single_choice',$2::jsonb,'B','Giải thích chi tiết cho câu hỏi',2,1) RETURNING id`,
    [quiz.id, JSON.stringify([{ key: "A", text: "Sai" }, { key: "B", text: "Đúng" }])],
  );

  // Learner never submitted attempt for this quiz
  const response = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  assert.equal(response.statusCode, 200, JSON.stringify(response.body));
  assert.equal(response.body.data.isOverdueUnsubmitted, true);
  assert.equal(response.body.data.result.reviewAvailable, true);
  assert.equal(response.body.data.result.review.length, 1);
  assert.equal(response.body.data.result.review[0].correctAnswer, "B");
  assert.equal(response.body.data.result.review[0].explanation, "Giải thích chi tiết cho câu hỏi");
  assert.equal(response.body.data.quiz.items.length, 1);
});

test("public preview quiz is accessible when quiz has null course_id and course.is_published is false", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());

  const teacher = (await db.query("INSERT INTO users(username,email,role) VALUES ('prev-teacher','prev-teacher@example.com','creator') RETURNING id")).rows[0];
  const visitor = (await db.query("INSERT INTO users(username,email,role,is_management_managed,lms_account_status) VALUES ('prev-visitor','prev-visitor@example.com','user',FALSE,'pending_payment') RETURNING id")).rows[0];

  // Base course has is_published = FALSE
  const course = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Draft course','draft-course',$1,FALSE) RETURNING id",
    [teacher.id],
  )).rows[0];
  const liveClass = (await db.query(
    "INSERT INTO live_classes(title,course_id,instructor_id,status) VALUES ('Preview class',$1,$2,'active') RETURNING id",
    [course.id, teacher.id],
  )).rows[0];
  const session = (await db.query(
    `INSERT INTO class_sessions(live_class_id,title,start_time,end_time,status,is_public_preview)
     VALUES ($1,'Buổi học thử miễn phí',NOW(),NOW() + interval '1 hour','scheduled',TRUE) RETURNING id`,
    [liveClass.id],
  )).rows[0];

  // Quiz has class_session_id and live_class_id but course_id is NULL
  const quiz = (await db.query(
    `INSERT INTO quizzes(title,class_session_id,live_class_id,instructor_id,status,duration_minutes,passing_score)
     VALUES ('Quiz buổi học thử',$1,$2,$3,'PUBLISHED',20,6) RETURNING id`,
    [session.id, liveClass.id, teacher.id],
  )).rows[0];
  const q = (await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'1 + 1 = ?','single_choice',$2::jsonb,'2',10,1) RETURNING id`,
    [quiz.id, JSON.stringify([{ key: "1", text: "1" }, { key: "2", text: "2" }])],
  )).rows[0];

  // Visitor starts quiz in free preview session
  const started = await invoke("get", "/quizzes/:quizId/start", { user: visitor, params: { quizId: quiz.id } });
  assert.equal(started.statusCode, 200, JSON.stringify(started.body));
  assert.equal(started.body.data.quiz.title, "Quiz buổi học thử");

  const attemptId = started.body.data.attempt.id;
  const saved = await invoke("put", "/attempts/:attemptId/answers", {
    user: visitor,
    params: { attemptId },
    body: { questionId: q.id, answer: "2" },
  });
  assert.equal(saved.statusCode, 200, JSON.stringify(saved.body));

  const submitted = await invoke("post", "/attempts/:attemptId/submit", {
    user: visitor,
    params: { attemptId },
    body: { answers: {} },
  });
  assert.equal(submitted.statusCode, 200, JSON.stringify(submitted.body));
  assert.equal(submitted.body.data.score, 10);
  assert.equal(submitted.body.data.passed, true);
});

test("admin and teacher roles can access and complete quiz player without enrollment", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());

  const admin = (await db.query("INSERT INTO users(username,email,role) VALUES ('test-admin','admin@example.com','admin') RETURNING id,role")).rows[0];
  const teacher = (await db.query("INSERT INTO users(username,email,role) VALUES ('test-other-teacher','other-teacher@example.com','creator') RETURNING id,role")).rows[0];

  const course = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Admin Test Course','admin-test-course',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  const liveClass = (await db.query(
    "INSERT INTO live_classes(title,course_id,instructor_id,status) VALUES ('Admin Test Class',$1,$2,'active') RETURNING id",
    [course.id, teacher.id],
  )).rows[0];
  const session = (await db.query(
    `INSERT INTO class_sessions(live_class_id,title,start_time,end_time,status)
     VALUES ($1,'Session 1',NOW(),NOW() + interval '1 hour','scheduled') RETURNING id`,
    [liveClass.id],
  )).rows[0];
  const quiz = (await db.query(
    `INSERT INTO quizzes(title,class_session_id,live_class_id,instructor_id,status,duration_minutes,passing_score)
     VALUES ('Quiz for Admin/Teacher',$1,$2,$3,'PUBLISHED',30,6) RETURNING id`,
    [session.id, liveClass.id, teacher.id],
  )).rows[0];
  const q = (await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'2 + 2 = ?','single_choice',$2::jsonb,'4',10,1) RETURNING id`,
    [quiz.id, JSON.stringify([{ key: "3", text: "3" }, { key: "4", text: "4" }])],
  )).rows[0];

  // 1. Admin can start, answer, and submit through the middleware pipeline
  const adminStart = await invokeWithMiddleware("get", "/quizzes/:quizId/start", { user: admin, params: { quizId: quiz.id } });
  assert.equal(adminStart.statusCode, 200, JSON.stringify(adminStart.body));
  assert.equal(adminStart.body.data.quiz.title, "Quiz for Admin/Teacher");

  const adminAttemptId = adminStart.body.data.attempt.id;
  const adminSave = await invokeWithMiddleware("put", "/attempts/:attemptId/answers", {
    user: admin,
    params: { attemptId: adminAttemptId },
    body: { questionId: q.id, answer: "4" },
  });
  assert.equal(adminSave.statusCode, 200, JSON.stringify(adminSave.body));

  const adminSubmit = await invokeWithMiddleware("post", "/attempts/:attemptId/submit", {
    user: admin,
    params: { attemptId: adminAttemptId },
    body: { answers: {} },
  });
  assert.equal(adminSubmit.statusCode, 200, JSON.stringify(adminSubmit.body));
  assert.equal(adminSubmit.body.data.score, 10);
  assert.equal(adminSubmit.body.data.passed, true);

  // 2. Creator can also start, answer, and submit through the middleware pipeline
  const teacherStart = await invokeWithMiddleware("get", "/quizzes/:quizId/start", { user: teacher, params: { quizId: quiz.id } });
  assert.equal(teacherStart.statusCode, 200, JSON.stringify(teacherStart.body));
  assert.equal(teacherStart.body.data.quiz.title, "Quiz for Admin/Teacher");
});

test("MIRROR Record and active Live learners can start quizzes even when source live course is draft, while unauthorized learners stay rejected", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());

  const teacher = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('mirror-q-teacher','mirror-q-teacher@example.test','creator') RETURNING id",
  )).rows[0];
  const recordStudent = (await db.query(
    `INSERT INTO users(username,email,role,is_management_managed,lms_account_status)
     VALUES ('mirror-q-record','mirror-q-record@example.test','user',TRUE,'active') RETURNING id,role,is_management_managed,lms_account_status`,
  )).rows[0];
  const liveStudent = (await db.query(
    `INSERT INTO users(username,email,role,is_management_managed,lms_account_status)
     VALUES ('mirror-q-live','mirror-q-live@example.test','user',TRUE,'active') RETURNING id,role,is_management_managed,lms_account_status`,
  )).rows[0];
  const outsider = (await db.query(
    `INSERT INTO users(username,email,role,is_management_managed,lms_account_status)
     VALUES ('mirror-q-outsider','mirror-q-outsider@example.test','user',TRUE,'active') RETURNING id,role,is_management_managed,lms_account_status`,
  )).rows[0];

  const sourceCourse = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Live Draft Parent','live-draft-parent',$1,FALSE) RETURNING id",
    [teacher.id],
  )).rows[0];
  const recordCourse = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Record TTXH Published','record-ttxh-pub',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  const liveClass = (await db.query(
    "INSERT INTO live_classes(title,course_id,instructor_id,status) VALUES ('TTXH Live',$1,$2,'active') RETURNING id",
    [sourceCourse.id, teacher.id],
  )).rows[0];
  const s1 = (await db.query(
    "INSERT INTO class_sessions(live_class_id,title,start_time,end_time,status,is_public_preview) VALUES ($1,'Buoi 1',NOW() - interval '2 days',NOW() - interval '2 days' + interval '1 hour','scheduled',TRUE) RETURNING id",
    [liveClass.id],
  )).rows[0];
  const s2 = (await db.query(
    "INSERT INTO class_sessions(live_class_id,title,start_time,end_time,status,is_public_preview) VALUES ($1,'Buoi 2',NOW() - interval '1 day',NOW() - interval '1 day' + interval '1 hour','scheduled',FALSE) RETURNING id",
    [liveClass.id],
  )).rows[0];

  const v1 = (await db.query(
    "INSERT INTO video_assets(title,provider,provider_library_id,provider_video_id,playback_status,duration_seconds) VALUES ('V1','bunny_stream','111','mq-v1','ready',100) RETURNING id",
  )).rows[0];
  await db.query(
    "INSERT INTO class_session_videos(class_session_id,video_asset_id,video_type,is_published) VALUES ($1,$2,'primary',TRUE)",
    [s1.id, v1.id],
  );
  const quiz1 = (await db.query(
    "INSERT INTO quizzes(title,course_id,live_class_id,class_session_id,instructor_id,status,duration_minutes,passing_score) VALUES ('Q1',$1,$2,$3,$4,'PUBLISHED',15,60) RETURNING id",
    [sourceCourse.id, liveClass.id, s1.id, teacher.id],
  )).rows[0];
  const quiz2 = (await db.query(
    "INSERT INTO quizzes(title,course_id,live_class_id,class_session_id,instructor_id,status,duration_minutes,passing_score) VALUES ('Q2',$1,$2,$3,$4,'PUBLISHED',15,60) RETURNING id",
    [sourceCourse.id, liveClass.id, s2.id, teacher.id],
  )).rows[0];
  await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'Cau hoi buoi 2','single_choice',$2::jsonb,'A',10,1)`,
    [quiz2.id, JSON.stringify([{ key: "A", text: "A" }, { key: "B", text: "B" }])],
  );

  const recordProfile = (await db.query(
    `INSERT INTO video_course_profiles(course_id,management_class_id,mode,source_live_class_id,status)
     VALUES ($1,'mirror-q-alias','MIRROR',$2,'active') RETURNING id`,
    [recordCourse.id, liveClass.id],
  )).rows[0];
  const alias = (await db.query(
    `INSERT INTO management_class_learning_aliases(alias_class_source_id,source_class_source_id,live_class_id,course_id,learning_mode,recording_content_mode,title,status,management_source_updated_at)
     VALUES ('mirror-q-alias','mirror-q-src',$1,$2,'recording','MIRROR','TTXH Record','active',NOW()) RETURNING id`,
    [liveClass.id, recordCourse.id],
  )).rows[0];

  await db.query(
    `INSERT INTO class_enrollments(user_id,live_class_id,course_id,learning_mode,management_class_alias_id,status)
     VALUES ($1,$2,$3,'recording',$4,'active'), ($5,$2,$3,'live',NULL,'active')`,
    [recordStudent.id, liveClass.id, sourceCourse.id, alias.id, liveStudent.id],
  );
  await db.query(
    `INSERT INTO lms_access_grants(user_id,course_id,access_status,valid_from,source_updated_at)
     VALUES ($1,$2,'active',NOW() - interval '1 day',NOW()), ($3,$4,'active',NOW() - interval '1 day',NOW())`,
    [recordStudent.id, recordCourse.id, liveStudent.id, sourceCourse.id],
  );

  // Outsider stays rejected (403)
  const outsiderStart = await invokeWithMiddleware("get", "/quizzes/:quizId/start", {
    user: outsider,
    params: { quizId: quiz2.id },
  });
  assert.equal(outsiderStart.statusCode, 403);

  // Record learner is blocked until Buoi 1 is completed
  const blockedBeforeS1 = await invokeWithMiddleware("get", "/quizzes/:quizId/start", {
    user: recordStudent,
    params: { quizId: quiz2.id },
    query: { videoCourseProfileId: "mirror-q-alias" },
  });
  assert.equal(blockedBeforeS1.statusCode, 403);

  // Complete Buoi 1 video & quiz1 scoped to recordProfile.id
  await db.query(
    `INSERT INTO video_watch_progress(user_id,video_asset_id,course_id,live_class_id,class_session_id,last_position_seconds,watched_seconds,completion_percent,is_completed)
     VALUES ($1,$2,$3,$4,$5,60,60,60,TRUE)`,
    [recordStudent.id, v1.id, recordCourse.id, liveClass.id, s1.id],
  );
  await db.query(
    "INSERT INTO quiz_attempts(quiz_id,user_id,video_course_profile_id,status,score,max_score,submitted_at) VALUES ($1,$2,$3,'submitted',9,10,NOW())",
    [quiz1.id, recordStudent.id, recordProfile.id],
  );

  const recordScopedStart = await invokeWithMiddleware("get", "/quizzes/:quizId/start", {
    user: recordStudent,
    params: { quizId: quiz2.id },
    query: { videoCourseProfileId: "mirror-q-alias" },
  });
  assert.equal(recordScopedStart.statusCode, 200, JSON.stringify(recordScopedStart.body));

  const recordDirectStart = await invokeWithMiddleware("get", "/quizzes/:quizId/start", {
    user: recordStudent,
    params: { quizId: quiz2.id },
  });
  assert.equal(recordDirectStart.statusCode, 200, JSON.stringify(recordDirectStart.body));

  const liveStart = await invokeWithMiddleware("get", "/quizzes/:quizId/start", {
    user: liveStudent,
    params: { quizId: quiz2.id },
  });
  assert.equal(liveStart.statusCode, 200, JSON.stringify(liveStart.body));

  // MIRROR profile + Live enrollment unlocks Buoi 2 quiz freely (bypasses attempt_limit, embargo & Buoi 1 gate)
  await db.query(
    `UPDATE quizzes
     SET attempt_limit = 1, review_policy = 'after_close', available_until = NOW() + interval '2 days'
     WHERE id = $1`,
    [quiz2.id],
  );
  await db.query(
    `INSERT INTO quiz_attempts(quiz_id,user_id,video_course_profile_id,attempt_number,status,score,max_score,submitted_at)
     VALUES ($1,$2,$3,1,'submitted',8,10,NOW())`,
    [quiz2.id, liveStudent.id, recordProfile.id],
  );
  const liveMirrorStart = await invokeWithMiddleware("get", "/quizzes/:quizId/start", {
    user: liveStudent,
    params: { quizId: quiz2.id },
    query: { videoCourseProfileId: "mirror-q-alias" },
  });
  assert.equal(liveMirrorStart.statusCode, 200, JSON.stringify(liveMirrorStart.body));
  assert.equal(liveMirrorStart.body.data.quiz.attemptLimit, null);
  assert.equal(liveMirrorStart.body.data.canReviewFreely, true);
  assert.ok(Array.isArray(liveMirrorStart.body.data.previewReview) && liveMirrorStart.body.data.previewReview.length === 1);
  assert.equal(liveMirrorStart.body.data.previewReview[0].correctAnswer, "A");
});

test("timed-out auto-submit and manual submit both return accurate canStartNewAttempt and allow retakes up to attempt_limit", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());

  const teacher = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('retake-teacher','retake-teacher@example.test','creator') RETURNING id,username,email,role",
  )).rows[0];
  const learner = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('retake-learner','retake-learner@example.test','user') RETURNING id,username,email,role",
  )).rows[0];
  const course = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Retake Course','retake-course',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  const liveClass = (await db.query(
    "INSERT INTO live_classes(title,course_id,instructor_id,status) VALUES ('Retake Class',$1,$2,'active') RETURNING id",
    [course.id, teacher.id],
  )).rows[0];
  const session = (await db.query(
    `INSERT INTO class_sessions(live_class_id,title,start_time,end_time,status,is_public_preview)
     VALUES ($1,'Buoi 1',NOW() - interval '2 hours',NOW() - interval '1 hour','scheduled',FALSE) RETURNING id`,
    [liveClass.id],
  )).rows[0];
  await db.query("INSERT INTO class_enrollments(user_id,live_class_id,status) VALUES ($1,$2,'active')", [learner.id, liveClass.id]);
  await db.query(
    `INSERT INTO lms_access_grants(user_id,course_id,access_status,valid_from,source_updated_at)
     VALUES ($1,$2,'active',NOW() - interval '1 day',NOW())`,
    [learner.id, course.id],
  );
  const quiz = (await db.query(
    `INSERT INTO quizzes(
       title,description,course_id,live_class_id,class_session_id,instructor_id,status,activity_scope,
       duration_minutes,passing_score,attempt_limit,available_from,available_until,due_date,review_policy
     ) VALUES ('Retake Quiz','Test retake',$1,$2,$3,$4,'PUBLISHED','homework',30,60,2,
       NOW() - interval '2 hours',NOW() + interval '2 days',NOW() + interval '2 days','after_submit') RETURNING id`,
    [course.id, liveClass.id, session.id, teacher.id],
  )).rows[0];
  const q = (await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'2 + 2 = ?','single_choice',$2::jsonb,'B',1,1) RETURNING id`,
    [quiz.id, JSON.stringify([{ key: "A", text: "3" }, { key: "B", text: "4" }])],
  )).rows[0];

  // 1) Start attempt #1, then expire it so server auto-submits on next /start
  const start1 = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  assert.equal(start1.statusCode, 200);
  assert.equal(start1.body.data.attempt.number, 1);
  await db.query(
    "UPDATE quiz_attempts SET started_at = NOW() - interval '2 hours', expires_at = NOW() - interval '1 hour' WHERE id = $1",
    [start1.body.data.attempt.id],
  );

  // Opening after timeout auto-submits attempt #1 and MUST report canStartNewAttempt = true (1 < 2)
  const afterTimeout = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  assert.equal(afterTimeout.statusCode, 200);
  assert.equal(afterTimeout.body.data.attempt.status, "submitted");
  assert.equal(afterTimeout.body.data.attempt.autoSubmitted, true);
  assert.equal(afterTimeout.body.data.canStartNewAttempt, true);

  // 2) Explicitly start attempt #2 via newAttempt=1
  const start2 = await invoke("get", "/quizzes/:quizId/start", {
    user: learner,
    params: { quizId: quiz.id },
    query: { newAttempt: "1" },
  });
  assert.equal(start2.statusCode, 200);
  assert.equal(start2.body.data.attempt.number, 2);
  assert.equal(start2.body.data.attempt.status, "in_progress");

  // 3) Submit attempt #2 (final attempt of limit=2) -> submit payload reports canStartNewAttempt = false
  const submit2 = await invoke("post", "/attempts/:attemptId/submit", {
    user: learner,
    params: { attemptId: start2.body.data.attempt.id },
    body: { answers: { [String(q.id)]: "B" } },
  });
  assert.equal(submit2.statusCode, 200);
  assert.equal(submit2.body.data.score, 1);
  assert.equal(submit2.body.data.attemptNumber, 2);
  assert.equal(submit2.body.data.attemptLimit, 2);
  assert.equal(submit2.body.data.canStartNewAttempt, false);

  // 4) Teacher raises attempt_limit 2 -> 5: re-opening now reports canStartNewAttempt = true
  await db.query("UPDATE quizzes SET attempt_limit = 5 WHERE id = $1", [quiz.id]);
  const afterRaise = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  assert.equal(afterRaise.statusCode, 200);
  assert.equal(afterRaise.body.data.canStartNewAttempt, true);
  assert.equal(afterRaise.body.data.quiz.attemptLimit, 5);
});

test("my-attempts lists all student attempts and start?attemptId reviews a specific older attempt", async (t) => {
  const db = await loadDatabase();
  t.after(() => db.close());

  const teacher = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('hist-teacher','hist-teacher@example.test','creator') RETURNING id",
  )).rows[0];
  const learner = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('hist-learner','hist-learner@example.test','user') RETURNING id,role",
  )).rows[0];
  const otherLearner = (await db.query(
    "INSERT INTO users(username,email,role) VALUES ('hist-other','hist-other@example.test','user') RETURNING id,role",
  )).rows[0];
  const course = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('History Course','history-course',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  const liveClass = (await db.query(
    "INSERT INTO live_classes(title,course_id,instructor_id,status) VALUES ('History Class',$1,$2,'active') RETURNING id",
    [course.id, teacher.id],
  )).rows[0];
  for (const student of [learner, otherLearner]) {
    await db.query(
      "INSERT INTO class_enrollments(user_id,live_class_id,status) VALUES ($1,$2,'active')",
      [student.id, liveClass.id],
    );
    await db.query(
      `INSERT INTO lms_access_grants(user_id,course_id,access_status,valid_from,source_updated_at)
       VALUES ($1,$2,'active',NOW() - interval '1 day',NOW())`,
      [student.id, course.id],
    );
  }

  const quiz = (await db.query(
    `INSERT INTO quizzes(title,course_id,live_class_id,instructor_id,status,duration_minutes,passing_score,attempt_limit,attempt_score_policy,review_policy)
     VALUES ('Quiz Lịch Sử',$1,$2,$3,'PUBLISHED',30,60,5,'best','after_submit') RETURNING id`,
    [course.id, liveClass.id, teacher.id],
  )).rows[0];
  const q1 = (await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'1 + 1 = ?','single_choice',$2::jsonb,'A',2,1) RETURNING id`,
    [quiz.id, JSON.stringify([{ key: "A", text: "2" }, { key: "B", text: "3" }])],
  )).rows[0];
  const q2 = (await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'2 + 2 = ?','single_choice',$2::jsonb,'B',2,2) RETURNING id`,
    [quiz.id, JSON.stringify([{ key: "A", text: "3" }, { key: "B", text: "4" }])],
  )).rows[0];

  // Attempt #1: 4/4 (100% - best score)
  const start1 = await invoke("get", "/quizzes/:quizId/start", { user: learner, params: { quizId: quiz.id } });
  assert.equal(start1.statusCode, 200);
  const attempt1Id = start1.body.data.attempt.id;
  const submit1 = await invoke("post", "/attempts/:attemptId/submit", {
    user: learner,
    params: { attemptId: attempt1Id },
    body: { answers: { [String(q1.id)]: "A", [String(q2.id)]: "B" } },
  });
  assert.equal(submit1.statusCode, 200);
  assert.equal(submit1.body.data.score, 4);

  // Attempt #2: 2/4 (50% - lower score, latest attempt)
  const start2 = await invoke("get", "/quizzes/:quizId/start", {
    user: learner,
    params: { quizId: quiz.id },
    query: { newAttempt: "1" },
  });
  assert.equal(start2.statusCode, 200);
  const attempt2Id = start2.body.data.attempt.id;
  const submit2 = await invoke("post", "/attempts/:attemptId/submit", {
    user: learner,
    params: { attemptId: attempt2Id },
    body: { answers: { [String(q1.id)]: "A", [String(q2.id)]: "A" } },
  });
  assert.equal(submit2.statusCode, 200);
  assert.equal(submit2.body.data.score, 2);

  // List my-attempts -> descending order (#2 then #1), attempt #1 flagged as representative ('best')
  const historyRes = await invoke("get", "/quizzes/:quizId/my-attempts", {
    user: learner,
    params: { quizId: quiz.id },
  });
  assert.equal(historyRes.statusCode, 200, JSON.stringify(historyRes.body));
  const list = historyRes.body.data.attempts;
  assert.equal(list.length, 2);
  assert.equal(list[0].id, String(attempt2Id));
  assert.equal(list[0].attemptNumber, 2);
  assert.equal(list[0].score, 2);
  assert.equal(list[0].passed, false);
  assert.equal(list[0].isRepresentative, false);

  assert.equal(list[1].id, String(attempt1Id));
  assert.equal(list[1].attemptNumber, 1);
  assert.equal(list[1].score, 4);
  assert.equal(list[1].passed, true);
  assert.equal(list[1].isRepresentative, true);

  // Opening /start?attemptId=<attempt1Id> returns exact attempt #1 review without creating attempt #3
  const review1 = await invoke("get", "/quizzes/:quizId/start", {
    user: learner,
    params: { quizId: quiz.id },
    query: { attemptId: String(attempt1Id) },
  });
  assert.equal(review1.statusCode, 200, JSON.stringify(review1.body));
  assert.equal(review1.body.data.attempt.id, String(attempt1Id));
  assert.equal(review1.body.data.attempt.number, 1);
  assert.equal(review1.body.data.result.score, 4);
  assert.equal(review1.body.data.result.attemptNumber, 1);
  assert.equal(review1.body.data.result.review.length, 2);
  assert.equal(
    review1.body.data.result.review.find((item) => String(item.questionId) === String(q2.id))?.isCorrect,
    true,
  );

  // Opening /start?attemptId=<attempt2Id> returns exact attempt #2 review
  const review2 = await invoke("get", "/quizzes/:quizId/start", {
    user: learner,
    params: { quizId: quiz.id },
    query: { attemptId: String(attempt2Id) },
  });
  assert.equal(review2.statusCode, 200);
  assert.equal(review2.body.data.attempt.id, String(attempt2Id));
  assert.equal(review2.body.data.result.score, 2);
  assert.equal(
    review2.body.data.result.review.find((item) => String(item.questionId) === String(q2.id))?.isCorrect,
    false,
  );

  // Total attempts in DB is still 2 (no accidental attempt #3 created)
  const count = Number((await db.query("SELECT COUNT(*)::int AS c FROM quiz_attempts WHERE quiz_id=$1", [quiz.id])).rows[0].c);
  assert.equal(count, 2);

  // Another student cannot inspect learner's attemptId -> 404
  const foreignReview = await invoke("get", "/quizzes/:quizId/start", {
    user: otherLearner,
    params: { quizId: quiz.id },
    query: { attemptId: String(attempt1Id) },
  });
  assert.equal(foreignReview.statusCode, 404);
});


