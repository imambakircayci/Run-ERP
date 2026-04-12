'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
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
      <Card className="rounded-2xl border-slate-200/90 p-6 text-sm text-text-body leading-relaxed">
        <p>
          Backend: <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">/api/v1/accounting/branches</code>,{' '}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">…/bank-accounts</code>,{' '}
          <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">…/cash-journals</code>. Yönetim ekranları
          eklenecektir.
        </p>
      </Card>
    </div>
  );
}
