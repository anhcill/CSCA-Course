import { Link } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FaFacebook, FaTiktok } from 'react-icons/fa6';
import { MessageCircle, Phone } from 'lucide-react';
import Logo from './Logo';

const Footer = () => {
  const { t } = useTranslation();

  const menuItems = [
    { title: t('home'), path: '/' },
    { title: t('courses'), path: '/courses' },
    { title: t('post'), path: '/post' },
    { title: t('about'), path: '/about' },
    { title: t('p&l'), path: '/policy-and-legal' },
  ];

  return (
    <footer className="border-t border-slate-200 bg-white pb-8 pt-14 dark:border-slate-800 dark:bg-[#070b14]/88 dark:backdrop-blur-md">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="grid gap-10 md:grid-cols-2 lg:grid-cols-[1.2fr_.8fr_1fr]">
          <div>
            <Logo />
            <p className="mt-5 max-w-md text-sm leading-7 text-slate-600 dark:text-slate-400">
              {t('about_description')}
            </p>
            <div className="mt-6 flex gap-2.5">
              <a
                href="https://www.tiktok.com/@moly_studio01?_r=1&_t=ZS-98T8bc2zkyS"
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border border-slate-200 p-2.5 text-slate-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-800 dark:text-slate-400 dark:hover:border-blue-500/30 dark:hover:bg-blue-500/15 dark:hover:text-blue-300"
                title="TikTok MOLY COURSE"
              >
                <FaTiktok className="h-5 w-5" aria-hidden="true" />
                <span className="sr-only">TikTok MOLY COURSE</span>
              </a>
              <a
                href="https://www.facebook.com/share/1DLBbQMv47/?mibextid=wwXIfr"
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border border-slate-200 p-2.5 text-slate-500 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-800 dark:text-slate-400 dark:hover:border-blue-500/30 dark:hover:bg-blue-500/15 dark:hover:text-blue-300"
                title="Facebook MOLY COURSE"
              >
                <FaFacebook className="h-5 w-5" aria-hidden="true" />
                <span className="sr-only">Facebook MOLY COURSE</span>
              </a>
            </div>
          </div>

          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-slate-900 dark:text-white">
              {t('categories')}
            </h3>
            <ul className="mt-5 space-y-3">
              {menuItems.map((item) => (
                <li key={item.path}>
                  <Link
                    to={item.path}
                    className="text-sm font-medium text-slate-600 transition hover:text-blue-700 dark:text-slate-400 dark:hover:text-blue-400"
                  >
                    {item.title}
                  </Link>
                </li>
              ))}
            </ul>
          </div>

          <div>
            <h3 className="text-xs font-extrabold uppercase tracking-[0.18em] text-slate-900 dark:text-white">
              {t('contact_info')}
            </h3>
            <div className="mt-5 space-y-3">
              <a
                href="tel:0812352005"
                className="flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-3.5 text-sm font-semibold text-slate-800 transition hover:border-blue-200 hover:bg-blue-50 hover:text-blue-700 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:border-blue-500/30 dark:hover:bg-blue-500/15 dark:hover:text-blue-300"
              >
                <Phone className="h-4 w-4 shrink-0 text-blue-700 dark:text-blue-400" aria-hidden="true" />
                0812352005
              </a>
              <a
                href="https://zalo.me/0812352005"
                target="_blank"
                rel="noreferrer"
                className="flex items-center gap-3 rounded-xl bg-blue-700 p-3.5 text-sm font-bold text-white shadow-sm shadow-blue-700/20 transition hover:bg-blue-800 focus:outline-none focus-visible:ring-4 focus-visible:ring-blue-500/20 dark:bg-blue-600 dark:hover:bg-blue-500"
              >
                <MessageCircle className="h-4 w-4 shrink-0" aria-hidden="true" />
                Tư vấn qua Zalo
              </a>
              <p className="px-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
                Tư vấn chương trình, lộ trình học và thông tin đăng ký qua Zalo 0812352005.
              </p>
            </div>
          </div>
        </div>

        <div className="mt-12 border-t border-slate-200 pt-6 dark:border-slate-800">
          <p className="text-center text-sm text-slate-500 dark:text-slate-400">{t('copyright')}</p>
        </div>
      </div>
    </footer>
  );
};

export default Footer;
