'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useLicenseStatePoll } from '@/features/licenses/hooks/useLicenseStatePoll';
import { getCurrentLicenseState } from '@/features/licenses/services/licenseApi';
import type { LicenseActivationRequestResponse, LicenseCurrentStateResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

function formatCurrency(amount: number, currency = 'TRY') {
  return (
    amount.toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + ` ${currency}`
  );
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('tr-TR');
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString('tr-TR');
}

function requestStatusMeta(request: LicenseActivationRequestResponse) {
  if (request.status === 'approved') {
    return { label: 'Onaylandı', tone: 'bg-emerald-100 text-emerald-800' };
  }
  if (request.status === 'rejected') {
    return { label: 'Reddedildi', tone: 'bg-rose-100 text-rose-700' };
  }
  return {
    label: request.payment_method === 'card' ? 'Kart işlemi bekliyor' : 'Admin onayı bekliyor',
    tone: 'bg-amber-100 text-amber-800',
  };
}

export default function LicenseManagementHistoryPage() {
  const user = useAuthStore((s) => s.user);
  const loadCatalog = useAuthorizationStore((s) => s.loadCatalog);
  const [state, setState] = useState<LicenseCurrentStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError('');
    try {
      const data = await getCurrentLicenseState();
      setState(data);
    } catch (e) {
      if (!silent) {
        setError(getAxiosErrorMessage(e, 'Lisans geçmişi yüklenemedi.'));
      }
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  const refreshPage = useCallback(async () => {
    await Promise.all([load(), loadCatalog(true).catch(() => undefined)]);
  }, [load, loadCatalog]);

  useEffect(() => {
    if (!user?.is_primary_admin) return;
    void load();
  }, [user?.is_primary_admin, load]);

  useLicenseStatePoll(
    useCallback(() => {
      void load(true);
    }, [load]),
    Boolean(user?.is_primary_admin),
    8000,
  );

  const licenseHistory = useMemo(() => state?.payment_requests ?? [], [state?.payment_requests]);
  const lastApprovedLicense = useMemo(
    () => licenseHistory.find((request) => request.status === 'approved') ?? null,
    [licenseHistory],
  );
  const hasActiveLicense = Boolean(state?.company_license);
  const hasExpiredLicense = useMemo(() => {
    if (hasActiveLicense || !lastApprovedLicense) return false;
    return new Date(lastApprovedLicense.ends_at).getTime() < Date.now();
  }, [hasActiveLicense, lastApprovedLicense]);

  if (!user?.is_primary_admin) {
    return (
      <Card className="mx-auto max-w-lg rounded-[1.5rem] text-center">
        <p className="text-sm text-text-body">Bu alan yalnızca şirket yöneticisi içindir.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h1 className="text-lg font-semibold text-text-heading">Lisans geçmişi</h1>
          <p className="mt-1 text-sm text-text-muted">Lisans başlatma ve dönem talep kayıtları.</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refreshPage()} disabled={loading}>
          <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          Yenile
        </Button>
      </div>

      {error && <div className="rounded-xl border border-error/25 bg-error/8 px-4 py-3 text-sm text-error">{error}</div>}

      {hasExpiredLicense && lastApprovedLicense && (
        <Card className="rounded-[1.6rem] border border-amber-200 bg-amber-50/70">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-900">Süresi dolmuş dönem</p>
          <p className="mt-2 text-sm font-semibold text-text-heading">
            Son kayıtlı lisans dönemi {formatDate(lastApprovedLicense.ends_at)} tarihinde sona ermiş görünüyor.
          </p>
          <p className="mt-2 text-sm leading-relaxed text-text-body">
            Yenileme için{' '}
            <Link href="/dashboard/license/management" className="font-semibold text-primary hover:underline">
              Özet
            </Link>{' '}
            üzerinden uzatma veya paket değişikliği başlatabilirsiniz.
          </p>
        </Card>
      )}

      <Card className="rounded-[1.6rem]">
        <h2 className="text-lg font-semibold text-text-heading">Lisans başlatma ve dönem kayıtları</h2>
        <p className="mt-1 text-sm text-text-muted">
          Her satır bir talep kaydıdır; onaylandığında dönem tarihleri ve tutarlar burada saklanır. Ödeme satır detayları
          için <Link href="/dashboard/license/management/payments" className="font-semibold text-primary hover:underline">Ödeme geçmişi</Link> sekmesine geçin.
        </p>

        <div className="mt-6 max-h-[min(70vh,720px)] overflow-auto rounded-xl border border-slate-200">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="sticky top-0 z-[1] border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
              <tr>
                <th className="whitespace-nowrap px-3 py-2.5">Paket</th>
                <th className="whitespace-nowrap px-3 py-2.5">Durum</th>
                <th className="whitespace-nowrap px-3 py-2.5">Dönem</th>
                <th className="whitespace-nowrap px-3 py-2.5">Tutar</th>
                <th className="whitespace-nowrap px-3 py-2.5">Kullanıcı</th>
                <th className="whitespace-nowrap px-3 py-2.5">Ödeme</th>
                <th className="whitespace-nowrap px-3 py-2.5">Talep</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-text-body">
              {licenseHistory.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-3 py-8 text-center text-text-muted">
                    {hasActiveLicense
                      ? 'Geçmişe ait ayrı talep kaydı yok; özet bilgileri Lisans yönetimi özet sekmesindedir.'
                      : 'Henüz lisans geçmişi kaydı bulunmuyor.'}
                  </td>
                </tr>
              ) : (
                licenseHistory.map((request) => {
                  const meta = requestStatusMeta(request);
                  return (
                    <tr key={request.id} className="bg-white align-top hover:bg-slate-50/80">
                      <td className="px-3 py-3 font-medium text-text-heading">{request.package_name}</td>
                      <td className="px-3 py-3">
                        <span className={cn('inline-flex rounded-full px-2 py-0.5 text-xs font-semibold', meta.tone)}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-xs whitespace-nowrap">
                        {formatDate(request.starts_at)} – {formatDate(request.ends_at)}
                      </td>
                      <td className="px-3 py-3 tabular-nums">{formatCurrency(request.total_amount, request.currency)}</td>
                      <td className="px-3 py-3 tabular-nums">{request.seat_count}</td>
                      <td className="px-3 py-3 text-xs">
                        {request.payment_method === 'card' ? 'Kart' : 'Nakit / IBAN'}
                      </td>
                      <td className="px-3 py-3 text-xs text-text-muted whitespace-nowrap">
                        {formatDateTime(request.created_at)}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {licenseHistory.some((r) => r.admin_notes) && (
          <div className="mt-6 space-y-3 border-t border-slate-100 pt-6">
            <p className="text-sm font-semibold text-text-heading">Admin notları</p>
            {licenseHistory
              .filter((r) => r.admin_notes)
              .map((request) => (
                <div key={`note-${request.id}`} className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3 text-sm">
                  <p className="font-medium text-text-heading">{request.package_name}</p>
                  <p className="mt-1 text-text-body">{request.admin_notes}</p>
                </div>
              ))}
          </div>
        )}
      </Card>
    </div>
  );
}
