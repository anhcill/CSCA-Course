import {
  FiAlertCircle,
  FiAlertTriangle,
  FiCheckCircle,
  FiClock,
  FiDownload,
  FiEdit3,
  FiMaximize2,
  FiRefreshCw,
  FiSearch,
  FiSidebar,
  FiX,
} from "react-icons/fi";

/**
 * Shared Operate-mode UI primitives for the unified Check & Grading workspace.
 * Keeps Quiz (MCQ + Essay) and standalone Essay Assignment views 100% consistent
 * in density, hierarchy, color restraint, keyboard accessibility, and micro-interactions.
 */

export function GradingSurfaceHeader({
  title,
  titleId,
  subtitle,
  icon,
  iconTone = "sky", // "sky" | "violet" | "amber"
  scopeLabel, // "Live" | "Record"
  scopeTone = "emerald", // "emerald" | "violet"
  secondaryBadge = null, // concise single badge e.g. "Tự luận · 10đ" or "Bản nháp"
  statusBadge = null, // optional subtle status chip (only for provisional/archived/draft)
  sidebarOpen = true,
  onToggleSidebar = null,
  onExpandFullScreen = null,
  onExportCSV = null,
  exportDisabled = false,
  onRefresh = null,
  loading = false,
  onClose = null,
}) {
  const iconToneClass = {
    sky: "bg-sky-500/10 text-sky-700 ring-1 ring-inset ring-sky-500/20 dark:bg-sky-400/15 dark:text-sky-300 dark:ring-sky-400/25",
    violet: "bg-violet-500/10 text-violet-700 ring-1 ring-inset ring-violet-500/20 dark:bg-violet-400/15 dark:text-violet-300 dark:ring-violet-400/25",
    amber: "bg-amber-500/15 text-amber-700 ring-1 ring-inset ring-amber-500/25 dark:bg-amber-400/15 dark:text-amber-300 dark:ring-amber-400/25",
  }[iconTone] || "bg-sky-500/10 text-sky-700 ring-1 ring-inset ring-sky-500/20";

  const scopeToneClass = scopeTone === "violet"
    ? "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-200/80 dark:bg-violet-950/60 dark:text-violet-300 dark:ring-violet-800/70"
    : "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-200/80 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70";

  return (
    <div className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b border-slate-200/80 bg-white px-4 py-2.5 dark:border-slate-800/90 dark:bg-slate-900 sm:px-5">
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {onToggleSidebar && (
          <button
            type="button"
            onClick={onToggleSidebar}
            className="hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-200/90 bg-slate-50/80 text-slate-600 transition-[background-color,color,transform] duration-150 ease-out hover:bg-slate-100 hover:text-slate-900 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white xl:inline-flex"
            title={sidebarOpen ? "Ẩn danh sách bài để mở rộng báo cáo" : "Hiện danh sách bài"}
            aria-label={sidebarOpen ? "Ẩn danh sách bài" : "Hiện danh sách bài"}
          >
            <FiSidebar className="h-4 w-4" />
          </button>
        )}

        <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${iconToneClass}`}>
          {icon}
        </span>

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-1.5">
            <h2
              id={titleId}
              className="truncate text-[15px] font-bold tracking-[-0.015em] text-slate-950 dark:text-slate-50 sm:text-base"
            >
              {title}
            </h2>

            {scopeLabel && (
              <span className={`inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide ${scopeToneClass}`}>
                <span className={`h-1.5 w-1.5 rounded-full ${scopeTone === "violet" ? "bg-violet-500" : "bg-emerald-500"}`} />
                {scopeLabel}
              </span>
            )}

            {secondaryBadge && (
              <span className="inline-flex items-center rounded-md bg-slate-100 px-1.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:bg-slate-800 dark:text-slate-300">
                {secondaryBadge}
              </span>
            )}

            {statusBadge}
          </div>

          {subtitle && (
            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          )}
        </div>
      </div>

      <div className="flex shrink-0 items-center gap-1.5">
        {onExpandFullScreen && (
          <button
            type="button"
            onClick={onExpandFullScreen}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-[background-color,border-color,color,transform] duration-150 ease-out hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
            title="Mở toàn màn hình"
          >
            <FiMaximize2 className="h-3.5 w-3.5 text-slate-500 dark:text-slate-400" />
            <span className="hidden md:inline">Toàn màn hình</span>
          </button>
        )}

        {onExportCSV && (
          <button
            type="button"
            onClick={onExportCSV}
            disabled={exportDisabled}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200/90 bg-white px-2.5 text-xs font-semibold text-slate-700 transition-[background-color,border-color,color,transform] duration-150 ease-out hover:border-slate-300 hover:bg-slate-50 hover:text-slate-950 active:scale-[0.97] disabled:pointer-events-none disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-200 dark:hover:border-slate-600 dark:hover:bg-slate-800"
            title="Xuất bảng điểm CSV / Excel"
          >
            <FiDownload className="h-3.5 w-3.5 text-sky-600 dark:text-sky-400" />
            <span className="hidden md:inline">Xuất Excel</span>
          </button>
        )}

        {onRefresh && (
          <button
            type="button"
            onClick={onRefresh}
            disabled={loading}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-200/90 bg-white text-slate-600 transition-[background-color,color,transform] duration-150 ease-out hover:bg-slate-50 hover:text-slate-900 active:scale-[0.97] disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 dark:border-slate-700/80 dark:bg-slate-800/70 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white"
            title="Làm mới dữ liệu"
            aria-label="Làm mới dữ liệu"
          >
            <FiRefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
          </button>
        )}

        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-slate-100 px-3 text-xs font-semibold text-slate-700 transition-[background-color,color,transform] duration-150 ease-out hover:bg-slate-200 hover:text-slate-950 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
            aria-label="Đóng"
          >
            <FiX className="h-4 w-4" />
            <span className="hidden sm:inline">Đóng</span>
          </button>
        )}
      </div>
    </div>
  );
}

export function GradingMetricsStrip({
  submittedCount = 0,
  totalStudents = 0,
  submissionRate = 0,
  unsubmittedCount = 0,
  pendingCount = 0,
  gradedCount = 0,
  avgScore = null,
  maxScore = null,
  passRate = null,
  passingThreshold = 60,
  passedCount = 0,
  gradedResultCount = 0,
  distributionItems = [],
  metaItems = [], // optional [{ label, value }]
  activeFilter = "all",
  onSelectFilter = null,
  headingId = null,
}) {
  const distributionTotal = distributionItems.reduce((sum, item) => sum + (item.value || 0), 0);
  const clampedRate = Math.min(100, Math.max(0, Number(submissionRate) || 0));

  const metricBtnClass = (isActive, accentBg = "bg-slate-50/90 dark:bg-slate-800/60") =>
    `group relative flex flex-col justify-between px-4 py-3 text-left transition-[background-color] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-sky-500/40 ${
      isActive ? accentBg : "hover:bg-slate-50/70 dark:hover:bg-slate-800/35"
    }`;

  return (
    <section
      aria-labelledby={headingId || undefined}
      className="overflow-hidden rounded-xl border border-slate-200/85 bg-white dark:border-slate-800/90 dark:bg-slate-900"
    >
      {/* 4 unified metric cells in a single calm horizontal strip */}
      <div className="grid grid-cols-2 divide-y divide-slate-200/75 dark:divide-slate-800/80 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
        {/* 1. Submission rate */}
        <button
          type="button"
          onClick={() => onSelectFilter?.("submitted")}
          className={metricBtnClass(activeFilter === "submitted")}
          aria-pressed={activeFilter === "submitted"}
        >
          {activeFilter === "submitted" && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-emerald-500" />
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Đã nộp bài
            </span>
            <span className="text-[11px] font-semibold tabular-nums text-emerald-600 dark:text-emerald-400">
              {clampedRate}%
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-bold tracking-tight tabular-nums text-slate-950 dark:text-white">
              {submittedCount}
            </span>
            <span className="text-xs font-medium tabular-nums text-slate-400 dark:text-slate-500">
              / {totalStudents} học viên
            </span>
          </div>
          <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
            <div
              className="h-full rounded-full bg-emerald-500 transition-[width] duration-300 ease-out"
              style={{ width: `${clampedRate}%` }}
            />
          </div>
        </button>

        {/* 2. Pending grading */}
        <button
          type="button"
          onClick={() => onSelectFilter?.("pending_grading")}
          className={metricBtnClass(
            activeFilter === "pending_grading",
            pendingCount > 0 ? "bg-amber-50/70 dark:bg-amber-950/25" : "bg-slate-50/90 dark:bg-slate-800/60",
          )}
          aria-pressed={activeFilter === "pending_grading"}
        >
          {activeFilter === "pending_grading" && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-amber-500" />
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Cần chấm tự luận
            </span>
            {pendingCount > 0 ? (
              <span className="inline-flex h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />
            ) : (
              <FiCheckCircle className="h-3.5 w-3.5 text-emerald-500/80" aria-hidden="true" />
            )}
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span
              className={`text-xl font-bold tracking-tight tabular-nums ${
                pendingCount > 0
                  ? "text-amber-600 dark:text-amber-400"
                  : "text-slate-950 dark:text-white"
              }`}
            >
              {pendingCount}
            </span>
            <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
              bài chờ
            </span>
          </div>
          <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {gradedCount > 0 ? `${gradedCount} bài đã chấm` : pendingCount > 0 ? "Bấm để lọc danh sách chờ" : "Không có bài tồn đọng"}
          </p>
        </button>

        {/* 3. Not started */}
        <button
          type="button"
          onClick={() => onSelectFilter?.("not_started")}
          className={metricBtnClass(activeFilter === "not_started")}
          aria-pressed={activeFilter === "not_started"}
        >
          {activeFilter === "not_started" && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-rose-500" />
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Chưa làm bài
            </span>
            {unsubmittedCount > 0 && (
              <FiAlertTriangle className="h-3.5 w-3.5 text-rose-500/80" aria-hidden="true" />
            )}
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span
              className={`text-xl font-bold tracking-tight tabular-nums ${
                unsubmittedCount > 0
                  ? "text-rose-600 dark:text-rose-400"
                  : "text-slate-950 dark:text-white"
              }`}
            >
              {unsubmittedCount}
            </span>
            <span className="text-xs font-medium text-slate-400 dark:text-slate-500">
              học viên
            </span>
          </div>
          <p className="mt-1 truncate text-[11px] text-slate-500 dark:text-slate-400">
            {unsubmittedCount > 0 ? "Bấm lọc danh sách cần nhắc" : "Tất cả đã tham gia"}
          </p>
        </button>

        {/* 4. Average score */}
        <button
          type="button"
          onClick={() => onSelectFilter?.("all")}
          className={metricBtnClass(activeFilter === "all")}
          aria-pressed={activeFilter === "all"}
        >
          {activeFilter === "all" && (
            <span className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5 bg-sky-500" />
          )}
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              Điểm trung bình
            </span>
            <span className="text-[11px] font-semibold tabular-nums text-slate-500 dark:text-slate-400">
              Đạt: <b className="text-slate-800 dark:text-slate-200">{passRate === null ? "—" : `${passRate}%`}</b>
            </span>
          </div>
          <div className="mt-1.5 flex items-baseline gap-1.5">
            <span className="text-xl font-bold tracking-tight tabular-nums text-slate-950 dark:text-white">
              {avgScore !== null && avgScore !== undefined ? `${avgScore}%` : "—"}
            </span>
            {maxScore !== null && maxScore !== undefined && (
              <span className="text-xs font-medium tabular-nums text-slate-400 dark:text-slate-500">
                cao nhất {maxScore}%
              </span>
            )}
          </div>
          <p className="mt-1 truncate text-[11px] tabular-nums text-slate-500 dark:text-slate-400">
            Đạt ≥ {passingThreshold}% ({passedCount}/{gradedResultCount})
          </p>
        </button>
      </div>

      {/* Slim integrated score-distribution & policy footer */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-200/75 bg-slate-50/70 px-4 py-2 dark:border-slate-800/80 dark:bg-slate-950/45">
        <div className="flex flex-wrap items-center gap-x-3.5 gap-y-1 text-[11px]">
          <span id={headingId || undefined} className="font-semibold text-slate-600 dark:text-slate-300">
            Phổ điểm
          </span>
          {distributionItems.map((item) => (
            <span key={item.key} className="inline-flex items-center gap-1.5" title={`${item.label} (${item.range})`}>
              <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
              <span className="text-slate-500 dark:text-slate-400">{item.label}</span>
              <span className="font-semibold tabular-nums text-slate-900 dark:text-slate-100">{item.value}</span>
            </span>
          ))}
          {distributionTotal > 0 && (
            <div className="hidden h-1.5 w-24 overflow-hidden rounded-full bg-slate-200/80 dark:bg-slate-800 sm:flex">
              {distributionItems.map((item) =>
                item.value > 0 ? (
                  <div
                    key={item.key}
                    style={{
                      width: `${(item.value / distributionTotal) * 100}%`,
                      backgroundColor: item.color,
                    }}
                    title={`${item.label} (${item.range}): ${item.value} học viên`}
                  />
                ) : null,
              )}
            </div>
          )}
        </div>

        {metaItems.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
            {metaItems.map((meta) => (
              <span key={meta.label} className="inline-flex items-center gap-1 tabular-nums">
                <span>{meta.label}:</span>
                <b className="font-semibold text-slate-800 dark:text-slate-200">{meta.value}</b>
              </span>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

export function GradingFilterToolbar({
  tabs = [], // [{ key, label, count, accent? }]
  activeTab,
  onTabChange,
  search,
  onSearchChange,
  pendingCount = 0,
  onStartNextGrading = null,
}) {
  return (
    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div
        role="tablist"
        aria-label="Lọc danh sách học viên"
        className="inline-flex max-w-full items-center gap-0.5 overflow-x-auto rounded-lg border border-slate-200/85 bg-slate-100/80 p-0.5 dark:border-slate-800 dark:bg-slate-900/90"
      >
        {tabs.map((tab) => {
          const isActive = activeTab === tab.key;
          const isPendingHighlight = tab.accent === "amber" && tab.count > 0;
          return (
            <button
              key={tab.key}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onTabChange(tab.key)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-semibold transition-[background-color,color,box-shadow] duration-150 ease-out focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500/40 ${
                isActive
                  ? "bg-white text-slate-950 shadow-sm dark:bg-slate-800 dark:text-white"
                  : "text-slate-600 hover:text-slate-950 dark:text-slate-400 dark:hover:text-slate-100"
              }`}
            >
              {isPendingHighlight && (
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-amber-500" aria-hidden="true" />
              )}
              <span>{tab.label}</span>
              <span
                className={`rounded px-1.5 py-0.5 text-[10px] font-semibold tabular-nums ${
                  isPendingHighlight
                    ? "bg-amber-500/15 text-amber-700 dark:bg-amber-400/20 dark:text-amber-300"
                    : isActive
                      ? "bg-slate-100 text-slate-700 dark:bg-slate-700 dark:text-slate-200"
                      : "bg-slate-200/70 text-slate-500 dark:bg-slate-800/80 dark:text-slate-400"
                }`}
              >
                {tab.count}
              </span>
            </button>
          );
        })}
      </div>

      <div className="flex items-center gap-2">
        {pendingCount > 0 && onStartNextGrading && (
          <button
            type="button"
            onClick={onStartNextGrading}
            className="inline-flex h-8 shrink-0 items-center gap-1.5 rounded-lg bg-amber-500 px-3 text-xs font-semibold text-slate-950 shadow-sm transition-[background-color,transform] duration-150 ease-out hover:bg-amber-400 active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-500/50"
          >
            <FiEdit3 className="h-3.5 w-3.5" />
            <span>Chấm ngay ({pendingCount})</span>
          </button>
        )}

        <div className="relative flex-1 sm:w-60 sm:flex-initial">
          <FiSearch className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="Tìm tên, username, email..."
            aria-label="Tìm kiếm học viên"
            className="h-8 w-full rounded-lg border border-slate-200/90 bg-white pl-8 pr-7 text-xs text-slate-900 placeholder:text-slate-400 outline-none transition-[border-color,box-shadow] duration-150 focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 dark:border-slate-700/80 dark:bg-slate-900 dark:text-slate-100 dark:placeholder:text-slate-500"
          />
          {search && (
            <button
              type="button"
              onClick={() => onSearchChange("")}
              aria-label="Xóa từ khóa tìm kiếm"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
            >
              <FiX className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

export function GradingStatusPill({ variant = "not_started", label }) {
  const styles = {
    submitted: {
      wrap: "bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300",
      dot: "bg-emerald-500",
      icon: FiCheckCircle,
    },
    pending: {
      wrap: "bg-amber-500/15 text-amber-800 dark:bg-amber-400/15 dark:text-amber-300",
      dot: "bg-amber-500",
      icon: FiClock,
    },
    in_progress: {
      wrap: "bg-sky-500/10 text-sky-700 dark:bg-sky-400/15 dark:text-sky-300",
      dot: "bg-sky-500",
      icon: FiClock,
    },
    not_started: {
      wrap: "bg-rose-500/10 text-rose-700 dark:bg-rose-400/15 dark:text-rose-300",
      dot: "bg-rose-500",
      icon: FiAlertTriangle,
    },
  }[variant] || {
    wrap: "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300",
    dot: "bg-slate-400",
    icon: FiClock,
  };

  return (
    <span className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${styles.wrap}`}>
      <span className={`h-1.5 w-1.5 shrink-0 rounded-full ${styles.dot}`} aria-hidden="true" />
      {label}
    </span>
  );
}

export function GradingEmptyState({
  tabFilter,
  search,
  totalStudents = 0,
  onResetFilter,
  onClearSearch,
}) {
  const isSearchEmpty = Boolean(search?.trim());
  const isPendingDone = !isSearchEmpty && tabFilter === "pending_grading" && totalStudents > 0;
  const canResetFilter = !isSearchEmpty && tabFilter !== "all" && totalStudents > 0;

  return (
    <div
      role="status"
      className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200/90 bg-white px-6 py-12 text-center dark:border-slate-800 dark:bg-slate-900/70"
    >
      <div
        className={`flex h-10 w-10 items-center justify-center rounded-full ${
          isPendingDone
            ? "bg-emerald-500/15 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-400"
            : "bg-slate-100 text-slate-400 dark:bg-slate-800 dark:text-slate-500"
        }`}
      >
        {isPendingDone ? <FiCheckCircle className="h-5 w-5" /> : <FiSearch className="h-5 w-5" />}
      </div>

      <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-slate-100">
        {isSearchEmpty
          ? `Không tìm thấy học viên khớp "${search.trim()}"`
          : isPendingDone
            ? "Không có bài tự luận nào đang chờ chấm"
            : totalStudents === 0
              ? "Chưa có học viên nào trong lớp này"
              : "Không có học viên nào trong mục lọc này"}
      </h3>

      <p className="mt-1 max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        {isSearchEmpty
          ? "Hãy kiểm tra lại chính tả tên, username hoặc xóa từ khóa để xem lại danh sách đầy đủ."
          : isPendingDone
            ? `Hiện lớp có ${totalStudents} học viên và không còn bài tự luận tồn đọng cần chấm.`
            : canResetFilter
              ? `Đang lọc theo trạng thái riêng. Chuyển về danh sách đầy đủ để xem toàn bộ ${totalStudents} học viên.`
              : "Khi học viên tham gia lớp hoặc nộp bài, danh sách sẽ hiển thị ngay tại đây."}
      </p>

      <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
        {isSearchEmpty && onClearSearch && (
          <button
            type="button"
            onClick={onClearSearch}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold text-slate-700 transition-[background-color,transform] duration-150 hover:bg-slate-50 active:scale-[0.97] dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:bg-slate-700"
          >
            <FiX className="h-3.5 w-3.5" />
            Xóa từ khóa
          </button>
        )}

        {canResetFilter && onResetFilter && (
          <button
            type="button"
            onClick={onResetFilter}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-sky-600 px-3.5 text-xs font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-sky-500 active:scale-[0.97]"
          >
            Xem tất cả ({totalStudents} học viên)
          </button>
        )}
      </div>
    </div>
  );
}

export function GradingErrorState({ message, onRetry }) {
  return (
    <div
      role="alert"
      className="flex min-h-[280px] flex-col items-center justify-center rounded-xl border border-rose-200/80 bg-rose-50/50 px-6 py-10 text-center dark:border-rose-900/60 dark:bg-rose-950/20"
    >
      <div className="flex h-10 w-10 items-center justify-center rounded-full bg-rose-500/15 text-rose-600 dark:text-rose-400">
        <FiAlertCircle className="h-5 w-5" />
      </div>
      <h3 className="mt-3 text-sm font-semibold text-slate-900 dark:text-white">
        Không tải được báo cáo chấm bài
      </h3>
      <p className="mt-1 max-w-md text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        {message}
      </p>
      {onRetry && (
        <button
          type="button"
          onClick={onRetry}
          className="mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg bg-rose-600 px-3.5 text-xs font-semibold text-white transition-[background-color,transform] duration-150 hover:bg-rose-500 active:scale-[0.97]"
        >
          <FiRefreshCw className="h-3.5 w-3.5" />
          Thử tải lại
        </button>
      )}
    </div>
  );
}

export function GradingTableSkeleton() {
  return (
    <div className="space-y-3" role="status" aria-busy="true" aria-label="Đang tải báo cáo chấm bài">
      {/* Metrics strip skeleton */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:border-slate-800/90 dark:bg-slate-900">
        <div className="grid grid-cols-2 divide-y divide-slate-200/70 dark:divide-slate-800 lg:grid-cols-4 lg:divide-x lg:divide-y-0">
          {Array.from({ length: 4 }).map((_, i) => (
            <div key={i} className="space-y-2 px-4 py-3.5">
              <div className="h-3 w-20 animate-pulse rounded bg-slate-200/80 dark:bg-slate-800" />
              <div className="h-6 w-16 animate-pulse rounded bg-slate-200/90 dark:bg-slate-800" />
              <div className="h-2.5 w-28 animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
            </div>
          ))}
        </div>
        <div className="flex items-center gap-4 border-t border-slate-200/70 bg-slate-50/70 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-950/40">
          <div className="h-3 w-48 animate-pulse rounded bg-slate-200/70 dark:bg-slate-800" />
        </div>
      </div>

      {/* Filter bar skeleton */}
      <div className="flex items-center justify-between gap-2">
        <div className="h-8 w-72 animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800" />
        <div className="h-8 w-56 animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800" />
      </div>

      {/* Table rows skeleton */}
      <div className="overflow-hidden rounded-xl border border-slate-200/80 bg-white dark:border-slate-800/90 dark:bg-slate-900">
        <div className="h-9 border-b border-slate-200/80 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/50" />
        <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
          {Array.from({ length: 5 }).map((_, i) => (
            <div key={i} className="flex items-center justify-between gap-4 px-4 py-3">
              <div className="flex items-center gap-3">
                <div className="h-7 w-7 animate-pulse rounded-full bg-slate-200/80 dark:bg-slate-800" />
                <div className="space-y-1.5">
                  <div className="h-3.5 w-36 animate-pulse rounded bg-slate-200/80 dark:bg-slate-800" />
                  <div className="h-2.5 w-24 animate-pulse rounded bg-slate-100 dark:bg-slate-800/70" />
                </div>
              </div>
              <div className="h-5 w-20 animate-pulse rounded-full bg-slate-200/70 dark:bg-slate-800" />
              <div className="h-4 w-14 animate-pulse rounded bg-slate-200/70 dark:bg-slate-800" />
              <div className="h-7 w-24 animate-pulse rounded-lg bg-slate-200/70 dark:bg-slate-800" />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
