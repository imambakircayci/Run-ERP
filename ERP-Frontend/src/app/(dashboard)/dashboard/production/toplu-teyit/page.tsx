'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { ArrowLeft, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  bulkConfirmProductionRemaining,
  listProductionOrders,
  type ProductionOrderDTO,
} from '@/features/production/services/productionApi';
import { cn } from '@/utils/cn';

function rem(o: ProductionOrderDTO): number {
  const p = Number(o.planned_quantity);
  const c = Number(o.confirmed_quantity);
  if (!Number.isFinite(p) || !Number.isFinite(c)) return 0;
  return Math.max(0, p - c);
}

export default function ProductionBulkConfirmPage() {
  const [rows, setRows] = useState<ProductionOrderDTO[]>([]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr(null);
    try {
      const data = await listProductionOrders({ limit: 500 });
      const open = data.filter(
        (o) => o.status !== 'COMPLETED' && o.status !== 'CANCELLED' && rem(o) > 0,
      );
      setRows(open);
      setSelected(new Set());
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Liste alınamadı');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const toggle = (id: string) => {
    setSelected((prev) => {
      const n = new Set(prev);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  };

  const runBulk = async () => {
    if (selected.size === 0) return;
    setBusy(true);
    setErr(null);
    setMsg(null);
    try {
      const ids = [...selected];
      const res = await bulkConfirmProductionRemaining(ids);
      setMsg(`${res.length} emir işlendi.`);
      await load();
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Toplu teyit başarısız');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#F5F7FA] p-4 md:p-8">
      <div className="mx-auto max-w-4xl space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Link
            href="/dashboard/production"
            className="inline-flex items-center gap-2 rounded-lg border border-[#E2E8F0] bg-white px-3 py-2 text-sm text-[#64748B] shadow-sm"
          >
            <ArrowLeft className="h-4 w-4" />
            Kokpit
          </Link>
          <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
            Yenile
          </Button>
        </div>
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-6 shadow-sm">
          <h1 className="text-xl font-bold text-[#1E293B]">Toplu teyit</h1>
          <p className="text-sm text-[#64748B]">Kalan miktarı tamamlamak için birden fazla emri seçin.</p>
          {err && <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800">{err}</div>}
          {msg && <div className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{msg}</div>}

          {loading ? (
            <div className="flex justify-center py-16">
              <Loader2 className="h-8 w-8 animate-spin text-[#1B6CF2]" />
            </div>
          ) : (
            <>
              <div className="mt-4 overflow-x-auto rounded-xl border border-[#E2E8F0]">
                <table className="w-full min-w-[640px] text-left text-sm">
                  <thead className="bg-[#F5F7FA] text-xs font-semibold uppercase text-[#64748B]">
                    <tr>
                      <th className="w-10 p-3" />
                      <th className="p-3">Emir</th>
                      <th className="p-3">Mamul</th>
                      <th className="p-3">Durum</th>
                      <th className="p-3 text-right">Kalan</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((o) => (
                      <tr key={o.id} className="border-t border-[#E2E8F0]">
                        <td className="p-3">
                          <input
                            type="checkbox"
                            checked={selected.has(o.id)}
                            onChange={() => toggle(o.id)}
                            className="h-4 w-4 rounded border-[#E2E8F0]"
                          />
                        </td>
                        <td className="p-3 font-medium text-[#1E293B]">{o.order_no}</td>
                        <td className="p-3 text-[#64748B]">{o.material_name || o.material_number}</td>
                        <td className="p-3">
                          <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs">{o.status}</span>
                        </td>
                        <td className="p-3 text-right font-semibold tabular-nums text-[#1E293B]">{rem(o)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.length === 0 && (
                <p className="py-8 text-center text-sm text-[#94A3B8]">Açık emir yok</p>
              )}
              <div className="mt-4 flex justify-end">
                <Button
                  type="button"
                  disabled={busy || selected.size === 0}
                  className={cn(busy && 'opacity-70')}
                  onClick={() => void runBulk()}
                >
                  Seçilenleri tamamla ({selected.size})
                </Button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
