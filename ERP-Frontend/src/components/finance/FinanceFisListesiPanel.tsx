'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { FileSpreadsheet, RefreshCw, Search } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { VOUCHER_ENTRY_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listVoucherEntries, type VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';

const VOUCHER_LABEL: Record<string, string> = {
  PARTNER_DEBIT: 'Cari borç',
  PARTNER_CREDIT: 'Cari alacak',
  CASH_RECEIPT: 'Kasa',
  BANK_PAYMENT: 'Banka',
  EXPENSE: 'Gider',
  VIRMAN_CASH_BANK: 'Virman',
};

function formatTrAmount(value: string | undefined): string {
  if (value == null || value === '') return '—';
  const n = Number(value);
  if (Number.isNaN(n)) return value;
  return new Intl.NumberFormat('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
}

function rowMatchesKasa(r: VoucherEntryResponse): boolean {
  if (r.voucher_type === 'CASH_RECEIPT') return true;
  if (r.voucher_type === 'BANK_PAYMENT') return false;
  if (r.voucher_type === 'PARTNER_DEBIT' || r.voucher_type === 'PARTNER_CREDIT') return false;
  if (r.voucher_type === 'EXPENSE') return r.expense_settlement_type === 'CASH';
  if (r.voucher_type === 'VIRMAN_CASH_BANK') return Boolean(r.cash_journal_id);
  return false;
}

function rowMatchesBanka(r: VoucherEntryResponse): boolean {
  if (r.voucher_type === 'BANK_PAYMENT') return true;
  if (r.voucher_type === 'CASH_RECEIPT') return false;
  if (r.voucher_type === 'PARTNER_DEBIT' || r.voucher_type === 'PARTNER_CREDIT') return false;
  if (r.voucher_type === 'EXPENSE') return r.expense_settlement_type === 'BANK';
  if (r.voucher_type === 'VIRMAN_CASH_BANK') return Boolean(r.bank_account_id);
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
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([VOUCHER_ENTRY_VIEW]);
  const [rows, setRows] = useState<VoucherEntryResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const v = await listVoucherEntries({
        limit: 800,
        skip: 0,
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
  }, [canView, mode, filterCashJournalId, filterBankAccountId]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      const num = `${r.fiscal_year} ${r.document_number_10 ?? ''}`.toLowerCase();
      const t = (VOUCHER_LABEL[r.voucher_type] ?? r.voucher_type).toLowerCase();
      return num.includes(q) || t.includes(q);
    });
  }, [rows, query]);

  if (!canView) {
    return <p className="text-sm text-text-muted">Bu ekran için gerekli yetkiler tanımlı değil.</p>;
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-text-heading">{title}</h1>
        <p className="mt-1 text-sm text-text-muted">{description}</p>
      </div>

      <Card className="rounded-2xl border-slate-200/90 p-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-nowrap items-center gap-2">
            <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Yenile
            </Button>
            <Link
              href={fisGirisHref}
              className="inline-flex h-10 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-white shadow-sm transition hover:opacity-95"
            >
              <FileSpreadsheet className="h-4 w-4" aria-hidden />
              Fiş oluştur
            </Link>
          </div>
          <div className="relative min-w-[220px] flex-1 sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
              placeholder="Belge no veya fiş türü ile süz"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              aria-label="Kayıtlarda ara"
            />
          </div>
        </div>
      </Card>

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Tarih</th>
                <th className="px-4 py-3 font-semibold">Belge no</th>
                <th className="px-4 py-3 font-semibold">Fiş türü</th>
                <th className="px-4 py-3 font-semibold text-right">Tutar</th>
                <th className="px-4 py-3 font-semibold">Para birimi</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-10 text-center text-text-muted">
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
                    <td className="px-4 py-2">{VOUCHER_LABEL[r.voucher_type] ?? r.voucher_type}</td>
                    <td className="px-4 py-2 text-right font-mono tabular-nums">{formatTrAmount(r.amount_local)}</td>
                    <td className="px-4 py-2 font-mono text-xs">{r.currency_code}</td>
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
