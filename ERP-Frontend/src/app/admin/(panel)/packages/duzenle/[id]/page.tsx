'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Layers, PencilLine, Sparkles } from 'lucide-react';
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
import { cn } from '@/utils/cn';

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
    <div className="relative mx-auto max-w-6xl">
      <div
        className="pointer-events-none absolute -left-4 right-0 top-0 -z-10 h-[420px] overflow-hidden rounded-[2rem] opacity-90 sm:left-0"
        aria-hidden
      >
        <div className="absolute -right-24 -top-32 h-80 w-80 rounded-full bg-gradient-to-br from-primary/25 to-sky-400/20 blur-3xl" />
        <div className="absolute -bottom-20 left-0 h-64 w-64 rounded-full bg-violet-400/15 blur-3xl" />
        <div className="absolute inset-0 bg-[linear-gradient(to_bottom,transparent_0%,rgb(245_247_250)_55%,transparent_100%)]" />
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[11px] font-semibold uppercase tracking-[0.22em] text-slate-500">Lisans ve paketler</p>
            <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-900">
              Düzenleme
            </span>
          </div>
          <h1 className="mt-1 text-2xl font-bold tracking-tight text-text-heading sm:text-3xl">Paketi düzenle</h1>
          <p className="mt-1 max-w-xl text-sm text-text-body">
            Kapsam ve bedelleri güncelleyin; kaydettiğinizde müşterilerinize sunulan paket bilgileri de yenilenir.
          </p>
        </div>
      </div>

      <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_auto] lg:items-stretch">
        <div className="relative overflow-hidden rounded-3xl border border-primary/15 bg-gradient-to-br from-white via-primary-soft/30 to-indigo-50/50 p-6 shadow-[0_20px_50px_-24px_rgba(27,108,242,0.35)] ring-1 ring-white/60 sm:p-7">
          <div className="pointer-events-none absolute -right-8 top-1/2 h-36 w-36 -translate-y-1/2 rounded-full bg-primary/10 blur-2xl" />
          <div className="relative flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
            <div className="max-w-2xl space-y-2">
              <div className="inline-flex items-center gap-2 rounded-full border border-white/80 bg-white/70 px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.14em] text-primary shadow-sm backdrop-blur-sm">
                <Sparkles className="h-3.5 w-3.5" aria-hidden />
                Paket yönetimi
              </div>
              <h2 className="text-xl font-bold tracking-tight text-text-heading sm:text-2xl">Lisans kapsamını güncelle</h2>
              <p className="text-sm leading-relaxed text-text-body">
                Hangi modüllerin pakete dahil olacağını, birim bedelleri ve varsayılan seçimleri bu ekrandan
                güncelleyebilirsiniz.
              </p>
            </div>
            <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-2xl bg-white/90 shadow-inner ring-1 ring-primary/10 sm:h-20 sm:w-20">
              <PencilLine className="h-8 w-8 text-primary sm:h-10 sm:w-10" aria-hidden />
            </div>
          </div>
        </div>

        <div className="hidden items-center justify-center rounded-3xl border border-slate-200/80 bg-white/80 p-5 shadow-sm ring-1 ring-slate-100 lg:flex lg:w-[200px]">
          <div className="text-center">
            <Layers className="mx-auto h-8 w-8 text-primary/80" />
            <p className="mt-2 text-[11px] font-medium uppercase tracking-wider text-text-muted">Canlı düzenleme</p>
            <p className="mt-0.5 text-xs text-text-body">Kayıt ile kaydedilir</p>
          </div>
        </div>
      </div>

      {error ? (
        <div
          className="mt-6 flex gap-3 rounded-2xl border border-error/25 bg-error/[0.07] px-4 py-3 text-sm text-error shadow-sm"
          role="alert"
        >
          <span className="mt-0.5 inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-error/15 text-xs font-bold">
            !
          </span>
          <span>{error}</span>
        </div>
      ) : null}

      <Card className="mt-6 overflow-hidden rounded-3xl border-slate-200/90 shadow-[0_24px_60px_-32px_rgba(15,23,42,0.18)] ring-1 ring-slate-100">
        {loading ? (
          <div className="space-y-6 p-1">
            <div className="grid gap-4 xl:grid-cols-[1.2fr_0.8fr]">
              <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/80 p-5">
                <div className="h-4 w-1/3 animate-pulse rounded-lg bg-slate-200/90" />
                <div className="h-10 animate-pulse rounded-xl bg-slate-200/70" />
                <div className="h-10 animate-pulse rounded-xl bg-slate-200/70" />
              </div>
              <div className="space-y-3 rounded-2xl border border-slate-100 bg-slate-50/80 p-5">
                <div className="h-4 w-1/2 animate-pulse rounded-lg bg-slate-200/90" />
                <div className="h-24 animate-pulse rounded-xl bg-slate-200/60" />
              </div>
            </div>
            <div className="h-40 animate-pulse rounded-2xl bg-slate-100/90" />
          </div>
        ) : (
          <AdminPackageForm value={form} catalog={catalog} onChange={setForm} disabled={saving} />
        )}

        <div
          className={cn(
            'mt-2 flex flex-col gap-3 border-t border-slate-200/90 bg-gradient-to-r from-slate-50/90 via-white to-primary-soft/20 px-5 py-4 sm:flex-row sm:items-center sm:justify-end sm:px-6 sm:py-5',
          )}
        >
          <Link
            href="/admin/packages"
            className="inline-flex h-11 items-center justify-center rounded-xl border border-slate-200/90 bg-white px-5 text-sm font-semibold text-text-heading shadow-sm transition hover:border-primary/25 hover:bg-slate-50"
          >
            Vazgeç
          </Link>
          <Button
            size="lg"
            onClick={handleSave}
            loading={saving}
            disabled={loading || !form.name.trim()}
            className="min-w-[140px] rounded-xl"
          >
            Değişiklikleri kaydet
          </Button>
        </div>
      </Card>
    </div>
  );
}
