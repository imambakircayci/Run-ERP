import Link from 'next/link';
import BrandLogo from '@/components/BrandLogo';

const nav = [
  { href: '#rakamlar', label: 'Öne çıkanlar' },
  { href: '#hakkimizda', label: 'Hakkımızda' },
  { href: '#cozumler', label: 'Çözümler' },
  { href: '#neden', label: 'Neden biz?' },
  { href: '#nasil-calisir', label: 'Nasıl çalışır?' },
  { href: '#sss', label: 'SSS' },
  { href: '#iletisim', label: 'İletişim' },
];

export default function SiteHeader() {
  return (
    <header className="sticky top-0 z-50 border-b border-slate-200/90 bg-white/95 shadow-[0_1px_0_rgba(15,23,42,0.06)] backdrop-blur-md">
      <div className="mx-auto flex h-[4.25rem] max-w-[1280px] items-center justify-between gap-3 px-4 sm:px-6 lg:px-8">
        <Link href="/" className="min-w-0 shrink">
          <BrandLogo compact showSubtitle subtitle="Bulut tabanlı ERP" />
        </Link>

        <nav className="hidden items-center gap-0.5 xl:flex" aria-label="Ana menü">
          {nav.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="rounded-lg px-2.5 py-2 text-sm font-medium text-slate-700 transition hover:bg-slate-100 hover:text-slate-900"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2 sm:gap-3">
          <Link
            href="/login"
            className="rounded-xl px-3 py-2 text-sm font-semibold text-slate-800 transition hover:bg-slate-100 sm:px-4"
          >
            Giriş
          </Link>
          <Link
            href="/register"
            className="rounded-xl bg-gradient-to-r from-[#002d62] to-[#0066cc] px-3 py-2 text-sm font-semibold text-white shadow-md transition hover:brightness-105 hover:shadow-lg sm:px-5"
          >
            Ücretsiz başvuru
          </Link>
        </div>
      </div>
      <nav
        className="border-t border-slate-100 bg-slate-50/95 xl:hidden"
        aria-label="Sayfa bölümleri"
      >
        <div className="mx-auto flex max-w-[1280px] gap-1.5 overflow-x-auto px-4 py-2.5 sm:px-6">
          {nav.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="shrink-0 rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 shadow-sm"
            >
              {item.label}
            </a>
          ))}
        </div>
      </nav>
    </header>
  );
}
