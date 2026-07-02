'use client';

import { useState, useEffect, useCallback, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';

import { listMaterials } from '@/features/materials/services/materialApi';
import { getBalance, getTenantStockSettings, resetBalance } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { MaterialResponse, StockBalanceResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

export default function StokSifirlamaPage() {
  const canView = true;
  const canPost = true;
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [multiWh, setMultiWh] = useState(false);
  const [warehouseId, setWarehouseId] = useState('');
  const [loadingRefs, setLoadingRefs] = useState(true);

  const [materialId, setMaterialId] = useState('');
  const [balance, setBalance] = useState<StockBalanceResponse | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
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
          setWarehouses(whs);
          const def = whs.find((w) => w.is_default);
          setWarehouseId((prev) =>
            prev && whs.some((w) => w.id === prev) ? prev : def?.id ?? whs[0]?.id ?? '',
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

  const loadBalance = useCallback(
    async (id: string) => {
      if (!id) {
        setBalance(null);
        return;
      }
      setBalanceLoading(true);
      try {
        const b = await getBalance(
          id,
          multiWh && warehouseId ? { warehouse_id: warehouseId } : undefined,
        );
        setBalance(b);
      } catch {
        setBalance(null);
      } finally {
        setBalanceLoading(false);
      }
    },
    [multiWh, warehouseId],
  );

  function handleMaterialChange(id: string) {
    setMaterialId(id);
    setSuccess('');
    setFormError('');
  }

  useEffect(() => {
    if (materialId) void loadBalance(materialId);
  }, [warehouseId, materialId, loadBalance]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSuccess('');
    if (!canPost) { setFormError('Stok hareketi oluşturulamadı.'); return; }
    if (!materialId) { setFormError('Malzeme seçin.'); return; }
    if (!balance || Number(balance.on_hand_quantity) <= 0) {
      setFormError('Sıfırlanacak stok yok (bakiye zaten 0).');
      return;
    }
    setConfirmOpen(true);
  }

  async function runReset() {
    setConfirmOpen(false);
    if (!canPost || !materialId) return;
    if (!balance || Number(balance.on_hand_quantity) <= 0) return;
    setSubmitting(true);
    try {
      await resetBalance(
        materialId,
        note.trim() || null,
        multiWh && warehouseId ? warehouseId : null,
      );
      setSuccess('Stok sıfırlandı.');
      setNote('');
      void loadBalance(materialId);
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
          <h1 className="text-2xl font-bold text-text-heading">Stok sıfırlama</h1>
          <p className="mt-1 text-sm text-text-body">
            Seçilen malzemenin tüm mevcut stokunu sıfırlar (562 sayım düzeltme hareketi oluşturulur).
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

      <form
        onSubmit={handleSubmit}
        onKeyDown={(e) => {
          const t = e.target as HTMLElement;
          if (
            e.key === 'Enter' &&
            t.tagName !== 'TEXTAREA' &&
            (t as HTMLInputElement).type !== 'submit'
          ) {
            e.preventDefault();
          }
        }}
        className="space-y-6"
      >
        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">Malzeme seç</h2>

          <div className="space-y-1.5">
            <label className="block text-sm font-semibold text-slate-800">Malzeme</label>
            <select
              className={selectClass}
              value={materialId}
              onChange={(e) => handleMaterialChange(e.target.value)}
              disabled={loadingRefs}
              required
            >
              <option value="">— Seçin —</option>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.material_number} — {m.name}
                </option>
              ))}
            </select>
          </div>

          <div className="space-y-2 rounded-xl border border-violet-200/80 bg-violet-50/40 p-4">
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
                ? 'Çoklu depo açık: sıfırlama hangi depodaki bakiyeye uygulanacaksa seçin.'
                : 'Tek depo modu: merkez depo otomatik; seçim salt okunur.'}
            </p>
            {loadingRefs ? (
              <p className="text-xs text-text-muted">Depolar yükleniyor…</p>
            ) : warehouses.length === 0 ? (
              <p className="text-xs text-amber-800">Depo listesi alınamadı.</p>
            ) : multiWh ? (
              <select
                className={selectClass}
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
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

          {/* Mevcut bakiye kartı */}
          {materialId && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 space-y-2">
              <p className="text-sm font-semibold text-amber-900">Mevcut stok bakiyesi</p>
              {balanceLoading ? (
                <p className="text-sm text-amber-800 flex items-center gap-2">
                  <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
                </p>
              ) : balance ? (
                <div className="grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-lg bg-white border border-amber-100 p-3">
                    <p className="text-xs text-text-muted">Elde bulunan</p>
                    <p className="mt-1 text-xl font-bold text-text-heading tabular-nums">
                      {Number(balance.on_hand_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-amber-100 p-3">
                    <p className="text-xs text-text-muted">Rezerv</p>
                    <p className="mt-1 text-xl font-bold text-amber-600 tabular-nums">
                      {Number(balance.reserved_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                  <div className="rounded-lg bg-white border border-amber-100 p-3">
                    <p className="text-xs text-text-muted">Kullanılabilir</p>
                    <p className="mt-1 text-xl font-bold text-emerald-600 tabular-nums">
                      {Number(balance.available_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })}
                    </p>
                  </div>
                </div>
              ) : (
                <p className="text-sm text-amber-700">Bu malzeme için stok hareketi bulunamadı (bakiye 0).</p>
              )}
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="reset-note" className="block text-sm font-semibold text-slate-800">
              Not (opsiyonel)
            </label>
            <textarea
              id="reset-note"
              className="block w-full min-h-[80px] px-4 py-2 rounded-xl border border-border bg-white text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Sıfırlama nedeni…"
            />
          </div>

          {canPost && (
            <div className="flex justify-end pt-2">
              <Button
                type="submit"
                variant="secondary"
                disabled={submitting || loadingRefs || !materialId || !balance || Number(balance.on_hand_quantity) <= 0}
                className="border-error text-error hover:bg-error/8"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Sıfırlanıyor…
                  </>
                ) : (
                  'Stoku Sıfırla'
                )}
              </Button>
            </div>
          )}
        </Card>
      </form>

      <ConfirmDialog
        open={confirmOpen}
        tone="danger"
        title="Stok sıfırlama onayı"
        description={(() => {
          const mat = materials.find((m) => m.id === materialId);
          const matLabel = mat ? `${mat.material_number} — ${mat.name}` : 'Seçili malzeme';
          const onHand = balance
            ? Number(balance.on_hand_quantity).toLocaleString('tr-TR', { minimumFractionDigits: 2 })
            : '0';
          return `${matLabel} malzemesinin mevcut stoğu (elde ${onHand}) sıfırlanacak. Bu işlem 562 sayım düzeltme hareketi oluşturur ve geri alınamaz. Onaylıyor musunuz?`;
        })()}
        confirmLabel="Stoku sıfırla"
        onClose={() => !submitting && setConfirmOpen(false)}
        onConfirm={() => void runReset()}
        loading={submitting}
      />
    </div>
  );
}