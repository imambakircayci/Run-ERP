'use client';

/**
 * Kasa Defteri — HTML mock (screens-finans.jsx → KasaDefteriScreen) ile birebir.
 *
 *   - Üstte tüm kasa defterleri kart seçici olarak (TRY/USD/EUR + bakiye).
 *   - Aktif defter için gün akışı özeti (Giriş / Çıkış / Net).
 *   - Toolbar (arama + fiş tipi chip'leri).
 *   - Fiş tablosu (tarih, belge no, tip, açıklama, borç, alacak, görüntüle).
 *
 * Backend:
 *   - GET /api/v1/accounting/cash-journals
 *   - GET /api/v1/accounting/cash-journals/voucher-balance-summary
 *   - GET /api/v1/voucher-entries?cash_journal_id=…
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeftRight,
  Eye,
  FileText,
  MinusCircle,
  Plus,
  PlusCircle,
  Receipt,
  RotateCw,
  Search,
  Settings2,
  Wallet,
} from 'lucide-react';
import {
  getCashJournalVoucherBalanceSummary,
  listCashJournals,
  type CashJournalRow,
  type CashJournalVoucherBalanceRow,
} from '@/features/finance/services/accountingSetupApi';
import {
  listVoucherEntries,
  type VoucherEntryResponse,
} from '@/features/finance/services/voucherEntryApi';
import { kasaVoucherIsInflow } from '@/features/finance/utils/kasaFisPrint';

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

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  try {
    return new Date(iso).toLocaleDateString('tr-TR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    });
  } catch {
    return iso;
  }
}

type FisType = 'TAHSILAT' | 'ODEME' | 'MASRAF' | 'VIRMAN';
type ChipId = 'hepsi' | FisType;

/** Voucher → fiş tipi (UI). Sunucudan dc_indicator + voucher_type üzerinden türetiyoruz. */
function detectFisType(v: VoucherEntryResponse): FisType {
  if (v.voucher_type === 'EXPENSE') return 'MASRAF';
  if (v.voucher_type === 'VIRMAN_CASH_BANK' || v.voucher_type === 'PARTNER_VIRMAN') return 'VIRMAN';
  // "B" = kasa kenarı borç → para girişi (tahsilat); "A" = çıkış (ödeme).
  if (v.dc_indicator === 'B') return 'TAHSILAT';
  if (v.dc_indicator === 'A') return 'ODEME';
  // Fallback by partner voucher_type — cari borçlanıyorsa para çıkmıştır.
  if (v.voucher_type === 'PARTNER_DEBIT') return 'ODEME';
  if (v.voucher_type === 'PARTNER_CREDIT') return 'TAHSILAT';
  return 'TAHSILAT';
}

/* =========================== PAGE =========================== */

export default function KasaDefteriView() {
  return (
    <Suspense
      fallback={<div className="p-6 text-[13px] text-[color:var(--ink-3)]">Yükleniyor…</div>}
    >
      <KasaDefteriViewInner />
    </Suspense>
  );
}

function KasaDefteriViewInner() {
  const sp = useSearchParams();
  const queryCashJournalId = sp.get('cash_journal_id') ?? '';
  const [journals, setJournals] = useState<CashJournalRow[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [cashFilter, setCashFilter] = useState<string>(queryCashJournalId);
  const [vouchers, setVouchers] = useState<VoucherEntryResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingV, setLoadingV] = useState(false);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<ChipId>('hepsi');

  /* ------------ load journals ------------ */
  const loadJournals = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [list, bal] = await Promise.all([
        listCashJournals(),
        getCashJournalVoucherBalanceSummary().catch(() => [] as CashJournalVoucherBalanceRow[]),
      ]);
      const active = list.filter((c) => c.is_active);
      setJournals(active);
      const map: Record<string, number> = {};
      for (const b of bal) map[b.cash_journal_id] = Number.parseFloat(b.bakiye) || 0;
      setBalances(map);
      if (active.length > 0 && !cashFilter) setCashFilter(active[0].id);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Kasa defterleri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [cashFilter]);

  useEffect(() => {
    void loadJournals();
  }, [loadJournals]);

  /** URL `?cash_journal_id=` değişirse seçili defteri eşle. */
  useEffect(() => {
    if (queryCashJournalId && queryCashJournalId !== cashFilter) {
      setCashFilter(queryCashJournalId);
    }
  }, [queryCashJournalId, cashFilter]);

  /* ------------ load vouchers for selected ------------ */
  const loadVouchers = useCallback(async () => {
    if (!cashFilter) {
      setVouchers([]);
      return;
    }
    setLoadingV(true);
    try {
      const list = await listVoucherEntries({
        cash_journal_id: cashFilter,
        limit: 500,
        status: 'APPROVED',
      });
      setVouchers(list);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Fişler yüklenemedi.');
      setVouchers([]);
    } finally {
      setLoadingV(false);
    }
  }, [cashFilter]);

  useEffect(() => {
    void loadVouchers();
  }, [loadVouchers]);

  const selected = useMemo(
    () => journals.find((j) => j.id === cashFilter) ?? null,
    [journals, cashFilter],
  );

  /* ------------ derive total in/out ------------ */
  const dayFlow = useMemo(() => {
    let inTot = 0;
    let outTot = 0;
    for (const v of vouchers) {
      const amt = Number.parseFloat(v.amount_local) || 0;
      // Virmanlarda dc_indicator NULL; yön virman_from_bank'ta taşınır. Sadece dc'ye
      // bakılırsa virman ne girişe ne çıkışa yazılır ve özet bakiye ile çelişir.
      if (kasaVoucherIsInflow(v)) inTot += amt;
      else outTot += amt;
    }
    return { in: inTot, out: outTot, net: inTot - outTot };
  }, [vouchers]);

  /* ------------ filter rows ------------ */
  const filteredRows = useMemo(() => {
    let list = vouchers;
    if (chip !== 'hepsi') list = list.filter((v) => detectFisType(v) === chip);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter(
        (v) =>
          (v.document_number_10 ?? '').toLowerCase().includes(q) ||
          (v.header_text ?? '').toLowerCase().includes(q),
      );
    }
    return [...list].sort(
      (a, b) => new Date(b.document_date).getTime() - new Date(a.document_date).getTime(),
    );
  }, [vouchers, chip, query]);

  /* ============================ UI ============================ */
  const curOfSelected = selected?.currency_code ?? 'TRY';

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
              <Wallet className="h-7 w-7 opacity-80" /> Kasa defterleri
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Nakit kasanızın günlük hareketlerini, açılış-kapanış bakiyelerini ve farklı para birimlerini ayrı
              defterlerde yönetin.
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => {
                void loadJournals();
                void loadVouchers();
              }}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <RotateCw className={`h-3.5 w-3.5 ${loading || loadingV ? 'animate-spin' : ''}`} /> Yenile
            </button>
            <button
              type="button"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <FileText className="h-3.5 w-3.5" /> Gün Sonu Çıktısı
            </button>
            <Link
              href={`/dashboard/finance-management/kasa/fis-giris${cashFilter ? `?cash_journal_id=${cashFilter}` : ''}`}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni Kasa Fişi
            </Link>
          </div>
        </div>
      </div>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* ============ Cash journal selector cards ============ */}
      {loading ? (
        <div className="surface-panel grid place-items-center rounded-[14px] px-6 py-12 text-[13px] text-[color:var(--ink-3)]">
          Yükleniyor…
        </div>
      ) : journals.length === 0 ? (
        <div className="surface-panel flex flex-col items-center gap-3 rounded-[14px] px-6 py-12 text-center">
          <div className="grid h-14 w-14 place-items-center rounded-[14px] bg-[color:var(--neutral-soft,#f1f5f9)] text-[color:var(--ink-4)]">
            <Wallet className="h-7 w-7" />
          </div>
          <div className="text-[15px] font-semibold text-[color:var(--ink)]">Aktif kasa defteri yok</div>
          <Link
            href="/dashboard/finance-management/kasa/tanimlar"
            className="mt-1 inline-flex h-10 items-center gap-2 rounded-[11px] bg-gradient-to-r from-[color:var(--primary)] to-[#0a3f8e] px-4 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.28)]"
          >
            <Plus className="h-3.5 w-3.5" /> Yeni Kasa Defteri
          </Link>
        </div>
      ) : (
        <div
          className="grid gap-3"
          style={{ gridTemplateColumns: `repeat(${Math.min(journals.length, 4)}, 1fr)` }}
        >
          {journals.map((c) => {
            const active = cashFilter === c.id;
            const cur = c.currency_code;
            const balance = balances[c.id] ?? 0;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setCashFilter(c.id)}
                className={`surface-panel metric-card group relative overflow-hidden rounded-[14px] px-4 py-3.5 text-left transition hover:-translate-y-0.5 ${
                  active ? 'ring-2 ring-[color:var(--primary)] ring-offset-1' : ''
                }`}
              >
                <div className="mb-1.5 flex items-center gap-2">
                  <CurTag currency={cur} dot />
                  <span className="ml-auto text-[12px] text-[color:var(--ink-3)]">
                    {c.journal_number}
                  </span>
                </div>
                <div className="text-[13px] font-semibold text-[color:var(--ink)]">{c.name}</div>
                <div
                  className={`mt-1 font-mono text-[20px] font-semibold tabular-nums tracking-[-0.4px] leading-tight ${
                    balance < 0 ? 'text-red-600' : 'text-[color:var(--ink)]'
                  }`}
                >
                  {fmtMoney(balance, cur)}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* ============ Day flow summary ============ */}
      {selected ? (
        <div className="surface-panel flex flex-wrap items-center gap-6 rounded-[14px] px-5 py-4">
          <div>
            <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
              Seçili defter
            </div>
            <div className="mt-0.5 text-[15px] font-semibold text-[color:var(--ink)]">{selected.name}</div>
          </div>
          <div className="flex flex-1 flex-wrap gap-6">
            <FlowStat
              tone="success"
              label="Toplam Giriş"
              value={`+${fmtMoney(dayFlow.in, curOfSelected)}`}
            />
            <FlowStat
              tone="danger"
              label="Toplam Çıkış"
              value={`−${fmtMoney(dayFlow.out, curOfSelected)}`}
            />
            <FlowStat
              tone="primary"
              label="Net Hareket"
              value={fmtMoney(dayFlow.net, curOfSelected)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Link
              href="/dashboard/finance-management/kasa/tanimlar"
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] px-3 text-[12.5px] font-medium text-[color:var(--ink-2)] transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
            >
              <Settings2 className="h-3.5 w-3.5" /> Yeni Kasa Defteri
            </Link>
            <Link
              href={`/dashboard/finance-management/kasa/fis-giris?cash_journal_id=${selected.id}`}
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-[color:var(--primary)] to-[#0a3f8e] px-3.5 text-[12.5px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.28)]"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni Fiş
            </Link>
          </div>
        </div>
      ) : null}

      {/* ============ Toolbar ============ */}
      {selected ? (
        <div className="surface-panel flex flex-wrap items-center gap-2.5 rounded-[14px] px-3.5 py-2.5">
          <div className="relative min-w-[240px] flex-1 sm:max-w-md">
            <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Belge no, açıklama ara…"
              className="h-9 w-full rounded-[10px] border border-[color:var(--border-soft)] bg-white/85 pl-8 pr-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
            />
          </div>
          <div className="flex flex-wrap items-center gap-1.5">
            <Chip active={chip === 'hepsi'} onClick={() => setChip('hepsi')}>
              Hepsi
            </Chip>
            <Chip active={chip === 'TAHSILAT'} onClick={() => setChip('TAHSILAT')}>
              Tahsilat
            </Chip>
            <Chip active={chip === 'ODEME'} onClick={() => setChip('ODEME')}>
              Ödeme
            </Chip>
            <Chip active={chip === 'MASRAF'} onClick={() => setChip('MASRAF')}>
              Masraf
            </Chip>
            <Chip active={chip === 'VIRMAN'} onClick={() => setChip('VIRMAN')}>
              Virman
            </Chip>
          </div>
        </div>
      ) : null}

      {/* ============ Voucher table ============ */}
      {selected ? (
        <VoucherTable rows={filteredRows} loading={loadingV} currency={curOfSelected} />
      ) : null}
    </div>
  );
}

/* ============================ Sub-components ============================ */

function VoucherTable({
  rows,
  loading,
  currency,
}: {
  rows: VoucherEntryResponse[];
  loading: boolean;
  currency: string;
}) {
  return (
    <div className="surface-panel overflow-hidden rounded-[14px]">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[820px] text-left text-[12.5px]">
          <thead className="border-b border-border-soft bg-white/60 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-[color:var(--ink-3)]">
            <tr>
              <th className="px-3 py-2.5 font-semibold" style={{ width: 110 }}>
                Tarih
              </th>
              <th className="px-3 py-2.5 font-semibold" style={{ width: 130 }}>
                Belge No
              </th>
              <th className="px-3 py-2.5 font-semibold" style={{ width: 140 }}>
                Fiş Tipi
              </th>
              <th className="px-3 py-2.5 font-semibold">Açıklama</th>
              <th className="px-3 py-2.5 text-right font-semibold" style={{ width: 130 }}>
                Borç
              </th>
              <th className="px-3 py-2.5 text-right font-semibold" style={{ width: 130 }}>
                Alacak
              </th>
              <th className="px-3 py-2.5" style={{ width: 56 }} />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-[color:var(--ink-3)]">
                  Yükleniyor…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-10 text-center text-[color:var(--ink-3)]">
                  Eşleşen fiş yok.
                </td>
              </tr>
            ) : (
              rows.map((v) => {
                const t = detectFisType(v);
                const amt = Number.parseFloat(v.amount_local) || 0;
                const isDebit = kasaVoucherIsInflow(v);
                return (
                  <tr
                    key={v.id}
                    className="row-hover border-b border-border-soft transition-colors last:border-b-0"
                  >
                    <td className="px-3 py-2.5">
                      <span className="font-mono text-[12.5px] text-[color:var(--ink-2)]">
                        {fmtDate(v.document_date)}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <span className="font-mono text-[12px] text-[color:var(--ink-3)]">
                        {v.document_number_10 || '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <FisTipBadge type={t} />
                    </td>
                    <td className="px-3 py-2.5">
                      <div className="text-[12.5px] font-medium text-[color:var(--ink)]">
                        {v.header_text || '—'}
                      </div>
                      {v.partner_id ? (
                        <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">
                          Cari ile bağlantılı
                        </div>
                      ) : null}
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={`font-mono ${
                          isDebit
                            ? 'font-semibold text-red-600'
                            : 'text-[color:var(--ink-4)]'
                        }`}
                      >
                        {isDebit ? fmtMoney(amt, currency) : '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={`font-mono ${
                          !isDebit
                            ? 'font-semibold text-emerald-700'
                            : 'text-[color:var(--ink-4)]'
                        }`}
                      >
                        {!isDebit ? fmtMoney(amt, currency) : '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        title="Görüntüle"
                        className="grid h-7 w-7 place-items-center rounded-[8px] border border-[color:var(--border-soft)] bg-white transition hover:bg-[color:var(--neutral-soft,#f1f5f9)]"
                      >
                        <Eye className="h-3.5 w-3.5 text-[color:var(--ink-2)]" />
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      <div className="flex items-center justify-between border-t border-border-soft bg-white/40 px-4 py-2.5 text-[12px] text-[color:var(--ink-3)]">
        <span>Toplam {rows.length} fiş</span>
      </div>
    </div>
  );
}

function FisTipBadge({ type }: { type: FisType }) {
  const map: Record<FisType, { bg: string; fg: string; ring: string; Icon: typeof PlusCircle; label: string }> =
    {
      TAHSILAT: {
        bg: 'bg-emerald-50',
        fg: 'text-emerald-800',
        ring: 'ring-emerald-200/60',
        Icon: PlusCircle,
        label: 'Tahsilat',
      },
      ODEME: {
        bg: 'bg-red-50',
        fg: 'text-red-700',
        ring: 'ring-red-200/60',
        Icon: MinusCircle,
        label: 'Ödeme',
      },
      MASRAF: {
        bg: 'bg-amber-50',
        fg: 'text-amber-800',
        ring: 'ring-amber-200/60',
        Icon: Receipt,
        label: 'Masraf',
      },
      VIRMAN: {
        bg: 'bg-sky-50',
        fg: 'text-sky-800',
        ring: 'ring-sky-200/60',
        Icon: ArrowLeftRight,
        label: 'Virman',
      },
    };
  const p = map[type];
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ring-1 ${p.bg} ${p.fg} ${p.ring}`}
    >
      <p.Icon className="h-3 w-3" />
      {p.label}
    </span>
  );
}

function FlowStat({
  tone,
  label,
  value,
}: {
  tone: 'success' | 'danger' | 'primary';
  label: string;
  value: string;
}) {
  const stripe = {
    success: 'var(--success,#16a34a)',
    danger: 'var(--error,#dc2626)',
    primary: 'var(--primary,#0066cc)',
  }[tone];
  const fg = {
    success: 'text-emerald-700',
    danger: 'text-red-600',
    primary: 'text-[color:var(--ink)]',
  }[tone];
  return (
    <div className="pl-3.5" style={{ borderLeft: `3px solid ${stripe}` }}>
      <div className="text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
        {label}
      </div>
      <div className={`mt-0.5 font-mono text-[17px] font-semibold ${fg}`}>{value}</div>
    </div>
  );
}

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`inline-flex h-8 items-center rounded-[9px] px-3 text-[12px] font-medium transition ${
        active
          ? 'bg-[color:var(--primary)] text-white shadow-[0_4px_12px_rgba(0,102,204,0.22)]'
          : 'border border-[color:var(--border-soft)] bg-white text-[color:var(--ink-2)] hover:bg-[color:var(--neutral-soft,#f1f5f9)]'
      }`}
    >
      {children}
    </button>
  );
}

function CurTag({ currency, dot }: { currency: string; dot?: boolean }) {
  const palette: Record<string, { bg: string; fg: string; ring: string; dotCls: string }> = {
    TRY: { bg: 'bg-blue-50', fg: 'text-blue-800', ring: 'ring-blue-200/60', dotCls: 'bg-blue-500' },
    USD: {
      bg: 'bg-emerald-50',
      fg: 'text-emerald-800',
      ring: 'ring-emerald-200/60',
      dotCls: 'bg-emerald-500',
    },
    EUR: { bg: 'bg-sky-50', fg: 'text-sky-800', ring: 'ring-sky-200/60', dotCls: 'bg-sky-500' },
  };
  const p = palette[currency] ?? {
    bg: 'bg-slate-100',
    fg: 'text-slate-700',
    ring: 'ring-slate-200',
    dotCls: 'bg-slate-400',
  };
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ring-1 ${p.bg} ${p.fg} ${p.ring}`}
    >
      {dot ? <span aria-hidden className={`h-1.5 w-1.5 rounded-full ${p.dotCls}`} /> : null}
      {currency}
    </span>
  );
}
