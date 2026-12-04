import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import {
  CheckCircle2,
  Copy,
  Loader2,
  Plus,
  Sparkles,
  X,
} from "lucide-react";
import {
  executeClassContentReuse,
  fetchClassContentReuseBlueprint,
  fetchClassContentReuseSources,
} from "../../../api/lmsClient";
import SourceSessionResourcePicker from "./SourceSessionResourcePicker";
import {
  LAST_SOURCE_CLASS_STORAGE_KEY,
  RESOURCE_PRESETS,
  buildReusePayload,
  createDefaultResourceFlags,
  createSourceResourceState,
} from "./contentReuseUtils";

/**
 * Single-session Slide-over Drawer: lets Admin / authorized teacher import
 * quizzes, slides, vocabularies, formulas, assignments, theory, or videos
 * from 1..N source sessions of any old class directly into THIS session.
 */
export default function SessionContentReuseDrawer({
  classId,
  sessionId,
  sessionTitle,
  onClose,
  onImported,
}) {
  const [sourcesLoading, setSourcesLoading] = useState(true);
  const [sourceClasses, setSourceClasses] = useState([]);
  const [selectedSourceClassId, setSelectedSourceClassId] = useState("");

  const [blueprintLoading, setBlueprintLoading] = useState(false);
  const [blueprint, setBlueprint] = useState(null);

  // Selected 1..N source sessions & their granular resource configs
  const [selectedSources, setSelectedSources] = useState([]);
  const [quizStatusMode, setQuizStatusMode] = useState("draft");
  const [quizDateMode, setQuizDateMode] = useState("clear");
  const [conflictPolicy, setConflictPolicy] = useState("append_skip_duplicates");
  const [submitting, setSubmitting] = useState(false);

  const loadSourceClasses = useCallback(async () => {
    setSourcesLoading(true);
    try {
      const res = await fetchClassContentReuseSources(classId);
      const list = Array.isArray(res?.data?.sources) ? res.data.sources : [];
      setSourceClasses(list);
      const savedId = typeof window !== "undefined" ? window.sessionStorage?.getItem(LAST_SOURCE_CLASS_STORAGE_KEY) : null;
      const pick = list.find((s) => String(s.id) === String(savedId))
        || list.find((s) => !s.isSameClass && (s.counts.quizzes + s.counts.vocabularies + s.counts.files) > 0)
        || list.find((s) => !s.isSameClass)
        || list[0];
      if (pick) setSelectedSourceClassId(String(pick.id));
    } catch (err) {
      toast.error(err?.message || "Không thể tải danh sách lớp cũ.");
    } finally {
      setSourcesLoading(false);
    }
  }, [classId]);

  useEffect(() => {
    loadSourceClasses();
  }, [loadSourceClasses]);

  useEffect(() => {
    if (!selectedSourceClassId) return;
    let cancelled = false;
    setBlueprintLoading(true);
    fetchClassContentReuseBlueprint(classId, selectedSourceClassId)
      .then((res) => {
        if (cancelled) return;
        const bp = res?.data || null;
        setBlueprint(bp);
        if (typeof window !== "undefined") {
          window.sessionStorage?.setItem(LAST_SOURCE_CLASS_STORAGE_KEY, String(selectedSourceClassId));
        }
        // Auto-select suggested source session(s) for THIS target sessionId!
        const suggestion = (bp?.suggestedMappings || []).find(
          (m) => Number(m.targetSessionId) === Number(sessionId),
        );
        const suggestedIds = (suggestion?.sourceSessionIds || []).filter((id) => Number(id) !== Number(sessionId));
        const defaultFlags = createDefaultResourceFlags();
        setSelectedSources(
          suggestedIds.map((sid) => ({
            sourceSessionId: Number(sid),
            resources: createSourceResourceState(defaultFlags),
          })),
        );
      })
      .catch((err) => {
        if (!cancelled) {
          toast.error(err?.message || "Không thể tải buổi học của lớp cũ.");
          setBlueprint(null);
        }
      })
      .finally(() => {
        if (!cancelled) setBlueprintLoading(false);
      });
    return () => { cancelled = true; };
  }, [classId, sessionId, selectedSourceClassId]);

  const sourceSessionMap = useMemo(() => {
    const m = new Map();
    for (const s of blueprint?.sourceSessions || []) m.set(Number(s.id), s);
    return m;
  }, [blueprint]);

  const addSourceSession = (sid) => {
    const id = Number(sid);
    if (!id || id === Number(sessionId)) return;
    if (selectedSources.some((s) => s.sourceSessionId === id)) return;
    setSelectedSources((prev) => [
      ...prev,
      { sourceSessionId: id, resources: createSourceResourceState(createDefaultResourceFlags()) },
    ]);
  };

  const removeSourceSession = (sid) => {
    setSelectedSources((prev) => prev.filter((s) => s.sourceSessionId !== sid));
  };

  const applyPresetToAllSelected = (flags) => {
    setSelectedSources((prev) => prev.map((s) => ({
      ...s,
      resources: createSourceResourceState(flags),
    })));
  };

  const handleImport = async () => {
    const payload = buildReusePayload({
      sourceClassId: selectedSourceClassId,
      mode: "single_session",
      conflictPolicy,
      syncChapters: false,
      quizStatusMode,
      quizDateMode,
      rowMappings: [
        {
          targetSessionId: Number(sessionId),
          sources: selectedSources,
        },
      ],
    });
    if (payload.mappings.length === 0) {
      toast.error("Vui lòng chọn ít nhất 1 buổi nguồn và bật ít nhất 1 loại học liệu.");
      return;
    }

    setSubmitting(true);
    try {
      const res = await executeClassContentReuse(classId, payload);
      const sum = res?.data?.summary || {};
      const parts = [];
      if (sum.quizzes?.create) parts.push(`${sum.quizzes.create} Quiz`);
      if (sum.files?.create) parts.push(`${sum.files.create} Slide/File`);
      if (sum.vocabularies?.create) parts.push(`${sum.vocabularies.create} Từ vựng`);
      if (sum.formulas?.create) parts.push(`${sum.formulas.create} Công thức`);
      if (sum.assignments?.create) parts.push(`${sum.assignments.create} Bài tập`);
      if (sum.theory?.create || sum.theory?.update) parts.push("Lý thuyết");
      toast.success(
        parts.length > 0
          ? `Đã nhập vào buổi này: ${parts.join(", ")}!`
          : "Hoàn tất (các mục đã tồn tại đều được giữ nguyên).",
      );
      if (typeof onImported === "function") await onImported();
      onClose();
    } catch (err) {
      toast.error(err?.message || "Không thể nhập học liệu vào buổi học này.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/55 backdrop-blur-xs">
      <div className="flex h-full w-full max-w-2xl flex-col bg-white shadow-2xl dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800">
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 bg-gradient-to-r from-[#102f63] to-indigo-700 px-5 py-4 text-white dark:border-slate-800">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15">
              <Copy className="h-4 w-4" />
            </span>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-black truncate">Lấy học liệu từ lớp cũ vào buổi này</h2>
              <p className="text-xs text-blue-100 truncate">Đích: {sessionTitle}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl bg-white/10 p-2 text-white hover:bg-white/20"
            aria-label="Đóng"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-4">
          {/* 1. Pick Source Class */}
          <div className="space-y-1.5">
            <label className="text-xs font-extrabold text-[#102f63] dark:text-white">
              1. Chọn lớp nguồn
            </label>
            {sourcesLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-2">
                <Loader2 className="h-4 w-4 animate-spin" /> Đang tải danh sách lớp...
              </div>
            ) : (
              <select
                value={selectedSourceClassId}
                onChange={(e) => setSelectedSourceClassId(e.target.value)}
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3.5 py-2.5 text-xs font-bold text-slate-800 dark:text-slate-100"
              >
                {sourceClasses.map((src) => (
                  <option key={src.id} value={src.id}>
                    {src.title} ({src.counts.sessions} buổi · {src.counts.quizzes}Q · {src.counts.files}F · {src.counts.vocabularies}V · {src.counts.formulas}CT)
                  </option>
                ))}
              </select>
            )}
          </div>

          {/* 2. Pick 1..N Source Sessions */}
          <div className="space-y-2">
            <label className="text-xs font-extrabold text-[#102f63] dark:text-white">
              2. Chọn 1 hoặc nhiều buổi nguồn muốn lấy học liệu
            </label>
            {blueprintLoading ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 py-3">
                <Loader2 className="h-4 w-4 animate-spin" /> Đang tải danh sách buổi học...
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <select
                  value=""
                  onChange={(e) => {
                    if (e.target.value) addSourceSession(e.target.value);
                  }}
                  className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 px-3.5 py-2.5 text-xs font-semibold text-slate-800 dark:text-slate-100"
                >
                  <option value="">
                    {selectedSources.length === 0
                      ? "+ Chọn buổi từ lớp cũ..."
                      : "+ Chọn thêm buổi nguồn khác để gộp vào buổi này..."}
                  </option>
                  {(blueprint?.sourceSessions || []).map((s) => (
                    <option
                      key={s.id}
                      value={s.id}
                      disabled={selectedSources.some((x) => x.sourceSessionId === s.id) || Number(s.id) === Number(sessionId)}
                    >
                      #{s.order} {s.title} — {s.counts.quizzes} Quiz · {s.counts.files} Slide · {s.counts.vocabularies} Từ · {s.counts.formulas} CT
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Quick presets when at least 1 source is picked */}
            {selectedSources.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="text-[11px] font-bold text-slate-500">Chọn nhanh:</span>
                {RESOURCE_PRESETS.map((preset) => (
                  <button
                    key={preset.id}
                    type="button"
                    onClick={() => applyPresetToAllSelected(preset.flags)}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[11px] font-bold text-slate-700 hover:border-blue-400 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
                  >
                    {preset.label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* 3. Granular Picker per selected source session */}
          {selectedSources.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-slate-700 p-6 text-center text-xs text-slate-500 space-y-1">
              <Sparkles className="h-5 w-5 mx-auto text-blue-500" />
              <p className="font-bold text-slate-700 dark:text-slate-200">Chọn buổi nguồn phía trên để tick chọn từng Quiz, Slide, Từ vựng, Công thức</p>
              <p className="text-[11px]">Bạn có thể chọn gộp nhiều buổi cũ vào buổi này, hoặc chỉ lấy đúng 1 quiz / 1 slide cần dùng.</p>
            </div>
          ) : (
            <div className="space-y-3">
              {selectedSources.map((src) => {
                const srcObj = sourceSessionMap.get(src.sourceSessionId);
                return (
                  <div key={src.sourceSessionId} className="rounded-2xl border border-blue-200/80 dark:border-blue-900/60 bg-white dark:bg-slate-800/40 p-3 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="text-xs font-black text-[#102f63] dark:text-sky-200 truncate">
                        Nguồn #{srcObj?.order}: {srcObj?.title}
                      </div>
                      <button
                        type="button"
                        onClick={() => removeSourceSession(src.sourceSessionId)}
                        className="rounded-lg p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600 dark:hover:bg-rose-950/50"
                        title="Bỏ buổi nguồn này"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    <SourceSessionResourcePicker
                      sourceSession={srcObj}
                      resources={src.resources}
                      onChangeResources={(nextRes) => {
                        setSelectedSources((prev) => prev.map((item) => (
                          item.sourceSessionId === src.sourceSessionId
                            ? { ...item, resources: nextRes }
                            : item
                        )));
                      }}
                      compact
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* 4. Compact Options */}
          <div className="grid sm:grid-cols-3 gap-2.5 rounded-2xl border border-slate-200/80 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3.5 text-xs">
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Trạng thái Quiz</label>
              <select
                value={quizStatusMode}
                onChange={(e) => setQuizStatusMode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="draft">Nháp (DRAFT)</option>
                <option value="keep">Giữ nguyên</option>
                <option value="published">Công bố ngay</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Hạn nộp</label>
              <select
                value={quizDateMode}
                onChange={(e) => setQuizDateMode(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="clear">Xóa hạn cũ</option>
                <option value="shift_by_session">Dịch theo buổi này</option>
                <option value="keep">Giữ nguyên</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-600 dark:text-slate-300 mb-1">Khi bị trùng</label>
              <select
                value={conflictPolicy}
                onChange={(e) => setConflictPolicy(e.target.value)}
                className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold"
              >
                <option value="append_skip_duplicates">Bỏ qua mục trùng</option>
                <option value="append_all">Thêm tất cả</option>
                <option value="replace_selected_types">Thay thế loại chọn</option>
              </select>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/90 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Hủy
          </button>
          <button
            type="button"
            disabled={submitting || selectedSources.length === 0}
            onClick={handleImport}
            className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 py-2 text-xs font-bold text-white shadow-md hover:brightness-105 disabled:opacity-50"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
            {submitting ? "Đang nhập học liệu..." : "Nhập vào buổi này"}
          </button>
        </div>
      </div>
    </div>
  );
}
