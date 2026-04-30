'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Package, PackagePlus } from 'lucide-react';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listBomsByMaterial } from '@/features/bom/services/bomApi';
import { MaterialsWorkspaceBody, MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import type { MaterialResponse } from '@/types';

const BUNDLE_TYPE_LABEL: Record<string, string> = {
  DYNAMIC: 'Dinamik Paket',
  STATIC: 'Statik Paket',
};

const BUNDLE_TYPE_COLOR: Record<string, string> = {
  DYNAMIC: 'bg-blue-100 text-blue-800',
  STATIC: 'bg-emerald-100 text-emerald-800',
};

type PackageMaterial = MaterialResponse & { bom_count?: number };

export default function PaketlerPage() {
  const [materials, setMaterials] = useState<PackageMaterial[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<'' | 'DYNAMIC' | 'STATIC'>('');

  useEffect(() => {
    void listMaterials({ bundles_only: true, limit: 500 })
      .then(async (rows) => {
        const withCounts = await Promise.all(
          rows.map(async (m) => {
            try {
              const boms = await listBomsByMaterial(m.id);
              return { ...m, bom_count: boms.length };
            } catch {
              return { ...m, bom_count: 0 };
            }
          }),
        );
        setMaterials(withCounts);
      })
      .catch(() => setMaterials([]))
      .finally(() => setLoading(false));
  }, []);

  const filtered =
    filter === ''
      ? materials
      : materials.filter((m) => m.bundle_type === filter);

  return (
    <MaterialsWorkspaceShell className="min-h-0 flex-1">
      <MaterialsWorkspaceBody className="min-h-0 flex-1 overflow-y-auto py-3 sm:py-4">
        <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-text-heading flex items-center gap-2">
            <Package className="h-6 w-6 text-primary" />
            Paket / Set Malzeme
          </h1>
          <p className="mt-1 text-sm text-text-body">
            Dinamik ve statik paket olarak tanımlanmış malzeme kartları.
          </p>
        </div>
        <Link
          href="/dashboard/materials/paketler/yeni"
          className="inline-flex items-center gap-2 h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-white shadow-sm hover:opacity-95"
        >
          <PackagePlus className="h-4 w-4" />
          Yeni paket / set
        </Link>
      </div>

      {/* Filtre */}
      <div className="flex gap-2">
        {(['', 'DYNAMIC', 'STATIC'] as const).map((v) => (
          <button
            key={v}
            type="button"
            onClick={() => setFilter(v)}
            className={`rounded-full px-4 py-2 text-sm font-medium transition-colors ${
              filter === v
                ? 'bg-primary text-white shadow-sm'
                : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
            }`}
          >
            {v === '' ? 'Tümü' : BUNDLE_TYPE_LABEL[v]}
          </button>
        ))}
      </div>

      {/* İki kart açıklaması */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-blue-200 bg-blue-50 p-4">
          <p className="font-semibold text-blue-800 text-sm">Dinamik Paket (Sipariş Anında)</p>
          <p className="mt-1 text-xs text-blue-700">
            Bu paketin kendi stoğu tutulmaz. Satış anında bileşenler stoktan otomatik düşer.
          </p>
        </div>
        <div className="rounded-2xl border border-emerald-200 bg-emerald-50 p-4">
          <p className="font-semibold text-emerald-800 text-sm">Statik Paket (Önceden Hazırlanır)</p>
          <p className="mt-1 text-xs text-emerald-700">
            Bu paketin stoğu tutulur. Satış öncesi Montaj Yap ile bileşenler stoktan düşer, paket stoğa girer.
          </p>
        </div>
      </div>

      {/* Tablo */}
      <div className="overflow-x-auto rounded-2xl border border-border bg-white">
        <table className="min-w-full text-sm">
          <thead className="bg-slate-50 text-left text-slate-600">
            <tr>
              <th className="px-4 py-3 font-semibold">Malzeme No</th>
              <th className="px-4 py-3 font-semibold">Ad</th>
              <th className="px-4 py-3 font-semibold">Paket Tipi</th>
              <th className="px-4 py-3 font-semibold">Tür</th>
              <th className="px-4 py-3 font-semibold text-center">Stok</th>
              <th className="px-4 py-3 font-semibold text-right">Satış (net)</th>
              <th className="px-4 py-3 font-semibold text-right">BOM Sayısı</th>
              <th className="px-4 py-3 font-semibold">Durum</th>
              <th className="px-4 py-3 font-semibold w-32">İşlem</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {loading ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-text-muted">
                  Yükleniyor…
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-text-muted">
                  {filter
                    ? `${BUNDLE_TYPE_LABEL[filter]} tipinde paket bulunamadı.`
                    : 'Henüz paket/set malzeme tanımlanmamış.'}
                  {' '}
                  <Link
                    href="/dashboard/materials/paketler/yeni"
                    className="font-semibold text-primary hover:underline"
                  >
                    Yeni paket / set oluşturun
                  </Link>
                  .
                </td>
              </tr>
            ) : (
              filtered.map((m) => (
                <tr key={m.id} className="hover:bg-slate-50/80">
                  <td className="px-4 py-3 font-mono text-xs text-text-muted">{m.material_number}</td>
                  <td className="px-4 py-3 font-medium text-text-heading">{m.name}</td>
                  <td className="px-4 py-3">
                    <span
                      className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ${
                        m.bundle_type ? BUNDLE_TYPE_COLOR[m.bundle_type] ?? 'bg-slate-100 text-slate-700' : ''
                      }`}
                    >
                      {m.bundle_type ? BUNDLE_TYPE_LABEL[m.bundle_type] ?? m.bundle_type : '—'}
                    </span>
                  </td>
                  <td className="px-4 py-3 text-text-body text-xs">{m.material_type}</td>
                  <td className="px-4 py-3 text-center text-xs">
                    {m.stock_management_enabled ? (
                      <span className="inline-flex rounded-full bg-slate-100 px-2 py-0.5 font-semibold text-slate-700">
                        Açık
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 font-semibold text-amber-900">
                        Kapalı
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-right text-text-body text-xs">
                    {m.sales_price} {m.currency}
                  </td>
                  <td className="px-4 py-3 tabular-nums text-right text-text-body">
                    {m.bom_count ?? 0}
                  </td>
                  <td className="px-4 py-3">
                    {m.is_active ? (
                      <span className="inline-flex rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-semibold text-emerald-800">
                        Aktif
                      </span>
                    ) : (
                      <span className="inline-flex rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold text-slate-700">
                        Pasif
                      </span>
                    )}
                  </td>
                  <td className="px-4 py-3 flex items-center gap-3">
                    <Link
                      href={`/dashboard/materials/duzenle/${m.id}?tab=bom`}
                      className="font-semibold text-primary hover:underline text-xs"
                    >
                      Bileşenler
                    </Link>
                    <Link
                      href={`/dashboard/materials/duzenle/${m.id}`}
                      className="font-semibold text-slate-600 hover:underline text-xs"
                    >
                      Düzenle
                    </Link>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
        </div>
      </MaterialsWorkspaceBody>
    </MaterialsWorkspaceShell>
  );
}