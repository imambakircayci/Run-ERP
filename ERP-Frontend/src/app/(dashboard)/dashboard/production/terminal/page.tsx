'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  confirmProductionOrder,
  getProductionOrderByBarcode,
  type ProductionOrderDTO,
} from '@/features/production/services/productionApi';

function rem(o: ProductionOrderDTO): number {
  const p = Number(o.planned_quantity);
  const c = Number(o.confirmed_quantity);
  if (!Number.isFinite(p) || !Number.isFinite(c)) return 0;
  return Math.max(0, p - c);
}

function ProductionTerminalInner() {
  const searchParams = useSearchParams();
  const initialToken = useMemo(() => searchParams.get('barkod')?.trim() ?? '', [searchParams]);

  const [scan, setScan] = useState('');
  const [order, setOrder] = useState<ProductionOrderDTO | null>(null);
  const [qty, setQty] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const loadByToken = useCallback(async (token: string) => {
    const t = token.trim();
    if (!t) return;
    setLoading(true);
    setErr(null);
    setOk(null);
    try {
      const o = await getProductionOrderByBarcode(t);
      setOrder(o);
      setQty(String(rem(o) || ''));
    } catch (e: unknown) {
      setOrder(null);
      setErr(e instanceof Error ? e.message : 'Emir bulunamadı');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (initialToken) {
      setScan(initialToken);
      void loadByToken(initialToken);
    }
  }, [initialToken, loadByToken]);

  const onSubmit = async () => {
    if (!order) return;
    setErr(null);
    setOk(null);
    try {
      const t = scan.trim();
      const unitMatch = order.units?.find((u) => u.barcode_value === t);
      if (unitMatch && (unitMatch.status || '').toUpperCase() === 'PENDING') {
        await confirmProductionOrder(order.id, {
          quantity: String(unitMatch.quantity).replace(',', '.'),
          unit_barcode: unitMatch.barcode_value,
        });
      } else {
        await confirmProductionOrder(order.id, { quantity: qty.replace(',', '.') });
      }
      setOk('Teyit kaydedildi');
      await loadByToken(order.barcode_token);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Teyit başarısız');
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] p-4">
      <div className="mx-auto flex max-w-md flex-col gap-4">
        <Link
          href="/dashboard/production"
          className="inline-flex items-center gap-2 text-sm font-medium text-[#1B6CF2] hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Kokpit
        </Link>
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
          <h1 className="text-center text-2xl font-bold text-[#1E293B]">Saha terminali</h1>
          <p className="mt-2 text-center text-base text-[#64748B]">Üretim emri barkodu veya birim barkodu (URE-…-001)</p>
          <input
            value={scan}
            onChange={(e) => setScan(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') void loadByToken(scan);
            }}
            className="mt-4 w-full rounded-xl border-2 border-[#1B6CF2]/30 px-4 py-4 text-xl outline-none focus:border-[#1B6CF2]"
            placeholder="Barkod / token"
            autoComplete="off"
          />
          <Button type="button" className="mt-3 w-full py-4 text-lg" disabled={loading} onClick={() => void loadByToken(scan)}>
            {loading ? '…' : 'Emri getir'}
          </Button>
        </div>

        {err && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-red-800">{err}</div>}
        {ok && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center text-emerald-900">{ok}</div>}

        {order && order.status !== 'CANCELLED' && order.status !== 'COMPLETED' && (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-md">
            <div className="text-center text-lg font-semibold text-[#1E293B]">{order.material_name || order.material_number}</div>
            <div className="mt-2 text-center text-sm text-[#64748B]">Hedef: {order.planned_quantity}</div>
            <div className="mt-4">
              <label className="mb-2 block text-center text-sm font-medium text-[#64748B]">Gerçekleşen (bu teyit)</label>
              <input
                value={qty}
                onChange={(e) => setQty(e.target.value)}
                className="w-full rounded-xl border-2 border-[#E2E8F0] px-4 py-5 text-center text-3xl font-bold text-[#1E293B] outline-none focus:border-[#1B6CF2]"
              />
            </div>
            <Button type="button" className="mt-6 w-full py-5 text-xl font-semibold" onClick={() => void onSubmit()}>
              Teyit ver (mal girişi)
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

export default function ProductionTerminalPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-screen items-center justify-center bg-[#F5F7FA] text-[#64748B]">Yükleniyor…</div>
      }
    >
      <ProductionTerminalInner />
    </Suspense>
  );
}
