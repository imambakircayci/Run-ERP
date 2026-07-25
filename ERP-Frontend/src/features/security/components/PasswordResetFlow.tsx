'use client';

import { useMemo, useState, type FormEvent } from 'react';
import { Check, KeyRound, MailCheck, ShieldCheck, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Card from '@/components/ui/Card';
import OtpCodeInput from '@/features/security/components/OtpCodeInput';
import {
  requestPasswordReset,
  resetPasswordWithToken,
  validatePasswordResetToken,
} from '@/features/security/services/securityApi';
import { getAxiosErrorMessage } from '@/utils/apiError';

interface PasswordResetFlowProps {
  initialEmail?: string;
  lockEmail?: boolean;
  title?: string;
  description?: string;
}

export default function PasswordResetFlow({
  initialEmail = '',
  lockEmail = false,
  title = 'Şifreyi değiştir',
  description = 'Mailinize gelen kod ile yeni şifrenizi belirleyin.',
}: PasswordResetFlowProps) {
  const [email, setEmail] = useState(initialEmail);
  const [token, setToken] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [tokenSent, setTokenSent] = useState(false);
  const [tokenValidated, setTokenValidated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState('');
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
  const allPasswordRulesMet = passwordRules.every((rule) => rule.met);

  async function handleSendToken(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!email.trim()) {
      setError('E-posta adresinizi girin.');
      return;
    }

    setLoading(true);
    try {
      await requestPasswordReset({ email: email.trim() });
      setTokenSent(true);
      setTokenValidated(false);
      setSuccess('Doğrulama kodu mail adresinize gönderildi.');
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kod gönderilemedi.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleValidateToken(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!email.trim() || !token.trim()) {
      setError('E-posta ve kod alanları zorunludur.');
      return;
    }

    setLoading(true);
    try {
      await validatePasswordResetToken({
        email: email.trim(),
        token: token.trim(),
      });
      setTokenValidated(true);
      setSuccess('Kod doğrulandı. Yeni şifrenizi belirleyebilirsiniz.');
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kod doğrulanamadı.'));
    } finally {
      setLoading(false);
    }
  }

  async function handleResetPassword(e: FormEvent) {
    e.preventDefault();
    setError('');
    setSuccess('');

    if (!tokenValidated) {
      setError('Önce kodu doğrulayın.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setError('Yeni şifre ile tekrarı eşleşmiyor.');
      return;
    }
    if (!allPasswordRulesMet) {
      setError('Yeni şifre güvenlik kurallarını karşılamıyor.');
      return;
    }

    setLoading(true);
    try {
      await resetPasswordWithToken({
        email: email.trim(),
        token: token.trim(),
        new_password: newPassword,
      });
      setNewPassword('');
      setConfirmPassword('');
      setToken('');
      setTokenSent(false);
      setTokenValidated(false);
      setSuccess('Şifreniz güncellendi.');
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Şifre güncellenemedi.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {success && (
        <div className="rounded-xl border border-success/20 bg-success/5 px-4 py-3 text-sm font-medium text-success text-center">
          {success}
        </div>
      )}
      {error && (
        <div className="rounded-xl border border-error/20 bg-error/5 px-4 py-3 text-sm font-medium text-error text-center">
          {error}
        </div>
      )}

      <div>
        {!tokenSent && !tokenValidated && (
          <form onSubmit={handleSendToken} className="space-y-5 animate-in fade-in zoom-in-95 duration-300">
            <div className="space-y-1">
              <Input
                label="E-posta Adresi"
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                disabled={lockEmail || loading}
                autoComplete="email"
                placeholder="ornek@sirket.com"
              />
            </div>
            <Button type="submit" variant="primary" loading={loading} className="w-full h-12 text-base shadow-md hover:shadow-lg transition-all">
              <MailCheck className="h-5 w-5 mr-2" />
              Doğrulama Kodu Gönder
            </Button>
          </form>
        )}

        {tokenSent && !tokenValidated && (
          <form onSubmit={handleValidateToken} className="space-y-5 animate-in fade-in zoom-in-95 duration-300">
            <div className="text-center space-y-1.5 mb-2">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary-soft text-primary mb-3 shadow-inner">
                <ShieldCheck className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-text-heading">Kodu Girin</p>
              <p className="text-xs text-text-body px-4">
                <span className="font-medium text-primary">{email}</span> adresine gönderilen 6 haneli kodu giriniz.
              </p>
            </div>
            
            <div className="flex justify-center py-2">
              <OtpCodeInput value={token} onChange={setToken} disabled={loading} />
            </div>

            <div className="space-y-3 pt-2">
              <Button type="submit" variant="primary" loading={loading} className="w-full h-12 text-base shadow-md hover:shadow-lg transition-all">
                Kodu Doğrula
              </Button>
              <button
                type="button"
                onClick={() => {
                  setTokenSent(false);
                  setError('');
                  setSuccess('');
                }}
                disabled={loading}
                className="w-full text-sm font-medium text-text-muted hover:text-primary transition-colors"
              >
                Geri dön ve e-postayı değiştir
              </button>
            </div>
          </form>
        )}

        {tokenValidated && (
          <form onSubmit={handleResetPassword} className="space-y-5 animate-in fade-in zoom-in-95 duration-300">
            <div className="text-center mb-4">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-success/10 text-success mb-3 shadow-inner">
                <KeyRound className="h-6 w-6" />
              </div>
              <p className="text-sm font-semibold text-text-heading">Yeni Şifre Belirleyin</p>
            </div>

            <div className="space-y-4">
              <Input
                label="Yeni şifre"
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="••••••••"
              />
              
              {newPassword.length > 0 && (
                <div className="rounded-xl bg-slate-50 border border-slate-100 p-3 shadow-inner">
                  <ul className="space-y-1.5">
                    {passwordRules.map((rule) => (
                      <li key={rule.label} className="flex items-center gap-2 text-xs">
                        {rule.met ? (
                          <Check className="h-3.5 w-3.5 text-success shrink-0" />
                        ) : (
                          <X className="h-3.5 w-3.5 text-text-muted shrink-0" />
                        )}
                        <span className={rule.met ? 'text-success font-medium' : 'text-text-muted'}>{rule.label}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <Input
                label="Yeni şifre (tekrar)"
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
                placeholder="••••••••"
              />
            </div>

            <div className="space-y-3 pt-4">
              <Button type="submit" variant="primary" loading={loading} disabled={!allPasswordRulesMet} className="w-full h-12 text-base shadow-md hover:shadow-lg transition-all">
                Şifreyi Güncelle
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
