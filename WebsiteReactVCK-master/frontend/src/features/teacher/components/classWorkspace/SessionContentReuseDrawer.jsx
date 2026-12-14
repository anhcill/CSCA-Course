import { useCallback, useEffect, useMemo, useState } from "react";
import useSourceQuizRefresh from "../../hooks/useSourceQuizRefresh";
import toast from "react-hot-toast";
import {
  CheckCircle2,
  Copy,
  Loader2,
  Sparkles,
  X,
} from "lucide-react";
import {
  executeClassContentReuse,
  fetchClassContentReuseBlueprint,
  fetchClassContentReuseSources,
  fetchClassContentReuseHistory,
} from "../../../api/lmsClient";
import SourceSessionResourcePicker from "./SourceSessionResourcePicker";
import QuizReuseSettingsPanel from "./QuizReuseSettingsPanel";
import {
  LAST_SOURCE_CLASS_STORAGE_KEY,
  RESOURCE_PRESETS,
  RESOURCE_META,
  buildReusePayload,
  createDefaultQuizConfig,
  createDefaultResourceFlags,
  createSourceResourceState,
} from "./contentReuseUtils";

/**
 * Single-session Slide-over Drawer: lets Admin / authorized teacher import
 * quizzes (with full schedule, attempt limit, policy overrides & student/teacher emails),
 * slides, vocabularies, formulas, assignments, theory, or videos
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
  const [history, setHistory] = useState([]);
  const [historyState, setHistoryState] = useState("loading");
  useEffect(() => {
    let active = true;
    setHistoryState("loading");
    setHistory([]);
    fetchClassContentReuseHistory(classId, { sessionId }).then(res => {
      if (!active) return;
      setHistory(res.data || []);
      setHistoryState("ready");
    }).catch(() => { if (active) setHistoryState("error"); });
    return () => { active = false; };
  }, [classId, sessionId]);
  const [sourceClasses, setSourceClasses] = useState([]);
  const [selectedSourceClassId, setSelectedSourceClassId] = useState("");
  const previousSources = useMemo(() => history
    .filter(job => String(job.sourceClassId) === String(selectedSourceClassId))
    .flatMap(job => job.sources), [history, selectedSourceClassId]);
  const usedSourceIds = new Set(previousSources.map(s => Number(s.sourceSessionId)));

  const [blueprintLoading, setBlueprintLoading] = useState(false);
  const [blueprint, setBlueprint] = useState(null);
  const reuseId = useSourceQuizRefresh(classId, selectedSourceClassId, setBlueprint);

  // Selected 1..N source sessions & their granular resource configs
  const [selectedSources, setSelectedSources] = useState([]);
  const [quizConfig, setQuizConfig] = useState(() => createDefaultQuizConfig({ singleSession: true }));
  const [quizOverrides, setQuizOverrides] = useState({});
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
        setQuizOverrides({});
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

  const currentTargetSession = useMemo(
    () => (blueprint?.targetSessions || []).find((s) => Number(s.id) === Number(sessionId)) || null,
    [blueprint, sessionId],
  );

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

  const handleChangeQuizOverride = (quizId, nextOverride) => {
    setQuizOverrides((prev) => ({
      ...prev,
      [String(quizId)]: nextOverride,
    }));
  };

  const selectedQuizSummary = useMemo(() => {
    let total = 0;
    let published = 0;
    let draft = 0;
    for (const src of selectedSources) {
      const srcObj = sourceSessionMap.get(src.sourceSessionId);
      const cfg = src.resources?.quizzes;
      if (!srcObj || !cfg?.enabled) continue;
      const quizzes = srcObj.items?.quizzes || [];
      const idSet = Array.isArray(cfg.itemIds) ? new Set(cfg.itemIds) : null;
      for (const q of quizzes) {
        if (idSet && !idSet.has(q.id)) continue;
        total += 1;
        const ovStatus = quizOverrides?.[String(q.id)]?.status || quizConfig.statusMode || "draft";
        const effective = ovStatus === "published"
          ? "PUBLISHED"
          : ovStatus === "draft"
            ? "DRAFT"
            : String(q.status || "DRAFT").toUpperCase();
        if (effective === "PUBLISHED") published += 1;
        else draft += 1;
      }
    }
    return { total, published, draft };
  }, [selectedSources, sourceSessionMap, quizOverrides, quizConfig.statusMode]);

  const handleImport = async () => {
    const payload = buildReusePayload({
      sourceSessions: blueprint?.sourceSessions,
      sourceClassId: selectedSourceClassId,
      mode: "single_session",
      conflictPolicy,
      syncChapters: false,
      quizConfig,
      quizOverrides,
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

    const repeated = new Set();
    for (const src of payload.mappings[0].sources) {
      for (const past of previousSources.filter(s => Number(s.sourceSessionId) === src.sourceSessionId)) {
        if (!past.items) {
          repeated.add("Buổi nguồn đã dùng trước đây");
          continue;
        }
        for (const { key, shortLabel } of RESOURCE_META) {
          const cfg = src.resources[key];
          if (cfg?.enabled && past.items[key]?.some(item => !cfg.itemIds || cfg.itemIds.includes(item.id))) repeated.add(shortLabel);
        }
      }
    }
    if (repeated.size && !window.confirm(
      "Buổi này đã lấy học liệu từ nguồn bạn chọn. Có thể trùng các mục sau\n" +
      [...repeated].join(" · ") + "\n\n" +
      (conflictPolicy === "append_skip_duplicates" ? "Hệ thống sẽ bỏ qua mục nhận diện là trùng." :
        conflictPolicy === "append_all" ? "Chế độ hiện tại có thể tạo bản trùng." : "Chế độ hiện tại sẽ thay thế học liệu đã chọn.") +
      "\nBạn vẫn muốn nhập?"
    )) return;
    setSubmitting(true);
    try {
      const res = await executeClassContentReuse(classId, payload);
      const sum = res?.data?.summary || {};
      const notif = res?.data?.notifications || null;
      const warnings = Array.isArray(res?.data?.warnings) ? res.data.warnings : [];
      const parts = [];
      if (sum.quizzes?.create) {
        const draftCount = Number(sum.quizzes.draft || 0);
        const pubCount = Number(sum.quizzes.published || 0);
        if (draftCount > 0 && pubCount === 0) {
          parts.push(`${sum.quizzes.create} Quiz (Nháp — nhớ Công bố để HV thấy)`);
        } else if (draftCount > 0 && pubCount > 0) {
          parts.push(`${sum.quizzes.create} Quiz (${pubCount} công bố, ${draftCount} nháp)`);
        } else {
          parts.push(`${sum.quizzes.create} Quiz (đã công bố)`);
        }
      }
      if (sum.files?.create) parts.push(`${sum.files.create} Slide/File`);
      if (sum.vocabularies?.create) parts.push(`${sum.vocabularies.create} Từ vựng`);
      if (sum.formulas?.create) parts.push(`${sum.formulas.create} Công thức`);
      if (sum.assignments?.create) parts.push(`${sum.assignments.create} Bài tập`);
      if (sum.theory?.create || sum.theory?.update) parts.push("Lý thuyết");

      const mailParts = [];
      if (notif?.studentEmailCount > 0) mailParts.push(`${notif.studentEmailCount} mail HV`);
      if (notif?.teacherEmailCount > 0) mailParts.push(`${notif.teacherEmailCount} mail GV`);
      const mailSuffix = mailParts.length > 0 ? ` · Đã gửi ${mailParts.join(", ")}` : "";

      const skippedDraftWarning = warnings.find((w) => w.code === "EXISTING_TARGET_QUIZ_IS_DRAFT");
      if (parts.length > 0) {
        toast.success(`Đã nhập vào buổi này: ${parts.join(", ")}${mailSuffix}!`);
      } else if (skippedDraftWarning) {
        toast.error(skippedDraftWarning.message, { duration: 7000 });
      } else if (sum.quizzes?.skip > 0) {
        toast.success(`Quiz trùng tên đã có sẵn trong buổi (${sum.quizzes.skip} bỏ qua). Nếu muốn ghi đè lịch mới, hãy chọn chế độ "Thay thế các loại đã chọn".`, { duration: 6000 });
      } else {
        toast.success("Hoàn tất (các mục đã tồn tại đều được giữ nguyên).");
      }
      if (parts.length > 0 && skippedDraftWarning) {
        toast(skippedDraftWarning.message, { icon: "⚠️", duration: 7000 });
      }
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
          {historyState === "loading" && <p className="text-xs text-slate-500">Đang kiểm tra lịch sử của buổi này…</p>}
          {historyState === "error" && <p role="alert" className="text-xs text-amber-700 dark:text-amber-300">Không tải được lịch sử. Hãy kiểm tra học liệu đã có trước khi nhập.</p>}
          {historyState === "ready" && !history.length && <p className="text-xs text-slate-500 dark:text-slate-400">Chưa ghi nhận lần lấy học liệu nào vào buổi này.</p>}
          {history.length > 0 && (
            <section className="rounded-2xl border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950 dark:border-amber-700 dark:bg-amber-950/30 dark:text-amber-100">
              <h3 className="flex items-center gap-2 font-black"><CheckCircle2 size={16} /> Lịch sử lấy học liệu vào buổi này ({history.length})</h3>
              <div className="mt-2 max-h-60 divide-y divide-amber-300/40 overflow-y-auto">
                {history.map(job => (
                  <div key={job.id} className="space-y-1 py-2">
                    <div className="flex flex-wrap justify-between gap-1">
                      <strong>{job.sourceClassTitle || "Lớp nguồn #" + job.sourceClassId}</strong>
                      <time className="opacity-80">{new Date(job.createdAt).toLocaleString("vi-VN", { dateStyle: "short", timeStyle: "short", timeZone: "Asia/Ho_Chi_Minh" })}</time>
                    </div>
                    {job.sources.map(source => (
                      <div key={source.sourceSessionId} className="space-y-1.5">
                        <p>Từ buổi {source.title || "#" + source.sourceSessionId} → {sessionTitle || "Buổi #" + sessionId}</p>
                        {RESOURCE_META.map(({ key, shortLabel }) => {
                          const items = source.items?.[key];
                          return items?.length ? (
                            <details key={key} className="rounded-lg bg-white/70 px-2 py-1.5 dark:bg-slate-900/60">
                              <summary className="cursor-pointer font-bold">{items.length} {shortLabel} · {items[0].title}{items.length > 1 && " …"}</summary>
                              <ul className="ml-4 mt-1 list-disc space-y-1 break-words">
                                {items.map(item => <li key={item.id}>{item.title}</li>)}
                              </ul>
                            </details>
                          ) : null;
                        })}
                      </div>
                    ))}
                    {job.legacy && <p className="font-semibold">{job.counts
                      ? RESOURCE_META.filter(m => job.counts[m.key]).map(m => job.counts[m.key] + " " + m.shortLabel).join(" · ") + " · Lịch sử cũ chưa lưu tên từng mục."
                      : "Lần nhập nhiều buổi trước đây chưa lưu số lượng riêng cho buổi này."}</p>}
                  </div>
                ))}
              </div>
            </section>
          )}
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
                      {usedSourceIds.has(Number(s.id)) ? "✓ Đã dùng · " : ""}#{s.order} {s.title} — {s.counts.quizzes} Quiz · {s.counts.files} Slide · {s.counts.vocabularies} Từ · {s.counts.formulas} CT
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
                        {usedSourceIds.has(Number(src.sourceSessionId)) && <span className="ml-2 text-amber-700 dark:text-amber-300">· Đã dùng cho buổi này</span>}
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
                      reuseId={reuseId}
                      sourceClassId={selectedSourceClassId}
                      sourceSession={srcObj}
                      resources={src.resources}
                      onChangeResources={(nextRes) => {
                        setSelectedSources((prev) => prev.map((item) => (
                          item.sourceSessionId === src.sourceSessionId
                            ? { ...item, resources: nextRes }
                            : item
                        )));
                      }}
                      quizOverrides={quizOverrides}
                      onChangeQuizOverride={handleChangeQuizOverride}
                      globalQuizStatusMode={quizConfig.statusMode}
                      compact
                    />
                  </div>
                );
              })}
            </div>
          )}

          {/* 4. Full Quiz Settings (Schedule, Attempt Limit, Policies & Student/Teacher Emails) */}
          <div className="space-y-1.5">
            <div className="text-xs font-extrabold text-[#102f63] dark:text-white">
              3. Cấu hình Quiz, Lịch mở/đóng, Số lượt làm &amp; Gửi Email
            </div>
            <QuizReuseSettingsPanel
              quizConfig={quizConfig}
              onChangeQuizConfig={setQuizConfig}
              conflictPolicy={conflictPolicy}
              onChangeConflictPolicy={setConflictPolicy}
              targetSession={currentTargetSession}
              studentCount={blueprint?.targetClass?.activeStudentCount}
              teacherCount={blueprint?.targetClass?.activeTeacherCount}
              compact
            />
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-t border-slate-100 bg-slate-50/90 px-5 py-3.5 dark:border-slate-800 dark:bg-slate-900">
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border border-slate-200 bg-white px-4 py-2 text-xs font-bold text-slate-700 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200"
          >
            Hủy
          </button>
          <div className="flex flex-wrap items-center gap-2">
            {selectedQuizSummary.total > 0 && (
              <span
                className={`rounded-xl border px-2.5 py-1.5 text-[11px] font-bold ${
                  selectedQuizSummary.draft > 0
                    ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                    : "border-emerald-300 bg-emerald-50 text-emerald-700 dark:border-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300"
                }`}
              >
                {selectedQuizSummary.total} Quiz ·{" "}
                {selectedQuizSummary.draft === 0
                  ? "Công bố ngay"
                  : selectedQuizSummary.published === 0
                    ? "Nháp (HV chưa thấy)"
                    : `${selectedQuizSummary.published} công bố, ${selectedQuizSummary.draft} nháp`}
              </span>
            )}
            <button
              type="button"
              disabled={submitting || historyState === "loading" || selectedSources.length === 0}
              onClick={handleImport}
              className="inline-flex items-center gap-2 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 px-5 py-2 text-xs font-bold text-white shadow-md hover:brightness-105 disabled:opacity-50"
            >
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <CheckCircle2 className="h-4 w-4" />}
              {submitting ? "Đang nhập học liệu..." : "Nhập vào buổi này"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
