'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  CalendarRange,
  CheckCircle2,
  Clock3,
  CreditCard,
  KeyRound,
  Landmark,
  Layers3,
  RefreshCw,
  Shield,
  Sparkles,
  Users,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { usePermissions } from '@/features/authorization/usePermissions';
import { useAuthStore } from '@/features/auth/store/authStore';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';
import { useLicenseStatePoll } from '@/features/licenses/hooks/useLicenseStatePoll';
import { getCurrentLicenseState, startCompanyLicense } from '@/features/licenses/services/licenseApi';
import type { LicenseCurrentStateResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

function formatCurrency(amount: number, currency = 'TRY') {
  return amount.toLocaleString('tr-TR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }) + ` ${currency}`;
}

function formatDate(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleDateString('tr-TR');
}

function formatDateTime(value?: string | null) {
  if (!value) return '—';
  return new Date(value).toLocaleString('tr-TR');
}

export default function LicenseManagementPage() {
  const user = useAuthStore((s) => s.user);
  const loadCatalog = useAuthorizationStore((s) => s.loadCatalog);
  const catalogRoutes = useAuthorizationStore((s) => s.catalog?.routes);
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const licenseShortcutCandidates = useMemo(
    () =>
      buildSectionShortcutCandidates(
        '/dashboard/license',
        catalogRoutes,
        hasAllPermissions,
        hasAnyPermission,
      ),
    [catalogRoutes, hasAllPermissions, hasAnyPermission],
  );
  const [state, setState] = useState<LicenseCurrentStateResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<'card' | 'bank' | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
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
        setError(getAxiosErrorMessage(e, 'Lisans bilgileri yüklenemedi.'));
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

  const latestRequest = useMemo(
    () => state?.payment_requests?.[0] ?? null,
    [state?.payment_requests],
  );
  const hasActiveLicense = Boolean(state?.company_license);
  const hasPendingRequest = latestRequest?.status === 'pending';
  const canStartLicense = !hasActiveLicense && !hasPendingRequest && !loading;
  const canExtendLicense = hasActiveLicense && !hasPendingRequest && !loading;

  const selectedPackages = useMemo(
    () => state?.company_license?.selected_packages ?? state?.registration_quote?.selected_packages ?? [],
    [state?.company_license?.selected_packages, state?.registration_quote?.selected_packages],
  );
  const groupedModules = useMemo(
    () => Array.from(new Set((state?.available_items ?? []).map((item) => item.group).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'tr')),
    [state?.available_items],
  );
  const licenseHistory = useMemo(() => state?.payment_requests ?? [], [state?.payment_requests]);
  const lastApprovedLicense = useMemo(
    () => licenseHistory.find((request) => request.status === 'approved') ?? null,
    [licenseHistory],
  );
  const hasExpiredLicense = useMemo(() => {
    if (hasActiveLicense || !lastApprovedLicense) return false;
    return new Date(lastApprovedLicense.ends_at).getTime() < Date.now();
  }, [hasActiveLicense, lastApprovedLicense]);

  async function handleStart(paymentMethod: 'card' | 'bank') {
    setActionLoading(paymentMethod);
    setError('');
    setSuccess('');
    try {
      const result = await startCompanyLicense({ payment_method: paymentMethod });
      setSuccess(
        paymentMethod === 'card'
          ? 'Ödemeniz alındı; lisansınız etkinleştirildi.'
          : 'Ödeme talebiniz kaydedildi. Onay sonrası lisansınız açılacaktır.',
      );
      setState((prev) =>
        prev
          ? {
              ...prev,
              payment_requests: [result, ...prev.payment_requests.filter((item) => item.id !== result.id)],
            }
          : prev,
      );
      await refreshPage();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Lisans başlatma işlemi tamamlanamadı.'));
    } finally {
      setActionLoading(null);
    }
  }

  if (!user?.is_primary_admin) {
    return (
      <Card className="mx-auto max-w-lg rounded-[1.5rem] text-center">
        <p className="text-sm text-text-body">Bu bölüme yalnızca şirket yöneticisi erişebilir.</p>
      </Card>
    );
  }

  return (
    <div className="space-y-8">
      <SectionShortcutGrid
        sectionKey="/dashboard/license"
        heading="Lisans bağlantıları"
        description="Lisans ve kullanıcı yönetimi ekranlarına hızlı erişim; sırayı ihtiyacınıza göre düzenleyin."
        candidates={licenseShortcutCandidates}
      />
      <div className="page-banner rounded-[1.9rem] p-8 text-white">
        <div className="relative z-10 flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-white/90">
              <KeyRound className="h-3.5 w-3.5" />
              Lisans yönetimi
            </span>
            <div className="space-y-2">
              <h1 className="text-3xl font-semibold tracking-tight">Şirket lisans merkezi</h1>
              <p className="max-w-3xl text-sm leading-relaxed text-white/85">
                Sözleşme dönemi ve paket kapsamınızın özeti; geçmiş ve ödemeler ilgili menülerden izlenir.
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              className="border-white/25 bg-white/15 text-white hover:bg-white/25"
              onClick={() => void refreshPage()}
              disabled={loading}
            >
              <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
              Yenile
            </Button>
            <Link
              href="/dashboard/license/users/create"
              className="inline-flex h-10 items-center justify-center rounded-xl border border-primary/15 bg-white/90 px-5 text-sm font-medium text-primary shadow-[0_10px_24px_rgba(8,31,72,0.08)] transition hover:bg-white"
            >
              <Users className="mr-2 h-4 w-4" />
              Kullanıcı yönetimi
            </Link>
          </div>
        </div>
      </div>

      {error && <div className="rounded-xl border border-error/25 bg-error/8 px-4 py-3 text-sm text-error">{error}</div>}
      {success && <div className="rounded-xl border border-success/25 bg-success/8 px-4 py-3 text-sm text-success">{success}</div>}

      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
        <Card className="rounded-[1.45rem]">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <Shield className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Lisans durumu</p>
              <p className="mt-1 text-xl font-semibold text-text-heading">
                {loading
                  ? '...'
                  : hasActiveLicense
                    ? 'Aktif'
                    : hasPendingRequest
                      ? 'Onay bekliyor'
                      : hasExpiredLicense
                        ? 'Süresi doldu'
                        : 'Başlatılmadı'}
              </p>
            </div>
          </div>
        </Card>

        <Card className="rounded-[1.45rem]">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
              <Users className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Toplam kullanıcı hakkı</p>
              <p className="mt-1 text-xl font-semibold text-text-heading">{loading ? '...' : state?.requested_user_count ?? 0}</p>
            </div>
          </div>
        </Card>

        <Card className="rounded-[1.45rem]">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-100 text-emerald-700">
              <CheckCircle2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Kalan hak</p>
              <p className="mt-1 text-xl font-semibold text-text-heading">{loading ? '...' : state?.remaining_seat_count ?? 0}</p>
            </div>
          </div>
        </Card>

        <Card className="rounded-[1.45rem]">
          <div className="flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-700">
              <Clock3 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Yıllık toplam tutar</p>
              <p className="mt-1 text-xl font-semibold text-text-heading">
                {loading ? '...' : formatCurrency(state?.estimated_total_amount ?? 0, state?.registration_quote?.currency)}
              </p>
            </div>
          </div>
        </Card>
      </div>

      <div className="grid gap-6 2xl:grid-cols-[1.3fr_0.9fr]">
        <Card className="rounded-[1.75rem]">
          <div className="border-b border-slate-200 pb-5">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0">
                <h2 className="text-xl font-semibold text-text-heading">Aktif lisans bilgileri</h2>
                <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-body">
                  Geçerli sözleşme dönemi, ödeme yöntemi ve kullanıcı miktarı kullanımınızın özeti.
                </p>
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                {state?.company_license && (
                  <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-800">
                    {state.company_license.payment_method === 'card' ? 'Kart ödemesi' : 'Nakit / IBAN'}
                  </span>
                )}
                {hasPendingRequest && (
                  <span className="rounded-full bg-amber-100 px-3 py-1.5 text-xs font-semibold text-amber-800">
                    Bekleyen talep var
                  </span>
                )}
              </div>
            </div>
          </div>

          {state?.company_license ? (
            <>
            <div className="mt-6 space-y-4">
              <div className="grid gap-4 lg:grid-cols-12 lg:items-stretch">
                <div className="flex min-w-0 flex-col justify-between rounded-[1.35rem] border border-primary/12 bg-gradient-to-br from-primary-soft/40 via-white to-slate-50 p-4 sm:p-5 lg:col-span-5">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-text-muted">Aktif dönem</p>
                      <p className="mt-2 break-words text-lg font-semibold leading-snug text-text-heading sm:text-xl">
                        {formatDate(state.company_license.starts_at)} – {formatDate(state.company_license.ends_at)}
                      </p>
                    </div>
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-primary shadow-sm">
                      <CalendarRange className="h-5 w-5" />
                    </div>
                  </div>
                </div>
                <div className="grid min-w-0 grid-cols-1 gap-3 min-[480px]:grid-cols-3 lg:col-span-7">
                  {(
                    [
                      { label: 'Kullanılan kullanıcı miktarı', value: state.company_license.used_seat_count },
                      { label: 'Kalan kullanıcı miktarı', value: state.company_license.remaining_seat_count },
                      { label: 'Toplam kullanıcı miktarı', value: state.company_license.seat_count },
                    ] as const
                  ).map((cell) => (
                    <div
                      key={cell.label}
                      className="flex min-w-0 flex-col justify-center rounded-[1.25rem] border border-slate-200 bg-slate-50/80 px-4 py-3 sm:py-4"
                    >
                      <p className="text-xs font-semibold leading-snug text-text-muted">{cell.label}</p>
                      <p className="mt-1 text-2xl font-semibold tabular-nums text-text-heading">{cell.value}</p>
                    </div>
                  ))}
                </div>
              </div>

              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Başlangıç tarihi</p>
                  <p className="mt-2 break-words text-base font-semibold text-text-heading">{formatDate(state.company_license.starts_at)}</p>
                </div>
                <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Bitiş tarihi</p>
                  <p className="mt-2 break-words text-base font-semibold text-text-heading">{formatDate(state.company_license.ends_at)}</p>
                </div>
                <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Ödeme yöntemi</p>
                  <p className="mt-2 break-words text-base font-semibold text-text-heading">
                    {state.company_license.payment_method === 'card' ? 'Kredi kartı' : 'Nakit / IBAN'}
                  </p>
                </div>
                <div className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Son hareket</p>
                  <p className="mt-2 break-words text-base font-semibold text-text-heading">{formatDateTime(latestRequest?.created_at)}</p>
                </div>
              </div>

              <p className="text-sm text-text-muted">
                Kullanıcı miktarını bu dönem içinde artırabilir veya kullanıcı sayınız uygunsa azaltabilirsiniz; değişiklikler{' '}
                <Link href="/dashboard/license/seats" className="font-semibold text-primary underline-offset-2 hover:underline">
                  kullanıcı hakkı
                </Link>{' '}
                sayfasından yapılır.
              </p>

              {hasActiveLicense && (
                <div className="flex flex-col gap-2 border-t border-slate-200 pt-5 sm:flex-row sm:flex-wrap">
                  <Link
                    href="/dashboard/license/seats"
                    className="inline-flex h-11 flex-1 items-center justify-center rounded-xl border border-primary/25 bg-white px-5 text-sm font-semibold text-primary shadow-sm transition hover:bg-primary-soft/80 min-[480px]:flex-none"
                  >
                    <Users className="mr-2 h-4 w-4 shrink-0" />
                    Kullanıcı hakkı artır / azalt
                  </Link>
                  {canExtendLicense && (
                    <>
                      <Link
                        href="/dashboard/license/extend?setup=packages"
                        className="inline-flex h-11 flex-1 items-center justify-center rounded-xl border border-primary/25 bg-white px-5 text-sm font-semibold text-primary shadow-sm transition hover:bg-primary-soft/80 min-[480px]:flex-none"
                      >
                        <Layers3 className="mr-2 h-4 w-4 shrink-0" />
                        Lisansa ürün ekle
                      </Link>
                      <Link
                        href="/dashboard/license/extend?setup=same"
                        className="inline-flex h-11 flex-1 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 px-5 text-sm font-semibold text-text-heading shadow-sm transition hover:border-primary/20 hover:bg-primary-soft/50 min-[480px]:flex-none"
                      >
                        <CalendarRange className="mr-2 h-4 w-4 shrink-0 text-primary" />
                        Lisans uzat
                      </Link>
                    </>
                  )}
                </div>
              )}
            </div>
            </>
          ) : (
            <div className="mt-6 rounded-[1.6rem] border border-dashed border-slate-200 bg-slate-50/70 p-6">
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div>
                  <p className="text-lg font-semibold text-text-heading">Aktif lisans henüz yok</p>
                  <p className="mt-2 max-w-2xl text-sm leading-relaxed text-text-body">
                    Ödeme işlemi tamamlandığında aktif dönem, kullanıcı hakkı dağılımı ve ödeme tipi burada otomatik olarak dolacaktır.
                  </p>
                </div>
                <div className="inline-flex items-center gap-2 rounded-full bg-white px-4 py-2 text-sm font-medium text-text-body shadow-sm">
                  <Sparkles className="h-4 w-4 text-primary" />
                  Lisans başlatma adımı bekleniyor
                </div>
              </div>
            </div>
          )}
        </Card>

        <Card className="rounded-[1.75rem]">
          <div className="flex items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-semibold text-text-heading">Lisansı başlat</h2>
              <p className="mt-2 text-sm leading-relaxed text-text-body">
                Ödeme toplamı, başvuruda seçilen paketlerin tutarı ile kullanıcı sayısının çarpımı üzerinden hesaplanır.
              </p>
            </div>
            <div className="rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
              {selectedPackages.length} paket
            </div>
          </div>

          <div className="mt-5 rounded-[1.4rem] border border-slate-200 bg-slate-50/70 p-5">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Toplam tutar</p>
                <p className="mt-2 text-2xl font-semibold text-text-heading">
                  {formatCurrency(state?.estimated_total_amount ?? 0, state?.registration_quote?.currency)}
                </p>
              </div>
              <div>
                <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Kullanıcı sayısı</p>
                <p className="mt-2 text-2xl font-semibold text-text-heading">{state?.requested_user_count ?? 0}</p>
              </div>
            </div>
            <p className="mt-4 text-sm text-text-body">
              {hasActiveLicense
                ? 'Lisansınız aktif durumda. İsterseniz kullanıcı yetkilendirmelerini yönetebilirsiniz.'
                : hasPendingRequest
                  ? 'Bekleyen bir lisans talebiniz var. Sonuçlanmadan yeni bir ödeme akışı başlatılamaz.'
                  : 'Aktivasyon için ödeme tipini seçin ve işlemi tamamlayın.'}
            </p>
          </div>

          <div className="mt-5 space-y-3">
            <div className="rounded-[1.35rem] border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-text-heading">Kredi kartı</p>
                  <p className="mt-1 text-sm text-text-body">Ödeme onaylandığında lisansınız hemen etkinleşir.</p>
                </div>
                <CreditCard className="mt-1 h-5 w-5 text-primary" />
              </div>
              <Button
                type="button"
                className="mt-4 w-full justify-center"
                disabled={!canStartLicense}
                loading={actionLoading === 'card'}
                onClick={() => void handleStart('card')}
              >
                <CreditCard className="h-4 w-4" />
                Kart ile başlat
              </Button>
            </div>

            <div className="rounded-[1.35rem] border border-slate-200 bg-slate-50/70 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-semibold text-text-heading">Nakit / IBAN</p>
                  <p className="mt-1 text-sm text-text-body">Talebiniz incelenir; onaylandığında lisansınız açılır.</p>
                </div>
                <Landmark className="mt-1 h-5 w-5 text-text-body" />
              </div>
              <Button
                type="button"
                variant="secondary"
                className="mt-4 w-full justify-center"
                disabled={!canStartLicense}
                loading={actionLoading === 'bank'}
                onClick={() => void handleStart('bank')}
              >
                <Landmark className="h-4 w-4" />
                Onay talebi gönder
              </Button>
            </div>
          </div>
        </Card>
      </div>

      <div className="mx-auto max-w-5xl">
        <Card className="rounded-[1.6rem]">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0 flex-1">
              <h2 className="text-xl font-semibold text-text-heading">Lisans kapsamı</h2>
              <p className="mt-2 text-sm text-text-body">Başvuru sırasında seçilen paketler ve modül grupları burada özetlenir.</p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-3 sm:justify-end">
              <Link
                href="/dashboard/license/management/history"
                className="inline-flex items-center justify-center rounded-xl border border-primary/20 bg-primary-soft/50 px-4 py-2 text-sm font-semibold text-primary transition hover:bg-primary-soft"
              >
                Lisans geçmişini aç
              </Link>
              <Layers3 className="h-5 w-5 text-primary" />
            </div>
          </div>

          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Seçilen paketler</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {selectedPackages.length === 0 ? (
                  <span className="text-sm text-text-muted">Paket bilgisi bulunamadı.</span>
                ) : (
                  selectedPackages.map((pkg) => (
                    <span
                      key={pkg.package_id}
                      className="max-w-full break-words rounded-full bg-primary-soft px-3 py-1.5 text-xs font-semibold text-primary"
                    >
                      {pkg.package_name}
                    </span>
                  ))
                )}
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">Modül grupları</p>
              <div className="mt-3 flex flex-wrap gap-2">
                {groupedModules.length === 0 ? (
                  <span className="text-sm text-text-muted">Modül bilgisi bulunamadı.</span>
                ) : (
                  groupedModules.map((group) => (
                    <span
                      key={group}
                      className="max-w-full break-words rounded-full border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-text-body"
                    >
                      {group}
                    </span>
                  ))
                )}
              </div>
            </div>
          </div>
        </Card>
      </div>
    </div>
  );
}
