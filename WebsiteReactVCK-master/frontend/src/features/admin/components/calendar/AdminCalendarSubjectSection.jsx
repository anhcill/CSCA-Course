import { useMemo } from "react";
import { Layers, Link2, User } from "lucide-react";
import AdminCalendarSessionRow from "./AdminCalendarSessionRow";

export default function AdminCalendarSubjectSection({
  group,
  activeTab = "upcoming",
  selectedClassId = "",
  onSelectClass,
  onOpenHistory,
  onReschedule,
  onConfigureMeetingLink,
  onConfigureClassMeetingLink,
}) {
  const { theme } = group;
  const Icon = theme.Icon;

  const activeClass = useMemo(() => {
    if (!group.classes || group.classes.length === 0) return null;
    if (selectedClassId) {
      const matched = group.classes.find((cls) => String(cls.id) === String(selectedClassId));
      if (matched) return matched;
    }
    return group.classes[0];
  }, [group.classes, selectedClassId]);

  const activeClassSessions = activeClass?.sessions || [];

  return (
    <section
      id={`subject-section-${group.key}`}
      className={`overflow-hidden rounded-2xl border border-slate-200/90 border-l-4 ${theme.accentBorder} bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900`}
    >
      {/* Subject Header + Class Tabs */}
      <div className={`flex flex-col gap-3.5 border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-800 ${theme.headerBg}`}>
        {/* Subject Overview Row */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl shadow-2xs ${theme.iconBox}`}>
              <Icon className="h-4.5 w-4.5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-black tracking-tight text-slate-900 dark:text-white">
                  {group.label}
                </h2>
                <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-bold ${theme.pill}`}>
                  {group.stats.total} buổi
                </span>
                <span className="rounded-full border border-slate-200 bg-white/90 px-2.5 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                  {group.classes.length} lớp
                </span>
                {group.stats.customLink > 0 && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-bold text-emerald-700 ring-1 ring-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70">
                    {group.stats.customLink} Meet/Zoom
                  </span>
                )}
                {group.stats.missingLink > 0 && (
                  <span className="rounded-full bg-amber-50 px-2.5 py-0.5 text-[11px] font-bold text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70">
                    {group.stats.missingLink} chưa gắn link
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Class Sub-Tabs inside the Selected Subject */}
        {group.classes.length > 0 && (
          <div className="flex flex-col gap-1.5">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
              Chọn lớp trong môn {group.label}:
            </span>
            <div
              role="tablist"
              aria-label={`Danh sách lớp môn ${group.label}`}
              className="flex flex-wrap items-center gap-2"
            >
              {group.classes.map((cls) => {
                const isActive = activeClass && String(cls.id) === String(activeClass.id);
                return (
                  <button
                    key={cls.id}
                    type="button"
                    role="tab"
                    aria-selected={Boolean(isActive)}
                    onClick={() => onSelectClass?.(String(cls.id))}
                    className={`inline-flex items-center gap-2 rounded-xl border px-3 py-2 text-xs font-bold transition ${
                      isActive
                        ? theme.classTabActive
                        : "border-slate-200/90 bg-white/95 text-slate-700 hover:border-slate-300 hover:bg-white dark:border-slate-700/80 dark:bg-slate-900/80 dark:text-slate-300 dark:hover:border-slate-600 dark:hover:bg-slate-800"
                    }`}
                  >
                    <span className={`h-2 w-2 shrink-0 rounded-full ${theme.dot}`} />
                    <span className="truncate max-w-[260px]">{cls.title}</span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                        isActive
                          ? "bg-white/80 text-slate-800 dark:bg-slate-950/60 dark:text-white"
                          : "bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-300"
                      }`}
                    >
                      {cls.total} buổi
                    </span>
                    {cls.customLink > 0 && (
                      <span className="rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-700 dark:text-emerald-300">
                        {cls.customLink} Meet
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Active Class Action Bar + Dedicated Class Sessions Table */}
      {activeClass && (
        <div>
          <div className="flex flex-wrap items-center justify-between gap-2.5 border-b border-slate-200/80 bg-slate-50/80 px-4 py-2.5 dark:border-slate-800 dark:bg-slate-800/45">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 font-black text-slate-900 dark:text-white">
                <Layers className="h-3.5 w-3.5 text-slate-400" />
                <span>{activeClass.title}</span>
              </span>
              {activeClass.teacherName && (
                <span className="inline-flex items-center gap-1 rounded-lg border border-slate-200/80 bg-white px-2 py-0.5 text-[11px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                  <User className="h-3 w-3 text-slate-400" />
                  <span>{activeClass.teacherName}</span>
                </span>
              )}
              <span className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${theme.classPill}`}>
                {activeClassSessions.length} buổi học
              </span>
              {activeClass.missingLink > 0 && (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700 ring-1 ring-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:ring-amber-800/70">
                  {activeClass.missingLink} chưa gắn link
                </span>
              )}
            </div>

            {activeTab === "upcoming" && (
              <button
                type="button"
                onClick={() => onConfigureClassMeetingLink?.(activeClass)}
                className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-1.5 text-xs font-bold text-emerald-700 ring-1 ring-emerald-200/90 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:ring-emerald-800/70 dark:hover:bg-emerald-900/60 transition"
                title={`Gắn link Google Meet cho tất cả buổi sắp tới của lớp ${activeClass.title}`}
              >
                <Link2 className="h-3.5 w-3.5" />
                <span>Gắn link lớp này</span>
              </button>
            )}
          </div>

          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200/70 bg-slate-50/50 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-400">
                  <th className="px-4 py-2.5">Thời gian</th>
                  <th className="px-4 py-2.5">Nội dung buổi học</th>
                  <th className="px-4 py-2.5">Giảng viên</th>
                  <th className="px-4 py-2.5">Link học trực tuyến</th>
                  <th className="px-4 py-2.5">Trạng thái</th>
                  <th className="px-4 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {activeClassSessions.map((session) => (
                  <AdminCalendarSessionRow
                    key={session.id}
                    session={session}
                    subjectTheme={theme}
                    hideClassBadge
                    onOpenHistory={onOpenHistory}
                    onReschedule={onReschedule}
                    onConfigureMeetingLink={onConfigureMeetingLink}
                  />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </section>
  );
}
