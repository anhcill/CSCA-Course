import {
  ChevronLeft,
  ChevronRight,
  Languages,
  RotateCcw,
  Search,
  Volume2,
  X,
} from "lucide-react";
import { speakChinese } from "../../utils/speech";

export default function VocabularyTabPanel({
  filteredVocabulary = [],
  vocabSearch = "",
  onVocabSearchChange,
  vocabFlashcardMode = false,
  onToggleFlashcardMode,
  flashcardIndex = 0,
  onFlashcardIndexChange,
  flashcardFlipped = false,
  onToggleFlashcardFlipped,
  onResetFlashcardFlipped,
}) {
  const safeIndex = filteredVocabulary.length > 0 ? flashcardIndex % filteredVocabulary.length : 0;
  const activeCard = filteredVocabulary[safeIndex] || null;

  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Languages className="h-5 w-5 text-blue-700 dark:text-blue-400" />
            <span>Sổ tay Từ vựng &amp; Thuật ngữ</span>
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Thuật ngữ tiếng Trung và CSCA của bài học kèm phát âm chuẩn.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleFlashcardMode}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition ${
              vocabFlashcardMode
                ? "border-blue-700 bg-blue-700 text-white dark:border-blue-600 dark:bg-blue-600"
                : "border-blue-200 bg-blue-50 text-blue-700 hover:bg-blue-100 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-500/25"
            }`}
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>{vocabFlashcardMode ? "Xem dạng lưới" : "Luyện Flashcard"}</span>
          </button>

          <span className="rounded-lg bg-slate-100 px-2.5 py-1.5 font-mono text-xs font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
            {filteredVocabulary.length} từ
          </span>
        </div>
      </div>

      {/* Search bar */}
      <div className="relative">
        <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-400" />
        <input
          type="text"
          value={vocabSearch}
          onChange={(e) => onVocabSearchChange?.(e.target.value)}
          placeholder="Tìm theo chữ Hán, Pinyin, âm Hán Việt hoặc nghĩa..."
          className="w-full rounded-xl border border-slate-200 bg-slate-50 py-2 pl-10 pr-9 text-xs text-slate-900 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 dark:border-slate-700 dark:bg-slate-800 dark:text-white dark:focus:bg-slate-900"
        />
        {vocabSearch && (
          <button
            type="button"
            onClick={() => onVocabSearchChange?.("")}
            className="absolute right-2.5 top-2 rounded-md p-0.5 text-slate-400 hover:bg-slate-200/70 hover:text-slate-600 dark:hover:bg-slate-700 dark:hover:text-slate-200"
            aria-label="Xóa từ khóa tìm kiếm"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </div>

      {filteredVocabulary.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-10 text-center dark:border-slate-800 dark:bg-slate-800/30">
          <Languages className="mx-auto mb-2 h-8 w-8 text-slate-400 dark:text-slate-500" />
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
            Không tìm thấy từ vựng phù hợp.
          </p>
        </div>
      ) : vocabFlashcardMode && activeCard ? (
        /* Interactive Flashcard Mode */
        <div className="mx-auto max-w-md space-y-4 py-3">
          <div
            role="button"
            tabIndex={0}
            onClick={onToggleFlashcardFlipped}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onToggleFlashcardFlipped?.();
              }
            }}
            className="flex min-h-[240px] cursor-pointer flex-col items-center justify-center gap-3 rounded-2xl border-2 border-blue-200 bg-gradient-to-br from-blue-50/70 via-white to-slate-50 p-7 text-center shadow-sm transition hover:border-blue-400 hover:shadow-md dark:border-blue-500/30 dark:from-slate-800 dark:via-slate-900 dark:to-blue-950/30"
          >
            <span className="text-[11px] font-semibold uppercase tracking-wider text-blue-700 dark:text-blue-400">
              Thẻ {safeIndex + 1} / {filteredVocabulary.length} · Nhấn để lật
            </span>
            <div className="font-serif text-4xl font-black text-slate-900 dark:text-white">
              {activeCard.term}
            </div>
            <div className="font-mono text-sm font-semibold text-blue-700 dark:text-blue-300">
              {activeCard.pinyin}
            </div>

            {flashcardFlipped && (
              <div className="mt-2 w-full space-y-1.5 border-t border-slate-200 pt-3 dark:border-slate-700">
                {activeCard.sinoVietnamese && (
                  <p className="text-xs font-semibold uppercase text-slate-500 dark:text-slate-400">
                    Hán Việt: {activeCard.sinoVietnamese}
                  </p>
                )}
                <p className="text-base font-bold text-emerald-700 dark:text-emerald-400">
                  {activeCard.meaning}
                </p>
                {activeCard.exampleSentence && (
                  <p className="pt-1 text-xs text-slate-600 dark:text-slate-300">
                    {activeCard.exampleSentence}
                  </p>
                )}
              </div>
            )}
          </div>

          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => {
                onFlashcardIndexChange?.((safeIndex - 1 + filteredVocabulary.length) % filteredVocabulary.length);
                onResetFlashcardFlipped?.();
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/40"
            >
              <ChevronLeft className="h-4 w-4" />
              <span>Từ trước</span>
            </button>

            <button
              type="button"
              onClick={() => speakChinese(activeCard.term)}
              className="inline-flex items-center gap-1.5 rounded-xl bg-blue-700 px-4 py-2 text-xs font-semibold text-white shadow-sm transition hover:bg-blue-800 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              <Volume2 className="h-4 w-4" />
              <span>Phát âm</span>
            </button>

            <button
              type="button"
              onClick={() => {
                onFlashcardIndexChange?.((safeIndex + 1) % filteredVocabulary.length);
                onResetFlashcardFlipped?.();
              }}
              className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3.5 py-2 text-xs font-semibold text-slate-700 transition hover:border-blue-300 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/40"
            >
              <span>Từ tiếp</span>
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {filteredVocabulary.map((v) => (
            <div
              key={v.id}
              className="group flex flex-col justify-between rounded-xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-blue-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-blue-500/40"
            >
              <div>
                <div className="flex items-start justify-between gap-2">
                  <span className="font-serif text-2xl font-bold tracking-wide text-slate-900 transition-colors group-hover:text-blue-700 dark:text-white dark:group-hover:text-blue-300">
                    {v.term}
                  </span>
                  <button
                    type="button"
                    onClick={() => speakChinese(v.term)}
                    className="rounded-lg border border-blue-200/70 bg-blue-50 p-1.5 text-blue-700 transition hover:bg-blue-700 hover:text-white dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300 dark:hover:bg-blue-600 dark:hover:text-white"
                    title="Phát âm"
                    aria-label={`Phát âm ${v.term}`}
                  >
                    <Volume2 className="h-3.5 w-3.5" />
                  </button>
                </div>

                <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                  {v.pinyin && (
                    <span className="rounded-md border border-blue-200/60 bg-blue-50 px-2 py-0.5 font-mono text-[11px] font-semibold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300">
                      {v.pinyin}
                    </span>
                  )}
                  {v.sinoVietnamese && (
                    <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                      ({v.sinoVietnamese})
                    </span>
                  )}
                  {v.partOfSpeech && (
                    <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                      {v.partOfSpeech}
                    </span>
                  )}
                </div>

                <p className="pt-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100 sm:text-sm">
                  {v.meaning}
                </p>
              </div>

              {v.exampleSentence && (
                <div className="mt-3 space-y-0.5 rounded-lg border border-slate-100 bg-slate-50/70 p-2.5 text-xs dark:border-slate-800 dark:bg-slate-800/40">
                  <p className="font-medium text-slate-700 dark:text-slate-200">{v.exampleSentence}</p>
                  {v.exampleMeaning && (
                    <p className="text-[11px] italic text-slate-500 dark:text-slate-400">{v.exampleMeaning}</p>
                  )}
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
