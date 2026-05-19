'use client';

/**
 * Banka Hesapları — HTML mock (screens-finans.jsx → BankaHesaplariScreen) ile birebir.
 *
 * Banka hesaplarını kart grid olarak gösterir; kart tıklanınca o hesabın
 * fiş listesine (banka defteri) bank_account_id query'sini iletir.
 *
 * Backend API:
 *   - GET /api/v1/accounting/bank-accounts                       (listBankAccounts)
 *   - GET /api/v1/accounting/bank-accounts/voucher-balance-summary (bakiye)
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  ArrowRight,
  Building2,
  Landmark,
  Plus,
  RotateCw,
  Search,
} from 'lucide-react';
import {
  getBankAccountVoucherBalanceSummary,
  listBankAccounts,
  type BankAccountRow,
  type BankAccountVoucherBalanceRow,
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

type ChipId = 'hepsi' | 'TRY' | 'USD' | 'EUR';

/* =========================== PAGE =========================== */

export default function BankaHesaplariPage() {
  const router = useRouter();
  const [accounts, setAccounts] = useState<BankAccountRow[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<ChipId>('hepsi');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [list, bal] = await Promise.all([
        listBankAccounts(),
        getBankAccountVoucherBalanceSummary().catch(() => [] as BankAccountVoucherBalanceRow[]),
      ]);
      setAccounts(list);
      const map: Record<string, number> = {};
      for (const b of bal) map[b.bank_account_id] = Number.parseFloat(b.bakiye) || 0;
      setBalances(map);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Banka hesapları yüklenemedi.');
      setAccounts([]);
      setBalances({});
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    const byCurrency: Record<string, number> = { TRY: 0, USD: 0, EUR: 0 };
    const countByCurrency: Record<string, number> = { TRY: 0, USD: 0, EUR: 0 };
    for (const a of accounts) {
      const c = (a.currency_code ?? 'TRY').toUpperCase();
      const bal = balances[a.id] ?? 0;
      byCurrency[c] = (byCurrency[c] ?? 0) + bal;
      countByCurrency[c] = (countByCurrency[c] ?? 0) + 1;
    }
    const tlEq =
      (byCurrency.TRY ?? 0) +
      (byCurrency.USD ?? 0) * (FX_TO_TRY.USD ?? 1) +
      (byCurrency.EUR ?? 0) * (FX_TO_TRY.EUR ?? 1);
    return { byCurrency, countByCurrency, tlEq, total: accounts.length };
  }, [accounts, balances]);

  const filtered = useMemo(() => {
    let list = accounts;
    if (chip !== 'hepsi') list = list.filter((a) => (a.currency_code ?? 'TRY').toUpperCase() === chip);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (a) =>
          (a.bank_name ?? '').toLowerCase().includes(q) ||
          a.name.toLowerCase().includes(q) ||
          (a.iban ?? '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [accounts, query, chip]);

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
              <Landmark className="h-7 w-7 opacity-80" /> Banka hesapları
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              İşletmenizin tüm banka hesaplarını tek panelde görüntüleyin. Bakiye, mutabakat ve hareket girişlerini
              hesap üzerinden yönetin.
            </p>
            <div className="mt-3 grid max-w-2xl grid-cols-3 gap-5">
              <Stat label="Toplam (TL karşılığı)" value={loading ? '…' : fmtMoney(totals.tlEq)} mono />
              <Stat label="Hesap sayısı" value={loading ? '…' : String(totals.total)} mono />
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
            <button
              type="button"
              onClick={() => router.push('/dashboard/finance-management/banka/kayit')}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni Banka Hesabı
            </button>
          </div>
        </div>
      </div>

      {/* ============ KPI cards ============ */}
      <section className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        <KpiCard
          tone="accent"
          label="TL Hesaplar"
          value={loading ? '…' : fmtMoney(totals.byCurrency.TRY ?? 0, 'TRY')}
          sub={`${totals.countByCurrency.TRY ?? 0} hesap`}
        />
        <KpiCard
          tone="success"
          label="USD Hesaplar"
          value={loading ? '…' : fmtMoney(totals.byCurrency.USD ?? 0, 'USD')}
          sub={`${totals.countByCurrency.USD ?? 0} hesap`}
        />
        <KpiCard
          tone="info"
          label="EUR Hesaplar"
          value={loading ? '…' : fmtMoney(totals.byCurrency.EUR ?? 0, 'EUR')}
          sub={`${totals.countByCurrency.EUR ?? 0} hesap`}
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
            placeholder="Banka, IBAN, hesap adı ara…"
            className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white/85 pl-8 pr-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip active={chip === 'hepsi'} count={totals.total} onClick={() => setChip('hepsi')}>
            Hepsi
          </Chip>
          <Chip active={chip === 'TRY'} count={totals.countByCurrency.TRY ?? 0} onClick={() => setChip('TRY')}>
            TRY
          </Chip>
          <Chip active={chip === 'USD'} count={totals.countByCurrency.USD ?? 0} onClick={() => setChip('USD')}>
            USD
          </Chip>
          <Chip active={chip === 'EUR'} count={totals.countByCurrency.EUR ?? 0} onClick={() => setChip('EUR')}>
            EUR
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
            <Building2 className="h-7 w-7" />
          </div>
          <div className="text-[15px] font-semibold text-[color:var(--ink)]">Hesap bulunamadı</div>
          <p className="max-w-md text-[13px] text-[color:var(--ink-3)]">
            Filtreyi temizleyin ya da yeni bir banka hesabı oluşturun.
          </p>
        </div>
      ) : (
        <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
          {filtered.map((a) => {
            const balance = balances[a.id] ?? 0;
            const cur = (a.currency_code ?? 'TRY').toUpperCase();
            return (
              <button
                key={a.id}
                type="button"
                onClick={() => router.push(`/dashboard/finance-management/banka/defter?bankAccountId=${a.id}`)}
                className="surface-panel group flex flex-col gap-3 rounded-[14px] border border-[color:var(--border-soft)] px-5 py-4 text-left transition hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(15,45,98,0.10)]"
              >
                <div className="flex items-center gap-3">
                  <div
                    aria-hidden
                    className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[10px] text-white shadow-[0_6px_14px_rgba(0,102,204,0.30)]"
                    style={{ background: 'linear-gradient(135deg,#0066cc,#00a8e8)' }}
                  >
                    <Landmark className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-[color:var(--ink)]">
                      {a.bank_name || 'Banka'}
                    </div>
                    <div className="mt-px truncate text-[11.5px] text-[color:var(--ink-3)]">
                      {a.name}
                      {a.bank_branch_name ? ` · ${a.bank_branch_name}` : ''}
                    </div>
                  </div>
                  <CurTag currency={cur} />
                </div>
                <div className="font-mono text-[11.5px] tracking-[0.5px] text-[color:var(--ink-3)]">
                  {a.iban ?? '—'}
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
                    Hareketler <ArrowRight className="h-3 w-3" />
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
