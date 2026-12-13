/* eslint-disable react-refresh/only-export-components */
import { useState } from 'react';
import { ChevronDown, HelpCircle, Sparkles } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';

export const FAQ_DATA = [
  {
    id: 'csca-exam',
    question: 'Kỳ thi CSCA là gì và Moly Course hỗ trợ luyện thi như thế nào?',
    answer: 'CSCA là kỳ thi đánh giá năng lực chuẩn đầu vào dành cho học sinh, sinh viên có kế hoạch du học tại các trường đại học hàng đầu Trung Quốc. Khóa học tại Moly Course được thiết kế bám sát cấu trúc đề thi thực tế (Toán học, Khoa học & ngôn ngữ), cung cấp ngân hàng bài tập chuyên sâu, giải chi tiết và thi thử trực tiếp trên hệ thống LMS.'
  },
  {
    id: 'beginner-learning',
    question: 'Người mới bắt đầu học tiếng Trung từ con số 0 có theo kịp lộ trình không?',
    answer: 'Hoàn toàn phù hợp. Moly Course xây dựng lộ trình 12 tuần nền tảng HSK 1–2 dành riêng cho người mới bắt đầu: chuẩn hóa phát âm Pinyin, quy tắc ghép thanh điệu, nhận diện chữ Hán căn bản và thực hành phản xạ giao tiếp các chủ đề thông dụng trong đời sống.'
  },
  {
    id: 'lms-features',
    question: 'Hệ thống học tập trực tuyến LMS của Moly Course có những tính năng gì nổi bật?',
    answer: 'Học viên được truy cập không gian học 24/7 với bài giảng chi tiết, hệ thống làm bài tập trắc nghiệm & tự luận chấm điểm tự động, thi thử mô phỏng thời gian phòng thi thật, xem thống kê tiến độ học tập và tham gia các buổi học tương tác cùng giảng viên.'
  },
  {
    id: 'scholarship-support',
    question: 'Moly Course có hỗ trợ tư vấn hồ sơ xin học bổng du học Trung Quốc không?',
    answer: 'Có. Đội ngũ Moly Course hỗ trợ học viên định hướng trường đại học mục tiêu (như ĐH Thanh Hoa, Bắc Đại, Nam Kinh, Vũ Hán,...), tư vấn kế hoạch học tập (Study Plan), rèn luyện phỏng vấn và chuẩn bị trọn bộ hồ sơ xin học bổng Chính phủ (CSC), học bổng Khổng Tử (CIS) và học bổng trường.'
  },
  {
    id: 'how-to-enroll',
    question: 'Làm thế nào để đăng ký học và nhận tư vấn lộ trình cá nhân hóa?',
    answer: 'Bạn có thể chọn khóa học trực tiếp tại mục Khóa Học trên thanh điều hướng hoặc liên hệ trực tiếp qua Zalo/Hotline 0812352005 để được kiểm tra trình độ đầu vào và tư vấn kế hoạch học tập hoàn toàn miễn phí.'
  }
];

export const FAQ_SCHEMA = {
  '@context': 'https://schema.org',
  '@type': 'FAQPage',
  'mainEntity': FAQ_DATA.map((item) => ({
    '@type': 'Question',
    'name': item.question,
    'acceptedAnswer': {
      '@type': 'Answer',
      'text': item.answer
    }
  }))
};

export default function FAQSection() {
  const [openId, setOpenId] = useState(FAQ_DATA[0].id);

  const toggleItem = (id) => {
    setOpenId((prev) => (prev === id ? null : id));
  };

  return (
    <section
      className="relative overflow-hidden border-t border-slate-200/80 bg-slate-50 py-16 transition-colors dark:border-slate-800/80 dark:bg-transparent sm:py-24"
      id="faq"
    >
      <div className="mx-auto max-w-4xl px-4 sm:px-6 lg:px-8">
        {/* Section Header */}
        <div className="text-center">
          <span className="inline-flex items-center gap-1.5 rounded-full border border-blue-200 bg-blue-50 px-3.5 py-1 text-xs font-bold uppercase tracking-widest text-blue-700 dark:border-blue-500/30 dark:bg-blue-950/40 dark:text-blue-400">
            <Sparkles className="h-3.5 w-3.5" aria-hidden="true" /> Giải đáp thắc mắc
          </span>
          <h2 className="mt-4 text-3xl font-black tracking-tight text-slate-900 dark:text-white sm:text-4xl">
            Câu Hỏi Thường Gặp Về Moly Course
          </h2>
          <p className="mt-3 text-base text-slate-600 dark:text-slate-300 sm:text-lg">
            Những thông tin quan trọng về lộ trình ôn thi CSCA, chứng chỉ tiếng Trung và hệ thống học trực tuyến.
          </p>
        </div>

        {/* Accordion List */}
        <div className="mt-10 space-y-3.5">
          {FAQ_DATA.map((faq, index) => {
            const isOpen = openId === faq.id;
            return (
              <div
                key={faq.id}
                className={`overflow-hidden rounded-2xl border transition-all duration-200 ${
                  isOpen
                    ? 'border-blue-200 bg-white shadow-md shadow-blue-950/5 ring-1 ring-blue-500/15 dark:border-blue-500/40 dark:bg-slate-900 dark:ring-blue-500/20'
                    : 'border-slate-200/80 bg-white shadow-sm hover:border-blue-200 dark:border-slate-800 dark:bg-slate-900 dark:hover:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => toggleItem(faq.id)}
                  aria-expanded={isOpen}
                  className="flex w-full items-center justify-between gap-4 p-5 text-left font-bold transition focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-blue-500/30 sm:p-6"
                >
                  <span className="flex items-center gap-3 text-base text-slate-900 dark:text-white sm:text-lg">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-black transition-colors ${
                        isOpen
                          ? 'bg-blue-700 text-white dark:bg-blue-600 dark:text-white'
                          : 'bg-blue-50 text-blue-700 dark:bg-blue-950/60 dark:text-blue-400'
                      }`}
                    >
                      0{index + 1}
                    </span>
                    {faq.question}
                  </span>
                  <ChevronDown
                    className={`h-5 w-5 shrink-0 transition-transform duration-300 ${
                      isOpen
                        ? 'rotate-180 text-blue-700 dark:text-blue-400'
                        : 'text-slate-400 dark:text-slate-500'
                    }`}
                  />
                </button>

                <AnimatePresence initial={false}>
                  {isOpen && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.25, ease: 'easeInOut' }}
                    >
                      <div className="border-t border-slate-100 px-5 pb-5 pt-3.5 text-sm leading-relaxed text-slate-600 dark:border-slate-800 dark:text-slate-300 sm:px-6 sm:pb-6 sm:text-base">
                        {faq.answer}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>

        {/* Bottom Support Banner */}
        <div className="mt-10 rounded-2xl border border-slate-200/80 bg-white p-6 text-center shadow-sm dark:border-slate-800 dark:bg-slate-900 sm:p-8">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-400">
            <HelpCircle className="h-6 w-6" aria-hidden="true" />
          </div>
          <h3 className="mt-4 text-lg font-bold text-slate-900 dark:text-white">
            Bạn còn thắc mắc khác chưa được giải đáp?
          </h3>
          <p className="mx-auto mt-1.5 max-w-xl text-sm text-slate-600 dark:text-slate-300">
            Đội ngũ chuyên viên Moly Course luôn sẵn sàng giải đáp và tư vấn lộ trình phù hợp với mục tiêu của bạn.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-3">
            <a
              href="https://zalo.me/0812352005"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 rounded-xl bg-blue-700 px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-blue-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20 active:scale-95 dark:bg-blue-600 dark:hover:bg-blue-500"
            >
              Tư Vấn Zalo Miễn Phí
            </a>
            <a
              href="tel:0812352005"
              className="inline-flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-5 py-2.5 text-sm font-bold text-slate-800 transition hover:border-blue-200 hover:bg-blue-50/70 hover:text-blue-700 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-200 dark:hover:border-blue-500/40 dark:hover:bg-slate-700"
            >
              Hotline: 0812 352 005
            </a>
          </div>
        </div>
      </div>
    </section>
  );
}
