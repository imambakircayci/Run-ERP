'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ClipboardList,
  Factory,
  Layers,
  ListChecks,
  Loader2,
  RefreshCw,
  X,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  listSalesPlannedProductionOrders,
  releaseProductionOrder,
  releaseSalesPlannedProductionOrders,
  type ComponentRequirementDetailDTO,
  type ProductionOrderDTO,
  type ProductionOrderReleaseResultDTO,
} from '@/features/production/services/productionApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

function fmtQty(v: string | number): string {
  const n = typeof v === 'string' ? Number(v.replace(',', '.')) : v;
  return Number.isFinite(n)
    ? n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 4 })
    : String(v);
}

function todayStrLocal(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function statusTr(s: string): string {
  switch (s) {
    case 'PLANNED':
      return 'Planlı';
    case 'RELEASED':
      return 'Üretimde';
    case 'PARTIALLY_CONFIRMED':
      return 'Kısmen teyitli';
    case 'COMPLETED':
      return 'Tamamlandı';
    case 'CANCELLED':
      return 'İptal';
    default:
      return s;
  }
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

function bomSummary(o: ProductionOrderDTO): { text: string; critical: number } {
  const comps = o.components ?? [];
  const crit = comps.filter((c) => c.is_critical).length;
  return {
    text: `${comps.length} kalem`,
    critical: crit,
  };
}

function requirementActionLabel(a: ComponentRequirementDetailDTO['action']): string {
  switch (a) {
    case 'child_production_order':
      return 'Alt üretim';
    case 'purchase_requisition':
      return 'SAT';
    case 'covered':
      return 'Stok yeterli';
    case 'skipped':
      return 'Atlandı';
    default:
      return a;
  }
}

export default function UretimPlanlamaPage() {
  const [orders, setOrders] = useState<ProductionOrderDTO[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [bulkBusy, setBulkBusy] = useState(false);
  const [resultMsg, setResultMsg] = useState<string | null>(null);

  const [status, setStatus] = useState('PLANNED');
  const [salesOrderId, setSalesOrderId] = useState('');
  const [documentNo, setDocumentNo] = useState('');
  const [material, setMaterial] = useState('');
  const [targetFrom, setTargetFrom] = useState('');
  const [targetTo, setTargetTo] = useState('');

  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [detail, setDetail] = useState<ProductionOrderDTO | null>(null);
  const [lastRelease, setLastRelease] = useState<ProductionOrderReleaseResultDTO | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await listSalesPlannedProductionOrders({
        limit: 500,
        ...(status.trim() ? { status: status.trim() } : {}),
        ...(salesOrderId.trim() ? { sales_order_id: salesOrderId.trim() } : {}),
        ...(documentNo.trim() ? { document_no: documentNo.trim() } : {}),
        ...(material.trim() ? { material: material.trim() } : {}),
        ...(targetFrom.trim() ? { target_date_from: targetFrom.trim() } : {}),
        ...(targetTo.trim() ? { target_date_to: targetTo.trim() } : {}),
      });
      setOrders(data ?? []);
      setSelected(new Set());
    } catch (e) {
      setOrders([]);
      setError(getAxiosErrorMessage(e));
    } finally {
      setLoading(false);
    }
  }, [status, salesOrderId, documentNo, material, targetFrom, targetTo]);

  useEffect(() => {
    void load();
  }, [load]);

  const today = useMemo(() => todayStrLocal(), []);

  const kpis = useMemo(() => {
    let totalQty = 0;
    let overdue = 0;
    let dueToday = 0;
    for (const o of orders) {
      const pq = Number(o.planned_quantity);
      if (Number.isFinite(pq)) totalQty += pq;
      const td = o.target_date;
      if (td && o.status === 'PLANNED') {
        if (td < today) overdue += 1;
        else if (td === today) dueToday += 1;
      }
    }
    return {
      count: orders.length,
      totalQty,
      overdue,
      dueToday,
    };
  }, [orders, today]);

  const toggleOne = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAllOnPage = () => {
    const all = orders.map((o) => o.id);
    if (all.every((id) => selected.has(id))) {
      setSelected(new Set());
    } else {
      setSelected(new Set(all));
    }
  };

  const setBusy = (id: string, on: boolean) => {
    setBusyIds((prev) => {
      const n = new Set(prev);
      if (on) n.add(id);
      else n.delete(id);
      return n;
    });
  };

  const onReleaseOne = async (id: string) => {
    setBusy(id, true);
    setResultMsg(null);
    try {
      const res = await releaseProductionOrder(id);
      setLastRelease(res);
      const nPo = res.created_production_order_ids.length;
      const nPr = res.created_purchase_requisition_ids.length;
      let msg = `Emir üretime alındı (${res.released_order.order_no}). Alt üretim: ${nPo}, SAT: ${nPr}.`;
      if (res.skipped_lines.length) {
        msg += ` Uyarı: ${res.skipped_lines.slice(0, 5).join('; ')}${res.skipped_lines.length > 5 ? '…' : ''}`;
      }
      setResultMsg(msg);
      setDetail((d) => (d?.id === id ? res.released_order : d));
      await load();
    } catch (e) {
      setResultMsg(getAxiosErrorMessage(e));
    } finally {
      setBusy(id, false);
    }
  };

  const onBulkRelease = async () => {
    const ids = [...selected];
    if (ids.length === 0) return;
    setBulkBusy(true);
    setResultMsg(null);
    try {
      const res = await releaseSalesPlannedProductionOrders(ids);
      const ok = res.released.length;
      const bad = res.failed.length;
      const subPo = res.released.reduce((acc, r) => acc + r.created_production_order_ids.length, 0);
      const subPr = res.released.reduce((acc, r) => acc + r.created_purchase_requisition_ids.length, 0);
      setResultMsg(
        `Tamamlandı: ${ok} emir üretime alındı${bad ? `, ${bad} hata` : ''}. Toplam alt üretim: ${subPo}, SAT: ${subPr}.` +
          (bad
            ? ` ${res.failed.map((f) => `${f.order_id.slice(0, 8)}…: ${f.detail}`).join(' · ')}`
            : ''),
      );
      await load();
    } catch (e) {
      setResultMsg(getAxiosErrorMessage(e));
    } finally {
      setBulkBusy(false);
    }
  };

  const allSelected =
    orders.length > 0 && orders.every((o) => selected.has(o.id));

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F5F7FA] p-4 md:p-6">
      <div className="mx-auto max-w-[1680px] space-y-4">
        <header className="flex flex-wrap items-start justify-between gap-4 rounded-2xl border border-[#1B6CF2]/15 bg-white p-5 shadow-sm">
          <div className="flex items-start gap-3">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#1B6CF2] text-white shadow-md">
              <Factory className="h-6 w-6" aria-hidden />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#1E293B]">Üretim planlama</h1>
              <p className="text-sm text-[#64748B]">
                Satış siparişi onayında oluşan <strong className="font-medium text-[#475569]">PLANNED</strong> emirler (satış
                kaynaklı) burada listelenir; serbest bırakarak <strong>RELEASED</strong> üretim iş listesine alırsınız.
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
        </header>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-[#64748B]">Listelenen emir</div>
            <div className="mt-1 text-2xl font-bold text-[#1E293B]">{kpis.count}</div>
          </div>
          <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
            <div className="text-xs font-medium text-[#64748B]">Toplam plan miktarı</div>
            <div className="mt-1 text-2xl font-bold text-[#1E293B]">{fmtQty(kpis.totalQty)}</div>
          </div>
          <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 shadow-sm">
            <div className="flex items-center gap-1 text-xs font-medium text-amber-900">
              <AlertTriangle className="h-3.5 w-3.5" aria-hidden />
              Termini geçen (planlı)
            </div>
            <div className="mt-1 text-2xl font-bold text-amber-950">{kpis.overdue}</div>
          </div>
          <div className="rounded-xl border border-sky-200 bg-sky-50/80 p-4 shadow-sm">
            <div className="flex items-center gap-1 text-xs font-medium text-sky-900">
              <Calendar className="h-3.5 w-3.5" aria-hidden />
              Bugün termin
            </div>
            <div className="mt-1 text-2xl font-bold text-sky-950">{kpis.dueToday}</div>
          </div>
          <div className="rounded-xl border border-[#1B6CF2]/25 bg-[#EBF3FF]/60 p-4 shadow-sm">
            <div className="flex items-center gap-1 text-xs font-medium text-[#1B6CF2]">
              <ListChecks className="h-3.5 w-3.5" aria-hidden />
              Seçili kayıt
            </div>
            <div className="mt-1 text-2xl font-bold text-[#0B3F8C]">{selected.size}</div>
          </div>
        </div>

        <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
          <div className="mb-3 text-xs font-bold uppercase tracking-wide text-[#94A3B8]">Filtreler</div>
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
            <div>
              <label className="text-xs font-medium text-[#64748B]" htmlFor="spf-status">
                Durum (API: boş=PLANNED, tümü=ALL)
              </label>
              <select
                id="spf-status"
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              >
                <option value="PLANNED">Planlı (PLANNED)</option>
                <option value="ALL">Tümü (ALL)</option>
                <option value="RELEASED">Üretimde (RELEASED)</option>
                <option value="PARTIALLY_CONFIRMED">Kısmen teyitli</option>
                <option value="COMPLETED">Tamamlandı</option>
                <option value="CANCELLED">İptal</option>
              </select>
            </div>
            <div>
              <label className="text-xs font-medium text-[#64748B]" htmlFor="spf-so">
                Satış siparişi UUID
              </label>
              <input
                id="spf-so"
                value={salesOrderId}
                onChange={(e) => setSalesOrderId(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] px-3 py-2 font-mono text-xs text-[#1E293B] outline-none focus:border-[#1B6CF2]"
                placeholder="Opsiyonel"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#64748B]" htmlFor="spf-doc">
                Sipariş belge no (içerir)
              </label>
              <input
                id="spf-doc"
                value={documentNo}
                onChange={(e) => setDocumentNo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#64748B]" htmlFor="spf-mat">
                Mamul kod / ad
              </label>
              <input
                id="spf-mat"
                value={material}
                onChange={(e) => setMaterial(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#64748B]" htmlFor="spf-from">
                Hedef tarih — başlangıç
              </label>
              <input
                id="spf-from"
                type="date"
                value={targetFrom}
                onChange={(e) => setTargetFrom(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              />
            </div>
            <div>
              <label className="text-xs font-medium text-[#64748B]" htmlFor="spf-to">
                Hedef tarih — bitiş
              </label>
              <input
                id="spf-to"
                type="date"
                value={targetTo}
                onChange={(e) => setTargetTo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              />
            </div>
          </div>
          <div className="mt-4 flex flex-wrap gap-2">
            <Button type="button" size="sm" onClick={() => void load()} disabled={loading}>
              Listeyi uygula
            </Button>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => {
                setStatus('PLANNED');
                setSalesOrderId('');
                setDocumentNo('');
                setMaterial('');
                setTargetFrom('');
                setTargetTo('');
              }}
            >
              Filtreleri sıfırla
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={selected.size === 0 || bulkBusy}
              onClick={() => void onBulkRelease()}
            >
              {bulkBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              Seçilileri üretime al
            </Button>
          </div>
        </div>

        {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">{error}</div> : null}
        {resultMsg ? (
          <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-sm text-[#334155]">{resultMsg}</div>
        ) : null}

        <div className="overflow-hidden rounded-xl border border-[#E2E8F0] bg-white shadow-sm">
          <div className="max-w-full overflow-x-auto">
            <table className="min-w-[1200px] w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E2E8F0] bg-[#F8FAFC] text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                  <th className="w-10 px-3 py-3">
                    <input
                      type="checkbox"
                      className="rounded border-[#CBD5E1]"
                      checked={allSelected}
                      onChange={() => toggleAllOnPage()}
                      aria-label="Sayfadakilerin tümünü seç"
                    />
                  </th>
                  <th className="px-3 py-3">Üretim no</th>
                  <th className="px-3 py-3">Satış belge / satır</th>
                  <th className="px-3 py-3">Mamul</th>
                  <th className="px-3 py-3">Plan</th>
                  <th className="px-3 py-3">Depo</th>
                  <th className="px-3 py-3">Hedef</th>
                  <th className="px-3 py-3">Durum</th>
                  <th className="px-3 py-3">BOM</th>
                  <th className="px-3 py-3 text-right">İşlem</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-12 text-center text-[#64748B]">
                      <Loader2 className="mx-auto mb-2 h-8 w-8 animate-spin text-[#1B6CF2]" aria-hidden />
                      Yükleniyor…
                    </td>
                  </tr>
                ) : orders.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="px-4 py-12 text-center text-[#64748B]">
                      Kayıt yok veya filtrelere uyan emir yok.
                    </td>
                  </tr>
                ) : (
                  orders.map((o) => {
                    const bs = bomSummary(o);
                    return (
                      <tr key={o.id} className="border-b border-[#F1F5F9] hover:bg-[#F8FAFC]/90">
                        <td className="px-3 py-2.5 align-middle">
                          <input
                            type="checkbox"
                            className="rounded border-[#CBD5E1]"
                            checked={selected.has(o.id)}
                            disabled={o.status !== 'PLANNED'}
                            onChange={() => toggleOne(o.id)}
                            aria-label="Seç"
                          />
                        </td>
                        <td className="px-3 py-2.5 align-middle font-mono text-xs font-semibold text-[#0F172A]">{o.order_no}</td>
                        <td className="px-3 py-2.5 align-middle">
                          <div className="text-xs text-[#1E293B]">{o.sales_order_document_no_snapshot ?? '—'}</div>
                          <div className="text-[11px] text-[#94A3B8]">Satır {o.sales_order_line_no_snapshot ?? '—'}</div>
                          {o.source_sales_order_id ? (
                            <Link
                              className="text-[11px] font-medium text-[#1B6CF2] hover:underline"
                              href={`/dashboard/sales/siparis?id=${encodeURIComponent(o.source_sales_order_id)}&mode=view`}
                            >
                              Siparişi aç
                            </Link>
                          ) : null}
                        </td>
                        <td className="px-3 py-2.5 align-middle">
                          <div className="font-medium text-[#1E293B]">{o.material_name ?? '—'}</div>
                          <div className="text-xs text-[#94A3B8]">{o.material_number ?? o.material_id}</div>
                        </td>
                        <td className="px-3 py-2.5 align-middle tabular-nums">{fmtQty(o.planned_quantity)}</td>
                        <td className="px-3 py-2.5 align-middle text-xs text-[#475569]">{o.warehouse_name ?? '—'}</td>
                        <td className="px-3 py-2.5 align-middle text-xs tabular-nums">{o.target_date ?? '—'}</td>
                        <td className="px-3 py-2.5 align-middle">
                          <span
                            className={cn(
                              'inline-flex rounded-lg border px-2 py-0.5 text-[11px] font-bold',
                              statusStyle(o.status),
                            )}
                          >
                            {statusTr(o.status)}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 align-middle text-xs text-[#475569]">
                          <span className="inline-flex items-center gap-1">
                            <Layers className="h-3.5 w-3.5 text-[#94A3B8]" aria-hidden />
                            {bs.text}
                            {bs.critical > 0 ? (
                              <span className="rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-900">
                                {bs.critical} kritik
                              </span>
                            ) : null}
                          </span>
                          <button
                            type="button"
                            className="mt-0.5 block text-[11px] font-medium text-[#1B6CF2] hover:underline"
                            onClick={() => setDetail(o)}
                          >
                            Detay
                          </button>
                        </td>
                        <td className="px-3 py-2.5 align-middle text-right">
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            disabled={o.status !== 'PLANNED' || busyIds.has(o.id)}
                            onClick={() => void onReleaseOne(o.id)}
                          >
                            {busyIds.has(o.id) ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Üretime al'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        <p className="text-center text-xs text-[#94A3B8]">
          Üretime alındığında BOM bileşenleri ihtiyaca göre patlatılır: üretilecek kalemler için alt üretim emirleri, satınalınacak
          kalemler için onaylı SAT oluşturulur. Kritik bileşen stoğu yetersizse işlem reddedilir.
        </p>
      </div>

      <div
        className={cn(
          'fixed inset-0 z-40 bg-black/20 transition-opacity',
          detail ? 'opacity-100' : 'pointer-events-none opacity-0',
        )}
        role="presentation"
        onClick={() => {
          setDetail(null);
          setLastRelease(null);
        }}
      />
      <aside
        className={cn(
          'fixed right-0 top-0 z-50 flex h-full w-full max-w-lg flex-col border-l border-[#E2E8F0] bg-white shadow-2xl transition-transform duration-200',
          detail ? 'translate-x-0' : 'translate-x-full',
        )}
      >
        <div className="flex items-center justify-between border-b border-[#E2E8F0] px-4 py-3">
          <div className="flex items-center gap-2">
            <ClipboardList className="h-5 w-5 text-[#1B6CF2]" aria-hidden />
            <span className="font-semibold text-[#1E293B]">Emir &amp; BOM detayı</span>
          </div>
          <button
            type="button"
            className="rounded-lg p-2 text-[#64748B] hover:bg-[#F5F7FA]"
            onClick={() => {
              setDetail(null);
              setLastRelease(null);
            }}
            aria-label="Kapat"
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        {detail && (
          <div className="flex flex-1 flex-col gap-4 overflow-y-auto p-4 text-sm">
            <div>
              <div className="text-lg font-bold text-[#1E293B]">{detail.order_no}</div>
              <div className="mt-1 text-[#64748B]">{detail.material_name}</div>
              <div className="mt-2">
                <span className={cn('rounded-md border px-2 py-0.5 text-xs font-semibold', statusStyle(detail.status))}>
                  {statusTr(detail.status)}
                </span>
              </div>
            </div>
            <div className="rounded-xl bg-[#F5F7FA] p-3 text-[#1E293B]">
              <div>
                Plan: <strong>{fmtQty(detail.planned_quantity)}</strong>
              </div>
              <div>
                Depo: <strong>{detail.warehouse_name ?? '—'}</strong>
              </div>
              <div>
                Hedef: <strong>{detail.target_date ?? '—'}</strong>
              </div>
            </div>
            {detail.source_sales_order_id ? (
              <div className="space-y-2">
                <div className="text-xs font-bold uppercase tracking-wide text-[#94A3B8]">Satış siparişi</div>
                <Link
                  href={`/dashboard/sales/siparis?id=${encodeURIComponent(detail.source_sales_order_id)}&mode=view`}
                  className="inline-flex items-center rounded-lg border border-[#1B6CF2]/30 bg-[#EBF3FF] px-3 py-2 text-xs font-semibold text-[#1B6CF2] hover:bg-[#DBEAFE]"
                >
                  Sipariş ekranına git
                </Link>
                <Link
                  href={`/dashboard/sales/ihtiyac-planlamasi?orderId=${encodeURIComponent(detail.source_sales_order_id)}`}
                  className="ml-2 inline-flex items-center rounded-lg border border-[#E2E8F0] px-3 py-2 text-xs font-semibold text-[#475569] hover:border-[#1B6CF2]/35"
                >
                  İhtiyaç planı
                </Link>
              </div>
            ) : null}
            {lastRelease && lastRelease.released_order.id === detail.id ? (
              <div className="space-y-3 rounded-xl border border-[#E2E8F0] bg-[#FAFBFC] p-3">
                <div className="text-xs font-bold uppercase tracking-wide text-[#94A3B8]">Son serbest bırakma (MRP)</div>
                <div className="grid grid-cols-2 gap-2 text-xs text-[#334155]">
                  <div>
                    Yeni alt üretim: <strong>{lastRelease.created_production_order_ids.length}</strong>
                  </div>
                  <div>
                    Yeni SAT: <strong>{lastRelease.created_purchase_requisition_ids.length}</strong>
                  </div>
                </div>
                {lastRelease.created_production_order_ids.length ? (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-[#64748B]">Alt üretim emri (id)</div>
                    <ul className="max-h-24 overflow-y-auto font-mono text-[10px] text-[#334155]">
                      {lastRelease.created_production_order_ids.map((oid) => (
                        <li key={oid}>{oid}</li>
                      ))}
                    </ul>
                    <Link
                      href="/dashboard/production"
                      className="mt-1 inline-block text-[11px] font-medium text-[#1B6CF2] hover:underline"
                    >
                      Üretim kokpitine git
                    </Link>
                  </div>
                ) : null}
                {lastRelease.created_purchase_requisition_ids.length ? (
                  <div>
                    <div className="mb-1 text-[11px] font-medium text-[#64748B]">Satınalma talebi (id)</div>
                    <ul className="space-y-1 font-mono text-[10px]">
                      {lastRelease.created_purchase_requisition_ids.map((pid) => (
                        <li key={pid}>
                          <Link
                            href="/dashboard/procurement/talep/liste"
                            className="text-[#1B6CF2] hover:underline"
                          >
                            {pid}
                          </Link>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
                {lastRelease.requirements.length ? (
                  <div>
                    <div className="mb-2 text-[11px] font-bold uppercase tracking-wide text-[#94A3B8]">
                      Bileşen ihtiyaç özeti
                    </div>
                    <div className="max-h-48 overflow-y-auto overflow-x-auto rounded-lg border border-[#F1F5F9]">
                      <table className="w-full min-w-[280px] text-left text-[11px]">
                        <thead className="bg-[#F8FAFC] text-[#64748B]">
                          <tr>
                            <th className="px-2 py-1.5">Malzeme</th>
                            <th className="px-2 py-1.5 text-right">Net ihtiyaç</th>
                            <th className="px-2 py-1.5">Aksiyon</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#F1F5F9]">
                          {lastRelease.requirements.map((r, idx) => (
                            <tr key={`${r.component_material_id}-${idx}`}>
                              <td className="px-2 py-1.5">
                                {r.material_number ?? `${r.component_material_id.slice(0, 8)}…`}
                              </td>
                              <td className="px-2 py-1.5 text-right tabular-nums">{fmtQty(r.shortfall)}</td>
                              <td className="px-2 py-1.5 text-[#475569]">
                                {requirementActionLabel(r.action)}
                                {r.note ? <span className="block text-[10px] text-[#94A3B8]">{r.note}</span> : null}
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : null}
              </div>
            ) : null}
            <div>
              <div className="mb-2 text-xs font-bold uppercase tracking-wide text-[#94A3B8]">BOM bileşenleri</div>
              <ul className="space-y-2">
                {(detail.components ?? []).map((c) => (
                  <li
                    key={c.id}
                    className={cn(
                      'rounded-lg border px-2 py-2 text-sm',
                      c.is_critical ? 'border-amber-200 bg-amber-50/80' : 'border-[#E2E8F0] bg-white',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <span className="font-medium">{c.component_material_name ?? c.component_material_number}</span>
                        {c.is_critical ? (
                          <span className="ml-2 rounded bg-amber-200 px-1.5 text-[10px] font-bold text-amber-950">
                            KRİTİK
                          </span>
                        ) : null}
                      </div>
                      <span className="shrink-0 tabular-nums text-[#475569]">{fmtQty(c.required_quantity)}</span>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            {detail.status === 'PLANNED' ? (
              <Button type="button" className="w-full" disabled={busyIds.has(detail.id)} onClick={() => void onReleaseOne(detail.id)}>
                {busyIds.has(detail.id) ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                Üretime al (RELEASED)
              </Button>
            ) : null}
          </div>
        )}
      </aside>
    </div>
  );
}
