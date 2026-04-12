'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  Building2,
  CreditCard,
  Landmark,
  RefreshCw,
  Sparkles,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import {
  getLicenseActivationRequests,
  reviewLicenseActivationRequest,
} from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { describeLicenseActivationRequest } from '@/features/licenses/utils/licenseActivationRequestLabels';
import type { CompanyLicenseActivationGroup, LicenseActivationRequestResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type ApprovalTab = 'pending' | 'approved' | 'rejected';

type Row = {
  tenantId: string;
  tenantName: string;
  request: LicenseActivationRequestResponse;
};

type ReviewState = {
  request: LicenseActivationRequestResponse;
  tenantName: string;
  status: 'approved' | 'rejected';
} | null;

function formatDateTime(value: string | null | undefined) {
  if (!value) return '—';
  return new Date(value).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function formatCurrency(amount: number, currency = 'TRY') {
  return (
    amount.toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }) + ` ${currency}`
  );
}

function requestStatusLabel(status: string) {
  if (status === 'approved') return 'Onaylandı';
  if (status === 'rejected') return 'Reddedildi';
  return 'Bekliyor';
}

function tabFromParam(raw: string | null): ApprovalTab {
  if (raw === 'approved' || raw === 'rejected' || raw === 'pending') {
    return raw;
  }
  return 'pending';
}

export default function LicensePaymentApprovalsPage() {
  const searchParams = useSearchParams();
  const systemKey = useAdminStore((s) => s.systemKey);
  const [groups, setGroups] = useState<CompanyLicenseActivationGroup[]>([]);
  const [loading, setLoading] = useState(true);
  const [listRefreshing, setListRefreshing] = useState(false);
  const [error, setError] = useState('');
  const [reviewState, setReviewState] = useState<ReviewState>(null);
  const [reviewLoading, setReviewLoading] = useState(false);

  const tab = tabFromParam(searchParams.get('tab'));
  const tenantFilter = searchParams.get('tenant')?.trim() || '';

  const fetchData = useCallback(async (opts?: { background?: boolean }) => {
    if (!systemKey) return;
    const background = opts?.background === true;
    if (background) setListRefreshing(true);
    else setLoading(true);
    setError('');
    try {
      const rows = await getLicenseActivationRequests(systemKey);
      setGroups(rows);
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Ödeme talepleri yüklenemedi.'));
    } finally {
      if (background) setListRefreshing(false);
      else setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  const rows: Row[] = useMemo(
    () =>
      groups.flatMap((g) =>
        g.requests.map((request) => ({
          tenantId: g.tenant_id,
          tenantName: g.tenant_name ?? g.tenant_id,
          request,
        })),
      ),
    [groups],
  );

  const filteredRows = useMemo(() => {
    let list = rows.filter((r) => r.request.status === tab);
    if (tenantFilter) {
      list = list.filter((r) => r.tenantId === tenantFilter);
    }
    return list.sort(
      (a, b) => new Date(b.request.created_at).getTime() - new Date(a.request.created_at).getTime(),
    );
  }, [rows, tab, tenantFilter]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of rows) {
      if (r.request.status === 'pending') pending += 1;
      else if (r.request.status === 'approved') approved += 1;
      else if (r.request.status === 'rejected') rejected += 1;
    }
    return { pending, approved, rejected };
  }, [rows]);

  async function handleReview() {
    if (!systemKey || !reviewState) return;
    setReviewLoading(true);
    setError('');
    try {
      await reviewLicenseActivationRequest(systemKey, reviewState.request.id, reviewState.status);
      setReviewState(null);
      await fetchData({ background: true });
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Ödeme talebi güncellenemedi.'));
    } finally {
      setReviewLoading(false);
    }
  }

  const tabHref = (next: ApprovalTab) => {
    const q = new URLSearchParams();
    q.set('tab', next);
    if (tenantFilter) q.set('tenant', tenantFilter);
    return `/admin/companies/approvals?${q.toString()}`;
  };

  return (
    <>
      <div className="max-w-7xl space-y-8">
        <div className="page-banner rounded-[1.75rem] p-6 text-white">
          <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
            <div className="space-y-2">
              <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
                <Sparkles className="h-3.5 w-3.5" />
                Lisans yönetimi
              </span>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">Ödeme onayı</h1>
                <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/92">
                  IBAN / nakit ile gelen lisans başlatma taleplerini burada onaylayın veya reddedin. Reddedilen talepler müşteri
                  tarafından yeniden gönderilebilir; onaylanmayan süreçte lisans başlamaz.
                </p>
              </div>
            </div>
            <Button variant="secondary" onClick={() => void fetchData({ background: true })} disabled={loading || listRefreshing}>
              <RefreshCw className={`h-4 w-4 ${loading || listRefreshing ? 'animate-spin' : ''}`} />
              Yenile
            </Button>
          </div>
        </div>

        {error && (
          <div className="flex items-start gap-3 rounded-lg border border-error/20 bg-error/8 px-4 py-3" role="alert">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-error" />
            <div>
              <p className="text-sm font-medium text-error">Hata</p>
              <p className="mt-0.5 text-xs text-error/80">{error}</p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          {(
            [
              { id: 'pending' as const, label: 'Bekleyen', count: counts.pending },
              { id: 'approved' as const, label: 'Onaylanan', count: counts.approved },
              { id: 'rejected' as const, label: 'Reddedilen', count: counts.rejected },
            ] as const
          ).map((item) => (
            <Link
              key={item.id}
              href={tabHref(item.id)}
              className={
                tab === item.id
                  ? 'rounded-full bg-primary px-4 py-2 text-sm font-semibold text-white shadow-[0_12px_26px_rgba(0,102,204,0.28)]'
                  : 'rounded-full border border-border bg-white px-4 py-2 text-sm font-medium text-text-body hover:bg-primary-soft'
              }
            >
              {item.label} ({item.count})
            </Link>
          ))}
        </div>

        {tenantFilter && (
          <p className="text-sm text-text-muted">
            Şirket filtresi aktif.{' '}
            <Link href={tabHref(tab)} className="font-semibold text-primary hover:underline">
              Filtreyi kaldır
            </Link>
          </p>
        )}

        <Card className="rounded-[1.6rem]">
          {loading && groups.length === 0 ? (
            <p className="py-8 text-center text-sm text-text-muted">Yükleniyor...</p>
          ) : filteredRows.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 px-4 py-8 text-center text-sm text-text-muted">
              Bu sekmede gösterilecek talep yok.
            </div>
          ) : (
            <div className="space-y-4">
              {filteredRows.map((row) => {
                const op = describeLicenseActivationRequest(row.request);
                return (
                <div
                  key={`${row.tenantId}-${row.request.id}`}
                  className="rounded-2xl border border-slate-200 bg-slate-50/60 p-4"
                >
                  <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
                    <div className="flex min-w-0 gap-3">
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
                        <Building2 className="h-5 w-5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2 gap-y-1">
                          <p className="font-semibold text-text-heading">{row.tenantName}</p>
                          <span className="shrink-0 rounded-full bg-slate-200/90 px-2.5 py-0.5 text-[11px] font-semibold text-slate-800">
                            {op.badge}
                          </span>
                        </div>
                        <p className="mt-1 text-sm font-semibold text-primary">{op.title}</p>
                        <p className="mt-1 text-sm leading-relaxed text-text-body">{op.detail}</p>
                        <p className="mt-2 text-sm font-medium text-text-heading">{row.request.package_name}</p>
                        <p className="mt-1 text-sm text-text-body">
                          {row.request.seat_count} kullanıcı · {formatCurrency(row.request.total_amount, row.request.currency)}
                        </p>
                        <p className="mt-2 rounded-xl border border-primary/15 bg-primary-soft/40 px-3 py-2 text-sm font-medium text-text-heading">
                          {op.periodLine}
                        </p>
                        <p className="mt-2 text-xs text-text-muted">
                          Ödeme: {row.request.payment_method === 'bank' ? 'Nakit / IBAN' : 'Kredi kartı'} · Talep:{' '}
                          {formatDateTime(row.request.created_at)}
                        </p>
                        {row.request.admin_notes && (
                          <p className="mt-2 text-sm text-text-body">
                            <span className="font-semibold text-text-heading">Not:</span> {row.request.admin_notes}
                          </p>
                        )}
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 lg:justify-end">
                      <span
                        className={cn(
                          'inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-semibold',
                          row.request.payment_method === 'bank'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-blue-100 text-blue-800',
                        )}
                      >
                        {row.request.payment_method === 'bank' ? (
                          <Landmark className="h-3.5 w-3.5" />
                        ) : (
                          <CreditCard className="h-3.5 w-3.5" />
                        )}
                        {row.request.payment_method === 'bank' ? 'Nakit / IBAN' : 'Kredi kartı'}
                      </span>
                      <span
                        className={cn(
                          'rounded-full px-3 py-1 text-xs font-semibold',
                          row.request.status === 'approved'
                            ? 'bg-emerald-100 text-emerald-800'
                            : row.request.status === 'rejected'
                              ? 'bg-rose-100 text-rose-800'
                              : 'bg-amber-100 text-amber-800',
                        )}
                      >
                        {requestStatusLabel(row.request.status)}
                      </span>
                      {row.request.status === 'pending' && (
                        <>
                          <Button
                            size="sm"
                            onClick={() =>
                              setReviewState({
                                request: row.request,
                                tenantName: row.tenantName,
                                status: 'approved',
                              })
                            }
                          >
                            Onayla
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() =>
                              setReviewState({
                                request: row.request,
                                tenantName: row.tenantName,
                                status: 'rejected',
                              })
                            }
                          >
                            Reddet
                          </Button>
                        </>
                      )}
                      <Link
                        href={`/admin/companies?tenant=${row.tenantId}&tab=payments`}
                        className="inline-flex h-9 items-center rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold text-primary shadow-sm hover:bg-slate-50"
                      >
                        Şirket kartı
                      </Link>
                    </div>
                  </div>
                </div>
              );
              })}
            </div>
          )}
        </Card>
      </div>

      <ConfirmDialog
        open={Boolean(reviewState)}
        title={reviewState?.status === 'approved' ? 'Ödeme onaylansın mı?' : 'Ödeme reddedilsin mi?'}
        description={
          reviewState
            ? reviewState.status === 'approved'
              ? (() => {
                  const op = describeLicenseActivationRequest(reviewState.request);
                  return `${op.title}. ${op.periodLine} Onay sonrası ${reviewState.tenantName} şirketi için lisans kaydı güncellenir.`;
                })()
              : 'Talep reddedilecek. Müşteri yöneticisi yeni bir ödeme talebi oluşturabilir; lisans ancak onay sonrası başlar.'
            : ''
        }
        confirmLabel={reviewState?.status === 'approved' ? 'Onayla' : 'Reddet'}
        tone={reviewState?.status === 'approved' ? 'primary' : 'danger'}
        loading={reviewLoading}
        onClose={() => setReviewState(null)}
        onConfirm={() => void handleReview()}
      />
    </>
  );
}
