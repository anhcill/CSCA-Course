import { FiCheckCircle, FiEdit2, FiTrash2 } from 'react-icons/fi';
import RichMathText from '../../../components/common/RichMathText.jsx';
import QuestionEditor from './QuestionEditor.jsx';
import ReadingPassageGroup from './ReadingPassageGroup.jsx';
import FillBlankGroup from './FillBlankGroup.jsx';

const editors = { question: QuestionEditor, reading_group: ReadingPassageGroup, fill_blank_group: FillBlankGroup };

function Content({ data, field, image }) {
  const texts = [...new Set([data[field], data[field + 'Cn'], data[field + 'En']].filter(Boolean))];
  return <div className="min-w-0 space-y-1 break-words">
    {texts.map((text, i) => <RichMathText key={i} value={String(text)} readableBreaks />)}
    {image && <img loading="lazy" className="max-h-96 max-w-full rounded-lg object-contain" src={image} alt="Minh họa đề bài" />}
  </div>;
}

function Question({ question, number, linkedOptions }) {
  const options = question.options?.length ? question.options : linkedOptions || [];
  const raw = question.correctAnswer;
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

export default function QuizReview({ quiz, count, score, editing, setEditing, saving, onChange, copyRequired }) {
  let nextNumber = 1;
  return <section className="space-y-4 text-sm text-slate-900 dark:text-slate-100">
    <div className="flex flex-wrap items-center gap-x-5 gap-y-2 rounded-xl border border-slate-200 bg-white px-5 py-4 dark:border-slate-700 dark:bg-slate-900">
      <strong>{quiz.classTitle || 'Chưa gắn lớp'}</strong>
      <span>{quiz.activityScope === 'homework' ? 'Bài tập về nhà' : 'Bài tại lớp'}</span>
      <span>{quiz.durationMinutes || 0} phút</span>
      <span>{Number(score.toFixed(2))} điểm</span>
      <span>{quiz.attemptLimit || 1} lượt</span>
      <span>{quiz.shuffleQuestions ? 'Có đảo câu' : 'Giữ thứ tự câu'}</span>
    </div>
    {copyRequired && <p className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900 dark:bg-amber-950/50 dark:text-amber-200">
      {quiz.hasAttempts ? 'Đề đã có lượt làm.' : 'Đề đã lưu trữ.'} Lần sửa đầu tiên sẽ lưu thành bản nháp mới. Đề gốc và điểm cũ được giữ nguyên.
    </p>}
    <h2 className="pt-1 text-lg font-black">Danh sách câu hỏi ({count})</h2>
    {!quiz.items.length && <p>Đề chưa có câu hỏi. Chọn “Sửa đề” để thêm câu.</p>}
    {quiz.items.map((item, index) => {
      const grouped = item.kind !== 'question';
      const questions = grouped ? item.questions || [] : [item];
      const start = nextNumber;
      nextNumber += questions.length;
      const Editor = editors[item.kind];
      return <article key={index} id={'review-item-' + index}
        className="scroll-mt-40 space-y-4 rounded-xl border border-slate-300 bg-white p-4 dark:border-slate-600 dark:bg-slate-900 sm:p-6">
        {editing === index ? <>
          <div className="flex items-center justify-between gap-3">
            <strong>{copyRequired ? 'Lưu thành bản nháp mới' : 'Lưu trực tiếp vào đề hiện tại'}{saving && ' · Đang lưu…'}</strong>
            <button type="button" disabled={saving} onClick={() => setEditing(null)} className="rounded-lg border border-slate-400 px-3 py-2 font-bold">Hủy sửa</button>
          </div>
          <fieldset disabled={saving} className="min-w-0">
            <Editor initialData={item} questionNumber={start} startNumber={start} onSave={data => onChange(index, { ...item, ...data })} />
          </fieldset>
        </> : <>
          <div className="flex flex-wrap items-center justify-end gap-3 text-xs font-bold">
            {grouped && <span className="mr-auto">{item.kind === 'reading_group' ? 'Đọc hiểu' : 'Điền từ'} · {questions.length} câu</span>}
            <button type="button" disabled={saving || editing !== null} onClick={() => setEditing(index)}
              className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-3 py-2 text-blue-700 hover:bg-blue-100 disabled:opacity-40 dark:bg-blue-950 dark:text-blue-300">
              <FiEdit2 /> {grouped ? 'Sửa nhóm câu' : 'Sửa câu ' + start}
            </button>
            {!copyRequired && quiz.items.length > 1 && <button type="button" disabled={saving || editing !== null}
              onClick={() => onChange(index, null)} className="inline-flex items-center gap-1 p-2 text-rose-600 disabled:opacity-40 dark:text-rose-400">
              <FiTrash2 /> {grouped ? 'Xóa nhóm' : 'Xóa câu'}
            </button>}
          </div>
          {grouped && <Content data={item} field="passageText" image={item.passageImageUrl} />}
          {questions.map((q, i) => <Question key={i} number={start + i} question={q} linkedOptions={item.linkedOptions} />)}
        </>}
      </article>;
    })}
  </section>;
}
