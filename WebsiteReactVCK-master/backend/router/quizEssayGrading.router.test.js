import assert from "node:assert/strict";
import fs from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";

const invoke = async (router, method, path, { params = {}, body = {}, user } = {}) => {
  const layer = router.stack.find((item) => item.route?.path === path && item.route.methods[method]);
  assert.ok(layer, `${method} ${path}`);
  const response = {
    statusCode: 200,
    body: null,
    status(code) { this.statusCode = code; return this; },
    json(value) { this.body = value; return this; },
  };
  await layer.route.stack.at(-1).handle({ params, body, user, ip: "127.0.0.1" }, response);
  return response;
};

test("teacher essay grade and feedback are returned to the learner", async (t) => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(await fs.readFile("database/schema.sql", "utf8"));
  const registry = await fs.readFile("run_sql.js", "utf8");
  const migrations = [...registry.matchAll(/"database\/migrations\/[^\"]+\.sql"/g)].map((match) => JSON.parse(match[0]));
  for (const migration of migrations) await db.exec(await fs.readFile(migration, "utf8"));

  const addUser = async (username, role) => (await db.query(
    "INSERT INTO users(username,email,role) VALUES ($1,$2,$3) RETURNING id,username,email,role",
    [username, `${username}@example.test`, role],
  )).rows[0];
  const teacher = await addUser("essay-teacher", "creator");
  const otherTeacher = await addUser("essay-other-teacher", "creator");
  const learner = await addUser("essay-learner", "user");
  const course = (await db.query(
    "INSERT INTO courses(name,slug,author_id,is_published) VALUES ('Essay course','essay-course',$1,TRUE) RETURNING id",
    [teacher.id],
  )).rows[0];
  const liveClass = (await db.query(
    "INSERT INTO live_classes(title,course_id,instructor_id,status) VALUES ('Essay class',$1,$2,'active') RETURNING id",
    [course.id, teacher.id],
  )).rows[0];
  await db.query("INSERT INTO class_enrollments(user_id,live_class_id,status) VALUES ($1,$2,'active')", [learner.id, liveClass.id]);
  await db.query(
    `INSERT INTO lms_access_grants(user_id,course_id,access_status,valid_from,source_updated_at)
     VALUES ($1,$2,'active',NOW() - interval '1 day',NOW())`,
    [learner.id, course.id],
  );
  const quiz = (await db.query(
    `INSERT INTO quizzes(title,description,course_id,live_class_id,instructor_id,status,duration_minutes,passing_score)
     VALUES ('Mixed essay quiz',$1,$2,$3,$4,'PUBLISHED',30,50) RETURNING id`,
    [JSON.stringify({ text: "Mixed quiz", essayConfig: { enabled: true, maxScore: 3, prompt: "Nộp bài tự luận" } }), course.id, liveClass.id, teacher.id],
  )).rows[0];
  const objective = (await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'Objective','single_choice',$2::jsonb,'A',1,1) RETURNING *`,
    [quiz.id, JSON.stringify([{ key: "A", text: "A" }, { key: "B", text: "B" }])],
  )).rows[0];
  const essay = (await db.query(
    `INSERT INTO quiz_questions(quiz_id,question_text,question_type,options_json,correct_answer,points,sort_order)
     VALUES ($1,'Essay prompt','essay','[]'::jsonb,NULL,3,2) RETURNING *`,
    [quiz.id],
  )).rows[0];
  const answers = {
    [String(objective.id)]: "A",
    _essay: {
      byQuestion: {
        [String(essay.id)]: { questionId: essay.id, position: 2, notes: "Bài giải", attachments: [] },
      },
      attachments: [],
      notes: "Bài giải",
    },
  };
  const attempt = (await db.query(
    `INSERT INTO quiz_attempts(quiz_id,user_id,answers_json,score,max_score,status,submitted_at,question_snapshot)
     VALUES ($1,$2,$3::jsonb,1,4,'submitted',NOW(),$4::jsonb) RETURNING id`,
    [quiz.id, learner.id, JSON.stringify(answers), JSON.stringify([objective, essay])],
  )).rows[0];

  process.env.DATABASE_URL = "postgresql://unused:unused@127.0.0.1:1/test";
  const { pool } = await import("../db/connect.js");
  const previousBrevoApiKey = process.env.BREVO_API_KEY;
  process.env.BREVO_API_KEY = "YOUR_BREVO_API_KEY";
  t.after(() => {
    if (previousBrevoApiKey === undefined) delete process.env.BREVO_API_KEY;
    else process.env.BREVO_API_KEY = previousBrevoApiKey;
  });
  pool.query = (sql, params) => db.query(sql, params);
  pool.connect = async () => ({ query: (sql, params) => db.query(sql, params), release() {} });
  const assignmentRouter = (await import("./assignment.router.js")).default;
  const gradePath = "/teacher/quizzes/:quizId/attempts/:attemptId/grade-essay";

  const denied = await invoke(assignmentRouter, "post", gradePath, {
    user: otherTeacher,
    params: { quizId: quiz.id, attemptId: attempt.id },
    body: { essayScore: 2, essayFeedback: "Không được phép" },
  });
  assert.equal(denied.statusCode, 403);

  const excessive = await invoke(assignmentRouter, "post", gradePath, {
    user: teacher,
    params: { quizId: quiz.id, attemptId: attempt.id },
    body: { essayScore: 4, essayFeedback: "Điểm vượt giới hạn" },
  });
  assert.equal(excessive.statusCode, 422);

  const feedback = "Lập luận đúng, cần trình bày bước cuối rõ hơn.";
  const graded = await invoke(assignmentRouter, "post", gradePath, {
    user: teacher,
    params: { quizId: quiz.id, attemptId: attempt.id },
    body: {
      essayScore: 2.5,
      essayFeedback: feedback,
      gradesByQuestion: {
        [String(essay.id)]: { score: 2.5, feedback, attachments: [] },
      },
    },
  });
  assert.equal(graded.statusCode, 200, JSON.stringify(graded.body));
  assert.equal(graded.body.data.score, 3.5);
  assert.equal(graded.body.data.essayGrade.feedback, feedback);

  const studentResult = await invoke(assignmentRouter, "get", "/quizzes/:quizId", {
    user: { ...learner, is_management_managed: true, lms_account_status: "active" },
    params: { quizId: quiz.id },
  });
  assert.equal(studentResult.statusCode, 200, JSON.stringify(studentResult.body));
  assert.equal(studentResult.body.data.result.essayGrade.score, 2.5);
  assert.equal(studentResult.body.data.result.essayGrade.feedback, feedback);
  assert.equal(studentResult.body.data.result.mcScore, 1);
  const essayReview = studentResult.body.data.result.review.find((item) => String(item.questionId) === String(essay.id));
  assert.equal(essayReview.earnedPoints, 2.5);
  assert.equal(essayReview.essayFeedback, feedback);

  const notification = (await db.query(
    "SELECT title,message,link_url,event_type FROM notifications WHERE user_id=$1 ORDER BY id DESC LIMIT 1",
    [learner.id],
  )).rows[0];
  assert.equal(notification.title, "Phần tự luận đã được chấm");
  assert.match(notification.message, /Lập luận đúng/);
  assert.equal(notification.link_url, `/lms/quiz/${quiz.id}`);
  assert.equal(notification.event_type, "grade.published");

  // Verify quiz report returns real essayGrade.score (never undefined)
  const reportRes = await invoke(assignmentRouter, "get", "/teacher/quizzes/:quizId/report", {
    user: teacher,
    params: { quizId: quiz.id },
  });
  assert.equal(reportRes.statusCode, 200, JSON.stringify(reportRes.body));
  const reportedLearner = reportRes.body.data.students.find((s) => String(s.userId) === String(learner.id));
  assert.equal(reportedLearner.essayGrade.score, 2.5);
  assert.equal(reportedLearner.hasEssay, true);

  // Verify unified standalone essay assignments list & roster report
  const standalone = (await db.query(
    `INSERT INTO assignments(title,description,course_id,live_class_id,instructor_id,assignment_type,max_score,due_date)
     VALUES ('BTVN Tự luận thống nhất','Viết bài giải chi tiết',$1,$2,$3,'essay',10,NOW() + interval '7 days') RETURNING id`,
    [course.id, liveClass.id, teacher.id],
  )).rows[0];
  const sub = (await db.query(
    `INSERT INTO assignment_submissions(assignment_id,user_id,content_text,status,submitted_at)
     VALUES ($1,$2,'Bài làm tự luận của học viên','submitted',NOW()) RETURNING id`,
    [standalone.id, learner.id],
  )).rows[0];

  const listRes = await invoke(assignmentRouter, "get", "/teacher/assignments", { user: teacher });
  assert.equal(listRes.statusCode, 200, JSON.stringify(listRes.body));
  const listed = listRes.body.data.find((item) => String(item.id) === String(standalone.id));
  assert.ok(listed);
  assert.equal(listed.submittedCount, 1);
  assert.equal(listed.pendingCount, 1);

  const assignReportRes = await invoke(assignmentRouter, "get", "/teacher/assignments/:assignmentId/report", {
    user: teacher,
    params: { assignmentId: standalone.id },
  });
  assert.equal(assignReportRes.statusCode, 200, JSON.stringify(assignReportRes.body));
  assert.equal(assignReportRes.body.data.summary.totalStudents, 1);
  assert.equal(assignReportRes.body.data.summary.submittedCount, 1);
  assert.equal(assignReportRes.body.data.summary.pendingGradingCount, 1);
  assert.equal(String(assignReportRes.body.data.students[0].submissionId), String(sub.id));
  assert.equal(assignReportRes.body.data.students[0].contentText, "Bài làm tự luận của học viên");

  // Regression: /teacher/quizzes attemptsCount & pendingEssayCount must match /report exactly:
  // 1) Non-enrolled admin preview auto-submitted empty attempt must NOT inflate counts.
  // 2) Enrolled student with blank essay answers must count as submitted, NOT pending essay.
  // 3) Enrolled student with ungraded non-blank essay MUST count as pending essay.
  const adminUser = await addUser("preview-admin", "admin");
  const blankEssayLearner = await addUser("blank-essay-learner", "user");
  const ungradedEssayLearner = await addUser("ungraded-essay-learner", "user");
  await db.query(
    "INSERT INTO class_enrollments(user_id,live_class_id,status) VALUES ($1,$2,'active'),($3,$2,'active')",
    [blankEssayLearner.id, liveClass.id, ungradedEssayLearner.id],
  );
  // Non-enrolled admin empty auto-submitted attempt (the exact bug on Quiz #76!)
  await db.query(
    `INSERT INTO quiz_attempts(quiz_id,user_id,answers_json,score,max_score,status,auto_submitted,submitted_at,question_snapshot)
     VALUES ($1,$2,'{}'::jsonb,0,4,'submitted',TRUE,NOW(),$3::jsonb)`,
    [quiz.id, adminUser.id, JSON.stringify([objective, essay])],
  );
  // Enrolled student who answered MCQ only and left essay blank
  await db.query(
    `INSERT INTO quiz_attempts(quiz_id,user_id,answers_json,score,max_score,status,submitted_at,question_snapshot)
     VALUES ($1,$2,$3::jsonb,1,4,'submitted',NOW(),$4::jsonb)`,
    [quiz.id, blankEssayLearner.id, JSON.stringify({ [String(objective.id)]: "A" }), JSON.stringify([objective, essay])],
  );
  // Enrolled student who submitted real essay work awaiting grading
  await db.query(
    `INSERT INTO quiz_attempts(quiz_id,user_id,answers_json,score,max_score,status,submitted_at,question_snapshot)
     VALUES ($1,$2,$3::jsonb,1,4,'submitted',NOW(),$4::jsonb)`,
    [
      quiz.id,
      ungradedEssayLearner.id,
      JSON.stringify({
        [String(objective.id)]: "A",
        _essay: {
          byQuestion: {
            [String(essay.id)]: { questionId: essay.id, position: 2, text: "Lời giải chi tiết", notes: "", attachments: [] },
          },
          attachments: [],
          notes: "",
        },
      }),
      JSON.stringify([objective, essay]),
    ],
  );

  const adminQuizList = await invoke(assignmentRouter, "get", "/teacher/quizzes", { user: adminUser });
  assert.equal(adminQuizList.statusCode, 200, JSON.stringify(adminQuizList.body));
  const listedQuizForAdmin = adminQuizList.body.data.find((q) => String(q.id) === String(quiz.id));
  assert.ok(listedQuizForAdmin);

  const adminQuizReport = await invoke(assignmentRouter, "get", "/teacher/quizzes/:quizId/report", {
    user: adminUser,
    params: { quizId: quiz.id },
  });
  assert.equal(adminQuizReport.statusCode, 200, JSON.stringify(adminQuizReport.body));

  // 3 enrolled learners submitted (learner graded, blankEssayLearner blank essay, ungradedEssayLearner pending);
  // adminUser is NOT enrolled so must be excluded from BOTH list and report!
  assert.equal(adminQuizReport.body.data.summary.submittedCount, 3);
  assert.equal(adminQuizReport.body.data.summary.pendingEssayCount, 1);
  assert.equal(listedQuizForAdmin.attemptsCount, adminQuizReport.body.data.summary.submittedCount);
  assert.equal(listedQuizForAdmin.pendingEssayCount, adminQuizReport.body.data.summary.pendingEssayCount);
});
