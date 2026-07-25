'use client';

import { useState, useEffect, useMemo, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { KeyRound, Check, X, ShieldCheck } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthStore } from '@/features/auth/store/authStore';
import { changeMyPassword, getMe } from '@/features/auth/services/userApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import type { APIResponse } from '@/types';

export default function ChangePasswordPage() {
  const router = useRouter();
  const { user, setUser, setAuth } = useAuthStore();

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const passwordRules = useMemo(
    () => [
      { label: 'En az 8 karakter', met: newPassword.length >= 8 },
      { label: 'Büyük harf (A-Z)', met: /[A-Z]/.test(newPassword) },
      { label: 'Küçük harf (a-z)', met: /[a-z]/.test(newPassword) },
      { label: 'Rakam (0-9)', met: /\d/.test(newPassword) },
      { label: 'Özel karakter (!@#$%...)', met: /[^A-Za-z0-9]/.test(newPassword) },
    ],
    [newPassword],
  );

  const allRulesMet = passwordRules.every((r) => r.met);

  useEffect(() => {
    if (user && !user.must_change_password) {
      router.replace(user.email_verified ? '/dashboard' : '/dashboard/security');
    }
  }, [user, router]);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!currentPassword || !newPassword) {
      setError('Tüm alanları doldurun.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Yeni şifre ile tekrarı eşleşmiyor.');
      return;
    }
    if (!allRulesMet) {
      setError('Yeni şifre güvenlik kurallarını karşılamıyor.');
      return;
    }

    setLoading(true);
    try {
      const tokens = await changeMyPassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      /** Şifre değişimi token_version'ı artırır → eski token geçersiz; taze token'ları hemen sakla. */
      setAuth(
        tokens.access_token,
        tokens.refresh_token,
        tokens.must_change_password,
        tokens.email_verified,
      );
      const fresh = await getMe();
      setUser(fresh);
      router.replace(fresh.email_verified ? '/dashboard' : '/dashboard/security');
    } catch (err) {
      const axiosErr = err as AxiosError<APIResponse>;
      setError(getAxiosErrorMessage(err, axiosErr.response?.data?.message || 'Şifre güncellenemedi.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="mx-auto max-w-md">
      <Card className="overflow-hidden rounded-[1.8rem] p-0">
        <div className="page-banner p-6 text-white">
          <div className="relative z-10 flex items-center gap-3">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-white/10 text-white">
              <ShieldCheck className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-medium text-white/70">İlk giriş güvenliği</p>
              <h1 className="text-xl font-semibold">Şifrenizi değiştirin</h1>
            </div>
          </div>
        </div>

        <div className="space-y-6 p-6 sm:p-8">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-warning/15 text-warning">
              <KeyRound className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-xl font-bold text-text-heading">Yeni güvenli şifre oluşturun</h2>
              <p className="text-sm text-text-body mt-0.5">
                Güvenliğiniz için geçici şifre ile devam edemezsiniz. Yeni bir şifre belirleyin.
              </p>
            </div>
          </div>

          {error && (
            <div className="rounded-lg bg-error/8 border border-error/20 px-4 py-3 text-sm text-error" role="alert">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4">
            <Input
              label="Mevcut şifre"
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              autoComplete="current-password"
            />
            <Input
              label="Yeni şifre"
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              autoComplete="new-password"
            />
            {newPassword.length > 0 && (
              <ul className="space-y-1">
                {passwordRules.map((rule) => (
                  <li key={rule.label} className="flex items-center gap-2 text-xs">
                    {rule.met ? (
                      <Check className="h-3.5 w-3.5 text-success shrink-0" />
                    ) : (
                      <X className="h-3.5 w-3.5 text-text-muted shrink-0" />
                    )}
                    <span className={rule.met ? 'text-success' : 'text-text-muted'}>{rule.label}</span>
                  </li>
                ))}
              </ul>
            )}
            <Input
              label="Yeni şifre (tekrar)"
              type="password"
              value={confirmPassword}
              onChange={(e) => setConfirmPassword(e.target.value)}
              autoComplete="new-password"
            />
            <Button type="submit" loading={loading} className="w-full" size="lg" disabled={!allRulesMet}>
              Şifreyi güncelle
            </Button>
          </form>
        </div>
      </Card>
    </div>
  );
}
