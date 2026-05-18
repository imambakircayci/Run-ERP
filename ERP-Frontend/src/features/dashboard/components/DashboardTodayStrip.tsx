'use client';

import Link from 'next/link';
import { ChevronRight, ClipboardList, FileWarning, ShoppingCart, Truck } from 'lucide-react';
import { cn } from '@/utils/cn';

export type TodayStripProps = {
  loading: boolean;
  draftReceipts: number | null;
  openPurchaseOrders: number | null;
  openTasks: number;
  delayedTasks: number;
};

type StripCard = {
  key: string;
  label: string;
  hint: string;
  value: number | null;
  href?: string;
  /** sol şerit (metric stripe) gradient'i ve ikon rengi */
  stripe: string;
  iconBg: string;
  iconColor: string;
  Icon: typeof ShoppingCart;
};

export default function DashboardTodayStrip({
  loading,
  draftReceipts,
  openPurchaseOrders,
  openTasks,
  delayedTasks,
}: TodayStripProps) {
  const cards: StripCard[] = [
    {
      key: 'draft',
      label: 'Onay / taslak mal kabul',
      hint: 'Kayıt bekliyor olabilir',
      value: draftReceipts,
      href: '/dashboard/procurement/mal-kabul/liste',
      stripe: 'linear-gradient(180deg,#fca5a5,#dc2626)',
      iconBg: '#fee2e2',
      iconColor: '#dc2626',
      Icon: FileWarning,
    },
    {
      key: 'tasks',
      label: 'Açık görevler',
      hint: 'Atanan + devam eden',
      value: openTasks,
      stripe: 'linear-gradient(180deg,#fbbf24,#d97706)',
      iconBg: '#fef3c7',
      iconColor: '#b45309',
      Icon: ClipboardList,
    },
    {
      key: 'delayed',
      label: 'Gecikmiş işler',
      hint: 'Tarihi geçen görevler',
      value: delayedTasks,
      stripe: 'linear-gradient(180deg,#00a8e8,#0066cc)',
      iconBg: 'var(--primary-soft)',
      iconColor: 'var(--primary)',
      Icon: Truck,
    },
    {
      key: 'po',
      label: 'Açık satınalma',
      hint: 'Açık siparişler',
      value: openPurchaseOrders,
      href: '/dashboard/procurement/siparis',
      stripe: 'linear-gradient(180deg,#34d399,#16a34a)',
      iconBg: '#dcfce7',
      iconColor: '#15803d',
      Icon: ShoppingCart,
    },
  ];

  return (
    <section className="surface-panel rounded-[var(--radius-xl)] p-5 sm:p-6">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Bugün</p>
          <h2 className="mt-1.5 text-lg font-semibold tracking-tight text-text-heading">Bugün seni bekleyenler</h2>
          <p className="mt-0.5 text-sm text-text-muted">Dört özet; tıklayınca ilgili listeye gidersiniz.</p>
        </div>
        <Link
          href="/dashboard/procurement/siparis"
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 self-start rounded-xl border border-border-soft bg-white/80 px-3.5 py-2 text-sm font-medium text-text-body backdrop-blur transition hover:border-primary/30 hover:bg-primary-soft hover:text-primary',
          )}
        >
          Tüm bildirimler
          <ChevronRight className="h-4 w-4 opacity-70" aria-hidden />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.Icon;
          const inner = (
            <div
              className={cn(
                'relative h-full overflow-hidden rounded-[var(--radius-lg)] border border-border-soft bg-white/80 p-4 backdrop-blur transition',
                'hover:-translate-y-0.5 hover:shadow-[0_18px_45px_rgba(8,31,72,0.10)]',
              )}
            >
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 w-1"
                style={{ background: card.stripe }}
              />
              <div className="flex items-start justify-between gap-3 pl-2">
                <div className="min-w-0">
                  <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">
                    {card.label}
                  </p>
                  <p className="mt-2 font-mono text-3xl font-semibold tabular-nums tracking-tight text-text-heading">
                    {loading ? (
                      <span className="inline-block h-9 w-14 animate-pulse rounded-lg bg-slate-200/70" />
                    ) : (
                      (card.value ?? '—')
                    )}
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted">{card.hint}</p>
                </div>
                <span
                  className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-inner"
                  style={{ background: card.iconBg, color: card.iconColor }}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.85} aria-hidden />
                </span>
              </div>
            </div>
          );

          return card.href ? (
            <Link
              key={card.key}
              href={card.href}
              className="block rounded-[var(--radius-lg)] focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:ring-offset-2"
            >
              {inner}
            </Link>
          ) : (
            <div key={card.key}>{inner}</div>
          );
        })}
      </div>
    </section>
  );
}
