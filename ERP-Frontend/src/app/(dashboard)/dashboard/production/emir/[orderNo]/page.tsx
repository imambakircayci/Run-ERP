'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import {
  ArrowLeft,
  Barcode,
  ClipboardList,
  Copy,
  Factory,
  Loader2,
  Package,
  Printer,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import { getProductionOrderByOrderNo, type ProductionOrderDTO } from '@/features/production/services/productionApi';
import { printProductionUnitLabels } from '@/features/production/utils/printUnitLabelSheets';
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

export default function ProductionEmirDetayPage() {
  const params = useParams();
  const raw = typeof params.orderNo === 'string' ? params.orderNo : '';
  const orderNo = raw ? decodeURIComponent(raw) : '';

  const [order, setOrder] = useState<ProductionOrderDTO | null>(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);
  const [copyHint, setCopyHint] = useState<string | null>(null);
  const [selectedUnitIds, setSelectedUnitIds] = useState<Set<string>>(() => new Set());
  const [printBusy, setPrintBusy] = useState(false);
  const [printErr, setPrintErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!orderNo.trim()) {
      setOrder(null);
      setLoading(false);
      setErr('Geçersiz emir numarası.');
      return;
    }
    setLoading(true);
    setErr(null);
    try {
      const o = await getProductionOrderByOrderNo(orderNo);
      setOrder(o);
    } catch (e: unknown) {
      setOrder(null);
      setErr(getApiErrorMessage(e, 'Emir yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [orderNo]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setSelectedUnitIds(new Set());
  }, [order?.id]);

  const sortedConfirmations = useMemo(() => {
    if (!order?.confirmations?.length) return [];
    return [...order.confirmations].sort(
      (a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
    );
  }, [order]);

  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopyHint(`${label} kopyalandı`);
      window.setTimeout(() => setCopyHint(null), 2000);
    } catch {
      setCopyHint('Panoya kopyalanamadı');
      window.setTimeout(() => setCopyHint(null), 2000);
    }
  };

  const unitIds = useMemo(() => order?.units?.map((u) => u.id) ?? [], [order?.units]);
  const allUnitsSelected =
    unitIds.length > 0 && unitIds.every((id) => selectedUnitIds.has(id));
  const selectedUnits = useMemo(
    () => order?.units?.filter((u) => selectedUnitIds.has(u.id)) ?? [],
    [order?.units, selectedUnitIds],
  );

  const toggleUnit = (id: string) => {
    setSelectedUnitIds((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const toggleAllUnits = () => {
    setSelectedUnitIds((prev) => {
      if (unitIds.length === 0) return prev;
      if (unitIds.every((id) => prev.has(id))) return new Set();
      return new Set(unitIds);
    });
  };

  const onPrintLabels = async () => {
    if (!order || selectedUnits.length === 0) return;
    setPrintBusy(true);
    setPrintErr(null);
    try {
      await printProductionUnitLabels(order, selectedUnits);
    } catch (e: unknown) {
      setPrintErr(getApiErrorMessage(e, 'Yazdırma hazırlanamadı'));
      window.setTimeout(() => setPrintErr(null), 5000);
    } finally {
      setPrintBusy(false);
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F5F7FA]">
      <div className="border-b border-[#E2E8F0] bg-white/90 shadow-sm">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-6">
          <div className="flex flex-wrap items-center gap-3 text-sm">
            <Link
              href="/dashboard/production"
              className="inline-flex items-center gap-1.5 font-medium text-[#64748B] hover:text-[#1B6CF2]"
            >
              <Factory className="h-4 w-4" />
              Kokpit
            </Link>
            <span className="text-[#CBD5E1]">/</span>
            <Link href="/dashboard/production/emir" className="font-medium text-[#64748B] hover:text-[#1B6CF2]">
              Emir sorgula
            </Link>
            <span className="text-[#CBD5E1]">/</span>
            <span className="font-mono font-semibold text-[#1E293B]">{orderNo || '—'}</span>
          </div>
          <Button type="button" variant="secondary" className="h-9" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
            <span className="ml-1">Yenile</span>
          </Button>
        </div>
      </div>

      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6 md:px-6 md:py-8">
        {copyHint && (
          <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2 text-sm text-emerald-800">{copyHint}</div>
        )}
        {printErr && (
          <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">{printErr}</div>
        )}

        {loading && (
          <div className="flex min-h-[40vh] items-center justify-center gap-2 text-[#64748B]">
            <Loader2 className="h-8 w-8 animate-spin text-[#1B6CF2]" />
            <span>Yükleniyor…</span>
          </div>
        )}

        {!loading && err && (
          <div className="rounded-2xl border border-red-200 bg-red-50 px-5 py-4 text-red-800">
            <p className="font-medium">{err}</p>
            <Link href="/dashboard/production/emir" className="mt-2 inline-flex items-center gap-1 text-sm text-[#1B6CF2] hover:underline">
              <ArrowLeft className="h-4 w-4" />
              Sorgu ekranına dön
            </Link>
          </div>
        )}

        {!loading && !err && order && (
          <>
            <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-gradient-to-br from-white to-[#F8FAFC] shadow-sm">
              <div className="border-b border-[#E2E8F0] bg-[#1B6CF2]/[0.06] px-5 py-5 md:px-8 md:py-8">
                <div className="flex flex-col gap-4 md:flex-row md:items-start md:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <ClipboardList className="h-6 w-6 shrink-0 text-[#1B6CF2]" />
                      <h1 className="font-mono text-xl font-bold tracking-tight text-[#1E293B] md:text-2xl">{order.order_no}</h1>
                      <span
                        className={cn('rounded-lg border px-2.5 py-0.5 text-xs font-bold uppercase', statusStyle(order.status))}
                      >
                        {order.status}
                      </span>
                    </div>
                    <p className="mt-2 text-lg font-semibold text-[#1E293B]">{order.material_name || order.material_number || 'Mamul'}</p>
                    <p className="mt-1 text-sm text-[#64748B]">
                      {order.material_number ? <span className="font-mono">{order.material_number}</span> : null}
                      {order.source_type ? (
                        <span>
                          {' '}
                          · Kaynak: {order.source_type}
                          {order.sales_order_document_no_snapshot ? ` · ${order.sales_order_document_no_snapshot}` : ''}
                        </span>
                      ) : null}
                    </p>
                    {order.source_sales_order_id ? (
                      <Link
                        href={`/dashboard/production/planlama?salesOrderId=${encodeURIComponent(order.source_sales_order_id)}`}
                        className="mt-2 inline-block text-sm font-medium text-[#1B6CF2] hover:underline"
                      >
                        Sipariş planı ekranına git →
                      </Link>
                    ) : null}
                  </div>
                </div>
              </div>

              <div className="grid gap-4 px-5 py-5 sm:grid-cols-2 lg:grid-cols-4 md:px-8">
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#94A3B8]">Planlanan</div>
                  <div className="mt-1 text-2xl font-bold text-[#1E293B]">{fmtQty(order.planned_quantity)}</div>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#94A3B8]">Teyit (toplam)</div>
                  <div className="mt-1 text-2xl font-bold text-[#1E293B]">{fmtQty(order.confirmed_quantity)}</div>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#94A3B8]">Kalan</div>
                  <div className="mt-1 text-2xl font-bold text-[#1B6CF2]">{fmtQty(remaining(order))}</div>
                </div>
                <div className="rounded-xl border border-[#E2E8F0] bg-white p-4 shadow-sm">
                  <div className="text-xs font-semibold uppercase tracking-wide text-[#94A3B8]">Depo</div>
                  <div className="mt-1 text-sm font-semibold text-[#1E293B]">{order.warehouse_name || '—'}</div>
                  {order.target_date ? (
                    <div className="mt-2 text-xs text-[#64748B]">Vade: {order.target_date}</div>
                  ) : null}
                </div>
              </div>
            </div>

            <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm md:p-6">
              <div className="mb-4 flex items-center gap-2">
                <Barcode className="h-5 w-5 text-[#1B6CF2]" />
                <h2 className="text-lg font-bold text-[#1E293B]">Mamul emir barkodu</h2>
              </div>
              <p className="mb-3 text-sm text-[#64748B]">Terminal veya el terminalinde okutma / sahadan teyit için kopyalayın.</p>
              <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
                <div className="min-w-0 flex-1 break-all rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] px-4 py-4 font-mono text-lg font-semibold tracking-wider text-[#1E293B]">
                  {order.barcode_token}
                </div>
                <Button
                  type="button"
                  variant="secondary"
                  className="shrink-0"
                  onClick={() => void copyText('Barkod', order.barcode_token)}
                >
                  <Copy className="mr-2 h-4 w-4" />
                  Kopyala
                </Button>
              </div>
            </section>

            <section className="rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
              <div className="border-b border-[#E2E8F0] px-5 py-4 md:px-6">
                <h2 className="text-lg font-bold text-[#1E293B]">Teyitler</h2>
                <p className="text-sm text-[#64748B]">Kronolojik (en yeni üstte); stok hareketine giren her teyit satırı.</p>
              </div>
              {sortedConfirmations.length === 0 ? (
                <p className="px-5 py-10 text-center text-sm text-[#94A3B8] md:px-6">Henüz teyit kaydı yok.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[640px] text-left text-sm">
                    <thead className="bg-[#F8FAFC] text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                      <tr>
                        <th className="px-4 py-3 md:px-6">Tarih / saat</th>
                        <th className="px-4 py-3">Miktar (mamul)</th>
                        <th className="px-4 py-3">Oluşturan</th>
                        <th className="px-4 py-3 md:pr-6">Not</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {sortedConfirmations.map((c) => (
                        <tr key={c.id} className="hover:bg-[#F8FAFC]/80">
                          <td className="whitespace-nowrap px-4 py-3 text-[#1E293B] md:px-6">
                            {new Date(c.created_at).toLocaleString('tr-TR')}
                          </td>
                          <td className="px-4 py-3 font-medium">{fmtQty(c.quantity)}</td>
                          <td className="font-mono text-xs text-[#64748B]">{c.created_by ?? '—'}</td>
                          <td className="max-w-md px-4 py-3 text-[#64748B] md:pr-6">{c.note?.trim() || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {order.status !== 'PLANNED' && order.units && order.units.length > 0 ? (
              <section className="rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
                <div className="flex flex-col gap-3 border-b border-[#E2E8F0] px-5 py-4 md:flex-row md:items-center md:justify-between md:px-6">
                  <div>
                    <h2 className="text-lg font-bold text-[#1E293B]">Birim barkodları</h2>
                    <p className="text-sm text-[#64748B]">Lot / paket bazlı üretim birimleri. Seçip karekod etiketi yazdırın.</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-4">
                    <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-[#1E293B]">
                      <input
                        type="checkbox"
                        className="h-4 w-4 rounded border-[#CBD5E1] text-[#1B6CF2] focus:ring-[#1B6CF2]"
                        checked={allUnitsSelected}
                        onChange={toggleAllUnits}
                      />
                      Tümünü seç
                    </label>
                    <Button
                      type="button"
                      variant="secondary"
                      disabled={selectedUnits.length === 0 || printBusy}
                      onClick={() => void onPrintLabels()}
                    >
                      {printBusy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Printer className="mr-2 h-4 w-4" />}
                      Çıktı al (QR etiket)
                    </Button>
                  </div>
                </div>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[620px] text-left text-sm">
                    <thead className="bg-[#F8FAFC] text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                      <tr>
                        <th className="w-10 px-2 py-3 md:w-12 md:px-3" aria-label="Seç" />
                        <th className="px-4 py-3 md:px-6">#</th>
                        <th className="px-4 py-3">Miktar</th>
                        <th className="px-4 py-3">Durum</th>
                        <th className="px-4 py-3 md:pr-6">Barkod</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {order.units.map((u) => (
                        <tr key={u.id} className={selectedUnitIds.has(u.id) ? 'bg-[#EBF3FF]/40' : undefined}>
                          <td className="px-2 py-3 md:px-3">
                            <input
                              type="checkbox"
                              className="h-4 w-4 rounded border-[#CBD5E1] text-[#1B6CF2] focus:ring-[#1B6CF2]"
                              checked={selectedUnitIds.has(u.id)}
                              onChange={() => toggleUnit(u.id)}
                              aria-label={`Birim ${u.unit_index} seç`}
                            />
                          </td>
                          <td className="px-4 py-3 md:px-6">{u.unit_index}</td>
                          <td className="px-4 py-3">{fmtQty(u.quantity)}</td>
                          <td className="px-4 py-3">{u.status}</td>
                          <td className="px-4 py-3 md:pr-6">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="break-all font-mono text-xs">{u.barcode_value}</span>
                              <button
                                type="button"
                                className="shrink-0 text-[#1B6CF2] hover:underline"
                                onClick={() => void copyText('Birim barkodu', u.barcode_value)}
                              >
                                Kopyala
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </section>
            ) : null}

            <section className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm md:p-6">
              <div className="mb-4 flex items-center gap-2">
                <Package className="h-5 w-5 text-[#1B6CF2]" />
                <h2 className="text-lg font-bold text-[#1E293B]">BOM bileşenleri (doğrudan)</h2>
              </div>
              <ul className="space-y-2">
                {order.components.map((c) => (
                  <li key={c.id} className="flex flex-wrap items-baseline justify-between gap-2 rounded-xl border border-[#E2E8F0] px-3 py-2.5 text-sm">
                    <span className="font-medium text-[#1E293B]">{c.component_material_name || c.component_material_number}</span>
                    <span className="text-[#64748B]">
                      İhtiyaç {fmtQty(c.required_quantity)} · Çıkan {fmtQty(c.issued_quantity)}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
