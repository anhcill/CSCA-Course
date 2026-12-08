import { useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Link2, Layers } from "lucide-react";
import AdminCalendarSessionRow from "./AdminCalendarSessionRow";

export default function AdminCalendarSubjectSection({
  group,
  activeTab = "upcoming",
  groupByClass = false,
  onOpenHistory,
  onReschedule,
  onConfigureMeetingLink,
  onConfigureClassMeetingLink,
}) {
  const [collapsed, setCollapsed] = useState(false);
  const { theme } = group;
  const Icon = theme.Icon;

  const classSections = useMemo(() => {
    if (!groupByClass) return null;
    return group.classes;
  }, [group.classes, groupByClass]);

  return (
    <section
      id={`subject-section-${group.key}`}
      className={`overflow-hidden rounded-2xl border border-slate-200/90 border-l-4 ${theme.accentBorder} bg-white shadow-2xs dark:border-slate-800 dark:bg-slate-900`}
    >
      {/* Subject Header */}
      <div className={`flex flex-col gap-3 border-b border-slate-200/80 px-4 py-3.5 dark:border-slate-800 ${theme.headerBg}`}>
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

          <button
            type="button"
            onClick={() => setCollapsed((prev) => !prev)}
            className="inline-flex items-center gap-1 rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-600 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800 transition"
          >
            {collapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            <span>{collapsed ? `Mở rộng (${group.stats.total})` : "Thu gọn"}</span>
          </button>
        </div>

        {/* Quick Class Strip inside each Subject — lets Admin attach Meet link to any class in 1 click */}
        {!collapsed && group.classes.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {group.classes.map((cls) => (
              <div
                key={cls.id}
                className="inline-flex items-center gap-2 rounded-xl border border-slate-200/90 bg-white/95 px-2.5 py-1.5 text-xs dark:border-slate-700/80 dark:bg-slate-900/90"
              >
                <span className={`h-2 w-2 rounded-full ${theme.dot}`} />
                <span className="font-bold text-slate-800 dark:text-slate-100">
                  {cls.title}
                </span>
                <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  ({cls.total} buổi{cls.withMeet > 0 ? ` · ${cls.withMeet} Meet` : ""})
                </span>
                {activeTab === "upcoming" && (
                  <button
                    type="button"
                    onClick={() => onConfigureClassMeetingLink?.(cls)}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700 hover:bg-emerald-100 dark:bg-emerald-950/60 dark:text-emerald-300 dark:hover:bg-emerald-900/60 transition"
                    title={`Gắn link Google Meet cho tất cả buổi sắp tới của lớp ${cls.title}`}
                  >
                    <Link2 className="h-3 w-3" /> Gắn link lớp
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Sessions Table (either flat chronological inside this Subject, or separated by Class inside this Subject) */}
      {!collapsed && (
        groupByClass && classSections ? (
          <div className="divide-y divide-slate-200 dark:divide-slate-800">
            {classSections.map((cls) => (
              <div key={cls.id}>
                <div className="flex flex-wrap items-center justify-between gap-2 bg-slate-50/80 px-4 py-2 dark:bg-slate-800/50">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                    <Layers className="h-3.5 w-3.5 text-slate-400" />
                    <span>{cls.title}</span>
                    {cls.teacherName && (
                      <span className="font-medium text-slate-500 dark:text-slate-400">
                        · GV: {cls.teacherName}
                      </span>
                    )}
                    <span className="rounded-md bg-slate-200/70 px-1.5 py-0.5 text-[10px] font-bold text-slate-700 dark:bg-slate-700 dark:text-slate-200">
                      {cls.sessions.length} buổi
                    </span>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left">
                    <thead>
                      <tr className="border-b border-slate-100 bg-slate-50/40 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:border-slate-800 dark:bg-slate-900/50">
                        <th className="px-4 py-2">Thời gian</th>
                        <th className="px-4 py-2">Nội dung buổi học</th>
                        <th className="px-4 py-2">Giảng viên</th>
                        <th className="px-4 py-2">Link học trực tuyến</th>
                        <th className="px-4 py-2">Trạng thái</th>
                        <th className="px-4 py-2 text-right">Thao tác</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                      {cls.sessions.map((session) => (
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
            ))}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left">
              <thead>
                <tr className="border-b border-slate-200/70 bg-slate-50/70 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:border-slate-800 dark:bg-slate-800/60 dark:text-slate-400">
                  <th className="px-4 py-2.5">Thời gian</th>
                  <th className="px-4 py-2.5">Buổi học & Lớp</th>
                  <th className="px-4 py-2.5">Giảng viên</th>
                  <th className="px-4 py-2.5">Link học trực tuyến</th>
                  <th className="px-4 py-2.5">Trạng thái</th>
                  <th className="px-4 py-2.5 text-right">Thao tác</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {group.sessions.map((session) => (
                  <AdminCalendarSessionRow
                    key={session.id}
                    session={session}
                    subjectTheme={theme}
                    onOpenHistory={onOpenHistory}
                    onReschedule={onReschedule}
                    onConfigureMeetingLink={onConfigureMeetingLink}
                  />
                ))}
              </tbody>
            </table>
          </div>
        )
      )}
    </section>
  );
}
