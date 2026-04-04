'use client';

import { useState, type FormEvent } from 'react';
import Link from 'next/link';
import { ArrowRight, Send, CheckCircle } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { registerCompany } from '@/features/auth/services/authApi';
import type { AxiosError } from 'axios';
import type { APIResponse } from '@/types';
import BrandLogo from '@/components/BrandLogo';

interface FieldErrors {
  companyName?: string;
  contactName?: string;
  contactEmail?: string;
}

export default function RegisterPage() {
  const [companyName, setCompanyName] = useState('');
  const [contactName, setContactName] = useState('');
  const [contactEmail, setContactEmail] = useState('');
  const [contactPhone, setContactPhone] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [submitted, setSubmitted] = useState(false);

  function validate(): boolean {
    const errors: FieldErrors = {};

    if (!companyName.trim() || companyName.trim().length < 2) {
      errors.companyName = 'Şirket adı en az 2 karakter olmalı.';
    }
    if (!contactName.trim() || contactName.trim().length < 2) {
      errors.contactName = 'Ad Soyad en az 2 karakter olmalı.';
    }
    if (!contactEmail.trim()) {
      errors.contactEmail = 'E-posta adresi zorunludur.';
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!validate()) return;

    setLoading(true);
    try {
      await registerCompany({
        company_name: companyName.trim(),
        contact_name: contactName.trim(),
        contact_email: contactEmail.trim(),
        contact_phone: contactPhone.trim() || undefined,
      });
      setSubmitted(true);
    } catch (err) {
      const axiosErr = err as AxiosError<APIResponse>;
      const msg = axiosErr.response?.data?.message;
      setError(msg || 'Başvuru gönderilemedi. Lütfen tekrar deneyin.');
    } finally {
      setLoading(false);
    }
  }

  if (submitted) {
    return (
      <>
        <div className="mb-8 flex items-center justify-between gap-4 lg:hidden">
          <BrandLogo compact showSubtitle subtitle="Başvuru merkezi" />
          <Link href="/" className="text-sm font-medium text-primary transition hover:text-primary-hover">
            Ana ekran
          </Link>
        </div>

        <div className="text-center space-y-5">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-success/10 shadow-[0_18px_40px_rgba(34,197,94,0.18)]">
            <CheckCircle className="h-8 w-8 text-success" />
          </div>
          <h1 className="text-2xl font-bold text-text-heading">Başvurunuz Alındı</h1>
          <p className="text-text-body leading-relaxed">
            Başvurunuz başarıyla iletildi. Ekibimiz en kısa sürede sizinle
            iletişime geçecektir. Hesabınız aktif edildikten sonra size iletilen
            bilgilerle giriş yapabilirsiniz.
          </p>
          <Link
            href="/login"
            className="inline-block mt-4 text-sm font-medium text-primary hover:text-primary-hover transition-colors"
          >
            Giriş sayfasına dön
          </Link>
          <div className="text-xs text-text-muted">
            İsterseniz önce{' '}
            <Link href="/" className="font-medium text-primary hover:text-primary-hover">
              ana ekrana
            </Link>{' '}
            dönüp platformu inceleyebilirsiniz.
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      <div className="mb-4 flex items-center justify-between gap-4 lg:hidden">
        <BrandLogo compact showSubtitle subtitle="Şirket başvurusu" />
        <Link
          href="/"
          className="text-sm font-semibold text-primary underline-offset-4 transition hover:text-primary-hover hover:underline"
        >
          Ana ekran
        </Link>
      </div>
      <p className="mb-6 text-sm font-medium leading-relaxed text-slate-600 lg:hidden">
        Ön kayıt için bilgilerinizi bırakın; onay sürecinde sizinle iletişime geçilir.
      </p>

      <div className="mb-8 hidden flex-col items-center text-center lg:flex">
        <BrandLogo showSubtitle subtitle="Şirket başvurusu" />
        <p className="mt-4 max-w-md text-base font-medium leading-relaxed text-slate-600">
          Formu doldurun; ekibimiz başvurunuzu değerlendirip hesap oluşturma sürecinde sizinle iletişime geçsin.
        </p>
      </div>

      <div className="mb-6 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm leading-relaxed text-slate-800 shadow-inner">
        Onay sonrası giriş bilgileriniz güvenli kanalla iletilir. Zaten hesabınız varsa doğrudan giriş yapın.
      </div>

      {error && (
        <div className="mb-6 rounded-xl bg-error/10 border border-error/25 px-4 py-3 text-sm font-medium text-red-800" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Input
          label="Şirket Adı"
          placeholder="Örn: Yılmaz Teknoloji A.Ş."
          value={companyName}
          onChange={(e) => setCompanyName(e.target.value)}
          error={fieldErrors.companyName}
        />

        <Input
          label="Yetkili Ad Soyad"
          placeholder="Ad Soyad"
          value={contactName}
          onChange={(e) => setContactName(e.target.value)}
          error={fieldErrors.contactName}
          autoComplete="name"
        />

        <Input
          label="E-posta"
          type="email"
          placeholder="yetkili@sirket.com"
          value={contactEmail}
          onChange={(e) => setContactEmail(e.target.value)}
          error={fieldErrors.contactEmail}
          autoComplete="email"
        />

        <Input
          label="Telefon (opsiyonel)"
          type="tel"
          placeholder="05XX XXX XX XX"
          value={contactPhone}
          onChange={(e) => setContactPhone(e.target.value)}
          autoComplete="tel"
        />

        <Button type="submit" loading={loading} className="w-full" size="lg">
          <Send className="h-4 w-4" />
          Başvuru Gönder
        </Button>
      </form>

      <p className="mt-8 text-center text-sm text-slate-600">
        Zaten hesabınız var mı?{' '}
        <Link href="/login" className="font-semibold text-primary underline-offset-2 hover:text-primary-hover hover:underline">
          Giriş yapın
        </Link>
      </p>

      <div className="mt-6 flex items-center justify-center border-t border-slate-100 pt-6 text-xs text-slate-500">
        <Link href="/" className="inline-flex items-center gap-1 font-semibold text-slate-600 hover:text-primary">
          Kurumsal ana sayfa
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>
    </>
  );
}
