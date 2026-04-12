'use client';

import Link from 'next/link';
import { ArrowLeft, KeyRound } from 'lucide-react';
import PasswordResetFlow from '@/features/security/components/PasswordResetFlow';

export default function ForgotPasswordPage() {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <Link href="/login" className="inline-flex items-center gap-2 text-sm font-semibold text-primary hover:text-primary-hover">
          <ArrowLeft className="h-4 w-4" />
          Girişe dön
        </Link>
        <div className="flex items-center gap-3">
          <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
            <KeyRound className="h-5 w-5" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold text-text-heading">Şifremi unuttum</h1>
            <p className="mt-1 text-sm text-text-body">
              Mailinize gelen kod ile yeni şifrenizi belirleyin.
            </p>
          </div>
        </div>
      </div>

      <PasswordResetFlow />
    </div>
  );
}
