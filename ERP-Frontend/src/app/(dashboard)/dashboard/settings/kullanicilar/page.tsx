'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { Eye, EyeOff, Loader2, Lock, RefreshCw, Unlock, UserPlus, Users } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthStore } from '@/features/auth/store/authStore';
import SettingsSectionNav from '@/features/settings/components/SettingsSectionNav';
import {
  createTenantUser,
  listTenantUsers,
  lockTenantUser,
  unlockTenantUser,
} from '@/features/settings/services/tenantUsersApi';
import type { UserResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import type { AxiosError } from 'axios';

function fmtDate(value: string): string {
  try {
    return new Intl.DateTimeFormat('tr-TR', {
      dateStyle: 'medium',
      timeStyle: 'short',
    }).format(new Date(value));
  } catch {
    return value;
  }
}

export default function TenantUsersSettingsPage() {
  const currentUser = useAuthStore((s) => s.user);
  const canManageUsers = Boolean(currentUser?.is_superuser || currentUser?.is_primary_admin);
  const [users, setUsers] = useState<UserResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showPasswordConfirm, setShowPasswordConfirm] = useState(false);
  const [lockingUserId, setLockingUserId] = useState<string | null>(null);

  const activeCount = useMemo(() => users.filter((u) => u.is_active).length, [users]);

  const load = useCallback(async () => {
    if (!canManageUsers) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      setUsers(await listTenantUsers());
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setLoading(false);
    }
  }, [canManageUsers]);

  useEffect(() => {
    void load();
  }, [load]);

  const onCreate = async (e: FormEvent) => {
    e.preventDefault();
    if (!canManageUsers) return;
    if (password !== passwordConfirm) {
      setError('Şifreler eşleşmiyor.');
      setMessage('');
      return;
    }
    setSaving(true);
    setError('');
    setMessage('');
    try {
      const created = await createTenantUser({
        full_name: fullName.trim(),
        email: email.trim(),
        password,
        is_active: true,
      });
      setUsers((prev) => [created.user, ...prev.filter((u) => u.id !== created.user.id)]);
      setFullName('');
      setEmail('');
      setPassword('');
      setPasswordConfirm('');
      setMessage('Alt kullanıcı oluşturuldu. Tanımladığınız şifre ile giriş yapılabilir.');
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSaving(false);
    }
  };

  const onToggleLock = async (user: UserResponse) => {
    if (!canManageUsers) return;
    setLockingUserId(user.id);
    setError('');
    setMessage('');
    try {
      const updated = user.is_locked
        ? await unlockTenantUser(user.id)
        : await lockTenantUser(user.id);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      setMessage(
        user.is_locked
          ? `${user.full_name} kullanıcısının blokesi kaldırıldı. Kullanıcı bir sonraki girişte şifresini değiştirmek zorundadır.`
          : `${user.full_name} kullanıcısı bloke edildi.`,
      );
    } catch (err) {
      setError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setLockingUserId(null);
    }
  };

  if (!canManageUsers) {
    return (
      <div className="space-y-6">
        <SettingsSectionNav />
        <div className="flex flex-wrap items-center gap-4">
          <h1 className="text-2xl font-bold text-text-heading">Kullanıcılar</h1>
        </div>
        <Card className="rounded-2xl border-amber-200 bg-amber-50 p-6 text-sm text-amber-900">
          Bu ekranı yalnızca şirket ana yöneticisi (ilk kayıt hesabı) veya süper kullanıcı açabilir. Alt kullanıcı
          hesapları kullanıcı ekleyemez.
        </Card>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SettingsSectionNav />
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-primary">Ayarlar</p>
          <h1 className="text-2xl font-bold text-text-heading">Kullanıcılar</h1>
        </div>
        <Button type="button" variant="secondary" onClick={() => void load()} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.4fr)]">
        <Card className="rounded-2xl border-slate-200/90 p-6">
          <div className="mb-5 flex items-start gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <UserPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-text-heading">Alt kullanıcı oluştur</h2>
              <p className="mt-1 text-sm text-text-body">
                Kullanıcı bu şirket altında açılır. Giriş şifresini siz belirlersiniz; en az 8 karakter ve karmaşıklık
                kuralları geçerlidir.
              </p>
            </div>
          </div>

          {error ? (
            <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">
              {error}
            </div>
          ) : null}
          {message ? (
            <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">
              {message}
            </div>
          ) : null}

          <form className="space-y-4" onSubmit={onCreate}>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-text-heading">Ad soyad</span>
              <input
                className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm text-text-heading outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Örn. Ayşe Yılmaz"
                required
                minLength={2}
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-text-heading">E-posta</span>
              <input
                type="email"
                className="w-full rounded-xl border border-border bg-white px-3 py-2.5 text-sm text-text-heading outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="kullanici@sirket.com"
                required
              />
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-text-heading">Şifre</span>
              <div className="relative">
                <input
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="w-full rounded-xl border border-border bg-white py-2.5 pl-3 pr-11 text-sm text-text-heading outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="En az 8 karakter"
                  required
                  minLength={8}
                />
                <button
                  type="button"
                  className={cn(
                    'absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-text-muted transition-colors',
                    'hover:bg-slate-100 hover:text-text-heading',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                  )}
                  aria-label={showPassword ? 'Şifreyi gizle' : 'Şifreyi göster'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" aria-hidden /> : <Eye className="h-4 w-4" aria-hidden />}
                </button>
              </div>
              <span className="mt-1 block text-xs text-text-muted">
                Küçük ve büyük harf, rakam ve özel karakter (ör. ! @ #) içermelidir.
              </span>
            </label>
            <label className="block">
              <span className="mb-1 block text-sm font-medium text-text-heading">Şifre tekrar</span>
              <div className="relative">
                <input
                  type={showPasswordConfirm ? 'text' : 'password'}
                  autoComplete="new-password"
                  className="w-full rounded-xl border border-border bg-white py-2.5 pl-3 pr-11 text-sm text-text-heading outline-none transition focus:border-primary focus:ring-4 focus:ring-primary/10"
                  value={passwordConfirm}
                  onChange={(e) => setPasswordConfirm(e.target.value)}
                  placeholder="Şifreyi yeniden girin"
                  required
                  minLength={8}
                />
                <button
                  type="button"
                  className={cn(
                    'absolute right-2 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-text-muted transition-colors',
                    'hover:bg-slate-100 hover:text-text-heading',
                    'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
                  )}
                  aria-label={showPasswordConfirm ? 'Şifre tekrarını gizle' : 'Şifre tekrarını göster'}
                  onClick={() => setShowPasswordConfirm((v) => !v)}
                >
                  {showPasswordConfirm ? (
                    <EyeOff className="h-4 w-4" aria-hidden />
                  ) : (
                    <Eye className="h-4 w-4" aria-hidden />
                  )}
                </button>
              </div>
            </label>
            <Button
              type="submit"
              disabled={saving || !fullName.trim() || !email.trim() || !password || !passwordConfirm}
            >
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserPlus className="h-4 w-4" />}
              Kullanıcı oluştur
            </Button>
          </form>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-0">
          <div className="flex items-center justify-between border-b border-border px-5 py-4">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-700">
                <Users className="h-5 w-5" />
              </div>
              <div>
                <h2 className="font-semibold text-text-heading">Tenant kullanıcıları</h2>
                <p className="text-sm text-text-body">{activeCount} aktif kullanıcı</p>
              </div>
            </div>
          </div>
          {loading ? (
            <div className="p-6 text-sm text-text-body">Yükleniyor...</div>
          ) : users.length === 0 ? (
            <div className="p-6 text-sm text-text-body">Henüz kullanıcı yok.</div>
          ) : (
            <div className="overflow-x-auto">
              <table className="min-w-full text-left text-sm">
                <thead className="bg-slate-50 text-xs uppercase tracking-wide text-text-muted">
                  <tr>
                    <th className="px-5 py-3 font-semibold">Kullanıcı</th>
                    <th className="px-5 py-3 font-semibold">Rol</th>
                    <th className="px-5 py-3 font-semibold">Durum</th>
                    <th className="px-5 py-3 font-semibold">Oluşturma</th>
                    <th className="px-5 py-3 font-semibold">İşlemler</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {users.map((u) => (
                    <tr key={u.id} className="bg-white">
                      <td className="px-5 py-4">
                        <p className="font-medium text-text-heading">{u.full_name}</p>
                        <p className="text-xs text-text-muted">{u.email}</p>
                      </td>
                      <td className="px-5 py-4 text-text-body">
                        {u.is_primary_admin ? 'Ana yönetici' : u.is_superuser ? 'Yönetici' : 'Alt kullanıcı'}
                      </td>
                      <td className="px-5 py-4">
                        {u.is_locked ? (
                          <span className="rounded-full bg-red-50 px-2.5 py-1 text-xs font-semibold text-red-700">
                            Bloke
                          </span>
                        ) : (
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                              u.is_active
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'bg-slate-100 text-slate-600'
                            }`}
                          >
                            {u.is_active ? 'Aktif' : 'Pasif'}
                          </span>
                        )}
                        {u.must_change_password ? (
                          <span className="ml-2 rounded-full bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-700">
                            Şifre değişecek
                          </span>
                        ) : null}
                      </td>
                      <td className="px-5 py-4 text-text-body">{fmtDate(u.created_at)}</td>
                      <td className="px-5 py-4">
                        {!u.is_primary_admin && u.id !== currentUser?.id ? (
                          <button
                            type="button"
                            className={cn(
                              'inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-semibold transition-colors',
                              u.is_locked
                                ? 'bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                                : 'bg-red-50 text-red-700 hover:bg-red-100',
                              'disabled:opacity-50',
                            )}
                            disabled={lockingUserId === u.id}
                            onClick={() => void onToggleLock(u)}
                          >
                            {lockingUserId === u.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : u.is_locked ? (
                              <Unlock className="h-3.5 w-3.5" />
                            ) : (
                              <Lock className="h-3.5 w-3.5" />
                            )}
                            {u.is_locked ? 'Bloke kaldır' : 'Bloke et'}
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
