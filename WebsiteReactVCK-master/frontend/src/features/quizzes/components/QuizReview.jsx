import {
  FiArrowDown,
  FiArrowUp,
  FiCheckCircle,
  FiEdit2,
  FiFileText,
  FiLayers,
  FiPlus,
  FiTrash2,
} from 'react-icons/fi';
import RichMathText from '../../../components/common/RichMathText.jsx';
import QuestionEditor from './QuestionEditor.jsx';
import ReadingPassageGroup from './ReadingPassageGroup.jsx';
import FillBlankGroup from './FillBlankGroup.jsx';

const editors = { question: QuestionEditor, reading_group: ReadingPassageGroup, fill_blank_group: FillBlankGroup };

function Content({ data, field, image }) {
  const texts = [...new Set([data[field], data[field + 'Cn'], data[field + 'En']].filter((v) => typeof v === 'string' && v.trim()))];
  return <div className="min-w-0 space-y-1 break-words">
    {texts.map((text, i) => <RichMathText key={i} value={String(text)} readableBreaks />)}
    {image && <img loading="lazy" className="max-h-96 max-w-full rounded-lg object-contain" src={image} alt="Minh họa đề bài" />}
  </div>;
}

function Question({ question, number, linkedOptions }) {
  const options = question.options?.length
    ? question.options
    : question.answers?.length
      ? question.answers
      : linkedOptions || [];
  const raw = question.correctAnswer ?? question.correctAnswerKey;
  const answers = (Array.isArray(raw) ? raw : [raw]).filter(v => v != null && v !== '').map(String);
  return <div className="space-y-4">
    <div className="flex items-start gap-3">
      <span className="grid h-8 min-w-8 place-items-center rounded-full bg-violet-100 px-2 text-xs font-black text-violet-700 dark:bg-slate-800 dark:text-violet-300">{number}</span>
      <div className="min-w-0 flex-1 pt-1 font-semibold">
        <Content data={question} field="questionText" image={question.imageUrl} />
      </div>
      <span className="shrink-0 pt-1 text-xs text-slate-500 dark:text-slate-400">{question.points ?? 0} điểm</span>
    </div>
    {options.length > 0 ? <div className="grid gap-2 md:grid-cols-2">
      {options.map((option, index) => {
        const key = option.key || String.fromCharCode(65 + index);
        const correct = answers.includes(String(key));
        return <div key={key} className={'flex items-start gap-2 rounded-lg border p-3 ' + (correct
          ? 'border-emerald-500 bg-emerald-50 dark:bg-slate-800'
          : 'border-slate-200 dark:border-slate-600')}>
          <b className={correct ? 'text-emerald-600 dark:text-emerald-400' : ''}>{key}.</b>
          <Content data={typeof option === 'string' ? { text: option } : option} field="text" image={option.imageUrl} />
          {correct && <FiCheckCircle aria-label="Đáp án đúng" className="ml-auto mt-1 shrink-0 text-emerald-500" />}
        </div>;
      })}
    </div> : answers.length > 0 ? <div className="flex gap-2 text-emerald-700 dark:text-emerald-400">
      <b>Đáp án</b><RichMathText value={answers.join(', ')} />
    </div> : <p className="text-xs text-slate-500">{['essay', 'translation'].includes(question.questionType) ? 'Giáo viên chấm bài' : 'Chưa có đáp án'}</p>}
    {(question.explanation || question.explanationCn || question.explanationEn || question.explanationImageUrl) &&
      <div className="space-y-2 rounded-xl bg-slate-100 p-4 leading-6 text-slate-700 dark:bg-slate-800 dark:text-slate-200">
        <h4 className="text-xs font-black uppercase">Giải thích</h4>
        <Content data={question} field="explanation" image={question.explanationImageUrl} />
      </div>}
  </div>;
}

const getItemTypeLabel = (item, questions) => {
  if (item.kind === 'reading_group') return `Đọc hiểu · ${questions.length} câu`;
  if (item.kind === 'fill_blank_group') return `Điền từ · ${questions.length} câu`;
  if (item.questionType === 'essay' || item.questionType === 'translation') return 'Tự luận';
  if (item.questionType === 'multiple_choice') return 'Nhiều đáp án';
  if (item.questionType === 'true_false') return 'Đúng / Sai';
  return 'Trắc nghiệm';
};

export default function QuizReview({
  quiz,
  count,
  score,
  editing,
  setEditing,
  saving,
  onChange,
  onMove,
  onAddItem,
  copyRequired,
  isNew = false,
  classTitle = null,
  sessionTitle = null,
  emptyState = null,
}) {
  let nextNumber = 1;
  const displayClassTitle = classTitle || quiz.classTitle || 'Chưa gắn lớp';
  const displaySessionTitle = sessionTitle || quiz.sessionTitle || '';
  return <section className="space-y-4 text-sm text-slate-900 dark:text-slate-100">
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-5 py-3.5 text-xs dark:border-slate-700 dark:bg-slate-900">
      <strong className="text-sm">{displayClassTitle}</strong>
      {displaySessionTitle && <span className="text-slate-500 dark:text-slate-400">{displaySessionTitle}</span>}
      <span>{quiz.activityScope === 'homework' ? 'Bài tập về nhà' : 'Bài tại lớp'}</span>
      <span>{quiz.durationMinutes || 0} phút</span>
      <span>{Number(score.toFixed(2))} điểm</span>
      <span>{quiz.attemptLimit || 1} lượt</span>
      <span>{quiz.shuffleQuestions ? 'Có đảo câu' : 'Giữ thứ tự câu'}</span>
    </div>
    {copyRequired && <p className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
      {quiz.hasAttempts ? 'Đề đã có lượt làm.' : 'Đề đã lưu trữ.'} Lần sửa đầu tiên sẽ lưu thành bản nháp mới. Đề gốc và điểm cũ được giữ nguyên.
    </p>}

    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
      <h2 className="text-lg font-black">Danh sách câu hỏi ({count})</h2>
      {!copyRequired && onAddItem && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            disabled={saving || editing !== null}
            onClick={() => onAddItem('question')}
            className="inline-flex items-center gap-1 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-bold text-blue-700 hover:bg-blue-100 disabled:opacity-40 dark:bg-blue-950/60 dark:text-blue-300"
          >
            <FiPlus size={12} /> Câu đơn
          </button>
          <button
            type="button"
            disabled={saving || editing !== null}
            onClick={() => onAddItem('essay')}
            className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-1.5 text-xs font-bold text-amber-700 hover:bg-amber-100 disabled:opacity-40 dark:bg-amber-950/50 dark:text-amber-300"
          >
            <FiFileText size={12} /> Tự luận
          </button>
          <button
            type="button"
            disabled={saving || editing !== null}
            onClick={() => onAddItem('reading_group')}
            className="inline-flex items-center gap-1 rounded-lg bg-purple-50 px-2.5 py-1.5 text-xs font-bold text-purple-700 hover:bg-purple-100 disabled:opacity-40 dark:bg-purple-950/50 dark:text-purple-300"
          >
            <FiLayers size={12} /> Đọc hiểu
          </button>
          <button
            type="button"
            disabled={saving || editing !== null}
            onClick={() => onAddItem('fill_blank_group')}
            className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs font-bold text-emerald-700 hover:bg-emerald-100 disabled:opacity-40 dark:bg-emerald-950/50 dark:text-emerald-300"
          >
            <FiFileText size={12} /> Điền từ
          </button>
        </div>
      )}
    </div>

    {!quiz.items.length && (emptyState || <p className="text-slate-500 dark:text-slate-400">Đề chưa có câu hỏi nào. Bấm các nút bên trên để thêm câu hoặc import từ Word/PDF.</p>)}

    {quiz.items.map((item, index) => {
      const grouped = item.kind !== 'question';
      const questions = grouped ? item.questions || [] : [item];
      const start = nextNumber;
      nextNumber += questions.length;
      const Editor = editors[item.kind] || QuestionEditor;
      return <article key={item.id || index} id={'review-item-' + index}
        className="scroll-mt-40 space-y-4 rounded-xl border border-slate-300 bg-white p-4 dark:border-slate-700 dark:bg-slate-900 sm:p-6">
        {editing === index ? <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <strong className="text-xs font-bold text-slate-600 dark:text-slate-300">
              {isNew
                ? `Đang sửa câu ${start} (sẽ lưu khi bấm Lưu nháp / Xuất bản)`
                : copyRequired
                  ? 'Lưu thành bản nháp mới'
                  : 'Lưu trực tiếp vào đề hiện tại'}
              {saving && ' · Đang lưu…'}
            </strong>
            <button type="button" disabled={saving} onClick={() => setEditing(null)} className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-600 dark:text-slate-200 dark:hover:bg-slate-800">Hủy sửa</button>
          </div>
          <fieldset disabled={saving} className="min-w-0">
            <Editor
              initialData={item}
              questionNumber={start}
              startNumber={start}
              onCancel={() => setEditing(null)}
              onSave={data => onChange(index, { ...item, ...data })}
            />
          </fieldset>
        </> : <>
          <div className="flex flex-wrap items-center justify-end gap-2 text-xs font-bold">
            <span className="mr-auto rounded-md bg-slate-100 px-2 py-0.5 text-[11px] font-bold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
              {getItemTypeLabel(item, questions)}
            </span>
            {!copyRequired && onMove && quiz.items.length > 1 && (
              <div className="inline-flex items-center gap-0.5 rounded-lg border border-slate-200 bg-slate-50 p-0.5 dark:border-slate-700 dark:bg-slate-800">
                <button
                  type="button"
                  disabled={saving || editing !== null || index === 0}
                  onClick={() => onMove(index, -1)}
                  className="rounded p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                  title="Chuyển lên trên"
                >
                  <FiArrowUp size={13} />
                </button>
                <button
                  type="button"
                  disabled={saving || editing !== null || index === quiz.items.length - 1}
                  onClick={() => onMove(index, 1)}
                  className="rounded p-1.5 text-slate-500 hover:bg-white hover:text-slate-900 disabled:opacity-30 dark:text-slate-400 dark:hover:bg-slate-700 dark:hover:text-white"
                  title="Chuyển xuống dưới"
                >
                  <FiArrowDown size={13} />
                </button>
              </div>
            )}
            <button type="button" disabled={saving || editing !== null} onClick={() => setEditing(index)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-2 text-blue-700 hover:bg-blue-100 disabled:opacity-40 dark:bg-blue-950 dark:text-blue-300">
              <FiEdit2 /> {grouped ? 'Sửa nhóm câu' : 'Sửa câu ' + start}
            </button>
            {!copyRequired && (quiz.items.length > 1 || isNew) && <button type="button" disabled={saving || editing !== null}
              onClick={() => onChange(index, null)} className="inline-flex items-center gap-1 rounded-lg px-2.5 py-2 text-rose-600 hover:bg-rose-50 disabled:opacity-40 dark:text-rose-400 dark:hover:bg-rose-950/40">
              <FiTrash2 /> {grouped ? 'Xóa nhóm' : 'Xóa câu'}
            </button>}
          </div>
          {grouped && <Content data={item} field="passageText" image={item.passageImageUrl} />}
          {questions.map((q, i) => <Question key={q.id || i} number={start + i} question={q} linkedOptions={item.linkedOptions} />)}
        </>}
      </article>;
    })}
  </section>;
}
