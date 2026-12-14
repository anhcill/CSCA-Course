import { useParams, useSearchParams } from 'react-router-dom';
import QuizEditorWorkspace from '../components/QuizEditorWorkspace.jsx';
import { notifyQuizChange } from '../../teacher/hooks/useSourceQuizRefresh';

export default function QuizEditorPage() {
  const { quizId } = useParams();
  const [searchParams] = useSearchParams();
  const initialClassId = searchParams.get('classId') || '';
  const initialSessionId = searchParams.get('sessionId') || '';
  const initialScope = searchParams.get('scope') === 'homework' ? 'homework' : 'session';
  const initialImportOpen = searchParams.get('import') === '1';

  return (
    <QuizEditorWorkspace
      quizId={quizId}
      initialClassId={initialClassId}
      initialSessionId={initialSessionId}
      initialScope={initialScope}
      initialImportOpen={initialImportOpen}
      onSaved={(_, replacement) => notifyQuizChange(initialClassId, searchParams.get('reuseId'), replacement)}
      onPublished={() => notifyQuizChange(initialClassId)}
    />
  );
}
