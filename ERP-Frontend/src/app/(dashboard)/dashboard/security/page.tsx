'use client';

import { useState } from 'react';
import { LockKeyhole, MailCheck, MailPlus, ShieldCheck } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import OtpCodeInput from '@/features/security/components/OtpCodeInput';
import PasswordResetFlow from '@/features/security/components/PasswordResetFlow';
import {
  confirmEmailChange,
  sendEmailChangeVerification,
  sendEmailVerification,
  verifyEmailToken,
} from '@/features/security/services/securityApi';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { useAuthStore } from '@/features/auth/store/authStore';
import { getMe } from '@/features/auth/services/userApi';
import type { UserResponse } from '@/types';
import SettingsSectionNav from '@/features/settings/components/SettingsSectionNav';
import { getAxiosErrorMessage } from '@/utils/apiError';

/** Doğrulama sonrası geçici 502/503 veya ağ gürültüsünde profil çekimini birkaç kez dener. */
async function getMeWithRetry(attempts = 4): Promise<UserResponse> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await getMe();
    } catch (err) {
      last = err;
      if (i < attempts - 1) {
        await new Promise((r) => setTimeout(r, 350 * (i + 1)));
      }
    }
  }
  throw last;
}

export default function SecurityPage() {
  const user = useAuthStore((state) => state.user);
  const setUser = useAuthStore((state) => state.setUser);
  const [activeTab, setActiveTab] = useState<'email' | 'password' | 'emailChange'>('email');
  const [verificationToken, setVerificationToken] = useState('');
  const [verificationLoading, setVerificationLoading] = useState(false);
  const [verificationMessage, setVerificationMessage] = useState('');
  const [verificationError, setVerificationError] = useState('');
  const [newEmail, setNewEmail] = useState(user?.email ?? '');
  const [emailChangeToken, setEmailChangeToken] = useState('');
  const [emailChangeTarget, setEmailChangeTarget] = useState('');
  const [emailChangeLoading, setEmailChangeLoading] = useState(false);
  const [emailChangeMessage, setEmailChangeMessage] = useState('');
  const [emailChangeError, setEmailChangeError] = useState('');

  async function handleSendVerification() {
    setVerificationError('');
    setVerificationMessage('');
    setVerificationLoading(true);
    try {
      await sendEmailVerification();
      setVerificationMessage('Doğrulama kodu mail adresinize gönderildi.');
    } catch (err) {
      setVerificationError(getAxiosErrorMessage(err, 'Doğrulama kodu gönderilemedi.'));
    } finally {
      setVerificationLoading(false);
    }
  }

  async function handleVerifyEmail() {
    setVerificationError('');
    setVerificationMessage('');
    if (!verificationToken.trim()) {
      setVerificationError('Doğrulama kodunu girin.');
      return;
    }

    setVerificationLoading(true);
    try {
      await verifyEmailToken({ token: verificationToken.trim() });
      setVerificationToken('');
      try {
        const freshUser = await getMeWithRetry();
        useAuthorizationStore.getState().clearCatalog();
        setUser(freshUser);
        setVerificationMessage('E-posta adresiniz doğrulandı.');
      } catch {
        const current = useAuthStore.getState().user;
        if (current) {
          useAuthorizationStore.getState().clearCatalog();
          setUser({ ...current, email_verified: true });
        }
        setVerificationMessage(
          'E-posta adresiniz doğrulandı. Profil sunucudan bir süre gecikmeyle yüklendi; gerekirse sayfayı yenileyin.',
        );
      }
    } catch (err) {
      setVerificationError(getAxiosErrorMessage(err, 'Doğrulama tamamlanamadı.'));
    } finally {
      setVerificationLoading(false);
    }
  }

  async function handleSendEmailChangeVerification() {
    setEmailChangeError('');
    setEmailChangeMessage('');

    const trimmedEmail = newEmail.trim();
    if (!trimmedEmail) {
      setEmailChangeError('Yeni e-posta adresini girin.');
      return;
    }

    setEmailChangeLoading(true);
    try {
      await sendEmailChangeVerification({ new_email: trimmedEmail });
      setEmailChangeTarget(trimmedEmail);
      setEmailChangeMessage('Doğrulama kodu yeni e-posta adresinize gönderildi.');
    } catch (err) {
      setEmailChangeError(getAxiosErrorMessage(err, 'Doğrulama kodu gönderilemedi.'));
    } finally {
      setEmailChangeLoading(false);
    }
  }

  async function handleConfirmEmailChange() {
    setEmailChangeError('');
    setEmailChangeMessage('');

    const trimmedEmail = newEmail.trim();
    if (!trimmedEmail) {
      setEmailChangeError('Yeni e-posta adresini girin.');
      return;
    }
    if (!emailChangeToken.trim()) {
      setEmailChangeError('Doğrulama kodunu girin.');
      return;
    }

    setEmailChangeLoading(true);
    try {
      await confirmEmailChange({
        new_email: trimmedEmail,
        token: emailChangeToken.trim(),
      });
      const freshUser = await getMe();
      setUser(freshUser);
      setNewEmail(freshUser.email);
      setEmailChangeTarget('');
      setEmailChangeToken('');
      setEmailChangeMessage('E-posta adresiniz güncellendi.');
    } catch (err) {
      setEmailChangeError(getAxiosErrorMessage(err, 'E-posta adresi güncellenemedi.'));
    } finally {
      setEmailChangeLoading(false);
    }
  }

  return (
    <div className="max-w-4xl space-y-6">
      <SettingsSectionNav />

      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 space-y-2">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
            <LockKeyhole className="h-3.5 w-3.5" />
            Güvenlik
          </div>
          <h1 className="text-2xl font-semibold">Güvenlik</h1>
          <p className="text-sm text-white/80">
            {user?.email_verified
              ? 'Hesabınızın güvenlik ayarlarını bu alandan yönetin.'
              : 'Devam etmek için önce e-posta doğrulamasını tamamlamanız gerekiyor.'}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={() => setActiveTab('email')}
          className={
            activeTab === 'email'
              ? 'rounded-xl border border-primary/20 bg-primary-soft px-4 py-2 text-sm font-semibold text-primary'
              : 'rounded-xl border border-border bg-white px-4 py-2 text-sm font-medium text-text-body'
          }
        >
          Mail doğrulama
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('password')}
          className={
            activeTab === 'password'
              ? 'rounded-xl border border-primary/20 bg-primary-soft px-4 py-2 text-sm font-semibold text-primary'
              : 'rounded-xl border border-border bg-white px-4 py-2 text-sm font-medium text-text-body'
          }
        >
          Şifreyi değiştir
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('emailChange')}
          className={
            activeTab === 'emailChange'
              ? 'rounded-xl border border-primary/20 bg-primary-soft px-4 py-2 text-sm font-semibold text-primary'
              : 'rounded-xl border border-border bg-white px-4 py-2 text-sm font-medium text-text-body'
          }
        >
          E-posta değiştir
        </button>
      </div>

      {activeTab === 'email' ? (
        <Card className="rounded-[1.6rem] space-y-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <MailCheck className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-text-heading">Mail doğrulama</h2>
              <p className="mt-1 text-sm text-text-body">
                Doğrulama kodu kayıtlı mail adresinize gönderilir.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-slate-50/70 px-4 py-3 text-sm text-text-body">
            <span className="font-semibold text-text-heading">E-posta:</span> {user?.email ?? '—'}
          </div>

          {user?.email_verified ? (
            <div className="rounded-xl border border-success/20 bg-success/8 px-4 py-3 text-sm text-success">
              E-posta adresiniz doğrulandı.
            </div>
          ) : (
            <>
              {verificationMessage && (
                <div className="rounded-xl border border-success/20 bg-success/8 px-4 py-3 text-sm text-success">
                  {verificationMessage}
                </div>
              )}
              {verificationError && (
                <div className="rounded-xl border border-error/20 bg-error/8 px-4 py-3 text-sm text-error">
                  {verificationError}
                </div>
              )}

              <div className="rounded-[1.4rem] border border-border/80 bg-slate-50/50 p-4 sm:p-5">
                <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                  <div>
                    <p className="text-sm font-semibold text-text-heading">Doğrulama kodu</p>
                    <p className="mt-1 text-xs text-text-body">
                      Kodu tek tek kutulara girebilir veya doğrudan yapıştırabilirsiniz.
                    </p>
                  </div>
                  <Button type="button" variant="secondary" onClick={handleSendVerification} loading={verificationLoading}>
                    Kodu gönder
                  </Button>
                </div>

                <OtpCodeInput
                  value={verificationToken}
                  onChange={setVerificationToken}
                  disabled={verificationLoading}
                />
              </div>

              <Button type="button" onClick={handleVerifyEmail} loading={verificationLoading}>
                <ShieldCheck className="h-4 w-4" />
                Doğrulamayı tamamla
              </Button>
            </>
          )}
        </Card>
      ) : activeTab === 'password' ? (
        <Card className="rounded-[1.6rem]">
          <PasswordResetFlow
            initialEmail={user?.email ?? ''}
            lockEmail
            title="Şifreyi değiştir"
            description="Mailinize gelen kod ile yeni şifrenizi belirleyin."
          />
        </Card>
      ) : (
        <Card className="rounded-[1.6rem] space-y-5">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <MailPlus className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-text-heading">E-posta değiştir</h2>
              <p className="mt-1 text-sm text-text-body">
                Yeni e-posta adresinizi yazın, kodu yeni adrese gönderin ve doğrulayarak güncelleyin.
              </p>
            </div>
          </div>

          <div className="rounded-2xl border border-border bg-slate-50/70 px-4 py-3 text-sm text-text-body">
            <span className="font-semibold text-text-heading">Mevcut e-posta:</span> {user?.email ?? '—'}
          </div>

          {emailChangeMessage && (
            <div className="rounded-xl border border-success/20 bg-success/8 px-4 py-3 text-sm text-success">
              {emailChangeMessage}
            </div>
          )}
          {emailChangeError && (
            <div className="rounded-xl border border-error/20 bg-error/8 px-4 py-3 text-sm text-error">
              {emailChangeError}
            </div>
          )}

          <div className="rounded-[1.4rem] border border-border/80 bg-slate-50/50 p-4 sm:p-5 space-y-4">
            <Input
              type="email"
              label="Yeni e-posta adresi"
              value={newEmail}
              onChange={(e) => setNewEmail(e.target.value)}
              placeholder="ornek@mail.com"
              disabled={emailChangeLoading}
            />

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-sm font-semibold text-text-heading">Doğrulama kodu</p>
                <p className="mt-1 text-xs text-text-body">
                  Kod yalnızca yeni e-posta adresinize gönderilir.
                </p>
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={handleSendEmailChangeVerification}
                loading={emailChangeLoading}
              >
                Kodu gönder
              </Button>
            </div>

            {emailChangeTarget && (
              <div className="rounded-xl border border-primary/15 bg-primary-soft/40 px-4 py-3 text-sm text-text-body">
                Kod gönderilen adres: <span className="font-semibold text-text-heading">{emailChangeTarget}</span>
              </div>
            )}

            <OtpCodeInput
              value={emailChangeToken}
              onChange={setEmailChangeToken}
              disabled={emailChangeLoading}
            />
          </div>

          <Button type="button" onClick={handleConfirmEmailChange} loading={emailChangeLoading}>
            <ShieldCheck className="h-4 w-4" />
            E-posta adresini güncelle
          </Button>
        </Card>
      )}
    </div>
  );
}
