import Link from 'next/link';
import { Building2, ChevronRight, Landmark, Settings2, SlidersHorizontal } from 'lucide-react';

const cards = [
  {
    href: '/admin/settings/partner-code',
    title: 'Partner kodları',
    description: 'Cari hesap grupları için on hanelik önekleri tanımlayın.',
    icon: Building2,
  },
  {
    href: '/admin/settings/bank-general',
    title: 'Banka tanımları',
    description: 'Merkezi banka listesi ve muhasebe kodlarını yönetin.',
    icon: Landmark,
  },
  {
    href: '/admin/settings/genel-kurlar',
    title: 'Genel kurlar',
    description: 'TCMB tarih bazlı kur verisini çekin ve görüntüleyin.',
    icon: Settings2,
  },
] as const;

export default function AdminSettingsDashboardPage() {
  return (
    <div className="max-w-5xl space-y-8">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <SlidersHorizontal className="h-3.5 w-3.5" />
              Sistem ayarları
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Uyarlamalar</h1>
              <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/92">
                Aşağıdaki kısayollardan ilgili ekrana geçin. Değişiklikler kaydedildikten sonra müşteri şirketlerinin
                cari, banka ve kur ekranlarında kullanılır.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div>
        <h2 className="mb-4 text-sm font-semibold uppercase tracking-[0.14em] text-text-muted">Kısayollar</h2>
        <ul className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {cards.map((card) => {
            const Icon = card.icon;
            return (
              <li key={card.href}>
                <Link
                  href={card.href}
                  className="group flex h-full items-start gap-4 rounded-[1.35rem] border border-slate-200/90 bg-white p-5 shadow-[0_18px_45px_rgba(15,23,42,0.06)] ring-1 ring-slate-100/80 transition hover:border-primary/25 hover:shadow-[0_22px_50px_rgba(27,108,242,0.12)]"
                >
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-primary/10 text-primary transition group-hover:bg-primary/15">
                    <Icon className="h-6 w-6" aria-hidden />
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start justify-between gap-2">
                      <span className="text-base font-bold text-text-heading">{card.title}</span>
                      <ChevronRight className="h-5 w-5 shrink-0 text-slate-400 transition group-hover:translate-x-0.5 group-hover:text-primary" />
                    </span>
                    <span className="mt-1.5 block text-sm leading-relaxed text-text-body">{card.description}</span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}
