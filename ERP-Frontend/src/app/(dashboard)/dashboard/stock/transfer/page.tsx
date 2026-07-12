'use client';

import { useState, useEffect, useCallback, useMemo, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';

import { listMaterials } from '@/features/materials/services/materialApi';
import { getBalance, getTenantStockSettings, transferStock } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { MaterialResponse, StockBalanceResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

function BalanceCard({ balance, loading }: { balance: StockBalanceResponse | null; loading: boolean }) {
  if (loading) {
    return (
      <div className="rounded-xl border border-border bg-slate-50 p-3 text-sm text-text-muted flex items-center gap-2">
        <Loader2 className="h-4 w-4 animate-spin" /> Bakiye yükleniyor…
      </div>
    );
  }
  if (!balance) {
    return (
      <div className="rounded-xl border border-border bg-slate-50 p-3 text-sm text-text-muted">
        Stok hareketi bulunamadı (bakiye 0).
      </div>
    );
  }
  return (
    <div className="grid grid-cols-3 gap-2 text-center">
      <div className="rounded-lg border border-border bg-white p-2.5">
        <p className="text-xs text-text-muted">Elde bulunan</p>
        <p className="mt-0.5 text-base font-bold text-text-heading tabular-nums">
          {Number(balance.on_hand_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
        </p>
      </div>
      <div className="rounded-lg border border-border bg-white p-2.5">
        <p className="text-xs text-text-muted">Rezerv</p>
        <p className="mt-0.5 text-base font-bold text-amber-600 tabular-nums">
          {Number(balance.reserved_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
        </p>
      </div>
      <div className="rounded-lg border border-border bg-white p-2.5">
        <p className="text-xs text-text-muted">Kullanılabilir</p>
        <p className="mt-0.5 text-base font-bold text-emerald-600 tabular-nums">
          {Number(balance.available_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
        </p>
      </div>
    </div>
  );
}

export default function MalzemeTransferiPage() {
  const canView = true;
  const canPost = true;
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [multiWh, setMultiWh] = useState(false);
  const [warehouseId, setWarehouseId] = useState('');
  const [loadingRefs, setLoadingRefs] = useState(true);

  const [sourceMaterialId, setSourceMaterialId] = useState('');
  const [targetMaterialId, setTargetMaterialId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [note, setNote] = useState('');

  const [sourceBalance, setSourceBalance] = useState<StockBalanceResponse | null>(null);
  const [targetBalance, setTargetBalance] = useState<StockBalanceResponse | null>(null);
  const [sourceBalanceLoading, setSourceBalanceLoading] = useState(false);
  const [targetBalanceLoading, setTargetBalanceLoading] = useState(false);

  const [submitting, setSubmitting] = useState(false);
  const [transferConfirmOpen, setTransferConfirmOpen] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!canView) return;
    void (async () => {
      setLoadingRefs(true);
      try {
        const m = await listMaterials();
        setMaterials(m);
        try {
          const [settings, whs] = await Promise.all([getTenantStockSettings(), listWarehouses(true)]);
          setMultiWh(settings.stock_multi_warehouse_enabled);
          const sortedWh = [...whs].sort((a, b) => {
            if (a.is_default === b.is_default) return a.code.localeCompare(b.code, 'tr');
            return a.is_default ? -1 : 1;
          });
          setWarehouses(sortedWh);
          const def = sortedWh.find((w) => w.is_default);
          setWarehouseId((prev) =>
            prev && sortedWh.some((w) => w.id === prev) ? prev : def?.id ?? sortedWh[0]?.id ?? '',
          );
        } catch {
          setMultiWh(false);
          setWarehouses([]);
        }
      } finally {
        setLoadingRefs(false);
      }
    })();
  }, [canView]);

  const balParams = useMemo(
    () => (multiWh && warehouseId ? { warehouse_id: warehouseId } : undefined),
    [multiWh, warehouseId],
  );

  const availableQty = sourceBalance ? Number(sourceBalance.available_quantity) : null;
  const requestedQty = quantity.trim() ? Number(quantity) : null;
  const overCap =
    availableQty != null &&
    requestedQty != null &&
    Number.isFinite(requestedQty) &&
    requestedQty > availableQty;

  const loadSourceBalance = useCallback(
    async (id: string) => {
      if (!id) {
        setSourceBalance(null);
        return;
      }
      setSourceBalanceLoading(true);
      try {
        const b = await getBalance(id, balParams);
        setSourceBalance(b);
        setQuantity(String(Number(b.available_quantity)));
      } catch {
        setSourceBalance(null);
        setQuantity('');
      } finally {
        setSourceBalanceLoading(false);
      }
    },
    [balParams],
  );

  const loadTargetBalance = useCallback(
    async (id: string) => {
      if (!id) {
        setTargetBalance(null);
        return;
      }
      setTargetBalanceLoading(true);
      try {
        const b = await getBalance(id, balParams);
        setTargetBalance(b);
      } catch {
        setTargetBalance(null);
      } finally {
        setTargetBalanceLoading(false);
      }
    },
    [balParams],
  );

  function handleSourceChange(id: string) {
    setSourceMaterialId(id);
    setFormError('');
    setSuccess('');
    void loadSourceBalance(id);
  }

  function handleTargetChange(id: string) {
    setTargetMaterialId(id);
    setFormError('');
    setSuccess('');
    void loadTargetBalance(id);
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSuccess('');

    if (!canPost) { setFormError('Stok hareketi oluşturulamadı.'); return; }
    if (!sourceMaterialId) { setFormError('Kaynak malzeme seçin.'); return; }
    if (!targetMaterialId) { setFormError('Hedef malzeme seçin.'); return; }
    if (sourceMaterialId === targetMaterialId) { setFormError('Kaynak ve hedef malzeme aynı olamaz.'); return; }
    if (!quantity.trim() || Number(quantity) <= 0) { setFormError('Geçerli bir miktar girin.'); return; }
    if (overCap) {
      setFormError(
        `Transfer miktarı kaynaktaki kullanılabilir stoktan fazla (eldeki ${availableQty?.toLocaleString(
          'tr-TR',
          { minimumFractionDigits: 2 },
        )}). Daha düşük bir miktar girin.`,
      );
      return;
    }

    setTransferConfirmOpen(true);
  }

  async function runTransfer() {
    setTransferConfirmOpen(false);
    if (!canPost || !sourceMaterialId || !targetMaterialId || sourceMaterialId === targetMaterialId) return;
    if (!quantity.trim() || Number(quantity) <= 0) return;

    setSubmitting(true);
    try {
      await transferStock({
        source_material_id: sourceMaterialId,
        target_material_id: targetMaterialId,
        quantity: quantity.trim(),
        warehouse_id: multiWh && warehouseId ? warehouseId : null,
        note: note.trim() || null,
      });
      setSuccess('Transfer tamamlandı.');
      setNote('');
      void loadSourceBalance(sourceMaterialId);
      void loadTargetBalance(targetMaterialId);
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
          <h1 className="text-2xl font-bold text-text-heading">Malzemeler arası stok transferi</h1>
          <p className="mt-1 text-sm text-text-body">
            Seçilen malzemenin tamamını veya bir kısmını başka bir malzemeye aktarır.
          </p>
        </div>
      </div>

      {(formError || success) && (
        <div
          className={
            formError
              ? 'rounded-xl bg-error/8 border border-error/20 px-4 py-3 text-sm text-error'
              : 'rounded-xl bg-emerald-50 border border-emerald-200 px-4 py-3 text-sm text-emerald-900'
          }
          role="alert"
        >
          {formError || success}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card className="rounded-2xl border-violet-200/80 bg-violet-50/30 p-5">
          <div className="w-full min-w-0 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="block text-sm font-semibold text-slate-800">Depo (warehouse_id)</label>
              <Link
                href="/dashboard/materials/depolar"
                className="text-xs font-semibold text-violet-800 underline-offset-2 hover:underline"
              >
                Depo ayarları
              </Link>
            </div>
            <p className="text-xs text-text-muted">
              {multiWh
                ? 'Her iki malzeme için aynı depodaki bakiyeler kullanılır; API’ye warehouse_id gönderilir.'
                : 'Tek depo modu: transfer merkez depoda; seçim salt okunur.'}
            </p>
            {loadingRefs ? (
              <p className="text-xs text-text-muted">Depolar yükleniyor…</p>
            ) : warehouses.length === 0 ? (
              <p className="text-xs text-amber-800">Depo listesi alınamadı.</p>
            ) : multiWh ? (
              <select
                className={selectClass}
                value={warehouseId}
                onChange={(e) => {
                  setWarehouseId(e.target.value);
                  if (sourceMaterialId) void loadSourceBalance(sourceMaterialId);
                  if (targetMaterialId) void loadTargetBalance(targetMaterialId);
                }}
                disabled={loadingRefs}
              >
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                    {w.is_default ? ' (merkez)' : ''}
                  </option>
                ))}
              </select>
            ) : (
              <select className={selectClass} value={warehouseId} disabled>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name} (merkez)
                  </option>
                ))}
              </select>
            )}
          </div>
        </Card>
        {/* Kaynak ve hedef malzeme — yan yana */}
        <div className="grid gap-4 lg:grid-cols-[1fr_auto_1fr]">
          {/* Kaynak */}
          <Card className="rounded-2xl border-slate-200/90 p-5 space-y-3">
            <h2 className="text-base font-semibold text-text-heading">Kaynak malzeme</h2>
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-slate-800">Malzeme</label>
              <select
                className={selectClass}
                value={sourceMaterialId}
                onChange={(e) => handleSourceChange(e.target.value)}
                disabled={loadingRefs}
                required
              >
                <option value="">— Seçin —</option>
                {materials.map((m) => (
                  <option key={m.id} value={m.id} disabled={m.id === targetMaterialId}>
                    {m.material_number} — {m.name}
                  </option>
                ))}
              </select>
            </div>
            {sourceMaterialId && (
              <BalanceCard balance={sourceBalance} loading={sourceBalanceLoading} />
            )}
          </Card>

          {/* Ok simgesi */}
          <div className="flex items-center justify-center">
            <div className="flex h-10 w-10 items-center justify-center rounded-full border border-primary/20 bg-primary/8">
              <ArrowRight className="h-5 w-5 text-primary" />
            </div>
          </div>

          {/* Hedef */}
          <Card className="rounded-2xl border-slate-200/90 p-5 space-y-3">
            <h2 className="text-base font-semibold text-text-heading">Hedef malzeme</h2>
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-slate-800">Malzeme</label>
              <select
                className={selectClass}
                value={targetMaterialId}
                onChange={(e) => handleTargetChange(e.target.value)}
                disabled={loadingRefs}
                required
              >
                <option value="">— Seçin —</option>
                {materials.map((m) => (
                  <option key={m.id} value={m.id} disabled={m.id === sourceMaterialId}>
                    {m.material_number} — {m.name}
                  </option>
                ))}
              </select>
            </div>
            {targetMaterialId && (
              <BalanceCard balance={targetBalance} loading={targetBalanceLoading} />
            )}
          </Card>
        </div>

        {/* Miktar ve not */}
        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">Transfer detayı</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Miktar"
              type="number"
              step="0.0001"
              min="0.0001"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
            />
            {sourceBalance && (
              <div className="flex items-end">
                <Button
                  type="button"
                  variant="secondary"
                  className="h-11"
                  onClick={() => setQuantity(String(Number(sourceBalance.available_quantity)))}
                >
                  Tamamını Transfer Et
                </Button>
              </div>
            )}
          </div>
          {overCap && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-2.5 text-sm text-amber-900" role="alert">
              Transfer miktarı kaynaktaki kullanılabilir stoktan fazla (eldeki{' '}
              {availableQty?.toLocaleString('tr-TR', { minimumFractionDigits: 2 })}, transfer{' '}
              {requestedQty?.toLocaleString('tr-TR', { minimumFractionDigits: 2 })}). Daha düşük bir miktar girin.
            </p>
          )}
          <div className="space-y-1.5">
            <label htmlFor="transfer-note" className="block text-sm font-semibold text-slate-800">
              Not (opsiyonel)
            </label>
            <textarea
              id="transfer-note"
              className="block w-full min-h-[80px] px-4 py-2 rounded-xl border border-border bg-white text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Transfer nedeni…"
            />
          </div>

          {canPost && (
            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                disabled={submitting || loadingRefs || !sourceMaterialId || !targetMaterialId || !quantity || overCap}
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Transfer ediliyor…
                  </>
                ) : (
                  'Transfer Et'
                )}
              </Button>
            </div>
          )}
        </Card>
      </form>

      <ConfirmDialog
        open={transferConfirmOpen}
        title="Malzeme transferi onayı"
        description={
          availableQty != null && requestedQty != null
            ? `Kaynak malzemeden ${requestedQty.toLocaleString('tr-TR', {
                minimumFractionDigits: 2,
              })} adet hedef malzemeye aktarılacak (eldeki ${availableQty.toLocaleString('tr-TR', {
                minimumFractionDigits: 2,
              })}). Onaylıyor musunuz?`
            : 'Kaynak malzemeden belirtilen miktar hedef malzemeye aktarılacak. Onaylıyor musunuz?'
        }
        confirmLabel="Transferi yap"
        onClose={() => !submitting && setTransferConfirmOpen(false)}
        onConfirm={() => void runTransfer()}
        loading={submitting}
      />
    </div>
  );
}