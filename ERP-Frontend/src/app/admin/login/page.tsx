'use client';

import { useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { Shield, LogIn } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import { adminLogin } from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import BrandLogo from '@/components/BrandLogo';
import { getAxiosErrorMessage } from '@/utils/apiError';

export default function AdminLoginPage() {
  const router = useRouter();
  const setAdmin = useAdminStore((s) => s.setAdmin);

  const [systemKey, setSystemKey] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');

    if (!systemKey.trim()) {
      setError('Sistem erişim anahtarı zorunludur.');
      return;
    }

    setLoading(true);
    try {
      const token = await adminLogin(systemKey.trim());
      setAdmin(systemKey.trim(), token);
      router.push('/admin');
    } catch (err) {
      setError(
        getAxiosErrorMessage(
          err,
          'Erişim anahtarı doğrulanamadı. Bilgilerinizi kontrol edip tekrar deneyin.',
        ),
      );
    } finally {
      setLoading(false);
    }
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
            <p className="mt-4 max-w-sm text-sm font-medium leading-relaxed text-slate-600">
              Bu alan yalnızca yetkili yöneticiler içindir; erişim kurumunuz tarafından verilen anahtar ile sağlanır.
            </p>
          </div>
        </div>

        <div className="p-6 sm:p-8">
          <div className="mb-6 rounded-2xl border border-slate-200 bg-slate-50 px-4 py-3.5 text-sm leading-relaxed text-slate-800 shadow-inner">
            <span className="font-semibold text-slate-900">Güvenlik:</span> Erişim anahtarınızı üçüncü kişilerle
            paylaşmayın. Oturumunuz bu cihazda güvenli biçimde saklanır.
          </div>

          {error && (
            <div className="mb-6 rounded-xl bg-error/10 border border-error/25 px-4 py-3 text-sm font-medium text-red-800" role="alert">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <Input
              label="Sistem erişim anahtarı"
              type="password"
              placeholder="Erişim anahtarınızı girin"
              value={systemKey}
              onChange={(e) => setSystemKey(e.target.value)}
              autoComplete="off"
            />

            <Button type="submit" loading={loading} className="w-full" size="lg">
              <LogIn className="h-4 w-4" />
              Oturum aç
            </Button>
          </form>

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
