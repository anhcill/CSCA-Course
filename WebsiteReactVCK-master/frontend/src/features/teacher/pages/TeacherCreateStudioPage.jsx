import { useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import toast from "react-hot-toast";
import {
  ArrowRight,
  BookOpen,
  ClipboardList,
  FilePlus2,
  FileText,
  Layers,
  Sparkles,
  Upload,
} from "lucide-react";
import { fetchTeacherClassesLookup } from "../../api/lmsClient";
import QuickPaperQuizBuilder from "../components/QuickPaperQuizBuilder.jsx";
import HomeworkAssignmentCreator from "../components/HomeworkAssignmentCreator.jsx";
import QuizEditorWorkspace from "../../quizzes/components/QuizEditorWorkspace.jsx";

const QUIZ_METHODS = [
  {
    id: "paper",
    label: "PDF đề + Dán đáp án",
    subtitle: "Nhanh nhất · Tải PDF đề & dán 1A 2B...",
    badge: "Khuyên dùng",
    icon: Sparkles,
  },
  {
    id: "import",
    label: "Import file PDF / DOCX",
    subtitle: "Tự động tách câu hỏi thành đề tương tác",
    icon: Upload,
  },
  {
    id: "builder",
    label: "Soạn chi tiết / Dán Word",
    subtitle: "Gõ công thức trực quan, dán ảnh OCR, dán Word, đọc hiểu",
    icon: Layers,
  },
];

export default function TeacherCreateStudioPage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialType = searchParams.get("type") === "btvn" ? "btvn" : "quiz";
  const paramMethod = searchParams.get("method");
  const initialMethod = ["paper", "import", "builder"].includes(paramMethod) ? paramMethod : "paper";
  const initialClassId = searchParams.get("classId") || "";
  const initialSessionId = searchParams.get("sessionId") || "";
  const initialScope = searchParams.get("scope") === "homework" ? "homework" : "session";

  const [primaryTab, setPrimaryTab] = useState(initialType); // "quiz" | "btvn"
  const [quizMethod, setQuizMethod] = useState(initialMethod); // "paper" | "import" | "builder"
  const [quizScopeOverride, setQuizScopeOverride] = useState(initialScope);
  const [classes, setClasses] = useState([]);
  const [classesLoading, setClassesLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setClassesLoading(true);
    fetchTeacherClassesLookup()
      .then((res) => {
        if (!active) return;
        const rows = res?.data || res || [];
        setClasses(Array.isArray(rows) ? rows : []);
      })
      .catch((error) => {
        if (active) toast.error(error?.message || "Không thể tải danh sách lớp được phân công");
      })
      .finally(() => {
        if (active) setClassesLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const syncQuery = (nextType, nextMethod = quizMethod) => {
    const next = new URLSearchParams(searchParams);
    next.set("type", nextType);
    if (nextType === "quiz") {
      next.set("method", nextMethod);
    } else {
      next.delete("method");
    }
    setSearchParams(next, { replace: true });
  };

  const handleSelectPrimaryTab = (nextTab) => {
    setPrimaryTab(nextTab);
    syncQuery(nextTab, quizMethod);
  };

  const handleSelectQuizMethod = (nextMethod) => {
    setQuizMethod(nextMethod);
    syncQuery("quiz", nextMethod);
  };

  const handleSwitchFromBtvnToQuizHomework = () => {
    setQuizScopeOverride("homework");
    setPrimaryTab("quiz");
    setQuizMethod("paper");
    const next = new URLSearchParams(searchParams);
    next.set("type", "quiz");
    next.set("method", "paper");
    next.set("scope", "homework");
    setSearchParams(next, { replace: true });
  };

  return (
    <div className="min-h-full w-full overflow-x-clip p-3 sm:p-5 text-slate-900 dark:text-slate-100">
      <div className="mx-auto max-w-[1440px] space-y-4">
        {/* Compact Clean Header */}
        <header className="flex flex-col gap-3 rounded-2xl border border-white/85 bg-white/92 px-4 py-3.5 shadow-xs backdrop-blur-md dark:border-slate-800 dark:bg-slate-900/92 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-blue-600 text-white shadow-sm shadow-blue-600/25">
              <FilePlus2 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h1 className="text-base sm:text-lg font-black tracking-tight text-[#102f63] dark:text-white truncate">
                Tạo Quiz & Giao BTVN
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                Chọn loại bài muốn giao, gắn lớp & buổi học và xuất bản ngay trong một màn hình gọn gàng.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => navigate("/lms/teacher/quizzes?tab=manage")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition"
            >
              <ClipboardList className="h-3.5 w-3.5 text-blue-600 dark:text-sky-400" />
              <span>Quản lý Quiz</span>
              <ArrowRight className="h-3 w-3 opacity-70" />
            </button>
            <button
              type="button"
              onClick={() => navigate("/lms/teacher/assignments/review")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700 transition"
            >
              <BookOpen className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
              <span>Bài tập nộp</span>
              <ArrowRight className="h-3 w-3 opacity-70" />
            </button>
          </div>
        </header>

        {/* Top Primary Switcher: Tạo Quiz vs Giao BTVN */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => handleSelectPrimaryTab("quiz")}
            className={`flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition ${
              primaryTab === "quiz"
                ? "border-blue-500 bg-white shadow-sm ring-2 ring-blue-500/15 dark:border-sky-500 dark:bg-slate-900"
                : "border-white/80 bg-white/75 text-slate-600 hover:bg-white dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:bg-slate-900"
            }`}
          >
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition ${
                primaryTab === "quiz"
                  ? "bg-blue-600 text-white"
                  : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
              }`}
            >
              <FileText className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-black text-slate-950 dark:text-white">
                  1. Tạo Quiz / Đề kiểm tra
                </span>
                {primaryTab === "quiz" && (
                  <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:bg-sky-950/60 dark:text-sky-300">
                    Đang chọn
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Chấm trắc nghiệm tự động, hỗ trợ đề PDF + dán đáp án hoặc nhập từng câu.
              </p>
            </div>
          </button>

          <button
            type="button"
            onClick={() => handleSelectPrimaryTab("btvn")}
            className={`flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition ${
              primaryTab === "btvn"
                ? "border-emerald-500 bg-white shadow-sm ring-2 ring-emerald-500/15 dark:border-emerald-500 dark:bg-slate-900"
                : "border-white/80 bg-white/75 text-slate-600 hover:bg-white dark:border-slate-800 dark:bg-slate-900/60 dark:text-slate-400 dark:hover:bg-slate-900"
            }`}
          >
            <span
              className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition ${
                primaryTab === "btvn"
                  ? "bg-emerald-600 text-white"
                  : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
              }`}
            >
              <BookOpen className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <span className="text-sm font-black text-slate-950 dark:text-white">
                  2. Giao BTVN (Nộp file / Tự luận / Nói)
                </span>
                {primaryTab === "btvn" && (
                  <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">
                    Đang chọn
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400 truncate">
                Học viên nộp ảnh vở, PDF, Word hoặc bài ghi âm nói — giáo viên chấm có rubric.
              </p>
            </div>
          </button>
        </div>

        {/* Workspace Area */}
        {primaryTab === "quiz" ? (
          <div className="space-y-4">
            {/* 3 Clear Creation Methods */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
              {QUIZ_METHODS.map((method) => {
                const Icon = method.icon;
                const active = quizMethod === method.id;
                return (
                  <button
                    key={method.id}
                    type="button"
                    onClick={() => handleSelectQuizMethod(method.id)}
                    className={`flex items-center gap-3 rounded-2xl border px-3.5 py-2.5 text-left transition ${
                      active
                        ? "border-blue-500 bg-blue-50/85 text-blue-950 shadow-2xs dark:border-sky-500 dark:bg-sky-950/50 dark:text-white"
                        : "border-slate-200/90 bg-white/90 text-slate-700 hover:border-blue-300 dark:border-slate-800 dark:bg-slate-900/80 dark:text-slate-300"
                    }`}
                  >
                    <span
                      className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${
                        active
                          ? "bg-blue-600 text-white"
                          : "bg-slate-100 text-slate-500 dark:bg-slate-800 dark:text-slate-400"
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className="text-xs font-black truncate">{method.label}</span>
                        {method.badge && (
                          <span className="rounded-full bg-blue-600/10 px-1.5 py-0.5 text-[9px] font-black text-blue-700 dark:bg-sky-400/20 dark:text-sky-300 shrink-0">
                            {method.badge}
                          </span>
                        )}
                      </div>
                      <p className="text-[10px] opacity-75 truncate">{method.subtitle}</p>
                    </div>
                  </button>
                );
              })}
            </div>

            {quizMethod === "paper" ? (
              <QuickPaperQuizBuilder
                classes={classes}
                classesLoading={classesLoading}
                initialClassId={initialClassId}
                initialSessionId={initialSessionId}
                initialScope={quizScopeOverride}
                initialQuizMode="paper"
                allowManualMode={false}
              />
            ) : (
              <QuizEditorWorkspace
                key={quizMethod}
                embedded
                classes={classes}
                classesLoading={classesLoading}
                initialClassId={initialClassId}
                initialSessionId={initialSessionId}
                initialScope={quizScopeOverride}
                initialImportOpen={quizMethod === "import"}
              />
            )}
          </div>
        ) : (
          <HomeworkAssignmentCreator
            classes={classes}
            classesLoading={classesLoading}
            initialClassId={initialClassId}
            initialSessionId={initialSessionId}
            onSwitchToHomeworkQuiz={handleSwitchFromBtvnToQuizHomework}
          />
        )}
      </div>
    </div>
  );
}
