'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Eye, FileSpreadsheet, Pencil, RefreshCw, Search } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { CARI_FIS_LIST, CARI_UPDATE, VOUCHER_ENTRY_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getPartnerVoucherBalanceSummary, getPartners } from '@/features/partners/services/partnerApi';
import { formatTrAmount } from '@/features/partners/cariMoney';
import {
  partnerDisplayName,
  partnerTypeLabel,
  statusLabel,
} from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';

export default function CariListePage() {
  const { hasAllPermissions } = usePermissions();
  const [list, setList] = useState<PartnerResponse[]>([]);
  const [balanceMap, setBalanceMap] = useState<Map<string, { borc: string; alacak: string; bakiye: string }>>(
    () => new Map(),
  );
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const canUpdate = hasAllPermissions([CARI_UPDATE]);
  const canFinanceFis = hasAllPermissions([VOUCHER_ENTRY_VIEW]);
  const canFisList = hasAllPermissions([CARI_FIS_LIST]);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const [data, balRows] = await Promise.all([
        getPartners(),
        canFinanceFis ? getPartnerVoucherBalanceSummary() : Promise.resolve([]),
      ]);
      setList(data);
      const m = new Map<string, { borc: string; alacak: string; bakiye: string }>();
      for (const b of balRows) {
        m.set(b.partner_id, { borc: b.borc_total, alacak: b.alacak_total, bakiye: b.bakiye });
      }
      setBalanceMap(m);
    } catch {
      setList([]);
      setBalanceMap(new Map());
    } finally {
      setLoading(false);
    }
  }, [canFinanceFis]);

  useEffect(() => {
    fetchList();
  }, [fetchList]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return list;
    return list.filter((row) => {
      const name = partnerDisplayName(row).toLowerCase();
      const code = row.code.toLowerCase();
      return code.includes(q) || name.includes(q);
    });
  }, [list, query]);

  const colCount = canFinanceFis ? 11 : 8;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-lg font-semibold text-text-heading">Cari listesi</h1>
        <p className="mt-1 text-sm text-text-muted">
          Tanımlı cari kartları ve finans yetkisi varsa borç / alacak / kümüle tutarlar.
        </p>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="relative min-w-[240px] flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            className="w-full rounded-xl border border-slate-200 py-2 pl-9 pr-3 text-sm"
            placeholder="Cari kodu veya ünvan ile ara"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            aria-label="Cari listesinde ara"
          />
        </div>
        <Button type="button" variant="secondary" onClick={() => fetchList()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1100px] text-left text-sm">
            <thead className="border-b border-border bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-4 py-3 font-semibold">Kod</th>
                <th className="px-4 py-3 font-semibold">Ünvan / ad</th>
                <th className="px-4 py-3 font-semibold">Yapı</th>
                <th className="px-4 py-3 font-semibold">Roller</th>
                <th className="px-4 py-3 font-semibold">Durum</th>
                {canFinanceFis ? (
                  <>
                    <th className="whitespace-nowrap px-4 py-3 font-semibold text-right">Borç tutarı</th>
                    <th className="whitespace-nowrap px-4 py-3 font-semibold text-right">Alacak tutarı</th>
                    <th className="whitespace-nowrap px-4 py-3 font-semibold text-right">Kümüle tutar</th>
                  </>
                ) : null}
                <th className="px-4 py-3 font-semibold">İletişim</th>
                <th className="min-w-[220px] whitespace-nowrap px-4 py-3 font-semibold text-right">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={colCount} className="px-6 py-12 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={colCount} className="px-6 py-12 text-center text-text-muted">
                    {list.length === 0 ? 'Henüz cari kaydı yok.' : 'Aramanızla eşleşen kayıt yok.'}
                  </td>
                </tr>
              ) : (
                filtered.map((row) => {
                  const bal = balanceMap.get(row.id);
                  return (
                    <tr key={row.id} className="border-b border-border/80 hover:bg-slate-50/50">
                      <td className="px-4 py-4 font-mono text-sm font-medium text-text-heading">{row.code}</td>
                      <td className="px-4 py-4 font-medium text-text-heading">{partnerDisplayName(row)}</td>
                      <td className="px-4 py-4 text-text-body">
                        {partnerTypeLabel[row.partner_type] ?? row.partner_type}
                      </td>
                      <td className="px-4 py-4">
                        <div className="flex flex-wrap gap-1">
                          {row.roles.is_customer && (
                            <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-800">
                              Müşteri
                            </span>
                          )}
                          {row.roles.is_supplier && (
                            <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-900">
                              Satıcı
                            </span>
                          )}
                          {row.roles.is_personnel && (
                            <span className="rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-800">
                              Personel
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <span
                          className={
                            row.status === 'ACTIVE'
                              ? 'rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-medium text-emerald-800'
                              : 'rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600'
                          }
                        >
                          {statusLabel[row.status] ?? row.status}
                        </span>
                      </td>
                      {canFinanceFis ? (
                        <>
                          <td className="px-4 py-4 text-right font-mono text-sm tabular-nums text-text-body">
                            {bal ? formatTrAmount(bal.borc) : '—'}
                          </td>
                          <td className="px-4 py-4 text-right font-mono text-sm tabular-nums text-text-body">
                            {bal ? formatTrAmount(bal.alacak) : '—'}
                          </td>
                          <td className="px-4 py-4 text-right font-mono text-sm font-semibold tabular-nums text-text-heading">
                            {bal ? formatTrAmount(bal.bakiye) : '—'}
                          </td>
                        </>
                      ) : null}
                      <td className="px-4 py-4 text-text-body">
                        <div className="max-w-[200px] truncate">{row.phone1 || row.email1 || '—'}</div>
                      </td>
                      <td className="px-4 py-4 text-right">
                        <div className="inline-flex max-w-full flex-nowrap items-center justify-end gap-1.5">
                          <Link
                            href={`/dashboard/cari/goruntule/${row.id}`}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                          >
                            <Eye className="h-3.5 w-3.5 shrink-0" aria-hidden />
                            Görüntüle
                          </Link>
                          {canUpdate && (
                            <Link
                              href={`/dashboard/cari/duzenle/${row.id}`}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-xs font-semibold text-emerald-900 hover:bg-emerald-100"
                            >
                              <Pencil className="h-3.5 w-3.5 shrink-0" aria-hidden />
                              Düzenle
                            </Link>
                          )}
                          {canFisList && (
                            <Link
                              href={`/dashboard/cari/fis-kayitlari?partner_id=${encodeURIComponent(row.id)}`}
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-primary/20 bg-primary-soft/80 px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-primary-soft"
                            >
                              <FileSpreadsheet className="h-3.5 w-3.5 shrink-0" aria-hidden />
                              Fiş listesi
                            </Link>
                          )}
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
