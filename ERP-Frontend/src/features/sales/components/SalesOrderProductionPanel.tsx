'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Factory, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  getSalesOrderProductionPlan,
  planProductionFromSalesOrder,
  type SalesOrderProductionPlanDTO,
} from '@/features/production/services/productionApi';
import { cn } from '@/utils/cn';

type Props = { salesOrderId: string; orderKind?: string | null };

export function SalesOrderProductionPanel({ salesOrderId, orderKind }: Props) {
  const isReturn = (orderKind ?? 'NORMAL').toUpperCase() === 'RETURN';
  const [plan, setPlan] = useState<SalesOrderProductionPlanDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [planMsg, setPlanMsg] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!salesOrderId || isReturn) return;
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
  }, [salesOrderId, isReturn]);

  useEffect(() => {
    void load();
  }, [load]);

  const runPlan = async () => {
    setPlanMsg(null);
    try {
      const r = await planProductionFromSalesOrder(salesOrderId);
      setPlanMsg(
        `${r.created_order_ids.length} yeni emir. Atlanan: ${r.skipped_lines.length ? r.skipped_lines.join('; ') : '—'}`,
      );
      await load();
    } catch (e) {
      setPlanMsg(e instanceof Error ? e.message : 'Plan hatası');
    }
  };

  if (isReturn) return null;

  return (
    <div className="mb-4 rounded-xl border border-sky-200/80 bg-gradient-to-r from-sky-50/90 to-white px-4 py-3 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Factory className="h-4 w-4 text-sky-700" />
          <span className="text-sm font-semibold text-[#1E293B]">Üretim planı</span>
          {loading ? <RefreshCw className="h-3.5 w-3.5 animate-spin text-slate-400" aria-label="Yükleniyor" /> : null}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="secondary" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className="mr-1 h-3.5 w-3.5" />
            Yenile
          </Button>
          <Button type="button" size="sm" onClick={() => void runPlan()} disabled={loading}>
            Planı yeniden çalıştır
          </Button>
          <Link
            href={`/dashboard/production/planlama?salesOrderId=${encodeURIComponent(salesOrderId)}`}
            className={cn(
              'inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft',
            )}
          >
            Tam ekran
          </Link>
          <Link
            href="/dashboard/production"
            className="inline-flex h-8 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-[#64748B] shadow-sm hover:bg-slate-50"
          >
            Kokpit
          </Link>
        </div>
      </div>
      {error ? <p className="mt-2 text-xs text-red-600">{error}</p> : null}
      {planMsg ? <p className="mt-2 text-xs text-sky-800">{planMsg}</p> : null}
      {plan && plan.orders.length === 0 ? (
        <p className="mt-2 text-xs text-[#64748B]">
          Bu sipariş için üretim emri yok (stok yeterli olabilir veya üretim gerektiren satır yok).
        </p>
      ) : null}
      {plan && plan.orders.length > 0 ? (
        <div className="mt-3 max-h-48 overflow-auto rounded-lg border border-slate-200 bg-white">
          <table className="w-full text-left text-[11px]">
            <thead className="sticky top-0 bg-slate-100/90 text-slate-600">
              <tr>
                <th className="px-2 py-1.5">Emir</th>
                <th className="px-2 py-1.5">Mamul</th>
                <th className="px-2 py-1.5">Seviye</th>
                <th className="px-2 py-1.5">Durum</th>
                <th className="px-2 py-1.5">Teyit</th>
              </tr>
            </thead>
            <tbody>
              {plan.orders.map((o) => (
                <tr key={o.id} className="border-t border-slate-100">
                  <td className="px-2 py-1 font-mono text-[10px]">{o.order_no}</td>
                  <td className="px-2 py-1">{o.material_name || o.material_number || '—'}</td>
                  <td className="px-2 py-1">{o.production_level ?? 0}</td>
                  <td className="px-2 py-1">{o.status}</td>
                  <td className="px-2 py-1 tabular-nums">
                    {o.confirmed_quantity} / {o.planned_quantity}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
