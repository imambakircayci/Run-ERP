'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { PROCUREMENT_ORDER_CREATE, PROCUREMENT_ORDER_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import {
  createPurchaseOrder,
  listPurchaseOrders,
  type PurchaseOrderHeaderResponse,
} from '@/features/procurement/services/procurementApi';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

type LineDraft = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  ordered_quantity: string;
  unit_price: string;
};

function todayIsoDate(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export default function SatinAlmaSiparisPage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([PROCUREMENT_ORDER_VIEW]);
  const canCreate = hasAllPermissions([PROCUREMENT_ORDER_CREATE]);

  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [orders, setOrders] = useState<PurchaseOrderHeaderResponse[]>([]);
  const [listLoading, setListLoading] = useState(true);

  const [partnerId, setPartnerId] = useState('');
  const [orderDate, setOrderDate] = useState(todayIsoDate);
  const [currency, setCurrency] = useState('TRY');
  const [documentNo, setDocumentNo] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([
    {
      key: crypto.randomUUID(),
      material_id: '',
      unit_of_measure_id: '',
      ordered_quantity: '1',
      unit_price: '',
    },
  ]);

  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [s, m, u] = await Promise.all([getSuppliers(), listMaterials(), listUnitsOfMeasure()]);
      setSuppliers(s);
      setMaterials(m);
      setUnits(u);
    } catch {
      setSuppliers([]);
      setMaterials([]);
      setUnits([]);
    } finally {
      setLoadingRefs(false);
    }
  }, []);

  const loadOrders = useCallback(async () => {
    if (!canView) return;
    setListLoading(true);
    try {
      const rows = await listPurchaseOrders({ limit: 50 });
      setOrders(rows);
    } catch {
      setOrders([]);
    } finally {
      setListLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        key: crypto.randomUUID(),
        material_id: '',
        unit_of_measure_id: '',
        ordered_quantity: '1',
        unit_price: '',
      },
    ]);
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const updateLine = (key: string, patch: Partial<LineDraft>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.material_id != null && patch.material_id !== l.material_id) {
          const mat = materials.find((m) => m.id === patch.material_id);
          if (mat) {
            next.unit_of_measure_id = mat.base_unit_of_measure_id;
          }
        }
        return next;
      }),
    );
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError('');
    setSuccess('');
    if (!canCreate || !partnerId) {
      setFormError('Tedarikçi seçimi zorunludur.');
      return;
    }
    const payloadLines = lines
      .filter((l) => l.material_id && l.unit_of_measure_id)
      .map((l) => {
        const up = l.unit_price.trim();
        return {
          material_id: l.material_id,
          unit_of_measure_id: l.unit_of_measure_id,
          ordered_quantity: Number(l.ordered_quantity),
          unit_price: up === '' ? null : Number(up),
        };
      });
    if (!payloadLines.length) {
      setFormError('En az bir geçerli satır girin.');
      return;
    }
    for (const pl of payloadLines) {
      if (!Number.isFinite(pl.ordered_quantity) || pl.ordered_quantity <= 0) {
        setFormError('Sipariş miktarları pozitif olmalıdır.');
        return;
      }
      if (pl.unit_price != null && (!Number.isFinite(pl.unit_price) || pl.unit_price < 0)) {
        setFormError('Birim fiyat geçersiz.');
        return;
      }
    }
    setSubmitting(true);
    try {
      await createPurchaseOrder({
        partner_id: partnerId,
        order_date: orderDate,
        currency_code: currency,
        document_no: documentNo.trim() || null,
        lines: payloadLines,
      });
      setSuccess('Sipariş oluşturuldu.');
      await loadOrders();
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
    }
  };

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfayı görüntülemek için &quot;Satınalma siparişlerini görüntüle&quot; yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/procurement"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-text-heading">Satınalma siparişi (SAS)</h1>
          <p className="mt-1 text-sm text-text-body">
            Sipariş satırı kimliğini{' '}
            <Link href="/dashboard/procurement/mal-kabul" className="font-semibold text-primary underline-offset-2 hover:underline">
              mal kabul
            </Link>{' '}
            ekranında kullanarak kısmi teslim ve miktar kontrolü yapabilirsiniz.
          </p>
        </div>
      </div>

      {(formError || success) && (
        <div
          className={
            formError
              ? 'rounded-xl bg-error/8 border border-error/20 px-4 py-3 text-sm text-error'
              : 'rounded-xl bg-primary/8 border border-primary/20 px-4 py-3 text-sm text-primary'
          }
          role="alert"
        >
          {formError || success}
        </div>
      )}

      {canCreate && (
        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">Yeni sipariş</h2>
          <form onSubmit={onSubmit} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              <div className="space-y-1.5">
                <label className="block text-sm font-semibold text-slate-800">Tedarikçi</label>
                <select
                  className={selectClass}
                  value={partnerId}
                  onChange={(e) => setPartnerId(e.target.value)}
                  disabled={loadingRefs}
                  required
                >
                  <option value="">— Seçin —</option>
                  {suppliers.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.code} — {p.legal_name || p.search_name || p.id}
                    </option>
                  ))}
                </select>
              </div>
              <Input
                label="Tarih"
                type="date"
                value={orderDate}
                onChange={(e) => setOrderDate(e.target.value)}
                required
              />
              <Input
                label="Para birimi"
                value={currency}
                onChange={(e) => setCurrency(e.target.value.toUpperCase())}
                maxLength={3}
              />
              <Input
                label="Belge no (opsiyonel)"
                value={documentNo}
                onChange={(e) => setDocumentNo(e.target.value)}
                maxLength={64}
              />
            </div>

            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-slate-800">Satırlar</span>
                <Button type="button" variant="secondary" className="gap-1" onClick={addLine}>
                  <Plus className="h-4 w-4" />
                  Satır
                </Button>
              </div>
              {lines.map((line) => (
                <div
                  key={line.key}
                  className="grid gap-3 rounded-xl border border-border p-4 sm:grid-cols-2 lg:grid-cols-5"
                >
                  <div className="space-y-1.5 lg:col-span-2">
                    <label className="block text-xs font-semibold text-slate-700">Malzeme</label>
                    <select
                      className={selectClass}
                      value={line.material_id}
                      onChange={(e) => updateLine(line.key, { material_id: e.target.value })}
                      disabled={loadingRefs}
                    >
                      <option value="">— Seçin —</option>
                      {materials.map((m) => (
                        <option key={m.id} value={m.id}>
                          {m.material_number} — {m.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5">
                    <label className="block text-xs font-semibold text-slate-700">Birim</label>
                    <select
                      className={selectClass}
                      value={line.unit_of_measure_id}
                      onChange={(e) => updateLine(line.key, { unit_of_measure_id: e.target.value })}
                      disabled={loadingRefs}
                    >
                      <option value="">—</option>
                      {units.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.code}
                        </option>
                      ))}
                    </select>
                  </div>
                  <Input
                    label="Sipariş miktarı"
                    type="number"
                    step="0.0001"
                    min="0"
                    value={line.ordered_quantity}
                    onChange={(e) => updateLine(line.key, { ordered_quantity: e.target.value })}
                  />
                  <div className="flex items-end gap-2">
                    <Input
                      label="Birim fiyat (opsiyonel)"
                      type="number"
                      step="0.0001"
                      min="0"
                      value={line.unit_price}
                      onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                      className="flex-1"
                    />
                    <Button
                      type="button"
                      variant="secondary"
                      className="shrink-0 px-3"
                      onClick={() => removeLine(line.key)}
                      title="Satırı sil"
                    >
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </div>
                </div>
              ))}
            </div>

            <Button type="submit" disabled={submitting || loadingRefs}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Siparişi kaydet'}
            </Button>
          </form>
        </Card>
      )}

      <Card className="rounded-2xl border-slate-200/90 p-6 space-y-3">
        <h2 className="text-lg font-semibold text-text-heading">Son siparişler</h2>
        {listLoading ? (
          <p className="text-sm text-text-muted">Yükleniyor…</p>
        ) : orders.length === 0 ? (
          <p className="text-sm text-text-muted">Kayıt yok.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border text-left text-text-muted">
                  <th className="py-2 pr-3">Tarih</th>
                  <th className="py-2 pr-3">Durum</th>
                  <th className="py-2 pr-3">PB</th>
                  <th className="py-2 pr-3">Satır</th>
                  <th className="py-2">Satır kimlikleri (mal kabul için)</th>
                </tr>
              </thead>
              <tbody>
                {orders.map((o) => (
                  <tr key={o.id} className="border-b border-border/80 align-top">
                    <td className="py-2 pr-3 tabular-nums">{o.order_date}</td>
                    <td className="py-2 pr-3">{o.status}</td>
                    <td className="py-2 pr-3">{o.currency_code}</td>
                    <td className="py-2 pr-3">{o.lines?.length ?? 0}</td>
                    <td className="py-2 font-mono text-xs break-all">
                      {(o.lines ?? []).map((l) => (
                        <div key={l.id}>
                          #{l.line_no}: {l.id}
                        </div>
                      ))}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
