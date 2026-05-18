'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Factory, Loader2, RefreshCw, Search } from 'lucide-react';
import { useRouter, useSearchParams } from 'next/navigation';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import {
  listSalesPlannedProductionOrders,
  releaseProductionOrder,
  type ProductionOrderDTO,
} from '@/features/production/services/productionApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function fmtQty(v: string | number): string {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  return Number.isFinite(n)
    ? n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 4 })
    : String(v);
}

function statusStyle(s: string): string {
  switch (s) {
    case 'PLANNED':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'RELEASED':
      return 'bg-blue-50 text-blue-900 border-blue-200';
    case 'PARTIALLY_CONFIRMED':
      return 'bg-sky-50 text-sky-900 border-sky-200';
    case 'COMPLETED':
      return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    case 'CANCELLED':
      return 'bg-slate-100 text-slate-600 border-slate-200';
    default:
      return 'bg-slate-50 text-slate-800 border-slate-200';
  }
}

function buildListParams(filterText: string): Record<string, string | number> {
  const t = filterText.trim();
  const base: Record<string, string | number> = { limit: 500, status: 'PLANNED' };
  if (!t) return base;
  if (UUID_RE.test(t)) {
    return { ...base, sales_order_id: t };
  }
  return { ...base, document_no: t };
}

function SatisTalepleriInner() {
  const sp = useSearchParams();
  const router = useRouter();

  const initialFilter = useMemo(() => {
    const dn = (sp.get('document_no') ?? sp.get('belge') ?? '').trim();
    if (dn) return dn;
    return (sp.get('sales_order_id') ?? '').trim();
  }, [sp]);

  const [orders, setOrders] = useState<ProductionOrderDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [search, setSearch] = useState('');
  const [docFilter, setDocFilter] = useState(initialFilter);
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [releaseConfirm, setReleaseConfirm] = useState<ProductionOrderDTO | null>(null);
  const [successMsg, setSuccessMsg] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    setSuccessMsg('');
    try {
      const data = await listSalesPlannedProductionOrders(buildListParams(docFilter));
      setOrders(data ?? []);
    } catch (e) {
      setOrders([]);
      setError(getAxiosErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [docFilter]);

  useEffect(() => {
    void load();
  }, [load]);

  const syncUrl = useCallback(() => {
    const t = docFilter.trim();
    const q = new URLSearchParams();
    if (t) {
      if (UUID_RE.test(t)) q.set('sales_order_id', t);
      else q.set('document_no', t);
    }
    const qs = q.toString();
    router.replace(qs ? `/dashboard/production/satis-talepleri?${qs}` : '/dashboard/production/satis-talepleri', {
      scroll: false,
    });
  }, [docFilter, router]);

  const onLoadClick = () => {
    syncUrl();
    void load();
  };

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    let rows = orders;
    if (!q) return rows;
    return rows.filter((o) => {
      const blob = [
        o.order_no,
        o.material_name ?? '',
        o.material_number ?? '',
        o.source_sales_order_id ?? '',
        o.barcode_token,
        o.sales_order_document_no_snapshot ?? '',
        o.sales_order_partner_code ?? '',
        o.sales_order_partner_name ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return blob.includes(q);
    });
  }, [orders, search]);

  const runRelease = async (row: ProductionOrderDTO) => {
    if (row.status !== 'PLANNED') return;
    setBusyIds((prev) => new Set(prev).add(row.id));
    setError('');
    try {
      await releaseProductionOrder(row.id);
      setSuccessMsg(`Üretim emri aktarıldı: ${row.order_no}`);
      setReleaseConfirm(null);
      await load();
    } catch (e) {
      setError(getAxiosErrorMessage(e));
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(row.id);
        return next;
      });
    }
  };

  return (
    <>
      <div className="min-h-[calc(100vh-4rem)] w-full bg-[#F5F7FA] px-4 py-4 md:px-8 md:py-6">
        <div className="w-full max-w-none space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#1B6CF2]/15 bg-white p-5 shadow-sm">
            <div className="flex items-start gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1B6CF2] text-white shadow-md">
                <Factory className="h-6 w-6" aria-hidden />
              </div>
              <div>
                <h1 className="text-lg font-bold text-[#1E293B]">Satış kaynaklı üretim talepleri</h1>
                <p className="text-sm text-[#64748B]">
                  İhtiyaç planı veya siparişten oluşan{' '}
                  <code className="rounded bg-slate-100 px-1 font-mono text-xs">source_type=SALES_ORDER</code> planlı üretim
                  emirleri. Belge no veya tam sipariş UUID ile süzebilirsiniz.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
                <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} />
                Yenile
              </Button>
              <Link
                href="/dashboard/production"
                className="inline-flex h-9 items-center rounded-lg border border-[#E2E8F0] bg-white px-3 text-xs font-semibold text-[#475569] shadow-sm hover:border-[#1B6CF2]/35"
              >
                Üretim kokpiti
              </Link>
            </div>
          </div>

          <div className="flex w-full flex-wrap items-end gap-3 rounded-xl border border-[#E2E8F0] bg-white p-4">
            <div className="min-w-[200px] flex-1">
              <label className="text-xs font-medium text-[#64748B]" htmlFor="sale-prod-doc">
                Müşteri siparişi (belge no)
              </label>
              <input
                id="sale-prod-doc"
                value={docFilter}
                onChange={(ev) => setDocFilter(ev.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') onLoadClick();
                }}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
                placeholder="Örn. 20000033 — boşsa (liste limiti içinde) tümü"
              />
              <p className="mt-1 text-[10px] text-[#94A3B8]">Tam sipariş UUID ile de süzebilirsiniz.</p>
            </div>
            <div className="min-w-[240px] flex-1">
              <label className="text-xs font-medium text-[#64748B]" htmlFor="sale-prod-search">
                Liste içinde ara
              </label>
              <div className="relative mt-1">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#94A3B8]" aria-hidden />
                <input
                  id="sale-prod-search"
                  value={search}
                  onChange={(ev) => setSearch(ev.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] py-2 pl-9 pr-3 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
                  placeholder="Emir no, mamul, müşteri, belge…"
                />
              </div>
            </div>
            <Button type="button" size="sm" onClick={onLoadClick} disabled={loading}>
              Listeyi yükle
            </Button>
          </div>

          {successMsg ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">{successMsg}</div>
          ) : null}
          {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{error}</div> : null}

          <div className="w-full overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
            <div className="w-full overflow-x-auto">
              <table className="w-full min-w-[1280px] table-fixed text-left text-sm">
                <thead className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold text-[#64748B]">
                  <tr>
                    <th className="whitespace-nowrap px-4 py-3">Emir no</th>
                    <th className="px-4 py-3">Durum</th>
                    <th className="px-4 py-3">Mamul</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Planlanan</th>
                    <th className="whitespace-nowrap px-4 py-3 text-right">Teyit</th>
                    <th className="px-4 py-3">Belge</th>
                    <th className="whitespace-nowrap px-4 py-3">Müşteri no</th>
                    <th className="px-4 py-3">Müşteri adı</th>
                    <th className="whitespace-nowrap px-4 py-3">Sr.</th>
                    <th className="px-4 py-3">Kaynak</th>
                    <th className="w-[200px] whitespace-nowrap px-4 py-3 text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#F1F5F9] text-[#334155]">
                  {loading && orders.length === 0 ? (
                    <tr>
                      <td className="px-4 py-12 text-center text-[#64748B]" colSpan={11}>
                        <Loader2 className="mr-2 inline h-5 w-5 animate-spin text-[#1B6CF2]" aria-hidden />
                        Yükleniyor…
                      </td>
                    </tr>
                  ) : null}
                  {!loading && filtered.length === 0 ? (
                    <tr>
                      <td className="px-4 py-10 text-center text-[#64748B]" colSpan={11}>
                        Gösterilecek üretim emri yok.
                      </td>
                    </tr>
                  ) : null}
                  {filtered.map((o) => (
                    <tr key={o.id} className="hover:bg-slate-50/80">
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-xs font-semibold text-[#0F172A]">{o.order_no}</td>
                      <td className="px-4 py-2">
                        <span className={`inline-flex rounded-lg border px-2 py-0.5 text-[10px] font-bold uppercase ${statusStyle(o.status)}`}>
                          {o.status}
                        </span>
                      </td>
                      <td className="px-4 py-2">
                        <div className="truncate font-medium text-[#1E293B]">{o.material_name || o.material_number || '—'}</div>
                        <div className="truncate text-[11px] text-[#64748B]">{o.material_number}</div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{fmtQty(o.planned_quantity)}</td>
                      <td className="whitespace-nowrap px-4 py-2 text-right tabular-nums">{fmtQty(o.confirmed_quantity)}</td>
                      <td className="px-4 py-2">
                        {o.source_sales_order_id ? (
                          <div className="flex flex-wrap items-center gap-2">
                            <Link
                              href={`/dashboard/sales/siparis?id=${encodeURIComponent(o.source_sales_order_id)}&mode=view`}
                              className="font-semibold text-[#1B6CF2] hover:underline"
                            >
                              {o.sales_order_document_no_snapshot?.trim() || `SIP ${o.source_sales_order_id.slice(0, 8)}…`}
                            </Link>
                            <Link
                              href={`/dashboard/production/planlama?salesOrderId=${encodeURIComponent(o.source_sales_order_id)}`}
                              className="text-[11px] font-medium text-[#64748B] underline"
                            >
                              Plan
                            </Link>
                            <Link
                              href={`/dashboard/sales/ihtiyac-planlamasi?orderId=${encodeURIComponent(o.source_sales_order_id)}`}
                              className="text-[11px] font-medium text-[#64748B] underline"
                            >
                              İhtiyaç
                            </Link>
                          </div>
                        ) : (
                          <span className="text-[#94A3B8]">—</span>
                        )}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 font-mono text-xs text-[#334155]">
                        {o.sales_order_partner_code?.trim() || '—'}
                      </td>
                      <td className="max-w-[220px] px-4 py-2">
                        <div className="truncate text-sm" title={o.sales_order_partner_name ?? ''}>
                          {o.sales_order_partner_name?.trim() || '—'}
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-4 py-2 tabular-nums text-xs">{o.sales_order_line_no_snapshot ?? '—'}</td>
                      <td className="px-4 py-2 font-mono text-[11px] text-[#64748B]">{o.source_type}</td>
                      <td className="whitespace-nowrap px-4 py-2 text-right">
                        {o.status === 'PLANNED' ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            className="text-xs"
                            disabled={busyIds.has(o.id)}
                            onClick={() => setReleaseConfirm(o)}
                          >
                            {busyIds.has(o.id) ? (
                              <>
                                <Loader2 className="mr-1 inline h-3.5 w-3.5 animate-spin" aria-hidden />
                                İşleniyor
                              </>
                            ) : (
                              'Üretim emrine aktar'
                            )}
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[#94A3B8]">—</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={!!releaseConfirm}
        title="Üretim emrine aktar"
        description={
          releaseConfirm
            ? `${releaseConfirm.order_no} planlı emrini üretim hattına (serbest bırakma / released) aktaracaksınız. Devam edilsin mi?`
            : ''
        }
        confirmLabel="Evet, aktar"
        cancelLabel="Vazgeç"
        tone="primary"
        loading={releaseConfirm ? busyIds.has(releaseConfirm.id) : false}
        onClose={() => setReleaseConfirm(null)}
        onConfirm={() => {
          if (releaseConfirm) void runRelease(releaseConfirm);
        }}
      />
    </>
  );
}

function SuspenseFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[#64748B]">
      <Loader2 className="h-5 w-5 animate-spin text-[#1B6CF2]" aria-hidden />
      Yükleniyor…
    </div>
  );
}

export default function ProductionSatisTalepleriPage() {
  return (
    <Suspense fallback={<SuspenseFallback />}>
      <SatisTalepleriInner />
    </Suspense>
  );
}
