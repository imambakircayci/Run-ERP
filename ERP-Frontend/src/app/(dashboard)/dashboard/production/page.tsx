'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Factory, PackagePlus, RefreshCw, Search, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  cancelProductionOrder,
  confirmProductionOrder,
  listProductionOrders,
  planProductionFromSalesOrder,
  releaseProductionOrder,
  type ProductionOrderDTO,
} from '@/features/production/services/productionApi';
import { SalesOrderPlanSearchHelpDialog } from '@/features/production/components/SalesOrderPlanSearchHelpDialog';
import { getApiErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

function fmtQty(v: string | number): string {
  const n = typeof v === 'string' ? Number(v) : v;
  return Number.isFinite(n)
    ? n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 4 })
    : String(v);
}

function remaining(o: ProductionOrderDTO): number {
  const p = Number(o.planned_quantity);
  const c = Number(o.confirmed_quantity);
  if (!Number.isFinite(p) || !Number.isFinite(c)) return 0;
  return Math.max(0, p - c);
}

function statusStyle(s: string): string {
  switch (s) {
    case 'PLANNED':
      return 'bg-amber-100 text-amber-900 border-amber-200';
    case 'RELEASED':
      return 'bg-[#EBF3FF] text-[#1B6CF2] border-blue-200';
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

function bucketFor(order: ProductionOrderDTO): 'todo' | 'doing' | 'done' {
  if (order.status === 'COMPLETED') return 'done';
  if (order.status === 'CANCELLED') return 'done';
  if (order.status === 'PLANNED') return 'todo';
  return 'doing';
}

export default function ProductionCockpitPage() {
  const [rows, setRows] = useState<ProductionOrderDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<ProductionOrderDTO | null>(null);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [salesOrderId, setSalesOrderId] = useState('');
  const [salesOrderSearchOpen, setSalesOrderSearchOpen] = useState(false);
  const [planMsg, setPlanMsg] = useState<string | null>(null);
  const [confirmQty, setConfirmQty] = useState('');
  const [filterQ, setFilterQ] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await listProductionOrders({ limit: 500 });
      setRows(data);
    } catch (e: unknown) {
      setRows([]);
      setError(getApiErrorMessage(e, 'Liste yüklenemedi'));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const filteredRows = useMemo(() => {
    const q = filterQ.trim().toLowerCase();
    if (!q) return rows;
    return rows.filter(
      (o) =>
        (o.order_no || '').toLowerCase().includes(q) ||
        (o.material_name || '').toLowerCase().includes(q) ||
        (o.material_number || '').toLowerCase().includes(q) ||
        (o.source_sales_order_id || '').toLowerCase().includes(q) ||
        (o.sales_order_document_no_snapshot || '').toLowerCase().includes(q),
    );
  }, [rows, filterQ]);

  const { todo, doing, done } = useMemo(() => {
    const a: ProductionOrderDTO[] = [];
    const b: ProductionOrderDTO[] = [];
    const d: ProductionOrderDTO[] = [];
    for (const o of filteredRows) {
      const k = bucketFor(o);
      if (k === 'todo') a.push(o);
      else if (k === 'doing') b.push(o);
      else d.push(o);
    }
    return { todo: a, doing: b, done: d };
  }, [filteredRows]);

  const openDetail = (o: ProductionOrderDTO) => {
    setSelected(o);
    setDrawerOpen(true);
    setConfirmQty(String(remaining(o) || ''));
  };

  const runPlanFromSales = async () => {
    const id = salesOrderId.trim();
    if (!id) return;
    setPlanMsg(null);
    try {
      const res = await planProductionFromSalesOrder(id);
      setPlanMsg(
        `${res.created_order_ids.length} yeni emir. Atlanan: ${res.skipped_lines.length ? res.skipped_lines.join('; ') : '—'}`,
      );
      await load();
    } catch (e: unknown) {
      setPlanMsg(getApiErrorMessage(e, 'Plan hatası'));
    }
  };

  const onConfirmPartial = async () => {
    if (!selected) return;
    try {
      await confirmProductionOrder(selected.id, { quantity: confirmQty.replace(',', '.') });
      setDrawerOpen(false);
      setSelected(null);
      await load();
    } catch (e: unknown) {
      setError(getApiErrorMessage(e, 'Teyit hatası'));
    }
  };

  const onRelease = async () => {
    if (!selected) return;
    try {
      await releaseProductionOrder(selected.id);
      const fresh = await listProductionOrders({ limit: 500 });
      setRows(fresh);
      const u = fresh.find((r) => r.id === selected.id);
      if (u) {
        setSelected(u);
      }
    } catch (e: unknown) {
      setError(getApiErrorMessage(e, 'Serbest bırakılamadı'));
    }
  };

  const onCancel = async () => {
    if (!selected) return;
    try {
      await cancelProductionOrder(selected.id);
      setDrawerOpen(false);
      setSelected(null);
      await load();
    } catch (e: unknown) {
      setError(getApiErrorMessage(e, 'İptal edilemedi'));
    }
  };

  const Column = ({
    title,
    tone,
    items,
  }: {
    title: string;
    tone: 'slate' | 'blue' | 'green';
    items: ProductionOrderDTO[];
  }) => {
    const ring =
      tone === 'blue'
        ? 'border-[#1B6CF2]/20'
        : tone === 'green'
          ? 'border-emerald-200'
          : 'border-slate-200';
    return (
      <div className={cn('flex min-h-[420px] flex-1 flex-col rounded-2xl border bg-white/95 p-3 shadow-sm', ring)}>
        <div className="mb-3 flex items-center justify-between px-1">
          <h3 className="text-sm font-semibold text-[#1E293B]">{title}</h3>
          <span className="rounded-full bg-[#F5F7FA] px-2 py-0.5 text-xs font-medium text-[#64748B]">
            {items.length}
          </span>
        </div>
        <div className="flex flex-1 flex-col gap-2 overflow-y-auto">
          {items.map((o) => (
            <div
              key={o.id}
              role="button"
              tabIndex={0}
              onClick={() => openDetail(o)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  openDetail(o);
                }
              }}
              className="rounded-xl border border-[#E2E8F0] bg-white p-3 text-left shadow-sm transition hover:border-[#1B6CF2]/35 hover:shadow-md"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-[#1E293B]">{o.material_name || o.material_number || 'Mamul'}</div>
                  <div className="text-xs text-[#64748B]">
                    {o.order_no} · Barkod {o.barcode_token.slice(0, 8)}…
                    {(o.production_level ?? 0) > 0 ? (
                      <span className="ml-1 rounded bg-amber-50 px-1 text-[10px] text-amber-900">L{o.production_level}</span>
                    ) : null}
                  </div>
                  {o.source_sales_order_id ? (
                    <div
                      className="truncate text-[10px] text-[#94A3B8]"
                      title={
                        (o.sales_order_document_no_snapshot || '').trim()
                          ? `${(o.sales_order_document_no_snapshot || '').trim()}${o.sales_order_line_no_snapshot != null ? ` · SH ${String(o.sales_order_line_no_snapshot)}` : ''}`
                          : o.source_sales_order_id
                      }
                    >
                      {(o.sales_order_document_no_snapshot || '').trim() ? (
                        <>
                          Sipariş <span className="font-medium text-[#64748B]">{(o.sales_order_document_no_snapshot || '').trim()}</span>
                          {o.sales_order_line_no_snapshot != null && o.sales_order_line_no_snapshot !== undefined ? (
                            <span> · Satır {o.sales_order_line_no_snapshot}</span>
                          ) : null}
                        </>
                      ) : (
                        <>Sipariş bağlı · belge no yok</>
                      )}
                    </div>
                  ) : null}
                </div>
                <span className={cn('shrink-0 rounded-lg border px-2 py-0.5 text-[10px] font-bold', statusStyle(o.status))}>
                  {o.status}
                </span>
              </div>
              <div className="mt-2 flex items-center justify-between text-xs text-[#64748B]">
                <span>
                  {fmtQty(o.confirmed_quantity)} / {fmtQty(o.planned_quantity)}
                </span>
                {o.target_date && <span>Vade {o.target_date}</span>}
              </div>
              <Link
                href={`/dashboard/production/emir/${encodeURIComponent(o.order_no)}`}
                className="mt-2 inline-flex text-xs font-semibold text-[#1B6CF2] hover:underline"
                onClick={(e) => e.stopPropagation()}
              >
                Tam ekran detay →
              </Link>
            </div>
          ))}
          {items.length === 0 && (
            <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-[#E2E8F0] p-6 text-sm text-[#94A3B8]">
              Kayıt yok
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F5F7FA] p-4 md:p-6">
      <div className="mx-auto max-w-[1600px] space-y-6">
        <div className="relative overflow-hidden rounded-2xl border border-[#1B6CF2]/15 bg-gradient-to-br from-[#EBF3FF]/90 via-white to-sky-50/80 p-6 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-[#1B6CF2] text-white shadow-md">
                <Factory className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-[#1E293B]">Üretim kokpiti</h1>
                <p className="text-sm text-[#64748B]">Bekleyen, üretimde ve tamamlanan emirler — tek ekranda</p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
                <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} />
                Yenile
              </Button>
              <Link href="/dashboard/production/yeni">
                <Button type="button">
                  <PackagePlus className="mr-2 h-4 w-4" />
                  Yeni emir
                </Button>
              </Link>
              <Link href="/dashboard/production/emir">
                <Button type="button" variant="secondary">
                  Emir detayı
                </Button>
              </Link>
              <Link href="/dashboard/production/planlama">
                <Button type="button" variant="secondary">
                  Plan ekranı
                </Button>
              </Link>
              <Link href="/dashboard/production/terminal">
                <Button type="button" variant="secondary">
                  Saha terminali
                </Button>
              </Link>
              <Link href="/dashboard/production/toplu-teyit">
                <Button type="button" variant="secondary">
                  Toplu teyit
                </Button>
              </Link>
              <Link href="/dashboard/production/satis-talepleri">
                <Button type="button" variant="secondary">
                  Satış talepleri
                </Button>
              </Link>
              <Link href="/dashboard/production/uretim-planlama">
                <Button type="button" variant="secondary">
                  Üretim planlama
                </Button>
              </Link>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-white/60 bg-white/70 p-3">
            <div className="flex min-w-[240px] flex-1 flex-col gap-1">
              <label className="text-xs font-medium text-[#64748B]" htmlFor="sales-plan-id">
                Siparişten plan (satış siparişi)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="sales-plan-id"
                  value={salesOrderId}
                  onChange={(ev) => setSalesOrderId(ev.target.value)}
                  className="min-w-[200px] flex-1 rounded-lg border border-[#E2E8F0] px-3 py-2 font-mono text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
                  placeholder="Sipariş UUID — «Sipariş bul» veya yapıştırın"
                  autoComplete="off"
                />
                <Button type="button" variant="secondary" onClick={() => setSalesOrderSearchOpen(true)}>
                  <Search className="mr-2 h-4 w-4" />
                  Sipariş bul
                </Button>
              </div>
              <p className="text-[11px] text-[#94A3B8]">Belge no, tarih ve müşteri ile arama penceresi; isterseniz UUID’yi doğrudan yapıştırabilirsiniz.</p>
            </div>
            <Button type="button" variant="secondary" onClick={() => void runPlanFromSales()}>
              Planı çalıştır
            </Button>
          </div>
          <SalesOrderPlanSearchHelpDialog
            open={salesOrderSearchOpen}
            onClose={() => setSalesOrderSearchOpen(false)}
            onSelect={(id) => setSalesOrderId(id)}
          />
          {planMsg && <p className="mt-2 text-sm text-[#64748B]">{planMsg}</p>}
        </div>

        {error && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">{error}</div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <input
            value={filterQ}
            onChange={(e) => setFilterQ(e.target.value)}
            className="min-w-[220px] flex-1 rounded-xl border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
            placeholder="Filtrele: emir no, mamul, sipariş UUID…"
            aria-label="Üretim emirlerinde ara"
          />
        </div>

        <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
          <Column title="Bekleyenler" tone="slate" items={todo} />
          <Column title="Üretimde" tone="blue" items={doing} />
          <Column title="Tamamlandı / İptal" tone="green" items={done} />
        </div>
      </div>

      <div
        className={cn(
          'fixed inset-0 z-40 bg-black/20 transition-opacity lg:bg-black/10',
          drawerOpen ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        role="presentation"
        onClick={() => setDrawerOpen(false)}
      />

      <aside
        className={cn(
          'fixed right-0 top-0 z-50 flex h-full w-full max-w-md flex-col border-l border-[#E2E8F0] bg-white shadow-2xl transition-transform duration-200',
          drawerOpen ? 'translate-x-0' : 'translate-x-full',
        )}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
          <span className="font-semibold text-[#1E293B]">Emir detayı</span>
          <button
            type="button"
            className="rounded-lg p-2 text-[#64748B] hover:bg-[#F5F7FA]"
            onClick={() => setDrawerOpen(false)}
            aria-label="Kapat"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {selected && (
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4">
            <div>
              <div className="text-lg font-bold text-[#1E293B]">{selected.material_name}</div>
              <div className="text-sm text-[#64748B]">
                {selected.order_no} · {selected.source_type}
                {selected.source_sales_order_id ? (
                  <>
                    {' '}
                    ·{' '}
                    <Link
                      href={`/dashboard/production/planlama?salesOrderId=${encodeURIComponent(selected.source_sales_order_id)}`}
                      className="text-[#1B6CF2] hover:underline"
                      onClick={(e) => e.stopPropagation()}
                    >
                      Sipariş planı
                    </Link>
                  </>
                ) : null}
              </div>
              <div className="mt-2 text-sm">
                <span className={cn('rounded-md border px-2 py-0.5 text-xs font-semibold', statusStyle(selected.status))}>
                  {selected.status}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-[#F5F7FA] p-3 text-sm text-[#1E293B]">
              <div>
                Planlanan: <strong>{fmtQty(selected.planned_quantity)}</strong>
              </div>
              <div>
                Teyit: <strong>{fmtQty(selected.confirmed_quantity)}</strong>
              </div>
              <div>
                Kalan: <strong>{fmtQty(remaining(selected))}</strong>
              </div>
            </div>
            <div>
              <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[#94A3B8]">BOM bileşenleri (doğrudan)</div>
              <ul className="space-y-2 text-sm">
                {selected.components.map((c) => (
                  <li key={c.id} className="rounded-lg border border-[#E2E8F0] px-2 py-1.5">
                    <span className="font-medium">{c.component_material_name || c.component_material_number}</span>
                    <span className="text-[#64748B]">
                      {' '}
                      — {fmtQty(c.required_quantity)} (çıkan {fmtQty(c.issued_quantity)})
                    </span>
                  </li>
                ))}
              </ul>
            </div>
            {selected.status !== 'COMPLETED' && selected.status !== 'CANCELLED' && (
              <div className="space-y-2 border-t border-[#E2E8F0] pt-4">
                <label className="text-xs font-medium text-[#64748B]" htmlFor="cf-qty">
                  Teyit miktarı (mamul)
                </label>
                <input
                  id="cf-qty"
                  value={confirmQty}
                  onChange={(ev) => setConfirmQty(ev.target.value)}
                  className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-lg outline-none focus:border-[#1B6CF2]"
                />
                <div className="flex flex-wrap gap-2">
                  <Button type="button" onClick={() => void onConfirmPartial()}>
                    Teyit ver
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => void onRelease()}>
                    Serbest bırak
                  </Button>
                  <Button type="button" variant="secondary" onClick={() => void onCancel()}>
                    İptal (teyitsiz)
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </aside>
    </div>
  );
}
