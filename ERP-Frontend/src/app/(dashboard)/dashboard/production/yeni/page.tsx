'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import { createProductionOrderManual } from '@/features/production/services/productionApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { MaterialResponse, WarehouseResponse } from '@/types';

export default function NewProductionOrderPage() {
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [materialId, setMaterialId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [qty, setQty] = useState('1');
  const [targetDate, setTargetDate] = useState('');
  const [notes, setNotes] = useState('');
  const [showBomHint, setShowBomHint] = useState(false);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [m, w] = await Promise.all([listMaterials({ limit: 2000 }), listWarehouses(false)]);
        if (cancelled) return;
        setMaterials(m);
        setWarehouses(w);
        const def = w.find((x) => x.is_default);
        if (def) setWarehouseId(def.id);
      } catch {
        if (!cancelled) setErr('Malzeme veya depo listesi yüklenemedi');
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const submit = useCallback(async () => {
    setErr(null);
    setMsg(null);
    if (!materialId) {
      setErr('Mamul seçin');
      return;
    }
    setSubmitting(true);
    try {
      const res = await createProductionOrderManual({
        material_id: materialId,
        planned_quantity: qty.replace(',', '.'),
        warehouse_id: warehouseId || null,
        target_date: targetDate || null,
        notes: notes || null,
      });
      setMsg(`Oluşturuldu: ${res.order_no}`);
      setQty('1');
      setNotes('');
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Kayıt başarısız');
    } finally {
      setSubmitting(false);
    }
  }, [materialId, warehouseId, qty, targetDate, notes]);

  if (loading) {
    return (
      <div className="flex min-h-[50vh] items-center justify-center bg-[#F5F7FA]">
        <Loader2 className="h-8 w-8 animate-spin text-[#1B6CF2]" />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#F5F7FA] p-4 md:p-8">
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
          <p className="mt-1 text-sm text-[#64748B]">Mamul, miktar ve hedef — reçete arka planda snapshot alınır.</p>

          {err && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{err}</div>}
          {msg && <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{msg}</div>}

          <div className="mt-6 space-y-4">
            <div>
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Üretilecek mamul</label>
              <select
                value={materialId}
                onChange={(e) => setMaterialId(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2.5 text-sm text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              >
                <option value="">Seçin…</option>
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.material_number} — {m.name}
                  </option>
                ))}
              </select>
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
              <label className="mb-1 block text-xs font-medium text-[#64748B]">Depo</label>
              <select
                value={warehouseId}
                onChange={(e) => setWarehouseId(e.target.value)}
                className="w-full rounded-lg border border-[#E2E8F0] px-3 py-2.5 text-sm outline-none focus:border-[#1B6CF2]"
              >
                <option value="">Varsayılan</option>
                {warehouses.map((w) => (
                  <option key={w.id} value={w.id}>
                    {w.code} — {w.name}
                  </option>
                ))}
              </select>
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
