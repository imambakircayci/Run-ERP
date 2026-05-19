'use client';

import Link from 'next/link';
import { ArrowRight, CircleDollarSign, type LucideIcon } from 'lucide-react';
import { AdminHero, ADMIN_SURFACE, C } from '@/features/admin/adminUi';

type SettingCard = {
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
  tone: { fg: string; bg: string };
};

const CARDS: SettingCard[] = [
  {
    href: '/admin/settings/genel-kurlar',
    title: 'Genel kurlar',
    description: 'TCMB kaynaklı, tenant bağımsız genel kur tablosunu tarih bazında çekin ve görüntüleyin.',
    icon: CircleDollarSign,
    tone: { fg: C.success, bg: C.successSoft },
  },
];

export default function AdminSettingsDashboardPage() {
  return (
    <div className="mx-auto max-w-5xl space-y-3">
      <AdminHero
        eyebrow="Sistem Yönetimi · Uyarlamalar"
        title="Sistem uyarlamaları"
        description="Tüm müşteri şirketlerini etkileyen genel sistem ayarları. İlgili bölüme geçmek için aşağıdaki kısayolu kullanın."
      />

      <div className="grid gap-3 sm:grid-cols-2">
        {CARDS.map((card) => {
          const Icon = card.icon;
          return (
            <Link
              key={card.href}
              href={card.href}
              className="group flex flex-col gap-3 rounded-[16px] px-5 py-5 transition hover:-translate-y-0.5"
              style={ADMIN_SURFACE}
            >
              <div className="flex items-start justify-between gap-3">
                <div
                  className="grid h-12 w-12 place-items-center rounded-[12px]"
                  style={{ background: card.tone.bg, color: card.tone.fg }}
                >
                  <Icon className="h-6 w-6" aria-hidden />
                </div>
                <ArrowRight
                  className="h-5 w-5 transition group-hover:translate-x-0.5"
                  style={{ color: C.ink4 }}
                  aria-hidden
                />
              </div>
              <div>
                <div className="text-[16px] font-semibold" style={{ color: C.ink }}>
                  {card.title}
                </div>
                <p className="mt-1 text-[13px] leading-relaxed" style={{ color: C.ink3 }}>
                  {card.description}
                </p>
              </div>
            </Link>
          );
        })}
      </div>
    </div>
  );
}
