'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Eye, FileSpreadsheet, Pencil, Plus, RefreshCw, Search, Users } from 'lucide-react';
import Button from '@/components/ui/Button';
import Badge from '@/components/ui/Badge';
import DataTable from '@/components/ui/DataTable';
import { Skeleton } from '@/components/ui/Skeleton';
import { getPartnerVoucherBalanceSummary, getPartners } from '@/features/partners/services/partnerApi';
import { formatTrAmount } from '@/features/partners/cariMoney';
import {
  partnerDisplayName,
  partnerTypeLabel,
  statusLabel,
} from '@/features/partners/partnerLabels';
import type { PartnerResponse } from '@/types';

export default function CariListePage() {
  const [list, setList] = useState<PartnerResponse[]>([]);
  const [balanceMap, setBalanceMap] = useState<Map<string, { borc: string; alacak: string; bakiye: string }>>(
    () => new Map(),
  );
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  const canFinanceFis = true;
  const canUpdate = true;
  const canFisList = canFinanceFis;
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
      <div className="flex flex-col gap-4 rounded-[var(--radius-lg)] border border-border bg-white p-5 shadow-sm lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-primary-soft text-primary">
            <Users className="h-5 w-5" />
          </span>
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-text-muted">Cari yönetimi</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-text-heading">Cari listesi</h1>
            <p className="mt-1 text-sm text-text-muted">
              Tanımlı cari kartları ve finans yetkisi varsa borç / alacak / bakiye.
            </p>
          </div>
        </div>
        <Link
          href="/dashboard/cari/yeni"
          className="inline-flex h-10 items-center justify-center gap-2 self-start rounded-[var(--radius-md)] bg-primary px-4 text-sm font-medium text-white shadow-sm transition hover:-translate-y-0.5 hover:bg-primary-hover hover:shadow-md lg:self-center"
        >
          <Plus className="h-4 w-4" />
          Yeni cari ekle
        </Link>
      </div>

      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="relative min-w-[240px] flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            type="search"
            className="w-full rounded-[var(--radius-md)] border border-border bg-slate-100 py-2.5 pl-9 pr-3 text-sm text-text-heading placeholder:text-text-muted shadow-inner focus:border-primary focus:bg-white focus:outline-none focus:ring-4 focus:ring-primary/12"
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

      <DataTable
        minWidth="1100px"
        columns={
              <tr>
                <th className="px-4 py-3">Kod</th>
                <th className="px-4 py-3">Ünvan / ad</th>
                <th className="px-4 py-3">Yapı</th>
                <th className="px-4 py-3">Roller</th>
                <th className="px-4 py-3">Durum</th>
                {canFinanceFis ? (
                  <>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Borç</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Alacak</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Bakiye</th>
                  </>
                ) : null}
                <th className="px-4 py-3">İletişim</th>
                <th className="min-w-[220px] whitespace-nowrap px-4 py-3 text-right">İşlem</th>
              </tr>
        }
      >
              {loading ? (
                Array.from({ length: 6 }).map((_, index) => (
                  <tr key={index}>
                    {Array.from({ length: colCount }).map((__, cellIndex) => (
                      <td key={cellIndex} className="px-4 py-4">
                        <Skeleton className="h-4 w-full" />
                      </td>
                    ))}
                  </tr>
                ))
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
                            <Badge tone="info">
                              Müşteri
                            </Badge>
                          )}
                          {row.roles.is_supplier && (
                            <Badge tone="warning">
                              Satıcı
                            </Badge>
                          )}
                          {row.roles.is_personnel && (
                            <Badge tone="accent">
                              Personel
                            </Badge>
                          )}
                        </div>
                      </td>
                      <td className="px-4 py-4">
                        <Badge tone={row.status === 'ACTIVE' ? 'success' : 'default'}>
                          {statusLabel[row.status] ?? row.status}
                        </Badge>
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
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-text-body hover:bg-slate-100"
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
                              className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-primary/20 bg-primary-soft px-2.5 py-1.5 text-xs font-semibold text-primary hover:bg-indigo-100"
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
      </DataTable>
    </div>
  );
}
