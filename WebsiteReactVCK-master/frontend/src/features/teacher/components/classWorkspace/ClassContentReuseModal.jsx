import { useCallback, useEffect, useMemo, useState } from "react";
import useSourceQuizRefresh from "../../hooks/useSourceQuizRefresh";
import toast from "react-hot-toast";
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  History,
  Layers,
  Loader2,
  Plus,
  RotateCcw,
  Search,
  Sparkles,
  Trash2,
  Wand2,
  X,
} from "lucide-react";
import {
  executeClassContentReuse,
  fetchClassContentReuseBlueprint,
  fetchClassContentReuseHistory,
  fetchClassContentReuseSources,
  previewClassContentReuse,
  undoClassContentReuseJob,
} from "../../../api/lmsClient";
import SourceSessionResourcePicker from "./SourceSessionResourcePicker";
import QuizReuseSettingsPanel from "./QuizReuseSettingsPanel";
import {
  LAST_SOURCE_CLASS_STORAGE_KEY,
  RESOURCE_META,
  RESOURCE_PRESETS,
  buildReusePayload,
  createDefaultQuizConfig,
  createDefaultResourceFlags,
  createSourceResourceState,
  formatShortDate,
  getSelectedCountForResource,
  getTotalAvailableForResource,
} from "./contentReuseUtils";

const STEPS = [
  { id: 1, title: "1. Chọn lớp nguồn & Thiết lập" },
  { id: 2, title: "2. Ghép buổi & Chọn chi tiết" },
  { id: 3, title: "3. Xem trước & Xác nhận" },
];

export default function ClassContentReuseModal({
  classId,
  classTitle,
  onClose,
  onImported,
}) {
  const [modalTab, setModalTab] = useState("wizard"); // 'wizard' | 'history'
  const [step, setStep] = useState(1);

  // Step 1: Sources & Defaults
  const [sourcesLoading, setSourcesLoading] = useState(true);
  const [sources, setSources] = useState([]);
  const [sourceSearch, setSourceSearch] = useState("");
  const [selectedSourceClassId, setSelectedSourceClassId] = useState("");
  const [defaultFlags, setDefaultFlags] = useState(createDefaultResourceFlags);
  const [conflictPolicy, setConflictPolicy] = useState("append_skip_duplicates");
  const [quizConfig, setQuizConfig] = useState(() => createDefaultQuizConfig({ singleSession: false }));
  const [quizOverrides, setQuizOverrides] = useState({});
  const [syncChapters, setSyncChapters] = useState(false);

  // Step 2: Blueprint & Mapping Matrix
  const [blueprintLoading, setBlueprintLoading] = useState(false);
  const [blueprint, setBlueprint] = useState(null);
  const [rowMappings, setRowMappings] = useState([]);
  const [expandedTargetIds, setExpandedTargetIds] = useState({});
  const [rowFilter, setRowFilter] = useState("all"); // 'all' | 'mapped' | 'unmapped'
  const [rowSearch, setRowSearch] = useState("");

  // Step 3: Preview & Execute
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewData, setPreviewData] = useState(null);
  const reuseId = useSourceQuizRefresh(classId, selectedSourceClassId, setBlueprint, setPreviewData, setStep);
  const [executing, setExecuting] = useState(false);
  const [executeResult, setExecuteResult] = useState(null);

  // History tab
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyItems, setHistoryItems] = useState([]);
  const [undoingJobId, setUndoingJobId] = useState(null);

  const loadSources = useCallback(async () => {
    setSourcesLoading(true);
    try {
      const res = await fetchClassContentReuseSources(classId);
      const list = Array.isArray(res?.data?.sources) ? res.data.sources : [];
      setSources(list);
      const savedId = typeof window !== "undefined" ? window.sessionStorage?.getItem(LAST_SOURCE_CLASS_STORAGE_KEY) : null;
      const defaultPick = list.find((s) => String(s.id) === String(savedId) && !s.isSameClass)
        || list.find((s) => !s.isSameClass && (s.counts.quizzes + s.counts.vocabularies + s.counts.files) > 0)
        || list.find((s) => !s.isSameClass)
        || list[0];
      if (defaultPick) {
        setSelectedSourceClassId(String(defaultPick.id));
      }
    } catch (err) {
      toast.error(err?.message || "Không thể tải danh sách lớp nguồn.");
      setSources([]);
    } finally {
      setSourcesLoading(false);
    }
  }, [classId]);

  const loadHistory = useCallback(async () => {
    setHistoryLoading(true);
    try {
      const res = await fetchClassContentReuseHistory(classId);
      setHistoryItems(Array.isArray(res?.data) ? res.data : []);
    } catch (err) {
      toast.error(err?.message || "Không thể tải lịch sử nhập học liệu.");
    } finally {
      setHistoryLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    loadSources();
  }, [loadSources]);

  useEffect(() => {
    if (modalTab === "history") loadHistory();
  }, [modalTab, loadHistory]);

  const buildRowsFromSuggestions = useCallback((bp, flags) => {
    if (!bp) return [];
    const suggestionMap = new Map((bp.suggestedMappings || []).map((s) => [Number(s.targetSessionId), s]));
    return (bp.targetSessions || []).map((target) => {
      const sug = suggestionMap.get(Number(target.id));
      const srcIds = Array.isArray(sug?.sourceSessionIds) ? sug.sourceSessionIds : [];
      return {
        targetSessionId: Number(target.id),
        confidence: sug?.confidence || "none",
        reason: sug?.reason || "",
        sources: srcIds.map((sid) => ({
          sourceSessionId: Number(sid),
          resources: createSourceResourceState(flags),
        })),
      };
    });
  }, []);

  const loadBlueprintForSource = useCallback(async (srcId, flagsToUse) => {
    if (!srcId) return;
    setBlueprintLoading(true);
    setPreviewData(null);
    setExecuteResult(null);
    try {
      const res = await fetchClassContentReuseBlueprint(classId, srcId);
      const bp = res?.data || null;
      setBlueprint(bp);
      if (bp) {
        setSyncChapters(Boolean(bp.targetClass?.hasOnlyDefaultChapter));
        setRowMappings(buildRowsFromSuggestions(bp, flagsToUse));
        setQuizOverrides({});
        if (typeof window !== "undefined") {
          window.sessionStorage?.setItem(LAST_SOURCE_CLASS_STORAGE_KEY, String(srcId));
        }
      }
    } catch (err) {
      toast.error(err?.message || "Không thể tải cấu trúc học liệu lớp nguồn.");
      setBlueprint(null);
    } finally {
      setBlueprintLoading(false);
    }
  }, [classId, buildRowsFromSuggestions]);

  useEffect(() => {
    if (selectedSourceClassId) {
      loadBlueprintForSource(selectedSourceClassId, defaultFlags);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedSourceClassId]);

  const sourceSessionMap = useMemo(() => {
    const m = new Map();
    for (const s of blueprint?.sourceSessions || []) m.set(Number(s.id), s);
    return m;
  }, [blueprint]);

  const targetSessionMap = useMemo(() => {
    const m = new Map();
    for (const t of blueprint?.targetSessions || []) m.set(Number(t.id), t);
    return m;
  }, [blueprint]);

  // Count how many target rows share each sourceSessionId (1->N split helper indicator)
  const sourceUsageMap = useMemo(() => {
    const counts = new Map();
    for (const row of rowMappings) {
      for (const s of row.sources) {
        counts.set(s.sourceSessionId, (counts.get(s.sourceSessionId) || 0) + 1);
      }
    }
    return counts;
  }, [rowMappings]);

  const mappedRowsCount = useMemo(
    () => rowMappings.filter((r) => r.sources.length > 0).length,
    [rowMappings],
  );

  // Sync default flag changes into already-mapped rows when admin tweaks defaults in Step 1
  const applyDefaultFlagsToAllRows = (nextFlags) => {
    setDefaultFlags(nextFlags);
    setRowMappings((prev) => prev.map((row) => ({
      ...row,
      sources: row.sources.map((src) => ({
        ...src,
        resources: createSourceResourceState(nextFlags),
      })),
    })));
  };

  const toggleDefaultFlag = (key) => {
    const next = { ...defaultFlags, [key]: !defaultFlags[key] };
    applyDefaultFlagsToAllRows(next);
  };

  // Row-level mapping operations
  const addSourceToRow = (targetSessionId, sourceSessionId) => {
    const sid = Number(sourceSessionId);
    if (!sid) return;
    setRowMappings((prev) => prev.map((row) => {
      if (row.targetSessionId !== targetSessionId) return row;
      if (row.sources.some((s) => s.sourceSessionId === sid)) return row;
      return {
        ...row,
        sources: [...row.sources, { sourceSessionId: sid, resources: createSourceResourceState(defaultFlags) }],
      };
    }));
  };

  const removeSourceFromRow = (targetSessionId, sourceSessionId) => {
    setRowMappings((prev) => prev.map((row) => (
      row.targetSessionId !== targetSessionId
        ? row
        : { ...row, sources: row.sources.filter((s) => s.sourceSessionId !== sourceSessionId) }
    )));
  };

  const updateRowSourceResources = (targetSessionId, sourceSessionId, nextResources) => {
    setRowMappings((prev) => prev.map((row) => (
      row.targetSessionId !== targetSessionId
        ? row
        : {
          ...row,
          sources: row.sources.map((s) => (
            s.sourceSessionId === sourceSessionId ? { ...s, resources: nextResources } : s
          )),
        }
    )));
  };

  const toggleRowResourceType = (targetSessionId, resourceKey) => {
    setRowMappings((prev) => prev.map((row) => {
      if (row.targetSessionId !== targetSessionId) return row;
      const anyCurrentlyOn = row.sources.some((s) => s.resources?.[resourceKey]?.enabled);
      const nextVal = !anyCurrentlyOn;
      return {
        ...row,
        sources: row.sources.map((s) => ({
          ...s,
          resources: {
            ...s.resources,
            [resourceKey]: {
              ...(s.resources?.[resourceKey] || { itemIds: null, topics: null }),
              enabled: nextVal,
            },
          },
        })),
      };
    }));
  };

  const handleSmartAutoMatch = () => {
    if (!blueprint) return;
    setRowMappings(buildRowsFromSuggestions(blueprint, defaultFlags));
    toast.success("Đã tự động ghép buổi theo chủ đề.");
  };

  const handleOrderAutoMatch = () => {
    if (!blueprint) return;
    const usableSources = (blueprint.sourceSessions || []).filter((s) => s.status !== "cancelled");
    setRowMappings((blueprint.targetSessions || []).map((target, idx) => {
      const match = usableSources[idx];
      return {
        targetSessionId: Number(target.id),
        confidence: match ? "medium" : "none",
        reason: match ? `Ghép theo thứ tự buổi #${idx + 1}` : "",
        sources: match
          ? [{ sourceSessionId: Number(match.id), resources: createSourceResourceState(defaultFlags) }]
          : [],
      };
    }));
    toast.success("Đã ghép theo thứ tự 1 → 1.");
  };

  const handleClearAllMappings = () => {
    setRowMappings((prev) => prev.map((row) => ({ ...row, sources: [], confidence: "none", reason: "" })));
  };

  const handleToggleTypeForAllRows = (key) => {
    const mapped = rowMappings.filter((r) => r.sources.length > 0);
    const allEnabled = mapped.length > 0 && mapped.every((r) => r.sources.every((s) => s.resources?.[key]?.enabled));
    const nextVal = !allEnabled;
    setRowMappings((prev) => prev.map((row) => ({
      ...row,
      sources: row.sources.map((s) => ({
        ...s,
        resources: {
          ...s.resources,
          [key]: {
            ...(s.resources?.[key] || { itemIds: null, topics: null }),
            enabled: nextVal,
          },
        },
      })),
    })));
  };

  const handleGoToPreview = async () => {
    const mode = mappedRowsCount === (blueprint?.targetSessions?.length || 0)
      ? "full_class"
      : "partial_sessions";
    const payload = buildReusePayload({
      sourceSessions: blueprint?.sourceSessions,
      sourceClassId: selectedSourceClassId,
      mode,
      conflictPolicy,
      syncChapters,
      quizConfig,
      quizOverrides,
      rowMappings,
    });
    if (payload.mappings.length === 0) {
      toast.error("Vui lòng ghép ít nhất 1 buổi và bật ít nhất 1 loại học liệu.");
      return;
    }

    setStep(3);
    setPreviewLoading(true);
    setExecuteResult(null);
    try {
      const res = await previewClassContentReuse(classId, payload);
      setPreviewData({ ...res.data, _payload: payload });
    } catch (err) {
      toast.error(err?.message || "Không thể tính toán xem trước.");
      setPreviewData(null);
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleExecute = async () => {
    if (!previewData?._payload) return;
    setExecuting(true);
    try {
      const res = await executeClassContentReuse(classId, previewData._payload);
      setExecuteResult(res.data);
      toast.success("Đã nhập học liệu từ lớp cũ thành công!");
      if (typeof onImported === "function") await onImported();
    } catch (err) {
      toast.error(err?.message || "Thực thi nhập học liệu thất bại.");
    } finally {
      setExecuting(false);
    }
  };

  const handleUndoJob = async (jobId) => {
    if (!window.confirm("Bạn chắc chắn muốn hoàn tác toàn bộ dữ liệu vừa nhập ở lần này?")) return;
    setUndoingJobId(jobId);
    try {
      await undoClassContentReuseJob(classId, jobId);
      toast.success("Đã hoàn tác lần nhập học liệu thành công.");
      if (executeResult?.jobId === jobId) {
        setExecuteResult((prev) => (prev ? { ...prev, status: "undone" } : prev));
      }
      await Promise.all([
        loadHistory(),
        typeof onImported === "function" ? onImported() : Promise.resolve(),
      ]);
    } catch (err) {
      toast.error(err?.message || "Không thể hoàn tác lần nhập này.");
    } finally {
      setUndoingJobId(null);
    }
  };

  const filteredSources = useMemo(() => {
    const q = sourceSearch.trim().toLowerCase();
    return sources.filter((s) => {
      if (!q) return true;
      return (
        s.title.toLowerCase().includes(q)
        || (s.courseTitle || "").toLowerCase().includes(q)
      );
    });
  }, [sources, sourceSearch]);

  const visibleRows = useMemo(() => {
    const q = rowSearch.trim().toLowerCase();
    return rowMappings.filter((row) => {
      const target = targetSessionMap.get(row.targetSessionId);
      if (rowFilter === "mapped" && row.sources.length === 0) return false;
      if (rowFilter === "unmapped" && row.sources.length > 0) return false;
      if (!q) return true;
      return (target?.title || "").toLowerCase().includes(q);
    });
  }, [rowMappings, targetSessionMap, rowFilter, rowSearch]);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-2 sm:p-4 backdrop-blur-xs">
      <div className="flex max-h-[94vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/80 bg-white shadow-2xl dark:border-slate-700 dark:bg-slate-900">
        {/* Modal Header */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-[#102f63] to-indigo-700 px-5 py-4 text-white dark:border-slate-800">
          <div className="flex items-center gap-3 min-w-0">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-white/15 backdrop-blur-md">
              <Copy className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 className="text-base sm:text-lg font-black truncate">
                Nhập & Tái sử dụng học liệu từ lớp cũ
              </h2>
              <p className="text-xs text-blue-100 truncate">
                Lớp đích: <span className="font-bold text-white">{classTitle}</span> — Linh hoạt lấy cả lớp hoặc từng buổi, chọn lọc từng loại Quiz, Slide, Từ vựng, Công thức
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <div className="inline-flex rounded-xl bg-white/15 p-0.5 text-xs font-bold">
              <button
                type="button"
                onClick={() => setModalTab("wizard")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  modalTab === "wizard" ? "bg-white text-[#102f63] shadow-xs dark:bg-slate-900 dark:text-sky-300" : "text-white/85 hover:text-white"
                }`}
              >
                <Layers className="h-3.5 w-3.5" /> Nhập học liệu
              </button>
              <button
                type="button"
                onClick={() => setModalTab("history")}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 transition ${
                  modalTab === "history" ? "bg-white text-[#102f63] shadow-xs dark:bg-slate-900 dark:text-sky-300" : "text-white/85 hover:text-white"
                }`}
              >
                <History className="h-3.5 w-3.5" /> Lịch sử & Hoàn tác
              </button>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="rounded-xl bg-white/10 p-2 text-white hover:bg-white/20 transition"
              aria-label="Đóng"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Stepper Bar (Wizard tab) */}
        {modalTab === "wizard" && (
          <div className="flex items-center gap-2 border-b border-slate-100 bg-slate-50/80 px-5 py-2.5 dark:border-slate-800 dark:bg-slate-900/60 overflow-x-auto">
            {STEPS.map((st) => {
              const isActive = step === st.id;
              const isDone = step > st.id;
              return (
                <button
                  key={st.id}
                  type="button"
                  disabled={st.id === 3 && !previewData && !previewLoading}
                  onClick={() => {
                    if (st.id === 1) setStep(1);
                    else if (st.id === 2 && blueprint) setStep(2);
                    else if (st.id === 3 && blueprint) handleGoToPreview();
                  }}
                  className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-1.5 text-xs font-bold transition ${
                    isActive
                      ? "bg-[#102f63] text-white shadow-xs dark:bg-blue-600"
                      : isDone
                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-800"
                        : "text-slate-500 hover:bg-slate-100 dark:text-slate-400 dark:hover:bg-slate-800"
                  }`}
                >
                  {isDone && <Check className="h-3.5 w-3.5" />}
                  <span>{st.title}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6">
          {/* ═══════════════ TAB: LỊCH SỬ & HOÀN TÁC ═══════════════ */}
          {modalTab === "history" && (
            <div className="space-y-3">
              {historyLoading ? (
                <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Đang tải lịch sử nhập học liệu...
                </div>
              ) : historyItems.length === 0 ? (
                <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 py-12 text-center text-xs text-slate-500">
                  Lớp này chưa có lịch sử nhập học liệu nào từ lớp cũ.
                </div>
              ) : (
                historyItems.map((job) => (
                  <div
                    key={job.id}
                    className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-800/50 p-4"
                  >
                    <div className="space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-xs font-black text-[#102f63] dark:text-white">
                          Từ lớp: {job.sourceClassTitle || `#${job.sourceClassId}`}
                        </span>
                        <span className={`rounded-full px-2 py-0.5 text-[10px] font-bold ${
                          job.status === "undone"
                            ? "bg-slate-100 text-slate-500 dark:bg-slate-700 dark:text-slate-300"
                            : "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        }`}>
                          {job.status === "undone" ? "Đã hoàn tác" : "Đã hoàn thành"}
                        </span>
                        <span className="rounded-full bg-blue-50 dark:bg-blue-950/50 px-2 py-0.5 text-[10px] font-bold text-blue-700 dark:text-sky-300">
                          {job.mode === "full_class" ? "Toàn lớp" : job.mode === "single_session" ? "1 buổi" : "Nhiều buổi"}
                        </span>
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {formatShortDate(job.createdAt)} · Thực hiện bởi {job.actorName || "Admin"}
                      </div>
                      <div className="flex flex-wrap gap-1.5 pt-1 text-[11px] font-semibold">
                        {job.summary?.quizzes?.create > 0 && <span className="rounded-lg bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300 px-2 py-0.5">+{job.summary.quizzes.create} Quiz</span>}
                        {job.summary?.files?.create > 0 && <span className="rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300 px-2 py-0.5">+{job.summary.files.create} Slide</span>}
                        {job.summary?.vocabularies?.create > 0 && <span className="rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300 px-2 py-0.5">+{job.summary.vocabularies.create} Từ vựng</span>}
                        {job.summary?.formulas?.create > 0 && <span className="rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300 px-2 py-0.5">+{job.summary.formulas.create} Công thức</span>}
                        {job.summary?.assignments?.create > 0 && <span className="rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300 px-2 py-0.5">+{job.summary.assignments.create} Bài tập</span>}
                        {job.summary?.chapters?.create > 0 && <span className="rounded-lg bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200 px-2 py-0.5">+{job.summary.chapters.create} Chương</span>}
                      </div>
                    </div>

                    {job.canUndo && (
                      <button
                        type="button"
                        disabled={undoingJobId === job.id}
                        onClick={() => handleUndoJob(job.id)}
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-xl border border-rose-200 bg-rose-50 px-3 py-2 text-xs font-bold text-rose-700 hover:bg-rose-100 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-300 disabled:opacity-50"
                      >
                        {undoingJobId === job.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RotateCcw className="h-3.5 w-3.5" />}
                        Hoàn tác lần này
                      </button>
                    )}
                  </div>
                ))
              )}
            </div>
          )}

          {/* ═══════════════ STEP 1: CHỌN LỚP NGUỒN & THIẾT LẬP ═══════════════ */}
          {modalTab === "wizard" && step === 1 && (
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Left: Source class selector */}
              <div className="lg:col-span-7 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-black text-[#102f63] dark:text-white">
                    Chọn lớp cũ làm nguồn học liệu
                  </h3>
                  <div className="relative w-56">
                    <Search className="h-3.5 w-3.5 text-slate-400 absolute left-3 top-2.5" />
                    <input
                      type="text"
                      value={sourceSearch}
                      onChange={(e) => setSourceSearch(e.target.value)}
                      placeholder="Tìm tên lớp cũ..."
                      className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 pl-8 pr-3 py-1.5 text-xs"
                    />
                  </div>
                </div>

                {sourcesLoading ? (
                  <div className="flex items-center justify-center py-12 text-xs text-slate-500 gap-2">
                    <Loader2 className="h-4 w-4 animate-spin" /> Đang tải danh sách lớp...
                  </div>
                ) : (
                  <div className="space-y-2 max-h-[52vh] overflow-y-auto pr-1">
                    {filteredSources.map((src) => {
                      const isSelected = String(src.id) === String(selectedSourceClassId);
                      return (
                        <button
                          key={src.id}
                          type="button"
                          onClick={() => setSelectedSourceClassId(String(src.id))}
                          className={`w-full text-left rounded-2xl border p-3.5 transition ${
                            isSelected
                              ? "border-blue-600 bg-blue-50/70 ring-2 ring-blue-500/20 dark:border-blue-500 dark:bg-blue-950/40"
                              : "border-slate-200/80 bg-white hover:border-blue-300 hover:bg-slate-50/80 dark:border-slate-800 dark:bg-slate-800/50 dark:hover:bg-slate-800"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              <div className="flex flex-wrap items-center gap-1.5">
                                <span className="text-xs sm:text-sm font-black text-[#102f63] dark:text-white">
                                  {src.title}
                                </span>
                                {src.isSameCourse && !src.isSameClass && (
                                  <span className="rounded-full bg-emerald-100 dark:bg-emerald-950/70 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                                    Cùng khóa học
                                  </span>
                                )}
                                {src.isSameClass && (
                                  <span className="rounded-full bg-slate-100 dark:bg-slate-700 px-2 py-0.5 text-[10px] font-bold text-slate-600 dark:text-slate-300">
                                    Lớp hiện tại (chép chéo buổi)
                                  </span>
                                )}
                              </div>
                              {src.courseTitle && (
                                <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                  Khóa: {src.courseTitle}
                                </p>
                              )}
                            </div>
                            <span className="shrink-0 rounded-lg bg-slate-100 dark:bg-slate-700 px-2 py-0.5 text-[11px] font-bold text-slate-700 dark:text-slate-200">
                              {src.counts.sessions} buổi
                            </span>
                          </div>

                          <div className="mt-2.5 flex flex-wrap gap-1.5 text-[11px] font-bold">
                            <span className="rounded-lg bg-violet-50 text-violet-700 dark:bg-violet-950/60 dark:text-violet-300 px-2 py-0.5">
                              Quiz: {src.counts.quizzes}
                            </span>
                            <span className="rounded-lg bg-sky-50 text-sky-700 dark:bg-sky-950/60 dark:text-sky-300 px-2 py-0.5">
                              Slide/File: {src.counts.files}
                            </span>
                            <span className="rounded-lg bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 px-2 py-0.5">
                              Từ vựng: {src.counts.vocabularies}
                            </span>
                            <span className="rounded-lg bg-amber-50 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 px-2 py-0.5">
                              Công thức: {src.counts.formulas}
                            </span>
                            {src.counts.assignments > 0 && (
                              <span className="rounded-lg bg-indigo-50 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300 px-2 py-0.5">
                                Bài tập: {src.counts.assignments}
                              </span>
                            )}
                            {src.counts.theory > 0 && (
                              <span className="rounded-lg bg-teal-50 text-teal-700 dark:bg-teal-950/60 dark:text-teal-300 px-2 py-0.5">
                                Lý thuyết: {src.counts.theory}
                              </span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Right: Global default resource toggles & policies */}
              <div className="lg:col-span-5 space-y-4">
                <div className="rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-black uppercase tracking-wide text-[#102f63] dark:text-white">
                      Học liệu mặc định muốn lấy
                    </h4>
                  </div>

                  {/* Quick presets */}
                  <div className="flex flex-wrap gap-1.5">
                    {RESOURCE_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() => applyDefaultFlagsToAllRows(preset.flags)}
                        className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    {RESOURCE_META.map((meta) => {
                      const on = Boolean(defaultFlags[meta.key]);
                      return (
                        <label
                          key={meta.key}
                          className={`flex items-center gap-2 rounded-xl border px-3 py-2 cursor-pointer text-xs font-bold transition ${
                            on
                              ? meta.activeClass
                              : "border-slate-200 bg-white text-slate-500 dark:border-slate-700 dark:bg-slate-800/70 dark:text-slate-400"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={on}
                            onChange={() => toggleDefaultFlag(meta.key)}
                            className="rounded border-slate-300"
                          />
                          <span>{meta.label}</span>
                        </label>
                      );
                    })}
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    * Sang Bước 2 bạn vẫn có thể bật/tắt riêng từng loại hoặc tick lẻ từng Quiz, Slide, Từ vựng cho từng buổi!
                  </p>
                </div>

                {/* Full Quiz Options (Schedule, Attempt Limit, Policies, Student & Teacher Emails) */}
                <QuizReuseSettingsPanel
                  quizConfig={quizConfig}
                  onChangeQuizConfig={setQuizConfig}
                  conflictPolicy={conflictPolicy}
                  onChangeConflictPolicy={setConflictPolicy}
                  studentCount={blueprint?.targetClass?.activeStudentCount}
                  teacherCount={blueprint?.targetClass?.activeTeacherCount}
                />

                <label className="flex items-start gap-2.5 rounded-2xl border border-blue-100 bg-blue-50/50 dark:border-blue-900/60 dark:bg-blue-950/30 p-3 cursor-pointer text-xs">
                  <input
                    type="checkbox"
                    checked={syncChapters}
                    onChange={(e) => setSyncChapters(e.target.checked)}
                    className="mt-0.5 rounded border-slate-300 text-blue-600"
                  />
                  <div>
                    <div className="font-bold text-[#102f63] dark:text-sky-200 flex items-center gap-1.5">
                      <span>Tự động chia Chương (class_chapters) theo lớp nguồn</span>
                      {blueprint?.targetClass?.hasOnlyDefaultChapter && (
                        <span className="rounded-md bg-blue-600 px-1.5 py-0.5 text-[10px] text-white">Gợi ý</span>
                      )}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-400">
                      Tạo các chương tương ứng và tự gán buổi lớp mới vào chương thay vì gom chung 1 mục.
                    </p>
                  </div>
                </label>
              </div>
            </div>
          )}

          {/* ═══════════════ STEP 2: MA TRẬN GHÉP BUỔI & CHỌN CHI TIẾT ═══════════════ */}
          {modalTab === "wizard" && step === 2 && (
            <div className="space-y-4">
              {blueprintLoading || !blueprint ? (
                <div className="flex items-center justify-center py-16 text-xs text-slate-500 gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Đang nạp dữ liệu học liệu từng buổi...
                </div>
              ) : (
                <>
                  {/* Matrix Toolbar */}
                  <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-800/50 p-3.5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleSmartAutoMatch}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-3 py-1.5 text-xs font-bold text-white shadow-xs hover:brightness-105"
                        >
                          <Wand2 className="h-3.5 w-3.5" /> Tự ghép thông minh
                        </button>
                        <button
                          type="button"
                          onClick={handleOrderAutoMatch}
                          className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                        >
                          Ghép thứ tự 1 → 1
                        </button>
                        <button
                          type="button"
                          onClick={handleClearAllMappings}
                          className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-bold text-slate-500 hover:text-rose-600 dark:border-slate-700 dark:bg-slate-800"
                        >
                          <Trash2 className="h-3.5 w-3.5" /> Xóa hết ghép
                        </button>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div className="inline-flex rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-0.5 text-[11px] font-bold">
                          {[
                            ["all", `Tất cả (${rowMappings.length})`],
                            ["mapped", `Đã ghép (${mappedRowsCount})`],
                            ["unmapped", `Chưa ghép (${rowMappings.length - mappedRowsCount})`],
                          ].map(([key, label]) => (
                            <button
                              key={key}
                              type="button"
                              onClick={() => setRowFilter(key)}
                              className={`rounded-lg px-2.5 py-1 transition ${
                                rowFilter === key
                                  ? "bg-[#102f63] text-white dark:bg-blue-600"
                                  : "text-slate-600 dark:text-slate-400"
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        <div className="relative">
                          <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2" />
                          <input
                            type="text"
                            value={rowSearch}
                            onChange={(e) => setRowSearch(e.target.value)}
                            placeholder="Lọc tên buổi..."
                            className="w-40 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-2.5 py-1 text-xs"
                          />
                        </div>
                      </div>
                    </div>

                    {/* Bulk toggle row for all mapped rows */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-slate-200/70 dark:border-slate-700/70">
                      <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mr-1">
                        Bật / tắt nhanh cho tất cả buổi đã ghép:
                      </span>
                      {RESOURCE_META.map((meta) => (
                        <button
                          key={meta.key}
                          type="button"
                          onClick={() => handleToggleTypeForAllRows(meta.key)}
                          className="rounded-lg border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-bold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200"
                        >
                          Bật/tắt {meta.shortLabel}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Mapping Rows */}
                  <div className="space-y-2.5">
                    {visibleRows.map((row) => {
                      const target = targetSessionMap.get(row.targetSessionId);
                      if (!target) return null;
                      const isExpanded = Boolean(expandedTargetIds[row.targetSessionId]);
                      const hasSharedSource = row.sources.some((s) => (sourceUsageMap.get(s.sourceSessionId) || 0) > 1);

                      // Aggregate selected vs available across all sources attached to this row
                      const rowTypeSummary = RESOURCE_META.map((meta) => {
                        let selected = 0;
                        let available = 0;
                        let anyEnabled = false;
                        for (const s of row.sources) {
                          const srcObj = sourceSessionMap.get(s.sourceSessionId);
                          available += getTotalAvailableForResource(srcObj, meta.key);
                          selected += getSelectedCountForResource(srcObj, meta.key, s.resources?.[meta.key]);
                          if (s.resources?.[meta.key]?.enabled) anyEnabled = true;
                        }
                        return { meta, selected, available, anyEnabled };
                      });

                      return (
                        <div
                          key={row.targetSessionId}
                          className={`rounded-2xl border transition ${
                            row.sources.length > 0
                              ? "border-slate-200 bg-white shadow-2xs dark:border-slate-700 dark:bg-slate-800/60"
                              : "border-dashed border-slate-200 bg-slate-50/50 dark:border-slate-800 dark:bg-slate-900/40"
                          }`}
                        >
                          <div className="p-3.5 space-y-2.5">
                            <div className="grid gap-3 lg:grid-cols-12 items-start">
                              {/* Target Session Info */}
                              <div className="lg:col-span-4 min-w-0">
                                <div className="flex items-start gap-2">
                                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-blue-50 dark:bg-blue-950/60 text-[11px] font-black text-blue-700 dark:text-sky-300">
                                    {target.order}
                                  </span>
                                  <div className="min-w-0">
                                    <div className="text-xs font-black text-[#102f63] dark:text-white leading-snug">
                                      {target.title}
                                    </div>
                                    <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                      {formatShortDate(target.startTime)}
                                    </div>
                                    {(target.existingCounts.quizzes + target.existingCounts.files + target.existingCounts.vocabularies + target.existingCounts.formulas) > 0 && (
                                      <div className="mt-1 text-[10px] font-semibold text-amber-700 dark:text-amber-300">
                                        Đang có sẵn: {target.existingCounts.quizzes}Q · {target.existingCounts.files}F · {target.existingCounts.vocabularies}V · {target.existingCounts.formulas}CT
                                      </div>
                                    )}
                                  </div>
                                </div>
                              </div>

                              {/* Source Session Multi-Picker */}
                              <div className="lg:col-span-4 space-y-1.5">
                                <div className="flex flex-wrap gap-1.5">
                                  {row.sources.map((s) => {
                                    const srcObj = sourceSessionMap.get(s.sourceSessionId);
                                    return (
                                      <span
                                        key={s.sourceSessionId}
                                        className="inline-flex items-center gap-1 rounded-xl border border-blue-200 bg-blue-50/80 px-2.5 py-1 text-[11px] font-bold text-[#102f63] dark:border-blue-800 dark:bg-blue-950/60 dark:text-sky-200 max-w-full"
                                      >
                                        <span className="truncate max-w-[210px]">
                                          #{srcObj?.order} {srcObj?.title || `#${s.sourceSessionId}`}
                                        </span>
                                        <button
                                          type="button"
                                          onClick={() => removeSourceFromRow(row.targetSessionId, s.sourceSessionId)}
                                          className="rounded p-0.5 hover:bg-blue-200/70 dark:hover:bg-blue-800"
                                          title="Bỏ buổi nguồn này"
                                        >
                                          <X className="h-3 w-3" />
                                        </button>
                                      </span>
                                    );
                                  })}
                                </div>

                                <div className="flex items-center gap-1.5">
                                  <select
                                    value=""
                                    onChange={(e) => {
                                      if (e.target.value) addSourceToRow(row.targetSessionId, e.target.value);
                                    }}
                                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200"
                                  >
                                    <option value="">
                                      {row.sources.length === 0 ? "+ Chọn buổi từ lớp cũ..." : "+ Gộp thêm buổi nguồn khác (N → 1)..."}
                                    </option>
                                    {(blueprint.sourceSessions || []).map((src) => (
                                      <option
                                        key={src.id}
                                        value={src.id}
                                        disabled={row.sources.some((x) => x.sourceSessionId === src.id) || src.id === row.targetSessionId}
                                      >
                                        #{src.order} {src.title} ({src.counts.quizzes}Q · {src.counts.files}F · {src.counts.vocabularies}V · {src.counts.formulas}CT){src.status === "cancelled" ? " [Đã hủy]" : ""}
                                      </option>
                                    ))}
                                  </select>
                                </div>

                                {hasSharedSource && (
                                  <div className="inline-flex items-center gap-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
                                    <AlertTriangle className="h-3 w-3 shrink-0" />
                                    <span>Dùng chung nguồn với buổi khác — bấm &quot;Chọn từng mục&quot; để tách đề/slide</span>
                                  </div>
                                )}
                              </div>

                              {/* Per-row quick resource toggle pills */}
                              <div className="lg:col-span-4 flex flex-col gap-2">
                                {row.sources.length === 0 ? (
                                  <span className="text-[11px] text-slate-400 italic">
                                    Bỏ qua buổi này (chưa chọn nguồn)
                                  </span>
                                ) : (
                                  <>
                                    <div className="flex flex-wrap gap-1">
                                      {rowTypeSummary
                                        .filter((x) => x.available > 0)
                                        .map(({ meta, selected, available, anyEnabled }) => (
                                          <button
                                            key={meta.key}
                                            type="button"
                                            onClick={() => toggleRowResourceType(row.targetSessionId, meta.key)}
                                            className={`inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-bold transition ${
                                              anyEnabled
                                                ? meta.activeClass
                                                : "border-slate-200 bg-slate-50 text-slate-400 line-through dark:border-slate-700 dark:bg-slate-900"
                                            }`}
                                            title={`Bấm để ${anyEnabled ? "bỏ" : "lấy"} ${meta.label} cho buổi này`}
                                          >
                                            <span>{meta.shortLabel}</span>
                                            <span className="opacity-80">
                                              ({selected}/{available})
                                            </span>
                                          </button>
                                        ))}
                                      {rowTypeSummary.every((x) => x.available === 0) && (
                                        <span className="text-[11px] text-slate-400">Buổi nguồn chưa có học liệu</span>
                                      )}
                                    </div>

                                    <div>
                                      <button
                                        type="button"
                                        onClick={() => setExpandedTargetIds((prev) => ({
                                          ...prev,
                                          [row.targetSessionId]: !prev[row.targetSessionId],
                                        }))}
                                        className="inline-flex items-center gap-1 text-[11px] font-bold text-blue-600 hover:underline dark:text-sky-400"
                                      >
                                        {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                                        {isExpanded ? "Thu gọn chọn chi tiết" : "Chọn chi tiết từng Quiz / Slide / Từ vựng"}
                                      </button>
                                    </div>
                                  </>
                                )}
                              </div>
                            </div>

                            {/* Expanded Granular Picker for each source attached to this row */}
                            {isExpanded && row.sources.length > 0 && (
                              <div className="pt-2.5 border-t border-slate-100 dark:border-slate-700/70 space-y-2.5">
                                {row.sources.map((s) => {
                                  const srcObj = sourceSessionMap.get(s.sourceSessionId);
                                  return (
                                    <div key={s.sourceSessionId} className="space-y-1.5">
                                      {row.sources.length > 1 && (
                                        <div className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                                          Nguồn #{srcObj?.order}: {srcObj?.title}
                                        </div>
                                      )}
                                      <SourceSessionResourcePicker
                                        reuseId={reuseId}
                                        sourceClassId={selectedSourceClassId}
                                        sourceSession={srcObj}
                                        resources={s.resources}
                                        onChangeResources={(nextRes) => updateRowSourceResources(row.targetSessionId, s.sourceSessionId, nextRes)}
                                        quizOverrides={quizOverrides}
                                        onChangeQuizOverride={(quizId, nextOv) => setQuizOverrides((prev) => ({ ...prev, [String(quizId)]: nextOv }))}
                                        globalQuizStatusMode={quizConfig.statusMode}
                                        compact
                                      />
                                    </div>
                                  );
                                })}
                              </div>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </>
              )}
            </div>
          )}

          {/* ═══════════════ STEP 3: PREVIEW & EXECUTE ═══════════════ */}
          {modalTab === "wizard" && step === 3 && (
            <div className="space-y-4">
              {previewLoading ? (
                <div className="flex items-center justify-center py-16 text-xs text-slate-500 gap-2">
                  <Loader2 className="h-5 w-5 animate-spin text-blue-600" /> Đang kiểm tra trùng lặp và tính toán bản xem trước...
                </div>
              ) : executeResult ? (
                <div className="rounded-3xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30 p-6 text-center space-y-4">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-900/70 dark:text-emerald-300">
                    <CheckCircle2 className="h-8 w-8" />
                  </div>
                  <div>
                    <h3 className="text-lg font-black text-emerald-900 dark:text-emerald-200">
                      {executeResult.status === "undone"
                        ? "Đã hoàn tác lần nhập học liệu!"
                        : "Nhập học liệu từ lớp cũ thành công!"}
                    </h3>
                    <p className="mt-1 text-xs text-emerald-700 dark:text-emerald-300">
                      Tất cả bản sao đều độc lập với lớp cũ — bạn có thể chỉnh sửa thoải mái từng buổi mà không ảnh hưởng lớp cũ.
                    </p>
                  </div>
                  <div className="flex flex-wrap justify-center gap-2 text-xs font-bold">
                    <span className="rounded-xl bg-white dark:bg-slate-800 px-3 py-1.5 text-violet-700 dark:text-violet-300 shadow-2xs">
                      +{executeResult.summary?.quizzes?.create || 0} Quiz ({executeResult.summary?.quizzes?.questions || 0} câu)
                    </span>
                    <span className="rounded-xl bg-white dark:bg-slate-800 px-3 py-1.5 text-sky-700 dark:text-sky-300 shadow-2xs">
                      +{executeResult.summary?.files?.create || 0} Slide/File
                    </span>
                    <span className="rounded-xl bg-white dark:bg-slate-800 px-3 py-1.5 text-emerald-700 dark:text-emerald-300 shadow-2xs">
                      +{executeResult.summary?.vocabularies?.create || 0} Từ vựng
                    </span>
                    <span className="rounded-xl bg-white dark:bg-slate-800 px-3 py-1.5 text-amber-700 dark:text-amber-300 shadow-2xs">
                      +{executeResult.summary?.formulas?.create || 0} Công thức
                    </span>
                    {(executeResult.summary?.chapters?.create || 0) > 0 && (
                      <span className="rounded-xl bg-white dark:bg-slate-800 px-3 py-1.5 text-slate-700 dark:text-slate-200 shadow-2xs">
                        +{executeResult.summary.chapters.create} Chương mới
                      </span>
                    )}
                    {executeResult.notifications?.publishedQuizCount > 0 && (
                      <span className="rounded-xl bg-white dark:bg-slate-800 px-3 py-1.5 text-emerald-700 dark:text-emerald-300 shadow-2xs">
                        Thông báo/Email: {executeResult.notifications.studentEmailCount} mail HV · {executeResult.notifications.teacherEmailCount} mail GV
                      </span>
                    )}
                  </div>
                  <div className="flex flex-wrap justify-center gap-2.5 pt-2">
                    {executeResult.status !== "undone" && conflictPolicy !== "replace_selected_types" && (
                      <button
                        type="button"
                        disabled={undoingJobId === executeResult.jobId}
                        onClick={() => handleUndoJob(executeResult.jobId)}
                        className="inline-flex items-center gap-1.5 rounded-xl border border-rose-300 bg-white px-4 py-2 text-xs font-bold text-rose-700 hover:bg-rose-50 dark:border-rose-800 dark:bg-slate-800 dark:text-rose-300"
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Hoàn tác lần nhập này
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={onClose}
                      className="rounded-xl bg-[#102f63] px-5 py-2 text-xs font-bold text-white hover:bg-blue-800"
                    >
                      Đóng & Xem lớp học
                    </button>
                  </div>
                </div>
              ) : previewData ? (
                <>
                  {/* Blocking Errors */}
                  {previewData.blockingErrors?.length > 0 && (
                    <div className="rounded-2xl border border-rose-300 bg-rose-50 p-4 text-xs text-rose-800 dark:border-rose-800 dark:bg-rose-950/40 dark:text-rose-200 space-y-1.5">
                      <div className="font-black flex items-center gap-1.5">
                        <AlertTriangle className="h-4 w-4" /> Không thể thực thi vì có xung đột bảo vệ dữ liệu học viên:
                      </div>
                      {previewData.blockingErrors.map((err, i) => (
                        <p key={i}>• {err.message}</p>
                      ))}
                    </div>
                  )}

                  {/* Warnings */}
                  {previewData.warnings?.length > 0 && (
                    <div className="rounded-2xl border border-amber-300 bg-amber-50 p-3.5 text-xs text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 space-y-1">
                      <div className="font-black flex items-center gap-1.5">
                        <AlertTriangle className="h-4 w-4" /> Lưu ý trước khi xác nhận:
                      </div>
                      {previewData.warnings.map((w, i) => (
                        <p key={i}>• {w.message}</p>
                      ))}
                    </div>
                  )}

                  {/* Summary KPI Cards */}
                  <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
                    {[
                      { label: "Quiz mới", val: previewData.totals.quizzes.create, sub: `${previewData.totals.quizzes.questions} câu · bỏ qua ${previewData.totals.quizzes.skip}`, cls: "text-violet-700 bg-violet-50 border-violet-200 dark:bg-violet-950/40 dark:text-violet-300 dark:border-violet-800" },
                      { label: "Slide / File", val: previewData.totals.files.create, sub: `bỏ qua ${previewData.totals.files.skip}`, cls: "text-sky-700 bg-sky-50 border-sky-200 dark:bg-sky-950/40 dark:text-sky-300 dark:border-sky-800" },
                      { label: "Từ vựng", val: previewData.totals.vocabularies.create, sub: `bỏ qua ${previewData.totals.vocabularies.skip}`, cls: "text-emerald-700 bg-emerald-50 border-emerald-200 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-800" },
                      { label: "Công thức", val: previewData.totals.formulas.create, sub: `bỏ qua ${previewData.totals.formulas.skip}`, cls: "text-amber-700 bg-amber-50 border-amber-200 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-800" },
                      { label: "Bài tập", val: previewData.totals.assignments.create, sub: `bỏ qua ${previewData.totals.assignments.skip}`, cls: "text-indigo-700 bg-indigo-50 border-indigo-200 dark:bg-indigo-950/40 dark:text-indigo-300 dark:border-indigo-800" },
                      { label: "Lý thuyết", val: previewData.totals.theory.create + previewData.totals.theory.update, sub: `bỏ qua ${previewData.totals.theory.skip}`, cls: "text-teal-700 bg-teal-50 border-teal-200 dark:bg-teal-950/40 dark:text-teal-300 dark:border-teal-800" },
                      { label: "Chương mới", val: previewData.totals.chapters.create, sub: `gán ${previewData.totals.chapters.assign} buổi`, cls: "text-slate-700 bg-slate-50 border-slate-200 dark:bg-slate-800 dark:text-slate-200 dark:border-slate-700" },
                    ].map((card) => (
                      <div key={card.label} className={`rounded-2xl border p-3 ${card.cls}`}>
                        <div className="text-[11px] font-bold opacity-85">{card.label}</div>
                        <div className="mt-0.5 text-xl font-black">+{card.val}</div>
                        <div className="text-[10px] opacity-75">{card.sub}</div>
                      </div>
                    ))}
                  </div>

                  {/* Estimated Email & Notification Banner */}
                  {previewData.estimatedNotifications?.publishedQuizzes > 0 && (
                    <div className="rounded-2xl border border-emerald-200 bg-emerald-50/70 dark:border-emerald-800 dark:bg-emerald-950/30 p-3.5 text-xs text-emerald-900 dark:text-emerald-200 flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <strong>Công bố {previewData.estimatedNotifications.publishedQuizzes} Quiz:</strong>{" "}
                        {previewData.estimatedNotifications.willNotifyStudents
                          ? `Sẽ gửi thông báo & email tới ${previewData.estimatedNotifications.studentCount} học viên`
                          : "Không gửi email học viên"}{" "}
                        ·{" "}
                        {previewData.estimatedNotifications.willNotifyTeachers
                          ? `Gửi xác nhận tới ${previewData.estimatedNotifications.teacherCount} giảng viên`
                          : "Không gửi email giảng viên"}
                      </div>
                    </div>
                  )}

                  {/* Per-session Preview Table */}
                  <div className="overflow-x-auto rounded-2xl border border-slate-200 dark:border-slate-800">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 dark:bg-slate-800/80 text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                        <tr>
                          <th className="px-3.5 py-2.5">Buổi đích</th>
                          <th className="px-2.5 py-2.5">Quiz (Trạng thái · Lượt · Lịch đóng)</th>
                          <th className="px-2.5 py-2.5 text-center">Slide</th>
                          <th className="px-2.5 py-2.5 text-center">Từ vựng</th>
                          <th className="px-2.5 py-2.5 text-center">Công thức</th>
                          <th className="px-2.5 py-2.5">Chương gán</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                        {previewData.sessions.map((s) => (
                          <tr key={s.targetSessionId} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 align-top">
                            <td className="px-3.5 py-2 font-bold text-[#102f63] dark:text-white">{s.targetSessionTitle}</td>
                            <td className="px-2.5 py-2">
                              {s.quizzes.items?.length > 0 ? (
                                <div className="space-y-1">
                                  {s.quizzes.items.map((qi, idx) => (
                                    <div key={idx} className="text-[11px]">
                                      <span className="font-bold text-violet-700 dark:text-violet-300">{qi.title}</span>
                                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                                        {qi.status} · {qi.attemptLimit} lượt · {qi.durationMinutes}p · Hạn: {qi.dueDate || qi.availableUntil ? formatShortDate(qi.dueDate || qi.availableUntil) : "Không đặt"}
                                      </div>
                                    </div>
                                  ))}
                                </div>
                              ) : (
                                <span className="text-slate-400">—</span>
                              )}
                            </td>
                            <td className="px-2.5 py-2 text-center font-semibold">{s.files.create > 0 ? `+${s.files.create}` : "—"}</td>
                            <td className="px-2.5 py-2 text-center font-semibold">{s.vocabularies.create > 0 ? `+${s.vocabularies.create}` : "—"}</td>
                            <td className="px-2.5 py-2 text-center font-semibold">{s.formulas.create > 0 ? `+${s.formulas.create}` : "—"}</td>
                            <td className="px-2.5 py-2 text-[11px] text-slate-500 dark:text-slate-400">{s.chapterTitle || "Giữ nguyên"}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </>
              ) : null}
            </div>
          )}
        </div>

        {/* Footer Controls */}
        {modalTab === "wizard" && !executeResult && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/80 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
            <div className="text-xs text-slate-500 dark:text-slate-400">
              {step === 1 && blueprint && (
                <span>
                  Lớp nguồn <strong className="text-slate-700 dark:text-slate-200">{blueprint.sourceClass.title}</strong> ({blueprint.sourceSessions.length} buổi) → Lớp đích ({blueprint.targetSessions.length} buổi)
                </span>
              )}
              {step === 2 && (
                <span>
                  Đã ghép <strong className="text-[#102f63] dark:text-white">{mappedRowsCount}/{rowMappings.length}</strong> buổi học đích
                </span>
              )}
              {step === 3 && previewData && (
                <span>
                  Chế độ: <strong>{conflictPolicy === "append_skip_duplicates" ? "Bổ sung & bỏ qua trùng" : conflictPolicy === "append_all" ? "Bổ sung tất cả" : "Thay thế loại đã chọn"}</strong> · Quiz: <strong>{quizConfig.statusMode.toUpperCase()}</strong>{quizConfig.attemptLimit ? ` (${quizConfig.attemptLimit} lượt)` : ""}
                </span>
              )}
            </div>

            <div className="flex items-center gap-2">
              {step > 1 && (
                <button
                  type="button"
                  onClick={() => setStep((s) => Math.max(1, s - 1))}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                >
                  <ArrowLeft className="h-3.5 w-3.5" /> Quay lại
                </button>
              )}

              {step === 1 && (
                <button
                  type="button"
                  disabled={!selectedSourceClassId || blueprintLoading || !blueprint}
                  onClick={() => setStep(2)}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-50"
                >
                  {blueprintLoading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : null}
                  Tiếp tục: Ghép buổi <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}

              {step === 2 && (
                <button
                  type="button"
                  disabled={mappedRowsCount === 0}
                  onClick={handleGoToPreview}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-indigo-600 px-5 py-2 text-xs font-bold text-white shadow-sm hover:brightness-105 disabled:opacity-50"
                >
                  <Sparkles className="h-3.5 w-3.5" /> Xem trước & Kiểm tra <ArrowRight className="h-3.5 w-3.5" />
                </button>
              )}

              {step === 3 && (
                <button
                  type="button"
                  disabled={previewLoading || executing || !previewData?.canExecute}
                  onClick={handleExecute}
                  className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 py-2 text-xs font-bold text-white shadow-md hover:brightness-105 disabled:opacity-50"
                >
                  {executing ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
                  {executing ? "Đang sao chép học liệu..." : "Xác nhận nhập học liệu"}
                </button>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
