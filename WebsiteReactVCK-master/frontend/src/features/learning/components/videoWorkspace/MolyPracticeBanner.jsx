import { ArrowUpRight, Layers, Sparkles } from "lucide-react";

const MOLY_CSCA_URL = "https://molycsca.com";

export default function MolyPracticeBanner() {
  return (
    <div className="mb-4 flex flex-col gap-3 rounded-2xl border border-blue-200/80 bg-gradient-to-r from-blue-50/90 via-white to-sky-50/80 px-4 py-3 shadow-sm dark:border-blue-500/25 dark:from-slate-900/95 dark:via-[#0f1d35]/95 dark:to-slate-900/95 sm:flex-row sm:items-center sm:justify-between sm:px-5">
      <div className="flex min-w-0 items-start gap-3 sm:items-center">
        <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-blue-200/80 bg-blue-600/10 text-blue-600 dark:border-blue-400/25 dark:bg-blue-500/15 dark:text-blue-300">
          <Layers className="h-4 w-4" />
        </div>

        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-md border border-sky-200/90 bg-sky-100/80 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-sky-700 dark:border-sky-400/25 dark:bg-sky-500/15 dark:text-sky-300">
              <Sparkles className="h-2.5 w-2.5" />
              Học song song
            </span>
            <p className="text-xs font-bold text-slate-900 dark:text-white sm:text-sm">
              Vừa xem video bài giảng, vừa luyện đề thực chiến tại{" "}
              <span className="text-blue-600 dark:text-sky-400">MolyCSCA</span>
            </p>
          </div>
          <p className="mt-0.5 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Bạn có thể mở tab luyện đề song song để thực hành câu hỏi chuẩn kỳ thi CSCA ngay sau từng phần kiến thức.
          </p>
        </div>
      </div>

      <a
        href={MOLY_CSCA_URL}
        target="_blank"
        rel="noopener noreferrer"
        title="Mở trang luyện đề molycsca.com ở tab mới"
        className="group inline-flex shrink-0 items-center justify-center gap-1.5 self-start rounded-xl bg-blue-600 px-3.5 py-2 text-xs font-semibold text-white shadow-sm shadow-blue-600/20 transition hover:bg-blue-700 active:scale-[0.98] dark:bg-blue-600 dark:hover:bg-blue-500 sm:self-center"
      >
        <span>Luyện đề MolyCSCA</span>
        <span className="hidden text-[11px] font-medium text-blue-100/90 md:inline">· molycsca.com</span>
        <ArrowUpRight className="h-3.5 w-3.5 transition-transform duration-150 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
      </a>
    </div>
  );
}
