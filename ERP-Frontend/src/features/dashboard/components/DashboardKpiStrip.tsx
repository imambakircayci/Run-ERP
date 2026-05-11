'use client';

import Link from 'next/link';
import { useMemo } from 'react';
import { ArrowRight, BarChart3, BriefcaseBusiness, Building2, Package, Warehouse } from 'lucide-react';
import { cn } from '@/utils/cn';

function hashToSpark(seed: string, pointCount: number, base: number): number[] {
  let h = 0;
  for (let i = 0; i < seed.length; i += 1) {
    h = Math.imul(31, h) + seed.charCodeAt(i);
  }
  const out: number[] = [];
  for (let i = 0; i < pointCount; i += 1) {
    h = (Math.imul(h, 1664525) + 1013904223) | 0;
    const wobble = (Math.abs(h) % 19) - 9;
    out.push(Math.max(14, Math.min(86, base + wobble + (i * 5) % 11 - 5)));
  }
  return out;
}

function DecorativeSparkline({ seed, base = 50 }: { seed: string; base?: number }) {
  const d = useMemo(() => {
    const pts = hashToSpark(seed, 12, base);
    return pts
      .map((y, i) => `${i === 0 ? 'M' : 'L'} ${(i / Math.max(pts.length - 1, 1)) * 100} ${100 - y}`)
      .join(' ');
  }, [seed, base]);

  return (
    <svg
      viewBox="0 0 100 100"
      className="h-10 w-full max-w-[120px] text-primary/70"
      preserveAspectRatio="none"
      aria-hidden
    >
      <path d={d} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" />
    </svg>
  );
}

type KpiCard = {
  key: string;
  label: string;
  hint: string;
  value: string | number | null;
  href: string;
  sparkSeed: string;
  sparkBase: number;
  Icon: typeof Package;
};

type DashboardKpiStripProps = {
  loading: boolean;
  activePartners: number | null;
  materialsCount: number | null;
  materialsCapped: boolean;
  stockLines: number | null;
  activeBoms: number | null;
};

export default function DashboardKpiStrip({
  loading,
  activePartners,
  materialsCount,
  materialsCapped,
  stockLines,
  activeBoms,
}: DashboardKpiStripProps) {
  const matDisplay =
    materialsCount != null ? (materialsCapped ? `${materialsCount}+` : materialsCount) : null;

  const cards: KpiCard[] = [
    {
      key: 'cari',
      label: 'Aktif cari',
      hint: 'Kayıtlı hesaplar',
      value: activePartners,
      href: '/dashboard/cari/liste',
      sparkSeed: 'kpi-cari',
      sparkBase: 52,
      Icon: BriefcaseBusiness,
    },
    {
      key: 'mat',
      label: 'Malzeme kartı',
      hint: 'Ürün ve hizmetler',
      value: matDisplay,
      href: '/dashboard/materials/liste',
      sparkSeed: 'kpi-mat',
      sparkBase: 46,
      Icon: Package,
    },
    {
      key: 'stock',
      label: 'Dolu stok satırı',
      hint: 'Miktarı olan satır',
      value: stockLines,
      href: '/dashboard/stock/bakiyeler',
      sparkSeed: 'kpi-stk',
      sparkBase: 58,
      Icon: Warehouse,
    },
    {
      key: 'bom',
      label: 'Aktif reçete',
      hint: 'Kullanımda BOM',
      value: activeBoms,
      href: '/dashboard/bom/liste',
      sparkSeed: 'kpi-bom',
      sparkBase: 44,
      Icon: Building2,
    },
  ];

  return (
    <section className="rounded-[var(--radius-lg)] border border-border bg-white p-5 shadow-sm">
      <div className="mb-5 flex items-center gap-2.5">
        <div className="flex h-9 w-9 items-center justify-center rounded-[var(--radius-md)] bg-primary-soft text-primary">
          <BarChart3 className="h-4 w-4" aria-hidden />
        </div>
        <div>
          <h2 className="font-display text-lg font-semibold tracking-tight text-text-heading">Genel bakış</h2>
          <p className="text-sm text-text-muted">
            Özet sayılar. Çizgiler görsel; yalnızca büyük rakam gerçek veridir.
          </p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {cards.map((card) => {
          const Icon = card.Icon;
          return (
            <Link
              key={card.key}
              href={card.href}
              className={cn(
                'group flex flex-col gap-3 rounded-[var(--radius-lg)] border border-border bg-slate-50/50 p-4 transition hover:-translate-y-px hover:border-primary/30 hover:bg-white hover:shadow-md',
                'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:ring-offset-2',
              )}
            >
                <div className="flex items-start justify-between gap-2 rounded-[var(--radius-md)] bg-white p-2 ring-1 ring-slate-100">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-primary-soft text-primary ring-1 ring-indigo-100">
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.75} aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text-heading">{card.label}</p>
                    <p className="text-xs text-text-muted">{card.hint}</p>
                  </div>
                </div>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-primary"
                  aria-hidden
                />
              </div>
              <div className="flex items-end justify-between gap-2">
                <div>
                  <p className="font-mono text-2xl font-semibold tabular-nums tracking-tight text-text-heading">
                    {loading ? (
                      <span className="inline-block h-8 w-14 animate-pulse rounded-lg bg-slate-200/80" />
                    ) : (
                      (card.value ?? '—')
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-emerald-600">Tablo güncel</p>
                </div>
                <DecorativeSparkline seed={card.sparkSeed + String(card.value ?? '')} base={card.sparkBase} />
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
