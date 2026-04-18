'use client';

import { Suspense, useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowRight, LogIn } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { login } from '@/features/auth/services/authApi';
import { useAuthStore } from '@/features/auth/store/authStore';
import type { AxiosError } from 'axios';
import type { APIResponse } from '@/types';

function LoginForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const justRegistered = searchParams.get('registered') === '1';
  const setAuth = useAuthStore((s) => s.setAuth);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!email.trim() || !password) {
      setError('Lütfen e-posta ve şifrenizi girin.');
      return;
    }

    setLoading(true);
    try {
      const tokens = await login({
        email: email.trim(),
        password,
      });
      const forcePw = Boolean(tokens.must_change_password);
      const emailVerified = Boolean(tokens.email_verified);
      setAuth(tokens.access_token, tokens.refresh_token, forcePw, emailVerified);
      /** Yetki kataloğu yalnızca dashboard layout'ta getMe() sonrası yüklenir; giriş anında loadCatalog 403 ile yarışmasın. */
      router.push(forcePw ? '/dashboard/change-password' : emailVerified ? '/dashboard' : '/dashboard/security');
    } catch (err) {
      const axiosErr = err as AxiosError<APIResponse>;
      const msg = axiosErr.response?.data?.message;
      setError(msg || 'Giriş başarısız. Bilgilerinizi kontrol edin.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-4 lg:hidden">
        <p className="text-sm font-semibold text-slate-700">Müşteri girişi</p>
        <Link
          href="/"
          className="text-sm font-semibold text-primary underline-offset-4 transition hover:text-primary-hover hover:underline"
        >
          Ana ekran
        </Link>
      </div>
      <p className="mb-6 text-sm font-medium leading-relaxed text-slate-600 lg:hidden">
        Kayıtlı e-posta ve şifrenizle oturum açın.
      </p>

      <div className="mb-8 hidden flex-col items-center text-center lg:flex">
        <p className="max-w-sm text-base font-medium leading-relaxed text-slate-600">
          Kayıtlı e-posta ve şifrenizle güvenli giriş yapın. Hesabınız yoksa önce şirket başvurusu
          oluşturabilirsiniz.
        </p>
      </div>

      {justRegistered ? (
        <div
          className="mb-6 rounded-2xl border border-emerald-500/25 bg-emerald-50 px-4 py-3.5 text-sm leading-relaxed text-emerald-950 shadow-inner"
          role="status"
        >
          <span className="font-semibold text-emerald-900">Kayıt tamamlandı.</span>{' '}
          Kayıt sırasında belirlediğiniz şifre ile giriş yapabilirsiniz.
        </div>
      ) : (
        <div className="mb-6 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm leading-relaxed text-slate-800 shadow-inner">
          <span className="font-semibold text-slate-900">Bilgi:</span>{' '}
          Şirket kaydı için &quot;Şirket başvurusu&quot; sayfasından hesap oluşturup ardından buradan giriş yapın.
        </div>
      )}

      {error && (
        <div className="mb-6 rounded-xl bg-error/10 border border-error/25 px-4 py-3 text-sm font-medium text-red-800" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Input
          label="E-posta"
          type="email"
          placeholder="ornek@sirket.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          autoComplete="email"
        />

        <Input
          label="Şifre"
          type="password"
          placeholder="••••••••"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="current-password"
        />

        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-sm font-semibold text-primary hover:text-primary-hover">
            Şifremi unuttum
          </Link>
        </div>

        <Button type="submit" loading={loading} className="w-full" size="lg">
          <LogIn className="h-4 w-4" />
          Oturum aç
        </Button>
      </form>

      <p className="mt-8 text-center text-sm text-slate-600">
        Henüz şirketiniz kayıtlı değil mi?{' '}
        <Link href="/register" className="font-semibold text-primary underline-offset-2 hover:text-primary-hover hover:underline">
          Şirket başvurusu
        </Link>
      </p>

      <div className="mt-6 flex items-center justify-center gap-2 border-t border-slate-100 pt-6 text-xs text-slate-500">
        <Link href="/" className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-primary">
          Kurumsal ana sayfa
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </>
  );
}

export default function LoginPage() {
  return (
    <Suspense fallback={null}>
      <LoginForm />
    </Suspense>
  );
}
