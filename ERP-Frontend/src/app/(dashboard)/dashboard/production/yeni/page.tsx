'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Loader2, Search } from 'lucide-react';
import Button from '@/components/ui/Button';
import { createProductionOrderManual } from '@/features/production/services/productionApi';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { MaterialSearchHelpDialog } from '@/features/sales/components/MaterialSearchHelpDialog';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { getApiErrorMessage } from '@/utils/apiError';
import type { MaterialResponse, WarehouseResponse } from '@/types';

/** BOM / üretim emri için tedarik tipi süzümü (`plan_from_sales_order` ile uyumlu). */
const PROCUREMENT_PRODUCTION_LIST = 'production,both';

export default function NewProductionOrderPage() {
  const [producibleMaterials, setProducibleMaterials] = useState<MaterialResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);

  const [branchId, setBranchId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [selectedMaterial, setSelectedMaterial] = useState<MaterialResponse | null>(null);
  const [materialHelpOpen, setMaterialHelpOpen] = useState(false);
  const [qty, setQty] = useState('1');
  const [targetDate, setTargetDate] = useState('');
  const [notes, setNotes] = useState('');
  const [showBomHint, setShowBomHint] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const filteredWarehouses = useMemo(() => {
    if (!branchId) return warehouses.filter((w) => w.is_active);
    return warehouses.filter((w) => w.branch_id === branchId && w.is_active);
  }, [warehouses, branchId]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [cats, w, br] = await Promise.all([
          listMaterials({
            limit: 10000,
            procurement_type: PROCUREMENT_PRODUCTION_LIST,
          }).catch(() => [] as MaterialResponse[]),
          listWarehouses(false),
          listBranches(),
        ]);
        if (cancelled) return;
        setProducibleMaterials(Array.isArray(cats) ? cats : []);
        setWarehouses(w);
        const activeBr = (br ?? []).filter((b) => b.is_active);
        setBranches(activeBr);
        setBranchId((prev) => (prev !== '' ? prev : activeBr.find((x) => x.is_default)?.id ?? ''));
      } catch {
        if (!cancelled) setErr('Malzeme, depo veya şube listesi yüklenemedi.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    const list = filteredWarehouses;
    setWarehouseId((prev) => {
      if (list.some((wh) => wh.id === prev)) return prev;
      const def = list.find((x) => x.is_default);
      return def?.id ?? list[0]?.id ?? '';
    });
  }, [filteredWarehouses]);

  const submit = useCallback(async () => {
    setErr(null);
    setMsg(null);
    if (!selectedMaterial?.id) {
      setErr('Üretilecek mamul seçin (search help).');
      return;
    }
    setSubmitting(true);
    try {
      const res = await createProductionOrderManual({
        material_id: selectedMaterial.id,
        planned_quantity: qty.replace(',', '.'),
        warehouse_id: warehouseId || null,
        target_date: targetDate || null,
        notes: notes || null,
      });
      setMsg(`Oluşturuldu: ${res.order_no}`);
      setQty('1');
      setNotes('');
    } catch (e: unknown) {
      setErr(getApiErrorMessage(e, 'Kayıt başarısız'));
    } finally {
      setSubmitting(false);
    }
  }, [selectedMaterial, warehouseId, qty, targetDate, notes]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center bg-[#F5F7FA]">
        <Loader2 className="h-8 w-8 animate-spin text-[#1B6CF2]" />
      </div>
    );
  }

  const mamulLabel =
    selectedMaterial != null ? `${selectedMaterial.material_number} — ${selectedMaterial.name}` : '';

  return (
    <div className="min-h-screen bg-[#F5F7FA] p-4 md:p-8">
      <MaterialSearchHelpDialog
        open={materialHelpOpen}
        materials={producibleMaterials}
        title="Üretim mamulü — search help"
        description={
          'Listede yalnızca tedarik tipi «üretim» veya «her ikisi» olan malzemeler vardır. Kod, ad veya GTIN ile arayın; satıra tıklayınca seçilir.'
        }
        onClose={() => setMaterialHelpOpen(false)}
        onSelect={(m) => {
          setSelectedMaterial(m);
          setMaterialHelpOpen(false);
        }}
      />

      <div className="mx-auto max-w-lg space-y-6">
        <div className="flex items-center gap-3">
          <Link
            href="/dashboard/production"
            className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#64748B] shadow-sm hover:bg-[#F5F7FA]"
          >
            <ArrowLeft className="h-4 w-4" />
            Kokpit
          </Link>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h1 className="text-xl font-bold text-[#1E293B]">Yeni üretim emri</h1>
          <p className="mt-1 text-sm text-[#64748B]">
            Mamulü search help ile seçin (yalnızca üretim tedarikli mamuller). Miktar ve hedef tarih girildiğinde arka planda
            BOM snapshot alınır.
          </p>

          {err && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{err}</div>}
          {msg && (
            <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{msg}</div>
          )}

          <div className="mt-6 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Üretilecek mamul</label>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setMaterialHelpOpen(true)}
                  className="relative flex min-h-[42px] flex-1 cursor-pointer rounded-lg border border-[#E2E8F0] bg-[#FAFBFC] py-2 pl-3 pr-10 text-left text-sm text-[#1E293B] outline-none hover:border-[#1B6CF2]/60 focus-visible:ring-2 focus-visible:ring-[#1B6CF2]/30"
                >
                  <span className={mamulLabel ? '' : 'text-[#94A3B8]'}>
                    {mamulLabel || 'Search help ile mamul seçin…'}
                  </span>
                  <Search className="absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748B]" />
                </button>
                {selectedMaterial != null ? (
                  <Button
                    type="button"
                    variant="secondary"
                    className="shrink-0 px-3"
                    onClick={() => setSelectedMaterial(null)}
                  >
                    Temizle
                  </Button>
                ) : null}
              </div>
              {producibleMaterials.length === 0 ? (
                <p className="mt-1 text-xs text-amber-800">
                  Üretim tedarikli malzeme kaydı gelmedi — malzeme kartlarında ted.tipi üretim/ikisi seçili olan kayıtlar olmalı.
                </p>
              ) : null}
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Miktar</label>
              <input
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2.5 text-lg outline-none focus:border-[#1B6CF2]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Hedef tarih</label>
              <input
                type="date"
                value={targetDate}
                onChange={(e) => setTargetDate(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2.5 text-sm outline-none focus:border-[#1B6CF2]"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Şube</label>
              <select
                value={branchId}
                onChange={(e) => setBranchId(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2.5 text-sm outline-none focus:border-[#1B6CF2]"
              >
                <option value="">Tüm şubeler (depolar filtrelenmez)</option>
                {branches.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                    {b.is_default ? ' (varsayılan)' : ''}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Depo</label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2.5 text-sm outline-none focus:border-[#1B6CF2]"
              >
                <option value="">Varsayılan</option>
                {filteredWarehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
              {branchId && filteredWarehouses.length === 0 ? (
                <p className="mt-1 text-xs text-amber-700">Seçilen şubede aktif depo tanımlı değil.</p>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => setShowBomHint((s) => !s)}
              className="text-sm font-medium text-[#1B6CF2] hover:underline"
            >
              Reçete detayı (bilgi)
            </button>
            {showBomHint && (
              <p className="text-sm text-[#64748B]">
                Emir oluşturulduğunda BOM yaprak ihtiyaçları emre snapshot olarak yazılır. Güncel BOM değişiklikleri bu emri
                otomatik değiştirmez.
              </p>
            )}

            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Not</label>
              <textarea
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={2}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2 text-sm outline-none focus:border-[#1B6CF2]"
              />
            </div>

            <Button type="button" className="w-full" disabled={submitting} onClick={() => void submit()}>
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Emri oluştur'}
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
