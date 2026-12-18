import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { needsPretest, activityState, withActivities, nonVideoSql, submitSurvey, surveyDetail } from "./recordActivities.service.js";


const lesson = { type:"lesson", id:"1", hasVideo:false, quizCount:0, isQuizCompleted:true };
test("standalone tasks, empty units and mixed lessons use the right completion requirements", () => {
  assert.equal(activityState(lesson, {}).isCompleted,false);
  assert.equal(activityState({ ...lesson,quizCount:1 },{}).isCompleted,true);
  assert.equal(activityState({ ...lesson,hasVideo:true,isVideoCompleted:false },{}).isCompleted,false);
  assert.equal(activityState({ ...lesson,hasVideo:true,isVideoCompleted:true },{survey_id:1}).isCompleted,false);
  const task = activityState(lesson,{assignment_count:1,pending_count:1});
  assert.equal(task.pendingActivity,"Nộp bài tự luận");
  assert.equal(task.isCompleted,false);
});

test("Record migration, quiz gates, read confirmation and survey isolation by profile", async t => {
  const db = new PGlite();
  t.after(() => db.close());
  await db.exec(`
    CREATE TABLE users(id bigint primary key);
    CREATE TABLE video_course_profiles(id bigint primary key);
    CREATE TABLE lessons(id bigint primary key, learning_url text);
    CREATE TABLE class_sessions(id bigint primary key);
    CREATE TABLE quizzes(id bigint primary key,lesson_id bigint,class_session_id bigint,status text,title text,passing_score int);
    CREATE TABLE quiz_questions(quiz_id bigint);
    CREATE TABLE quiz_attempts(quiz_id bigint,user_id bigint,video_course_profile_id bigint,status text,submitted_at timestamptz,score int,max_score int);
    CREATE TABLE assignments(id bigint,lesson_id bigint,class_session_id bigint);
    CREATE TABLE assignment_submissions(assignment_id bigint,user_id bigint,video_course_profile_id bigint,submitted_at timestamptz);
    CREATE TABLE learning_unit_theory(lesson_id bigint,class_session_id bigint,content_html text,summary text,transcript text);
    CREATE TABLE session_vocabularies(lesson_id bigint,session_id bigint);
    CREATE TABLE session_formulas(lesson_id bigint,session_id bigint);
    CREATE TABLE lms_learning_files(id bigint,class_session_id bigint,status text,deleted_at timestamptz);
    CREATE TABLE lesson_learning_file_placements(lesson_id bigint,file_id bigint);
    CREATE TABLE lms_learning_file_placements(class_session_id bigint,file_id bigint,deleted_at timestamptz);
    INSERT INTO users VALUES (10);
    INSERT INTO lessons VALUES (1),(2),(3),(4);
    INSERT INTO class_sessions VALUES (1);
    INSERT INTO video_course_profiles VALUES (20),(21);
  `);
  const migration = await readFile("database/migrations/096_record_unit_activities.sql","utf8");
  await db.exec(migration);
  await db.exec(migration);
  await db.exec(`
    INSERT INTO quizzes VALUES (1,1,NULL,'PUBLISHED','Pretest',70,'pass'),(2,1,NULL,'PUBLISHED','Submit',80,'submit'),(3,1,NULL,'DRAFT','Draft',80,'pass');
    INSERT INTO quiz_questions VALUES (1);
    INSERT INTO quiz_attempts VALUES (1,10,20,'SUBMITTED',now(),6,10),(2,10,20,'GRADED',now(),2,10);
    INSERT INTO record_unit_surveys(lesson_id,prompt) VALUES (2,'Rate');
    INSERT INTO assignments VALUES (1,NULL,1);
    INSERT INTO session_formulas VALUES (3,NULL);
    INSERT INTO record_read_confirmations(profile_id,user_id,unit_type,unit_id) VALUES (20,10,'lesson',3);
  `);
  const videos = [{ ...lesson,hasVideo:true,quizCount:2,isQuizCompleted:false }];
  const [before] = await withActivities(db,videos,10,20);
  assert.deepEqual(before.videoRequirements.map(q=>q.id),["1"]);
  assert.equal(await needsPretest(db,{lessonId:1},10,20),true);
  await db.exec("UPDATE quiz_attempts SET score=7 WHERE quiz_id=1");
  assert.equal((await withActivities(db,videos,10,20))[0].videoRequirements.length,0);
  assert.equal(await needsPretest(db,{lessonId:1},10,20),false);
  assert.equal((await withActivities(db,videos,10,21))[0].videoRequirements.length,2);
  const survey = {...lesson,id:"2"};
  const answer = {rating:4,feedback:"OK",prompt:"Rate"};
  assert.equal(await submitSurvey(db,1,10,20,{...answer,rating:6}),false);
  assert.equal(await submitSurvey(db,1,10,20,answer),true);
  assert.equal(await submitSurvey(db,1,10,20,answer),false);
  assert.equal((await surveyDetail(db,survey,10,21)).rating,null);
  assert.equal((await withActivities(db,[survey],10,20))[0].isCompleted,true);
  assert.equal((await withActivities(db,[survey],10,21))[0].isCompleted,false);
  assert.equal((await withActivities(db,[{...lesson,id:"3"}],10,20))[0].isCompleted,true);
  const session = {...lesson,type:"class_session"};
  assert.equal((await withActivities(db,[session],10,20))[0].isCompleted,false);
  await db.exec("INSERT INTO assignment_submissions VALUES (1,10,20,now())");
  assert.equal((await withActivities(db,[session],10,20))[0].isCompleted,true);
  const { rows }=await db.query(`SELECT ${nonVideoSql("lesson","l")} AS kind FROM lessons l ORDER BY id`);
  assert.deepEqual(rows.map(r=>r.kind),["exercise","survey","material",null]);
});
