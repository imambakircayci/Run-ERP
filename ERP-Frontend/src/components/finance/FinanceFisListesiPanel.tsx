'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { Eye, FileSpreadsheet, RefreshCw, Search } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { cn } from '@/utils/cn';

import { listVoucherEntries, type VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';
import { bankFisListesiTipMetni, getBankFisTipFilterGroups, rowMatchesBankaFisTipFilter } from '@/features/finance/utils/bankaFisTypes';
import FisListPeriodFilters, {
  buildFisListQueryFilters,
  type FisListPeriodPreset,
} from '@/components/finance/FisListPeriodFilters';

const VOUCHER_LABEL: Record<string, string> = {
  PARTNER_DEBIT: 'Cari borç',
  PARTNER_CREDIT: 'Cari alacak',
  PARTNER_VIRMAN: 'Cari virman',
  SUPPLIER_PURCHASE_INVOICE: 'Satınalma faturası',
  SUPPLIER_PURCHASE_RETURN_INVOICE: 'Satınalma iade faturası',
  CUSTOMER_SALES_INVOICE: 'Satış faturası (SF)',
  CUSTOMER_SALES_RETURN_INVOICE: 'Satış iade (SI)',
  CASH_RECEIPT: 'Kasa',
  BANK_PAYMENT: 'Banka',
  EXPENSE: 'Gider',
  VIRMAN_CASH_BANK: 'Virman',
};

/**
 * Satır altındaki küçük etiket — fişin **para kenarı**.
 *
 * CASH_RECEIPT tipi hem kasa hem banka kenarlı olabilir (POS tahsilatı ve banka fiş
 * girişi de bu tipi üretir, bkz. `rowMatchesKasa`). Yalnızca voucher_type'a bakan
 * eşleme banka kenarlı fişleri "Kasa" diye etiketler; kenar cash_journal_id /
 * bank_account_id ile belirlenir.
 */
function voucherSideLabel(r: VoucherEntryResponse): string {
  if (r.voucher_type === 'CASH_RECEIPT' && !r.cash_journal_id && r.bank_account_id) {
    return 'Banka';
  }
  return VOUCHER_LABEL[r.voucher_type] ?? r.voucher_type;
}

function formatTrAmount(value: string | undefined): string {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return value;
  return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

// Bir fişin kasa/banka defterine ait olması voucher_type'a değil, üzerindeki
// kasa/banka referansına bağlıdır (ör. POS tahsilatı CASH_RECEIPT tipindedir
// ama cash_journal_id'si yoktur, bank_account_id'si vardır).
function rowMatchesKasa(r: VoucherEntryResponse): boolean {
  if (r.voucher_type === 'CASH_RECEIPT') return Boolean(r.cash_journal_id);
  if (r.voucher_type === 'BANK_PAYMENT') return false;
  if (
    r.voucher_type === 'PARTNER_DEBIT' ||
    r.voucher_type === 'PARTNER_CREDIT' ||
    r.voucher_type === 'PARTNER_VIRMAN'
  )
    return Boolean(r.cash_journal_id);
  if (r.voucher_type === 'EXPENSE') return r.expense_settlement_type === 'CASH';
  if (r.voucher_type === 'VIRMAN_CASH_BANK') return Boolean(r.cash_journal_id);
  return false;
}

function rowMatchesBanka(r: VoucherEntryResponse): boolean {
  if (r.voucher_type === 'BANK_PAYMENT') return true;
  if (r.voucher_type === 'CASH_RECEIPT')
    return Boolean(r.bank_account_id || r.counter_bank_account_id);
  if (r.voucher_type === 'EXPENSE') return r.expense_settlement_type === 'BANK';
  if (r.voucher_type === 'VIRMAN_CASH_BANK')
    return Boolean(r.bank_account_id || r.counter_bank_account_id);
  if (
    r.voucher_type === 'PARTNER_DEBIT' ||
    r.voucher_type === 'PARTNER_CREDIT' ||
    r.voucher_type === 'PARTNER_VIRMAN'
  ) {
    return Boolean(r.bank_account_id || r.counter_bank_account_id);
  }
  return false;
}

type Props = {
  mode: 'kasa' | 'banka';
  title: string;
  description: string;
  fisGirisHref: string;
  /** Sadece bu kasa defterine düşen fişler (URL parametresiyle). */
  filterCashJournalId?: string;
  /** Sadece bu banka hesabına düşen fişler (URL parametresiyle). */
  filterBankAccountId?: string;
};

export default function FinanceFisListesiPanel({
  mode,
  title,
  description,
  fisGirisHref,
  filterCashJournalId,
  filterBankAccountId,
}: Props) {
  const canView = true;
  const [rows, setRows] = useState<VoucherEntryResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const [periodPreset, setPeriodPreset] = useState<FisListPeriodPreset>('all');
  const [fiscalYearStr, setFiscalYearStr] = useState('');
  /** Boş = tümü; bkz. `getBankFisTipFilterGroups` */
  const [fisTipFilter, setFisTipFilter] = useState('');

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const filters = buildFisListQueryFilters(periodPreset, fiscalYearStr);
      const v = await listVoucherEntries({
        limit: 800,
        skip: 0,
        ...filters,
      });
      const pred = mode === 'kasa' ? rowMatchesKasa : rowMatchesBanka;
      let list = v.filter((r) => r.status !== 'CANCELLED').filter(pred);
      const fcj = filterCashJournalId?.trim();
      const fba = filterBankAccountId?.trim();
      if (mode === 'kasa' && fcj) {
        list = list.filter((r) => r.cash_journal_id === fcj);
      }
      if (mode === 'banka' && fba) {
        list = list.filter(
          (r) => r.bank_account_id === fba || r.counter_bank_account_id === fba,
        );
      }
      setRows(list);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [canView, mode, filterCashJournalId, filterBankAccountId, periodPreset, fiscalYearStr]);

  const bankFisTipFilterGroups = useMemo(() => getBankFisTipFilterGroups(), []);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    let list = rows;
    if (mode === 'banka' && fisTipFilter) {
      list = list.filter((r) => rowMatchesBankaFisTipFilter(r, fisTipFilter));
    }
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((r) => {
      const num = `${r.fiscal_year} ${r.document_number_10 ?? ''}`.toLowerCase();
      const t = voucherSideLabel(r).toLowerCase();
      const tipDetay = bankFisListesiTipMetni(r).toLowerCase();
      const ctn = (r.cash_trans_type_num ?? '').trim().toLowerCase();
      return num.includes(q) || t.includes(q) || tipDetay.includes(q) || ctn.includes(q);
    });
  }, [rows, query, mode, fisTipFilter]);

  const colCount = 6;

  if (!canView) {
    return <p className="text-sm text-text-muted">Bu ekran şu anda kullanılamıyor.</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-text-heading">{title}</h1>
        <p className="mt-1 text-sm text-text-muted">{description}</p>
      </div>

      <Card className="rounded-2xl border-slate-200/90 p-4 sm:p-5">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between xl:gap-6">
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="md"
                onClick={() => void load()}
                disabled={loading}
                className="shrink-0"
              >
                <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} aria-hidden />
                Yenile
              </Button>
              <Link
                href={fisGirisHref}
                className={cn(
                  'inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg px-5 text-sm font-medium transition-all duration-200',
                  'bg-gradient-to-r from-primary to-primary-hover text-white',
                  'shadow-[0_16px_35px_rgba(0,102,204,0.26)] hover:shadow-[0_20px_45px_rgba(0,102,204,0.34)] hover:-translate-y-0.5',
                  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
                )}
              >
                <FileSpreadsheet className="h-4 w-4" aria-hidden />
                Fiş oluştur
              </Link>
            </div>
            <div className="min-w-0 flex-1 xl:max-w-3xl">
              <FisListPeriodFilters
                idPrefix={`ffl-${mode}`}
                periodPreset={periodPreset}
                onPeriodPresetChange={setPeriodPreset}
                fiscalYearStr={fiscalYearStr}
                onFiscalYearStrChange={setFiscalYearStr}
                disabled={loading}
              />
            </div>
          </div>
          <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end">
            {mode === 'banka' ? (
              <label className="flex min-w-0 flex-1 flex-col gap-1 sm:max-w-md">
                <span className="text-xs font-medium text-text-muted">Fiş tipi</span>
                <select
                  className="h-10 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)] focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
                  value={fisTipFilter}
                  disabled={loading}
                  onChange={(e) => setFisTipFilter(e.target.value)}
                >
                  <option value="">Tüm fiş tipleri</option>
                  {bankFisTipFilterGroups.map((g) => (
                    <optgroup key={g.label} label={g.label}>
                      {g.options.map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
              </label>
            ) : null}
            <div className="relative w-full max-w-xl flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                type="search"
                className="h-10 w-full rounded-xl border border-slate-200 bg-white py-2 pl-9 pr-3 text-sm shadow-[0_1px_2px_rgba(15,23,42,0.04)] transition focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20"
                placeholder="Belge no, kod veya fiş türü ile süz"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Kayıtlarda ara"
              />
            </div>
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Tarih</th>
                <th className="px-4 py-3 font-semibold">Belge no</th>
                <th className="px-4 py-3 font-semibold min-w-[12rem]">Fiş tipi / tür</th>
                <th className="px-4 py-3 font-semibold text-right">Tutar</th>
                <th className="px-4 py-3 font-semibold">Para birimi</th>
                <th className="px-4 py-3 font-semibold w-[1%] whitespace-nowrap">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={colCount} className="px-4 py-10 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="px-4 py-10 text-center text-text-muted">
                    Kayıt bulunamadı.
                  </td>
                </tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id} className="border-b border-slate-100/90">
                    <td className="px-4 py-2 tabular-nums text-text-body">{r.document_date}</td>
                    <td className="px-4 py-2 font-mono text-xs">
                      {r.fiscal_year} / {r.document_number_10 ?? '—'}
                    </td>
                    <td className="max-w-[340px] px-4 py-2 text-xs leading-snug text-text-body">
                      <span className="font-medium text-text-heading">{bankFisListesiTipMetni(r)}</span>
                      <span className="mt-0.5 block text-[11px] text-text-muted">
                        {voucherSideLabel(r)}
                        {(r.cash_trans_type_num ?? '').trim()
                          ? ` · ${(r.cash_trans_type_num ?? '').trim()}`
                          : null}
                      </span>
                    </td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{formatTrAmount(r.amount_local)}</td>
                    <td className="px-4 py-2 font-mono text-xs">{r.currency_code}</td>
                    <td className="px-4 py-2">
                      <Link
                        href={`/dashboard/fis-giris?entry_id=${encodeURIComponent(r.id)}`}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-primary hover:bg-slate-50"
                      >
                        <Eye className="h-3.5 w-3.5" aria-hidden />
                        Görüntüle
                      </Link>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
