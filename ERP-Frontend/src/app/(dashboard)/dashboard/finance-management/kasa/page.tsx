'use client';

/**
 * Kasa Listesi — HTML mock (BankaHesaplariScreen pattern'i, kasa için)
 *
 * Tüm kasa defterlerini kart grid olarak listeler. Kart tıklanınca
 * /kasa/defter?cash_journal_id=<id> rotasına gidip defter hareketlerini gösterir.
 *
 * Backend API:
 *   - GET /api/v1/accounting/cash-journals
 *   - GET /api/v1/accounting/cash-journals/voucher-balance-summary
 *   - GET /api/v1/accounting/branches
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowRight,
  Plus,
  RotateCw,
  Search,
  Settings2,
  Wallet,
} from 'lucide-react';
import {
  getCashJournalVoucherBalanceSummary,
  listBranches,
  listCashJournals,
  type AccountingBranch,
  type CashJournalRow,
  type CashJournalVoucherBalanceRow,
} from '@/features/finance/services/accountingSetupApi';

/* ------------------------- helpers ------------------------- */

function fmtMoney(value: number, currency: string = 'TRY'): string {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

/** Yaklaşık TL karşılığı için sabit kur — gerçek FX servisi yokken UI yaklaşığı. */
const FX_TO_TRY: Record<string, number> = { TRY: 1, USD: 34, EUR: 37 };

type ChipId = 'hepsi' | 'TRY' | 'USD' | 'EUR' | 'pasif';

/* =========================== PAGE =========================== */

export default function KasaListesiPage() {
  const router = useRouter();
  const [journals, setJournals] = useState<CashJournalRow[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<ChipId>('hepsi');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [list, bal, brs] = await Promise.all([
        listCashJournals(),
        getCashJournalVoucherBalanceSummary().catch(() => [] as CashJournalVoucherBalanceRow[]),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      setJournals(list);
      const map: Record<string, number> = {};
      for (const b of bal) map[b.cash_journal_id] = Number.parseFloat(b.bakiye) || 0;
      setBalances(map);
      setBranches(brs);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Kasa defterleri yüklenemedi.');
      setJournals([]);
      setBalances({});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const branchMap = useMemo(() => Object.fromEntries(branches.map((b) => [b.id, b])), [branches]);

  const totals = useMemo(() => {
    const byCurrency: Record<string, number> = { TRY: 0, USD: 0, EUR: 0 };
    const cntByCurrency: Record<string, number> = { TRY: 0, USD: 0, EUR: 0 };
    let active = 0;
    let pasif = 0;
    for (const c of journals) {
      const cur = c.currency_code.toUpperCase();
      cntByCurrency[cur] = (cntByCurrency[cur] ?? 0) + 1;
      byCurrency[cur] = (byCurrency[cur] ?? 0) + (balances[c.id] ?? 0);
      if (c.is_active) active += 1;
      else pasif += 1;
    }
    const tlEq =
      (byCurrency.TRY ?? 0) +
      (byCurrency.USD ?? 0) * (FX_TO_TRY.USD ?? 1) +
      (byCurrency.EUR ?? 0) * (FX_TO_TRY.EUR ?? 1);
    return { byCurrency, cntByCurrency, tlEq, total: journals.length, active, pasif };
  }, [journals, balances]);

  const filtered = useMemo(() => {
    let list = journals;
    if (chip === 'pasif') list = list.filter((c) => !c.is_active);
    else if (chip !== 'hepsi') list = list.filter((c) => c.currency_code.toUpperCase() === chip);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.journal_number.toLowerCase().includes(q) ||
          (branchMap[c.branch_id]?.name ?? '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [journals, branchMap, chip, query]);

  /* ============================ UI ============================ */
  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      {/* ============ Page banner ============ */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Finans Yönetimi
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <Wallet className="h-7 w-7 opacity-80" /> Kasa listesi
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              İşletmenizin tüm kasa defterlerini tek panelde görüntüleyin. Defter kartına tıklayarak hareket
              tablosuna ve fiş girişine erişin.
            </p>
            <div className="mt-3 grid max-w-2xl grid-cols-3 gap-5">
              <Stat label="Toplam (TL karşılığı)" value={loading ? '…' : fmtMoney(totals.tlEq)} mono />
              <Stat label="Defter sayısı" value={loading ? '…' : String(totals.total)} mono />
              <Stat label="Aktif para birimi" value="TRY · USD · EUR" />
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
            <Link
              href="/dashboard/finance-management/kasa/tanimlar"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <Settings2 className="h-3.5 w-3.5" /> Tanımlar
            </Link>
            <Link
              href="/dashboard/finance-management/kasa/tanimlar"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni Kasa Defteri
            </Link>
          </div>
        </div>
      </div>

      {/* ============ KPI cards ============ */}
      <section className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        <KpiCard
          tone="accent"
          label="TL Defterler"
          value={loading ? '…' : fmtMoney(totals.byCurrency.TRY ?? 0, 'TRY')}
          sub={`${totals.cntByCurrency.TRY ?? 0} defter`}
        />
        <KpiCard
          tone="success"
          label="USD Defterler"
          value={loading ? '…' : fmtMoney(totals.byCurrency.USD ?? 0, 'USD')}
          sub={`${totals.cntByCurrency.USD ?? 0} defter`}
        />
        <KpiCard
          tone="info"
          label="EUR Defterler"
          value={loading ? '…' : fmtMoney(totals.byCurrency.EUR ?? 0, 'EUR')}
          sub={`${totals.cntByCurrency.EUR ?? 0} defter`}
        />
        <KpiCard
          tone="warning"
          label="Toplam Bakiye TL"
          value={loading ? '…' : fmtMoney(totals.tlEq, 'TRY')}
          sub="Güncel kur ile"
        />
      </section>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* ============ Toolbar ============ */}
      <div className="surface-panel flex flex-wrap items-center gap-2.5 rounded-[14px] px-3.5 py-2.5">
        <div className="relative min-w-[240px] flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Defter adı, numara veya şube ara…"
            className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white/85 pl-8 pr-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip active={chip === 'hepsi'} count={totals.total} onClick={() => setChip('hepsi')}>
            Hepsi
          </Chip>
          <Chip active={chip === 'TRY'} count={totals.cntByCurrency.TRY ?? 0} onClick={() => setChip('TRY')}>
            TRY
          </Chip>
          <Chip active={chip === 'USD'} count={totals.cntByCurrency.USD ?? 0} onClick={() => setChip('USD')}>
            USD
          </Chip>
          <Chip active={chip === 'EUR'} count={totals.cntByCurrency.EUR ?? 0} onClick={() => setChip('EUR')}>
            EUR
          </Chip>
          <Chip active={chip === 'pasif'} count={totals.pasif} onClick={() => setChip('pasif')}>
            Pasif
          </Chip>
        </div>
      </div>

      {/* ============ Cards grid ============ */}
      {loading ? (
        <div className="surface-panel grid place-items-center rounded-[14px] px-6 py-12 text-[13px] text-[color:var(--ink-3)]">
          Yükleniyor…
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface-panel flex flex-col items-center gap-3 rounded-[14px] px-6 py-12 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-[14px] bg-[color:var(--neutral-soft,#f1f5f9)] text-[color:var(--ink-4)]">
            <Wallet className="h-7 w-7" />
          </div>
          <div className="text-[15px] font-semibold text-[color:var(--ink)]">Kasa defteri bulunamadı</div>
          <p className="max-w-md text-[13px] text-[color:var(--ink-3)]">
            Filtreyi temizleyin ya da yeni bir kasa defteri tanımlayın.
          </p>
          <Link
            href="/dashboard/finance-management/kasa/tanimlar"
            className="mt-1 inline-flex h-10 items-center gap-2 rounded-[11px] bg-gradient-to-r from-[color:var(--primary)] to-[#0a3f8e] px-4 text-[13px] font-semibold text-white shadow-[0_10px_22px_rgba(0,102,204,0.30)]"
          >
            <Plus className="h-3.5 w-3.5" /> Yeni Kasa Defteri
          </Link>
        </div>
      ) : (
        <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
          {filtered.map((c) => {
            const balance = balances[c.id] ?? 0;
            const cur = c.currency_code.toUpperCase();
            const branch = branchMap[c.branch_id];
            const inactive = !c.is_active;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => router.push(`/dashboard/finance-management/kasa/defter?cash_journal_id=${c.id}`)}
                className={`surface-panel group relative flex flex-col gap-3 overflow-hidden rounded-[14px] border border-[color:var(--border-soft)] px-5 py-4 text-left transition hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(15,45,98,0.10)] ${
                  inactive ? 'opacity-70' : ''
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    aria-hidden
                    className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[10px] text-white shadow-[0_6px_14px_rgba(16,185,129,0.30)]"
                    style={{
                      background: inactive
                        ? 'linear-gradient(135deg,#94a3b8,#64748b)'
                        : 'linear-gradient(135deg,#10b981,#059669)',
                    }}
                  >
                    <Wallet className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-[color:var(--ink)]">
                      {c.name}
                    </div>
                    <div className="mt-px truncate text-[11.5px] text-[color:var(--ink-3)]">
                      {branch ? `${branch.code} — ${branch.name}` : '—'}
                    </div>
                  </div>
                  <CurTag currency={cur} />
                </div>
                <div className="flex items-center justify-between text-[11.5px] text-[color:var(--ink-3)]">
                  <span className="font-mono tracking-[0.5px]">No {c.journal_number}</span>
                  {inactive ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-600 ring-1 ring-slate-200">
                      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-slate-400" />
                      Pasif
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-800 ring-1 ring-emerald-200/60">
                      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-emerald-500" />
                      Aktif
                    </span>
                  )}
                </div>
                <div className="mt-1 flex items-end justify-between border-t border-border-soft pt-2.5">
                  <div>
                    <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
                      Güncel bakiye
                    </div>
                    <div
                      className={`mt-0.5 font-mono text-[20px] font-semibold tabular-nums leading-tight ${
                        balance < 0 ? 'text-red-600' : 'text-[color:var(--ink)]'
                      }`}
                    >
                      {fmtMoney(balance, cur)}
                    </div>
                  </div>
                  <span className="inline-flex items-center gap-1 text-[12px] font-medium text-[color:var(--primary)] opacity-60 transition group-hover:opacity-100">
                    Defteri Aç <ArrowRight className="h-3 w-3" />
                  </span>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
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
  tone: 'accent' | 'success' | 'info' | 'warning';
  label: string;
  value: string;
  sub: string;
}) {
  const stripe = {
    accent: 'linear-gradient(180deg,#60a5fa,#2563eb)',
    success: 'linear-gradient(180deg,#34d399,#16a34a)',
    info: 'linear-gradient(180deg,#7dd3fc,#0284c7)',
    warning: 'linear-gradient(180deg,#fbbf24,#d97706)',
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

function Chip({
  active,
  count,
  onClick,
  children,
}: {
  active: boolean;
  count: number;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 items-center gap-1.5 rounded-[9px] px-2.5 text-[12px] font-medium transition ${
        active
          ? 'bg-[color:var(--primary)] text-white shadow-[0_4px_12px_rgba(0,102,204,0.22)]'
          : 'border border-[color:var(--border-soft)] bg-white text-[color:var(--ink-2)] hover:bg-[color:var(--neutral-soft,#f1f5f9)]'
      }`}
    >
      {children}
      <span
        className={`rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold ${
          active ? 'bg-white/20 text-white' : 'bg-[color:var(--neutral-soft,#f1f5f9)] text-[color:var(--ink-3)]'
        }`}
      >
        {count}
      </span>
    </button>
  );
}

function CurTag({ currency }: { currency: string }) {
  const palette: Record<string, { bg: string; fg: string; ring: string }> = {
    TRY: { bg: 'bg-blue-50', fg: 'text-blue-800', ring: 'ring-blue-200/60' },
    USD: { bg: 'bg-emerald-50', fg: 'text-emerald-800', ring: 'ring-emerald-200/60' },
    EUR: { bg: 'bg-sky-50', fg: 'text-sky-800', ring: 'ring-sky-200/60' },
  };
  const p = palette[currency] ?? { bg: 'bg-slate-100', fg: 'text-slate-700', ring: 'ring-slate-200' };
  return (
    <span
      className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${p.bg} ${p.fg} ${p.ring}`}
    >
      {currency}
    </span>
  );
}
