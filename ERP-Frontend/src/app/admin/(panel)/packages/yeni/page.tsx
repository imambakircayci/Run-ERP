'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import AdminPackageForm, {
  type AdminPackageFormState,
} from '@/features/admin/components/AdminPackageForm';
import {
  createPermissionPackage,
  getSystemAuthorizationCatalog,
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

export default function AdminPackageCreatePage() {
  const router = useRouter();
  const systemKey = useAdminStore((s) => s.systemKey);
  const [catalog, setCatalog] = useState<AuthorizationCatalogResponse | null>(null);
  const [form, setForm] = useState<AdminPackageFormState>(initialState);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const loadCatalog = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setError('');
    try {
      setCatalog(await getSystemAuthorizationCatalog(systemKey));
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'İzin kataloğu yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void loadCatalog();
  }, [loadCatalog]);

  async function handleSave() {
    if (!systemKey) return;
    setSaving(true);
    setError('');
    try {
      await createPermissionPackage(systemKey, {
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
      setError(getAxiosErrorMessage(err, 'Paket kaydedilemedi.'));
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
          <h1 className="mt-1 text-2xl font-semibold text-text-heading">Yeni paket</h1>
        </div>
      </div>

      <Card className="rounded-[1.6rem] border border-primary/12 bg-gradient-to-br from-primary-soft/50 via-white to-violet-50/60">
        <div className="space-y-2">
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-text-muted">Paket tasarımı</p>
          <h2 className="text-xl font-semibold text-text-heading">Satışa uygun bir lisans paketi oluşturun</h2>
          <p className="max-w-3xl text-sm text-text-body">
            Burada modülleri paket kapsamında açıp, altındaki ekran ve işlemler için tutarları tanımlayabilirsiniz.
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
