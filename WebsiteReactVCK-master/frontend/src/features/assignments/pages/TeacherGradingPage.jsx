import { Suspense, lazy } from "react";
import { useSearchParams } from "react-router-dom";
import Loading from "../../../components/Loading.jsx";

const TeacherQuizPage = lazy(() => import("../../teacher/pages/TeacherQuizPage.jsx"));

/**
 * Unified Check & Grading workspace:
 * Renders both Quiz (MCQ + Essay) and standalone Essay Assignments in a single consistent UI,
 * eliminating the old split between "Bài tập nộp" and "Chấm & Check bài KT".
 */
export default function TeacherGradingPage() {
  const [searchParams] = useSearchParams();
  const assignmentId = searchParams.get("assignmentId");
  const submissionId = searchParams.get("submissionId");

  return (
    <Suspense
      fallback={
        <Loading loading={true} text="Đang mở không gian Check & Chấm bài..." fullScreen={false} className="py-16" />
      }
    >
      <TeacherQuizPage
        initialTab="grading"
        initialAssignmentId={assignmentId && assignmentId !== "all" ? assignmentId : null}
        initialSubmissionId={submissionId || null}
      />
    </Suspense>
  );
}
