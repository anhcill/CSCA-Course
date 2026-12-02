import { GraduationCap, Trophy, Laptop, Award, ShieldCheck, Sparkles, ArrowRight } from 'lucide-react';

export default function CourseSeoGuide() {
  const highlights = [
    {
      icon: GraduationCap,
      title: 'Luyện thi chuẩn đầu vào CSCA',
      desc: 'Bám sát ma trận đề thi thực tế các môn Toán học, Khoa học tự nhiên và ngôn ngữ, ngân hàng câu hỏi chọn lọc có giải thích chi tiết.',
      badge: 'Độc quyền',
    },
    {
      icon: Trophy,
      title: 'Chứng chỉ HSK & HSKK tinh gọn',
      desc: 'Lộ trình tối ưu từ HSK 1 đến HSK 6, sửa phát âm 1-1, rèn phản xạ khẩu ngữ lưu loát tự tin trong môi trường du học.',
      badge: 'Chuẩn quốc tế',
    },
    {
      icon: Laptop,
      title: 'Nền tảng LMS học & thi thử 24/7',
      desc: 'Giao diện thân thiện, làm bài trắc nghiệm và tự luận có chấm điểm tức thì, thống kê năng lực và tiến độ theo thời gian thực.',
      badge: 'Tiện lợi',
    },
    {
      icon: Award,
      title: 'Đồng hành săn học bổng Trung Quốc',
      desc: 'Hỗ trợ tư vấn chọn trường top (Thanh Hoa, Bắc Đại, Vũ Hán,...), hoàn thiện kế hoạch học tập (Study Plan) và hồ sơ CSC, CIS.',
      badge: 'Tận tâm',
    },
  ];

  return (
    <section className="mt-16 border-t border-slate-200/80 pt-12 dark:border-slate-800">
      <div className="rounded-3xl border border-slate-200/80 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-10">
        <div className="max-w-3xl">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-bold uppercase tracking-wider text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-300">
            <Sparkles className="h-3.5 w-3.5" />
            <span>Chuẩn Đầu Ra Moly Course</span>
          </span>
          <h2 className="mt-4 text-2xl font-extrabold tracking-tight text-slate-900 dark:text-white sm:text-3xl">
            Vì Sao Học Viên Lựa Chọn Chương Trình Đào Tạo Tại Moly Course?
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-600 dark:text-slate-300 sm:text-base">
            Moly Course xây dựng giải pháp học tập tích hợp: kết hợp bài giảng chuyên sâu, hệ sinh thái luyện thi LMS thông minh và cố vấn hồ sơ du học, giúp bạn tiết kiệm 40% thời gian ôn luyện mà vẫn đạt kết quả cao nhất.
          </p>
        </div>

        <div className="mt-8 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {highlights.map((item) => {
            const Icon = item.icon;
            return (
              <div
                key={item.title}
                className="rounded-2xl border border-slate-200/80 bg-slate-50/70 p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-blue-200 hover:bg-white hover:shadow-md dark:border-slate-800 dark:bg-slate-800/60 dark:hover:border-blue-500/30 dark:hover:bg-slate-800"
              >
                <div className="flex items-center justify-between">
                  <div className="flex h-10 w-10 items-center justify-center rounded-xl border border-blue-200/80 bg-blue-50 text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/15 dark:text-blue-400">
                    <Icon className="h-5 w-5" />
                  </div>
                  <span className="rounded-full border border-slate-200 bg-white px-2.5 py-0.5 text-[10px] font-semibold text-slate-600 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-300">
                    {item.badge}
                  </span>
                </div>
                <h3 className="mt-4 text-base font-bold text-slate-900 dark:text-white">
                  {item.title}
                </h3>
                <p className="mt-2 text-xs leading-5 text-slate-600 dark:text-slate-300">
                  {item.desc}
                </p>
              </div>
            );
          })}
        </div>

        <div className="mt-8 flex flex-col items-start justify-between gap-4 rounded-2xl bg-gradient-to-br from-[#0f294a] via-[#163a6b] to-[#1e40af] p-5 text-white shadow-sm dark:from-slate-950 dark:via-[#0f2240] dark:to-blue-950 sm:flex-row sm:items-center sm:p-6">
          <div className="flex items-center gap-3.5">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-blue-100">
              <ShieldCheck className="h-6 w-6" />
            </div>
            <div>
              <h4 className="text-sm font-bold text-white">
                Cam kết chất lượng đào tạo và hỗ trợ học viên 1-1
              </h4>
              <p className="mt-0.5 text-xs text-blue-100/85">
                Kiểm tra đầu vào miễn phí, định hướng lộ trình học phù hợp với từng học viên.
              </p>
            </div>
          </div>
          <a
            href="https://zalo.me/0812352005"
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex shrink-0 items-center gap-2 rounded-xl bg-white px-4 py-2.5 text-xs font-bold text-[#0f294a] shadow-sm transition hover:bg-blue-50"
          >
            <span>Nhận Tư Vấn Lộ Trình Miễn Phí</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </a>
        </div>
      </div>
    </section>
  );
}
