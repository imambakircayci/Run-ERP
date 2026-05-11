'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, Factory, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  getSalesOrderProductionPlan,
  planProductionFromSalesOrder,
  type SalesOrderProductionPlanDTO,
} from '@/features/production/services/productionApi';
import { cn } from '@/utils/cn';

function PlanlamaBody() {
  const sp = useSearchParams();
  const salesOrderId = (sp.get('salesOrderId') ?? '').trim();
  const [plan, setPlan] = useState<SalesOrderProductionPlanDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!salesOrderId) {
      setPlan(null);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      setPlan(await getSalesOrderProductionPlan(salesOrderId));
    } catch (e) {
      setPlan(null);
      setError(e instanceof Error ? e.message : 'Yüklenemedi');
    } finally {
      setLoading(false);
    }
  }, [salesOrderId]);

  useEffect(() => {
    void load();
  }, [load]);

  const replan = async () => {
    if (!salesOrderId) return;
    setMsg(null);
    try {
      const r = await planProductionFromSalesOrder(salesOrderId);
      setMsg(
        `${r.created_order_ids.length} yeni emir. Atlanan: ${r.skipped_lines.length ? r.skipped_lines.join('; ') : '—'}`,
      );
      await load();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : 'Plan hatası');
    }
  };

  return (
    <div className="min-h-[calc(100vh-4rem)] bg-[#F5F7FA] p-4 md:p-6">
      <div className="mx-auto max-w-[1200px] space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <Link
              href="/dashboard/production"
              className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-[#E2E8F0] bg-white text-[#64748B] shadow-sm hover:border-[#1B6CF2]/30"
            >
              <ArrowLeft className="h-5 w-5" />
            </Link>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#1B6CF2] text-white shadow-md">
              <Factory className="h-6 w-6" />
            </div>
            <div>
              <h1 className="text-lg font-bold text-[#1E293B]">Sipariş üretim planı</h1>
              {!salesOrderId ? (
                <p className="text-sm text-[#64748B]">URL&apos;de salesOrderId parametresi gerekir.</p>
              ) : (
                <p className="font-mono text-xs text-[#64748B]">{salesOrderId}</p>
              )}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" disabled={loading || !salesOrderId} onClick={() => void load()}>
              <RefreshCw className={cn('mr-2 h-4 w-4', loading && 'animate-spin')} />
              Yenile
            </Button>
            <Button type="button" disabled={!salesOrderId || loading} onClick={() => void replan()}>
              Planı çalıştır
            </Button>
          </div>
        </div>

        {msg ? <div className="rounded-xl border border-sky-200 bg-sky-50 px-4 py-2 text-sm text-sky-900">{msg}</div> : null}
        {error ? <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2 text-sm text-red-800">{error}</div> : null}

        {plan && plan.orders.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-[#CBD5E1] bg-white/90 p-8 text-center text-sm text-[#64748B]">
            Bu siparişe bağlı üretim emri yok. Stok yeterli olabilir veya üretim tipi satır bulunmuyor olabilir.
          </div>
        ) : null}

        {plan && plan.orders.length > 0 ? (
          <div className="overflow-hidden rounded-2xl border border-[#E2E8F0] bg-white shadow-sm">
            <table className="w-full text-left text-sm">
              <thead className="bg-[#F8FAFC] text-xs font-semibold uppercase tracking-wide text-[#64748B]">
                <tr>
                  <th className="px-4 py-3">Emir no</th>
                  <th className="px-4 py-3">Mamul</th>
                  <th className="px-4 py-3">Seviye</th>
                  <th className="px-4 py-3">Durum</th>
                  <th className="px-4 py-3">Teyit / Plan</th>
                  <th className="px-4 py-3">Barkod</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F1F5F9]">
                {plan.orders.map((o) => (
                  <tr key={o.id} className="hover:bg-slate-50/80">
                    <td className="px-4 py-2.5 font-mono text-xs font-semibold text-[#0F172A]">{o.order_no}</td>
                    <td className="px-4 py-2.5">{o.material_name || o.material_number || '—'}</td>
                    <td className="px-4 py-2.5">{o.production_level ?? 0}</td>
                    <td className="px-4 py-2.5">
                      <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs font-medium">{o.status}</span>
                    </td>
                    <td className="px-4 py-2.5 tabular-nums text-[#475569]">
                      {o.confirmed_quantity} / {o.planned_quantity}
                    </td>
                    <td className="px-4 py-2.5 font-mono text-[10px] text-[#64748B]">{o.barcode_token.slice(0, 12)}…</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export default function ProductionPlanlamaPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center bg-[#F5F7FA] text-sm text-[#64748B]">Yükleniyor…</div>
      }
    >
      <PlanlamaBody />
    </Suspense>
  );
}
