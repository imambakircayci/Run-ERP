'use client';

import Link from 'next/link';
import { ArrowRight, Building2, type LucideIcon, Settings2, SlidersHorizontal } from 'lucide-react';
import { AdminHero, ADMIN_SURFACE, C } from '@/features/admin/adminUi';

type NavCard = {
  href: string;
  title: string;
  description: string;
  icon: LucideIcon;
  tone: { fg: string; bg: string };
};

const NAV_CARDS: NavCard[] = [
  {
    href: '/admin/companies',
    title: 'Şirketler',
    description: 'Kayıtlı tenant firmalarını görüntüleyin, kullanıcı özetlerini inceleyin ve erişimi aktif/pasif yapın.',
    icon: Building2,
    tone: { fg: C.primary, bg: C.primarySoft },
  },
  {
    href: '/admin/settings',
    title: 'Uyarlamalar',
    description: 'TCMB genel kur tablosu gibi tüm tenantları etkileyen sistem ayarlarını buradan yönetin.',
    icon: SlidersHorizontal,
    tone: { fg: C.warning, bg: C.warningSoft },
  },
];

export default function AdminHomePage() {
  return (
    <div className="mx-auto max-w-5xl space-y-3">
      <AdminHero
        eyebrow="Run ERP · Sistem Yönetimi"
        title="Admin paneline hoş geldiniz"
        description="Şirket kayıtları, kullanıcı erişimleri ve genel sistem uyarlamalarını tek yerden yönetin. Başlamak için aşağıdaki bölümlerden birini seçin."
      />

      <div className="grid gap-3 sm:grid-cols-2">
        {NAV_CARDS.map((card) => {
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

      <div className="flex items-start gap-3 rounded-[14px] px-4 py-3.5" style={ADMIN_SURFACE}>
        <div
          className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px]"
          style={{ background: C.primarySoft, color: C.primary }}
        >
          <Settings2 className="h-[18px] w-[18px]" aria-hidden />
        </div>
        <div>
          <div className="text-[13.5px] font-semibold" style={{ color: C.ink }}>
            Sistem yöneticisi alanı
          </div>
          <p className="mt-0.5 text-[12.5px] leading-relaxed" style={{ color: C.ink3 }}>
            Bu panel yalnızca sistem yöneticileri içindir. Yaptığınız değişiklikler tüm müşteri şirketlerini
            etkileyebilir; işlem yapmadan önce kapsamını kontrol edin.
          </p>
        </div>
      </div>
    </div>
  );
}
