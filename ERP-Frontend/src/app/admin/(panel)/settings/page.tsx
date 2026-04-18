import Link from 'next/link';
import { ArrowRight, Building2, Landmark, Settings2 } from 'lucide-react';
import Card from '@/components/ui/Card';

const settingCards = [
  {
    href: '/admin/settings/partner-code',
    title: 'Partner kodu',
    description: 'Grup bazlı partner kod başlangıçlarını yönetin.',
    icon: Building2,
  },
  {
    href: '/admin/settings/bank-general',
    title: 'Banka (genel)',
    description: 'Genel banka kodu tablosunu düzenleyin.',
    icon: Landmark,
  },
  {
    href: '/admin/settings/genel-kurlar',
    title: 'Genel kurlar',
    description: 'TCMB tarih bazlı kur verisini çekin ve görüntüleyin.',
    icon: Settings2,
  },
];

export default function AdminSettingsPage() {
  return (
    <div className="max-w-6xl space-y-8">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-4">
          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
            <Settings2 className="h-3.5 w-3.5" />
            Uyarlamalar
          </span>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">Admin uyarlamaları</h1>
            <p className="mt-1 text-sm text-white/80">
              Kur, banka ve partner kodu ayarlarını buradan yönetin.
            </p>
          </div>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
        {settingCards.map((item) => (
          <Link key={item.href} href={item.href} className="block">
            <Card className="h-full rounded-2xl border-slate-200/90 p-5 transition hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-sm">
              <div className="flex items-start justify-between gap-3">
                <span className="inline-flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <item.icon className="h-5 w-5" />
                </span>
                <ArrowRight className="h-4 w-4 text-text-muted" />
              </div>
              <h2 className="mt-4 text-base font-semibold text-text-heading">{item.title}</h2>
              <p className="mt-1 text-sm text-text-body">{item.description}</p>
            </Card>
          </Link>
        ))}
      </div>
    </div>
  );
}
