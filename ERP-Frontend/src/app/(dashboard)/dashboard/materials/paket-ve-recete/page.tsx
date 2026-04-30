'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Layers, Package, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import { listBoms } from '@/features/bom/services/bomApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { MaterialsWorkspaceBody, MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import type { BomHeaderResponse, MaterialResponse } from '@/types';

type TabKey = 'all' | 'packages' | 'boms';

const BUNDLE_LABEL: Record<string, string> = {
  DYNAMIC: 'Dinamik',
  STATIC: 'Statik',
};

export default function PaketVeReceteHubPage() {
  const [tab, setTab] = useState<TabKey>('all');
  const [packages, setPackages] = useState<MaterialResponse[]>([]);
  const [boms, setBoms] = useState<BomHeaderResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [loading, setLoading] = useState(true);

  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pkgs, bomRows, mats] = await Promise.all([
        listMaterials({ bundles_only: true, limit: 500 }),
        listBoms(),
        listMaterials({ limit: 800 }),
      ]);
      setPackages(pkgs);
      setBoms(bomRows);
      setMaterials(mats);
    } catch {
      setPackages([]);
      setBoms([]);
      setMaterials([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const sortedBoms = useMemo(
    () => [...boms].sort((a, b) => a.bom_code.localeCompare(b.bom_code, 'tr')),
    [boms],
  );
  const sortedPkgs = useMemo(
    () => [...packages].sort((a, b) => a.material_number.localeCompare(b.material_number, 'tr')),
    [packages],
  );

  return (
    <MaterialsWorkspaceShell className="min-h-0 flex-1">
      <MaterialsWorkspaceBody className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-4 sm:px-4 lg:px-5">
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
          <div className="flex shrink-0 flex-wrap items-start justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-text-heading">Paket ve reçete</h1>
              <p className="mt-1 max-w-2xl text-sm text-text-muted">
                Paket / set malzemeleri ve ürün ağacı (BOM) kayıtlarını tek listeden açın. Yeni kayıt için aşağıdaki
                kısayolları veya yan menüyü kullanın.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="secondary" size="sm" className="gap-1" onClick={() => void load()} disabled={loading}>
                <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
                Yenile
              </Button>
              <Link
                href="/dashboard/materials/paketler/yeni"
                className="inline-flex h-9 items-center gap-2 rounded-xl bg-primary px-3 text-sm font-semibold text-white shadow-sm hover:opacity-95"
              >
                <Package className="h-4 w-4" />
                Paket oluştur
              </Link>
              <Link
                href="/dashboard/bom/yeni"
                className="inline-flex h-9 items-center gap-2 rounded-xl border border-border bg-card px-3 text-sm font-semibold text-text-heading shadow-sm hover:bg-slate-50"
              >
                <Layers className="h-4 w-4" />
                Reçete oluştur
              </Link>
            </div>
          </div>

          <div className="flex shrink-0 gap-2 border-b border-border pb-2">
            {(
              [
                ['all', 'Tümü'],
                ['packages', 'Paketler'],
                ['boms', 'Reçeteler (BOM)'],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`rounded-full px-4 py-2 text-sm font-medium transition-colors ${
                  tab === k ? 'bg-primary text-white shadow-sm' : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-auto rounded-2xl border border-border bg-white shadow-sm">
            {loading ? (
              <div className="flex h-48 items-center justify-center text-sm text-text-muted">Yükleniyor…</div>
            ) : tab === 'packages' || tab === 'all' ? (
              <table className="min-w-full text-sm">
                <thead className="sticky top-0 z-10 bg-slate-50 text-left text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Tür</th>
                    <th className="px-4 py-3 font-semibold">Kod</th>
                    <th className="px-4 py-3 font-semibold">Ad</th>
                    <th className="px-4 py-3 font-semibold">Paket tipi</th>
                    <th className="px-4 py-3 font-semibold text-right">Satış (net)</th>
                    <th className="px-4 py-3 font-semibold w-36">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sortedPkgs.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-text-muted">
                        Paket kaydı yok.{' '}
                        <Link href="/dashboard/materials/paketler/yeni" className="font-semibold text-primary hover:underline">
                          Yeni paket
                        </Link>
                      </td>
                    </tr>
                  ) : (
                    sortedPkgs.map((m) => (
                      <tr key={m.id} className="hover:bg-slate-50/80">
                        <td className="px-4 py-2.5">
                          <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-[11px] font-bold text-primary">
                            <Package className="h-3 w-3" />
                            Paket
                          </span>
                        </td>
                        <td className="px-4 py-2.5 font-mono text-xs text-text-muted">{m.material_number}</td>
                        <td className="px-4 py-2.5 font-medium text-text-heading">{m.name}</td>
                        <td className="px-4 py-2.5 text-xs">
                          {m.bundle_type ? BUNDLE_LABEL[m.bundle_type] ?? m.bundle_type : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums text-xs">
                          {m.sales_price} {m.currency}
                        </td>
                        <td className="px-4 py-2.5">
                          <Link href={`/dashboard/materials/duzenle/${m.id}?tab=bom`} className="font-semibold text-primary hover:underline text-xs">
                            Aç
                          </Link>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            ) : null}

            {!loading && tab === 'boms' ? (
              <table className="min-w-full text-sm">
                <thead className="sticky top-0 z-10 bg-slate-50 text-left text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Tür</th>
                    <th className="px-4 py-3 font-semibold">BOM kodu</th>
                    <th className="px-4 py-3 font-semibold">Ad</th>
                    <th className="px-4 py-3 font-semibold">Mamul</th>
                    <th className="px-4 py-3 font-semibold">Durum</th>
                    <th className="px-4 py-3 font-semibold w-36">İşlem</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {sortedBoms.length === 0 ? (
                    <tr>
                      <td colSpan={6} className="px-4 py-10 text-center text-text-muted">
                        Reçete yok.{' '}
                        <Link href="/dashboard/bom/yeni" className="font-semibold text-primary hover:underline">
                          Yeni reçete
                        </Link>
                      </td>
                    </tr>
                  ) : (
                    sortedBoms.map((b) => {
                      const mamul = matById.get(b.material_id);
                      return (
                        <tr key={b.id} className="hover:bg-slate-50/80">
                          <td className="px-4 py-2.5">
                            <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-800">
                              <Layers className="h-3 w-3" />
                              BOM
                            </span>
                          </td>
                          <td className="px-4 py-2.5 font-mono text-xs font-medium text-text-heading">{b.bom_code}</td>
                          <td className="px-4 py-2.5 text-text-body">{b.name}</td>
                          <td className="px-4 py-2.5 text-xs text-text-muted">
                            {mamul ? `${mamul.material_number} — ${mamul.name}` : b.material_id}
                          </td>
                          <td className="px-4 py-2.5 text-xs">
                            {b.is_active ? (
                              <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">Aktif</span>
                            ) : (
                              <span className="rounded-full bg-slate-200 px-2 py-0.5 font-semibold text-slate-700">Pasif</span>
                            )}
                          </td>
                          <td className="px-4 py-2.5">
                            <Link href={`/dashboard/bom/duzenle/${b.id}`} className="font-semibold text-primary hover:underline text-xs">
                              Aç
                            </Link>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            ) : null}

            {!loading && tab === 'all' ? (
              <>
                <div className="border-b border-border bg-slate-50/80 px-4 py-2 text-[11px] font-extrabold uppercase tracking-wider text-text-muted">
                  Reçeteler (BOM)
                </div>
                <table className="min-w-full text-sm">
                  <thead className="bg-slate-50 text-left text-slate-600">
                    <tr>
                      <th className="px-4 py-3 font-semibold">Tür</th>
                      <th className="px-4 py-3 font-semibold">BOM kodu</th>
                      <th className="px-4 py-3 font-semibold">Ad</th>
                      <th className="px-4 py-3 font-semibold">Mamul</th>
                      <th className="px-4 py-3 font-semibold">Durum</th>
                      <th className="px-4 py-3 font-semibold w-36">İşlem</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {sortedBoms.length === 0 ? (
                      <tr>
                        <td colSpan={6} className="px-4 py-6 text-center text-text-muted text-xs">
                          Henüz BOM yok.
                        </td>
                      </tr>
                    ) : (
                      sortedBoms.map((b) => {
                        const mamul = matById.get(b.material_id);
                        return (
                          <tr key={b.id} className="hover:bg-slate-50/80">
                            <td className="px-4 py-2.5">
                              <span className="inline-flex items-center gap-1 rounded-full bg-violet-50 px-2 py-0.5 text-[11px] font-bold text-violet-800">
                                <Layers className="h-3 w-3" />
                                BOM
                              </span>
                            </td>
                            <td className="px-4 py-2.5 font-mono text-xs font-medium text-text-heading">{b.bom_code}</td>
                            <td className="px-4 py-2.5 text-text-body">{b.name}</td>
                            <td className="px-4 py-2.5 text-xs text-text-muted">
                              {mamul ? `${mamul.material_number} — ${mamul.name}` : b.material_id}
                            </td>
                            <td className="px-4 py-2.5 text-xs">
                              {b.is_active ? (
                                <span className="rounded-full bg-emerald-100 px-2 py-0.5 font-semibold text-emerald-800">Aktif</span>
                              ) : (
                                <span className="rounded-full bg-slate-200 px-2 py-0.5 font-semibold text-slate-700">Pasif</span>
                              )}
                            </td>
                            <td className="px-4 py-2.5">
                              <Link href={`/dashboard/bom/duzenle/${b.id}`} className="font-semibold text-primary hover:underline text-xs">
                                Aç
                              </Link>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </>
            ) : null}
          </div>
        </div>
      </MaterialsWorkspaceBody>
    </MaterialsWorkspaceShell>
  );
}
