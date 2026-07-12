'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, Eye, Loader2, Package, Plus, RefreshCw, Search } from 'lucide-react';
import { cn } from '@/utils/cn';
import { useSalesPackages } from '../hooks/useSalesPackages';
import type { SalesPackageStatus } from '../types';
import { PackageStatusBadge } from './PackageStatusBadge';

const STATUS_OPTIONS: { value: SalesPackageStatus | ''; label: string }[] = [
  { value: '', label: 'Tüm durumlar' },
  { value: 'draft', label: 'Taslak' },
  { value: 'active', label: 'Aktif' },
  { value: 'passive', label: 'Pasif' },
];

const TH = 'px-3.5 py-2.5 text-left text-[10px] font-bold uppercase tracking-[0.08em] text-text-muted border-b border-border-soft whitespace-nowrap';
const TD = 'px-3.5 py-3 align-middle';

function fmtDate(s: string | null): string {
  if (!s) return '—';
  const d = new Date(s);
  if (Number.isNaN(d.getTime())) return s;
  return d.toLocaleDateString('tr-TR');
}

function validityLabel(from: string | null, to: string | null): string {
  if (!from && !to) return '—';
  return `${fmtDate(from)} – ${fmtDate(to)}`;
}

export function PackageList() {
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState<SalesPackageStatus | ''>('');
  const [validOn, setValidOn] = useState('');

  const { items, loading, error, reload } = useSalesPackages({
    status,
    valid_on: validOn || undefined,
  });

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (p) => p.package_no.toLowerCase().includes(q) || p.name.toLowerCase().includes(q),
    );
  }, [items, query]);

  const stats = useMemo(() => {
    let active = 0;
    let draft = 0;
    let passive = 0;
    for (const p of items) {
      if (p.status === 'active') active += 1;
      else if (p.status === 'draft') draft += 1;
      else passive += 1;
    }
    return { total: items.length, active, draft, passive };
  }, [items]);

  return (
    <div className="flex w-full max-w-none flex-col gap-[18px] px-1 pb-12">
      {/* Hero */}
      <section className="page-banner rounded-[18px] px-6 py-[26px] text-white sm:px-[30px]">
        <div className="relative z-10">
          <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/70">
            SATIŞ / TANIMLAR
          </div>
          <h1 className="text-[26px] font-semibold tracking-[-0.01em]">Paketler</h1>
          <p className="mt-1.5 max-w-[640px] text-[13.5px] text-white/85">
            Satış paketleri / setleri tanımlayın; liste üzerinden görüntüleyin veya değiştirin. Paket adı manuel
            ya da satırlardan otomatik türetilebilir.
          </p>
          <div className="mt-[18px] flex flex-wrap items-center gap-2 text-xs">
            <span className="ml-auto text-white/70">
              {stats.total} paket · {stats.active} aktif · {stats.draft} taslak · {stats.passive} pasif
            </span>
          </div>
        </div>
      </section>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">{error}</div>
      ) : null}

      {/* Tablo kartı */}
      <div className="overflow-hidden rounded-[14px] border border-border bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-border-soft px-[18px] py-3.5">
          <strong className="text-sm text-text-heading">Paket listesi</strong>
          <span className="font-mono text-[11px] text-text-muted">{filtered.length} kayıt</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative w-[220px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Paket no veya ad ara…"
                className="h-8 w-full rounded-lg border border-border bg-slate-50 pl-8 pr-3 text-xs text-text-heading outline-none focus:border-primary"
              />
            </div>
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as SalesPackageStatus | '')}
              className="h-8 cursor-pointer rounded-lg border border-border bg-slate-50 px-2 text-xs text-text-body outline-none focus:border-primary"
            >
              {STATUS_OPTIONS.map((o) => (
                <option key={o.value || 'all'} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={validOn}
              onChange={(e) => setValidOn(e.target.value)}
              title="Bu tarihte geçerli paketler"
              className="h-8 rounded-lg border border-border bg-slate-50 px-2 text-xs text-text-body outline-none focus:border-primary"
            />
            <button
              type="button"
              onClick={() => void reload()}
              disabled={loading}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 text-xs font-medium text-text-body transition hover:bg-slate-50 disabled:opacity-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden /> Yenile
            </button>
            <Link
              href="/dashboard/sales/packages/new"
              className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-gradient-to-r from-primary to-primary-hover px-3 text-xs font-medium text-white shadow-sm transition hover:brightness-105"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden /> Yeni Paket
            </Link>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-slate-50/60">
                <th className={cn(TH, 'w-[120px]')}>Paket No</th>
                <th className={cn(TH, 'min-w-[220px]')}>Ad</th>
                <th className={cn(TH, 'w-[100px]')}>Durum</th>
                <th className={cn(TH, 'w-[90px] text-center')}>Satır</th>
                <th className={cn(TH, 'hidden w-[180px] md:table-cell')}>Geçerlilik</th>
                <th className={cn(TH, 'hidden w-[120px] lg:table-cell')}>Güncellenme</th>
                <th className={cn(TH, 'w-[90px] text-right')} />
              </tr>
            </thead>
            <tbody>
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-16 text-center text-text-muted">
                    <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="p-0">
                    <div className="flex flex-col items-center px-6 py-14 text-center text-text-muted">
                      <Package className="mb-3 h-10 w-10 opacity-35" strokeWidth={1.5} />
                      <p className="text-sm font-semibold text-text-body">Paket bulunamadı</p>
                      <Link
                        href="/dashboard/sales/packages/new"
                        className="mt-4 text-sm font-semibold text-primary underline"
                      >
                        Yeni paket oluşturun
                      </Link>
                    </div>
                  </td>
                </tr>
              ) : (
                filtered.map((p) => (
                  <tr key={p.id} className="row-hover border-t border-border-soft">
                    <td className={TD}>
                      <Link
                        href={`/dashboard/sales/packages/${p.id}?mode=view`}
                        className="font-mono text-xs font-bold text-primary hover:underline"
                      >
                        {p.package_no}
                      </Link>
                    </td>
                    <td className={cn(TD, 'max-w-[280px]')}>
                      <span className="truncate text-[13px] font-semibold text-text-heading">{p.name}</span>
                    </td>
                    <td className={TD}>
                      <PackageStatusBadge status={p.status} />
                    </td>
                    <td className={cn(TD, 'text-center font-mono tabular-nums')}>{p.line_count}</td>
                    <td className={cn(TD, 'hidden text-xs text-text-body md:table-cell')}>
                      {validityLabel(p.valid_from, p.valid_to)}
                    </td>
                    <td className={cn(TD, 'hidden text-xs text-text-muted lg:table-cell')}>
                      {fmtDate(p.updated_at)}
                    </td>
                    <td className={cn(TD, 'pr-4 text-right')}>
                      <div className="flex justify-end gap-1">
                        <Link
                          href={`/dashboard/sales/packages/${p.id}?mode=view`}
                          title="Görüntüle"
                          className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                        >
                          <Eye className="h-3.5 w-3.5" aria-hidden />
                        </Link>
                        <Link
                          href={`/dashboard/sales/packages/${p.id}?mode=edit`}
                          title="Değiştir"
                          className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                        >
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                        </Link>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
