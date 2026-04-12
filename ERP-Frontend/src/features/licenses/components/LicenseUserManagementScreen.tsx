'use client';

import { useCallback, useEffect, useMemo, useState, type Dispatch, type FormEvent, type SetStateAction } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  ArrowLeft,
  ChevronDown,
  KeyRound,
  Pencil,
  Plus,
  Power,
  RefreshCw,
  Save,
  Settings2,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import type { AxiosError } from 'axios';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import Input from '@/components/ui/Input';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { normalizePermissionKeys } from '@/features/authorization/permissionRegistry';
import { getCurrentLicenseState } from '@/features/licenses/services/licenseApi';
import { createUser, deleteUser, getUsers, updateUser, type UserUpdatePayload } from '@/features/users/services/userApi';
import type { APIResponse, LicenseCurrentStateResponse, PackageQuoteLineResponse, UserResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type ViewMode = 'create' | 'permissions';

type CreateFormState = {
  email: string;
  fullName: string;
  password: string;
};

function emptyCreateForm(): CreateFormState {
  return { email: '', fullName: '', password: '' };
}

function broadcastPermissionUpdate() {
  if (typeof window === 'undefined') return;
  window.localStorage.setItem('runerp-permissions-updated', String(Date.now()));
}

/** Backend `validate_password_strength` ile uyumlu (8–128, küçük/büyük/rakam/özel). */
const ADMIN_PASSWORD_OK =
  /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]).{8,128}$/;

export default function LicenseUserManagementScreen({ view }: { view: ViewMode }) {
  const router = useRouter();
  const currentUser = useAuthStore((s) => s.user);
  const loadCatalog = useAuthorizationStore((s) => s.loadCatalog);
  const [users, setUsers] = useState<UserResponse[]>([]);
  const [licenseState, setLicenseState] = useState<LicenseCurrentStateResponse | null>(null);
  const [expandedUserId, setExpandedUserId] = useState<string | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState<CreateFormState>(emptyCreateForm);
  const [createPermissionDraft, setCreatePermissionDraft] = useState<string[]>([]);
  const [editPermissionDraft, setEditPermissionDraft] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');
  const [createLoading, setCreateLoading] = useState(false);
  const [saveLoading, setSaveLoading] = useState(false);
  const [confirmUser, setConfirmUser] = useState<UserResponse | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<UserResponse | null>(null);
  const [deleteLoading, setDeleteLoading] = useState(false);
  const [accountEditUser, setAccountEditUser] = useState<UserResponse | null>(null);
  const [editFullName, setEditFullName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editPassword2, setEditPassword2] = useState('');
  const [accountEditLoading, setAccountEditLoading] = useState(false);
  const [accountEditError, setAccountEditError] = useState('');
  /** Başlangıç yetkileri: grup adları — açık olanlar (varsayılan: hepsi kapalı). */
  const [createGroupExpanded, setCreateGroupExpanded] = useState<Set<string>>(new Set());

  const availableItems = useMemo(() => licenseState?.available_items ?? [], [licenseState?.available_items]);
  const hasActiveCompanyLicense = Boolean(licenseState?.company_license);
  const totalSeatCount = licenseState?.company_license?.seat_count ?? licenseState?.requested_user_count ?? 0;
  const remainingSeatCount = licenseState?.remaining_seat_count ?? 0;
  const canAddSeatUser = hasActiveCompanyLicense && remainingSeatCount > 0;

  const assignableUsers = useMemo(() => users.filter((user) => !user.is_primary_admin), [users]);
  const activeUserCount = useMemo(() => assignableUsers.filter((user) => user.is_active).length, [assignableUsers]);
  const passiveUserCount = Math.max(assignableUsers.length - activeUserCount, 0);

  const itemsByGroup = useMemo(() => {
    const map = new Map<string, PackageQuoteLineResponse[]>();
    for (const item of availableItems) {
      const group = item.group || 'Diğer';
      const bucket = map.get(group) ?? [];
      bucket.push(item);
      map.set(group, bucket);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0], 'tr'));
  }, [availableItems]);

  const expandedUser = useMemo(
    () => assignableUsers.find((user) => user.id === expandedUserId) ?? null,
    [assignableUsers, expandedUserId],
  );

  const normalizedExpandedUserPermissions = useMemo(
    () => normalizePermissionKeys(expandedUser?.permissions ?? []),
    [expandedUser?.permissions],
  );

  const hasUnsavedEditChanges = useMemo(
    () =>
      JSON.stringify(normalizePermissionKeys(editPermissionDraft)) !== JSON.stringify(normalizedExpandedUserPermissions),
    [editPermissionDraft, normalizedExpandedUserPermissions],
  );

  const fetchData = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [userRows, state] = await Promise.all([getUsers(), getCurrentLicenseState()]);
      setUsers(userRows);
      setLicenseState(state);
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Bilgiler yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshPage = useCallback(async () => {
    await Promise.all([fetchData(), loadCatalog(true).catch(() => undefined)]);
  }, [fetchData, loadCatalog]);

  useEffect(() => {
    if (!currentUser?.is_primary_admin) return;
    void fetchData();
  }, [currentUser?.is_primary_admin, fetchData]);

  useEffect(() => {
    if (!assignableUsers.length) {
      setExpandedUserId(null);
      setEditPermissionDraft([]);
      return;
    }
    if (expandedUserId && !assignableUsers.some((user) => user.id === expandedUserId)) {
      setExpandedUserId(null);
      setEditPermissionDraft([]);
    }
  }, [assignableUsers, expandedUserId]);

  useEffect(() => {
    if (!expandedUser) return;
    setEditPermissionDraft(normalizePermissionKeys(expandedUser.permissions));
  }, [expandedUser]);

  function togglePermissionDraft(
    setter: Dispatch<SetStateAction<string[]>>,
    permissionKey: string,
    checked: boolean,
  ) {
    setter((prev) => {
      const next = new Set(prev);
      if (checked) {
        next.add(permissionKey);
      } else {
        next.delete(permissionKey);
      }
      return normalizePermissionKeys([...next]);
    });
  }

  function setGroupPermissions(
    setter: Dispatch<SetStateAction<string[]>>,
    groupItems: PackageQuoteLineResponse[],
    selectAll: boolean,
  ) {
    setter((prev) => {
      const keys = new Set(groupItems.map((i) => i.permission_key));
      const next = new Set(prev);
      if (selectAll) {
        keys.forEach((k) => next.add(k));
      } else {
        keys.forEach((k) => next.delete(k));
      }
      return normalizePermissionKeys([...next]);
    });
  }

  async function handleCreateUser(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');
    if (!hasActiveCompanyLicense) {
      setError('Aktif lisansınız olmadan yeni kullanıcı ekleyemezsiniz.');
      return;
    }
    if (remainingSeatCount <= 0) {
      setError('Kullanıcı hakkınız kalmamıştır.');
      return;
    }
    if (!createForm.email.trim() || !createForm.fullName.trim() || !createForm.password.trim()) {
      setError('Lütfen tüm alanları doldurun.');
      return;
    }
    setCreateLoading(true);
    try {
      await createUser({
        email: createForm.email.trim(),
        full_name: createForm.fullName.trim(),
        password: createForm.password,
        is_superuser: false,
        permissions: normalizePermissionKeys(createPermissionDraft),
      });
      await refreshPage();
      setCreateForm(emptyCreateForm());
      setCreatePermissionDraft([]);
      setCreateOpen(false);
      setSuccess('Kullanıcı oluşturuldu; tanımladığınız yetkiler hesaba işlendi.');
      broadcastPermissionUpdate();
      router.push('/dashboard/license/users/permissions');
    } catch (err) {
      const axiosErr = err as AxiosError<APIResponse>;
      setError(axiosErr.response?.data?.message || 'Kullanıcı oluşturulamadı.');
    } finally {
      setCreateLoading(false);
    }
  }

  async function savePermissions(user: UserResponse) {
    if (user.is_primary_admin || !hasActiveCompanyLicense) return;
    setSaveLoading(true);
    setError('');
    setSuccess('');
    try {
      const updated = await updateUser(user.id, {
        permissions: normalizePermissionKeys(editPermissionDraft),
      });
      setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setEditPermissionDraft(normalizePermissionKeys(updated.permissions));
      setSuccess('Yetkiler kaydedildi; değişiklikler kısa süre içinde geçerli olur.');
      broadcastPermissionUpdate();
      await loadCatalog(true).catch(() => undefined);
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Yetkiler kaydedilemedi.'));
    } finally {
      setSaveLoading(false);
    }
  }

  async function confirmToggleStatus() {
    if (!confirmUser) return;
    setConfirmLoading(true);
    try {
      const updated = await updateUser(confirmUser.id, { is_active: !confirmUser.is_active });
      setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      setSuccess(updated.is_active ? 'Kullanıcı hesabı etkinleştirildi.' : 'Kullanıcı hesabı devre dışı bırakıldı.');
      setConfirmUser(null);
      broadcastPermissionUpdate();
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kullanıcı durumu güncellenemedi.'));
    } finally {
      setConfirmLoading(false);
    }
  }

  async function confirmDeleteUser() {
    if (!deleteTarget) return;
    setDeleteLoading(true);
    setError('');
    setSuccess('');
    try {
      await deleteUser(deleteTarget.id);
      setUsers((prev) => prev.filter((u) => u.id !== deleteTarget.id));
      if (expandedUserId === deleteTarget.id) {
        setExpandedUserId(null);
        setEditPermissionDraft([]);
      }
      setDeleteTarget(null);
      setSuccess('Kullanıcı kaldırıldı.');
      broadcastPermissionUpdate();
      await loadCatalog(true).catch(() => undefined);
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kullanıcı silinemedi.'));
    } finally {
      setDeleteLoading(false);
    }
  }

  function openAccountEdit(user: UserResponse) {
    setAccountEditError('');
    setEditFullName(user.full_name);
    setEditEmail(user.email);
    setEditPassword('');
    setEditPassword2('');
    setAccountEditUser(user);
  }

  function closeAccountEdit() {
    setAccountEditUser(null);
    setAccountEditError('');
    setEditPassword('');
    setEditPassword2('');
  }

  async function submitAccountEdit() {
    if (!accountEditUser) return;
    const origEmail = accountEditUser.email.trim().toLowerCase();
    const nextEmail = editEmail.trim().toLowerCase();
    const emailChanged = nextEmail !== origEmail;
    const fullNameChanged = editFullName.trim() !== accountEditUser.full_name.trim();

    if (emailChanged) {
      if (!editPassword || editPassword !== editPassword2) {
        setAccountEditError('E-posta değişince yeni şifre girmeniz ve iki alanın eşleşmesi gerekir.');
        return;
      }
      if (!ADMIN_PASSWORD_OK.test(editPassword)) {
        setAccountEditError(
          'Şifre en az 8 karakter; küçük harf, büyük harf, rakam ve özel karakter içermelidir.',
        );
        return;
      }
    } else if (editPassword || editPassword2) {
      if (editPassword !== editPassword2) {
        setAccountEditError('Şifre alanları eşleşmiyor.');
        return;
      }
      if (!ADMIN_PASSWORD_OK.test(editPassword)) {
        setAccountEditError(
          'Şifre en az 8 karakter; küçük harf, büyük harf, rakam ve özel karakter içermelidir.',
        );
        return;
      }
    }

    if (!emailChanged && !fullNameChanged && !editPassword) {
      setAccountEditError('Değişiklik yok.');
      return;
    }

    setAccountEditLoading(true);
    setAccountEditError('');
    try {
      const payload: UserUpdatePayload = {};
      if (fullNameChanged) payload.full_name = editFullName.trim();
      if (emailChanged) {
        payload.email = editEmail.trim();
        payload.new_password = editPassword;
      } else if (editPassword) {
        payload.new_password = editPassword;
      }
      const updated = await updateUser(accountEditUser.id, payload);
      setUsers((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
      if (expandedUserId === updated.id) {
        setEditPermissionDraft(normalizePermissionKeys(updated.permissions));
      }
      setSuccess(
        emailChanged
          ? 'E-posta ve şifre güncellendi; kullanıcı yeni adres ile giriş yapmalıdır.'
          : editPassword
            ? 'Şifre güncellendi.'
            : 'Bilgiler güncellendi.',
      );
      closeAccountEdit();
      broadcastPermissionUpdate();
    } catch (err) {
      setAccountEditError(getAxiosErrorMessage(err, 'Kaydedilemedi.'));
    } finally {
      setAccountEditLoading(false);
    }
  }

  function toggleCreateGroupExpanded(group: string) {
    setCreateGroupExpanded((prev) => {
      const next = new Set(prev);
      if (next.has(group)) next.delete(group);
      else next.add(group);
      return next;
    });
  }

  function renderPermissionGroups(
    draft: string[],
    setter: Dispatch<SetStateAction<string[]>>,
    disabled: boolean,
    modeKey: string,
    options?: { collapseGroups?: boolean },
  ) {
    const collapseGroups = Boolean(options?.collapseGroups);

    if (!availableItems.length) {
      return <p className="text-sm text-text-muted">Atanabilir modül bulunmuyor.</p>;
    }

    return (
      <div className="space-y-3">
        {itemsByGroup.map(([group, items]) => {
          const allInGroupSelected =
            items.length > 0 && items.every((item) => draft.includes(item.permission_key));
          const isGroupOpen = !collapseGroups || createGroupExpanded.has(group);

          const groupBody = (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                {!collapseGroups && (
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">{group}</p>
                )}
                <div className="ml-auto flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={disabled || items.length === 0}
                    onClick={() => setGroupPermissions(setter, items, !allInGroupSelected)}
                    className="rounded-full border border-primary/20 bg-primary-soft/50 px-3 py-1 text-[11px] font-semibold text-primary transition hover:bg-primary-soft disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {allInGroupSelected ? 'Tümünü kaldır' : 'Tümünü seç'}
                  </button>
                  <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[11px] font-semibold text-slate-600">
                    {items.length} kalem
                  </span>
                </div>
              </div>
              <div className="grid gap-3 xl:grid-cols-2">
                {items.map((item) => {
                  const checked = draft.includes(item.permission_key);
                  return (
                    <label
                      key={`${modeKey}-${item.item_id}`}
                      className={cn(
                        'flex cursor-pointer items-start gap-3 rounded-2xl border px-4 py-4 text-sm transition-all',
                        checked
                          ? 'border-primary/30 bg-primary-soft/30 shadow-[0_10px_24px_rgba(0,102,204,0.08)]'
                          : 'border-slate-200 bg-white hover:border-primary/18',
                        disabled && 'cursor-not-allowed opacity-65',
                      )}
                    >
                      <input
                        type="checkbox"
                        className="mt-0.5 h-4 w-4 rounded border-border text-primary"
                        checked={checked}
                        disabled={disabled}
                        onChange={(e) => togglePermissionDraft(setter, item.permission_key, e.target.checked)}
                      />
                      <span className="min-w-0">
                        <span className="block font-medium leading-snug text-text-heading">{item.label}</span>
                        <span className="mt-1 block text-xs text-text-muted">{item.package_name}</span>
                      </span>
                    </label>
                  );
                })}
              </div>
            </>
          );

          if (!collapseGroups) {
            return (
              <div key={`${modeKey}-${group}`} className="space-y-3">
                {groupBody}
              </div>
            );
          }

          return (
            <div
              key={`${modeKey}-${group}`}
              className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm"
            >
              <button
                type="button"
                onClick={() => toggleCreateGroupExpanded(group)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-slate-50"
              >
                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-text-muted">{group}</span>
                <ChevronDown
                  className={cn('h-4 w-4 shrink-0 text-text-muted transition-transform', isGroupOpen && 'rotate-180')}
                />
              </button>
              {isGroupOpen && <div className="space-y-3 border-t border-slate-100 px-4 pb-4 pt-3">{groupBody}</div>}
            </div>
          );
        })}
      </div>
    );
  }

  if (!currentUser?.is_primary_admin) {
    return (
      <Card className="mx-auto max-w-lg rounded-[1.5rem] text-center">
        <p className="text-sm text-text-body">Bu bölüme yalnızca şirket yöneticisi erişebilir.</p>
      </Card>
    );
  }

  return (
    <div className="mx-auto max-w-7xl space-y-8">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <Link
          href="/dashboard/license/management"
          className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
        >
          <ArrowLeft className="h-4 w-4" />
          Lisans özetine dön
        </Link>
        <Button type="button" variant="secondary" onClick={() => void refreshPage()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      <div className="page-banner rounded-[1.85rem] p-8 text-white">
        <div className="relative z-10 flex flex-col gap-5 xl:flex-row xl:items-end xl:justify-between">
          <div className="space-y-3">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/85">
              <Users className="h-3.5 w-3.5" />
              Kullanıcı yönetimi
            </span>
            <div>
              <h1 className="text-3xl font-semibold tracking-tight">Kullanıcı oluşturma ve yetkilendirme</h1>
              <p className="mt-2 max-w-2xl text-sm leading-relaxed text-white/80">
                Lisans kapsamınızdaki kullanıcı haklarını takip edin; yeni personeli ekleyin, diğer sekmede durum ve
                erişim yetkilerini yönetin.
              </p>
            </div>
          </div>
          <div className="grid gap-3 sm:grid-cols-4">
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-sm text-white/90">
              <p className="text-xs uppercase tracking-[0.16em] text-white/70">Toplam hak</p>
              <p className="mt-1 text-xl font-semibold">{totalSeatCount}</p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-sm text-white/90">
              <p className="text-xs uppercase tracking-[0.16em] text-white/70">Aktif</p>
              <p className="mt-1 text-xl font-semibold">{activeUserCount}</p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-sm text-white/90">
              <p className="text-xs uppercase tracking-[0.16em] text-white/70">Pasif</p>
              <p className="mt-1 text-xl font-semibold">{passiveUserCount}</p>
            </div>
            <div className="rounded-2xl border border-white/15 bg-white/10 px-4 py-3 text-sm text-white/90">
              <p className="text-xs uppercase tracking-[0.16em] text-white/70">Kalan</p>
              <p className="mt-1 text-xl font-semibold">{remainingSeatCount}</p>
            </div>
          </div>
        </div>
      </div>

      {error && <div className="rounded-xl border border-error/25 bg-error/8 px-4 py-3 text-sm text-error">{error}</div>}
      {success && <div className="rounded-xl border border-success/25 bg-success/8 px-4 py-3 text-sm text-success">{success}</div>}

      <div className="flex flex-wrap gap-2">
        <Link
          href="/dashboard/license/users/create"
          className={cn(
            'inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all',
            view === 'create'
              ? 'bg-primary text-white shadow-[0_12px_26px_rgba(0,102,204,0.28)]'
              : 'border border-border bg-white text-text-body hover:bg-primary-soft',
          )}
        >
          <Plus className="h-4 w-4" />
          Kullanıcı oluştur
        </Link>
        <Link
          href="/dashboard/license/users/permissions"
          className={cn(
            'inline-flex items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition-all',
            view === 'permissions'
              ? 'bg-primary text-white shadow-[0_12px_26px_rgba(0,102,204,0.28)]'
              : 'border border-border bg-white text-text-body hover:bg-primary-soft',
          )}
        >
          <Settings2 className="h-4 w-4" />
          Kullanıcılar ve yetkiler
        </Link>
      </div>

      {passiveUserCount > 0 && (
        <Card className="rounded-[1.35rem] border border-amber-200/90 bg-amber-50/90">
          <p className="text-sm leading-relaxed text-text-heading">
            <span className="font-semibold">Pasif kullanıcılar da kullanıcı hakkınızdan sayılır.</span> Yer açmak için
            kullanıcıyı silmeniz gerekir; pasif yapmak yalnızca girişi kapatır, kotayı boşaltmaz.
          </p>
          <Link
            href="/dashboard/license/seats"
            className="mt-3 inline-flex text-sm font-semibold text-primary hover:underline"
          >
            Kullanıcı hakkı azaltma ve özet →
          </Link>
        </Card>
      )}

      {!hasActiveCompanyLicense && !loading && (
        <Card className="rounded-[1.6rem] border border-dashed border-primary/25 bg-primary-soft/20">
          <h2 className="text-base font-semibold text-text-heading">Lisans etkin değil</h2>
          <p className="mt-2 text-sm leading-relaxed text-text-body">
            Şirket lisansınız etkinleşene kadar yeni kullanıcı ekleme ve modül yetkisi atama kullanılamaz.
          </p>
        </Card>
      )}

      {view === 'create' ? (
        <Card className="rounded-[1.6rem]">
          <div className="flex flex-col gap-4 xl:flex-row xl:items-center xl:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
                <Plus className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-text-heading">Yeni kullanıcı</h2>
                <p className="text-sm text-text-muted">
                  Formu doldurarak personeli ekleyin; aynı adımda erişeceği modülleri seçebilirsiniz. Mevcut
                  kullanıcıların adı, e-postası veya şifresi için{' '}
                  <strong className="text-text-heading">Kullanıcılar ve yetkiler</strong> sekmesinde{' '}
                  <strong className="text-text-heading">Hesap bilgileri</strong>ni kullanın.
                </p>
              </div>
            </div>
            <div className="flex w-full flex-col items-stretch gap-2 xl:w-auto xl:items-end">
              <Button
                type="button"
                onClick={() => setCreateOpen((prev) => !prev)}
                disabled={!canAddSeatUser}
                title={
                  !hasActiveCompanyLicense
                    ? 'Aktif lisans gerekir'
                    : remainingSeatCount <= 0
                      ? 'Kullanıcı hakkınız kalmamıştır'
                      : undefined
                }
              >
                <Plus className={cn('h-4 w-4 transition-transform', createOpen && 'rotate-45')} />
                {createOpen ? 'Formu kapat' : 'Yeni kullanıcı ekle'}
              </Button>
              {hasActiveCompanyLicense && remainingSeatCount <= 0 && (
                <p className="max-w-sm text-right text-sm text-amber-800 xl:text-right">
                  Kullanıcı hakkınız kalmamıştır. Yeni kullanıcı eklemek için kullanıcı hakkı satın alın veya pasif olmayan
                  kullanıcıları kaldırın.
                </p>
              )}
            </div>
          </div>

          {createOpen && (
            <form className="mt-6 space-y-6" onSubmit={handleCreateUser}>
              <div className="grid gap-4 xl:grid-cols-[1fr_1fr_1fr_auto]">
                <Input
                  label="Ad Soyad"
                  value={createForm.fullName}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, fullName: e.target.value }))}
                />
                <Input
                  label="E-posta"
                  type="email"
                  value={createForm.email}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, email: e.target.value }))}
                />
                <Input
                  label="Geçici şifre"
                  type="password"
                  value={createForm.password}
                  onChange={(e) => setCreateForm((prev) => ({ ...prev, password: e.target.value }))}
                />
                <div className="flex items-end">
                  <Button type="submit" loading={createLoading} disabled={!canAddSeatUser} className="w-full xl:w-auto">
                    <Plus className="h-4 w-4" />
                    Oluştur
                  </Button>
                </div>
              </div>

              <div className="rounded-[1.35rem] border border-slate-200 bg-slate-50/65 p-4">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
                    <KeyRound className="h-4.5 w-4.5" />
                  </div>
                  <div>
                    <p className="font-semibold text-text-heading">Başlangıç yetkileri</p>
                    <p className="text-sm text-text-muted">
                      Modül gruplarını genişleterek seçim yapın; işaretlediğiniz modüller hesap açılır açılmaz atanır.
                    </p>
                  </div>
                </div>
                <div className="mt-5">
                  {renderPermissionGroups(createPermissionDraft, setCreatePermissionDraft, !canAddSeatUser, 'create', {
                    collapseGroups: true,
                  })}
                </div>
              </div>
            </form>
          )}
        </Card>
      ) : (
        <Card className="rounded-[1.6rem]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-violet-100 text-violet-700">
              <Settings2 className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-text-heading">Kullanıcılar ve yetkiler</h2>
              <p className="text-sm text-text-muted">
                Hesap durumunu yönetin, erişim yetkilerini güncelleyin ve kaydedin.
              </p>
            </div>
          </div>

          <div className="mt-6 space-y-4">
            {assignableUsers.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/70 p-4 text-sm text-text-muted">
                Listelenecek kullanıcı bulunmuyor.
              </div>
            ) : (
              assignableUsers.map((user) => {
                const open = expandedUserId === user.id;
                const userPermissions = normalizePermissionKeys(user.permissions);
                return (
                  <div key={user.id} className="overflow-hidden rounded-[1.4rem] border border-slate-200 bg-white">
                    <button
                      type="button"
                      onClick={() => setExpandedUserId((prev) => (prev === user.id ? null : user.id))}
                      className="flex w-full items-center justify-between gap-4 px-5 py-4 text-left"
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-text-heading">{user.full_name}</p>
                        <p className="truncate text-sm text-text-body">{user.email}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className={cn('rounded-full px-2.5 py-0.5 text-xs font-medium', user.is_active ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-200 text-slate-700')}>
                          {user.is_active ? 'Aktif' : 'Pasif'}
                        </span>
                        <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-medium text-primary">
                          {userPermissions.length} yetki
                        </span>
                        <ChevronDown className={cn('h-4 w-4 text-text-muted transition-transform', open && 'rotate-180')} />
                      </div>
                    </button>

                    {open && (
                      <div className="border-t border-slate-100 px-5 py-5">
                        <div className="mb-5 flex flex-wrap gap-2">
                          {hasUnsavedEditChanges && (
                            <span className="rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
                              Kaydedilmemiş değişiklik
                            </span>
                          )}
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            disabled={!expandedUser || !hasUnsavedEditChanges || saveLoading}
                            onClick={() => setEditPermissionDraft(normalizePermissionKeys(user.permissions))}
                          >
                            Sıfırla
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            loading={saveLoading}
                            disabled={!user.is_active || !hasActiveCompanyLicense || !hasUnsavedEditChanges}
                            onClick={() => void savePermissions(user)}
                          >
                            <Save className="h-4 w-4" />
                            Kaydet
                          </Button>
                          <Button type="button" variant="secondary" size="sm" onClick={() => openAccountEdit(user)}>
                            <Pencil className="h-4 w-4" />
                            Hesap bilgileri
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            onClick={() => {
                              setDeleteTarget(null);
                              setConfirmUser(user);
                            }}
                          >
                            <Power className="h-4 w-4" />
                            {user.is_active ? 'Pasife al' : 'Aktife al'}
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-error hover:bg-error/10 hover:text-error"
                            onClick={() => {
                              setConfirmUser(null);
                              setDeleteTarget(user);
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                            Sil
                          </Button>
                        </div>

                        {renderPermissionGroups(
                          open ? editPermissionDraft : userPermissions,
                          setEditPermissionDraft,
                          !user.is_active || !hasActiveCompanyLicense,
                          `edit-${user.id}`,
                        )}
                      </div>
                    )}
                  </div>
                );
              })
            )}
          </div>
        </Card>
      )}

      {accountEditUser && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="account-edit-title"
          onClick={() => !accountEditLoading && closeAccountEdit()}
        >
          <Card
            className="w-full max-w-lg rounded-[1.6rem] border border-border/80 bg-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h2 id="account-edit-title" className="text-lg font-semibold text-text-heading">
                  Hesap bilgileri
                </h2>
                <p className="mt-1 text-sm text-text-muted">
                  {accountEditUser.full_name} — aynı kullanıcı kaydı güncellenir; geçmiş işlemler kullanıcıya bağlı kalır.
                </p>
              </div>
              <button
                type="button"
                className="rounded-xl p-2 text-text-muted transition hover:bg-slate-100"
                aria-label="Kapat"
                disabled={accountEditLoading}
                onClick={() => closeAccountEdit()}
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <p className="mt-4 rounded-xl border border-primary/15 bg-primary-soft/35 px-3 py-2 text-xs leading-relaxed text-text-body">
              E-postayı değiştirirseniz <strong className="text-text-heading">yeni şifre zorunludur</strong>; eski
              e-posta ile giriş yapılamaz. Yeni adres ve şifre ile oturum açılır.
            </p>

            <div className="mt-5 space-y-4">
              <Input
                label="Ad Soyad"
                value={editFullName}
                onChange={(e) => setEditFullName(e.target.value)}
                disabled={accountEditLoading}
              />
              <Input
                label="E-posta"
                type="email"
                autoComplete="off"
                value={editEmail}
                onChange={(e) => setEditEmail(e.target.value)}
                disabled={accountEditLoading}
              />
              <Input
                label={
                  editEmail.trim().toLowerCase() !== accountEditUser.email.trim().toLowerCase()
                    ? 'Yeni şifre (zorunlu)'
                    : 'Yeni şifre (isteğe bağlı — sıfırlamak için doldurun)'
                }
                type="password"
                autoComplete="new-password"
                value={editPassword}
                onChange={(e) => setEditPassword(e.target.value)}
                disabled={accountEditLoading}
              />
              <Input
                label="Yeni şifre tekrar"
                type="password"
                autoComplete="new-password"
                value={editPassword2}
                onChange={(e) => setEditPassword2(e.target.value)}
                disabled={accountEditLoading}
              />
              {accountEditError && (
                <p className="text-sm text-error">{accountEditError}</p>
              )}
            </div>

            <div className="mt-6 flex justify-end gap-2">
              <Button type="button" variant="secondary" disabled={accountEditLoading} onClick={() => closeAccountEdit()}>
                Vazgeç
              </Button>
              <Button type="button" loading={accountEditLoading} onClick={() => void submitAccountEdit()}>
                Kaydet
              </Button>
            </div>
          </Card>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(confirmUser)}
        title={
          confirmUser
            ? confirmUser.is_active
              ? 'Kullanıcı devre dışı bırakılsın mı?'
              : 'Kullanıcı etkinleştirilsin mi?'
            : ''
        }
        description={
          confirmUser?.is_active
            ? 'Devre dışı kullanıcılar panele giriş yapamaz.'
            : 'Kullanıcı yeniden panele giriş yapabilecek.'
        }
        confirmLabel={confirmUser?.is_active ? 'Pasife al' : 'Aktife al'}
        tone={confirmUser?.is_active ? 'danger' : 'primary'}
        loading={confirmLoading}
        onClose={() => setConfirmUser(null)}
        onConfirm={() => void confirmToggleStatus()}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Kullanıcı silinsin mi?"
        description={
          deleteTarget
            ? `${deleteTarget.full_name} (${deleteTarget.email}) kalıcı olarak kaldırılır. Bu işlem geri alınamaz.`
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
