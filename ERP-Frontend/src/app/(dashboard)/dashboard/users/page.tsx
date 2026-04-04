'use client';

import { useEffect, useState, useCallback, useMemo, type FormEvent } from 'react';
import { UserPlus, Trash2, RefreshCw, Check, X, Shield, UsersRound, Sparkles } from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import { useAuthStore } from '@/features/auth/store/authStore';
import { getUsers, createUser, deleteUser } from '@/features/users/services/userApi';
import type { UserResponse, APIResponse } from '@/types';
import type { AxiosError } from 'axios';

export default function UsersPage() {
  const currentUser = useAuthStore((s) => s.user);
  const [users, setUsers] = useState<UserResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [showForm, setShowForm] = useState(false);

  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [formLoading, setFormLoading] = useState(false);
  const [formError, setFormError] = useState('');
  const [deleteLoading, setDeleteLoading] = useState<string | null>(null);

  const passwordRules = useMemo(() => [
    { label: 'En az 8 karakter', met: password.length >= 8 },
    { label: 'Büyük harf (A-Z)', met: /[A-Z]/.test(password) },
    { label: 'Küçük harf (a-z)', met: /[a-z]/.test(password) },
    { label: 'Özel karakter (!@#$%...)', met: /[^A-Za-z0-9]/.test(password) },
  ], [password]);

  const allPasswordRulesMet = passwordRules.every((r) => r.met);

  const fetchUsers = useCallback(async () => {
    setLoading(true);
    try {
      const data = await getUsers();
      setUsers(data);
    } catch {
      /* handled by interceptor */
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchUsers();
  }, [fetchUsers]);

  async function handleCreate(e: FormEvent) {
    e.preventDefault();
    setFormError('');

    if (!email.trim() || !fullName.trim() || !allPasswordRulesMet) {
      setFormError('Tüm alanları doğru doldurun.');
      return;
    }

    setFormLoading(true);
    try {
      await createUser({
        email: email.trim(),
        full_name: fullName.trim(),
        password,
      });
      setEmail('');
      setFullName('');
      setPassword('');
      setShowForm(false);
      await fetchUsers();
    } catch (err) {
      const axiosErr = err as AxiosError<APIResponse>;
      setFormError(axiosErr.response?.data?.message || 'Kullanıcı oluşturulamadı.');
    } finally {
      setFormLoading(false);
    }
  }

  async function handleDelete(userId: string) {
    if (userId === currentUser?.id) return;
    setDeleteLoading(userId);
    try {
      await deleteUser(userId);
      await fetchUsers();
    } catch {
      /* handled by interceptor */
    } finally {
      setDeleteLoading(null);
    }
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
            <p className="text-sm font-semibold text-text-heading">Ekip erişimleri</p>
            <p className="text-xs text-text-body">Yeni kullanıcı ekleme ve silme işlemleri burada kalır.</p>
          </div>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={fetchUsers} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </Button>
          <Button onClick={() => setShowForm((v) => !v)}>
            <UserPlus className="h-4 w-4" />
            Yeni Kullanıcı
          </Button>
        </div>
      </div>

      {/* Yeni kullanıcı formu */}
      {showForm && (
        <Card className="rounded-[1.6rem]">
          <h2 className="text-lg font-semibold text-text-heading mb-4">Kullanıcı Oluştur</h2>
          {formError && (
            <div className="mb-4 rounded-lg bg-error/8 border border-error/20 px-4 py-3 text-sm text-error" role="alert">
              {formError}
            </div>
          )}
          <form onSubmit={handleCreate} className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Ad Soyad"
              placeholder="Ad Soyad"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
            />
            <Input
              label="E-posta"
              type="email"
              placeholder="kullanici@sirket.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
            <div className="sm:col-span-2">
              <Input
                label="Şifre"
                type="password"
                placeholder="En az 8 karakter"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              {password.length > 0 && (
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
            <div className="sm:col-span-2 flex justify-end gap-2">
              <Button variant="ghost" type="button" onClick={() => setShowForm(false)}>
                İptal
              </Button>
              <Button type="submit" loading={formLoading}>
                Oluştur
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
      ) : users.length === 0 ? (
        <Card className="rounded-[1.6rem]">
          <p className="text-sm text-text-muted text-center py-4">Henüz kullanıcı yok.</p>
        </Card>
      ) : (
        <div className="space-y-2">
          {users.map((user) => (
            <Card key={user.id} className="metric-card flex items-center gap-4 rounded-[1.5rem]">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary-soft text-primary text-sm font-semibold">
                {user.full_name.charAt(0).toUpperCase()}
              </div>
              <div className="flex-1 min-w-0">
                <div className="flex items-center gap-2">
                  <p className="font-medium text-text-heading truncate">{user.full_name}</p>
                  {user.is_superuser && (
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-primary-soft text-primary">
                      <Shield className="h-3 w-3" />
                      Yönetici
                    </span>
                  )}
                </div>
                <p className="text-sm text-text-body truncate">{user.email}</p>
              </div>
              <div className="shrink-0">
                {user.id !== currentUser?.id && (
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleDelete(user.id)}
                    loading={deleteLoading === user.id}
                    className="text-error hover:bg-error/8 hover:text-error"
                    aria-label={`${user.full_name} kullanıcısını sil`}
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
