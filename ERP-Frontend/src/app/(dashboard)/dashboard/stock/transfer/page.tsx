'use client';

import { useCallback, useEffect, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { STOCK_POST, STOCK_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listMaterials } from '@/features/materials/services/materialApi';
import { getBalance, transferStock } from '@/features/stock/services/stockApi';
import type { MaterialResponse, StockBalanceResponse } from '@/types';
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
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([STOCK_VIEW]);
  const canPost = hasAllPermissions([STOCK_POST]);

  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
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
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');

  useEffect(() => {
    if (!canView) return;
    void (async () => {
      setLoadingRefs(true);
      try {
        const m = await listMaterials();
        setMaterials(m);
      } finally {
        setLoadingRefs(false);
      }
    })();
  }, [canView]);

  const loadSourceBalance = useCallback(async (id: string) => {
    if (!id) { setSourceBalance(null); return; }
    setSourceBalanceLoading(true);
    try {
      const b = await getBalance(id);
      setSourceBalance(b);
      // Varsayılan miktar = kullanılabilir bakiye
      setQuantity(String(Number(b.available_quantity)));
    } catch {
      setSourceBalance(null);
      setQuantity('');
    } finally {
      setSourceBalanceLoading(false);
    }
  }, []);

  const loadTargetBalance = useCallback(async (id: string) => {
    if (!id) { setTargetBalance(null); return; }
    setTargetBalanceLoading(true);
    try {
      const b = await getBalance(id);
      setTargetBalance(b);
    } catch {
      setTargetBalance(null);
    } finally {
      setTargetBalanceLoading(false);
    }
  }, []);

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

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSuccess('');

    if (!canPost) { setFormError('Stok hareketi oluşturma yetkiniz yok.'); return; }
    if (!sourceMaterialId) { setFormError('Kaynak malzeme seçin.'); return; }
    if (!targetMaterialId) { setFormError('Hedef malzeme seçin.'); return; }
    if (sourceMaterialId === targetMaterialId) { setFormError('Kaynak ve hedef malzeme aynı olamaz.'); return; }
    if (!quantity.trim() || Number(quantity) <= 0) { setFormError('Geçerli bir miktar girin.'); return; }

    setSubmitting(true);
    try {
      await transferStock({
        source_material_id: sourceMaterialId,
        target_material_id: targetMaterialId,
        quantity: quantity.trim(),
        note: note.trim() || null,
      });
      setSuccess('Transfer tamamlandı.');
      setNote('');
      // Her iki bakiyeyi yenile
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
        Bu sayfayı görüntülemek için yetkiniz yok.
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
                disabled={submitting || loadingRefs || !sourceMaterialId || !targetMaterialId || !quantity}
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
    </div>
  );
}
