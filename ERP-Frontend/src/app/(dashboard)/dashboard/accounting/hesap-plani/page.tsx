'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import Card from '@/components/ui/Card';
import { ACCOUNTING_GL_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';

export default function AccountingGlPage() {
  const { hasAllPermissions } = usePermissions();
  const can = hasAllPermissions([ACCOUNTING_GL_VIEW]);

  if (!can) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfa için muhasebe hesap planı görüntüleme yetkisi gerekir.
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
        <h1 className="text-2xl font-bold text-text-heading">Hesap planı</h1>
      </div>
      <Card className="rounded-2xl border-slate-200/90 p-6 text-sm text-text-body leading-relaxed">
        <p>
          Backend uçları: <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">GET/POST /api/v1/gl-accounts</code> ve
          ilgili muhasebe kurulum API’leri hazır. Tam grid ve formlar bir sonraki iterasyonda eklenecek; şimdilik Swagger veya
          API istemcisi ile deneyebilirsiniz.
        </p>
      </Card>
    </div>
  );
}
