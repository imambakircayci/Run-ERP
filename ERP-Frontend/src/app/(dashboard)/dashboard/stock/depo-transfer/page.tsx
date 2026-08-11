'use client';

import { useState, useEffect, useCallback, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import {
  parseNum,
  sanitizeTrDecimalInput,
  formatDecimal,
} from '@/features/procurement/purchaseRequisitionFormUtils';

import { isServiceMaterial } from '@/features/materials/materialLabels';
import { listMaterials } from '@/features/materials/services/materialApi';
import { getTenantStockSettings, postWarehouseTransfer } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { MaterialResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

export default function DepoTransferPage() {
  const canView = true;
  const canPost = true;
  const [multiWh, setMultiWh] = useState(false);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);

  const [fromId, setFromId] = useState('');
  const [toId, setToId] = useState('');
  const [materialId, setMaterialId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [transferConfirmOpen, setTransferConfirmOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');

  const loadRefs = useCallback(async () => {
    if (!canView) return;
    setLoadingRefs(true);
    try {
      const [settings, whs, mats] = await Promise.all([
        getTenantStockSettings(),
        listWarehouses(true),
        listMaterials(),
      ]);
      setMultiWh(settings.stock_multi_warehouse_enabled);
      const sortedWh = [...whs].sort((a, b) => {
        if (a.is_default === b.is_default) return a.code.localeCompare(b.code, 'tr');
        return a.is_default ? -1 : 1;
      });
      setWarehouses(sortedWh);
      setMaterials(mats);
      const def = sortedWh.find((w) => w.is_default);
      const first = sortedWh[0];
      const second = sortedWh.find((w) => w.id !== (def?.id ?? first?.id));
      setFromId((prev) => prev || def?.id || first?.id || '');
      setToId((prev) => prev || second?.id || '');
    } catch {
      setMultiWh(false);
      setWarehouses([]);
      setMaterials([]);
    } finally {
      setLoadingRefs(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSuccess('');
    if (!canPost) {
      setFormError('Bu işlem için stok hareketi tanımı eksik.');
      return;
    }
    if (!multiWh) {
      setFormError('Depolar arası transfer için önce çoklu depoyu açın (Malzeme → Depolar).');
      return;
    }
    if (!fromId || !toId || !materialId || !quantity.trim()) {
      setFormError('Kaynak depo, hedef depo, malzeme ve miktar zorunludur.');
      return;
    }
    const qty = parseNum(quantity);
    if (qty == null || qty <= 0) {
      setFormError('Geçerli bir miktar girin (0’dan büyük olmalı).');
      return;
    }
    if (fromId === toId) {
      setFormError('Kaynak ve hedef depo farklı olmalıdır.');
      return;
    }
    setTransferConfirmOpen(true);
  }

  async function runTransfer() {
    setTransferConfirmOpen(false);
    const qty = parseNum(quantity);
    if (!canPost || !fromId || !toId || !materialId || qty == null || qty <= 0 || fromId === toId) return;
    setSubmitting(true);
    try {
      await postWarehouseTransfer({
        from_warehouse_id: fromId,
        to_warehouse_id: toId,
        material_id: materialId,
        quantity: String(qty),
        note: note.trim() || null,
      });
      setSuccess('Transfer tamamlandı (301 çıkış + 303 giriş).');
      setQuantity('');
      setNote('');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
    }
  }

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfa şu anda kullanılamıyor.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/stock"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-text-heading">Depolar arası transfer</h1>
          <p className="mt-1 text-sm text-text-body">
            Kaynak depodan çıkış (301) ve hedef depoya giriş (303) tek işlemde kaydedilir.
          </p>
        </div>
      </div>

      {!multiWh && !loadingRefs && (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Çoklu depo modu kapalı. Ayarı açmak için{' '}
          <Link href="/dashboard/materials/depolar" className="font-semibold underline underline-offset-2">
            Depolar
          </Link>{' '}
          sayfasını kullanın.
        </div>
      )}

      {(formError || success) && (
        <div
          className={
            formError
              ? 'rounded-xl border border-error/20 bg-error/8 px-4 py-3 text-sm text-error'
              : 'rounded-xl border border-primary/20 bg-primary/8 px-4 py-3 text-sm text-primary'
          }
          role="alert"
        >
          {formError || success}
        </div>
      )}

      <Card className="rounded-2xl border-slate-200/90 p-6">
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">Kaynak depo</label>
              <select
                className={selectClass}
                value={fromId}
                onChange={(e) => setFromId(e.target.value)}
                disabled={loadingRefs || !multiWh}
              >
                <option value="">—</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5">
              <label className="block text-xs font-semibold text-slate-700">Hedef depo</label>
              <select
                className={selectClass}
                value={toId}
                onChange={(e) => setToId(e.target.value)}
                disabled={loadingRefs || !multiWh}
              >
                <option value="">—</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <label className="block text-xs font-semibold text-slate-700">Malzeme</label>
              <select
                className={selectClass}
                value={materialId}
                onChange={(e) => setMaterialId(e.target.value)}
                disabled={loadingRefs || !multiWh}
              >
                <option value="">—</option>
                {materials.filter((m) => !isServiceMaterial(m)).map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.material_number} — {m.name}
                  </option>
                ))}
              </select>
            </div>
            <Input
              label="Miktar"
              inputMode="decimal"
              value={quantity}
              onChange={(e) => setQuantity(sanitizeTrDecimalInput(e.target.value))}
              onBlur={() => setQuantity(formatDecimal(quantity, 4))}
              disabled={!multiWh}
              required
            />
            <Input label="Not (opsiyonel)" value={note} onChange={(e) => setNote(e.target.value)} disabled={!multiWh} />
          </div>
          <Button type="submit" disabled={submitting || loadingRefs || !multiWh || !canPost}>
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Transferi kaydet'}
          </Button>
        </form>
      </Card>

      <ConfirmDialog
        open={transferConfirmOpen}
        title="Depolar arası transfer onayı"
        description="Seçilen malzeme kaynak depodan çıkarılıp hedef depoya aktarılacak (301 + 303). Onaylıyor musunuz?"
        confirmLabel="Transferi yap"
        onClose={() => !submitting && setTransferConfirmOpen(false)}
        onConfirm={() => void runTransfer()}
        loading={submitting}
      />
    </div>
  );
}
