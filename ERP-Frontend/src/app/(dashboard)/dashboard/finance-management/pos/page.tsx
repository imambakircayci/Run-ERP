'use client';

/**
 * POS Listesi — tüm POS terminallerini kart grid olarak listeler.
 *
 * Backend:
 *   - GET /api/v1/pos/terminals
 *   - GET /api/v1/accounting/branches
 *   - GET /api/v1/accounting/bank-accounts
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowRight,
  CreditCard,
  Plus,
  RotateCw,
  Search,
  Settings2,
} from 'lucide-react';
import {
  listBankAccounts,
  listBranches,
  type AccountingBranch,
  type BankAccountRow,
} from '@/features/finance/services/accountingSetupApi';
import { listPosTerminals, type PosTerminalRow } from '@/features/pos/services/posApi';

type ChipId = 'hepsi' | 'aktif' | 'pasif';

function commissionLabel(t: PosTerminalRow): string {
  if (t.commission_type === 'rate') {
    const r = Number.parseFloat(t.commission_rate);
    return `%${(Number.isFinite(r) ? r : 0).toFixed(2)} oran`;
  }
  const f = Number.parseFloat(t.commission_fixed);
  return `${(Number.isFinite(f) ? f : 0).toFixed(2)} ${t.currency_code} sabit`;
}

export default function PosListesiPage() {
  const router = useRouter();
  const [terminals, setTerminals] = useState<PosTerminalRow[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [banks, setBanks] = useState<BankAccountRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<ChipId>('hepsi');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [ts, brs, bas] = await Promise.all([
        listPosTerminals(),
        listBranches().catch(() => [] as AccountingBranch[]),
        listBankAccounts().catch(() => [] as BankAccountRow[]),
      ]);
      setTerminals(ts);
      setBranches(brs);
      setBanks(bas);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'POS terminalleri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const branchMap = useMemo(() => Object.fromEntries(branches.map((b) => [b.id, b])), [branches]);
  const bankMap = useMemo(() => Object.fromEntries(banks.map((b) => [b.id, b])), [banks]);

  const totals = useMemo(() => {
    const active = terminals.filter((t) => t.is_active).length;
    return { total: terminals.length, active, pasif: terminals.length - active };
  }, [terminals]);

  const filtered = useMemo(() => {
    let list = terminals;
    if (chip === 'aktif') list = list.filter((t) => t.is_active);
    if (chip === 'pasif') list = list.filter((t) => !t.is_active);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (t) =>
          t.code.toLowerCase().includes(q) ||
          t.name.toLowerCase().includes(q) ||
          (t.bank_name ?? '').toLowerCase().includes(q),
      );
    }
    return list;
  }, [terminals, query, chip]);

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      {/* Page banner */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Finans Yönetimi
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <CreditCard className="h-7 w-7 opacity-80" /> POS listesi
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              POS terminallerinizi tek panelden görüntüleyin. Bir karta tıklayarak hareket tablosuna ya da yeni
              POS fişine geçin. Yeni terminal "Tanımlar" üzerinden eklenir.
            </p>
            <div className="mt-3 grid max-w-2xl grid-cols-3 gap-5">
              <Stat label="Toplam terminal" value={loading ? '…' : String(totals.total)} mono />
              <Stat label="Aktif" value={loading ? '…' : String(totals.active)} mono />
              <Stat label="Pasif" value={loading ? '…' : String(totals.pasif)} mono />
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
              href="/dashboard/finance-management/pos/tanimlar"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <Settings2 className="h-3.5 w-3.5" /> Tanımlar
            </Link>
            <Link
              href="/dashboard/finance-management/pos/fis-giris"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni POS Fişi
            </Link>
          </div>
        </div>
      </div>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* Toolbar */}
      <div className="surface-panel flex flex-wrap items-center gap-2.5 rounded-[14px] px-3.5 py-2.5">
        <div className="relative min-w-[240px] flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Kod, ad veya banka ara…"
            className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white/85 pl-8 pr-3 text-[12.5px] outline-none focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
          />
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <Chip active={chip === 'hepsi'} count={totals.total} onClick={() => setChip('hepsi')}>
            Hepsi
          </Chip>
          <Chip active={chip === 'aktif'} count={totals.active} onClick={() => setChip('aktif')}>
            Aktif
          </Chip>
          <Chip active={chip === 'pasif'} count={totals.pasif} onClick={() => setChip('pasif')}>
            Pasif
          </Chip>
        </div>
      </div>

      {/* Cards */}
      {loading ? (
        <div className="surface-panel grid place-items-center rounded-[14px] px-6 py-12 text-[13px] text-[color:var(--ink-3)]">
          Yükleniyor…
        </div>
      ) : filtered.length === 0 ? (
        <div className="surface-panel flex flex-col items-center gap-3 rounded-[14px] px-6 py-12 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-[14px] bg-[color:var(--neutral-soft,#f1f5f9)] text-[color:var(--ink-4)]">
            <CreditCard className="h-7 w-7" />
          </div>
          <div className="text-[15px] font-semibold text-[color:var(--ink)]">POS terminali bulunamadı</div>
          <p className="max-w-md text-[13px] text-[color:var(--ink-3)]">
            Filtreyi temizleyin ya da yeni bir POS terminali tanımlayın.
          </p>
          <Link
            href="/dashboard/finance-management/pos/tanimlar"
            className="mt-1 inline-flex h-10 items-center gap-2 rounded-[11px] bg-gradient-to-r from-[color:var(--primary)] to-[#0a3f8e] px-4 text-[13px] font-semibold text-white shadow-[0_10px_22px_rgba(0,102,204,0.30)]"
          >
            <Plus className="h-3.5 w-3.5" /> POS terminali tanımla
          </Link>
        </div>
      ) : (
        <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
          {filtered.map((t) => {
            const branch = branchMap[t.branch_id];
            const bank = t.settlement_bank_account_id ? bankMap[t.settlement_bank_account_id] : null;
            const inactive = !t.is_active;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() =>
                  router.push(`/dashboard/finance-management/pos/hareketler?pos_terminal_id=${t.id}`)
                }
                className={`surface-panel group relative flex flex-col gap-3 overflow-hidden rounded-[14px] border border-[color:var(--border-soft)] px-5 py-4 text-left transition hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(15,45,98,0.10)] ${
                  inactive ? 'opacity-70' : ''
                }`}
              >
                <div className="flex items-center gap-3">
                  <div
                    aria-hidden
                    className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[10px] text-white shadow-[0_6px_14px_rgba(139,92,246,0.30)]"
                    style={{
                      background: inactive
                        ? 'linear-gradient(135deg,#94a3b8,#64748b)'
                        : 'linear-gradient(135deg,#8b5cf6,#6d28d9)',
                    }}
                  >
                    <CreditCard className="h-5 w-5" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-[color:var(--ink)]">
                      {t.name}
                    </div>
                    <div className="mt-px truncate text-[11.5px] text-[color:var(--ink-3)]">
                      {t.bank_name || '—'}
                      {t.terminal_no ? ` · SN ${t.terminal_no}` : ''}
                    </div>
                  </div>
                  <span className="font-mono inline-flex items-center rounded-full bg-[color:var(--neutral-soft,#f1f5f9)] px-2 py-0.5 text-[10.5px] font-semibold text-[color:var(--ink-2)]">
                    {t.code}
                  </span>
                </div>
                <div className="rounded-[10px] bg-slate-50 px-3 py-2">
                  <div className="flex items-center justify-between text-[11.5px]">
                    <span className="text-[color:var(--ink-3)]">Komisyon</span>
                    <span className="font-mono font-semibold text-[color:var(--ink)]">
                      {commissionLabel(t)}
                    </span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11.5px]">
                    <span className="text-[color:var(--ink-3)]">Settlement</span>
                    <span className="font-mono text-[color:var(--ink-2)]">T+{t.settlement_days}</span>
                  </div>
                  <div className="mt-1 flex items-center justify-between text-[11.5px]">
                    <span className="text-[color:var(--ink-3)]">Şube</span>
                    <span className="truncate text-[color:var(--ink-2)]">
                      {branch ? branch.code : '—'}
                    </span>
                  </div>
                </div>
                <div className="flex items-center justify-between text-[11.5px] text-[color:var(--ink-3)]">
                  <div className="min-w-0 truncate">
                    <span className="text-[color:var(--ink-3)]">Mutabakat:</span>{' '}
                    <span className="text-[color:var(--ink-2)]">
                      {bank ? `${bank.bank_name || 'Banka'} — ${bank.name}` : '—'}
                    </span>
                  </div>
                  {inactive ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2 py-0.5 text-[10.5px] font-medium text-slate-600 ring-1 ring-slate-200">
                      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-slate-400" /> Pasif
                    </span>
                  ) : (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[10.5px] font-medium text-emerald-800 ring-1 ring-emerald-200/60">
                      <span aria-hidden className="h-1.5 w-1.5 rounded-full bg-emerald-500" /> Aktif
                    </span>
                  )}
                </div>
                <div className="mt-auto flex items-center justify-end border-t border-border-soft pt-2 text-[12px] font-medium text-[color:var(--primary)] opacity-60 transition group-hover:opacity-100">
                  Hareketleri Aç <ArrowRight className="ml-1 h-3 w-3" />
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
