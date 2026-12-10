import { RotateCcw, Search } from "lucide-react";
import { resolveSessionSubject } from "./calendarSubjectUtils";

const INPUT_CLASS =
  "w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-medium text-slate-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-500/15 dark:border-slate-700/90 dark:bg-slate-950 dark:text-slate-100";

export default function AdminCalendarFilterBar({
  activeTab = "upcoming",
  filters,
  onChangeFilter,
  onResetFilters,
  classes = [],
  teachers = [],
  hasActiveFilters = false,
}) {
  const classGroups = classes.reduce((acc, cls) => {
    const subject = resolveSessionSubject({
      live_class_title: cls.title,
      course_title: cls.course_title,
      course_category: cls.course_category,
      subject_key: cls.subject_key,
      subject_label: cls.subject_label,
      subject_order: cls.subject_order,
    });
    if (!acc[subject.key]) {
      acc[subject.key] = { label: subject.label, order: subject.order, items: [] };
    }
    acc[subject.key].items.push(cls);
    return acc;
  }, {});

  const sortedClassGroups = Object.entries(classGroups).sort(
    ([, a], [, b]) => (a.order - b.order) || a.label.localeCompare(b.label, "vi"),
  );

  const timeOptions = activeTab === "past"
    ? [
      { value: "past_all", label: "Tất cả buổi đã qua" },
      { value: "past_7_days", label: "7 ngày gần đây" },
      { value: "past_30_days", label: "30 ngày gần đây" },
      { value: "last_month", label: "Tháng trước" },
    ]
    : [
      { value: "upcoming_all", label: "Từ hôm nay đến cuối" },
      { value: "today", label: "Chỉ hôm nay" },
      { value: "next_7_days", label: "7 ngày tới" },
      { value: "next_30_days", label: "30 ngày tới" },
      { value: "this_month", label: "Trong tháng này" },
    ];

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-white p-3.5 shadow-2xs dark:border-slate-800 dark:bg-slate-900">
      <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-6">
        <div className="lg:col-span-2">
          <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Tìm kiếm nhanh
          </label>
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              value={filters.search || ""}
              onChange={(e) => onChangeFilter("search", e.target.value)}
              placeholder="Tên buổi học, lớp, giảng viên hoặc link Meet..."
              className={`${INPUT_CLASS} pl-8`}
            />
          </div>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Thời gian
          </label>
          <select
            value={filters.timeRange}
            onChange={(e) => onChangeFilter("timeRange", e.target.value)}
            className={INPUT_CLASS}
          >
            {timeOptions.map((option) => (
              <option key={option.value} value={option.value}>
                {option.label}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Lớp học
          </label>
          <select
            value={filters.classId || ""}
            onChange={(e) => onChangeFilter("classId", e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">Tất cả các lớp</option>
            {sortedClassGroups.map(([groupKey, group]) => (
              <optgroup key={groupKey} label={group.label}>
                {group.items.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.title}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Giảng viên
          </label>
          <select
            value={filters.teacherId || ""}
            onChange={(e) => onChangeFilter("teacherId", e.target.value)}
            className={INPUT_CLASS}
          >
            <option value="">Tất cả giảng viên</option>
            {teachers.map((tch) => (
              <option key={tch.id} value={tch.id}>
                {tch.full_name}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="mb-1 block text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            Link & Trạng thái
          </label>
          <div className="flex items-center gap-1.5">
            <select
              value={filters.linkFilter || "all"}
              onChange={(e) => onChangeFilter("linkFilter", e.target.value)}
              className={INPUT_CLASS}
              aria-label="Lọc theo link phòng học"
            >
              <option value="all">Mọi loại link</option>
              <option value="external">Google Meet / Zoom / Link ngoài</option>
              <option value="jitsi">Jitsi mặc định</option>
              <option value="missing">Chưa gắn link</option>
            </select>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={onResetFilters}
                title="Đặt lại bộ lọc"
                className="inline-flex h-[34px] shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-2.5 text-slate-600 hover:bg-slate-100 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700 transition"
              >
                <RotateCcw className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      </div>

      {activeTab === "past" && (
        <div className="mt-2.5 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-2.5 dark:border-slate-800">
          <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Trạng thái buổi:
          </span>
          {[
            { value: "", label: "Tất cả" },
            { value: "completed", label: "Đã kết thúc" },
            { value: "scheduled", label: "Đã lên lịch" },
            { value: "rescheduled", label: "Đã dời lịch" },
            { value: "cancelled", label: "Đã hủy" },
          ].map((item) => {
            const active = (filters.status || "") === item.value;
            return (
              <button
                key={item.value || "all"}
                type="button"
                onClick={() => onChangeFilter("status", item.value)}
                className={`rounded-lg px-2.5 py-1 text-[11px] font-bold transition ${
                  active
                    ? "bg-slate-900 text-white dark:bg-slate-100 dark:text-slate-900"
                    : "bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700"
                }`}
              >
                {item.label}
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
