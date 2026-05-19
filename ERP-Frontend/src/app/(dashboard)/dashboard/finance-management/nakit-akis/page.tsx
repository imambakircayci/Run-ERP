'use client';

/**
 * Nakit Akış — HTML mock (screens-finans.jsx → NakitAkisScreen) ile birebir.
 *
 * Yapı:
 *   - Page banner (eyebrow + başlık + inline stats: bugünkü likidite / 4 hafta / 8 hafta)
 *   - 4 KPI: 8 haftalık tahsilat, 8 haftalık ödeme, Net pozisyon, Likidite oranı
 *   - Haftalık akış kartı (SVG bar+line chart: tahsilat/ödeme bar, likidite çizgisi)
 *   - 2 kolonlu alt: Vadesi yaklaşan çekler + Likidite dağılımı (banka + kasa bar)
 *
 * Backend (mevcut uçlar):
 *   - GET /api/v1/accounting/bank-accounts (+ voucher-balance-summary)
 *   - GET /api/v1/accounting/cash-journals (+ voucher-balance-summary)
 *   - GET /api/v1/checks?status=portfoy / ibrazda
 *   - GET /api/v1/voucher-entries (geçmiş dönem akışı; ileriye dönük projeksiyon
 *     için sunucu tarafı endpoint yoktur → 8 haftalık akış geçmiş verilerden
 *     örneklem niteliğindedir).
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeft,
  ArrowRight,
  Landmark,
  RotateCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  getBankAccountVoucherBalanceSummary,
  getCashJournalVoucherBalanceSummary,
  listBankAccounts,
  listCashJournals,
  type BankAccountRow,
  type CashJournalRow,
} from '@/features/finance/services/accountingSetupApi';
import { listChecks, type CheckRow } from '@/features/cek/services/checkApi';
import { listVoucherEntries, type VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';

/* ------------------------- helpers ------------------------- */

function fmtMoney(value: number, currency: string = 'TRY'): string {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${value.toFixed(0)} ${currency}`;
  }
}

function fmtMoneyShort(v: number): string {
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(0)}k`;
  return v.toFixed(0);
}

function daysFromToday(isoDate: string): number {
  const d = new Date(isoDate);
  const now = new Date();
  now.setHours(0, 0, 0, 0);
  d.setHours(0, 0, 0, 0);
  return Math.floor((d.getTime() - now.getTime()) / (1000 * 60 * 60 * 24));
}

function fmtDateShort(iso: string): string {
  try {
    return new Date(iso).toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit' });
  } catch {
    return iso;
  }
}

/** Week start (Monday) in YYYY-WW form for grouping. */
function weekKey(d: Date): string {
  const day = d.getDay() || 7;
  const start = new Date(d);
  start.setDate(d.getDate() - (day - 1));
  start.setHours(0, 0, 0, 0);
  return start.toISOString().slice(0, 10);
}

function addWeeks(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n * 7);
  return out;
}

type WeekRow = { weekStart: Date; label: string; inflow: number; outflow: number };

/* =========================== PAGE =========================== */

export default function NakitAkisPage() {
  const [banks, setBanks] = useState<BankAccountRow[]>([]);
  const [cashes, setCashes] = useState<CashJournalRow[]>([]);
  const [bankBal, setBankBal] = useState<Record<string, number>>({});
  const [cashBal, setCashBal] = useState<Record<string, number>>({});
  const [checks, setChecks] = useState<CheckRow[]>([]);
  const [vouchers, setVouchers] = useState<VoucherEntryResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [bas, cjs, bBal, cBal, portfoy, ibrazda, vEnt] = await Promise.all([
        listBankAccounts().catch(() => []),
        listCashJournals().catch(() => []),
        getBankAccountVoucherBalanceSummary().catch(() => []),
        getCashJournalVoucherBalanceSummary().catch(() => []),
        listChecks({ status: 'portfoy' }).catch(() => []),
        listChecks({ status: 'ibrazda' }).catch(() => []),
        listVoucherEntries({ limit: 500 }).catch(() => []),
      ]);
      setBanks(bas.filter((b) => b.is_active));
      setCashes(cjs.filter((c) => c.is_active));
      const bMap: Record<string, number> = {};
      for (const r of bBal) bMap[r.bank_account_id] = Number.parseFloat(r.bakiye) || 0;
      const cMap: Record<string, number> = {};
      for (const r of cBal) cMap[r.cash_journal_id] = Number.parseFloat(r.bakiye) || 0;
      setBankBal(bMap);
      setCashBal(cMap);
      setChecks([...portfoy, ...ibrazda]);
      setVouchers(vEnt);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Nakit akış verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /* ------------ derived ------------ */
  /** TL likidite: sadece TRY hesaplar (yaklaşıklık yapmadan). */
  const liquidity = useMemo(() => {
    let sum = 0;
    for (const b of banks) {
      if ((b.currency_code ?? 'TRY').toUpperCase() === 'TRY') sum += bankBal[b.id] ?? 0;
    }
    for (const c of cashes) {
      if (c.currency_code.toUpperCase() === 'TRY') sum += cashBal[c.id] ?? 0;
    }
    return sum;
  }, [banks, cashes, bankBal, cashBal]);

  /** 8 hafta projeksiyon — geçmiş 4 hafta + gelecek 4 hafta birleşik. */
  const weeks = useMemo<WeekRow[]>(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const out: WeekRow[] = [];
    /** Geçmiş 4 hafta — gerçek voucher verisi. */
    for (let i = -4; i < 0; i++) {
      const start = addWeeks(today, i);
      const key = weekKey(start);
      let inflow = 0;
      let outflow = 0;
      for (const v of vouchers) {
        const vk = weekKey(new Date(v.document_date));
        if (vk !== key) continue;
        const amt = Number.parseFloat(v.amount_local) || 0;
        if (v.dc_indicator === 'A') inflow += amt;
        else if (v.dc_indicator === 'B') outflow += amt;
      }
      out.push({
        weekStart: start,
        label: fmtDateShort(start.toISOString()),
        inflow,
        outflow,
      });
    }
    /** Gelecek 4 hafta — vadesi yaklaşan çekler tahsilat tarafına eklenir. */
    for (let i = 0; i < 4; i++) {
      const start = addWeeks(today, i);
      const end = addWeeks(today, i + 1);
      let inflow = 0;
      const outflow = 0;
      for (const ch of checks) {
        const d = new Date(ch.due_date);
        if (d >= start && d < end && ch.type === 'alinan') {
          inflow += Number.parseFloat(ch.amount) || 0;
        }
      }
      out.push({
        weekStart: start,
        label: fmtDateShort(start.toISOString()),
        inflow,
        outflow,
      });
    }
    return out;
  }, [vouchers, checks]);

  const totals8w = useMemo(() => {
    let inflow = 0;
    let outflow = 0;
    for (const w of weeks) {
      inflow += w.inflow;
      outflow += w.outflow;
    }
    return { inflow, outflow, net: inflow - outflow };
  }, [weeks]);

  /** Projeksiyon (likidite çizgisi) — başlangıç bugünkü likidite, her hafta net etki eklenir. */
  const projection = useMemo(() => {
    const arr: number[] = [];
    let running = liquidity;
    for (const w of weeks) {
      running = running + w.inflow - w.outflow;
      arr.push(running);
    }
    return arr;
  }, [liquidity, weeks]);

  const upcomingChecks = useMemo(() => {
    const list = [...checks].sort(
      (a, b) => new Date(a.due_date).getTime() - new Date(b.due_date).getTime(),
    );
    return list.slice(0, 6);
  }, [checks]);

  /* ============================ UI ============================ */
  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/finance-management"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Finans yönetimine dön
      </Link>

      {/* ============ Page banner ============ */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Finans Yönetimi
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <TrendingUp className="h-7 w-7 opacity-80" /> Nakit akış projeksiyonu
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Önümüzdeki 8 hafta için beklenen tahsilat, ödeme ve çek vade etkilerini görerek likiditenizi
              planlayın. Geçmiş 4 hafta gerçekleşen veriden, gelecek 4 hafta vadesi yaklaşan çeklerden türetilir.
            </p>
            <div className="mt-3 grid max-w-2xl grid-cols-3 gap-5">
              <Stat label="Bugünkü likidite" value={loading ? '…' : fmtMoney(liquidity)} mono />
              <Stat
                label="4 hafta sonu"
                value={loading ? '…' : fmtMoney(projection[3] ?? liquidity)}
                mono
              />
              <Stat
                label="8 hafta sonu"
                value={loading ? '…' : fmtMoney(projection[projection.length - 1] ?? liquidity)}
                mono
              />
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <RotateCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
            </button>
          </div>
        </div>
      </div>

      {/* ============ KPI cards ============ */}
      <section className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        <KpiCard
          tone="success"
          label="8 haftalık tahsilat"
          value={loading ? '…' : fmtMoney(totals8w.inflow)}
          sub="Çek + havale + nakit"
        />
        <KpiCard
          tone="danger"
          label="8 haftalık ödeme"
          value={loading ? '…' : fmtMoney(totals8w.outflow)}
          sub="Tedarikçi + maaş + vergi"
        />
        <KpiCard
          tone="info"
          label="Net pozisyon"
          value={loading ? '…' : fmtMoney(totals8w.net)}
          sub={totals8w.net >= 0 ? 'Pozitif' : 'Negatif'}
        />
        <KpiCard
          tone="accent"
          label="Likidite oranı"
          value={
            loading
              ? '…'
              : totals8w.outflow > 0
                ? `${(liquidity / totals8w.outflow).toFixed(2)}x`
                : '∞'
          }
          sub="Likidite ÷ 8h ödeme"
        />
      </section>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* ============ Chart card ============ */}
      <div className="surface-panel rounded-[14px] px-5 py-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[14px] font-semibold text-[color:var(--ink)]">Haftalık akış</div>
            <div className="mt-0.5 text-[12px] text-[color:var(--ink-3)]">
              Geçmiş 4 + gelecek 4 hafta · {weeks[0]?.label} — {weeks[weeks.length - 1]?.label}
            </div>
          </div>
          <div className="flex items-center gap-3 text-[12px] text-[color:var(--ink-3)]">
            <LegendDot color="#16a34a" label="Tahsilat" />
            <LegendDot color="#dc2626" label="Ödeme" />
            <LegendLine color="#2563eb" label="Likidite" />
          </div>
        </div>
        <div className="mt-3">
          <CashflowChart weeks={weeks} projection={projection} liquidity={liquidity} />
        </div>
      </div>

      {/* ============ 2 col: Upcoming + Liquidity ============ */}
      <div className="grid gap-3.5 lg:grid-cols-[1.4fr_1fr]">
        {/* Upcoming checks */}
        <div className="surface-panel rounded-[14px] px-5 py-4">
          <div className="mb-3 flex items-center justify-between">
            <div className="text-[14px] font-semibold text-[color:var(--ink)]">Vadesi yaklaşan çekler</div>
            <Link
              href="/dashboard/cek/liste"
              className="inline-flex items-center gap-1 text-[12px] font-medium text-[color:var(--primary)] hover:underline"
            >
              Çek yönetimi <ArrowRight className="h-3 w-3" />
            </Link>
          </div>
          {loading ? (
            <div className="py-10 text-center text-[12.5px] text-[color:var(--ink-3)]">Yükleniyor…</div>
          ) : upcomingChecks.length === 0 ? (
            <div className="py-10 text-center text-[12.5px] text-[color:var(--ink-3)]">
              Vadesi yaklaşan çek yok.
            </div>
          ) : (
            <div className="divide-y divide-[color:var(--border-soft)]">
              {upcomingChecks.map((c) => {
                const days = daysFromToday(c.due_date);
                const tone: 'danger' | 'warning' | 'info' =
                  days < 0 ? 'danger' : days <= 3 ? 'warning' : 'info';
                return (
                  <div key={c.id} className="flex items-center gap-3 py-2.5">
                    <span
                      aria-hidden
                      className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] bg-[color:var(--primary-soft,#e0f2fe)] text-[11px] font-bold text-[color:var(--primary-strong)]"
                    >
                      {c.drawer.slice(0, 2).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-medium text-[color:var(--ink)]">
                        {c.drawer}
                      </div>
                      <div className="mt-px text-[11px] text-[color:var(--ink-3)]">
                        {c.code} · Çek no {c.no}
                      </div>
                    </div>
                    <div className="text-right">
                      <div className="font-mono text-[13px] font-semibold tabular-nums text-[color:var(--ink)]">
                        {fmtMoney(Number.parseFloat(c.amount) || 0, c.currency_code)}
                      </div>
                      <div className="mt-1">
                        <DaysTag tone={tone} days={days} />
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Liquidity distribution */}
        <div className="surface-panel rounded-[14px] px-5 py-4">
          <div className="mb-3 text-[14px] font-semibold text-[color:var(--ink)]">Likidite dağılımı</div>
          {loading ? (
            <div className="py-10 text-center text-[12.5px] text-[color:var(--ink-3)]">Yükleniyor…</div>
          ) : (
            <div className="space-y-3">
              {banks
                .filter((b) => (b.currency_code ?? 'TRY').toUpperCase() === 'TRY')
                .slice(0, 4)
                .map((b) => {
                  const bal = bankBal[b.id] ?? 0;
                  const pct = liquidity > 0 ? Math.max(0, (bal / liquidity) * 100) : 0;
                  return (
                    <LiquidityRow
                      key={b.id}
                      icon={<Landmark className="h-3.5 w-3.5" />}
                      label={`${b.bank_name || 'Banka'} · ${b.name}`}
                      value={fmtMoney(bal, b.currency_code ?? 'TRY')}
                      pct={pct}
                      gradient="linear-gradient(90deg,#0066cc,#00a8e8)"
                    />
                  );
                })}
              {(() => {
                const cashSum = cashes
                  .filter((c) => c.currency_code.toUpperCase() === 'TRY')
                  .reduce((s, c) => s + (cashBal[c.id] ?? 0), 0);
                const pct = liquidity > 0 ? Math.max(0, (cashSum / liquidity) * 100) : 0;
                return (
                  <LiquidityRow
                    icon={<Wallet className="h-3.5 w-3.5" />}
                    label="Kasa (TL)"
                    value={fmtMoney(cashSum, 'TRY')}
                    pct={pct}
                    gradient="linear-gradient(90deg,#f59e0b,#fbbf24)"
                  />
                );
              })()}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

/* ============================ Chart ============================ */

function CashflowChart({
  weeks,
  projection,
  liquidity,
}: {
  weeks: WeekRow[];
  projection: number[];
  liquidity: number;
}) {
  const W = 900;
  const H = 260;
  const padL = 50;
  const padR = 50;
  const padT = 20;
  const padB = 40;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const barW = innerW / Math.max(1, weeks.length);
  const maxVal = Math.max(1, ...weeks.flatMap((w) => [w.inflow, w.outflow]));
  const allLine = [liquidity, ...projection];
  const lineMax = Math.max(1, ...allLine) * 1.1;
  const lineMin = Math.min(0, ...allLine) * 1.1;
  const lineRange = Math.max(1, lineMax - lineMin);
  const yLine = (v: number) => padT + innerH - ((v - lineMin) / lineRange) * innerH;

  return (
    <svg width="100%" viewBox={`0 0 ${W} ${H}`} style={{ maxHeight: 280 }}>
      {/* y axis grid */}
      {[0, 0.25, 0.5, 0.75, 1].map((p, i) => {
        const y = padT + innerH * (1 - p);
        return (
          <g key={p}>
            <line
              x1={padL}
              x2={W - padR}
              y1={y}
              y2={y}
              stroke="rgba(15,45,98,.08)"
              strokeDasharray={i === 0 ? '' : '3 3'}
            />
            <text x={padL - 8} y={y + 4} fontSize="10" fill="#94a3b8" textAnchor="end">
              {fmtMoneyShort(maxVal * p)}
            </text>
          </g>
        );
      })}

      {/* Bars */}
      {weeks.map((w, i) => {
        const cx = padL + barW * i + barW / 2;
        const inH = (w.inflow / maxVal) * innerH;
        const outH = (w.outflow / maxVal) * innerH;
        const barEach = Math.min(18, barW * 0.35);
        return (
          <g key={`${w.label}-${i}`}>
            <rect
              x={cx - barEach - 2}
              y={padT + innerH - inH}
              width={barEach}
              height={inH}
              rx={3}
              fill="#16a34a"
              opacity={0.85}
            />
            <rect
              x={cx + 2}
              y={padT + innerH - outH}
              width={barEach}
              height={outH}
              rx={3}
              fill="#dc2626"
              opacity={0.85}
            />
            <text x={cx} y={H - padB + 18} fontSize="11" fill="#64748b" textAnchor="middle">
              {w.label}
            </text>
          </g>
        );
      })}

      {/* Liquidity line */}
      <polyline
        fill="none"
        stroke="#2563eb"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={allLine.map((v, i) => `${padL + barW * i},${yLine(v)}`).join(' ')}
      />
      {allLine.map((v, i) => (
        <circle
          key={`pt-${i}`}
          cx={padL + barW * i}
          cy={yLine(v)}
          r="3.5"
          fill="#fff"
          stroke="#2563eb"
          strokeWidth="2"
        />
      ))}
    </svg>
  );
}

/* ============================ Sub-components ============================ */

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/55">{label}</div>
      <div
        className={`mt-0.5 text-[15px] font-semibold text-white ${mono ? 'font-mono tabular-nums' : ''}`}
      >
        {value}
      </div>
    </div>
  );
}

function KpiCard({
  tone,
  label,
  value,
  sub,
}: {
  tone: 'accent' | 'success' | 'info' | 'warning' | 'danger';
  label: string;
  value: string;
  sub: string;
}) {
  const stripe = {
    accent: 'linear-gradient(180deg,#60a5fa,#2563eb)',
    success: 'linear-gradient(180deg,#34d399,#16a34a)',
    info: 'linear-gradient(180deg,#7dd3fc,#0284c7)',
    warning: 'linear-gradient(180deg,#fbbf24,#d97706)',
    danger: 'linear-gradient(180deg,#f87171,#dc2626)',
  }[tone];
  return (
    <div className="surface-panel metric-card relative overflow-hidden rounded-[14px] p-4 pl-5">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: stripe }} />
      <p className="pl-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[color:var(--ink-3)]">
        {label}
      </p>
      <p className="pl-1 mt-1.5 font-mono text-[20px] font-semibold tabular-nums leading-tight text-[color:var(--ink)]">
        {value}
      </p>
      <p className="pl-1 mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">{sub}</p>
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
      {label}
    </span>
  );
}

function LegendLine({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="h-0.5 w-3.5" style={{ background: color }} />
      {label}
    </span>
  );
}

function DaysTag({ tone, days }: { tone: 'danger' | 'warning' | 'info'; days: number }) {
  const palette = {
    danger: { bg: 'bg-red-50', fg: 'text-red-700', ring: 'ring-red-200/60' },
    warning: { bg: 'bg-amber-50', fg: 'text-amber-800', ring: 'ring-amber-200/60' },
    info: { bg: 'bg-sky-50', fg: 'text-sky-800', ring: 'ring-sky-200/60' },
  }[tone];
  const text =
    days < 0 ? `${Math.abs(days)} gün geçti` : days === 0 ? 'Bugün' : `${days} gün`;
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-medium ring-1 ${palette.bg} ${palette.fg} ${palette.ring}`}
    >
      {text}
    </span>
  );
}

function LiquidityRow({
  icon,
  label,
  value,
  pct,
  gradient,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  pct: number;
  gradient: string;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[12.5px]">
        <span className="inline-flex items-center gap-1.5 text-[color:var(--ink-2)]">
          <span className="text-[color:var(--ink-3)]">{icon}</span>
          <span className="truncate">{label}</span>
        </span>
        <span className="font-mono font-semibold tabular-nums text-[color:var(--ink)]">{value}</span>
      </div>
      <div className="h-[6px] overflow-hidden rounded-[3px] bg-[color:var(--neutral-soft,#f1f5f9)]">
        <div
          className="h-full rounded-[3px]"
          style={{ width: `${Math.max(4, Math.min(100, pct))}%`, background: gradient }}
        />
      </div>
    </div>
  );
}
