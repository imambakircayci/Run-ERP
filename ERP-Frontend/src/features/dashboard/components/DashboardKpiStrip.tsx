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

function DecorativeSparkline({ seed, base = 50, color }: { seed: string; base?: number; color: string }) {
  const { d, fillD, gradId } = useMemo(() => {
    const pts = hashToSpark(seed, 12, base);
    const line = pts
      .map((y, i) => `${i === 0 ? 'M' : 'L'} ${(i / Math.max(pts.length - 1, 1)) * 100} ${100 - y}`)
      .join(' ');
    return {
      d: line,
      fillD: `${line} L 100 100 L 0 100 Z`,
      gradId: `kpiSpark-${seed.replace(/[^a-z0-9]/gi, '')}`,
    };
  }, [seed, base]);

  return (
    <svg
      viewBox="0 0 100 100"
      className="h-10 w-full max-w-[120px]"
      preserveAspectRatio="none"
      aria-hidden
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={color} stopOpacity="0.28" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <path d={fillD} fill={`url(#${gradId})`} stroke="none" />
      <path d={d} fill="none" stroke={color} strokeWidth={2} vectorEffect="non-scaling-stroke" />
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
  sparkColor: string;
  /** sol şerit (metric stripe) gradient'i */
  stripe: string;
  iconBg: string;
  iconColor: string;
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
      href: '/dashboard/cari',
      sparkSeed: 'kpi-cari',
      sparkBase: 52,
      sparkColor: '#0066cc',
      stripe: 'linear-gradient(180deg,#00a8e8,#0066cc)',
      iconBg: 'var(--primary-soft)',
      iconColor: 'var(--primary)',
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
      sparkColor: '#16a34a',
      stripe: 'linear-gradient(180deg,#34d399,#16a34a)',
      iconBg: '#dcfce7',
      iconColor: '#15803d',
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
      sparkColor: '#d97706',
      stripe: 'linear-gradient(180deg,#fbbf24,#d97706)',
      iconBg: '#fef3c7',
      iconColor: '#b45309',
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
      sparkColor: '#7c3aed',
      stripe: 'linear-gradient(180deg,#a78bfa,#7c3aed)',
      iconBg: '#ede9fe',
      iconColor: '#6d28d9',
      Icon: Building2,
    },
  ];

  return (
    <section className="surface-panel rounded-[var(--radius-xl)] p-5 sm:p-6">
      <div className="mb-5 flex items-center gap-2.5">
        <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary ring-1 ring-primary/10">
          <BarChart3 className="h-5 w-5" aria-hidden />
        </div>
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Özet</p>
          <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-text-heading">Genel bakış</h2>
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
                'group relative flex flex-col gap-3 overflow-hidden rounded-[var(--radius-lg)] border border-border-soft bg-white/80 p-4 backdrop-blur transition',
                'hover:-translate-y-0.5 hover:border-primary/25 hover:shadow-[0_18px_45px_rgba(8,31,72,0.10)]',
                'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:ring-offset-2',
              )}
            >
              <span
                aria-hidden
                className="absolute inset-y-0 left-0 w-1"
                style={{ background: card.stripe }}
              />
              <div className="flex items-start justify-between gap-2 pl-2">
                <div className="flex min-w-0 items-center gap-2.5">
                  <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl shadow-inner"
                    style={{ background: card.iconBg, color: card.iconColor }}
                  >
                    <Icon className="h-[18px] w-[18px]" strokeWidth={1.85} aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-text-heading">{card.label}</p>
                    <p className="text-[11px] text-text-muted">{card.hint}</p>
                  </div>
                </div>
                <ArrowRight
                  className="h-4 w-4 shrink-0 text-slate-300 transition group-hover:translate-x-0.5 group-hover:text-primary"
                  aria-hidden
                />
              </div>
              <div className="flex items-end justify-between gap-2 pl-2">
                <div>
                  <p className="font-mono text-[1.625rem] font-semibold tabular-nums tracking-tight text-text-heading">
                    {loading ? (
                      <span className="inline-block h-8 w-14 animate-pulse rounded-lg bg-slate-200/70" />
                    ) : (
                      (card.value ?? '—')
                    )}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-emerald-600">Tablo güncel</p>
                </div>
                <DecorativeSparkline
                  seed={card.sparkSeed + String(card.value ?? '')}
                  base={card.sparkBase}
                  color={card.sparkColor}
                />
              </div>
            </Link>
          );
        })}
      </div>
    </section>
  );
}
