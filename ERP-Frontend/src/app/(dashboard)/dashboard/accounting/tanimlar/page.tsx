'use client';

import Link from 'next/link';
import { ArrowLeft, ArrowRight, Building2 } from 'lucide-react';
import Card from '@/components/ui/Card';
import { ACCOUNTING_SETUP_MANAGE } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';

export default function AccountingSetupPage() {
  const { hasAllPermissions } = usePermissions();
  const can = hasAllPermissions([ACCOUNTING_SETUP_MANAGE]);

  if (!can) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfa için muhasebe tanımları yönetim yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/accounting"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-2xl font-bold text-text-heading">Muhasebe tanımları</h1>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-primary/25">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <Building2 className="h-5 w-5" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold text-text-heading">Şube yönetimi</h2>
              <p className="mt-1 text-sm text-text-body">
                Şube <strong>kodu</strong> (ör. MAIN), ad, açıklama, sıra, Merkez/varsayılan ve aktiflik. Yeni şube
                oluşturma ve liste bu ekranda.
              </p>
              <Link
                href="/dashboard/accounting/subeler"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-primary hover:underline"
              >
                Şube yönetimine git
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 text-sm text-text-body leading-relaxed">
          <h2 className="font-semibold text-text-heading">API</h2>
          <p className="mt-2">
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">GET/PATCH /api/v1/accounting/branches</code>
            , <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">…/bank-accounts</code>,{' '}
            <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">…/cash-journals</code>.
          </p>
          <p className="mt-3 text-text-muted">
            Kasa/banka tanımlarında şube seçimi:{' '}
            <Link href="/dashboard/finance-management/kasa/tanimlar" className="font-semibold text-primary hover:underline">
              Finans → Kasa yaratma
            </Link>
            .
          </p>
        </Card>
      </div>
    </div>
  );
}
