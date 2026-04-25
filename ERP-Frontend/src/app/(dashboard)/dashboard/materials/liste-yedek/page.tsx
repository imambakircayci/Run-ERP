'use client';

import Link from 'next/link';
import { Eye, Pencil, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { MaterialsWorkspaceBody, MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { materialActiveLabel, materialTypeLabel } from '@/features/materials/materialLabels';
import type { MaterialResponse, UnitOfMeasureResponse } from '@/types';
import { useCallback, useEffect, useMemo, useState } from 'react';

/** Yedek — canlı liste: [liste/page.tsx](/dashboard/materials/liste) */
export default function MaterialsListeYedekPage() {
  const canView = true;
  const canUpdate = true;
  const [list, setList] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [loading, setLoading] = useState(true);

  const unitById = useMemo(() => new Map(units.map((u) => [u.id, u])), [units]);

  const fetchList = useCallback(async () => {
    setLoading(true);
    try {
      const [m, u] = await Promise.all([listMaterials(), listUnitsOfMeasure()]);
      setList(m);
      setUnits(u);
    } catch {
      setList([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (canView) void fetchList();
  }, [canView, fetchList]);

  return (
    <MaterialsWorkspaceShell>
      <MaterialsWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
        {!canView ? (
          <div className="rounded-lg border border-border bg-card p-6 text-text-body">
            Bu sayfayı görüntülemek için yetkiniz yok.
          </div>
        ) : (
          <div className="space-y-4">
      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-950">
        <strong className="font-semibold">Eski liste (yedek):</strong> donmuş sürüm. Güncel malzeme listesi:{' '}
        <Link href="/dashboard/materials/liste" className="font-semibold text-primary underline">
          Malzeme listesi (güncel)
        </Link>
      </div>

      <div className="space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-text-heading">Malzeme listesi</h1>
            <p className="mt-1 text-sm text-text-body">Kayıtlı malzemeleri görüntüleyin ve düzenleyin.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button type="button" variant="secondary" onClick={() => void fetchList()} disabled={loading}>
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Yenile
            </Button>
            <Link
              href="/dashboard/materials/yeni"
              className="inline-flex h-11 items-center justify-center rounded-xl bg-primary px-4 text-sm font-semibold text-white shadow-sm hover:opacity-95"
            >
              Yeni malzeme
            </Link>
          </div>
        </div>

        <Card className="overflow-hidden rounded-2xl border-slate-200/90 p-0">
          <div className="border-b border-border px-6 py-4">
            <h2 className="text-lg font-semibold text-text-heading">Malzemeler</h2>
          </div>
          <div className="overflow-x-auto">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-4 py-3 font-semibold">Malzeme no</th>
                  <th className="px-4 py-3 font-semibold">Ad</th>
                  <th className="px-4 py-3 font-semibold">Tür</th>
                  <th className="px-4 py-3 font-semibold">Birim</th>
                  <th className="px-4 py-3 font-semibold">Fiyat (alış / satış)</th>
                  <th className="px-4 py-3 font-semibold">Durum</th>
                  <th className="px-4 py-3 font-semibold w-40">İşlem</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {loading ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-text-muted">
                      Yükleniyor…
                    </td>
                  </tr>
                ) : list.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="px-4 py-8 text-center text-text-muted">
                      Kayıt yok.{' '}
                      <Link href="/dashboard/materials/yeni" className="font-semibold text-primary hover:underline">
                        Yeni malzeme
                      </Link>{' '}
                      oluşturun.
                    </td>
                  </tr>
                ) : (
                  list.map((row) => {
                    const u = unitById.get(row.base_unit_of_measure_id);
                    return (
                      <tr key={row.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-3 font-medium text-text-heading">{row.material_number}</td>
                        <td className="px-4 py-3 text-text-body">{row.name}</td>
                        <td className="px-4 py-3 text-text-body">{materialTypeLabel(row.material_type)}</td>
                        <td className="px-4 py-3 text-text-body">{u?.code ?? '—'}</td>
                        <td className="px-4 py-3 tabular-nums text-text-body">
                          {row.purchase_price} / {row.sales_price} {row.currency}
                        </td>
                        <td className="px-4 py-3">
                          <span
                            className={
                              row.is_active
                                ? 'inline-flex rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-semibold text-emerald-800'
                                : 'inline-flex rounded-full bg-slate-200 px-2.5 py-0.5 text-xs font-semibold text-slate-700'
                            }
                          >
                            {materialActiveLabel(row.is_active)}
                          </span>
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-wrap gap-1">
                            <Link
                              href={`/dashboard/materials/duzenle/${row.id}?view=true`}
                              className="inline-flex h-8 items-center gap-1 rounded-lg border border-border px-2 text-xs font-medium text-text-heading hover:bg-slate-50"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Görüntüle
                            </Link>
                            {canUpdate && (
                              <Link
                                href={`/dashboard/materials/duzenle/${row.id}`}
                                className="inline-flex h-8 items-center gap-1 rounded-lg border border-primary/30 bg-primary/5 px-2 text-xs font-medium text-primary hover:bg-primary/10"
                              >
                                <Pencil className="h-3.5 w-3.5" />
                                Düzenle
                              </Link>
                            )}
                          </div>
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
          </div>
        )}
      </MaterialsWorkspaceBody>
    </MaterialsWorkspaceShell>
  );
}
