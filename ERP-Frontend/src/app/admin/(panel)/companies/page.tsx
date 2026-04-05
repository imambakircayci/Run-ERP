'use client';

import { useEffect, useState, useCallback, useMemo } from 'react';
import {
  Building2,
  RefreshCw,
  Copy,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Sparkles,
  ChevronDown,
  Power,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { useAdminStore } from '@/features/admin/store/adminStore';
import {
  getSystemAuthorizationCatalog,
  getTenants,
  updateTenantStatus,
} from '@/features/admin/services/adminApi';
import {
  getAssignablePermissionGroups,
  normalizePermissionKeys,
} from '@/features/authorization/permissionRegistry';
import type { AxiosError } from 'axios';
import type { AuthorizationCatalogResponse, TenantAdminListItem } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

type CompanyTab = 'active' | 'passive';

type ConfirmState = {
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => Promise<void> | void;
};

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminCompaniesPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [tenants, setTenants] = useState<TenantAdminListItem[]>([]);
  const [authorizationCatalog, setAuthorizationCatalog] = useState<AuthorizationCatalogResponse | null>(null);
  const [seatDrafts, setSeatDrafts] = useState<Record<string, string>>({});
  const [permissionDrafts, setPermissionDrafts] = useState<Record<string, string[]>>({});
  const [superuserDrafts, setSuperuserDrafts] = useState<Record<string, boolean>>({});
  const [selectedPermissionGroup, setSelectedPermissionGroup] = useState<Record<string, string | null>>({});
  const [openTenantId, setOpenTenantId] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<CompanyTab>('active');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const permissionGroups = useMemo(
    () => getAssignablePermissionGroups(authorizationCatalog?.permissions),
    [authorizationCatalog?.permissions],
  );

  const fetchData = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setError('');
    try {
      const [data, catalog] = await Promise.all([
        getTenants(systemKey),
        getSystemAuthorizationCatalog(systemKey),
      ]);
      setTenants(data);
      setAuthorizationCatalog(catalog);
      setSeatDrafts((prev) => {
        const next = { ...prev };
        for (const tenant of data) {
          next[tenant.id] = String(tenant.seat_limit);
        }
        return next;
      });
      setPermissionDrafts((prev) => {
        const next = { ...prev };
        for (const tenant of data) {
          next[tenant.id] = tenant.primary_user?.permissions ?? [];
        }
        return next;
      });
      setSuperuserDrafts((prev) => {
        const next = { ...prev };
        for (const tenant of data) {
          next[tenant.id] = tenant.primary_user?.is_superuser ?? true;
        }
        return next;
      });
      setSelectedPermissionGroup((prev) => {
        const next = { ...prev };
        const firstGroup = getAssignablePermissionGroups(catalog.permissions)[0]?.group ?? null;
        for (const tenant of data) {
          next[tenant.id] = next[tenant.id] ?? firstGroup;
        }
        return next;
      });
    } catch (err) {
      const axiosErr = err as AxiosError<{ detail?: string; message?: string }>;
      const msg =
        axiosErr.response?.data?.message ??
        axiosErr.response?.data?.detail ??
        axiosErr.message ??
        'Şirketler yüklenemedi.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  function handleCopy(key: string, value: string) {
    void navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  async function handleToggleTenant(tenant: TenantAdminListItem) {
    if (!systemKey) return;

    const nextStatus = !tenant.is_active;
    setConfirmState({
      title: nextStatus ? 'Şirket aktife alınsın mı?' : 'Şirket pasife alınsın mı?',
      description: nextStatus
        ? 'Bu şirket yeniden aktif olacak ve tüm kullanıcıları tekrar giriş yapabilecektir. İşlemi onaylıyor musunuz?'
        : 'Bu şirket pasife alınacak, bağlı tüm kullanıcılar da pasife düşecek ve giriş yapamayacaktır. İşlemi onaylıyor musunuz?',
      confirmLabel: nextStatus ? 'Aktife al' : 'Pasife al',
      tone: nextStatus ? 'primary' : 'danger',
      onConfirm: async () => {
        setActionLoading(tenant.id);
        setError('');
        try {
          await updateTenantStatus(systemKey, tenant.id, { is_active: nextStatus });
          setTenants((prev) =>
            prev.map((item) =>
              item.id === tenant.id
                ? {
                    ...item,
                    is_active: nextStatus,
                    active_user_count: nextStatus ? item.total_user_count : 0,
                    passive_user_count: nextStatus ? 0 : item.total_user_count,
                    remaining_seats: nextStatus ? Math.max(item.seat_limit - item.total_user_count, 0) : item.seat_limit,
                  }
                : item,
            ),
          );
          if (nextStatus) {
            setActiveTab('active');
          }
          await fetchData();
          setConfirmState(null);
        } catch (err) {
          setError(getAxiosErrorMessage(err, 'Şirket durumu güncellenemedi.'));
        } finally {
          setActionLoading(null);
        }
      },
    });
  }

  async function handleConfirmAction() {
    if (!confirmState) return;
    setConfirmLoading(true);
    try {
      await confirmState.onConfirm();
    } finally {
      setConfirmLoading(false);
    }
  }

  async function handleUpdateSeatLimit(tenant: TenantAdminListItem) {
    if (!systemKey) return;

    const nextSeatLimit = Number(seatDrafts[tenant.id] ?? tenant.seat_limit);
    if (!Number.isFinite(nextSeatLimit) || nextSeatLimit < 1) {
      setError('Kullanıcı hakkı en az 1 olmalıdır.');
      return;
    }

    setActionLoading(`seat:${tenant.id}`);
    setError('');
    try {
      await updateTenantStatus(systemKey, tenant.id, { seat_limit: nextSeatLimit });
      await fetchData();
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kullanıcı hakkı güncellenemedi.'));
    } finally {
      setActionLoading(null);
    }
  }

  function togglePermission(tenantId: string, permissionKey: string) {
    setPermissionDrafts((prev) => {
      const currentPermissions = prev[tenantId] ?? [];
      const nextPermissions = currentPermissions.includes(permissionKey)
        ? currentPermissions.filter((item) => item !== permissionKey)
        : [...currentPermissions, permissionKey];

      return {
        ...prev,
        [tenantId]: normalizePermissionKeys(nextPermissions, authorizationCatalog?.permissions),
      };
    });
  }

  async function handleUpdatePrimaryUserAccess(tenant: TenantAdminListItem) {
    if (!systemKey || !tenant.primary_user) return;

    const isSuperuser = superuserDrafts[tenant.id] ?? tenant.primary_user.is_superuser;
    const permissions = isSuperuser
      ? []
      : normalizePermissionKeys(permissionDrafts[tenant.id] ?? [], authorizationCatalog?.permissions);

    setActionLoading(`permissions:${tenant.id}`);
    setError('');
    try {
      await updateTenantStatus(systemKey, tenant.id, {
        primary_user_is_superuser: isSuperuser,
        primary_user_permissions: permissions,
      });
      localStorage.setItem('runerp-permissions-updated', String(Date.now()));
      await fetchData();
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kullanıcı izinleri güncellenemedi.'));
    } finally {
      setActionLoading(null);
    }
  }

  const activeTenants = useMemo(() => tenants.filter((tenant) => tenant.is_active), [tenants]);
  const passiveTenants = useMemo(() => tenants.filter((tenant) => !tenant.is_active), [tenants]);
  const visibleTenants = activeTab === 'active' ? activeTenants : passiveTenants;

  return (
    <>
      <div className="space-y-8 max-w-5xl">
        <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Sparkles className="h-3.5 w-3.5" />
              Tenant envanteri
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Şirketler</h1>
              <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/92">
                Kayıtlı tüm şirketler burada listelenir. Teknik alanlar API ve destek içindir; API
                anahtarını paylaşmayın.
              </p>
            </div>
          </div>
        </div>
        </div>

        <div className="flex items-center justify-end">
          <Button variant="secondary" onClick={fetchData} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Yenile
          </Button>
        </div>

        <div className="flex flex-wrap gap-2">
          {[
            { id: 'active' as CompanyTab, label: 'Aktif', count: activeTenants.length },
            { id: 'passive' as CompanyTab, label: 'Pasif', count: passiveTenants.length },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={
                activeTab === tab.id
                  ? 'rounded-xl border border-primary/20 bg-primary-soft px-4 py-2 text-sm font-semibold text-primary'
                  : 'rounded-xl border border-border bg-white px-4 py-2 text-sm font-medium text-text-body'
              }
            >
              {tab.label} ({tab.count})
            </button>
          ))}
        </div>

        {error && (
          <div className="flex items-start gap-3 rounded-lg bg-error/8 border border-error/20 px-4 py-3" role="alert">
            <AlertTriangle className="h-5 w-5 text-error shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-medium text-error">Veri yüklenirken hata oluştu</p>
              <p className="text-xs text-error/80 mt-0.5">{error}</p>
            </div>
          </div>
        )}

        {loading ? (
          <Card className="rounded-[1.6rem]">
            <p className="text-sm text-text-muted text-center py-4">Yükleniyor...</p>
          </Card>
        ) : !error && visibleTenants.length === 0 ? (
          <Card className="rounded-[1.6rem]">
            <p className="text-sm text-text-muted text-center py-8">
              {activeTab === 'active' ? 'Aktif şirket yok.' : 'Pasif şirket yok.'}
            </p>
          </Card>
        ) : (
          <div className="space-y-4">
            {visibleTenants.map((tenant) => {
            const isOpen = openTenantId === tenant.id;
            const primaryUser = tenant.primary_user ?? null;
            const isPrimaryUserSuperuser = superuserDrafts[tenant.id] ?? primaryUser?.is_superuser ?? true;
            const activePermissionGroup =
              permissionGroups.find((item) => item.group === selectedPermissionGroup[tenant.id])
              ?? permissionGroups[0]
              ?? null;

            return (
              <Card key={tenant.id} className="overflow-hidden rounded-[1.6rem]">
                <button
                  type="button"
                  onClick={() => setOpenTenantId((prev) => (prev === tenant.id ? null : tenant.id))}
                  className="flex w-full flex-col gap-4 text-left sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-text-heading">{tenant.name}</h2>
                        {tenant.is_active ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                            <CheckCircle className="h-3 w-3" />
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-error/10 px-2 py-0.5 text-xs font-medium text-error">
                            <XCircle className="h-3 w-3" />
                            Pasif
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm text-text-body">
                        {tenant.registration_contact_name || 'Kayıt iletişimi yok'}
                        {tenant.registration_contact_email ? ` · ${tenant.registration_contact_email}` : ''}
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <span className="rounded-full bg-primary-soft px-2.5 py-1 text-xs font-semibold text-primary">
                          Hak: {tenant.seat_limit}
                        </span>
                        <span className="rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-semibold text-emerald-700">
                          Aktif: {tenant.active_user_count}
                        </span>
                        <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-700">
                          Pasif: {tenant.passive_user_count}
                        </span>
                        <span className="rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800">
                          Kalan: {tenant.remaining_seats}
                        </span>
                      </div>
                      <p className="mt-1 text-xs text-text-muted">
                        Kayıt: {formatDateTime(tenant.created_at)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 self-end sm:self-auto">
                    <span className="text-xs font-medium uppercase tracking-[0.2em] text-text-muted">
                      {isOpen ? 'Daralt' : 'Detay'}
                    </span>
                    <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary-soft/70 text-primary">
                      <ChevronDown className={`h-5 w-5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </span>
                  </div>
                </button>

                {isOpen && (
                  <div className="mt-5 border-t border-border pt-5">
                    <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
                      <div className="rounded-2xl border border-primary/10 bg-primary-soft/30 p-4">
                        <p className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Kullanıcı hakkı düzenle
                        </p>
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <input
                            type="number"
                            min={1}
                            value={seatDrafts[tenant.id] ?? String(tenant.seat_limit)}
                            onChange={(e) =>
                              setSeatDrafts((prev) => ({
                                ...prev,
                                [tenant.id]: e.target.value,
                              }))
                            }
                            className="w-28 rounded-xl border border-border bg-white px-3 py-2 text-sm text-text-heading"
                          />
                          <Button
                            type="button"
                            size="sm"
                            variant="secondary"
                            onClick={() => handleUpdateSeatLimit(tenant)}
                            loading={actionLoading === `seat:${tenant.id}`}
                            disabled={Number(seatDrafts[tenant.id] ?? tenant.seat_limit) === tenant.seat_limit}
                          >
                            Hakkı Kaydet
                          </Button>
                        </div>
                        <p className="mt-2 text-xs text-text-muted">
                          Limit aktif kullanıcı sayısından küçük olamaz.
                        </p>
                      </div>

                      <Button
                        type="button"
                        size="sm"
                        variant={tenant.is_active ? 'ghost' : 'secondary'}
                        onClick={() => handleToggleTenant(tenant)}
                        loading={actionLoading === tenant.id}
                        className={
                          tenant.is_active
                            ? 'text-amber-700 hover:bg-amber-50 hover:text-amber-800'
                            : 'text-emerald-800'
                        }
                      >
                        <Power className="h-4 w-4" />
                        {tenant.is_active ? 'Pasife al' : 'Aktife al'}
                      </Button>
                    </div>
                    <dl className="grid gap-4 sm:grid-cols-2">
                      <div className="rounded-2xl border border-primary/10 bg-primary-soft/35 p-4">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Kullanıcı hakkı
                        </dt>
                        <dd className="mt-2 text-2xl font-semibold text-text-heading">{tenant.seat_limit}</dd>
                      </div>
                      <div className="rounded-2xl border border-emerald-100 bg-emerald-50/70 p-4">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Aktif kullanıcı
                        </dt>
                        <dd className="mt-2 text-2xl font-semibold text-emerald-800">{tenant.active_user_count}</dd>
                      </div>
                      <div className="rounded-2xl border border-slate-200 bg-slate-50/80 p-4">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Pasif kullanıcı
                        </dt>
                        <dd className="mt-2 text-2xl font-semibold text-slate-800">{tenant.passive_user_count}</dd>
                      </div>
                      <div className="rounded-2xl border border-amber-100 bg-amber-50/70 p-4">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Kalan hak
                        </dt>
                        <dd className="mt-2 text-2xl font-semibold text-amber-800">{tenant.remaining_seats}</dd>
                      </div>

                      <div className="rounded-2xl border border-border bg-white/80 p-4 sm:col-span-2">
                        <div className="mb-3">
                          <p className="text-sm font-semibold text-text-heading">İlk kullanıcı erişimleri</p>
                          <p className="mt-1 text-xs text-text-body">
                            Başvuru onayında verilen izinler burada görünür ve düzenlenebilir.
                          </p>
                        </div>

                        {primaryUser ? (
                          <div className="space-y-4">
                            <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                              <p className="font-medium text-text-heading">{primaryUser.full_name}</p>
                              <p className="mt-1 text-sm text-text-body">{primaryUser.email}</p>
                              <p className="mt-1 text-xs text-text-muted">
                                {primaryUser.is_active ? 'Aktif kullanıcı' : 'Pasif kullanıcı'}
                              </p>
                            </div>

                            <label className="flex items-center gap-2 rounded-xl border border-border bg-slate-50/70 px-4 py-3 text-sm text-text-body">
                              <input
                                type="checkbox"
                                checked={isPrimaryUserSuperuser}
                                onChange={(e) =>
                                  setSuperuserDrafts((prev) => ({
                                    ...prev,
                                    [tenant.id]: e.target.checked,
                                  }))
                                }
                              />
                              Bu kullanıcı yönetici olsun
                            </label>

                            {isPrimaryUserSuperuser ? (
                              <div className="rounded-xl border border-primary/15 bg-primary-soft/40 px-4 py-3 text-sm text-primary">
                                Yönetici seçiliyse bu kullanıcı tüm ekran ve işlemlere otomatik erişir.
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
                                      key={`${tenant.id}-${group.group}`}
                                      type="button"
                                      onClick={() =>
                                        setSelectedPermissionGroup((prev) => ({
                                          ...prev,
                                          [tenant.id]: group.group,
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
                                        <div key={`${tenant.id}-${section.title}`} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                                          <p className="mb-3 text-sm font-semibold text-text-heading">{section.title}</p>
                                          <div className="space-y-3">
                                            {section.items.map((permission) => (
                                              <label key={`${tenant.id}-${permission.key}`} className="flex items-start gap-3 text-sm text-text-body">
                                                <input
                                                  type="checkbox"
                                                  checked={(permissionDrafts[tenant.id] ?? []).includes(permission.key)}
                                                  onChange={() => togglePermission(tenant.id, permission.key)}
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
                                  </div>
                                )}
                              </div>
                            )}

                            <div className="flex justify-end">
                              <Button
                                type="button"
                                size="sm"
                                variant="secondary"
                                onClick={() => handleUpdatePrimaryUserAccess(tenant)}
                                loading={actionLoading === `permissions:${tenant.id}`}
                              >
                                İzinleri Kaydet
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-text-body">
                            Bu şirkette düzenlenebilir ilk kullanıcı bulunamadı.
                          </div>
                        )}
                      </div>

                      {(tenant.registration_contact_email || tenant.registration_contact_name) && (
                        <div className="space-y-1 border-b border-border pb-2 sm:col-span-2">
                          <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                            Başvuru / kayıt oluşturan
                          </dt>
                          <dd className="text-sm text-text-heading">
                            {tenant.registration_contact_name && (
                              <span className="font-medium">{tenant.registration_contact_name}</span>
                            )}
                            {tenant.registration_contact_name && tenant.registration_contact_email && (
                              <span className="text-text-muted"> · </span>
                            )}
                            {tenant.registration_contact_email && (
                              <span className="font-mono text-text-body">
                                {tenant.registration_contact_email}
                              </span>
                            )}
                          </dd>
                          <p className="text-xs text-text-muted">
                            Şirket başvurusu üzerinden açıldıysa iletişim bilgisi burada görünür; panelden
                            elle oluşturulan tenant&apos;ta boş olabilir.
                          </p>
                        </div>
                      )}

                      <div className="space-y-1">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Tenant ID
                        </dt>
                        <dd className="flex min-w-0 items-start gap-2">
                          <code className="flex-1 break-all rounded-md border border-border bg-background px-2 py-1.5 text-sm font-mono text-text-heading">
                            {tenant.id}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(`${tenant.id}-tid`, tenant.id)}
                            className="mt-0.5 shrink-0 rounded-md p-1.5 text-text-muted transition-colors hover:bg-primary-soft/50 hover:text-primary"
                            aria-label="Tenant ID kopyala"
                          >
                            {copiedKey === `${tenant.id}-tid` ? (
                              <CheckCircle className="h-4 w-4 text-success" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                        </dd>
                        <p className="text-xs text-text-muted">API isteklerinde X-Tenant-ID başlığı.</p>
                      </div>

                      <div className="space-y-1">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Slug (teknik)
                        </dt>
                        <dd className="flex min-w-0 items-start gap-2">
                          <code className="flex-1 break-all rounded-md border border-border bg-background px-2 py-1.5 text-sm font-mono text-text-heading">
                            {tenant.slug}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(`${tenant.id}-slug`, tenant.slug)}
                            className="mt-0.5 shrink-0 rounded-md p-1.5 text-text-muted transition-colors hover:bg-primary-soft/50 hover:text-primary"
                            aria-label="Slug kopyala"
                          >
                            {copiedKey === `${tenant.id}-slug` ? (
                              <CheckCircle className="h-4 w-4 text-success" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                        </dd>
                      </div>

                      <div className="space-y-1 sm:col-span-2">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Veritabanı şeması
                        </dt>
                        <dd className="flex min-w-0 items-start gap-2">
                          <code className="flex-1 break-all rounded-md border border-border bg-background px-2 py-1.5 text-sm font-mono text-text-heading">
                            {tenant.schema_name}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(`${tenant.id}-schema`, tenant.schema_name)}
                            className="mt-0.5 shrink-0 rounded-md p-1.5 text-text-muted transition-colors hover:bg-primary-soft/50 hover:text-primary"
                            aria-label="Şema adı kopyala"
                          >
                            {copiedKey === `${tenant.id}-schema` ? (
                              <CheckCircle className="h-4 w-4 text-success" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                        </dd>
                      </div>

                      <div className="space-y-1 sm:col-span-2">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Tenant API anahtarı
                        </dt>
                        <dd className="flex min-w-0 items-start gap-2">
                          <code className="flex-1 break-all rounded-md border border-border bg-background px-2 py-1.5 text-sm font-mono text-text-heading">
                            {tenant.api_key}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(`${tenant.id}-api`, tenant.api_key)}
                            className="mt-0.5 shrink-0 rounded-md p-1.5 text-text-muted transition-colors hover:bg-primary-soft/50 hover:text-primary"
                            aria-label="API anahtarı kopyala"
                          >
                            {copiedKey === `${tenant.id}-api` ? (
                              <CheckCircle className="h-4 w-4 text-success" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                        </dd>
                        <p className="text-xs text-text-muted">
                          Şirkete özel entegrasyon anahtarı; güvenli saklayın.
                        </p>
                      </div>

                      <div className="space-y-1">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Oluşturulma
                        </dt>
                        <dd className="text-sm text-text-heading">{formatDateTime(tenant.created_at)}</dd>
                      </div>

                      <div className="space-y-1">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Son güncelleme
                        </dt>
                        <dd className="text-sm text-text-heading">{formatDateTime(tenant.updated_at)}</dd>
                      </div>
                    </dl>
                  </div>
                )}
              </Card>
            );
            })}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? 'Onayla'}
        tone={confirmState?.tone ?? 'primary'}
        loading={confirmLoading}
        onConfirm={handleConfirmAction}
        onClose={() => {
          if (!confirmLoading) {
            setConfirmState(null);
          }
        }}
      />
    </>
  );
}
