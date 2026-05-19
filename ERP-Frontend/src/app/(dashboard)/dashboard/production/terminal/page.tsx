'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  confirmProductionOrder,
  confirmProductionUnit,
  getProductionOrderByBarcode,
  type ProductionOrderDTO,
} from '@/features/production/services/productionApi';
import { getApiErrorMessage } from '@/utils/apiError';

function rem(o: ProductionOrderDTO): number {
  const p = Number(o.planned_quantity);
  const c = Number(o.confirmed_quantity);
  if (!Number.isFinite(p) || !Number.isFinite(c)) return 0;
  return Math.max(0, p - c);
}

function fmtQty(v: string): string {
  const n = Number(v);
  return Number.isFinite(n) ? n.toLocaleString('tr-TR', { minimumFractionDigits: 0, maximumFractionDigits: 4 }) : v;
}

function ProductionTerminalInner() {
  const searchParams = useSearchParams();
  const initialToken = useMemo(() => searchParams.get('barkod')?.trim() ?? '', [searchParams]);

  const [scan, setScan] = useState('');
  const [order, setOrder] = useState<ProductionOrderDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);

  const hasUnits = Boolean(order?.units && order.units.length > 0);
  const pendingUnitCount = useMemo(() => {
    if (!order?.units?.length) return 0;
    return order.units.filter((u) => (u.status || '').toUpperCase() === 'PENDING').length;
  }, [order?.units]);

  const loadByToken = useCallback(async (token: string) => {
    const t = token.trim();
    if (!t) return;
    setLoading(true);
    setErr(null);
    setOk(null);
    try {
      const o = await getProductionOrderByBarcode(t);
      const scanNorm = t;
      const unitMatch = o.units?.find((u) => u.barcode_value === scanNorm);

      if (unitMatch) {
        const st = (unitMatch.status || '').toUpperCase();
        if (st === 'PENDING') {
          try {
            await confirmProductionUnit({ unit_barcode: unitMatch.barcode_value });
          } catch (ce: unknown) {
            setOrder(o);
            setErr(getApiErrorMessage(ce, 'Teyit başarısız'));
            return;
          }
          setOk('Birim teyitlendi; bir sonraki birimi okutabilirsiniz.');
          const refreshed = await getProductionOrderByBarcode(o.barcode_token);
          setOrder(refreshed);
          setScan('');
          return;
        }
        setOrder(o);
        setErr('Bu birim barkodu zaten teyitlenmiş; tekrar okutulamaz.');
        return;
      }

      setOrder(o);
      setOk(null);
    } catch (e: unknown) {
      setOrder(null);
      setErr(getApiErrorMessage(e, 'Emir bulunamadı'));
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

  const confirmRemainingWithoutUnits = async () => {
    if (!order) return;
    if (hasUnits) return;
    const r = rem(order);
    if (r <= 0) return;
    setErr(null);
    setOk(null);
    try {
      await confirmProductionOrder(order.id, { quantity: String(r).replace(',', '.') });
      setOk('Teyit kaydedildi');
      await loadByToken(order.barcode_token);
      setScan(order.barcode_token);
    } catch (e: unknown) {
      setErr(getApiErrorMessage(e, 'Teyit başarısız'));
    }
  };

  const showSalesContext =
    !!order?.source_sales_order_id ||
    !!order?.sales_order_document_no_snapshot ||
    !!order?.sales_order_partner_code ||
    !!order?.sales_order_partner_name;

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
          <p className="mt-2 text-center text-base text-[#64748B]">
            Önce üretim emri barkodu ile <strong>Emir getir</strong> deyin; ardından her birim barkodunu sırayla okutup yine{' '}
            <strong>Emir getir</strong> veya Enter ile tekil teyit verin.
          </p>
          <input
            value={scan}
            onChange={(e) => setScan(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                const v = (e.target as HTMLInputElement).value;
                void loadByToken(v);
              }
            }}
            className="mt-4 w-full rounded-xl border-2 border-[#1B6CF2]/30 px-4 py-4 text-xl outline-none focus:border-[#1B6CF2]"
            placeholder="Üretim emri veya birim barkodu"
            autoComplete="off"
          />
          <Button type="button" className="mt-3 w-full py-4 text-lg" disabled={loading} onClick={() => void loadByToken(scan)}>
            {loading ? '…' : 'Emri getir'}
          </Button>
        </div>

        {err && <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-center text-red-800">{err}</div>}
        {ok && <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-center text-emerald-900">{ok}</div>}

        {order && (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-5 shadow-sm">
            <h2 className="text-center text-sm font-bold uppercase tracking-wide text-[#94A3B8]">Sipariş / emir detayı</h2>
            <div className="mt-4 space-y-2 text-sm text-[#334155]">
              <div className="flex justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                <span className="text-[#64748B]">Üretim emri</span>
                <span className="font-mono font-semibold text-[#1E293B]">{order.order_no}</span>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                <span className="text-[#64748B]">Mamul</span>
                <span className="max-w-[60%] text-right font-medium text-[#1E293B]">
                  {order.material_name || order.material_number || '—'}
                </span>
              </div>
              {order.material_number ? (
                <div className="flex justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                  <span className="text-[#64748B]">Mamul kodu</span>
                  <span className="font-mono text-[#1E293B]">{order.material_number}</span>
                </div>
              ) : null}
              <div className="flex justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                <span className="text-[#64748B]">Durum</span>
                <span className="font-semibold text-[#1E293B]">{order.status}</span>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                <span className="text-[#64748B]">Planlanan</span>
                <span>{fmtQty(order.planned_quantity)}</span>
              </div>
              <div className="flex justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                <span className="text-[#64748B]">Teyit (toplam)</span>
                <span>{fmtQty(order.confirmed_quantity)}</span>
              </div>
              {showSalesContext ? (
                <>
                  <div className="pt-2 text-xs font-semibold uppercase text-[#94A3B8]">Satış siparişi</div>
                  {order.sales_order_document_no_snapshot ? (
                    <div className="flex justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                      <span className="text-[#64748B]">Belge no</span>
                      <span className="text-right font-medium text-[#1E293B]">{order.sales_order_document_no_snapshot}</span>
                    </div>
                  ) : null}
                  {order.sales_order_partner_code || order.sales_order_partner_name ? (
                    <div className="flex justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                      <span className="text-[#64748B]">Müşteri</span>
                      <span className="max-w-[62%] text-right text-[#1E293B]">
                        {[order.sales_order_partner_code, order.sales_order_partner_name].filter(Boolean).join(' — ') || '—'}
                      </span>
                    </div>
                  ) : null}
                  {order.sales_order_line_no_snapshot != null && order.sales_order_line_no_snapshot !== undefined ? (
                    <div className="flex justify-between gap-2 border-b border-[#F1F5F9] pb-2">
                      <span className="text-[#64748B]">Satır no</span>
                      <span>{order.sales_order_line_no_snapshot}</span>
                    </div>
                  ) : null}
                </>
              ) : (
                order.source_type && (
                  <div className="flex justify-between gap-2 pt-1 text-[#64748B]">
                    <span>Kaynak</span>
                    <span className="text-[#1E293B]">{order.source_type}</span>
                  </div>
                )
              )}
            </div>
          </div>
        )}

        {order && order.status !== 'CANCELLED' && order.status !== 'COMPLETED' && rem(order) > 0 && (
          <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-md">
            <div className="text-center text-lg font-semibold text-[#1E293B]">Teyit / kalan mamul</div>
            <div className="mt-3 text-center text-sm text-[#64748B]">
              Planlanan: <strong>{fmtQty(order.planned_quantity)}</strong> · Şu ana kadar teyit:{' '}
              <strong>{fmtQty(order.confirmed_quantity)}</strong>
            </div>
            <div className="mt-4">
              <label className="mb-2 block text-center text-sm font-medium text-[#64748B]">Kalan mamul miktarı (salt okunur)</label>
              <output
                className="block w-full rounded-xl border-2 border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-4 py-5 text-center text-3xl font-bold text-[#1E293B]"
                aria-live="polite"
              >
                {fmtQty(String(rem(order)))}
              </output>
              {hasUnits ? (
                <p className="mt-4 text-center text-sm leading-snug text-[#64748B]">
                  <strong>Bekleyen birim barkodu:</strong> {pendingUnitCount}. Birimi okutunca bu miktar her seferinde bir birim düşer.
                  Okutunca yukarıdaki kutuya yazıp <strong>Emir getir</strong> veya Enter kullanın; elle miktar yazılmaz.
                </p>
              ) : (
                <p className="mt-4 text-center text-sm text-[#64748B]">Bu emirde birim barkodu yok; kalan miktarı tek seferde teyit etmek için aşağıdaki düğmeyi kullanın.</p>
              )}
            </div>
            {!hasUnits && (
              <Button type="button" className="mt-6 w-full py-5 text-xl font-semibold" onClick={() => void confirmRemainingWithoutUnits()}>
                Kalan miktarı teyit et (mal girişi)
              </Button>
            )}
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
