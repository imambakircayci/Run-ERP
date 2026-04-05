'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { STOCK_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listBalances } from '@/features/stock/services/stockApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { MaterialResponse, StockBalanceResponse, UnitOfMeasureResponse } from '@/types';

export default function StockBakiyelerPage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([STOCK_VIEW]);
  const [balances, setBalances] = useState<StockBalanceResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [loading, setLoading] = useState(true);

  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [b, m, u] = await Promise.all([listBalances(), listMaterials(), listUnitsOfMeasure()]);
      setBalances(b);
      setMaterials(m);
      setUnits(u);
    } catch {
      setBalances([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canView) void load();
  }, [canView, load]);

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfayı görüntülemek için yetkiniz yok.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-text-heading">Stok bakiyeleri</h1>
          <p className="mt-1 text-sm text-text-body">Tek depo modunda güncel stok özeti.</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Malzeme</th>
                <th className="px-4 py-3 font-semibold">Eldeki</th>
                <th className="px-4 py-3 font-semibold">Rezerve</th>
                <th className="px-4 py-3 font-semibold">Kullanılabilir</th>
                <th className="px-4 py-3 font-semibold">Birim</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : balances.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-8 text-center text-text-muted">
                    Bakiye kaydı yok.
                  </td>
                </tr>
              ) : (
                balances.map((row) => {
                  const mat = matById.get(row.material_id);
                  const un = unitById.get(row.unit_of_measure_id);
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3">
                        <span className="font-medium text-text-heading">
                          {mat ? `${mat.material_number} — ${mat.name}` : row.material_id}
                        </span>
                      </td>
                      <td className="px-4 py-3 tabular-nums">{row.on_hand_quantity}</td>
                      <td className="px-4 py-3 tabular-nums">{row.reserved_quantity}</td>
                      <td className="px-4 py-3 tabular-nums font-medium">{row.available_quantity}</td>
                      <td className="px-4 py-3">{un?.code ?? '—'}</td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
