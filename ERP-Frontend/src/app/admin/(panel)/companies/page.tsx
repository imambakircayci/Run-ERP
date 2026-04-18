'use client';

import { useCallback, useEffect, useState } from 'react';
import { Building2, Power, RefreshCw, Sparkles } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { getTenants, updateTenantStatus } from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { TenantAdminListItem } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

export default function AdminCompaniesPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [rows, setRows] = useState<TenantAdminListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [actionId, setActionId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setError('');
    try {
      setRows(await getTenants(systemKey));
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Liste yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleActive(t: TenantAdminListItem) {
    if (!systemKey) return;
    setActionId(t.id);
    setError('');
    try {
      await updateTenantStatus(systemKey, t.id, { is_active: !t.is_active });
      await load();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Güncellenemedi.'));
    } finally {
      setActionId(null);
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-8">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Sparkles className="h-3.5 w-3.5" />
              Şirketler
            </span>
            <h1 className="text-2xl font-semibold tracking-tight">Tenant listesi</h1>
            <p className="max-w-xl text-sm text-white/90">Kayıtlı şirket (tenant) özetleri.</p>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="border-white/25 bg-white/90 text-primary hover:bg-white"
            onClick={() => void load()}
            disabled={loading}
          >
            <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
            Yenile
          </Button>
        </div>
      </div>

      {error ? <p className="text-sm text-error">{error}</p> : null}

      <Card className="overflow-hidden rounded-2xl border-slate-200/90">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-text-muted">
            <tr>
              <th className="px-4 py-3 font-medium">Şirket</th>
              <th className="px-4 py-3 font-medium">İletişim</th>
              <th className="px-4 py-3 font-medium">Kullanıcı</th>
              <th className="px-4 py-3 font-medium">Durum</th>
              <th className="px-4 py-3 w-32" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-text-muted">
                  Yükleniyor…
                </td>
              </tr>
            ) : rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-text-muted">
                  Kayıt yok.
                </td>
              </tr>
            ) : (
              rows.map((t) => (
                <tr key={t.id} className="border-t border-slate-100">
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-2 font-medium text-text-heading">
                      <Building2 className="h-4 w-4 text-primary shrink-0" />
                      {t.name}
                    </div>
                    <p className="text-xs text-text-muted">{t.slug}</p>
                  </td>
                  <td className="px-4 py-3 text-text-body">
                    {t.registration_contact_email ?? '—'}
                  </td>
                  <td className="px-4 py-3 tabular-nums">
                    {t.total_user_count ?? 0} <span className="text-text-muted">toplam</span>
                  </td>
                  <td className="px-4 py-3">{t.is_active ? 'Aktif' : 'Pasif'}</td>
                  <td className="px-4 py-3 text-right">
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 text-xs font-semibold text-primary hover:underline disabled:opacity-50"
                      onClick={() => void toggleActive(t)}
                      disabled={actionId === t.id}
                    >
                      <Power className="h-3.5 w-3.5" />
                      {t.is_active ? 'Pasifleştir' : 'Aktifleştir'}
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
