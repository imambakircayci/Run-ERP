'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import AdminPackageForm, {
  type AdminPackageFormState,
} from '@/features/admin/components/AdminPackageForm';
import {
  getPermissionPackage,
  getSystemAuthorizationCatalog,
  updatePermissionPackage,
} from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { AuthorizationCatalogResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

const initialState: AdminPackageFormState = {
  name: '',
  description: '',
  currency: 'TRY',
  durationMonths: 12,
  basePrice: 0,
  isActive: true,
  items: [],
};

export default function AdminPackageEditPage() {
  const router = useRouter();
  const params = useParams<{ id: string }>();
  const systemKey = useAdminStore((s) => s.systemKey);
  const [catalog, setCatalog] = useState<AuthorizationCatalogResponse | null>(null);
  const [form, setForm] = useState<AdminPackageFormState>(initialState);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const packageId = params.id;

  const loadData = useCallback(async () => {
    if (!systemKey || !packageId) return;
    setLoading(true);
    setError('');
    try {
      const [nextCatalog, pkg] = await Promise.all([
        getSystemAuthorizationCatalog(systemKey),
        getPermissionPackage(systemKey, packageId),
      ]);
      setCatalog(nextCatalog);
      setForm({
        name: pkg.name,
        description: '',
        currency: pkg.currency,
        durationMonths: pkg.duration_months,
        basePrice: 0,
        isActive: pkg.is_active,
        items: pkg.items.map((item) => ({
          permission_key: item.permission_key,
          unit_price: item.unit_price,
          is_default_selected: item.is_default_selected,
        })),
      });
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Paket yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [systemKey, packageId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  async function handleSave() {
    if (!systemKey || !packageId) return;
    setSaving(true);
    setError('');
    try {
      await updatePermissionPackage(systemKey, packageId, {
        name: form.name.trim(),
        description: null,
        currency: form.currency,
        duration_months: form.durationMonths,
        base_price: 0,
        is_active: form.isActive,
        items: form.items,
      });
      router.push('/admin/packages');
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Paket güncellenemedi.'));
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <div className="flex items-center gap-3">
        <Link href="/admin/packages" className="inline-flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-white text-slate-600 shadow-sm hover:bg-slate-50">
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-text-muted">Lisans ve paketler</p>
          <h1 className="mt-1 text-2xl font-semibold text-text-heading">Paketi düzenle</h1>
        </div>
      </div>

      <Card className="rounded-[1.6rem] border border-primary/12 bg-gradient-to-br from-primary-soft/50 via-white to-violet-50/60">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-text-muted">Paket yönetimi</p>
          <h2 className="text-xl font-semibold text-text-heading">Mevcut lisans kapsamını güncelleyin</h2>
          <p className="max-w-3xl text-sm text-text-body">
            Paket kapsamındaki modülleri ve altındaki tutarları buradan yeniden düzenleyebilirsiniz.
          </p>
        </div>
      </Card>

      {error && <div className="rounded-lg border border-error/20 bg-error/8 px-4 py-3 text-sm text-error">{error}</div>}

      <Card className="rounded-[1.6rem]">
        {loading ? (
          <p className="text-sm text-text-muted">Yükleniyor...</p>
        ) : (
          <AdminPackageForm value={form} catalog={catalog} onChange={setForm} disabled={saving} />
        )}

        <div className="mt-8 flex justify-end gap-2 border-t border-border pt-6">
          <Link
            href="/admin/packages"
            className="inline-flex h-10 items-center justify-center rounded-xl border border-primary/15 bg-white/80 px-5 text-sm font-medium text-primary shadow-sm hover:border-primary/30 hover:bg-primary-soft/80"
          >
            Vazgec
          </Link>
          <Button onClick={handleSave} loading={saving} disabled={loading || !form.name.trim()}>
            Kaydet
          </Button>
        </div>
      </Card>
    </div>
  );
}
