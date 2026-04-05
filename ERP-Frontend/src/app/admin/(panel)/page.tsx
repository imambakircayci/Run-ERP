'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Check,
  CheckCircle,
  XCircle,
  Clock,
  RefreshCw,
  Copy,
  KeyRound,
  Sparkles,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { useAdminStore } from '@/features/admin/store/adminStore';
import {
  getRegistrations,
  getSystemAuthorizationCatalog,
  updateRegistrationStatus,
} from '@/features/admin/services/adminApi';
import {
  getAssignablePermissionGroups,
  normalizePermissionKeys,
} from '@/features/authorization/permissionRegistry';
import type { AuthorizationCatalogResponse, RegistrationApprovalResult } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

interface Registration {
  id: string;
  company_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  status: string;
  created_at: string;
}

const statusConfig: Record<string, { label: string; color: string; icon: typeof Clock }> = {
  pending: { label: 'Bekliyor', color: 'bg-warning/10 text-warning', icon: Clock },
  approved: { label: 'Onaylandı', color: 'bg-success/10 text-success', icon: CheckCircle },
  rejected: { label: 'Reddedildi', color: 'bg-error/10 text-error', icon: XCircle },
};

type RegistrationTab = 'pending' | 'approved' | 'rejected';

export default function AdminRegistrationsPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [registrations, setRegistrations] = useState<Registration[]>([]);
  const [seatLimits, setSeatLimits] = useState<Record<string, number>>({});
  const [approvalPermissions, setApprovalPermissions] = useState<Record<string, string[]>>({});
  const [approvalIsSuperuser, setApprovalIsSuperuser] = useState<Record<string, boolean>>({});
  const [selectedPermissionGroup, setSelectedPermissionGroup] = useState<Record<string, string | null>>({});
  const [authorizationCatalog, setAuthorizationCatalog] = useState<AuthorizationCatalogResponse | null>(null);
  const [activeTab, setActiveTab] = useState<RegistrationTab>('pending');
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [approvalResult, setApprovalResult] = useState<RegistrationApprovalResult | null>(null);
  const [passwordCopied, setPasswordCopied] = useState(false);
  const [listError, setListError] = useState('');
  const [actionError, setActionError] = useState('');
  const permissionGroups = useMemo(
    () => getAssignablePermissionGroups(authorizationCatalog?.permissions),
    [authorizationCatalog?.permissions],
  );

  const fetchData = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setListError('');
    try {
      const [data, catalog] = await Promise.all([
        getRegistrations(systemKey),
        getSystemAuthorizationCatalog(systemKey),
      ]);
      setRegistrations(data);
      setAuthorizationCatalog(catalog);
      setApprovalIsSuperuser((prev) => {
        const next = { ...prev };
        for (const item of data) {
          if (!(item.id in next)) {
            next[item.id] = true;
          }
        }
        return next;
      });
      setSelectedPermissionGroup((prev) => {
        const next = { ...prev };
        const firstGroup = getAssignablePermissionGroups(catalog.permissions)[0]?.group ?? null;
        for (const item of data) {
          if (!(item.id in next)) {
            next[item.id] = firstGroup;
          }
        }
        return next;
      });
    } catch (err) {
      setListError(getAxiosErrorMessage(err, 'Başvurular yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  async function handleAction(id: string, status: 'approved' | 'rejected') {
    if (!systemKey) return;
    setActionLoading(id);
    setApprovalResult(null);
    setPasswordCopied(false);
    setActionError('');
    try {
      const seatLimit = Math.max(1, seatLimits[id] ?? 5);
      const isSuperuser = approvalIsSuperuser[id] ?? true;
      const permissions = isSuperuser
        ? []
        : normalizePermissionKeys(approvalPermissions[id] ?? [], authorizationCatalog?.permissions);
      const result = await updateRegistrationStatus(
        systemKey,
        id,
        status,
        status === 'approved' ? seatLimit : undefined,
        status === 'approved' ? isSuperuser : undefined,
        status === 'approved' ? permissions : undefined,
      );
      if (status === 'approved' && result.generated_password) {
        setApprovalResult(result);
      }
      await fetchData();
    } catch (err) {
      setActionError(getAxiosErrorMessage(err, 'İşlem tamamlanamadı.'));
    } finally {
      setActionLoading(null);
    }
  }

  function copyGeneratedPassword() {
    if (!approvalResult?.generated_password) return;
    void navigator.clipboard.writeText(approvalResult.generated_password);
    setPasswordCopied(true);
    setTimeout(() => setPasswordCopied(false), 2000);
  }

  function toggleApprovalPermission(registrationId: string, permissionKey: string) {
    setApprovalPermissions((prev) => {
      const currentPermissions = prev[registrationId] ?? [];
      const nextPermissions = currentPermissions.includes(permissionKey)
        ? currentPermissions.filter((item) => item !== permissionKey)
        : [...currentPermissions, permissionKey];

      return {
        ...prev,
        [registrationId]: normalizePermissionKeys(nextPermissions, authorizationCatalog?.permissions),
      };
    });
  }

  function getActivePermissionGroup(registrationId: string) {
    const currentGroup = selectedPermissionGroup[registrationId];
    return permissionGroups.find((item) => item.group === currentGroup) ?? permissionGroups[0] ?? null;
  }

  const yearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const years = new Set<number>([currentYear]);
    registrations.forEach((registration) => {
      years.add(new Date(registration.created_at).getFullYear());
    });
    return [...years].sort((a, b) => b - a);
  }, [registrations]);

  const filteredRegistrations = useMemo(
    () =>
      registrations.filter(
        (registration) => new Date(registration.created_at).getFullYear() === selectedYear,
      ),
    [registrations, selectedYear],
  );

  const pending = filteredRegistrations.filter((r) => r.status === 'pending');
  const approved = filteredRegistrations.filter((r) => r.status === 'approved');
  const rejected = filteredRegistrations.filter((r) => r.status === 'rejected');

  const tabItems: Array<{ id: RegistrationTab; label: string; count: number }> = [
    { id: 'pending', label: 'Bekleyen', count: pending.length },
    { id: 'approved', label: 'Onaylananlar', count: approved.length },
    { id: 'rejected', label: 'Reddedilenler', count: rejected.length },
  ];

  const activeList =
    activeTab === 'pending' ? pending : activeTab === 'approved' ? approved : rejected;

  function renderEmptyState() {
    const emptyLabel =
      activeTab === 'pending'
        ? 'Bekleyen başvuru yok.'
        : activeTab === 'approved'
          ? 'Onaylanan başvuru yok.'
          : 'Reddedilen başvuru yok.';

    return (
      <Card className="rounded-[1.6rem]">
        <p className="py-4 text-center text-sm text-text-muted">{emptyLabel}</p>
      </Card>
    );
  }

  function renderRegistrationList() {
    if (activeList.length === 0) {
      return renderEmptyState();
    }

    if (activeTab === 'pending') {
      return (
        <div className="space-y-3">
          {pending.map((reg) => {
            const isSuperuser = approvalIsSuperuser[reg.id] ?? true;
            const activePermissionGroup = getActivePermissionGroup(reg.id);

            return (
              <Card
                key={reg.id}
                className="metric-card flex flex-col gap-5 rounded-[1.6rem]"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-semibold text-text-heading">{reg.company_name}</p>
                    <p className="text-sm text-text-body">
                      {reg.contact_name} &middot; {reg.contact_email}
                      {reg.contact_phone && ` · ${reg.contact_phone}`}
                    </p>
                    <p className="mt-1 text-xs text-text-muted">
                      {new Date(reg.created_at).toLocaleDateString('tr-TR', {
                        day: 'numeric',
                        month: 'long',
                        year: 'numeric',
                        hour: '2-digit',
                        minute: '2-digit',
                      })}
                    </p>
                  </div>
                  <div className="flex shrink-0 gap-2">
                    <Button
                      size="sm"
                      onClick={() => handleAction(reg.id, 'approved')}
                      loading={actionLoading === reg.id}
                      disabled={!!actionLoading}
                    >
                      <CheckCircle className="h-3.5 w-3.5" />
                      Onayla
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => handleAction(reg.id, 'rejected')}
                      disabled={!!actionLoading}
                      className="text-error hover:bg-error/8 hover:text-error"
                    >
                      <XCircle className="h-3.5 w-3.5" />
                      Reddet
                    </Button>
                  </div>
                </div>

                <div className="grid gap-4 lg:grid-cols-[220px_minmax(0,1fr)]">
                  <div className="space-y-4 rounded-[1.3rem] border border-border bg-slate-50/70 p-4">
                    <div>
                      <label className="text-xs font-semibold uppercase tracking-wide text-text-muted">
                        Kullanıcı hakkı
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={seatLimits[reg.id] ?? 5}
                        onChange={(e) =>
                          setSeatLimits((prev) => ({
                            ...prev,
                            [reg.id]: Math.max(1, Number(e.target.value || 1)),
                          }))
                        }
                        className="mt-2 w-full rounded-lg border border-border bg-white px-3 py-2 text-sm text-text-heading"
                      />
                    </div>

                    <label className="flex items-center gap-2 rounded-xl border border-border bg-white px-4 py-3 text-sm text-text-body">
                      <input
                        type="checkbox"
                        checked={isSuperuser}
                        onChange={(e) =>
                          setApprovalIsSuperuser((prev) => ({
                            ...prev,
                            [reg.id]: e.target.checked,
                          }))
                        }
                      />
                      İlk kullanıcı yönetici olsun
                    </label>

                    <div className="rounded-xl border border-primary/10 bg-primary-soft/35 px-4 py-3 text-xs leading-5 text-text-body">
                      Buradaki izin isimleri müşteri tarafındaki kullanıcı düzenleme ekranıyla aynıdır.
                    </div>
                  </div>

                  <div className="rounded-[1.3rem] border border-border bg-white/70 p-4">
                    <div className="mb-3">
                      <p className="font-semibold text-text-heading">Sekme ve işlem izinleri</p>
                      <p className="mt-1 text-sm text-text-body">
                        İlk oluşturulacak müşteri hesabının göreceği ekran ve işlemleri buradan belirleyin.
                      </p>
                    </div>

                    {isSuperuser ? (
                      <div className="rounded-xl border border-primary/15 bg-primary-soft/40 px-4 py-3 text-sm text-primary">
                        Yönetici seçiliyse müşteri hesabı tüm ekran ve işlemlere otomatik erişir.
                      </div>
                    ) : permissionGroups.length === 0 ? (
                      <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-text-body">
                        Yetki kataloğu yükleniyor.
                      </div>
                    ) : (
                      <div className="space-y-4">
                        <div className="flex flex-wrap gap-2">
                          {permissionGroups.map((group) => (
                            <button
                              key={`${reg.id}-${group.group}`}
                              type="button"
                              onClick={() =>
                                setSelectedPermissionGroup((prev) => ({
                                  ...prev,
                                  [reg.id]: group.group,
                                }))
                              }
                              className={
                                activePermissionGroup?.group === group.group
                                  ? 'rounded-xl border border-primary/20 bg-primary-soft px-3 py-2 text-sm font-semibold text-primary'
                                  : 'rounded-xl border border-border bg-white px-3 py-2 text-sm font-medium text-text-body'
                              }
                            >
                              {group.group}
                            </button>
                          ))}
                        </div>

                        {activePermissionGroup && (
                          <div className="space-y-4">
                            {[{
                              title: 'Ekranlar',
                              items: activePermissionGroup.screens,
                            }, {
                              title: 'Sekmeler',
                              items: activePermissionGroup.tabs,
                            }, {
                              title: 'İşlemler',
                              items: activePermissionGroup.actions,
                            }]
                              .filter((section) => section.items.length > 0)
                              .map((section) => (
                                <div key={`${reg.id}-${section.title}`} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                                  <p className="mb-3 text-sm font-semibold text-text-heading">{section.title}</p>
                                  <div className="space-y-3">
                                    {section.items.map((permission) => (
                                      <label key={`${reg.id}-${permission.key}`} className="flex items-start gap-3 text-sm text-text-body">
                                        <input
                                          type="checkbox"
                                          checked={(approvalPermissions[reg.id] ?? []).includes(permission.key)}
                                          onChange={() => toggleApprovalPermission(reg.id, permission.key)}
                                          className="mt-1"
                                        />
                                        <span>
                                          <span className="block font-medium text-text-heading">{permission.label}</span>
                                          <span className="block text-xs text-text-muted">{permission.description}</span>
                                        </span>
                                      </label>
                                    ))}
                                  </div>
                                </div>
                              ))}

                            {activePermissionGroup.screens.length === 0 &&
                              activePermissionGroup.tabs.length === 0 &&
                              activePermissionGroup.actions.length === 0 && (
                                <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-text-body">
                                  Bu modül için gösterilecek izin bulunamadı.
                                </div>
                              )}
                          </div>
                        )}
                      </div>
                    )}

                    {!isSuperuser && (approvalPermissions[reg.id] ?? []).length > 0 && (
                      <div className="mt-4 flex flex-wrap gap-2">
                        {(approvalPermissions[reg.id] ?? []).slice(0, 6).map((permissionKey) => (
                          <span
                            key={`${reg.id}-${permissionKey}-chip`}
                            className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2.5 py-1 text-xs font-medium text-primary"
                          >
                            <Check className="h-3 w-3" />
                            {authorizationCatalog?.permissions.find((item) => item.key === permissionKey)?.label ?? permissionKey}
                          </span>
                        ))}
                        {(approvalPermissions[reg.id] ?? []).length > 6 && (
                          <span className="inline-flex items-center rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium text-slate-700">
                            +{(approvalPermissions[reg.id] ?? []).length - 6} izin
                          </span>
                        )}
                      </div>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      );
    }

    return (
      <div className="space-y-3">
        {activeList.map((reg) => {
          const cfg = statusConfig[reg.status] ?? statusConfig.pending;
          const StatusIcon = cfg.icon;

          return (
            <Card
              key={reg.id}
              className="flex flex-col gap-4 rounded-[1.6rem] sm:flex-row sm:items-center"
            >
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-text-heading">{reg.company_name}</p>
                <p className="text-sm text-text-body">
                  {reg.contact_name} &middot; {reg.contact_email}
                  {reg.contact_phone && ` · ${reg.contact_phone}`}
                </p>
                <p className="mt-1 text-xs text-text-muted">
                  {new Date(reg.created_at).toLocaleDateString('tr-TR', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              </div>
              <span
                className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${cfg.color}`}
              >
                <StatusIcon className="h-3.5 w-3.5" />
                {cfg.label}
              </span>
            </Card>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-8 max-w-5xl">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Sparkles className="h-3.5 w-3.5" />
              Başvuru yönetimi
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Şirket Başvuruları</h1>
              <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/92">
                Gelen başvuruları onaylayın veya reddedin. Onay sonrası üretilen giriş bilgilerini
                aynı panelden güvenli şekilde yönetin.
              </p>
            </div>
          </div>
          <div className="w-full max-w-[180px] shrink-0 sm:pt-0.5">
            <label className="block text-xs font-semibold uppercase tracking-[0.18em] text-white/80">
              Yıl
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="mt-2 w-full rounded-xl border border-white/20 bg-white/12 px-3 py-2 text-sm font-semibold text-white outline-none backdrop-blur"
            >
              {yearOptions.map((year) => (
                <option key={year} value={year} className="text-slate-900">
                  {year}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end">
        <Button variant="secondary" onClick={fetchData} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {listError && (
        <div
          className="rounded-lg bg-error/8 border border-error/20 px-4 py-3 text-sm text-error"
          role="alert"
        >
          {listError}
        </div>
      )}

      {actionError && (
        <div
          className="rounded-lg bg-error/8 border border-error/20 px-4 py-3 text-sm text-error"
          role="alert"
        >
          {actionError}
        </div>
      )}

      {approvalResult?.generated_password && (
        <Card className="space-y-4 rounded-[1.6rem] border border-success/25 bg-success/5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
              <KeyRound className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="text-lg font-semibold text-text-heading">Hesap oluşturuldu</h2>
              <p className="text-sm text-text-body">
                Geçici şifre <span className="font-medium text-text-heading">yalnızca bu ekranda</span>{' '}
                gösterilir; kaybolursa sıfırlama için sistem yöneticisi gerekir. Yetkiliye güvenli bir
                kanalla iletin.
              </p>
              <p className="text-sm text-text-body">
                <span className="text-text-muted">Giriş e-postası:</span>{' '}
                <span className="font-mono text-text-heading">
                  {approvalResult.registration.contact_email}
                </span>
              </p>
              {approvalResult.tenant && (
                <p className="text-sm text-text-body">
                  <span className="text-text-muted">Tanımlanan kullanıcı hakkı:</span>{' '}
                  <span className="font-semibold text-text-heading">{approvalResult.tenant.seat_limit}</span>
                </p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-[12rem] rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono text-text-heading break-all">
                  {approvalResult.generated_password}
                </code>
                <Button type="button" size="sm" variant="secondary" onClick={copyGeneratedPassword}>
                  {passwordCopied ? (
                    <CheckCircle className="h-4 w-4 text-success" />
                  ) : (
                    <Copy className="h-4 w-4" />
                  )}
                  {passwordCopied ? 'Kopyalandı' : 'Şifreyi kopyala'}
                </Button>
              </div>
              <p className="text-xs text-text-muted">
                Giriş: müşteri uygulamasında bu e-posta ve şifre ile oturum açar. İlk girişte şifre
                değiştirmesi istenir.
              </p>
              <Button type="button" variant="ghost" size="sm" onClick={() => setApprovalResult(null)}>
                Bu bildirimi kapat
              </Button>
            </div>
          </div>
        </Card>
      )}

      <section>
        <div className="mb-5 flex flex-wrap gap-3">
          {tabItems.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={
                activeTab === tab.id
                  ? 'rounded-2xl border border-primary/20 bg-primary-soft px-4 py-2 text-sm font-semibold text-primary shadow-[0_12px_30px_rgba(0,102,204,0.12)]'
                  : 'rounded-2xl border border-border bg-white px-4 py-2 text-sm font-medium text-text-body transition hover:border-primary/20 hover:text-primary'
              }
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        <div className="mb-4">
          <h2 className="text-lg font-semibold text-text-heading">
            {tabItems.find((tab) => tab.id === activeTab)?.label}
          </h2>
          <p className="mt-1 text-sm text-text-body">
            Başvurular durumlarına göre sekmeler altında düzenli şekilde listelenir.
          </p>
        </div>

        {loading ? (
          <Card className="rounded-[1.6rem]">
            <p className="py-4 text-center text-sm text-text-muted">Yükleniyor...</p>
          </Card>
        ) : (
          renderRegistrationList()
        )}
      </section>
    </div>
  );
}
