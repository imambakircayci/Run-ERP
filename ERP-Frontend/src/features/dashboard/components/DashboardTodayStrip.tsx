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
  className: string;
  iconClass: string;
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
      className: 'border-red-100 bg-gradient-to-br from-red-50 to-white',
      iconClass: 'bg-rose-100 text-rose-600',
      Icon: FileWarning,
    },
    {
      key: 'tasks',
      label: 'Açık görevler',
      hint: 'Atanan + devam eden',
      value: openTasks,
      className: 'border-amber-100 bg-gradient-to-br from-amber-50 to-white',
      iconClass: 'bg-amber-100 text-amber-700',
      Icon: ClipboardList,
    },
    {
      key: 'delayed',
      label: 'Gecikmiş işler',
      hint: 'Tarihi geçen görevler',
      value: delayedTasks,
      className: 'border-indigo-100 bg-gradient-to-br from-indigo-50 to-white',
      iconClass: 'bg-primary-soft text-primary',
      Icon: Truck,
    },
    {
      key: 'po',
      label: 'Açık satınalma',
      hint: 'Açık siparişler',
      value: openPurchaseOrders,
      href: '/dashboard/procurement/siparis',
      className: 'border-emerald-100/90 bg-gradient-to-br from-emerald-50 to-white',
      iconClass: 'bg-emerald-100 text-emerald-700',
      Icon: ShoppingCart,
    },
  ];

  return (
    <section className="rounded-[var(--radius-lg)] border border-border bg-white p-5 shadow-sm">
      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight text-text-heading">Bugün seni bekleyenler</h2>
          <p className="mt-0.5 text-sm text-text-muted">Dört özet; tıklayınca ilgili listeye gidersiniz.</p>
        </div>
        <Link
          href="/dashboard/procurement/siparis"
          className={cn(
            'inline-flex shrink-0 items-center gap-1.5 self-start rounded-[var(--radius-md)] border border-border bg-white px-4 py-2.5 text-sm font-medium text-text-body shadow-sm transition hover:border-primary/30 hover:bg-primary-soft hover:text-primary',
          )}
        >
          Tüm bildirimler
          <ChevronRight className="h-4 w-4 opacity-70" aria-hidden />
        </Link>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.Icon;
          const inner = (
            <div
              className={cn(
                'flex h-full flex-col gap-3 rounded-[var(--radius-lg)] border p-4 shadow-[inset_0_1px_0_rgba(255,255,255,0.85)] transition hover:shadow-md',
                card.className,
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <span
                  className={cn(
                    'flex h-11 w-11 shrink-0 items-center justify-center rounded-xl shadow-sm',
                    card.iconClass,
                  )}
                >
                  <Icon className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                </span>
              </div>
              <p className="text-xs font-medium uppercase tracking-wide text-text-muted">{card.label}</p>
              <p className="font-mono text-3xl font-semibold tabular-nums tracking-tight text-text-heading">
                {loading ? (
                  <span className="inline-block h-10 w-14 animate-pulse rounded-xl bg-white/70" />
                ) : (
                  (card.value ?? '—')
                )}
              </p>
              <p className="text-xs text-text-muted">{card.hint}</p>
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
            <div key={card.key} className="rounded-2xl">
              {inner}
            </div>
          );
        })}
      </div>
    </section>
  );
}
