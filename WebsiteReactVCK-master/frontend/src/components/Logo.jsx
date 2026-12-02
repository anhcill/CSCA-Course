import { GraduationCap } from 'lucide-react';
import { Link } from 'react-router-dom';

export default function Logo({ isTransparent = false }) {
  return (
    <Link
      to="/"
      aria-label="Moly Course - Trang chủ"
      className="group flex shrink-0 items-center gap-2.5 rounded-xl focus:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
    >
      <span className="relative flex h-10 w-10 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-[#0f294a] via-blue-700 to-blue-600 text-white shadow-md shadow-blue-900/20 transition duration-300 group-hover:-rotate-3 group-hover:scale-105">
        <span className="absolute -right-3 -top-3 h-7 w-7 rounded-full bg-sky-300/40 blur-sm" />
        <GraduationCap className="relative h-5 w-5" aria-hidden="true" />
      </span>
      <span className="leading-none">
        <span className={`block text-base font-black tracking-tight transition-colors sm:text-lg ${isTransparent ? 'text-white' : 'text-slate-900 dark:text-white'}`}>
          Moly
        </span>
        <span className={`mt-1 block text-[9px] font-bold uppercase tracking-[0.2em] transition-colors ${isTransparent ? 'text-blue-200' : 'text-blue-700 dark:text-blue-400'}`}>
          Course
        </span>
      </span>
    </Link>
  );
}
