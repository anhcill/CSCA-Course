import { Clock, Play, StickyNote, Trash2 } from "lucide-react";
import { formatTimeMMSS } from "../../utils/videoTime";

export default function NotesTabPanel({
  notes = [],
  newNoteText = "",
  noteSubmitting = false,
  currentProgressSeconds = 0,
  onNewNoteTextChange,
  onAddNote,
  onDeleteNote,
  onJumpToTimestamp,
}) {
  return (
    <div className="space-y-5 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <StickyNote className="h-5 w-5 text-blue-700 dark:text-blue-400" />
            <span>Ghi chú cá nhân theo mốc thời gian</span>
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Nhấn vào nhãn thời gian trên ghi chú để tua video tới đúng vị trí bài giảng.
          </p>
        </div>

        <span className="inline-flex items-center gap-1.5 rounded-lg border border-blue-200/80 bg-blue-50 px-2.5 py-1 font-mono text-xs font-semibold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300">
          <Clock className="h-3.5 w-3.5" />
          Mốc hiện tại: {formatTimeMMSS(currentProgressSeconds)}
        </span>
      </div>

      {/* Add note form */}
      <form onSubmit={onAddNote} className="space-y-2.5">
        <textarea
          rows={3}
          value={newNoteText}
          onChange={(e) => onNewNoteTextChange?.(e.target.value)}
          placeholder={`Nhập ghi chú tại mốc ${formatTimeMMSS(currentProgressSeconds)}...`}
          className="w-full rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-xs text-slate-900 placeholder:text-slate-400 transition focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800/80 dark:text-white dark:focus:bg-slate-900"
        />
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={!newNoteText.trim() || noteSubmitting}
            className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800 disabled:cursor-not-allowed disabled:opacity-45 dark:bg-blue-600 dark:hover:bg-blue-500"
          >
            {noteSubmitting ? "Đang lưu..." : `Lưu ghi chú (${formatTimeMMSS(currentProgressSeconds)})`}
          </button>
        </div>
      </form>

      {/* Notes list */}
      <div className="space-y-2.5 border-t border-slate-100 pt-4 dark:border-slate-800">
        {notes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/50 py-8 text-center dark:border-slate-800 dark:bg-slate-800/30">
            <StickyNote className="mx-auto mb-2 h-7 w-7 text-slate-400 dark:text-slate-500" />
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Bạn chưa có ghi chú nào cho bài học này.
            </p>
          </div>
        ) : (
          notes.map((note) => (
            <div
              key={note.id}
              className="flex items-start justify-between gap-3 rounded-xl border border-slate-200/80 bg-slate-50/70 p-3.5 transition hover:border-blue-200 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:border-slate-700"
            >
              <div className="min-w-0 flex-1 space-y-1.5">
                <button
                  type="button"
                  onClick={() => onJumpToTimestamp?.(note.timestampSeconds ?? 0)}
                  className="inline-flex items-center gap-1 rounded-md border border-blue-200/80 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-bold text-blue-700 transition hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
                  title="Nhấn để phát video tại mốc này"
                >
                  <Play className="h-2.5 w-2.5 fill-current" />
                  <span>{note.timestamp || formatTimeMMSS(note.timestampSeconds || 0)}</span>
                </button>
                <p className="whitespace-pre-line break-words text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                  {note.content}
                </p>
              </div>

              <button
                type="button"
                onClick={() => onDeleteNote?.(note.id)}
                className="shrink-0 rounded-lg p-1.5 text-slate-400 transition hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/15 dark:hover:text-red-400"
                title="Xóa ghi chú"
                aria-label="Xóa ghi chú"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
