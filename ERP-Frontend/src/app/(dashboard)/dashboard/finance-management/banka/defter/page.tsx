'use client';

/**
 * Banka Defteri / Hareketleri — HTML mock (screens-finans.jsx → BankaHareketleriScreen) ile birebir.
 *
 * Yapı:
 *   - Page banner (seçili banka varsa başlığa banka adı + IBAN + bakiye)
 *   - 4 KPI: Tahsilatlar / Ödemeler / Virmanlar / Masraflar
 *   - Toolbar: arama + banka filtresi + chip'ler (Hepsi/Tahsilat/Ödeme/Virman/Masraf)
 *   - Voucher tablosu
 *
 * Backend:
 *   - GET /api/v1/accounting/bank-accounts
 *   - GET /api/v1/accounting/bank-accounts/voucher-balance-summary
 *   - GET /api/v1/voucher-entries?bank_account_id=…
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  ArrowLeftRight,
  Eye,
  Landmark,
  MinusCircle,
  Plus,
  PlusCircle,
  Receipt,
  RotateCw,
  Search,
} from 'lucide-react';
import {
  getBankAccountVoucherBalanceSummary,
  listBankAccounts,
  type BankAccountRow,
  type BankAccountVoucherBalanceRow,
} from '@/features/finance/services/accountingSetupApi';
import {
  listVoucherEntries,
  type VoucherEntryResponse,
} from '@/features/finance/services/voucherEntryApi';
import { bankaVoucherIsInflow } from '@/features/finance/utils/kasaFisPrint';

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

function detectFisType(v: VoucherEntryResponse): FisType {
  if (v.voucher_type === 'EXPENSE') return 'MASRAF';
  if (v.voucher_type === 'VIRMAN_CASH_BANK' || v.voucher_type === 'PARTNER_VIRMAN') return 'VIRMAN';
  // "B" = banka kenarı borç → para girişi (tahsilat); "A" = çıkış (ödeme).
  if (v.dc_indicator === 'B') return 'TAHSILAT';
  if (v.dc_indicator === 'A') return 'ODEME';
  // dc_indicator boşsa cari yönünden türet: borç fişi cariyi borçlandırır, yani parayı
  // biz öderiz (banka çıkışı); alacak fişi bunun tersidir.
  if (v.voucher_type === 'PARTNER_DEBIT') return 'ODEME';
  if (v.voucher_type === 'PARTNER_CREDIT') return 'TAHSILAT';
  return 'TAHSILAT';
}

/* =========================== PAGE =========================== */

export default function BankaDefteriPage() {
  return (
    <Suspense
      fallback={<div className="p-6 text-[13px] text-[color:var(--ink-3)]">Yükleniyor…</div>}
    >
      <Inner />
    </Suspense>
  );
}

function Inner() {
  const sp = useSearchParams();
  const initialBankId = sp.get('bankAccountId') ?? sp.get('bank_account_id') ?? '';

  const [accounts, setAccounts] = useState<BankAccountRow[]>([]);
  const [balances, setBalances] = useState<Record<string, number>>({});
  const [bankFilter, setBankFilter] = useState<string>(initialBankId || 'hepsi');
  const [vouchers, setVouchers] = useState<VoucherEntryResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadingV, setLoadingV] = useState(false);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<ChipId>('hepsi');

  /* ------------ load accounts ------------ */
  const loadAccounts = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [list, bal] = await Promise.all([
        listBankAccounts(),
        getBankAccountVoucherBalanceSummary().catch(() => [] as BankAccountVoucherBalanceRow[]),
      ]);
      setAccounts(list.filter((b) => b.is_active));
      const map: Record<string, number> = {};
      for (const b of bal) map[b.bank_account_id] = Number.parseFloat(b.bakiye) || 0;
      setBalances(map);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Banka hesapları yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAccounts();
  }, [loadAccounts]);

  /** URL değişirse banka filtresini güncelle. */
  useEffect(() => {
    if (initialBankId && initialBankId !== bankFilter) setBankFilter(initialBankId);
  }, [initialBankId, bankFilter]);

  /* ------------ load vouchers ------------ */
  const loadVouchers = useCallback(async () => {
    setLoadingV(true);
    try {
      const params: { bank_account_id?: string; limit?: number; status?: string } = {
        limit: 500,
        status: 'APPROVED',
      };
      if (bankFilter !== 'hepsi') params.bank_account_id = bankFilter;
      const list = await listVoucherEntries(params);
      // Sadece banka kanalı: bank_account_id olanlar veya EXPENSE/VIRMAN_CASH_BANK with bank
      setVouchers(
        list.filter(
          (v) =>
            Boolean(v.bank_account_id) ||
            v.voucher_type === 'VIRMAN_CASH_BANK' ||
            (v.voucher_type === 'EXPENSE' && v.expense_settlement_type === 'BANK'),
        ),
      );
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Fişler yüklenemedi.');
      setVouchers([]);
    } finally {
      setLoadingV(false);
    }
  }, [bankFilter]);

  useEffect(() => {
    void loadVouchers();
  }, [loadVouchers]);

  /* ------------ derived ------------ */
  const selectedBank = useMemo(
    () => (bankFilter !== 'hepsi' ? accounts.find((b) => b.id === bankFilter) ?? null : null),
    [accounts, bankFilter],
  );

  const kpi = useMemo(() => {
    let tah = 0;
    let odm = 0;
    let vrm = 0;
    let msr = 0;
    let cTah = 0;
    let cOdm = 0;
    let cVrm = 0;
    let cMsr = 0;
    for (const v of vouchers) {
      const amt = Number.parseFloat(v.amount_local) || 0;
      const t = detectFisType(v);
      if (t === 'TAHSILAT') {
        tah += amt;
        cTah += 1;
      } else if (t === 'ODEME') {
        odm += amt;
        cOdm += 1;
      } else if (t === 'VIRMAN') {
        vrm += amt;
        cVrm += 1;
      } else if (t === 'MASRAF') {
        msr += amt;
        cMsr += 1;
      }
    }
    return { tah, odm, vrm, msr, cTah, cOdm, cVrm, cMsr };
  }, [vouchers]);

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

  const bannerCurrency = selectedBank?.currency_code ?? 'TRY';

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
              <Landmark className="h-7 w-7 opacity-80" />
              {selectedBank
                ? `${selectedBank.bank_name ?? 'Banka'} — ${selectedBank.name}`
                : 'Banka hareketleri'}
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Tüm banka fişlerinizi tek tabloda görüntüleyin. Tahsilat, ödeme, virman ve masraf fişlerini bu
              ekrandan başlatın.
            </p>
            {selectedBank ? (
              <div className="mt-3 grid max-w-2xl grid-cols-3 gap-5">
                <Stat label="Hesap" value={selectedBank.name} />
                <Stat
                  label="IBAN"
                  value={selectedBank.iban ? selectedBank.iban.slice(0, 14) + '…' : '—'}
                  mono
                />
                <Stat
                  label="Bakiye"
                  value={fmtMoney(balances[selectedBank.id] ?? 0, bannerCurrency)}
                  mono
                />
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => {
                void loadAccounts();
                void loadVouchers();
              }}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <RotateCw className={`h-3.5 w-3.5 ${loading || loadingV ? 'animate-spin' : ''}`} /> Yenile
            </button>
            <Link
              href={`/dashboard/finance-management/banka/fis-giris${
                selectedBank ? `?bank_account_id=${selectedBank.id}` : ''
              }`}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni Banka Fişi
            </Link>
          </div>
        </div>
      </div>

      {/* ============ KPI cards ============ */}
      <section className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        <KpiCard
          tone="success"
          label="Tahsilatlar"
          value={loadingV ? '…' : fmtMoney(kpi.tah, bannerCurrency)}
          sub={`${kpi.cTah} fiş`}
        />
        <KpiCard
          tone="danger"
          label="Ödemeler"
          value={loadingV ? '…' : fmtMoney(kpi.odm, bannerCurrency)}
          sub={`${kpi.cOdm} fiş`}
        />
        <KpiCard
          tone="info"
          label="Virmanlar"
          value={loadingV ? '…' : fmtMoney(kpi.vrm, bannerCurrency)}
          sub={`${kpi.cVrm} fiş`}
        />
        <KpiCard
          tone="warning"
          label="Masraflar"
          value={loadingV ? '…' : fmtMoney(kpi.msr, bannerCurrency)}
          sub={`${kpi.cMsr} fiş`}
        />
      </section>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* ============ Toolbar ============ */}
      <div className="surface-panel flex flex-wrap items-center gap-2.5 rounded-[14px] px-3.5 py-2.5">
        <select
          value={bankFilter}
          onChange={(e) => setBankFilter(e.target.value)}
          className="h-9 min-w-[240px] rounded-[10px] border border-[color:var(--border-soft)] bg-white px-3 text-[12.5px] outline-none transition focus:border-[color:var(--primary)] focus:ring-[3px] focus:ring-[color:var(--primary)]/15"
        >
          <option value="hepsi">Tüm banka hesapları</option>
          {accounts.map((b) => (
            <option key={b.id} value={b.id}>
              {(b.bank_name || 'Banka') + ' — ' + b.name} ({b.currency_code ?? 'TRY'})
            </option>
          ))}
        </select>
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
          <Chip active={chip === 'VIRMAN'} onClick={() => setChip('VIRMAN')}>
            Virman
          </Chip>
          <Chip active={chip === 'MASRAF'} onClick={() => setChip('MASRAF')}>
            Masraf
          </Chip>
        </div>
      </div>

      {/* ============ Voucher table ============ */}
      <VoucherTable rows={filteredRows} loading={loadingV} currency={bannerCurrency} />
    </div>
  );
}

/* ============================ VoucherTable ============================ */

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
              <th className="px-3 py-2.5 font-semibold" style={{ width: 110 }}>Tarih</th>
              <th className="px-3 py-2.5 font-semibold" style={{ width: 130 }}>Belge No</th>
              <th className="px-3 py-2.5 font-semibold" style={{ width: 140 }}>Fiş Tipi</th>
              <th className="px-3 py-2.5 font-semibold">Açıklama</th>
              <th className="px-3 py-2.5 text-right font-semibold" style={{ width: 130 }}>Borç</th>
              <th className="px-3 py-2.5 text-right font-semibold" style={{ width: 130 }}>Alacak</th>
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
                // Virmanda dc_indicator NULL; banka kenarının yönü virman_from_bank'tan gelir.
                const isDebit = bankaVoucherIsInflow(v);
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
                          isDebit ? 'font-semibold text-red-600' : 'text-[color:var(--ink-4)]'
                        }`}
                      >
                        {isDebit ? fmtMoney(amt, currency) : '—'}
                      </span>
                    </td>
                    <td className="px-3 py-2.5 text-right">
                      <span
                        className={`font-mono ${
                          !isDebit ? 'font-semibold text-emerald-700' : 'text-[color:var(--ink-4)]'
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

/* ============================ Sub-components ============================ */

function FisTipBadge({ type }: { type: FisType }) {
  const map: Record<FisType, { bg: string; fg: string; ring: string; Icon: typeof PlusCircle; label: string }> = {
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
  tone: 'success' | 'danger' | 'info' | 'warning';
  label: string;
  value: string;
  sub: string;
}) {
  const stripe = {
    success: 'linear-gradient(180deg,#34d399,#16a34a)',
    danger: 'linear-gradient(180deg,#f87171,#dc2626)',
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
