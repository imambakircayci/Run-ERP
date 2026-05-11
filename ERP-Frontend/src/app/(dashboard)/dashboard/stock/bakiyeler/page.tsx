'use client';

import { useState, useEffect, useMemo, useCallback } from 'react';
import Link from 'next/link';
import { Info, Layers, Package, RefreshCw, TrendingUp } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';

import { getTenantStockSettings, listBalances } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { MaterialResponse, StockBalanceResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { cn } from '@/utils/cn';

function fmtQty(v: string): string {
  const n = Number(v);
  return Number.isFinite(n)
    ? n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
    : v;
}

export default function StockBakiyelerPage() {
  const canView = true;
  const [balances, setBalances] = useState<StockBalanceResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [multiWh, setMultiWh] = useState(false);
  const [filterWarehouseId, setFilterWarehouseId] = useState('');
  const [filterUnitId, setFilterUnitId] = useState('');
  const [loading, setLoading] = useState(true);

  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);
  const whById = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);
  const defaultWh = useMemo(
    () => warehouses.find((w) => w.is_default) ?? warehouses[0] ?? null,
    [warehouses],
  );

  const filteredBalances = useMemo(() => {
    if (!filterUnitId) return balances;
    return balances.filter((b) => b.unit_of_measure_id === filterUnitId);
  }, [balances, filterUnitId]);

  const totals = useMemo(() => {
    let onHand = 0;
    let reserved = 0;
    let available = 0;
    for (const b of filteredBalances) {
      onHand += Number(b.on_hand_quantity) || 0;
      reserved += Number(b.reserved_quantity) || 0;
      available += Number(b.available_quantity) || 0;
    }
    return { count: filteredBalances.length, onHand, reserved, available };
  }, [filteredBalances]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [settings, whs, m, u] = await Promise.all([
        getTenantStockSettings(),
        listWarehouses(false),
        listMaterials(),
        listUnitsOfMeasure(),
      ]);
      setMultiWh(settings.stock_multi_warehouse_enabled);
      setWarehouses(whs);
      const b = await listBalances({
        ...(settings.stock_multi_warehouse_enabled && filterWarehouseId
          ? { warehouse_id: filterWarehouseId }
          : {}),
      });
      setBalances(b);
      setMaterials(m);
      setUnits(u);
    } catch {
      setBalances([]);
    } finally {
      setLoading(false);
    }
  }, [filterWarehouseId]);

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
      <div className="relative overflow-hidden rounded-[var(--radius-lg)] border border-border bg-white p-5 shadow-sm">
        <div className="pointer-events-none absolute -right-16 -top-16 h-48 w-48 rounded-full bg-primary/10 blur-3xl" />
        <div className="relative flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-start gap-4">
            <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-primary-soft text-primary">
              <Layers className="h-7 w-7" aria-hidden />
            </div>
            <div>
              <p className="text-xs font-medium uppercase tracking-[0.12em] text-text-muted">Stok yönetimi</p>
              <h1 className="mt-1 font-display text-2xl font-bold tracking-tight text-text-heading">Stok bakiyeleri</h1>
              <p className="mt-1 max-w-xl text-sm text-text-body">
                Her satırda <strong>depo</strong> bilgisi gösterilir. Çoklu depo kapalıyken tüm bakiyeler merkez
                depoda toplanır; açıkken aşağıdan depo filtresi uygulayabilirsiniz.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="shrink-0"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
            Yenile
          </Button>
        </div>
      </div>

      <Card className="rounded-[var(--radius-lg)] border-border bg-white p-5 shadow-sm">
        <div className="flex flex-wrap items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-primary-soft text-primary">
            <Info className="h-5 w-5" aria-hidden />
          </span>
          <div className="min-w-0 flex-1 space-y-3">
            <div>
              <h2 className="text-sm font-semibold text-text-heading">Depo parametreleri</h2>
              <p className="mt-1 text-xs text-text-muted">
                <span className="font-medium text-text-body">Çoklu depo:</span>{' '}
                {multiWh ? (
                  <span className="text-emerald-700">Açık — depo filtresi ve depolar arası transfer kullanılabilir.</span>
                ) : (
                  <span className="text-slate-700">
                    Kapalı — stok tek merkez depoda toplanır
                    {defaultWh ? (
                      <>
                        : <span className="font-mono">{defaultWh.code}</span> — {defaultWh.name}
                      </>
                    ) : null}
                    .
                  </span>
                )}
              </p>
              <Link
                href="/dashboard/materials/depolar"
                className="mt-2 inline-block text-xs font-semibold text-primary underline-offset-2 hover:underline"
              >
                Depo yönetimi ve çoklu depo ayarı →
              </Link>
            </div>
            {multiWh && warehouses.length > 0 && (
              <div>
                <label className="block text-xs font-medium tracking-[0.02em] text-text-body mb-1.5">Liste depo filtresi</label>
                <select
                  className="block h-10 w-full max-w-md rounded-[var(--radius-md)] border border-border bg-slate-100 px-3 text-sm text-text-heading focus:border-primary focus:bg-white focus:outline-none focus:ring-4 focus:ring-primary/12"
                  value={filterWarehouseId}
                  onChange={(e) => setFilterWarehouseId(e.target.value)}
                >
                  <option value="">Tüm depolar</option>
                  {[...warehouses]
                    .sort((a, b) => {
                      if (a.is_default === b.is_default) return a.code.localeCompare(b.code, 'tr');
                      return a.is_default ? -1 : 1;
                    })
                    .map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                        {w.is_default ? ' (merkez)' : ''}
                      </option>
                    ))}
                </select>
              </div>
            )}
            {units.length > 0 && (
              <div>
                <label className="block text-xs font-medium tracking-[0.02em] text-text-body mb-1.5">Ölçü birimi filtresi</label>
                <select
                  className="block h-10 w-full max-w-md rounded-[var(--radius-md)] border border-border bg-slate-100 px-3 text-sm text-text-heading focus:border-primary focus:bg-white focus:outline-none focus:ring-4 focus:ring-primary/12"
                  value={filterUnitId}
                  onChange={(e) => setFilterUnitId(e.target.value)}
                >
                  <option value="">Tüm birimler</option>
                  {units.map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.code} — {u.name}
                    </option>
                  ))}
                </select>
                <p className="mt-1 text-[11px] text-text-muted">
                  Aynı malzemenin farklı birimlerdeki bakiyeleri ayrı satırlarda görünür; filtre yalnızca seçilen birime düşer.
                </p>
              </div>
            )}
            {multiWh && warehouses.length === 0 && !loading && (
              <p className="text-xs text-amber-800">Depo listesi alınamadı; filtreyi kullanmak için sayfayı yenileyin.</p>
            )}
            {!multiWh && (
              <p className="text-xs text-text-muted">
                Çoklu depo kapalıyken filtre gizlidir; tabloda her satırın <code className="rounded bg-slate-100 px-1">warehouse_id</code> değeri
                merkez depoya işaret eder.
              </p>
            )}
          </div>
        </div>
      </Card>

      {/* Özet kartları */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="rounded-[var(--radius-lg)] border-border bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-text-body">Stokta kalem</p>
            <span className="rounded-[var(--radius-md)] bg-primary-soft p-2 text-primary">
              <Package className="h-4 w-4" aria-hidden />
            </span>
          </div>
          <p className="mt-3 font-mono text-3xl font-semibold tabular-nums text-text-heading">{totals.count}</p>
        </Card>
        <Card className="rounded-[var(--radius-lg)] border-border bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-text-body">Toplam eldeki</p>
            <span className="rounded-[var(--radius-md)] bg-[var(--info-light)] p-2 text-info">
              <Layers className="h-4 w-4" aria-hidden />
            </span>
          </div>
          <p className="mt-3 font-mono text-3xl font-semibold tabular-nums text-text-heading">
            {totals.onHand.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </Card>
        <Card className="rounded-[var(--radius-lg)] border-border bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-text-body">Toplam rezerve</p>
            <span className="rounded-[var(--radius-md)] bg-[var(--warning-light)] p-2 text-warning">
              <span className="text-xs font-bold">R</span>
            </span>
          </div>
          <p className="mt-3 font-mono text-3xl font-semibold tabular-nums text-text-heading">
            {totals.reserved.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </Card>
        <Card className="rounded-[var(--radius-lg)] border-border bg-white p-5 shadow-sm">
          <div className="flex items-center justify-between gap-2">
            <p className="text-sm font-medium text-text-body">Kullanılabilir</p>
            <span className="rounded-[var(--radius-md)] bg-[var(--success-light)] p-2 text-success">
              <TrendingUp className="h-4 w-4" aria-hidden />
            </span>
          </div>
          <p className="mt-3 font-mono text-3xl font-semibold tabular-nums text-text-heading">
            {totals.available.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </p>
        </Card>
      </div>

      {/* Liste */}
      <Card className="overflow-hidden rounded-[var(--radius-lg)] border-border p-0 shadow-sm">
        <div className="border-b border-border bg-slate-50 px-5 py-4">
          <h2 className="font-display text-base font-semibold text-text-heading">Malzeme detayı</h2>
          <p className="mt-0.5 text-xs text-text-muted">Satıra tıklayarak malzeme kartına gidebilirsiniz.</p>
        </div>
        <div className="overflow-x-auto">
          <table className="min-w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-slate-50 text-left text-[11px] font-semibold uppercase tracking-[0.06em] text-text-muted">
                <th className="px-5 py-3.5">Malzeme</th>
                <th className="px-5 py-3.5">Depo</th>
                <th className="px-5 py-3.5 text-right">Eldeki</th>
                <th className="px-5 py-3.5 text-right">Rezerve</th>
                <th className="px-5 py-3.5 text-right">Kullanılabilir</th>
                <th className="px-5 py-3.5">Birim</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/80">
              {loading ? (
                <tr>
                  <td colSpan={6} className="px-5 py-16 text-center">
                    <RefreshCw className="mx-auto h-8 w-8 animate-spin text-primary/40" />
                    <p className="mt-3 text-sm text-text-muted">Yükleniyor…</p>
                  </td>
                </tr>
              ) : filteredBalances.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-5 py-16 text-center text-text-muted">
                    <Package className="mx-auto h-10 w-10 text-slate-300" />
                    <p className="mt-3 font-medium text-slate-600">
                      {balances.length > 0 ? 'Bu birim için bakiye yok' : 'Bakiye kaydı yok'}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {balances.length > 0
                        ? 'Farklı bir ölçü birimi seçin veya filtreyi temizleyin.'
                        : 'Stok hareketi oluşturduğunuzda burada görünecektir.'}
                    </p>
                  </td>
                </tr>
              ) : (
                filteredBalances.map((row, idx) => {
                  const mat = matById.get(row.material_id);
                  const un = unitById.get(row.unit_of_measure_id);
                  const label = mat ? `${mat.material_number} — ${mat.name}` : row.material_id;
                  const initial = mat?.material_number?.charAt(0)?.toUpperCase() ?? '?';
                  const isDynamic = mat?.bundle_type === 'DYNAMIC';
                  const wh = whById.get(row.warehouse_id);
                  return (
                    <tr
                      key={row.id}
                      className={cn(
                        'group transition-colors',
                        isDynamic
                          ? 'bg-slate-50/70 opacity-70'
                          : cn(
                              'hover:bg-primary-soft/60',
                              idx % 2 === 1 && 'bg-slate-50/55',
                            ),
                      )}
                    >
                      <td className="px-5 py-4">
                        <Link
                          href={`/dashboard/materials/duzenle/${row.material_id}?view=true`}
                          className="flex items-center gap-3 rounded-[var(--radius-md)] py-0.5 pr-2 transition-opacity hover:opacity-90"
                        >
                          <span className={cn(
                            'flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] text-sm font-bold shadow-sm',
                            isDynamic
                              ? 'bg-slate-100 text-slate-500 ring-1 ring-slate-200'
                              : 'bg-primary-soft text-primary ring-1 ring-indigo-100',
                          )}>
                            {initial}
                          </span>
                          <div className="min-w-0">
                            <span className="block font-semibold text-text-heading underline-offset-2 group-hover:underline">
                              {label}
                            </span>
                            {isDynamic && (
                              <span className="block text-xs text-primary font-medium">
                                Dinamik Paket — Stok Tutulmaz
                              </span>
                            )}
                          </div>
                        </Link>
                      </td>
                      <td className="px-5 py-4 text-xs text-text-body">
                        {wh ? `${wh.code} — ${wh.name}` : row.warehouse_id?.slice(0, 8) ?? '—'}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {isDynamic ? (
                          <span className="inline-block min-w-[5.5rem] rounded-lg bg-slate-100 px-3 py-1.5 text-right font-medium tabular-nums text-slate-400 ring-1 ring-slate-200 line-through">
                            {fmtQty(row.on_hand_quantity)}
                          </span>
                        ) : (
                          <span className="inline-block min-w-[5.5rem] rounded-lg bg-indigo-50 px-3 py-1.5 text-right font-semibold tabular-nums text-indigo-900 ring-1 ring-indigo-100">
                            {fmtQty(row.on_hand_quantity)}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {isDynamic ? (
                          <span className="inline-block min-w-[5.5rem] rounded-lg bg-slate-100 px-3 py-1.5 text-right font-medium tabular-nums text-slate-400 ring-1 ring-slate-200 line-through">
                            {fmtQty(row.reserved_quantity)}
                          </span>
                        ) : (
                          <span className="inline-block min-w-[5.5rem] rounded-lg bg-amber-50 px-3 py-1.5 text-right font-semibold tabular-nums text-amber-900 ring-1 ring-amber-100">
                            {fmtQty(row.reserved_quantity)}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4 text-right">
                        {isDynamic ? (
                          <span className="inline-block min-w-[5.5rem] rounded-lg bg-slate-100 px-3 py-1.5 text-right font-medium tabular-nums text-slate-400 ring-1 ring-slate-200 line-through">
                            {fmtQty(row.available_quantity)}
                          </span>
                        ) : (
                          <span className="inline-block min-w-[5.5rem] rounded-lg bg-emerald-50 px-3 py-1.5 text-right font-semibold tabular-nums text-emerald-900 ring-1 ring-emerald-100">
                            {fmtQty(row.available_quantity)}
                          </span>
                        )}
                      </td>
                      <td className="px-5 py-4">
                        <span className="inline-flex items-center rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold uppercase tracking-wide text-slate-700 ring-1 ring-slate-200/80">
                          {un?.code ?? '—'}
                        </span>
                      </td>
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