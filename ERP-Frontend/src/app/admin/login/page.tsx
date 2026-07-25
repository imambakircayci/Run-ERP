'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import QRCode from 'qrcode';
import { Shield, LogIn, KeyRound, Copy, Check } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import {
  adminLoginPassword,
  adminEnrollStart,
  adminEnrollConfirm,
  adminMfa,
} from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import BrandLogo from '@/components/BrandLogo';
import { getAxiosErrorMessage } from '@/utils/apiError';

type Mode = 'password' | 'enroll' | 'backup' | 'mfa';

export default function AdminLoginPage() {
  const router = useRouter();
  const setAuth = useAdminStore((s) => s.setAuth);

  const [mode, setMode] = useState<Mode>('password');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  // password step
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');

  // shared
  const [challengeToken, setChallengeToken] = useState('');

  // enroll step
  const [secret, setSecret] = useState('');
  const [qrDataUrl, setQrDataUrl] = useState('');
  const [enrollCode, setEnrollCode] = useState('');
  const [newPassword, setNewPassword] = useState('');

  // backup step
  const [backupCodes, setBackupCodes] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);

  // mfa step
  const [mfaCode, setMfaCode] = useState('');

  async function handlePassword(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!email.trim() || !password) {
      setError('E-posta ve parola zorunludur.');
      return;
    }
    setLoading(true);
    try {
      const res = await adminLoginPassword(email.trim(), password);
      setChallengeToken(res.challenge_token);
      if (res.status === 'enrollment_required') {
        const enroll = await adminEnrollStart(res.challenge_token);
        setSecret(enroll.secret);
        setQrDataUrl(await QRCode.toDataURL(enroll.otpauth_uri, { margin: 1, width: 200 }));
        setMode('enroll');
      } else {
        setMode('mfa');
      }
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Giriş yapılamadı. Bilgilerinizi kontrol edin.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleEnrollConfirm(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await adminEnrollConfirm(challengeToken, enrollCode.trim(), newPassword);
      setAuth(res.access_token, res.refresh_token, res.role, res.email);
      setBackupCodes(res.backup_codes);
      setMode('backup');
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kurulum tamamlanamadı. Kodu ve parolayı kontrol edin.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleMfa(e: FormEvent) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await adminMfa(challengeToken, mfaCode.trim());
      setAuth(res.access_token, res.refresh_token, res.role, res.email);
      router.push('/admin');
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Doğrulama kodu geçersiz.'));
    } finally {
      setLoading(false);
    }
  }

  function copyBackupCodes() {
    navigator.clipboard?.writeText(backupCodes.join('\n')).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    });
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-4 sm:p-6">
      <div className="w-full max-w-md overflow-hidden rounded-[2rem] border border-slate-200/80 bg-white shadow-[0_30px_90px_rgba(8,31,72,0.12)]">
        <div className="border-b border-slate-100 px-6 pb-6 pt-8 text-center sm:px-8">
          <div className="flex flex-col items-center">
            <BrandLogo showSubtitle subtitle="Sistem yönetimi" />
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary-soft/70 px-3 py-1 text-xs font-semibold text-primary">
              <Shield className="h-3.5 w-3.5" />
              Güvenli admin oturumu
            </div>
          </div>
        </div>

        <div className="p-6 sm:p-8">
          {error && (
            <div className="mb-5 rounded-xl bg-error/10 border border-error/25 px-4 py-3 text-sm font-medium text-red-800" role="alert">
              {error}
            </div>
          )}

          {/* 1) Parola */}
          {mode === 'password' && (
            <form onSubmit={handlePassword} className="space-y-5">
              <Input
                label="E-posta"
                type="email"
                placeholder="admin@firma.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="username"
              />
              <Input
                label="Parola"
                type="password"
                placeholder="Parolanız"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="current-password"
              />
              <Button type="submit" loading={loading} className="w-full" size="lg">
                <LogIn className="h-4 w-4" />
                Devam et
              </Button>
            </form>
          )}

          {/* 2) İlk kurulum (TOTP QR + yeni parola) */}
          {mode === 'enroll' && (
            <form onSubmit={handleEnrollConfirm} className="space-y-4">
              <p className="text-sm leading-relaxed text-slate-600">
                Authenticator uygulamanızla (Google/Microsoft Authenticator) aşağıdaki QR kodu okutun,
                ardından uygulamanın ürettiği 6 haneli kodu ve yeni parolanızı girin.
              </p>
              {qrDataUrl && (
                <div className="flex justify-center">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={qrDataUrl} alt="TOTP QR" className="rounded-lg border border-slate-200" width={200} height={200} />
                </div>
              )}
              <p className="text-center text-xs text-slate-500">
                QR okutamıyorsanız anahtar: <span className="font-mono font-semibold text-slate-700">{secret}</span>
              </p>
              <Input
                label="Yeni parola"
                type="password"
                placeholder="En az 8 karakter; harf, rakam, özel karakter"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
              />
              <Input
                label="Authenticator kodu"
                inputMode="numeric"
                placeholder="6 haneli kod"
                value={enrollCode}
                onChange={(e) => setEnrollCode(e.target.value)}
              />
              <Button type="submit" loading={loading} className="w-full" size="lg">
                <KeyRound className="h-4 w-4" />
                Kurulumu tamamla
              </Button>
            </form>
          )}

          {/* 3) Yedek kodlar (bir kez gösterilir) */}
          {mode === 'backup' && (
            <div className="space-y-4">
              <p className="text-sm leading-relaxed text-slate-600">
                Aşağıdaki <span className="font-semibold">yedek kodları</span> güvenli bir yere kaydedin.
                Telefonunuza erişemezseniz bunlarla giriş yaparsınız. Her kod tek kullanımlıktır.
              </p>
              <div className="grid grid-cols-2 gap-2 rounded-xl border border-slate-200 bg-slate-50 p-4 font-mono text-sm">
                {backupCodes.map((c) => (
                  <span key={c} className="text-slate-800">{c}</span>
                ))}
              </div>
              <Button type="button" variant="secondary" className="w-full" onClick={copyBackupCodes}>
                {copied ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                {copied ? 'Kopyalandı' : 'Kodları kopyala'}
              </Button>
              <Button type="button" className="w-full" size="lg" onClick={() => router.push('/admin')}>
                Kaydettim, devam et
              </Button>
            </div>
          )}

          {/* 4) MFA (TOTP / yedek kod) */}
          {mode === 'mfa' && (
            <form onSubmit={handleMfa} className="space-y-4">
              <p className="text-sm leading-relaxed text-slate-600">
                Authenticator uygulamanızdaki 6 haneli kodu girin. (Telefonunuza erişemiyorsanız bir yedek kod da girebilirsiniz.)
              </p>
              <Input
                label="Doğrulama kodu"
                inputMode="numeric"
                placeholder="6 haneli kod veya yedek kod"
                value={mfaCode}
                onChange={(e) => setMfaCode(e.target.value)}
                autoFocus
              />
              <Button type="submit" loading={loading} className="w-full" size="lg">
                <LogIn className="h-4 w-4" />
                Giriş yap
              </Button>
            </form>
          )}

          <div className="mt-8 border-t border-slate-100 pt-6 text-center text-xs text-slate-500">
            <Link href="/" className="font-semibold text-slate-600 hover:text-primary">
              Kurumsal ana sayfa
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
}
