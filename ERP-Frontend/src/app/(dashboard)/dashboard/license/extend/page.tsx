'use client';

import Link from 'next/link';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft, CreditCard, Landmark, Loader2, RefreshCw } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { getRegistrationPackages, previewRegistrationPackage } from '@/features/auth/services/authApi';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useLicenseStatePoll } from '@/features/licenses/hooks/useLicenseStatePoll';
import {
  getCurrentLicenseState,
  previewLicenseRenewal,
  startLicenseRenewal,
} from '@/features/licenses/services/licenseApi';
import type {
  LicenseCurrentStateResponse,
  LicenseRenewalMode,
  LicenseRenewalPreviewResponse,
  PackageBundleSelectionInput,
  PackageQuoteResponse,
  PermissionPackageDto,
} from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

function formatTry(n: number) {
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' TRY';
}

/** Lisans satırlarıyla ve paket kartlarıyla aynı grup adını eşleştirmek için (paketten bağımsız). */
function normalizeAddonGroupName(g: string): string {
  return g.trim().toLowerCase();
}

function LicenseExtendPageInner() {
  const searchParams = useSearchParams();
  const setupParam = searchParams.get('setup');
  const user = useAuthStore((s) => s.user);
  const [mode, setMode] = useState<LicenseRenewalMode>('current_license');
  const [licenseState, setLicenseState] = useState<LicenseCurrentStateResponse | null>(null);
  const [entitlementSeats, setEntitlementSeats] = useState<number | null>(null);
  const [packages, setPackages] = useState<PermissionPackageDto[]>([]);
  const [selectedGroups, setSelectedGroups] = useState<Record<string, string[]>>({});
  const [localQuote, setLocalQuote] = useState<PackageQuoteResponse | null>(null);
  const [serverPreview, setServerPreview] = useState<LicenseRenewalPreviewResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [payLoading, setPayLoading] = useState<'card' | 'bank' | null>(null);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [usedUsers, setUsedUsers] = useState(0);

  const bundleSelections = useMemo<PackageBundleSelectionInput[]>(() => {
    return Object.entries(selectedGroups)
      .filter(([, g]) => g.length > 0)
      .map(([packageId, selected_groups]) => ({ package_id: packageId, selected_groups }))
      .sort((a, b) => a.package_id.localeCompare(b.package_id));
  }, [selectedGroups]);

  /** Hangi paketten gelirse gelsin, lisansta zaten olan modül grup adları (ürün ekle ekranında chip gösterilmez). */
  const ownedGroupNames = useMemo(() => {
    const s = new Set<string>();
    for (const it of licenseState?.company_license?.selected_items ?? []) {
      const g = normalizeAddonGroupName(it.group ?? '');
      if (g) s.add(g);
    }
    return s;
  }, [licenseState?.company_license?.selected_items]);

  /** Yalnızca henüz lisansta olmayan modüller — katalog fiyat önizlemesi. */
  const addonBundleSelections = useMemo<PackageBundleSelectionInput[]>(() => {
    return Object.entries(selectedGroups)
      .map(([packageId, groups]) => ({
        packageId,
        groups: groups.filter((g) => !ownedGroupNames.has(normalizeAddonGroupName(g))),
      }))
      .filter((x) => x.groups.length > 0)
      .map(({ packageId, groups }) => ({ package_id: packageId, selected_groups: groups }))
      .sort((a, b) => a.package_id.localeCompare(b.package_id));
  }, [selectedGroups, ownedGroupNames]);

  useEffect(() => {
    if (ownedGroupNames.size === 0) return;
    setSelectedGroups((prev) => {
      let changed = false;
      const next: Record<string, string[]> = { ...prev };
      for (const [packageId, groups] of Object.entries(prev)) {
        const filtered = groups.filter((g) => !ownedGroupNames.has(normalizeAddonGroupName(g)));
        if (filtered.length !== groups.length) changed = true;
        if (filtered.length === 0) delete next[packageId];
        else next[packageId] = filtered;
      }
      return changed ? next : prev;
    });
  }, [ownedGroupNames]);

  const selectedGroupOwners = useMemo(() => {
    const owners = new Map<string, string>();
    for (const [packageId, groups] of Object.entries(selectedGroups)) {
      for (const group of groups) {
        if (!owners.has(group)) owners.set(group, packageId);
      }
    }
    return owners;
  }, [selectedGroups]);

  const loadBase = useCallback(async (silent = false) => {
    if (!silent) {
      setLoading(true);
    }
    setError('');
    try {
      const [pkgs, state] = await Promise.all([getRegistrationPackages(), getCurrentLicenseState()]);
      setPackages(pkgs);
      setLicenseState(state);
      setUsedUsers(state.used_seat_count ?? 0);
      const seats = state.company_license?.seat_count;
      setEntitlementSeats(typeof seats === 'number' && seats >= 1 ? seats : null);
      if (!state.company_license) {
        setError('Aktif lisans yok; uzatma yalnızca aktif lisans için geçerlidir.');
      }
    } catch (e) {
      if (!silent) {
        setError(getAxiosErrorMessage(e, 'Veriler yüklenemedi.'));
      }
    } finally {
      if (!silent) {
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!user?.is_primary_admin) return;
    void loadBase();
  }, [user?.is_primary_admin, loadBase]);

  useLicenseStatePoll(
    useCallback(() => {
      void loadBase(true);
    }, [loadBase]),
    Boolean(user?.is_primary_admin),
    8000,
  );

  useEffect(() => {
    if (setupParam === 'same') {
      setMode('current_license');
    } else if (setupParam === 'packages') {
      setMode('addon_catalog');
    }
  }, [setupParam]);

  useEffect(() => {
    if (mode !== 'addon_catalog' || !addonBundleSelections.length) {
      setLocalQuote(null);
      return;
    }
    let active = true;
    setQuoteLoading(true);
    void previewRegistrationPackage({ selections: addonBundleSelections })
      .then((q) => {
        if (active) setLocalQuote(q);
      })
      .catch(() => {
        if (active) setLocalQuote(null);
      })
      .finally(() => {
        if (active) setQuoteLoading(false);
      });
    return () => {
      active = false;
    };
  }, [mode, addonBundleSelections]);

  function toggleGroup(packageId: string, groupName: string, checked: boolean) {
    const locked = selectedGroupOwners.get(groupName);
    if (checked && locked && locked !== packageId) {
      setError(`"${groupName}" modülü başka bir pakette seçili.`);
      return;
    }
    setError('');
    setSelectedGroups((prev) => {
      const cur = prev[packageId] ?? [];
      const nextList = checked ? [...cur, groupName] : cur.filter((x) => x !== groupName);
      const next = { ...prev };
      if (nextList.length === 0) delete next[packageId];
      else next[packageId] = nextList;
      return next;
    });
  }

  async function runServerPreview() {
    setError('');
    setSuccess('');
    setServerPreview(null);
    const seats = entitlementSeats;
    if (seats == null || seats < 1) {
      setError('Aktif lisans ve kullanıcı hakkı bulunamadı; sayfayı yenileyin veya lisans yönetimini kontrol edin.');
      return;
    }
    if (mode === 'addon_catalog' && bundleSelections.length === 0) {
      setError('En az bir modül seçin.');
      return;
    }
    if (mode === 'addon_catalog' && addonBundleSelections.length === 0) {
      setError('Seçilen modüller zaten lisansınızda; yalnızca henüz olmayan modülleri işaretleyin.');
      return;
    }

    setPreviewLoading(true);
    try {
      const payload =
        mode === 'addon_catalog'
          ? {
              mode: 'addon_catalog' as const,
              seat_count: seats,
              selections: { selections: bundleSelections },
            }
          : { mode: 'current_license' as const, seat_count: seats };
      const prev = await previewLicenseRenewal(payload);
      setServerPreview(prev);
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Önizleme alınamadı.'));
    } finally {
      setPreviewLoading(false);
    }
  }

  async function pay(method: 'card' | 'bank') {
    if (!serverPreview) {
      setError('Önce fiyatı hesaplayın.');
      return;
    }
    const seats = entitlementSeats;
    if (seats == null || seats < 1) {
      setError('Kullanıcı hakkı okunamadı.');
      return;
    }
    setPayLoading(method);
    setError('');
    setSuccess('');
    try {
      const body =
        mode === 'addon_catalog'
          ? {
              mode: 'addon_catalog' as const,
              seat_count: seats,
              selections: { selections: bundleSelections },
              payment_method: method,
            }
          : {
              mode: 'current_license' as const,
              seat_count: seats,
              payment_method: method,
            };
      await startLicenseRenewal(body);
      setSuccess(
        method === 'card'
          ? mode === 'addon_catalog'
            ? 'Ödemeniz tamamlandı; yeni modüller lisansınıza eklendi.'
            : 'Ödemeniz tamamlandı; lisans bilgileriniz güncellendi.'
          : mode === 'addon_catalog'
            ? 'Ödeme talebiniz alındı. Onay sonrası modüller eklenecektir.'
            : 'Ödeme talebiniz alındı. Onay sonrası lisansınız uzatılacaktır.',
      );
      await loadBase();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'İşlem tamamlanamadı.'));
    } finally {
      setPayLoading(null);
    }
  }

  if (!user?.is_primary_admin) {
    return (
      <Card className="mx-auto max-w-lg rounded-[1.5rem] text-center">
        <p className="text-sm text-text-body">Bu sayfaya yalnızca şirket yöneticisi erişebilir.</p>
      </Card>
    );
  }

  const setupLocked = setupParam === 'same' || setupParam === 'packages';

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          href="/dashboard/license/management"
          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Lisans özetine dön
        </Link>
        <Button type="button" variant="secondary" size="sm" onClick={() => void loadBase()} disabled={loading}>
          <RefreshCw className={cn('h-4 w-4', loading && 'animate-spin')} />
          Yenile
        </Button>
      </div>

      <div className="rounded-[1.85rem] bg-gradient-to-br from-primary to-primary-strong p-8 text-white shadow-lg">
        <h1 className="text-2xl font-semibold">
          {mode === 'addon_catalog' ? 'Lisansa ürün ekle' : 'Lisans süresini uzatma'}
        </h1>
        <p className="mt-2 max-w-2xl text-sm text-white/85">
          {mode === 'addon_catalog' ? (
            <>
              Admin paket kataloğundan <strong>henüz lisansınızda olmayan</strong> modülleri seçin. Tutar, mevcut
              kullanıcı hakkı sayınız ile çarpılır ve <strong>mevcut dönemde kalan süreye</strong> orantılı hesaplanır
              (kullanıcı miktarı artışındaki gibi).
            </>
          ) : (
            <>
              Bitiş tarihinize <strong>12 ay</strong> eklenir; mevcut modül kapsamınız korunur. Ödeme tercihinize göre
              işlem anında tamamlanır veya onay kuyruğuna alınır.
            </>
          )}
        </p>
        <p className="mt-3 text-xs text-white/75">
          Tutar, <strong>mevcut lisansınızdaki toplam kullanıcı hakkı</strong> üzerinden hesaplanır. Kullanıcı miktarını
          değiştirmek için{' '}
          <Link href="/dashboard/license/seats" className="font-semibold underline">
            Kullanıcı hakkı artır / azalt
          </Link>
          . Şu an <strong>{usedUsers}</strong> kullanıcı kaydı var
          {entitlementSeats != null ? (
            <>
              {' '}
              (toplam hak: <strong>{entitlementSeats}</strong>)
            </>
          ) : null}
          .
        </p>
      </div>

      {error && <div className="rounded-xl border border-error/30 bg-error/10 px-4 py-3 text-sm text-error">{error}</div>}
      {success && (
        <div className="rounded-xl border border-success/30 bg-success/10 px-4 py-3 text-sm text-success">{success}</div>
      )}

      <Card className="rounded-[1.5rem] space-y-6 p-6">
        {!setupLocked ? (
          <div>
            <p className="text-sm font-semibold text-text-heading">İşlem türü</p>
            <div className="mt-3 flex flex-col gap-2 sm:flex-row">
              <label
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-2xl border px-4 py-3 text-sm',
                  mode === 'addon_catalog' ? 'border-primary bg-primary-soft/40' : 'border-border',
                )}
              >
                <input
                  type="radio"
                  name="mode"
                  checked={mode === 'addon_catalog'}
                  onChange={() => {
                    setMode('addon_catalog');
                    setServerPreview(null);
                  }}
                />
                Lisansa ürün ekle
              </label>
              <label
                className={cn(
                  'flex cursor-pointer items-center gap-2 rounded-2xl border px-4 py-3 text-sm',
                  mode === 'current_license' ? 'border-primary bg-primary-soft/40' : 'border-border',
                )}
              >
                <input
                  type="radio"
                  name="mode"
                  checked={mode === 'current_license'}
                  onChange={() => {
                    setMode('current_license');
                    setServerPreview(null);
                  }}
                />
                Süreyi uzat (aynı modüller)
              </label>
            </div>
          </div>
        ) : (
          <p className="text-sm text-text-muted">
            {setupParam === 'packages'
              ? 'Lisansa ürün ekle: yalnızca lisansınızda olmayan modüller listelenir.'
              : 'Lisans uzat: mevcut kapsamla süre uzatılır.'}
          </p>
        )}

        {mode === 'addon_catalog' && (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-text-heading">Eklenebilecek modüller</p>
            {packages.map((pkg) => {
              const groups = Array.from(new Set(pkg.items.map((i) => i.group))).filter(
                (g) => !ownedGroupNames.has(normalizeAddonGroupName(g)),
              );
              if (groups.length === 0) {
                return (
                  <div key={pkg.id} className="rounded-2xl border border-border bg-slate-50/50 p-4 text-sm text-text-muted">
                    <p className="font-medium text-text-heading">{pkg.name}</p>
                    <p className="mt-1">Bu paketteki tüm modüller zaten lisansınızda.</p>
                  </div>
                );
              }
              return (
                <div key={pkg.id} className="rounded-2xl border border-border bg-slate-50/50 p-4">
                  <p className="font-medium text-text-heading">{pkg.name}</p>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {groups.map((g) => {
                      const checked = (selectedGroups[pkg.id] ?? []).includes(g);
                      return (
                        <label
                          key={`${pkg.id}-${g}`}
                          className={cn(
                            'cursor-pointer rounded-full border px-3 py-1.5 text-xs font-medium',
                            checked ? 'border-primary bg-primary-soft text-primary' : 'border-border bg-white',
                          )}
                        >
                          <input
                            type="checkbox"
                            className="sr-only"
                            checked={checked}
                            onChange={(e) => toggleGroup(pkg.id, g, e.target.checked)}
                          />
                          {g}
                        </label>
                      );
                    })}
                  </div>
                </div>
              );
            })}
            {quoteLoading && (
              <p className="flex items-center gap-2 text-xs text-text-muted">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                Katalog birim fiyatı hesaplanıyor…
              </p>
            )}
            {localQuote && !quoteLoading && (
              <div className="space-y-1 text-sm text-text-body">
                <p>
                  Seçilen yeni modüller için katalog toplamı (kullanıcı başı, tam dönem fiyatı):{' '}
                  <strong>{formatTry(localQuote.total_amount)}</strong>
                </p>
                {entitlementSeats != null && (
                  <p>
                    Aynı kapsam × <strong>{entitlementSeats}</strong> kullanıcı (kesin tutar için sunucu önizlemesi
                    gerekir; kalan süre oranı orada uygulanır).
                  </p>
                )}
              </div>
            )}
          </div>
        )}

        {entitlementSeats != null && (
          <p className="rounded-2xl border border-border bg-slate-50/80 px-4 py-3 text-sm text-text-body">
            Ödeme ve önizleme, lisansınızdaki{' '}
            <strong className="text-text-heading">{entitlementSeats}</strong> kullanıcı hakkı üzerinden hesaplanır.
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            variant="secondary"
            onClick={() => void runServerPreview()}
            loading={previewLoading}
            disabled={entitlementSeats == null || entitlementSeats < 1 || (mode === 'addon_catalog' && !bundleSelections.length)}
          >
            {mode === 'addon_catalog' ? 'Kalan süreye göre tutarı hesapla' : 'Fiyatı ve yeni bitişi hesapla'}
          </Button>
        </div>

        {serverPreview && (
          <div className="rounded-2xl border border-primary/20 bg-primary-soft/20 p-4 text-sm">
            <p className="font-semibold text-text-heading">Onay özeti</p>
            <ul className="mt-2 space-y-1 text-text-body">
              <li>
                Toplam tutar: <strong>{formatTry(serverPreview.total_amount)}</strong> ·{' '}
                <strong>{serverPreview.seat_count}</strong> kullanıcı hakkı
              </li>
              <li>
                Kullanıcı başı (önizleme): <strong>{formatTry(serverPreview.per_seat_amount)}</strong>
              </li>
              {mode === 'addon_catalog' && serverPreview.remaining_period_ratio != null && (
                <li>
                  Mevcut dönemde kalan süre oranı:{' '}
                  <strong>{(serverPreview.remaining_period_ratio * 100).toFixed(1)}%</strong> (tam dönem katalog
                  fiyatına uygulanır)
                </li>
              )}
              {mode === 'addon_catalog' ? (
                <li>
                  Lisans bitiş tarihi değişmez:{' '}
                  <strong>{new Date(serverPreview.new_ends_at).toLocaleString('tr-TR')}</strong>
                </li>
              ) : (
                <li>
                  Yeni bitiş (tahmini):{' '}
                  <strong>{new Date(serverPreview.new_ends_at).toLocaleString('tr-TR')}</strong>
                </li>
              )}
              <li>Özet: {serverPreview.package_name_snapshot}</li>
            </ul>
            <div className="mt-4 flex flex-wrap gap-2">
              <Button
                type="button"
                onClick={() => void pay('card')}
                loading={payLoading === 'card'}
                disabled={!!payLoading}
              >
                <CreditCard className="mr-2 h-4 w-4" />
                Kredi kartı
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => void pay('bank')}
                loading={payLoading === 'bank'}
                disabled={!!payLoading}
              >
                <Landmark className="mr-2 h-4 w-4" />
                Nakit / IBAN
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

export default function LicenseExtendPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl p-12 text-center text-sm text-text-muted">Yükleniyor…</div>
      }
    >
      <LicenseExtendPageInner />
    </Suspense>
  );
}
