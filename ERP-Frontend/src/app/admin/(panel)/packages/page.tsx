'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Layers, Plus, RefreshCw, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import {
  deletePermissionPackage,
  getPermissionPackages,
} from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { PermissionPackageDto } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

export default function AdminPackagesPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [packages, setPackages] = useState<PermissionPackageDto[]>([]);
  const [loading, setLoading] = useState(true);
  const [listRefreshing, setListRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<PermissionPackageDto | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const fetchData = useCallback(async (opts?: { background?: boolean }) => {
    if (!systemKey) return;
    const background = opts?.background === true;
    if (background) setListRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      setPackages(await getPermissionPackages(systemKey));
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Paketler yüklenemedi.'));
    } finally {
      if (background) setListRefreshing(false);
      else setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  async function handleDelete() {
    if (!systemKey || !deleteTarget) return;
    setDeleteLoading(true);
    try {
      await deletePermissionPackage(systemKey, deleteTarget.id);
      setDeleteTarget(null);
      await fetchData({ background: true });
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Paket silinemedi.'));
    } finally {
      setDeleteLoading(false);
    }
  }

  return (
    <div className="max-w-5xl space-y-8">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Layers className="h-3.5 w-3.5" />
              Lisans ve paketler
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Paket listesi</h1>
              <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/92">
                Müşterilerinize sunacağınız lisans paketlerini, modül kapsamları ve fiyatlarıyla birlikte yönetin.
              </p>
            </div>
          </div>
          <Link
            href="/admin/packages/yeni"
            className="inline-flex h-10 items-center justify-center gap-2 rounded-xl border border-white/30 bg-white/15 px-5 text-sm font-semibold text-white shadow-sm transition hover:bg-white/25"
          >
            <Plus className="h-4 w-4" />
            Yeni paket
          </Link>
        </div>
      </div>

      <div className="flex justify-end">
        <Button variant="secondary" onClick={() => void fetchData({ background: true })} disabled={loading || listRefreshing}>
          <RefreshCw className={`h-4 w-4 ${loading || listRefreshing ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {error && <div className="rounded-lg border border-error/20 bg-error/8 px-4 py-3 text-sm text-error">{error}</div>}

      <Card className="overflow-hidden rounded-[1.6rem] border-slate-200/90 p-0">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[760px] text-left text-sm">
            <thead className="border-b border-border bg-slate-50/80 text-text-muted">
              <tr>
                <th className="px-6 py-3 font-semibold">Paket</th>
                <th className="px-4 py-3 font-semibold">Süre</th>
                <th className="px-4 py-3 font-semibold">Kalem</th>
                <th className="px-4 py-3 font-semibold">Durum</th>
                <th className="px-4 py-3 text-right font-semibold">İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading && packages.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-text-muted">Yükleniyor...</td>
                </tr>
              ) : packages.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-6 py-12 text-center text-text-muted">Henüz paket oluşturulmadı.</td>
                </tr>
              ) : (
                packages.map((pkg) => (
                  <tr key={pkg.id} className="border-b border-border/80 align-top hover:bg-slate-50/40">
                    <td className="px-6 py-4">
                      <p className="font-semibold text-text-heading">{pkg.name}</p>
                    </td>
                    <td className="px-4 py-4 text-text-body">{pkg.duration_months} ay</td>
                    <td className="px-4 py-4 text-text-body">{pkg.items.length}</td>
                    <td className="px-4 py-4">
                      <span className={pkg.is_active ? 'rounded-full bg-success/10 px-2.5 py-1 text-xs font-medium text-success' : 'rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-600'}>
                        {pkg.is_active ? 'Aktif' : 'Pasif'}
                      </span>
                    </td>
                    <td className="px-4 py-4">
                      <div className="flex justify-end gap-2">
                        <Link
                          href={`/admin/packages/duzenle/${pkg.id}`}
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 transition hover:bg-slate-50"
                        >
                          Düzenle
                        </Link>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(pkg)}
                          className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-600 transition hover:bg-error/8 hover:text-error"
                          aria-label="Paketi sil"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Paket silinsin mi?"
        description={
          deleteTarget
            ? `"${deleteTarget.name}" paketi silinecek. Bu işlem geri alınamaz.`
            : ''
        }
        confirmLabel="Sil"
        tone="danger"
        loading={deleteLoading}
        onConfirm={handleDelete}
        onClose={() => setDeleteTarget(null)}
      />
    </div>
  );
}
