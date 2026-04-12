'use client';

import { useCallback, useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useLicenseStatePoll } from '@/features/licenses/hooks/useLicenseStatePoll';
import { describeLicenseActivationRequest } from '@/features/licenses/utils/licenseActivationRequestLabels';
import { getCurrentLicenseState } from '@/features/licenses/services/licenseApi';
import type { LicenseActivationRequestResponse, LicenseCurrentStateResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

function formatCurrency(amount: number, currency = 'TRY') {
  return amount.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + ` ${currency}`;
}

function requestStatusLabel(request: LicenseActivationRequestResponse) {
  if (request.status === 'approved') return 'Onaylandı';
  if (request.status === 'rejected') return 'Onaylanmadı (reddedildi)';
  return request.payment_method === 'card' ? 'Kart ödemesi işleniyor' : 'Admin onayı bekleniyor';
}

export default function LicenseManagementPaymentsPage() {
  const user = useAuthStore((s) => s.user);
  const loadCatalog = useAuthorizationStore((s) => s.loadCatalog);
  const [state, setState] = useState<LicenseCurrentStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }
    setError('');
    try {
      const data = await getCurrentLicenseState();
      setState(data);
    } catch (e) {
      if (!silent) {
        setError(getAxiosErrorMessage(e, 'Ödeme geçmişi yüklenemedi.'));
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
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
          <h1 className="text-lg font-semibold text-text-heading">Ödeme geçmişi</h1>
          <p className="mt-1 text-sm text-text-muted">Lisans başlatma ve yenileme taleplerinizin ödeme özeti.</p>
        </div>
        <Button type="button" variant="secondary" onClick={() => void refreshPage()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {error && <div className="rounded-xl border border-error/25 bg-error/8 px-4 py-3 text-sm text-error">{error}</div>}

      <Card className="rounded-[1.6rem]">
        <h2 className="text-lg font-semibold text-text-heading">Talepler</h2>
        <div className="mt-4 space-y-3">
          {(state?.payment_requests ?? []).length === 0 ? (
            <p className="text-sm text-text-muted">Henüz lisans başlatma talebi oluşturulmadı.</p>
          ) : (
            state?.payment_requests.map((request) => {
              const op = describeLicenseActivationRequest(request);
              return (
                <div key={request.id} className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
                  <div className="flex flex-col gap-3 md:flex-row md:items-start md:justify-between">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold text-primary">{op.title}</p>
                      <p className="mt-1 text-xs text-text-muted">{op.detail}</p>
                      <p className="mt-2 font-semibold text-text-heading">{request.package_name}</p>
                      <p className="mt-1 text-sm text-text-body">
                        {formatCurrency(request.total_amount, request.currency)} · {request.seat_count} kullanıcı
                      </p>
                      <p className="mt-1 text-xs text-text-muted">
                        {request.payment_method === 'card' ? 'Kredi kartı' : 'Nakit / IBAN'}
                      </p>
                      <p className="mt-1 text-xs font-medium text-text-heading">{op.periodLine}</p>
                    </div>
                    <div className="flex flex-col items-end gap-1 text-xs text-text-muted">
                      <span
                        className={
                          request.status === 'approved'
                            ? 'rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-800'
                            : request.status === 'rejected'
                              ? 'rounded-full bg-rose-100 px-2.5 py-0.5 font-semibold text-rose-800'
                              : 'rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-900'
                        }
                      >
                        {requestStatusLabel(request)}
                      </span>
                      <span>{new Date(request.created_at).toLocaleString('tr-TR')}</span>
                    </div>
                  </div>
                  {request.admin_notes && (
                    <p className="mt-3 text-sm text-text-body">
                      <span className="font-semibold text-text-heading">Not:</span> {request.admin_notes}
                    </p>
                  )}
                </div>
              );
            })
          )}
        </div>
      </Card>
    </div>
  );
}
