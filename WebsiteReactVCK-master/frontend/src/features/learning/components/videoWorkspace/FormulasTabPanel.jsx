import { useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { Calculator, Copy } from "lucide-react";
import { renderKaTeX } from "./workspaceUtils";

const SUBJECT_FILTERS = [
  { id: "ALL", label: "Tất cả" },
  { id: "MATH", label: "Toán" },
  { id: "PHYSICS", label: "Vật lý" },
  { id: "CHEMISTRY", label: "Hóa học" },
];

function AutoFitFormulaBox({ renderedLatex }) {
  const containerRef = useRef(null);
  const contentRef = useRef(null);
  const scaleRef = useRef(1);
  const [scale, setScale] = useState(1);

  useEffect(() => {
    const container = containerRef.current;
    const content = contentRef.current;
    if (!container || !content || !renderedLatex) {
      scaleRef.current = 1;
      setScale(1);
      return undefined;
    }

    const fit = () => {
      const available = Math.max(120, container.clientWidth - 28);
      const currentScale = scaleRef.current || 1;
      const naturalWidth = content.scrollWidth / currentScale;
      const nextScale = naturalWidth > available && available > 0
        ? Math.max(0.72, Math.min(1, Number((available / naturalWidth).toFixed(3))))
        : 1;
      if (Math.abs(nextScale - currentScale) > 0.015) {
        scaleRef.current = nextScale;
        setScale(nextScale);
      }
    };

    scaleRef.current = 1;
    setScale(1);
    const rafId = requestAnimationFrame(fit);
    const ro = new ResizeObserver(fit);
    ro.observe(container);
    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [renderedLatex]);

  if (!renderedLatex) {
    return (
      <div className="flex min-h-[60px] items-center justify-center rounded-xl border border-slate-200/90 bg-slate-50 px-3.5 py-3 text-slate-400 dark:border-slate-800 dark:bg-slate-950">
        <span className="text-xs italic">Chưa có biểu thức</span>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="thin-scrollbar-x w-full overflow-x-auto rounded-xl border border-slate-200/90 bg-slate-50 px-3.5 py-3 text-slate-900 dark:border-slate-800 dark:bg-slate-950 dark:text-sky-200"
    >
      <div className="mx-auto flex min-h-[40px] w-fit items-center justify-start py-0.5">
        <div
          ref={contentRef}
          className="katex-formula-rendered origin-left whitespace-nowrap text-base transition-[font-size] duration-150 [&_.katex-display]:my-0 [&_.katex-display]:text-left"
          style={{ fontSize: `${scale}rem` }}
          dangerouslySetInnerHTML={{ __html: renderedLatex }}
        />
      </div>
    </div>
  );
}

export default function FormulasTabPanel({
  filteredFormulas = [],
  formulaSubjectFilter = "ALL",
  onSubjectFilterChange,
}) {
  return (
    <div className="space-y-4 p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 pb-4 dark:border-slate-800">
        <div>
          <h3 className="flex items-center gap-2 text-base font-bold text-slate-900 dark:text-white">
            <Calculator className="h-5 w-5 text-blue-700 dark:text-blue-400" />
            <span>Sổ tay Công thức &amp; Kiến thức trọng tâm</span>
          </h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            Công thức Toán, Lý, Hóa CSCA và cấu trúc trọng điểm cần ghi nhớ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          {SUBJECT_FILTERS.map((subj) => (
            <button
              key={subj.id}
              type="button"
              onClick={() => onSubjectFilterChange?.(subj.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
                formulaSubjectFilter === subj.id
                  ? "bg-blue-700 text-white shadow-sm dark:bg-blue-600"
                  : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
              }`}
            >
              {subj.label}
            </button>
          ))}
        </div>
      </div>

      {filteredFormulas.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 py-10 text-center dark:border-slate-800 dark:bg-slate-800/30">
          <Calculator className="mx-auto mb-2 h-8 w-8 text-slate-400 dark:text-slate-500" />
          <p className="text-sm font-medium text-slate-500 dark:text-slate-400">
            Chưa có công thức nào trong danh mục này.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 xl:grid-cols-2">
          {filteredFormulas.map((fm) => {
            const latexText = fm.latexExpression || fm.latex || "";
            const renderedLatex = renderKaTeX(latexText, true);

            return (
              <div
                key={fm.id}
                className="group flex min-w-0 flex-col justify-between rounded-2xl border border-slate-200/80 bg-white p-4 shadow-sm transition hover:border-blue-300 hover:shadow-md dark:border-slate-800 dark:bg-slate-900/90 dark:hover:border-blue-500/40 sm:p-5"
              >
                <div className="min-w-0 space-y-3">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="inline-flex items-center rounded-md border border-blue-200/80 bg-blue-50 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300">
                          {fm.subject || "CSCA"}
                        </span>
                        {fm.chapterName && (
                          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                            · {fm.chapterName}
                          </span>
                        )}
                      </div>
                      <h4 className="mt-1.5 text-sm font-bold text-slate-900 dark:text-white">
                        {fm.nameVi}{" "}
                        {fm.nameZh && (
                          <span className="font-normal text-slate-500 dark:text-slate-400">
                            ({fm.nameZh})
                          </span>
                        )}
                      </h4>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(latexText);
                        toast.success("Đã sao chép công thức LaTeX!");
                      }}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-semibold text-slate-600 transition hover:border-blue-300 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:border-blue-500/40 dark:hover:bg-blue-500/15 dark:hover:text-blue-300"
                      title="Sao chép mã LaTeX"
                    >
                      <Copy className="h-3 w-3" />
                      <span>Copy</span>
                    </button>
                  </div>

                  {/* Auto-fitting KaTeX Box: never clips left side on small screens */}
                  <AutoFitFormulaBox renderedLatex={renderedLatex} />

                  {/* Description */}
                  {fm.description && (
                    <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                      {fm.description}
                    </p>
                  )}
                </div>

                {/* Variables Explanation */}
                {Array.isArray(fm.variablesExplanation) && fm.variablesExplanation.length > 0 && (
                  <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <p className="mb-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                      Chú giải biến số
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {fm.variablesExplanation.map((v, i) => (
                        <span
                          key={i}
                          className="rounded-lg border border-slate-200/70 bg-slate-50 px-2 py-0.5 text-[11px] text-slate-700 dark:border-slate-700/70 dark:bg-slate-800 dark:text-slate-300"
                        >
                          <strong className="font-mono font-bold text-blue-700 dark:text-blue-400">
                            {v.symbol}
                          </strong>
                          : {v.meaning}
                        </span>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
