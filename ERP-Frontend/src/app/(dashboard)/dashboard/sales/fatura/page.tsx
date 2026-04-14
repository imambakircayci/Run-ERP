'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { SALES_INVOICE_POST, SALES_ORDER_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getPartner } from '@/features/partners/services/partnerApi';
import { getSalesOrder, listSalesOrders, postSalesInvoice } from '@/features/sales/services/salesApi';
import type { SalesOrderHeaderResponse, SalesOrderLineResponse } from '@/features/sales/services/salesApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { PartnerAddressDto, PartnerResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function invoiceableLines(order: SalesOrderHeaderResponse): SalesOrderLineResponse[] {
  return order.lines.filter((l) => l.line_kind !== 'PACKAGE_ROOT');
}

function openQtyForInvoice(order: SalesOrderHeaderResponse, ln: SalesOrderLineResponse): number {
  const q = Number(ln.quantity);
  const inv = Number(ln.invoiced_quantity);
  if (order.delivery_note_policy === 'REQUIRED') {
    const del = Number(ln.delivered_quantity);
    return Math.max(0, del - inv);
  }
  return Math.max(0, q - inv);
}

function formatAddress(a: PartnerAddressDto): string {
  const parts = [a.line1, a.line2, a.neighborhood, a.district, a.city, a.postal_code, a.country].filter(
    (x) => x != null && String(x).trim() !== '',
  );
  return `${a.label}: ${parts.join(', ')}`;
}

export default function SalesInvoicePage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([SALES_ORDER_VIEW]);
  const canPost = hasAllPermissions([SALES_INVOICE_POST]);

  const [orders, setOrders] = useState<SalesOrderHeaderResponse[]>([]);
  const [loadingList, setLoadingList] = useState(true);
  const [orderId, setOrderId] = useState('');
  const [detail, setDetail] = useState<SalesOrderHeaderResponse | null>(null);
  const [partner, setPartner] = useState<PartnerResponse | null>(null);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [qtyByLine, setQtyByLine] = useState<Record<string, string>>({});
  const [invoiceDate, setInvoiceDate] = useState(todayIsoDate);
  const [documentNo, setDocumentNo] = useState('');
  const [note, setNote] = useState('');
  const [shipIdx, setShipIdx] = useState('');
  const [billIdx, setBillIdx] = useState('');
  const [shipExtra, setShipExtra] = useState('');
  const [billExtra, setBillExtra] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');

  const loadList = useCallback(async () => {
    if (!canView) return;
    setLoadingList(true);
    try {
      const rows = await listSalesOrders({ limit: 100 });
      setOrders(rows.filter((o) => o.status !== 'DRAFT' && o.status !== 'CANCELLED'));
    } catch {
      setOrders([]);
    } finally {
      setLoadingList(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  useEffect(() => {
    void listWarehouses(true).then(setWarehouses).catch(() => setWarehouses([]));
  }, []);

  const loadDetail = async (id: string) => {
    if (!id) {
      setDetail(null);
      setPartner(null);
      return;
    }
    try {
      const o = await getSalesOrder(id);
      setDetail(o);
      setWarehouseId(o.warehouse_id ?? '');
      setShipIdx('');
      setBillIdx('');
      setShipExtra('');
      setBillExtra('');
      const next: Record<string, string> = {};
      for (const ln of invoiceableLines(o)) {
        const open = openQtyForInvoice(o, ln);
        next[ln.id] = open > 0 ? String(open) : '';
      }
      setQtyByLine(next);
      try {
        const p = await getPartner(o.partner_id);
        setPartner(p);
        if (p.addresses.length > 0) {
          const del = p.addresses.map((a, i) => ({ a, i })).find(({ a }) => a.is_default_delivery);
          const inv = p.addresses.map((a, i) => ({ a, i })).find(({ a }) => a.is_default_invoice);
          setShipIdx(String(del?.i ?? 0));
          setBillIdx(String(inv?.i ?? 0));
        }
      } catch {
        setPartner(null);
      }
    } catch {
      setDetail(null);
      setPartner(null);
    }
  };

  useEffect(() => {
    void loadDetail(orderId);
  }, [orderId]);

  const linesForSubmit = useMemo(() => {
    if (!detail) return [];
    return invoiceableLines(detail)
      .map((ln) => {
        const raw = (qtyByLine[ln.id] ?? '').trim();
        const q = raw === '' ? 0 : Number(raw);
        return { ln, q };
      })
      .filter(({ q }) => q > 0);
  }, [detail, qtyByLine]);

  const shipSnapshot = useMemo(() => {
    const extra = shipExtra.trim();
    if (partner && shipIdx !== '') {
      const i = Number(shipIdx);
      const a = partner.addresses[i];
      if (a) {
        const base = formatAddress(a);
        return extra ? `${base}\n${extra}` : base;
      }
    }
    return extra || null;
  }, [partner, shipIdx, shipExtra]);

  const billSnapshot = useMemo(() => {
    const extra = billExtra.trim();
    if (partner && billIdx !== '') {
      const i = Number(billIdx);
      const a = partner.addresses[i];
      if (a) {
        const base = formatAddress(a);
        return extra ? `${base}\n${extra}` : base;
      }
    }
    return extra || null;
  }, [partner, billIdx, billExtra]);

  const orderWarehouseLabel = useMemo(() => {
    if (!detail?.warehouse_id) return 'Varsayılan depo (siparişte belirtilmedi)';
    const w = warehouses.find((x) => x.id === detail.warehouse_id);
    return w ? `${w.code} — ${w.name}` : detail.warehouse_id;
  }, [detail, warehouses]);

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMsg('');
    if (!canPost || !detail) return;
    if (!linesForSubmit.length) {
      setError('En az bir satır için miktar girin.');
      return;
    }
    setBusy(true);
    try {
      await postSalesInvoice({
        sales_order_id: detail.id,
        invoice_date: invoiceDate,
        document_no: documentNo.trim() || null,
        note: note.trim() || null,
        ship_to_address_snapshot: shipSnapshot,
        billing_address_snapshot: billSnapshot,
        warehouse_id: warehouseId.trim() ? warehouseId : null,
        lines: linesForSubmit.map(({ ln, q }) => ({ sales_order_line_id: ln.id, quantity: q })),
      });
      setMsg('Fatura kaydedildi.');
      setOrderId('');
      setDetail(null);
      setPartner(null);
      await loadList();
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Satış siparişi görüntüleme yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/sales"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-2xl font-bold text-text-heading">Satış faturası</h1>
      </div>

      <Card className="rounded-2xl border-slate-200/90 p-6">
        <p className="text-sm text-text-body">
          İrsaliye kullanılmayan siparişlerde stok çıkışı (601) fatura ile yapılır. Fatura başlığında sevk ve fatura adresi
          anlık görüntü olarak saklanır.
        </p>
        {error ? (
          <div className="mt-3 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{error}</div>
        ) : null}
        {msg ? (
          <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
            {msg}
          </div>
        ) : null}
        <form className="mt-4 space-y-4" onSubmit={onSubmit}>
          <div>
            <label className="block text-sm font-semibold text-slate-800">Sipariş</label>
            <select
              className="mt-1 block w-full h-11 rounded-xl border border-border bg-white px-3 text-sm"
              value={orderId}
              onChange={(e) => setOrderId(e.target.value)}
              disabled={loadingList}
            >
              <option value="">Seçin</option>
              {orders.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.document_no ?? o.id.slice(0, 8)} — {o.status} ({o.delivery_note_policy})
                </option>
              ))}
            </select>
          </div>
          {detail ? (
            <>
              <div className="rounded-lg border border-border bg-slate-50/80 p-3 text-xs text-text-body">
                <p>
                  <span className="text-text-muted">Sipariş tarihi:</span> {detail.order_date}
                </p>
                <p>
                  <span className="text-text-muted">Termin:</span> {detail.due_date ?? '—'}
                </p>
                <p>
                  <span className="text-text-muted">Sipariş deposu:</span> {orderWarehouseLabel}
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <label className="block text-sm font-semibold text-slate-800">Fatura tarihi</label>
                  <Input type="date" className="mt-1" value={invoiceDate} onChange={(e) => setInvoiceDate(e.target.value)} />
                </div>
                <div>
                  <label className="block text-sm font-semibold text-slate-800">Belge no</label>
                  <Input className="mt-1" value={documentNo} onChange={(e) => setDocumentNo(e.target.value)} />
                </div>
              </div>
              <div>
                <label className="block text-sm font-semibold text-slate-800">Stok çıkış deposu (irsaliyesiz sipariş)</label>
                <select
                  className="mt-1 block w-full h-11 rounded-xl border border-border bg-white px-3 text-sm"
                  value={warehouseId}
                  onChange={(e) => setWarehouseId(e.target.value)}
                >
                  <option value="">Sipariş / varsayılan</option>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-xs text-text-muted">
                  Siparişte depo seçiliyse aynı depo ile gönderilmelidir.
                </p>
              </div>
              {partner && partner.addresses.length > 0 ? (
                <div className="grid gap-4 sm:grid-cols-2">
                  <div>
                    <label className="block text-sm font-semibold text-slate-800">Sevk adresi</label>
                    <select
                      className="mt-1 block w-full h-11 rounded-xl border border-border bg-white px-3 text-sm"
                      value={shipIdx}
                      onChange={(e) => setShipIdx(e.target.value)}
                    >
                      {partner.addresses.map((a, i) => (
                        <option key={`s-${i}-${a.label}`} value={String(i)}>
                          {formatAddress(a)}
                        </option>
                      ))}
                    </select>
                    <textarea
                      className="mt-2 min-h-[56px] w-full rounded-xl border border-border bg-white px-3 py-2 text-xs"
                      value={shipExtra}
                      onChange={(e) => setShipExtra(e.target.value)}
                      placeholder="Sevk adresi ek metin"
                    />
                  </div>
                  <div>
                    <label className="block text-sm font-semibold text-slate-800">Fatura adresi</label>
                    <select
                      className="mt-1 block w-full h-11 rounded-xl border border-border bg-white px-3 text-sm"
                      value={billIdx}
                      onChange={(e) => setBillIdx(e.target.value)}
                    >
                      {partner.addresses.map((a, i) => (
                        <option key={`b-${i}-${a.label}`} value={String(i)}>
                          {formatAddress(a)}
                        </option>
                      ))}
                    </select>
                    <textarea
                      className="mt-2 min-h-[56px] w-full rounded-xl border border-border bg-white px-3 py-2 text-xs"
                      value={billExtra}
                      onChange={(e) => setBillExtra(e.target.value)}
                      placeholder="Fatura adresi ek metin"
                    />
                  </div>
                </div>
              ) : (
                <p className="text-xs text-amber-800">Cari adresleri yüklenemedi; yalnızca not alanı kullanılabilir.</p>
              )}
              <div>
                <label className="block text-sm font-semibold text-slate-800">Not</label>
                <Input className="mt-1" value={note} onChange={(e) => setNote(e.target.value)} />
              </div>
              <table className="w-full text-left text-sm">
                <thead>
                  <tr className="border-b border-border text-text-muted">
                    <th className="py-2 pr-2">Satır</th>
                    <th className="py-2 pr-2">Faturalanabilir</th>
                    <th className="py-2">Fatura</th>
                  </tr>
                </thead>
                <tbody>
                  {invoiceableLines(detail).map((ln) => {
                    const open = openQtyForInvoice(detail, ln);
                    return (
                      <tr key={ln.id} className="border-b border-border/70">
                        <td className="py-2 pr-2">
                          <div className="font-medium text-text-heading">{ln.material_name_snapshot}</div>
                          <div className="text-xs text-text-muted">
                            {ln.line_kind}
                            {ln.material_type_snapshot ? ` · ${ln.material_type_snapshot}` : ''}
                          </div>
                        </td>
                        <td className="py-2 pr-2">{open}</td>
                        <td className="py-2">
                          <Input
                            className="h-9 max-w-[120px]"
                            value={qtyByLine[ln.id] ?? ''}
                            onChange={(e) => setQtyByLine((p) => ({ ...p, [ln.id]: e.target.value }))}
                            disabled={open <= 0}
                          />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </>
          ) : null}
          <Button type="submit" disabled={busy || !canPost || !detail}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Faturayı kaydet'}
          </Button>
        </form>
      </Card>
    </div>
  );
}
