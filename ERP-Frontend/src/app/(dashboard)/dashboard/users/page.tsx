'use client';

import { useEffect, useState, useCallback, useMemo, type FormEvent } from 'react';
import {
  UserPlus,
  Trash2,
  RefreshCw,
  Check,
  X,
  Shield,
  UsersRound,
  Sparkles,
  Pencil,
  Power,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import {
  USERS_CREATE,
  USERS_DELETE,
  USERS_STATUS,
  USERS_UPDATE,
  USERS_VIEW,
  getAssignablePermissionGroups,
  normalizePermissionKeys,
} from '@/features/authorization/permissionRegistry';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { usePermissions } from '@/features/authorization/usePermissions';
import { useAuthStore } from '@/features/auth/store/authStore';
import { getCurrentTenantSummary } from '@/features/tenant/services/tenantApi';
import {
  getUsers,
  createUser,
  deleteUser,
  updateUser,
} from '@/features/users/services/userApi';
import type { UserResponse, APIResponse, TenantCurrentSummary } from '@/types';
import type { AxiosError } from 'axios';
import { getAxiosErrorMessage } from '@/utils/apiError';

type UserFormState = {
  id?: string;
  email: string;
  fullName: string;
  password: string;
  isSuperuser: boolean;
  isActive: boolean;
  permissions: string[];
};

type ConfirmState = {
  title: string;
  description: string;
  confirmLabel: string;
  tone?: 'primary' | 'danger';
  onConfirm: () => Promise<void> | void;
};

function emptyUserForm(): UserFormState {
  return {
    email: '',
    fullName: '',
    password: '',
    isSuperuser: false,
    isActive: true,
    permissions: [],
  };
}

export default function UsersPage() {
  const currentUser = useAuthStore((s) => s.user);
  const { grantedPermissions, hasPermission, isSuperuser } = usePermissions();
  const catalogPermissions = useAuthorizationStore((state) => state.catalog?.permissions);
  const catalogLoaded = useAuthorizationStore((state) => state.loaded);
  const permissionGroups = useMemo(() => {
    const groups = getAssignablePermissionGroups(catalogPermissions);
    if (isSuperuser) {
      return groups;
    }

    const allowedSet = new Set(grantedPermissions);
    return groups
      .map((group) => ({
        group: group.group,
        screens: group.screens.filter((item) => allowedSet.has(item.key)),
        tabs: group.tabs.filter((item) => allowedSet.has(item.key)),
        actions: group.actions.filter((item) => allowedSet.has(item.key)),
      }))
      .filter((group) => group.screens.length > 0 || group.tabs.length > 0 || group.actions.length > 0);
  }, [catalogPermissions, grantedPermissions, isSuperuser]);
  const [users, setUsers] = useState<UserResponse[]>([]);
  const [tenantSummary, setTenantSummary] = useState<TenantCurrentSummary | null>(null);
  const [loading, setLoading] = useState(true);
  const [editorMode, setEditorMode] = useState<'create' | 'edit' | null>(null);
  const [selectedPermissionGroup, setSelectedPermissionGroup] = useState<string | null>(null);
  const [form, setForm] = useState<UserFormState>(emptyUserForm);
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState('');
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<ConfirmState | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const passwordRules = useMemo(() => [
    { label: 'En az 8 karakter', met: form.password.length >= 8 },
    { label: 'Büyük harf (A-Z)', met: /[A-Z]/.test(form.password) },
    { label: 'Küçük harf (a-z)', met: /[a-z]/.test(form.password) },
    { label: 'Özel karakter (!@#$%...)', met: /[^A-Za-z0-9]/.test(form.password) },
  ], [form.password]);

  const allPasswordRulesMet = passwordRules.every((r) => r.met);
  const canViewUsers = hasPermission(USERS_VIEW);
  const canCreateUsers = hasPermission(USERS_CREATE);
  const canUpdateUsers = hasPermission(USERS_UPDATE);
  const canToggleUserStatus = hasPermission(USERS_STATUS);
  const canDeleteUsers = hasPermission(USERS_DELETE);

  const fetchUsers = useCallback(async () => {
    if (!canViewUsers) {
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [userData, summary] = await Promise.all([getUsers(), getCurrentTenantSummary()]);
      setUsers(userData);
      setTenantSummary(summary);
    } catch {
      /* handled by interceptor */
    } finally {
      setLoading(false);
    }
  }, [canViewUsers]);

  useEffect(() => {
    if (canViewUsers) {
      void fetchUsers();
    } else {
      setLoading(false);
    }
  }, [fetchUsers, canViewUsers]);

  useEffect(() => {
    if (permissionGroups.length === 0) {
      setSelectedPermissionGroup(null);
      return;
    }

    setSelectedPermissionGroup((current) => {
      if (current && permissionGroups.some((item) => item.group === current)) {
        return current;
      }
      return permissionGroups[0]?.group ?? null;
    });
  }, [permissionGroups]);

  function resetEditor() {
    setEditorMode(null);
    setForm(emptyUserForm());
    setFormError('');
  }

  function openCreateForm() {
    if (!canCreateUsers) return;
    setEditorMode('create');
    setSelectedPermissionGroup(permissionGroups[0]?.group ?? null);
    setForm(emptyUserForm());
    setFormError('');
  }

  function openEditForm(user: UserResponse) {
    if (!canUpdateUsers) return;
    if (user.id === currentUser?.id) {
      return;
    }
    setEditorMode('edit');
    setSelectedPermissionGroup(permissionGroups[0]?.group ?? null);
    setForm({
      id: user.id,
      email: user.email,
      fullName: user.full_name,
      password: '',
      isSuperuser: user.is_superuser,
      isActive: user.is_active,
      permissions: normalizePermissionKeys(user.permissions, catalogPermissions),
    });
    setFormError('');
  }

  function togglePermission(key: string) {
    setForm((prev) => {
      const nextPermissions = prev.permissions.includes(key)
        ? prev.permissions.filter((item) => item !== key)
        : [...prev.permissions, key];

      return {
        ...prev,
        permissions: normalizePermissionKeys(nextPermissions, catalogPermissions),
      };
    });
  }

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!canCreateUsers) {
      setFormError('Kullanıcı oluşturma yetkiniz yok.');
      return;
    }

    if (!form.email.trim() || !form.fullName.trim() || !allPasswordRulesMet) {
      setFormError('Tüm alanları doğru doldurun.');
      return;
    }

    setFormLoading(true);
    try {
      await createUser({
        email: form.email.trim(),
        full_name: form.fullName.trim(),
        password: form.password,
        is_superuser: isSuperuser ? form.isSuperuser : false,
        permissions: canUpdateUsers
          ? (form.isSuperuser ? [] : normalizePermissionKeys(form.permissions, catalogPermissions))
          : [],
      });
      resetEditor();
      await fetchUsers();
    } catch (err) {
      const axiosErr = err as AxiosError<APIResponse>;
      setFormError(axiosErr.response?.data?.message || 'Kullanıcı oluşturulamadı.');
    } finally {
      setFormLoading(false);
    }
  }

  async function handleUpdate(e: FormEvent) {
    e.preventDefault();
    if (!form.id) return;

    setFormError('');
    if (!canUpdateUsers && !canToggleUserStatus) {
      setFormError('Kullanıcı güncelleme yetkiniz yok.');
      return;
    }
    if (!form.email.trim() || !form.fullName.trim()) {
      setFormError('Ad soyad ve e-posta alanları zorunludur.');
      return;
    }

    setFormLoading(true);
    try {
      await updateUser(form.id, {
        email: canUpdateUsers ? form.email.trim() : undefined,
        full_name: canUpdateUsers ? form.fullName.trim() : undefined,
        is_active: canToggleUserStatus ? form.isActive : undefined,
        is_superuser: isSuperuser && canUpdateUsers ? form.isSuperuser : undefined,
        permissions: canUpdateUsers
          ? (form.isSuperuser ? [] : normalizePermissionKeys(form.permissions, catalogPermissions))
          : undefined,
      });
      resetEditor();
      await fetchUsers();
    } catch (err) {
      setFormError(getAxiosErrorMessage(err, 'Kullanıcı güncellenemedi.'));
    } finally {
      setFormLoading(false);
    }
  }

  const visibleUsers = users.filter((user) => !(editorMode === 'edit' && form.id === user.id));
  const activePermissionGroup = permissionGroups.find((item) => item.group === selectedPermissionGroup) ?? null;
  const summaryCards = [
    {
      label: 'Toplam hak',
      value: tenantSummary?.seat_limit ?? '—',
      tone: 'bg-primary-soft text-primary',
    },
    {
      label: 'Aktif kullanıcı',
      value: tenantSummary?.active_user_count ?? '—',
      tone: 'bg-emerald-50 text-emerald-700',
    },
    {
      label: 'Pasif kullanıcı',
      value: tenantSummary?.passive_user_count ?? '—',
      tone: 'bg-slate-100 text-slate-700',
    },
    {
      label: 'Kalan hak',
      value: tenantSummary?.remaining_seats ?? '—',
      tone: 'bg-amber-50 text-amber-800',
    },
  ];

  async function handleToggleActive(user: UserResponse) {
    if (!canToggleUserStatus) return;
    const nextStatus = !user.is_active;
    setConfirmState({
      title: nextStatus ? 'Kullanıcı aktife alınsın mı?' : 'Kullanıcı pasife alınsın mı?',
      description: nextStatus
        ? 'Bu kullanıcı yeniden giriş yapabilecek. İşlemi onaylıyor musunuz?'
        : 'Pasif kullanıcı sisteme giriş yapamaz. İşlemi onaylıyor musunuz?',
      confirmLabel: nextStatus ? 'Aktife al' : 'Pasife al',
      tone: nextStatus ? 'primary' : 'danger',
      onConfirm: async () => {
        setActionLoading(`status:${user.id}`);
        try {
          await updateUser(user.id, { is_active: nextStatus });
          await fetchUsers();
          if (form.id === user.id) {
            setForm((prev) => ({ ...prev, isActive: nextStatus }));
          }
        } catch (err) {
          setFormError(getAxiosErrorMessage(err, 'Kullanıcı durumu güncellenemedi.'));
        } finally {
          setActionLoading(null);
        }
      },
    });
  }

  async function handleDelete(userId: string) {
    if (!canDeleteUsers) return;
    if (userId === currentUser?.id) return;
    setConfirmState({
      title: 'Kullanıcı silinsin mi?',
      description: 'Bu kullanıcı kaydı silinecek. İşlemi onaylıyor musunuz?',
      confirmLabel: 'Sil',
      tone: 'danger',
      onConfirm: async () => {
        setActionLoading(`delete:${userId}`);
        try {
          await deleteUser(userId);
          await fetchUsers();
        } catch (err) {
          setFormError(getAxiosErrorMessage(err, 'Kullanıcı silinemedi.'));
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
      setConfirmState(null);
    } finally {
      setConfirmLoading(false);
    }
  }

  if (!canViewUsers) {
    return (
      <Card className="mx-auto max-w-3xl rounded-[1.6rem] text-center">
        <h2 className="text-lg font-semibold text-text-heading">Bu alanı görüntüleyemiyorsunuz</h2>
      </Card>
    );
  }

  if (!catalogLoaded) {
    return (
      <Card className="mx-auto max-w-3xl rounded-[1.6rem] text-center">
        <h2 className="text-lg font-semibold text-text-heading">Yükleniyor</h2>
      </Card>
    );
  }

  return (
    <div className="space-y-8 max-w-4xl">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
          <div className="space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
              <Sparkles className="h-3.5 w-3.5" />
              Ekip yönetimi
            </span>
            <div>
              <h1 className="text-2xl font-semibold">Kullanıcılar</h1>
              <p className="mt-1 max-w-2xl text-sm leading-6 text-white/76">
                Şirketinize ait kullanıcıları yönetin, yeni hesap açın ve erişim alanlarını daha düzenli
                bir panelde izleyin.
              </p>
            </div>
          </div>
        </div>
      </div>

      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3 rounded-[1.4rem] border border-primary/10 bg-white/75 px-4 py-3 shadow-[0_16px_40px_rgba(8,31,72,0.08)]">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <UsersRound className="h-5 w-5" />
          </div>
          <div>
            <p className="text-sm font-semibold text-text-heading">Ekip bilgileri</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={fetchUsers} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          {canCreateUsers && (
            <Button onClick={openCreateForm}>
              <UserPlus className="h-4 w-4" />
              Yeni Kullanıcı
            </Button>
          )}
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {summaryCards.map((item) => (
          <Card key={item.label} className="rounded-[1.5rem] border border-border/80 p-5">
            <div className={`inline-flex rounded-xl px-3 py-1 text-xs font-semibold ${item.tone}`}>
              {item.label}
            </div>
            <p className="mt-4 text-3xl font-semibold tracking-tight text-text-heading">
              {loading ? '…' : item.value}
            </p>
          </Card>
        ))}
      </div>

      {editorMode && (
        <Card className="rounded-[1.6rem]">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="text-lg font-semibold text-text-heading">
              {editorMode === 'create' ? 'Kullanıcı Oluştur' : 'Kullanıcı Düzenle'}
            </h2>
            <Button variant="ghost" type="button" onClick={resetEditor}>
              İptal
            </Button>
          </div>
          {formError && (
            <div className="mb-4 rounded-lg bg-error/8 border border-error/20 px-4 py-3 text-sm text-error" role="alert">
              {formError}
            </div>
          )}
          {tenantSummary && (
            <div className="mb-4 rounded-2xl border border-primary/10 bg-primary-soft/35 px-4 py-3 text-sm text-text-body">
              Bu şirkette <span className="font-semibold text-text-heading">{tenantSummary.active_user_count}</span> aktif,
              <span className="font-semibold text-text-heading"> {tenantSummary.passive_user_count}</span> pasif kullanıcı var.
              Kalan kullanılabilir hak:
              <span className="font-semibold text-text-heading"> {tenantSummary.remaining_seats}</span>.
            </div>
          )}
          <form onSubmit={editorMode === 'create' ? handleCreate : handleUpdate} className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Ad Soyad"
              placeholder="Ad Soyad"
              value={form.fullName}
              onChange={(e) => setForm((prev) => ({ ...prev, fullName: e.target.value }))}
            />
            <Input
              label="E-posta"
              type="email"
              placeholder="kullanici@sirket.com"
              value={form.email}
              onChange={(e) => setForm((prev) => ({ ...prev, email: e.target.value }))}
            />
            {isSuperuser && canUpdateUsers && (
              <label className="flex items-center gap-2 rounded-xl border border-border bg-slate-50/70 px-4 py-3 text-sm text-text-body">
                <input
                  type="checkbox"
                  checked={form.isSuperuser}
                  onChange={(e) =>
                    setForm((prev) => ({
                      ...prev,
                      isSuperuser: e.target.checked,
                      permissions: e.target.checked ? [] : prev.permissions,
                    }))
                  }
                />
                Yönetici yetkisi ver
              </label>
            )}
            {editorMode === 'edit' && canToggleUserStatus && (
              <label className="flex items-center gap-2 rounded-xl border border-border bg-slate-50/70 px-4 py-3 text-sm text-text-body">
                <input
                  type="checkbox"
                  checked={form.isActive}
                  onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
                  disabled={form.id === currentUser?.id}
                />
                Kullanıcı aktif
              </label>
            )}
            {editorMode === 'create' && (
              <div className="sm:col-span-2">
                <Input
                  label="Şifre"
                  type="password"
                  placeholder="En az 8 karakter"
                  value={form.password}
                  onChange={(e) => setForm((prev) => ({ ...prev, password: e.target.value }))}
                />
                {form.password.length > 0 && (
                  <ul className="mt-2 space-y-1">
                    {passwordRules.map((rule) => (
                      <li key={rule.label} className="flex items-center gap-2 text-xs">
                        {rule.met ? (
                          <Check className="h-3.5 w-3.5 text-success" />
                        ) : (
                          <X className="h-3.5 w-3.5 text-text-muted" />
                        )}
                        <span className={rule.met ? 'text-success' : 'text-text-muted'}>
                          {rule.label}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            )}
            {canUpdateUsers && (
              <div className="sm:col-span-2 rounded-[1.3rem] border border-border bg-white/70 p-4">
              <div className="mb-3">
                <p className="font-semibold text-text-heading">Sekme ve işlem izinleri</p>
              </div>

              {form.isSuperuser ? (
                <div className="rounded-xl border border-primary/15 bg-primary-soft/40 px-4 py-3 text-sm text-primary">
                  Yönetici hesapları tüm ekran ve işlemlere otomatik erişir.
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="flex flex-wrap gap-2">
                    {permissionGroups.map((group) => (
                      <button
                        key={group.group}
                        type="button"
                        onClick={() => setSelectedPermissionGroup(group.group)}
                        className={
                          selectedPermissionGroup === group.group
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
                          <div key={section.title} className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
                            <p className="mb-3 text-sm font-semibold text-text-heading">{section.title}</p>
                            <div className="space-y-3">
                              {section.items.map((permission) => (
                                <label key={permission.key} className="flex items-start gap-3 text-sm text-text-body">
                                  <input
                                    type="checkbox"
                                    checked={form.permissions.includes(permission.key)}
                                    onChange={() => togglePermission(permission.key)}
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
                            Bu bölüm için seçim bulunmuyor.
                          </div>
                        )}
                    </div>
                  )}
                  {!activePermissionGroup && (
                    <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-text-body">
                      Gösterilecek alan bulunamadı.
                    </div>
                  )}
                </div>
              )}
              </div>
            )}
            <div className="sm:col-span-2 flex justify-end gap-2">
              <Button type="submit" loading={formLoading}>
                {editorMode === 'create' ? 'Oluştur' : 'Kaydet'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* Kullanıcı listesi */}
      {loading ? (
        <Card className="rounded-[1.6rem]">
          <p className="text-sm text-text-muted text-center py-4">Yükleniyor...</p>
        </Card>
      ) : visibleUsers.length === 0 ? (
        <Card className="rounded-[1.6rem]">
          <p className="text-sm text-text-muted text-center py-4">Henüz kullanıcı yok.</p>
        </Card>
      ) : (
        <div className="space-y-2">
          {visibleUsers.map((user) => {
            return (
              <Card key={user.id} className="metric-card rounded-[1.5rem]">
                <div className="flex gap-4">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary text-sm font-semibold">
                    {user.full_name.charAt(0).toUpperCase()}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <p className="font-medium text-text-heading truncate">{user.full_name}</p>
                      {user.is_superuser && (
                        <span className="inline-flex items-center gap-1 rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">
                          <Shield className="h-3 w-3" />
                          Yönetici
                        </span>
                      )}
                    </div>
                    <p className="text-sm text-text-body truncate">{user.email}</p>
                    <p className="mt-1 text-xs text-text-muted">
                      {user.is_active ? 'Aktif kullanıcı' : 'Pasif kullanıcı'}
                    </p>

                  </div>
                  <div className="shrink-0 flex items-center gap-2 self-start">
                    {canUpdateUsers && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => openEditForm(user)}
                        disabled={user.id === currentUser?.id}
                      >
                        <Pencil className="h-4 w-4" />
                        {user.id === currentUser?.id ? 'Kendi hesabın' : 'Düzenle'}
                      </Button>
                    )}
                    {user.id !== currentUser?.id && canToggleUserStatus && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleToggleActive(user)}
                        loading={actionLoading === `status:${user.id}`}
                        className={user.is_active ? 'text-amber-700 hover:bg-amber-50 hover:text-amber-800' : 'text-emerald-700 hover:bg-emerald-50 hover:text-emerald-800'}
                        aria-label={`${user.full_name} durumunu değiştir`}
                      >
                        <Power className="h-4 w-4" />
                        {user.is_active ? 'Pasife al' : 'Aktife al'}
                      </Button>
                    )}
                    {user.id !== currentUser?.id && canDeleteUsers && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => handleDelete(user.id)}
                        loading={actionLoading === `delete:${user.id}`}
                        className="text-error hover:bg-error/8 hover:text-error"
                        aria-label={`${user.full_name} kullanıcısını sil`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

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
    </div>
  );
}
