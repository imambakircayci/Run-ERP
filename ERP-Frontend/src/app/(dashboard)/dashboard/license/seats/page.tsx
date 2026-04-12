'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, CreditCard, Landmark, RefreshCw, Trash2, Users } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useLicenseStatePoll } from '@/features/licenses/hooks/useLicenseStatePoll';
import {
  applySeatDecrease,
  getCurrentLicenseState,
  previewSeatChange,
  startSeatChange,
} from '@/features/licenses/services/licenseApi';
import { deleteUser, getUsers } from '@/features/users/services/userApi';
import type { LicenseCurrentStateResponse, SeatChangePreviewResponse, UserResponse } from '@/types';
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

export default function LicenseSeatsPage() {
  const user = useAuthStore((s) => s.user);
  const loadCatalog = useAuthorizationStore((s) => s.loadCatalog);
  const [state, setState] = useState<LicenseCurrentStateResponse | null>(null);
  const [tenantUsers, setTenantUsers] = useState<UserResponse[]>([]);
  const [loading, setLoading] = useState(true);
  /** Yalnızca kullanıcı yazar; sessiz yenileme (polling) bu alanı sıfırlamaz. */
  const [targetInput, setTargetInput] = useState('');
  const [preview, setPreview] = useState<SeatChangePreviewResponse | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [decreaseLoading, setDecreaseLoading] = useState(false);
  const [payLoading, setPayLoading] = useState<'card' | 'bank' | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<UserResponse | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);

  const load = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }
    setError('');
    try {
      const [data, users] = await Promise.all([getCurrentLicenseState(), getUsers()]);
      setState(data);
      setTenantUsers(users);
      /* Asla otomatik doldurma / polling ile hedef alanını eşitleme — kullanıcı yazar. */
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

  const refreshAll = useCallback(async () => {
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
  const currentSeats = state?.company_license?.seat_count ?? 0;
  const usedUsers = state?.used_seat_count ?? state?.company_license?.used_seat_count ?? 0;

  const assignableUsers = useMemo(() => tenantUsers.filter((u) => !u.is_primary_admin), [tenantUsers]);

  const targetParsed = useMemo(() => {
    const n = parseInt(String(targetInput).replace(/\s/g, ''), 10);
    return Number.isFinite(n) && n >= 1 ? n : null;
  }, [targetInput]);

  /** Toplam kullanıcı kaydı (şirket yöneticisi dahil) hedeften büyükse azaltılamaz; önce silme gerekir. */
  const mustRemoveUsersFirst = useMemo(() => {
    if (targetParsed === null || currentSeats <= 0) return false;
    if (targetParsed >= currentSeats) return false;
    return usedUsers > targetParsed;
  }, [targetParsed, currentSeats, usedUsers]);

  async function handlePreview() {
    setPreview(null);
    setPreviewLoading(true);
    setError('');
    setSuccess('');
    if (targetParsed === null) {
      setError('Geçerli bir hedef kullanıcı miktarı girin (en az 1).');
      setPreviewLoading(false);
      return;
    }
    if (targetParsed === currentSeats) {
      setError('Hedef, mevcut kullanıcı miktarı ile aynı; değişiklik yok.');
      setPreviewLoading(false);
      return;
    }
    if (mustRemoveUsersFirst) {
      setError(
        `Şu an ${usedUsers} kullanıcı kaydı var; hedef ${targetParsed} olamaz. Aşağıdan yönetici dışı kullanıcıları silin, ardından tekrar Hesapla deyin.`,
      );
      setPreviewLoading(false);
      return;
    }
    try {
      const p = await previewSeatChange(targetParsed);
      setPreview(p);
    } catch (e) {
      setPreview(null);
      setError(getAxiosErrorMessage(e, 'Önizleme alınamadı.'));
    } finally {
      setPreviewLoading(false);
    }
  }

  async function handleDecrease() {
    if (!preview || preview.kind !== 'decrease') return;
    setDecreaseLoading(true);
    setError('');
    setSuccess('');
    try {
      const summary = await applySeatDecrease(preview.target_seat_count);
      setSuccess('Kullanıcı miktarı güncellendi.');
      setPreview(null);
      setTargetInput(String(summary.seat_count));
      await refreshAll();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Kullanıcı miktarı azaltılamadı.'));
    } finally {
      setDecreaseLoading(false);
    }
  }

  async function handleIncrease(method: 'card' | 'bank') {
    if (!preview || preview.kind !== 'increase') return;
    setPayLoading(method);
    setError('');
    setSuccess('');
    try {
      const result = await startSeatChange({
        target_seat_count: preview.target_seat_count,
        payment_method: method,
      });
      setSuccess(
        method === 'card'
          ? 'Ödeme alındı; kullanıcı hakkınız güncellendi.'
          : 'Ödeme talebiniz kaydedildi. Onay sonrası hak güncellenecek.',
      );
      setPreview(null);
      setTargetInput(String(result.seat_count));
      setState((prev) =>
        prev
          ? {
              ...prev,
              payment_requests: [result, ...prev.payment_requests.filter((item) => item.id !== result.id)],
            }
          : prev,
      );
      await refreshAll();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Kullanıcı miktarı artışı başlatılamadı.'));
    } finally {
      setPayLoading(null);
    }
  }

  async function confirmDeleteUser() {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    setError('');
    try {
      await deleteUser(deleteTarget.id);
      setDeleteTarget(null);
      setSuccess('Kullanıcı silindi; gerekirse tekrar Hesapla deyin.');
      setPreview(null);
      await refreshAll();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Kullanıcı silinemedi.'));
    } finally {
      setDeleteLoading(false);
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
    <div className="mx-auto max-w-3xl space-y-8">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <Link
          href="/dashboard/license/management"
          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Lisans yönetimine dön
        </Link>
        <Button type="button" variant="secondary" size="sm" disabled={loading} onClick={() => void refreshAll()}>
          <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          Yenile
        </Button>
      </div>

      <div className="page-banner rounded-[1.9rem] p-8 text-white">
        <span className="inline-flex items-center gap-2 rounded-full border border-white/20 bg-white/10 px-3 py-1 text-xs font-medium text-white/90">
          <Users className="h-3.5 w-3.5" />
          Kullanıcı miktarı
        </span>
        <h1 className="mt-4 text-3xl font-semibold tracking-tight">Hakkı artır / azalt</h1>
        <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/85">
          Artışta, kalan lisans süresine göre (gün bazında oran) mevcut sözleşme tutarınız üzerinden ek ücret hesaplanır.
          Azaltmada ücret alınmaz; toplam kullanıcı kaydı hedefinizi aşmamalıdır (yönetici dahil tüm kayıtlar sayılır). Gerekirse
          aşağıdan yönetici dışı kullanıcıları silin.
        </p>
      </div>

      {error && (
        <div className="rounded-xl border border-error/25 bg-error/8 px-4 py-3 text-sm text-error">{error}</div>
      )}
      {success && (
        <div className="rounded-xl border border-success/25 bg-success/8 px-4 py-3 text-sm text-success">{success}</div>
      )}

      <Card className="rounded-[1.75rem] p-6 sm:p-8">
        <h2 className="text-lg font-semibold text-text-heading">Özet</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-3">
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">Mevcut kullanıcı miktarı</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{loading ? '…' : currentSeats}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">Dolu (kullanıcı)</p>
            <p className="mt-1 text-2xl font-semibold tabular-nums">{loading ? '…' : usedUsers}</p>
          </div>
          <div className="rounded-2xl border border-slate-200 bg-slate-50/70 p-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-text-muted">Durum</p>
            <p className="mt-1 text-sm font-semibold text-text-heading">
              {!hasActiveLicense
                ? 'Aktif lisans yok'
                : hasPendingRequest
                  ? 'Bekleyen ödeme talebi var'
                  : 'İşlem yapılabilir'}
            </p>
          </div>
        </div>

        {!hasActiveLicense && !loading && (
          <p className="mt-6 text-sm text-text-body">Bu işlem için önce aktif bir lisansınız olmalıdır.</p>
        )}

        {hasActiveLicense && (
          <div className="mt-8 space-y-6">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
              <div className="min-w-0 flex-1">
                <label htmlFor="target-seats" className="mb-1.5 block text-sm font-medium text-text-heading">
                  Hedef toplam kullanıcı miktarı
                  <span className="ml-2 font-normal text-text-muted">
                    (mevcut: {loading ? '…' : currentSeats})
                  </span>
                </label>
                <Input
                  id="target-seats"
                  type="text"
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="Hedef sayıyı yazın"
                  value={targetInput}
                  onChange={(e) => setTargetInput(e.target.value)}
                  disabled={loading || hasPendingRequest}
                  className="tabular-nums"
                />
              </div>
              <Button
                type="button"
                className="shrink-0 sm:min-w-[140px]"
                loading={previewLoading}
                disabled={loading || hasPendingRequest}
                onClick={() => void handlePreview()}
              >
                Hesapla
              </Button>
            </div>

            {hasPendingRequest && (
              <p className="text-sm text-amber-800">
                Bekleyen bir ödeme onayı varken hak değişikliği yapılamaz.
              </p>
            )}

            {mustRemoveUsersFirst && !hasPendingRequest && (
              <Card className="rounded-[1.35rem] border border-amber-200 bg-amber-50/80">
                <p className="text-sm font-semibold text-text-heading">
                  Hedef {targetParsed ?? '—'} için önce kullanıcı kaydı azaltılmalı
                </p>
                <p className="mt-2 text-sm leading-relaxed text-text-body">
                  Sistemde toplam <strong className="text-text-heading">{usedUsers}</strong> kullanıcı kaydı var (şirket
                  yöneticisi dahil). Hedef, bu sayıdan küçük olamaz. Yönetici dışındaki kullanıcıları buradan silebilirsiniz;
                  silmeden azaltma önizlemesi yapılamaz.
                </p>
                <div className="mt-4 overflow-x-auto rounded-xl border border-slate-200 bg-white">
                  <table className="w-full min-w-[420px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50/90 text-xs uppercase tracking-wide text-text-muted">
                        <th className="px-3 py-2.5 font-semibold">Ad</th>
                        <th className="px-3 py-2.5 font-semibold">E-posta</th>
                        <th className="px-3 py-2.5 font-semibold">Durum</th>
                        <th className="px-3 py-2.5 text-right font-semibold">İşlem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {assignableUsers.length === 0 ? (
                        <tr>
                          <td colSpan={4} className="px-3 py-4 text-text-muted">
                            Yönetici dışında kullanıcı yok; kotayı düşürmek için başka hesap bulunmuyor.
                          </td>
                        </tr>
                      ) : (
                        assignableUsers.map((u) => (
                          <tr key={u.id} className="border-b border-slate-100 last:border-0">
                            <td className="px-3 py-2.5 font-medium text-text-heading">{u.full_name}</td>
                            <td className="px-3 py-2.5 text-text-body">{u.email}</td>
                            <td className="px-3 py-2.5">
                              <span
                                className={cn(
                                  'rounded-full px-2 py-0.5 text-xs font-semibold',
                                  u.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700',
                                )}
                              >
                                {u.is_active ? 'Aktif' : 'Pasif'}
                              </span>
                            </td>
                            <td className="px-3 py-2.5 text-right">
                              <Button
                                type="button"
                                size="sm"
                                variant="ghost"
                                className="text-error hover:bg-error/10"
                                onClick={() => setDeleteTarget(u)}
                              >
                                <Trash2 className="mr-1 h-4 w-4" />
                                Sil
                              </Button>
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
                <Link
                  href="/dashboard/license/users/permissions"
                  className="mt-4 inline-flex text-sm font-semibold text-primary hover:underline"
                >
                  Gelişmiş kullanıcı ve yetki yönetimi →
                </Link>
              </Card>
            )}

            {preview && (
              <div className="rounded-[1.35rem] border border-primary/15 bg-primary-soft/40 p-5">
                <p className="text-sm font-semibold text-text-heading">
                  {preview.kind === 'increase' && 'Kullanıcı miktarı artışı'}
                  {preview.kind === 'decrease' && 'Kullanıcı miktarı azaltma'}
                  {preview.kind === 'unchanged' && 'Değişiklik yok'}
                </p>
                <p className="mt-2 text-sm text-text-body">
                  {preview.current_seat_count} → {preview.target_seat_count} kullanıcı miktarı
                  {preview.delta_seats !== 0 && (
                    <span className="tabular-nums">
                      {' '}
                      ({preview.delta_seats > 0 ? '+' : ''}
                      {preview.delta_seats})
                    </span>
                  )}
                </p>
                {preview.kind === 'increase' && (
                  <>
                    <p className="mt-3 text-sm text-text-body">
                      Kalan süre oranı (gün bazında): {(preview.remaining_period_ratio * 100).toFixed(1)}% — tahmini ek ücret
                      (mevcut lisans tutarınıza göre):{' '}
                      <span className="font-semibold text-text-heading">
                        {formatCurrency(preview.additional_amount, preview.currency)}
                      </span>
                    </p>
                    <div className="mt-4 flex flex-col gap-3 sm:flex-row">
                      <Button
                        type="button"
                        className="flex-1 justify-center"
                        loading={payLoading === 'card'}
                        disabled={hasPendingRequest || decreaseLoading}
                        onClick={() => void handleIncrease('card')}
                      >
                        <CreditCard className="h-4 w-4" />
                        Kart ile öde
                      </Button>
                      <Button
                        type="button"
                        variant="secondary"
                        className="flex-1 justify-center"
                        loading={payLoading === 'bank'}
                        disabled={hasPendingRequest || decreaseLoading}
                        onClick={() => void handleIncrease('bank')}
                      >
                        <Landmark className="h-4 w-4" />
                        Nakit / IBAN talebi
                      </Button>
                    </div>
                  </>
                )}
                {preview.kind === 'decrease' && (
                  <Button
                    type="button"
                    className="mt-4 w-full justify-center sm:w-auto"
                    variant="secondary"
                    loading={decreaseLoading}
                    disabled={hasPendingRequest || payLoading !== null}
                    onClick={() => void handleDecrease()}
                  >
                    Kullanıcı miktarını azalt (ücretsiz)
                  </Button>
                )}
              </div>
            )}
          </div>
        )}
      </Card>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Kullanıcı silinsin mi?"
        description={
          deleteTarget
            ? `${deleteTarget.full_name} (${deleteTarget.email}) kalıcı olarak kaldırılır. Kotayı azaltmak için yeterli silme yaptıktan sonra Hesapla ile devam edin.`
            : ''
        }
        confirmLabel="Sil"
        tone="danger"
        loading={deleteLoading}
        onClose={() => setDeleteTarget(null)}
        onConfirm={() => void confirmDeleteUser()}
      />
    </div>
  );
}
