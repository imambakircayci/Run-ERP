'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Check,
  CheckCircle,
  Crown,
  Lock,
  Send,
  ShieldCheck,
  Sparkles,
  X,
} from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import {
  getRegistrationPackages,
  previewRegistrationPackage,
  registerCompany,
} from '@/features/auth/services/authApi';
import type { AxiosError } from 'axios';
import type {
  APIResponse,
  PackageBundleSelectionInput,
  PackageQuoteResponse,
  PermissionPackageDto,
} from '@/types';

interface FieldErrors {
  companyName?: string;
  contactName?: string;
  contactEmail?: string;
  requestedUserCount?: string;
}

export default function RegisterPage() {
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [requestedUserCount, setRequestedUserCount] = useState('1');
  const [loading, setLoading] = useState(false);
  const [packages, setPackages] = useState<PermissionPackageDto[]>([]);
  const [selectedGroups, setSelectedGroups] = useState<Record<string, string[]>>({});
  const [quote, setQuote] = useState<PackageQuoteResponse | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [packagePickerOpen, setPackagePickerOpen] = useState(false);
  const [activePickerPackageId, setActivePickerPackageId] = useState<string | null>(null);

  /** API / fiyat: modülü seçilen her paket (Seç'e basılmadan da seçim geçerli olmalı) */
  const bundleSelections = useMemo<PackageBundleSelectionInput[]>(() => {
    return Object.entries(selectedGroups)
      .filter(([, groups]) => groups.length > 0)
      .map(([packageId, selected_groups]) => ({ package_id: packageId, selected_groups }))
      .sort((a, b) => a.package_id.localeCompare(b.package_id));
  }, [selectedGroups]);

  const packagesWithModulesCount = useMemo(
    () => Object.entries(selectedGroups).filter(([, g]) => g.length > 0).length,
    [selectedGroups],
  );

  const packageGroups = useMemo(
    () =>
      packages.map((pkg) => ({
        ...pkg,
        groups: Array.from(new Set(pkg.items.map((item) => item.group))),
      })),
    [packages],
  );

  const selectedGroupOwners = useMemo(() => {
    const owners = new Map<string, string>();
    for (const [packageId, groups] of Object.entries(selectedGroups)) {
      for (const group of groups) {
        if (!owners.has(group)) {
          owners.set(group, packageId);
        }
      }
    }
    return owners;
  }, [selectedGroups]);

  /** Sadece kullanıcı soldan bir pakete tıklayınca (veya Seç ile odaklanınca) dolu; modal açılışta boş kalır. */
  const pickerFocusedPackage =
    activePickerPackageId != null
      ? packageGroups.find((pkg) => pkg.id === activePickerPackageId) ?? null
      : null;

  useEffect(() => {
    let active = true;
    void getRegistrationPackages()
      .then((rows) => {
        if (!active) return;
        setPackages(rows);
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    if (!bundleSelections.length || !bundleSelections.some((selection) => selection.selected_groups.length > 0)) {
      setQuote(null);
      return;
    }
    let active = true;
    setQuoteLoading(true);
    void previewRegistrationPackage({ selections: bundleSelections })
      .then((nextQuote) => {
        if (active) {
          setQuote(nextQuote);
        }
      })
      .catch(() => {
        if (active) {
          setQuote(null);
        }
      })
      .finally(() => {
        if (active) {
          setQuoteLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [bundleSelections]);

  useEffect(() => {
    if (!packagePickerOpen) {
      return undefined;
    }
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [packagePickerOpen]);

  function openPackagePicker() {
    setActivePickerPackageId(null);
    setPackagePickerOpen(true);
  }

  function closePackagePicker() {
    setPackagePickerOpen(false);
  }

  function getPackageDefaultGroups(pkg: PermissionPackageDto) {
    return Array.from(
      new Set(
        pkg.items
          .filter((item) => item.is_default_selected)
          .map((item) => item.group),
      ),
    );
  }

  function focusPackage(packageId: string) {
    setActivePickerPackageId(packageId);
    const pkg = packageGroups.find((item) => item.id === packageId);
    if (!pkg) return;
    const defaultGroups = getPackageDefaultGroups(pkg).filter((groupName) => !isGroupLocked(packageId, groupName));
    if (defaultGroups.length === 0) return;
    setSelectedGroups((prev) => {
      if ((prev[packageId] ?? []).length > 0) {
        return prev;
      }
      return {
        ...prev,
        [packageId]: defaultGroups,
      };
    });
  }

  function toggleGroup(packageId: string, groupName: string, checked: boolean) {
    const lockedByPackageId = selectedGroupOwners.get(groupName);
    if (checked && lockedByPackageId && lockedByPackageId !== packageId) {
      setError(`"${groupName}" modülü başka bir pakette seçili olduğu için tekrar seçilemez.`);
      return;
    }
    setError('');
    setSelectedGroups((prev) => {
      const current = prev[packageId] ?? [];
      const nextList = checked
        ? [...current, groupName]
        : current.filter((item) => item !== groupName);
      const next: Record<string, string[]> = { ...prev };
      if (nextList.length === 0) {
        delete next[packageId];
      } else {
        next[packageId] = nextList;
      }
      return next;
    });
  }

  function getGroupTotal(pkg: PermissionPackageDto, groupName: string) {
    return pkg.items
      .filter((item) => item.group === groupName)
      .reduce((sum, item) => sum + Number(item.unit_price || 0), 0);
  }

  function isGroupLocked(packageId: string, groupName: string) {
    const owner = selectedGroupOwners.get(groupName);
    return Boolean(owner && owner !== packageId);
  }

  function validate(): boolean {
    const errors: FieldErrors = {};

    if (!companyName.trim() || companyName.trim().length < 2) {
      errors.companyName = 'Şirket adı en az 2 karakter olmalı.';
    }
    if (!contactName.trim() || contactName.trim().length < 2) {
      errors.contactName = 'Ad Soyad en az 2 karakter olmalı.';
    }
    if (!contactEmail.trim()) {
      errors.contactEmail = 'E-posta adresi zorunludur.';
    }
    const parsedUserCount = Number(requestedUserCount);
    if (!Number.isInteger(parsedUserCount) || parsedUserCount < 1) {
      errors.requestedUserCount = 'Kullanıcı sayısı en az 1 olmalı.';
    }
    if (!bundleSelections.length) {
      setError('Lütfen en az bir paket ve modül seçin.');
      return false;
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!validate()) return;

    setLoading(true);
    try {
      await registerCompany({
        company_name: companyName.trim(),
        contact_name: contactName.trim(),
        contact_email: contactEmail.trim(),
        contact_phone: contactPhone.trim() || undefined,
        requested_user_count: Number(requestedUserCount),
        package_selection: { selections: bundleSelections },
      });
      setSubmitted(true);
    } catch (err) {
      const axiosErr = err as AxiosError<APIResponse>;
      const msg = axiosErr.response?.data?.message;
      setError(msg || 'Başvuru gönderilemedi. Lütfen tekrar deneyin.');
    } finally {
      setLoading(false);
    }
  }

  if (submitted) {
    return (
      <>
        <div className="mb-8 flex items-center justify-end gap-4 lg:hidden">
          <Link href="/" className="text-sm font-medium text-primary transition hover:text-primary-hover">
            Ana ekran
          </Link>
        </div>

        <div className="text-center space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success/10 shadow-[0_18px_40px_rgba(34,197,94,0.18)]">
            <CheckCircle className="h-8 w-8 text-success" />
          </div>
          <h1 className="text-2xl font-bold text-text-heading">Başvurunuz alındı</h1>
          <p className="text-text-body leading-relaxed">
            Başvurunuz başarıyla iletildi. Ekibimiz en kısa sürede sizinle iletişime geçecektir.
          </p>
          <Link
            href="/login"
            className="inline-block mt-4 text-sm font-medium text-primary hover:text-primary-hover transition-colors"
          >
            Giriş sayfasına dön
          </Link>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-4 lg:hidden">
        <Link
          href="/"
          className="ml-auto text-sm font-semibold text-primary underline-offset-4 transition hover:text-primary-hover hover:underline"
        >
          Ana ekran
        </Link>
      </div>

      {error && (
        <div className="mb-6 rounded-xl bg-error/10 border border-error/25 px-4 py-3 text-sm font-medium text-red-800" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Input
          label="Şirket adı"
          placeholder="Örn: Yılmaz Teknoloji A.Ş."
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          error={fieldErrors.companyName}
        />

        <Input
          label="Yetkili Ad Soyad"
          placeholder="Ad Soyad"
          value={contactName}
          onChange={(e) => setContactName(e.target.value)}
          error={fieldErrors.contactName}
          autoComplete="name"
        />

        <Input
          label="E-posta"
          type="email"
          placeholder="yetkili@sirket.com"
          value={contactEmail}
          onChange={(e) => setContactEmail(e.target.value)}
          error={fieldErrors.contactEmail}
          autoComplete="email"
        />

        <Input
          label="Telefon (opsiyonel)"
          type="tel"
          placeholder="05XX XXX XX XX"
          value={contactPhone}
          onChange={(e) => setContactPhone(e.target.value)}
          autoComplete="tel"
        />

        <Input
          label="Kullanıcı sayısı"
          type="number"
          min={1}
          step={1}
          placeholder="Orn: 5"
          value={requestedUserCount}
          onChange={(e) => setRequestedUserCount(e.target.value)}
          error={fieldErrors.requestedUserCount}
        />

        <div className="rounded-2xl border border-slate-200/90 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between sm:gap-6">
            <div className="min-w-0 flex-1 space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-text-heading">Paket seçimi</h2>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-primary/15 bg-primary-soft/50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-primary">
                  <Crown className="h-3 w-3" />
                  Zorunlu
                </span>
                {packagesWithModulesCount > 0 && (
                  <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-800">
                    {packagesWithModulesCount} paket
                  </span>
                )}
              </div>
              <p className="text-sm leading-relaxed text-text-body">
                Şirket sözleşmesi için paket ve modülleri seçmek için aşağıdaki düğmeye basın.
              </p>
            </div>

            <div className="flex shrink-0 flex-col gap-3 sm:max-w-[min(100%,280px)] sm:items-stretch">
              <Button type="button" size="lg" onClick={openPackagePicker} className="w-full justify-center">
                <Sparkles className="h-4 w-4" />
                Paket seç
              </Button>
              <div className="rounded-xl border border-slate-200 bg-slate-50/80 px-4 py-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.14em] text-text-muted">Tutar</p>
                {packagesWithModulesCount === 0 ? (
                  <p className="mt-1 text-sm text-text-muted">Seçim sonrası</p>
                ) : quoteLoading ? (
                  <p className="mt-1 text-sm text-text-muted">Hesaplanıyor...</p>
                ) : quote ? (
                  <p className="mt-1 text-xl font-semibold tabular-nums text-text-heading">
                    {(quote.total_amount * Number(requestedUserCount || 0)).toLocaleString('tr-TR', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    {quote.currency}
                  </p>
                ) : (
                  <p className="mt-1 text-sm text-text-muted">Hesaplanamadı</p>
                )}
              </div>
            </div>
          </div>
        </div>

        {packagePickerOpen && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4 backdrop-blur-sm">
            <button
              type="button"
              aria-label="Paket seçim ekranını kapat"
              className="absolute inset-0"
              onClick={closePackagePicker}
            />
            <div className="relative flex h-[min(860px,92vh)] w-full max-w-6xl flex-col overflow-hidden rounded-[2rem] border border-white/25 bg-white shadow-[0_35px_90px_rgba(15,23,42,0.28)]">
              <div className="border-b border-slate-200 bg-[radial-gradient(circle_at_top_left,rgba(0,102,204,0.16),transparent_38%),linear-gradient(135deg,#f8fbff,#ffffff)] px-6 py-5">
                <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
                  <div className="space-y-2">
                    <span className="inline-flex items-center gap-2 rounded-full border border-primary/10 bg-white/90 px-3 py-1 text-xs font-semibold text-primary">
                      <ShieldCheck className="h-3.5 w-3.5" />
                      Paket seçim ekranı
                    </span>
                    <div>
                      <h3 className="text-2xl font-semibold text-text-heading">Şirketiniz için paketleri seçin</h3>
                      <p className="mt-1 text-sm text-text-body">
                        Soldan bir pakete tıklayın, sağdan modülleri seçin; çoklu seçim veya “Sadece …” ile tek modül de seçebilirsiniz.
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={closePackagePicker}
                    className="inline-flex h-11 w-11 items-center justify-center rounded-2xl border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:bg-slate-50"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                <div className="mt-5 grid gap-3 sm:grid-cols-3">
                  <div className="rounded-[1.2rem] border border-white/80 bg-white/90 px-4 py-3 shadow-sm">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Seçili paket</p>
                    <p className="mt-2 text-2xl font-semibold text-text-heading">{packagesWithModulesCount}</p>
                  </div>
                  <div className="rounded-[1.2rem] border border-white/80 bg-white/90 px-4 py-3 shadow-sm">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Toplam kalem</p>
                    <p className="mt-2 text-2xl font-semibold text-text-heading">{quote?.selected_items.length ?? 0}</p>
                  </div>
                  <div className="rounded-[1.2rem] border border-primary/15 bg-primary-soft/35 px-4 py-3 shadow-sm">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Toplam tutar</p>
                    {quoteLoading ? (
                      <p className="mt-2 text-sm text-text-muted">Hesaplanıyor...</p>
                    ) : (
                      <p className="mt-2 text-2xl font-semibold text-text-heading">
                        {quote
                          ? `${quote.total_amount.toLocaleString('tr-TR', {
                              minimumFractionDigits: 2,
                              maximumFractionDigits: 2,
                            })} ${quote.currency}`
                          : '0,00 TRY'}
                      </p>
                    )}
                  </div>
                </div>
              </div>

              <div className="grid min-h-0 flex-1 gap-0 lg:grid-cols-[0.9fr_1.1fr]">
                <div className="min-h-0 border-b border-slate-200 bg-slate-50/70 lg:border-b-0 lg:border-r">
                  <div className="h-full overflow-y-auto p-5">
                    <div className="space-y-4">
                      {packageGroups.map((pkg) => {
                        const selectedCount = (selectedGroups[pkg.id] ?? []).length;
                        const focused = activePickerPackageId === pkg.id;
                        return (
                          <div
                            key={pkg.id}
                            role="presentation"
                            onClick={() => focusPackage(pkg.id)}
                            className={`w-full cursor-pointer rounded-[1.35rem] border p-5 text-left transition outline-none ring-primary/30 focus-visible:ring-2 ${
                              focused
                                ? 'border-primary bg-white shadow-[0_18px_40px_rgba(0,102,204,0.12)] ring-1 ring-primary/20'
                                : 'border-slate-200 bg-white hover:border-primary/20 hover:shadow-md'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 flex-1">
                                <p className="text-lg font-semibold text-text-heading">{pkg.name}</p>
                                <p className="mt-1 text-sm text-text-body">
                                  {pkg.groups.length} modül · {pkg.duration_months} ay sözleşme
                                </p>
                              </div>
                              {selectedCount > 0 ? (
                                <span
                                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-emerald-100 text-emerald-700"
                                  title={`${selectedCount} modül seçildi`}
                                >
                                  <Check className="h-4 w-4" strokeWidth={2.5} />
                                </span>
                              ) : null}
                            </div>
                            <div className="mt-4 flex items-center justify-between text-xs text-text-muted">
                              <span>
                                {selectedCount > 0 ? `${selectedCount} modül seçildi` : 'Sağdan modül seçin'}
                              </span>
                              <span>{pkg.currency}</span>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                </div>

                <div className="min-h-0 bg-white">
                  <div className="h-full overflow-y-auto p-5">
                    {!pickerFocusedPackage ? (
                      <div className="flex min-h-[min(420px,55vh)] flex-col items-center justify-center rounded-[1.5rem] border border-dashed border-slate-200 bg-gradient-to-b from-slate-50/90 to-white px-6 py-10 text-center">
                        <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-primary-soft text-primary shadow-inner">
                          <Sparkles className="h-7 w-7" />
                        </div>
                        <h4 className="mt-4 text-lg font-semibold text-text-heading">Önce bir pakete tıklayın</h4>
                        <p className="mt-2 max-w-sm text-sm leading-relaxed text-text-body">
                          Soldaki listeden incelemek istediğiniz pakete tıklayın; modüller ve fiyatlar burada açılır.
                        </p>
                      </div>
                    ) : (
                      <div className="rounded-[1.45rem] border border-slate-200 bg-slate-50/60 p-5">
                        <div className="flex flex-col gap-3 border-b border-slate-200 pb-4 sm:flex-row sm:items-center sm:justify-between">
                          <div>
                            <p className="text-lg font-semibold text-text-heading">{pickerFocusedPackage.name}</p>
                            <p className="mt-1 text-sm text-text-body">Bu paketten istediğiniz modülleri seçin.</p>
                          </div>
                          <div className="text-right text-sm text-text-muted">
                            <p>{pickerFocusedPackage.duration_months} ay</p>
                            <p>{(selectedGroups[pickerFocusedPackage.id] ?? []).length} modül seçildi</p>
                          </div>
                        </div>

                        <div className="mt-4 grid gap-3">
                          {pickerFocusedPackage.groups.map((groupName) => {
                            const checked = (selectedGroups[pickerFocusedPackage.id] ?? []).includes(groupName);
                            const locked = isGroupLocked(pickerFocusedPackage.id, groupName);
                            const groupItems = pickerFocusedPackage.items.filter((item) => item.group === groupName);
                            return (
                              <button
                                key={`${pickerFocusedPackage.id}-${groupName}`}
                                type="button"
                                disabled={locked}
                                onClick={() => toggleGroup(pickerFocusedPackage.id, groupName, !checked)}
                                className={`rounded-[1.2rem] border p-4 text-left transition ${
                                  checked
                                    ? 'border-primary/25 bg-primary-soft/35 shadow-[0_12px_30px_rgba(8,31,72,0.06)]'
                                    : locked
                                      ? 'cursor-not-allowed border-slate-200 bg-slate-100/90 opacity-70'
                                      : 'border-slate-200 bg-white hover:border-primary/15 hover:bg-slate-50/80'
                                }`}
                              >
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                  <div>
                                    <p className="text-lg font-semibold text-text-heading">{groupName}</p>
                                    <p className="mt-1 text-sm text-text-body">
                                      {groupItems.length} işlem kalemi bu modül ile birlikte açılır.
                                    </p>
                                    {locked && (
                                      <p className="mt-2 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                                        <Lock className="h-3.5 w-3.5" />
                                        Bu modül başka bir pakette seçili.
                                      </p>
                                    )}
                                  </div>
                                  <div className="flex items-center gap-3">
                                    <span className="rounded-full bg-slate-100 px-4 py-2 text-sm font-semibold text-slate-700">
                                      {getGroupTotal(pickerFocusedPackage, groupName).toLocaleString('tr-TR', {
                                        minimumFractionDigits: 2,
                                        maximumFractionDigits: 2,
                                      })} {pickerFocusedPackage.currency}
                                    </span>
                                    <span
                                      className={`rounded-full px-4 py-2 text-sm font-semibold ${
                                        checked
                                          ? 'bg-primary text-white'
                                          : locked
                                            ? 'bg-slate-200 text-slate-500'
                                            : 'bg-slate-100 text-slate-700'
                                      }`}
                                    >
                                      {checked ? 'Seçili' : locked ? 'Kilitli' : 'Seç'}
                                    </span>
                                  </div>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="flex flex-col gap-3 border-t border-slate-200 bg-white px-6 py-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="text-sm text-text-body">
                  {packagesWithModulesCount > 0
                    ? `${packagesWithModulesCount} paket seçildi, ${quote?.selected_items.length ?? 0} kalem seçildi.`
                    : 'Devam etmek için en az bir pakette modül seçin.'}
                </div>
                <div className="flex gap-2">
                  <Button type="button" variant="secondary" onClick={closePackagePicker}>
                    Vazgeç
                  </Button>
                  <Button
                    type="button"
                    disabled={packagesWithModulesCount === 0}
                    onClick={closePackagePicker}
                  >
                    Seçimi tamamla
                  </Button>
                </div>
              </div>
            </div>
          </div>
        )}

        <Button type="submit" loading={loading} className="w-full" size="lg">
          <Send className="h-4 w-4" />
          Başvuru gönder
        </Button>
      </form>

      <p className="mt-8 text-center text-sm text-slate-600">
        Zaten hesabınız var mı?{' '}
        <Link href="/login" className="font-semibold text-primary underline-offset-2 hover:text-primary-hover hover:underline">
          Giriş yapın
        </Link>
      </p>

      <div className="mt-6 flex items-center justify-center border-t border-slate-100 pt-6 text-xs text-slate-500">
        <Link href="/" className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-primary">
          Kurumsal ana sayfa
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

    </>
  );
}
