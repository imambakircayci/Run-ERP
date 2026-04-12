import Link from 'next/link';

const cozumLinks = [
  { href: '#cozumler', label: 'Modül özeti' },
  { href: '#neden', label: 'Avantajlar' },
  { href: '#nasil-calisir', label: 'Başlangıç süreci' },
];

const sirketLinks = [
  { href: '#hakkimizda', label: 'Biz kimiz?' },
  { href: '#guven', label: 'Güven ve altyapı' },
  { href: '#sss', label: 'Sıkça sorulanlar' },
  { href: '#iletisim', label: 'İletişim' },
];

export default function SiteFooter() {
  return (
    <footer className="border-t border-slate-200 bg-[#0f172a] text-slate-300">
      <div className="mx-auto max-w-[1280px] px-4 py-14 sm:px-6 lg:px-8">
        <div className="grid gap-12 md:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-4">
            <p className="text-lg font-bold tracking-tight text-white">RUN ERP</p>
            <p className="max-w-sm text-sm leading-relaxed text-slate-400">
              KOBİ’ler için bulut tabanlı, çok kiracılı yapıda güvenli kurumsal kaynak planlama. Operasyonunuzu tek
              merkezden yönetin; ekibinizle uyumlu, modern bir web deneyimi sunarız.
            </p>
          </div>
          <div>
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Çözümler</p>
            <ul className="space-y-2.5 text-sm">
              {cozumLinks.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className="transition hover:text-white">
                    {item.label}
                  </a>
                </li>
              ))}
              <li>
                <Link href="/login" className="transition hover:text-white">
                  Müşteri girişi
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Kurumsal</p>
            <ul className="space-y-2.5 text-sm">
              {sirketLinks.map((item) => (
                <li key={item.href}>
                  <a href={item.href} className="transition hover:text-white">
                    {item.label}
                  </a>
                </li>
              ))}
              <li>
                <Link href="/register" className="transition hover:text-white">
                  Şirket başvurusu
                </Link>
              </li>
            </ul>
          </div>
          <div>
            <p className="mb-4 text-xs font-semibold uppercase tracking-[0.2em] text-slate-500">Yasal</p>
            <p className="text-sm leading-relaxed text-slate-400">
              Platform kullanımı, KVKK ve veri işleme süreçleri sözleşme ve politikalarla düzenlenir. Ayrıntılar için
              bizimle iletişime geçebilirsiniz.
            </p>
          </div>
        </div>
        <div className="mt-12 flex flex-col items-center justify-between gap-4 border-t border-slate-700/80 pt-8 text-center text-sm text-slate-500 sm:flex-row sm:text-left">
          <p>&copy; {new Date().getFullYear()} RUN ERP. Tüm hakları saklıdır.</p>
          <p>Türkiye · KOBİ odaklı bulut ERP</p>
        </div>
      </div>
    </footer>
  );
}
