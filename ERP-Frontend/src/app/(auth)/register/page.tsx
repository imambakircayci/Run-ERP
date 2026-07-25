'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, UserPlus } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { signup } from '@/features/auth/services/authApi';
import { getAxiosErrorMessage } from '@/utils/apiError';

export default function RegisterPage() {
  const router = useRouter();

  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [password, setPassword] = useState('');
  const [passwordConfirm, setPasswordConfirm] = useState('');
  const [acceptedTerms, setAcceptedTerms] = useState(false);
  const [acceptedKvkk, setAcceptedKvkk] = useState(false);
  const [acceptedMarketing, setAcceptedMarketing] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!companyName.trim() || !contactName.trim() || !contactEmail.trim() || !password) {
      setError('Zorunlu alanları doldurun.');
      return;
    }
    if (password !== passwordConfirm) {
      setError('Şifreler eşleşmiyor.');
      return;
    }
    if (!acceptedTerms || !acceptedKvkk) {
      setError(
        'Devam etmek için Üyelik Sözleşmesi, Gizlilik Politikası ve KVKK Aydınlatma Metni onaylarını işaretleyin.',
      );
      return;
    }

    setLoading(true);
    try {
      await signup({
        company_name: companyName.trim(),
        contact_name: contactName.trim(),
        contact_email: contactEmail.trim(),
        contact_phone: contactPhone.trim() || undefined,
        password,
        accepted_terms: acceptedTerms,
        accepted_kvkk_notice: acceptedKvkk,
        accepted_marketing: acceptedMarketing,
      });
      router.push('/login?registered=1');
    } catch (err) {
      setError(getAxiosErrorMessage(err, 'Kayıt tamamlanamadı.'));
    } finally {
      setLoading(false);
    }
  }

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-4 lg:hidden">
        <p className="text-sm font-semibold text-slate-700">Kayıt ol</p>
        <Link
          href="/"
          className="text-sm font-semibold text-primary underline-offset-4 transition hover:text-primary-hover hover:underline"
        >
          Ana ekran
        </Link>
      </div>

      <div className="rounded-2xl border border-slate-200/90 bg-white/90 p-6 shadow-[var(--shadow-soft)] sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <UserPlus className="h-5 w-5" />
          </span>
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-slate-900">Şirket kaydı</h1>
            <p className="text-sm text-slate-600">
              Yetkili hesabı için e-posta ve güçlü bir şifre belirleyin. Kayıt sonrası aynı bilgilerle giriş
              yapabilirsiniz.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          {error ? (
            <p className="rounded-xl border border-error/25 bg-error/10 px-3 py-2 text-sm text-error" role="alert">
              {error}
            </p>
          ) : null}

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Şirket adı"
              required
              autoComplete="organization"
              value={companyName}
              onChange={(e) => setCompanyName(e.target.value)}
            />
            <Input
              label="Yetkili adı soyadı"
              required
              autoComplete="name"
              value={contactName}
              onChange={(e) => setContactName(e.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="E-posta"
              type="email"
              required
              autoComplete="email"
              value={contactEmail}
              onChange={(e) => setContactEmail(e.target.value)}
            />
            <Input
              label="Telefon (isteğe bağlı)"
              type="tel"
              autoComplete="tel"
              value={contactPhone}
              onChange={(e) => setContactPhone(e.target.value)}
            />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <Input
              label="Şifre"
              type="password"
              required
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <Input
              label="Şifre (tekrar)"
              type="password"
              required
              autoComplete="new-password"
              value={passwordConfirm}
              onChange={(e) => setPasswordConfirm(e.target.value)}
            />
          </div>
          <p className="text-[11px] leading-tight text-slate-500 mt-0">
            En az 8 karakter; küçük harf, büyük harf, rakam ve özel karakter içermelidir.
          </p>

          <div className="space-y-1.5 rounded-xl border border-slate-200 bg-slate-50/70 p-2.5">
            <label className="flex items-start gap-2 text-[11px] leading-4 text-slate-700">
              <input
                type="checkbox"
                checked={acceptedTerms}
                onChange={(e) => setAcceptedTerms(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-primary focus:ring-primary"
              />
              <span>
                <Link
                  href="/legal/uyelik-sozlesmesi"
                  target="_blank"
                  className="font-semibold text-primary hover:underline"
                >
                  Üyelik Sözleşmesi
                </Link>{' '}
                ve{' '}
                <Link
                  href="/legal/gizlilik-politikasi"
                  target="_blank"
                  className="font-semibold text-primary hover:underline"
                >
                  Gizlilik Politikası
                </Link>
                ’nı okudum, kabul ediyorum. <span className="text-error">*</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-[11px] leading-4 text-slate-700">
              <input
                type="checkbox"
                checked={acceptedKvkk}
                onChange={(e) => setAcceptedKvkk(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-primary focus:ring-primary"
              />
              <span>
                <Link
                  href="/legal/kvkk-aydinlatma-metni"
                  target="_blank"
                  className="font-semibold text-primary hover:underline"
                >
                  KVKK Aydınlatma Metni
                </Link>
                ’ni okudum; kişisel verilerimin işlenmesi hakkında bilgilendirildim.{' '}
                <span className="text-error">*</span>
              </span>
            </label>
            <label className="flex items-start gap-2 text-[11px] leading-4 text-slate-600">
              <input
                type="checkbox"
                checked={acceptedMarketing}
                onChange={(e) => setAcceptedMarketing(e.target.checked)}
                className="mt-0.5 h-3.5 w-3.5 shrink-0 rounded border-slate-300 text-primary focus:ring-primary"
              />
              <span>
                Kampanyalardan haberdar olmak için elektronik ileti almak istiyorum. <span className="text-slate-400">(isteğe bağlı)</span>
              </span>
            </label>
          </div>

          <Button
            type="submit"
            className="w-full h-11"
            disabled={loading || !acceptedTerms || !acceptedKvkk}
          >
            {loading ? 'Kaydediliyor…' : 'Kayıt ol'}
            <ArrowRight className="ml-2 h-4 w-4" />
          </Button>

          <p className="text-center text-sm text-slate-600">
            Zaten hesabınız var mı?{' '}
            <Link className="font-semibold text-primary hover:underline" href="/login">
              Giriş yapın
            </Link>
          </p>
        </form>
      </div>
    </>
  );
}
