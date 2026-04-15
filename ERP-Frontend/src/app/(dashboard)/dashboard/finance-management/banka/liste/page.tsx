'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Building2, FileSpreadsheet, List, PlusCircle, RefreshCw, Search } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import {
  ACCOUNTING_GL_VIEW,
  VOUCHER_ENTRY_VIEW,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import {
  getBankAccountVoucherBalanceSummary,
  listBankAccounts,
  type BankAccountRow,
  type BankAccountVoucherBalanceRow,
} from '@/features/finance/services/accountingSetupApi';
import { formatTrAmount } from '@/features/partners/cariMoney';

export default function BankaHesapListePage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([VOUCHER_ENTRY_VIEW, ACCOUNTING_GL_VIEW]);
  const [rows, setRows] = useState<BankAccountRow[]>([]);
  const [balanceMap, setBalanceMap] = useState<Map<string, BankAccountVoucherBalanceRow>>(() => new Map());
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');

  const load = useCallback(async () => {
    if (!canView) return;
    setLoading(true);
    try {
      const [accounts, bal] = await Promise.all([
        listBankAccounts(),
        getBankAccountVoucherBalanceSummary(),
      ]);
      setRows(accounts);
      const m = new Map<string, BankAccountVoucherBalanceRow>();
      for (const b of bal) {
        m.set(b.bank_account_id, b);
      }
      setBalanceMap(m);
    } catch {
      setRows([]);
      setBalanceMap(new Map());
    } finally {
      setLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void load();
  }, [load]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter((r) => {
      const hay = [r.code, r.name, r.iban ?? ''].join(' ').toLowerCase();
      return hay.includes(q);
    });
  }, [rows, query]);

  if (!canView) {
    return (
      <p className="text-sm text-text-muted">
        Bu ekran için fiş görüntüleme ve muhasebe hesap planı görüntüleme izni gerekir.
      </p>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-text-heading">Banka hesapları</h1>
        <p className="mt-1 text-sm text-text-muted">
          Tanımlı banka hesapları ve onaylı fişlerden hesaplanan borç / alacak / bakiye (yerel para).
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="relative min-w-[240px] flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
            placeholder="Hesap kodu, ad veya IBAN ile ara"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Banka hesaplarında ara"
          />
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/dashboard/finance/banka/tanimlar"
            className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-gradient-to-r from-primary to-primary-hover px-5 text-sm font-medium text-white shadow-[0_16px_35px_rgba(0,102,204,0.26)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_20px_45px_rgba(0,102,204,0.34)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
          >
            <PlusCircle className="h-4 w-4" aria-hidden />
            Banka hesabı oluştur
          </Link>
          <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </Button>
        </div>
      </div>

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[960px] text-left text-sm">
            <thead className="border-b border-border bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Kod</th>
                <th className="px-4 py-3 font-semibold">Hesap adı</th>
                <th className="px-4 py-3 font-semibold">IBAN</th>
                <th className="whitespace-nowrap px-4 py-3 text-right font-semibold">Borç</th>
                <th className="whitespace-nowrap px-4 py-3 text-right font-semibold">Alacak</th>
                <th className="whitespace-nowrap px-4 py-3 text-right font-semibold">Bakiye</th>
                <th className="min-w-[240px] whitespace-nowrap px-4 py-3 text-right font-semibold">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-6 py-12 text-center text-text-muted">
                    {rows.length === 0 ? 'Henüz banka hesabı yok.' : 'Aramanızla eşleşen kayıt yok.'}
                  </td>
                </tr>
              ) : (
                filtered.map((r) => {
                  const bal = balanceMap.get(r.id);
                  return (
                    <tr key={r.id} className="border-b border-border/80 hover:bg-slate-50/50">
                      <td className="px-4 py-3 font-mono text-xs font-medium text-text-heading">{r.code}</td>
                      <td className="px-4 py-3 text-text-body">{r.name}</td>
                      <td className="px-4 py-3 font-mono text-xs text-text-muted">{r.iban ?? '—'}</td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {bal ? formatTrAmount(bal.borc_total) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-xs tabular-nums">
                        {bal ? formatTrAmount(bal.alacak_total) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right font-mono text-sm font-semibold tabular-nums text-text-heading">
                        {bal ? formatTrAmount(bal.bakiye) : '—'}
                      </td>
                      <td className="px-4 py-3 text-right">
                        <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                          <Link
                            href={`/dashboard/fis-giris?context=banka&bank_account_id=${encodeURIComponent(r.id)}`}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-primary/20 bg-primary-soft/80 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary-soft"
                          >
                            <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            Fiş oluştur
                          </Link>
                          <Link
                            href={`/dashboard/finance-management/banka/fis-listesi?bank_account_id=${encodeURIComponent(r.id)}`}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <List className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            Fiş listesi
                          </Link>
                          <Link
                            href="/dashboard/finance-management/banka/kayit"
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Building2 className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            Fiş girişi
                          </Link>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
