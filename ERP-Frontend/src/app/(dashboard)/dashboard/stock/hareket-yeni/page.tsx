'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { STOCK_POST, STOCK_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { getMaterial, listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getBalance, getTenantStockSettings, listMovementTypes, postMovement } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type {
  MaterialResponse,
  MovementTypeInfo,
  StockBalanceResponse,
  UnitOfMeasureResponse,
  WarehouseResponse,
} from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

const REVERSAL_MOVEMENT_CODES = new Set([
  '102',
  '132',
  '262',
  '602',
  '302',
  '502',
  '552',
  '562',
  '202',
]);

const WAREHOUSE_TRANSFER_CODES = new Set(['301', '302', '303', '304']);

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

export default function StockHareketYeniPage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([STOCK_VIEW]);
  const canPost = hasAllPermissions([STOCK_POST]);

  const [types, setTypes] = useState<MovementTypeInfo[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [multiWh, setMultiWh] = useState(false);
  const [warehouseId, setWarehouseId] = useState('');
  const [loadingRefs, setLoadingRefs] = useState(true);

  const [materialId, setMaterialId] = useState('');
  const [movementType, setMovementType] = useState('');
  const [quantity, setQuantity] = useState('1');
  const [unitId, setUnitId] = useState('');
  const [note, setNote] = useState('');
  const [reversedId, setReversedId] = useState('');
  const [referenceType, setReferenceType] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');

  const [stockBalance, setStockBalance] = useState<StockBalanceResponse | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [t, m, u] = await Promise.all([
        listMovementTypes({ manual_only: true }),
        listMaterials(),
        listUnitsOfMeasure(),
      ]);
      setTypes(t);
      setMaterials(m);
      setUnits(u);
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
    } catch {
      setTypes([]);
      setMaterials([]);
      setUnits([]);
      setWarehouses([]);
      setMultiWh(false);
    } finally {
      setLoadingRefs(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  const refreshBalance = useCallback(
    async (id: string) => {
      if (!id || !canView) {
        setStockBalance(null);
        return;
      }
      setBalanceLoading(true);
      try {
        const b = await getBalance(
          id,
          multiWh && warehouseId ? { warehouse_id: warehouseId } : undefined,
        );
        setStockBalance(b);
      } catch {
        setStockBalance(null);
      } finally {
        setBalanceLoading(false);
      }
    },
    [canView, multiWh, warehouseId],
  );

  const onMaterialChange = useCallback(
    async (id: string) => {
      setMaterialId(id);
      setUnitId('');
      setStockBalance(null);
      if (!id) return;
      try {
        const mat = await getMaterial(id);
        const uid = mat.stock_unit_of_measure_id || mat.base_unit_of_measure_id;
        setUnitId(uid);
      } catch {
        /* */
      }
      void refreshBalance(id);
    },
    [refreshBalance],
  );

  const needsReversal = movementType && REVERSAL_MOVEMENT_CODES.has(movementType);
  const isTransferBlocked = movementType && WAREHOUSE_TRANSFER_CODES.has(movementType);

  const sortedTypes = useMemo(() => {
    return [...types].sort((a, b) => a.code.localeCompare(b.code));
  }, [types]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    setSuccess('');
    if (!canPost) {
      setFormError('Stok hareketi oluşturma yetkiniz yok.');
      return;
    }
    if (!materialId || !movementType || !quantity.trim() || !unitId) {
      setFormError('Malzeme, hareket türü, miktar ve birim zorunludur.');
      return;
    }
    if (needsReversal && !reversedId.trim()) {
      setFormError('Bu iptal hareketi için terslenecek orijinal hareket ID girin.');
      return;
    }
    if (isTransferBlocked) {
      setFormError('301–304 depo hareketleri manuel girilemez; Depolar arası transfer ekranını kullanın.');
      return;
    }

    setSubmitting(true);
    try {
      await postMovement({
        movement_type: movementType,
        material_id: materialId,
        quantity: quantity.trim(),
        unit_of_measure_id: unitId,
        warehouse_id: multiWh && warehouseId ? warehouseId : null,
        reference_type: referenceType.trim() || null,
        reference_id: null,
        bom_header_id: null,
        reversed_movement_id: needsReversal ? reversedId.trim() : null,
        note: note.trim() || null,
      });
      setSuccess('Hareket kaydedildi.');
      setQuantity('1');
      setNote('');
      setReversedId('');
      if (materialId) void refreshBalance(materialId);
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
          <h1 className="text-2xl font-bold text-text-heading">Yeni stok hareketi</h1>
          <p className="mt-1 text-sm text-text-body">
            Sayım, siparişsiz giriş/çıkış, maliyet merkezi çıkışı vb. referanssız hareketler.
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
        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">Hareket</h2>

          {isTransferBlocked && (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
              Depo transfer hareketleri (301–304) yalnızca servis üzerinden kaydedilir; &quot;Depolar arası
              transfer&quot; ekranını kullanın.
            </p>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5 sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-800">Hareket türü</label>
              <select
                className={selectClass}
                value={movementType}
                onChange={(e) => setMovementType(e.target.value)}
                disabled={loadingRefs}
                required
              >
                <option value="">— Seçin —</option>
                {sortedTypes.map((t) => (
                  <option key={t.code} value={t.code}>
                    {t.code} — {t.label_tr} ({t.stock_effect > 0 ? '+' : '−'})
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1.5 sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-800">Malzeme</label>
              <select
                className={selectClass}
                value={materialId}
                onChange={(e) => void onMaterialChange(e.target.value)}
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

            <div className="space-y-2 sm:col-span-2 rounded-xl border border-violet-200/80 bg-violet-50/40 p-4">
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
                  ? 'Çoklu depo açık: hareket hangi depoya yazılacağını seçin. API’ye warehouse_id gönderilir.'
                  : 'Çoklu depo kapalı: hareketler otomatik merkez depoya yazılır; aşağıda salt okunur gösterilir.'}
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
                    if (materialId) void refreshBalance(materialId);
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
                <select className={selectClass} value={warehouseId} disabled aria-readonly>
                  {warehouses.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.code} — {w.name} (merkez depo — seçim kapalı)
                    </option>
                  ))}
                </select>
              )}
            </div>

            {materialId && (
              <div className="sm:col-span-2 rounded-xl border border-primary/15 bg-gradient-to-r from-primary/[0.06] to-sky-50/60 p-4">
                <p className="mb-3 text-sm font-semibold text-slate-800">Güncel stok bakiyesi</p>
                {balanceLoading ? (
                  <p className="flex items-center gap-2 text-sm text-text-muted">
                    <Loader2 className="h-4 w-4 animate-spin" /> Bakiye yükleniyor…
                  </p>
                ) : stockBalance ? (
                  <div className="grid grid-cols-3 gap-3 text-center sm:gap-4">
                    <div className="rounded-lg border border-indigo-100 bg-white/90 px-3 py-2.5 shadow-sm">
                      <p className="text-xs font-medium text-indigo-800/80">Elde bulunan</p>
                      <p className="mt-1 text-lg font-bold tabular-nums text-indigo-950">
                        {Number(stockBalance.on_hand_quantity).toLocaleString('tr-TR', {
                          minimumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                    <div className="rounded-lg border border-amber-100 bg-white/90 px-3 py-2.5 shadow-sm">
                      <p className="text-xs font-medium text-amber-800/80">Rezerv</p>
                      <p className="mt-1 text-lg font-bold tabular-nums text-amber-900">
                        {Number(stockBalance.reserved_quantity).toLocaleString('tr-TR', {
                          minimumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                    <div className="rounded-lg border border-emerald-100 bg-white/90 px-3 py-2.5 shadow-sm">
                      <p className="text-xs font-medium text-emerald-800/80">Kullanılabilir</p>
                      <p className="mt-1 text-lg font-bold tabular-nums text-emerald-900">
                        {Number(stockBalance.available_quantity).toLocaleString('tr-TR', {
                          minimumFractionDigits: 2,
                        })}
                      </p>
                    </div>
                  </div>
                ) : (
                  <p className="text-sm text-text-muted">
                    Bu malzeme için henüz stok bakiyesi yok (eldeki 0). İlk giriş hareketi sonrası güncellenir.
                  </p>
                )}
              </div>
            )}

            <Input
              label="Miktar"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              required
            />

            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-slate-800">Ölçü birimi</label>
              <select
                className={selectClass}
                value={unitId}
                onChange={(e) => setUnitId(e.target.value)}
                disabled={loadingRefs || !!materialId}
                required
              >
                <option value="">— Seçin —</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
              <p className="text-xs text-text-muted">
                {materialId
                  ? 'Malzemenin stok birimidir; değiştirilemez.'
                  : 'Stok bakiyesi birimi ile aynı olmalıdır.'}
              </p>
            </div>

            <Input
              label="Referans tipi (opsiyonel)"
              value={referenceType}
              onChange={(e) => setReferenceType(e.target.value)}
              placeholder="Örn. MANUAL, SAYIM"
              className="sm:col-span-2"
            />

            {needsReversal && (
              <div className="sm:col-span-2 space-y-1.5">
                <Input
                  label="Terslenecek hareket ID (UUID)"
                  value={reversedId}
                  onChange={(e) => setReversedId(e.target.value)}
                  required
                />
                <p className="text-xs text-text-muted">İptal hareketleri için orijinal hareket kaydı.</p>
              </div>
            )}

            <div className="sm:col-span-2 space-y-1.5">
              <label htmlFor="stk-note" className="block text-sm font-semibold text-slate-800">
                Not
              </label>
              <textarea
                id="stk-note"
                className="block w-full min-h-[80px] px-4 py-2 rounded-xl border border-border bg-white text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary"
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </div>
          </div>

          {canPost && (
            <div className="flex justify-end pt-2">
              <Button type="submit" disabled={submitting || loadingRefs}>
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" /> Kaydediliyor…
                  </>
                ) : (
                  'Kaydet'
                )}
              </Button>
            </div>
          )}
        </Card>
      </form>
    </div>
  );
}
