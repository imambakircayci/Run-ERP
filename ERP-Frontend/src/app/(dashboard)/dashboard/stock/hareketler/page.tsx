'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { STOCK_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listMovementTypes, listMovements } from '@/features/stock/services/stockApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { MaterialResponse, MovementTypeInfo, StockMovementResponse, UnitOfMeasureResponse } from '@/types';

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

export default function StockHareketlerPage() {
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([STOCK_VIEW]);

  const [movements, setMovements] = useState<StockMovementResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [movTypes, setMovTypes] = useState<MovementTypeInfo[]>([]);
  const [loading, setLoading] = useState(true);

  const [filterMaterialId, setFilterMaterialId] = useState('');
  const [filterMovType, setFilterMovType] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);

  const loadLists = useCallback(async () => {
    try {
      const [m, u, t] = await Promise.all([
        listMaterials(),
        listUnitsOfMeasure(),
        listMovementTypes(),
      ]);
      setMaterials(m);
      setUnits(u);
      setMovTypes(t);
    } catch {
      /* */
    }
  }, []);

  const fetchMovements = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await listMovements({
        material_id: filterMaterialId || undefined,
        movement_type: filterMovType || undefined,
        date_from: dateFrom ? new Date(dateFrom).toISOString() : undefined,
        date_to: dateTo ? new Date(dateTo).toISOString() : undefined,
        limit: 200,
      });
      setMovements(rows);
    } catch {
      setMovements([]);
    } finally {
      setLoading(false);
    }
  }, [filterMaterialId, filterMovType, dateFrom, dateTo]);

  useEffect(() => {
    if (canView) void loadLists();
  }, [canView, loadLists]);

  useEffect(() => {
    if (canView) void fetchMovements();
  }, [canView, fetchMovements]);

  const sortedMovTypes = useMemo(
    () => [...movTypes].sort((a, b) => a.code.localeCompare(b.code)),
    [movTypes],
  );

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
          <h1 className="text-2xl font-bold text-text-heading">Stok hareket listesi</h1>
          <p className="mt-1 text-sm text-text-body">Filtreleyerek hareket geçmişini görüntüleyin.</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void fetchMovements()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
        <h2 className="text-sm font-semibold text-text-heading">Filtreler</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">Malzeme</label>
            <select
              className={selectClass}
              value={filterMaterialId}
              onChange={(e) => setFilterMaterialId(e.target.value)}
            >
              <option value="">Tümü</option>
              {materials.map((m) => (
                <option key={m.id} value={m.id}>
                  {m.material_number} — {m.name}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1.5">
            <label className="block text-xs font-semibold text-slate-700">Hareket türü</label>
            <select
              className={selectClass}
              value={filterMovType}
              onChange={(e) => setFilterMovType(e.target.value)}
            >
              <option value="">Tümü</option>
              {sortedMovTypes.map((t) => (
                <option key={t.code} value={t.code}>
                  {t.code}
                </option>
              ))}
            </select>
          </div>
          <Input
            label="Tarih başlangıç"
            type="datetime-local"
            value={dateFrom}
            onChange={(e) => setDateFrom(e.target.value)}
          />
          <Input label="Tarih bitiş" type="datetime-local" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        </div>
      </Card>

      <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead className="bg-slate-50 text-left text-slate-600">
              <tr>
                <th className="px-4 py-3 font-semibold">Tarih</th>
                <th className="px-4 py-3 font-semibold">Tür</th>
                <th className="px-4 py-3 font-semibold min-w-[200px]">Tür açıklaması</th>
                <th className="px-4 py-3 font-semibold">Malzeme</th>
                <th className="px-4 py-3 font-semibold">Miktar</th>
                <th className="px-4 py-3 font-semibold">Birim</th>
                <th className="px-4 py-3 font-semibold">Ref.</th>
                <th className="px-4 py-3 font-semibold min-w-[180px]">İşlemi yapan</th>
                <th className="px-4 py-3 font-semibold">Not</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {loading ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-text-muted">
                    Yükleniyor…
                  </td>
                </tr>
              ) : movements.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-8 text-center text-text-muted">
                    Kayıt yok.
                  </td>
                </tr>
              ) : (
                movements.map((row) => {
                  const mat = matById.get(row.material_id);
                  const un = unitById.get(row.unit_of_measure_id);
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80">
                      <td className="px-4 py-3 whitespace-nowrap text-text-body">
                        {new Date(row.movement_date).toLocaleString('tr-TR')}
                      </td>
                      <td className="px-4 py-3 font-mono text-xs">{row.movement_type}</td>
                      <td className="px-4 py-3 text-sm text-text-body max-w-[280px]">
                        {row.movement_type_label_tr ?? '—'}
                      </td>
                      <td className="px-4 py-3">
                        {mat ? `${mat.material_number} — ${mat.name}` : row.material_id}
                      </td>
                      <td className="px-4 py-3 tabular-nums">{row.quantity}</td>
                      <td className="px-4 py-3">{un?.code ?? '—'}</td>
                      <td className="px-4 py-3 text-xs text-text-muted">
                        {row.reference_type ?? '—'}
                        {row.reversed_movement_id ? ` / ters: ${row.reversed_movement_id.slice(0, 8)}…` : ''}
                      </td>
                      <td className="px-4 py-3 text-sm text-text-body max-w-[220px] break-words">
                        {row.created_by_display ?? '—'}
                      </td>
                      <td className="px-4 py-3 max-w-[200px] truncate text-text-muted">{row.note ?? '—'}</td>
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
