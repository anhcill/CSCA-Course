import { useMemo, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import { quizManagementPath } from "../../utils/quizManagement";
import {
  BookOpen,
  ExternalLink,
  Check,
  CheckSquare,
  ClipboardList,
  FileText,
  FunctionSquare,
  Languages,
  Search,
  SlidersHorizontal,
  Square,
  Video,
} from "lucide-react";
import {
  RESOURCE_META,
  formatFileSize,
  getSelectedCountForResource,
  getTotalAvailableForResource,
} from "./contentReuseUtils";

const ICONS = {
  quizzes: ClipboardList,
  files: FileText,
  vocabularies: Languages,
  formulas: FunctionSquare,
  assignments: ClipboardList,
  theory: BookOpen,
  videos: Video,
};

/**
 * Granular per-item selector for ONE source session.
 * Supports toggling entire resource types, picking individual quizzes/files/assignments/formulas/videos,
 * and filtering vocabularies by topic chips OR individual words.
 */
export default function SourceSessionResourcePicker({
  sourceSession,
  sourceClassId,
  reuseId,
  resources,
  onChangeResources,
  quizOverrides = {},
  onChangeQuizOverride = null,
  globalQuizStatusMode = "draft",
  compact = false,
}) {
  const { pathname } = useLocation();
  const sourcePath = (quizId) => quizManagementPath(pathname, { classId: sourceClassId, quizId, source: true, reuseId });
  const [vocabSearch, setVocabSearch] = useState("");
  const [showIndividualVocabs, setShowIndividualVocabs] = useState(false);
  const [editingQuizIds, setEditingQuizIds] = useState({});

  const availableTabs = useMemo(() => {
    if (!sourceSession) return [];
    return RESOURCE_META.filter((m) => getTotalAvailableForResource(sourceSession, m.key) > 0);
  }, [sourceSession]);

  const [activeTab, setActiveTab] = useState(() => availableTabs[0]?.key || "quizzes");
  const resolvedTab = availableTabs.some((t) => t.key === activeTab)
    ? activeTab
    : (availableTabs[0]?.key || "quizzes");

  if (!sourceSession) return null;

  const updateKey = (key, updater) => {
    const prev = resources?.[key] || { enabled: false, itemIds: null, topics: null };
    const next = typeof updater === "function" ? updater(prev) : updater;
    onChangeResources({
      ...resources,
      [key]: next,
    });
  };

  const toggleWholeType = (key) => {
    updateKey(key, (prev) => ({
      ...prev,
      enabled: !prev.enabled,
    }));
  };

  const toggleItemInList = (key, allIds, targetId) => {
    updateKey(key, (prev) => {
      const currentSelected = !prev.enabled
        ? []
        : (Array.isArray(prev.itemIds) ? prev.itemIds : allIds);
      const exists = currentSelected.includes(targetId);
      const nextSelected = exists
        ? currentSelected.filter((id) => id !== targetId)
        : [...currentSelected, targetId];

      if (nextSelected.length === 0) {
        return { enabled: false, itemIds: null, topics: null };
      }
      const isAll = nextSelected.length === allIds.length && allIds.every((id) => nextSelected.includes(id));
      return {
        enabled: true,
        itemIds: isAll ? null : nextSelected,
        topics: null,
      };
    });
  };

  const selectAllInList = (key) => {
    updateKey(key, { enabled: true, itemIds: null, topics: null });
  };

  const clearAllInList = (key) => {
    updateKey(key, { enabled: false, itemIds: null, topics: null });
  };

  const toggleVocabTopic = (topicName) => {
    const allTopics = (sourceSession.items?.vocabularies?.topics || []).map((t) => t.topic);
    updateKey("vocabularies", (prev) => {
      const currentTopics = !prev.enabled
        ? []
        : (Array.isArray(prev.topics) && prev.topics.length > 0 ? prev.topics : allTopics);
      const exists = currentTopics.includes(topicName);
      const nextTopics = exists
        ? currentTopics.filter((t) => t !== topicName)
        : [...currentTopics, topicName];

      if (nextTopics.length === 0) {
        return { enabled: false, itemIds: null, topics: null };
      }
      const isAll = nextTopics.length === allTopics.length;
      return {
        enabled: true,
        itemIds: null,
        topics: isAll ? null : nextTopics,
      };
    });
  };

  if (availableTabs.length === 0) {
    return (
      <div className="rounded-xl border border-dashed border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs text-slate-400">
        Buổi nguồn này hiện chưa có học liệu nào (Quiz, Slide, Từ vựng, Công thức...).
      </div>
    );
  }

  const items = sourceSession.items || {};
  const activeCfg = resources?.[resolvedTab] || { enabled: false, itemIds: null, topics: null };

  return (
    <div className={`rounded-2xl border border-slate-200/80 dark:border-slate-700/80 bg-slate-50/70 dark:bg-slate-900/70 ${compact ? "p-2.5" : "p-3.5"} space-y-3`}>
      {/* Type tabs + quick toggle */}
      <div className="flex flex-wrap items-center gap-1.5">
        {availableTabs.map((meta) => {
          const Icon = ICONS[meta.key] || FileText;
          const total = getTotalAvailableForResource(sourceSession, meta.key);
          const cfg = resources?.[meta.key] || { enabled: false };
          const selected = getSelectedCountForResource(sourceSession, meta.key, cfg);
          const isCurrent = resolvedTab === meta.key;

          return (
            <div
              key={meta.key}
              className={`inline-flex items-center rounded-xl border text-xs font-bold transition ${
                isCurrent
                  ? "border-[#102f63] bg-white text-[#102f63] shadow-2xs dark:border-blue-500 dark:bg-slate-800 dark:text-white"
                  : cfg.enabled
                    ? meta.activeClass
                    : "border-slate-200 bg-white/70 text-slate-500 dark:border-slate-700 dark:bg-slate-800/50 dark:text-slate-400"
              }`}
            >
              <button
                type="button"
                onClick={() => toggleWholeType(meta.key)}
                title={cfg.enabled ? `Bỏ chọn ${meta.label}` : `Chọn ${meta.label}`}
                className="pl-2 pr-1 py-1.5 flex items-center"
              >
                {cfg.enabled ? (
                  <CheckSquare className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-400" />
                ) : (
                  <Square className="h-3.5 w-3.5 text-slate-400" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setActiveTab(meta.key)}
                className="pr-2.5 pl-0.5 py-1.5 inline-flex items-center gap-1.5"
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{meta.shortLabel}</span>
                <span className="rounded-md bg-black/5 dark:bg-white/10 px-1.5 py-0.5 text-[10px]">
                  {selected}/{total}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Granular item list for active tab */}
      <div className="rounded-xl border border-slate-200/80 dark:border-slate-700/70 bg-white dark:bg-slate-800/70 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-700/70">
          <span className="text-xs font-extrabold text-[#102f63] dark:text-slate-100">
            {RESOURCE_META.find((m) => m.key === resolvedTab)?.label} trong buổi nguồn
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => selectAllInList(resolvedTab)}
              className="text-[11px] font-bold text-blue-600 hover:underline dark:text-sky-400"
            >
              Chọn tất cả
            </button>
            <span className="text-slate-300">·</span>
            <button
              type="button"
              onClick={() => clearAllInList(resolvedTab)}
              className="text-[11px] font-bold text-slate-500 hover:text-rose-600 dark:text-slate-400"
            >
              Bỏ chọn
            </button>
          </div>
        </div>

        {/* QUIZZES */}
        {resolvedTab === "quizzes" && (
          <div className="space-y-1.5 max-h-72 overflow-y-auto pr-1">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 text-xs">
              <span className="text-slate-600 dark:text-slate-300">Mở đề để xem toàn bộ câu hỏi và lời giải. Chỉnh riêng chỉ áp dụng cho bản sao.</span>
              <Link target="_blank" rel="noopener noreferrer" to={sourcePath()}
                className="inline-flex items-center gap-1 font-bold text-sky-700 hover:underline dark:text-sky-300">
                Bài tập của lớp nguồn <ExternalLink size={13} />
              </Link>
            </div>
            {(items.quizzes || []).map((q) => {
              const allIds = items.quizzes.map((x) => x.id);
              const checked = activeCfg.enabled && (activeCfg.itemIds === null || activeCfg.itemIds.includes(q.id));
              const ov = quizOverrides?.[String(q.id)] || {};
              const hasOverride = Object.values(ov).some((v) => v !== "" && v !== null && v !== undefined);
              const isEditingThis = Boolean(editingQuizIds[q.id]);
              const effectiveStatusMode = ov.status || globalQuizStatusMode || "draft";
              const effectiveStatus = effectiveStatusMode === "published"
                ? "PUBLISHED"
                : effectiveStatusMode === "draft"
                  ? "DRAFT"
                  : String(q.status || "DRAFT").toUpperCase();
              const hasOwnScheduleWhileDraft = effectiveStatus === "DRAFT" && Boolean(ov.availableFrom || ov.availableUntil);

              return (
                <div
                  key={q.id}
                  className={`rounded-xl border p-2 transition text-xs ${
                    checked
                      ? "border-violet-200 bg-violet-50/50 dark:border-violet-800/70 dark:bg-violet-950/30"
                      : "border-slate-100 hover:bg-slate-50 dark:border-slate-700/50 dark:hover:bg-slate-800"
                  }`}
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="flex w-full items-start gap-2.5">
                      <input
                        type="checkbox"
                        aria-label={"Chọn sao chép " + q.title}
                        checked={checked}
                        onChange={() => toggleItemInList("quizzes", allIds, q.id)}
                        className="mt-0.5 rounded border-slate-300 text-violet-600 focus:ring-violet-500"
                      />
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-slate-800 dark:text-slate-100 flex flex-wrap items-center gap-1.5">
                          <Link to={sourcePath(q.revisionId || q.id)}
                            target="_blank" rel="noopener noreferrer"
                            className="break-words hover:text-violet-600 hover:underline dark:hover:text-violet-300">
                            {ov.title || q.title}
                          </Link>
                          {q.revisionId && <span className="rounded-md bg-emerald-100 px-2 py-1 text-[11px] font-bold text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300">
                            {checked ? "Sẽ dùng bản sửa" : "Bản sửa"} #{q.revisionId} · Giữ nguyên đề gốc #{q.id}
                          </span>}
                          {checked && (
                            <span
                              className={`rounded-md px-1.5 py-0.5 text-[9.5px] font-bold ${
                                effectiveStatus === "PUBLISHED"
                                  ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/70 dark:text-emerald-300"
                                  : "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300"
                              }`}
                            >
                              {effectiveStatus === "PUBLISHED" ? "Sẽ công bố" : "Nháp (HV chưa thấy)"}
                            </span>
                          )}
                          {hasOverride && (
                            <span className="rounded-md bg-violet-600 px-1.5 py-0.5 text-[9.5px] font-bold text-white">
                              Đã tùy chỉnh riêng
                            </span>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                          <span>{q.questionCount} câu</span>
                          <span>· {ov.durationMinutes || q.durationMinutes || 0} phút</span>
                          <span>· Tối đa {ov.attemptLimit || q.attemptLimit || 1} lượt</span>
                          <span>· Đạt {q.passingScore || 0}%</span>
                          <span>· {q.activityScope === "session" ? "Tại lớp" : "BTVN"}</span>
                          {q.hasPaperFile && <span className="text-sky-600 dark:text-sky-400">· Đề PDF</span>}
                          {q.hasSolutionFile && <span className="text-emerald-600 dark:text-emerald-400">· Lời giải</span>}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pl-6">
                    <Link target="_blank" rel="noopener noreferrer"
                      to={sourcePath(q.revisionId || q.id)}
                      aria-label={"Xem và sửa câu hỏi đề gốc " + q.title}
                      className="inline-flex items-center gap-1 rounded-lg bg-violet-100 px-2 py-1 text-xs font-bold text-violet-800 hover:bg-violet-200 dark:bg-violet-900 dark:text-violet-100">
                      Xem tổng quan đề <ExternalLink size={12} />
                    </Link>
                    {checked && typeof onChangeQuizOverride === "function" && (
                      <button
                        type="button"
                        onClick={() => setEditingQuizIds((prev) => ({ ...prev, [q.id]: !prev[q.id] }))}
                        className={`shrink-0 inline-flex items-center gap-1 rounded-lg border px-2 py-1 text-[10.5px] font-bold transition ${
                          isEditingThis || hasOverride
                            ? "border-violet-400 bg-violet-100 text-violet-800 dark:border-violet-700 dark:bg-violet-900/60 dark:text-violet-200"
                            : "border-slate-200 bg-white text-slate-600 hover:border-violet-300 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300"
                        }`}
                      >
                        <SlidersHorizontal className="h-3 w-3" />
                        <span>{isEditingThis ? "Đóng" : "Chỉnh riêng"}</span>
                      </button>
                    )}
                    </div>
                  </div>

                  {checked && isEditingThis && typeof onChangeQuizOverride === "function" && (
                    <div className="mt-2.5 pt-2.5 border-t border-violet-200/70 dark:border-violet-800/60 grid sm:grid-cols-2 gap-2 text-[11px]">
                      <div>
                        <label className="block font-bold text-slate-600 dark:text-slate-300 mb-0.5">
                          Đổi tiêu đề Quiz mới (để trống = giữ nguyên)
                        </label>
                        <input
                          type="text"
                          value={ov.title || ""}
                          onChange={(e) => onChangeQuizOverride(q.id, { ...ov, title: e.target.value })}
                          placeholder={q.title}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-600 dark:text-slate-300 mb-0.5">Trạng thái riêng</label>
                        <select
                          value={ov.status || ""}
                          onChange={(e) => onChangeQuizOverride(q.id, { ...ov, status: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                        >
                          <option value="">
                            Theo cấu hình chung ({globalQuizStatusMode === "published" ? "Công bố ngay" : globalQuizStatusMode === "keep" ? "Giữ nguyên" : "Nháp"})
                          </option>
                          <option value="published">Công bố ngay (PUBLISHED)</option>
                          <option value="draft">Lưu Nháp (DRAFT)</option>
                        </select>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-600 dark:text-slate-300 mb-0.5">Số lượt làm riêng</label>
                        <select
                          value={ov.attemptLimit || ""}
                          onChange={(e) => onChangeQuizOverride(q.id, { ...ov, attemptLimit: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                        >
                          <option value="">Theo cấu hình chung</option>
                          {[1, 2, 3, 4, 5].map((n) => <option key={n} value={String(n)}>Tối đa {n} lượt</option>)}
                        </select>
                      </div>
                      <div>
                        <label className="block font-bold text-slate-600 dark:text-slate-300 mb-0.5">Thời lượng riêng (phút)</label>
                        <input
                          type="number"
                          min={1}
                          max={600}
                          value={ov.durationMinutes || ""}
                          onChange={(e) => onChangeQuizOverride(q.id, { ...ov, durationMinutes: e.target.value })}
                          placeholder={`Mặc định (${q.durationMinutes}p)`}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-600 dark:text-slate-300 mb-0.5">Giờ mở riêng</label>
                        <input
                          type="datetime-local"
                          value={ov.availableFrom || ""}
                          onChange={(e) => onChangeQuizOverride(q.id, { ...ov, availableFrom: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                        />
                      </div>
                      <div>
                        <label className="block font-bold text-slate-600 dark:text-slate-300 mb-0.5">Giờ đóng / Hạn nộp riêng</label>
                        <input
                          type="datetime-local"
                          value={ov.availableUntil || ""}
                          onChange={(e) => onChangeQuizOverride(q.id, { ...ov, availableUntil: e.target.value })}
                          className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs"
                        />
                      </div>
                      {hasOwnScheduleWhileDraft && (
                        <div className="sm:col-span-2 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-300/80 bg-amber-50/90 dark:border-amber-800 dark:bg-amber-950/40 px-2.5 py-1.5 text-[11px] text-amber-800 dark:text-amber-200">
                          <span>Quiz này đã đặt lịch mở/đóng nhưng đang ở trạng thái <strong>Nháp (DRAFT)</strong> — học viên sẽ chưa thấy.</span>
                          <button
                            type="button"
                            onClick={() => onChangeQuizOverride(q.id, { ...ov, status: "published" })}
                            className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10.5px] font-bold text-white hover:bg-emerald-500"
                          >
                            Bật Công bố ngay
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* FILES / SLIDES */}
        {resolvedTab === "files" && (
          <div className="space-y-1.5 max-h-56 overflow-y-auto pr-1">
            {(items.files || []).map((f) => {
              const allIds = items.files.map((x) => x.fileId);
              const checked = activeCfg.enabled && (activeCfg.itemIds === null || activeCfg.itemIds.includes(f.fileId));
              return (
                <label
                  key={f.fileId}
                  className={`flex items-center gap-2.5 rounded-xl border p-2 cursor-pointer transition text-xs ${
                    checked
                      ? "border-sky-200 bg-sky-50/50 dark:border-sky-800/70 dark:bg-sky-950/30"
                      : "border-slate-100 hover:bg-slate-50 dark:border-slate-700/50 dark:hover:bg-slate-800"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleItemInList("files", allIds, f.fileId)}
                    className="rounded border-slate-300 text-sky-600 focus:ring-sky-500"
                  />
                  <FileText className="h-4 w-4 shrink-0 text-sky-600 dark:text-sky-400" />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-800 dark:text-slate-100 truncate">{f.name}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {formatFileSize(f.sizeBytes)} · Gắn liên kết tái sử dụng (không nhân bản dung lượng)
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}

        {/* VOCABULARIES (By Topic OR Individual Words) */}
        {resolvedTab === "vocabularies" && (
          <div className="space-y-2.5">
            {(items.vocabularies?.topics || []).length > 0 && (
              <div>
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mb-1.5">
                  Chọn nhanh theo chủ đề từ vựng:
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {items.vocabularies.topics.map((tp) => {
                    const isTopicSelected = activeCfg.enabled
                      && activeCfg.itemIds === null
                      && (activeCfg.topics === null || activeCfg.topics.includes(tp.topic));
                    return (
                      <button
                        key={tp.topic}
                        type="button"
                        onClick={() => toggleVocabTopic(tp.topic)}
                        className={`inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-bold transition ${
                          isTopicSelected
                            ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-200"
                            : "border-slate-200 bg-white text-slate-500 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400"
                        }`}
                      >
                        {isTopicSelected && <Check className="h-3 w-3" />}
                        <span>{tp.topic}</span>
                        <span className="opacity-70">({tp.count})</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setShowIndividualVocabs((v) => !v)}
                className="text-[11px] font-bold text-blue-600 hover:underline dark:text-sky-400"
              >
                {showIndividualVocabs
                  ? "Ẩn danh sách từng từ"
                  : `Xem / chọn lẻ từng từ (${items.vocabularies?.total || 0} từ)`}
              </button>
            </div>

            {showIndividualVocabs && (
              <div className="space-y-2">
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-2.5" />
                  <input
                    type="text"
                    value={vocabSearch}
                    onChange={(e) => setVocabSearch(e.target.value)}
                    placeholder="Tìm từ vựng / nghĩa..."
                    className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 pl-8 pr-3 py-1.5 text-xs"
                  />
                </div>
                <div className="grid sm:grid-cols-2 gap-1.5 max-h-48 overflow-y-auto pr-1">
                  {(items.vocabularies?.items || [])
                    .filter((v) => {
                      const q = vocabSearch.trim().toLowerCase();
                      if (!q) return true;
                      return (
                        v.term.toLowerCase().includes(q)
                        || v.meaning.toLowerCase().includes(q)
                        || (v.pinyin || "").toLowerCase().includes(q)
                      );
                    })
                    .map((v) => {
                      const allIds = items.vocabularies.items.map((x) => x.id);
                      const checked = activeCfg.enabled && (
                        Array.isArray(activeCfg.itemIds)
                          ? activeCfg.itemIds.includes(v.id)
                          : (activeCfg.topics === null || activeCfg.topics.includes(v.topic))
                      );
                      return (
                        <label
                          key={v.id}
                          className={`flex items-start gap-2 rounded-lg border p-1.5 cursor-pointer text-[11px] ${
                            checked
                              ? "border-emerald-200 bg-emerald-50/50 dark:border-emerald-800/70 dark:bg-emerald-950/30"
                              : "border-slate-100 dark:border-slate-700/50"
                          }`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            onChange={() => toggleItemInList("vocabularies", allIds, v.id)}
                            className="mt-0.5 rounded border-slate-300 text-emerald-600"
                          />
                          <div className="min-w-0">
                            <span className="font-bold text-slate-800 dark:text-slate-100">{v.term}</span>
                            {v.pinyin && <span className="ml-1 text-slate-400">({v.pinyin})</span>}
                            <div className="text-slate-600 dark:text-slate-300 truncate">{v.meaning}</div>
                          </div>
                        </label>
                      );
                    })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* FORMULAS */}
        {resolvedTab === "formulas" && (
          <div className="grid sm:grid-cols-2 gap-1.5 max-h-56 overflow-y-auto pr-1">
            {(items.formulas || []).map((f) => {
              const allIds = items.formulas.map((x) => x.id);
              const checked = activeCfg.enabled && (activeCfg.itemIds === null || activeCfg.itemIds.includes(f.id));
              return (
                <label
                  key={f.id}
                  className={`flex items-start gap-2 rounded-xl border p-2 cursor-pointer text-xs ${
                    checked
                      ? "border-amber-200 bg-amber-50/50 dark:border-amber-800/70 dark:bg-amber-950/30"
                      : "border-slate-100 hover:bg-slate-50 dark:border-slate-700/50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleItemInList("formulas", allIds, f.id)}
                    className="mt-0.5 rounded border-slate-300 text-amber-600"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-800 dark:text-slate-100 truncate">{f.nameVi}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-slate-500 dark:text-slate-400 truncate">
                      {f.latexExpression}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}

        {/* ASSIGNMENTS */}
        {resolvedTab === "assignments" && (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {(items.assignments || []).map((a) => {
              const allIds = items.assignments.map((x) => x.id);
              const checked = activeCfg.enabled && (activeCfg.itemIds === null || activeCfg.itemIds.includes(a.id));
              return (
                <label
                  key={a.id}
                  className={`flex items-start gap-2.5 rounded-xl border p-2 cursor-pointer text-xs ${
                    checked
                      ? "border-indigo-200 bg-indigo-50/50 dark:border-indigo-800/70 dark:bg-indigo-950/30"
                      : "border-slate-100 hover:bg-slate-50 dark:border-slate-700/50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleItemInList("assignments", allIds, a.id)}
                    className="mt-0.5 rounded border-slate-300 text-indigo-600"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-800 dark:text-slate-100">{a.title}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      Loại: {a.assignmentType} · Điểm tối đa: {a.maxScore}
                      {a.hasRubric ? " · Có Rubric chấm điểm" : ""}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}

        {/* THEORY */}
        {resolvedTab === "theory" && items.theory && (
          <label className="flex items-start gap-2.5 rounded-xl border border-teal-200/80 bg-teal-50/40 dark:border-teal-800/70 dark:bg-teal-950/20 p-2.5 cursor-pointer text-xs">
            <input
              type="checkbox"
              checked={activeCfg.enabled}
              onChange={() => toggleWholeType("theory")}
              className="mt-0.5 rounded border-slate-300 text-teal-600"
            />
            <div className="min-w-0 flex-1">
              <div className="font-bold text-slate-800 dark:text-slate-100">{items.theory.title}</div>
              {items.theory.summary && (
                <p className="mt-0.5 text-[11px] text-slate-600 dark:text-slate-300 line-clamp-2">
                  {items.theory.summary}
                </p>
              )}
              <div className="mt-1 text-[10px] text-slate-500">
                {items.theory.hasContentHtml ? "Có nội dung bài học" : "Chưa có HTML"} · {items.theory.keyTakeawayCount} ý chính
              </div>
            </div>
          </label>
        )}

        {/* VIDEOS */}
        {resolvedTab === "videos" && (
          <div className="space-y-1.5 max-h-48 overflow-y-auto pr-1">
            {(items.videos || []).map((v) => {
              const allIds = items.videos.map((x) => x.id);
              const checked = activeCfg.enabled && (activeCfg.itemIds === null || activeCfg.itemIds.includes(v.id));
              return (
                <label
                  key={v.id}
                  className={`flex items-center gap-2.5 rounded-xl border p-2 cursor-pointer text-xs ${
                    checked
                      ? "border-rose-200 bg-rose-50/50 dark:border-rose-800/70 dark:bg-rose-950/30"
                      : "border-slate-100 hover:bg-slate-50 dark:border-slate-700/50"
                  }`}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleItemInList("videos", allIds, v.id)}
                    className="rounded border-slate-300 text-rose-600"
                  />
                  <Video className="h-4 w-4 text-rose-500 shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="font-bold text-slate-800 dark:text-slate-100 truncate">{v.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {v.videoType === "primary" ? "Video chính" : "Video bổ trợ"}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
