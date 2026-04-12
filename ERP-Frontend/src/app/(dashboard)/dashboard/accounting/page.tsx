'use client';

import Link from 'next/link';
import { ArrowRight, ClipboardList, LayoutDashboard, ListOrdered, Settings2, Sparkles } from 'lucide-react';
import Card from '@/components/ui/Card';
import {
  ACCOUNTING_FI_VIEW,
  ACCOUNTING_GL_VIEW,
  ACCOUNTING_SETUP_MANAGE,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';

export default function AccountingHubPage() {
  const { hasAllPermissions } = usePermissions();
  const canGl = hasAllPermissions([ACCOUNTING_GL_VIEW]);
  const canFi = hasAllPermissions([ACCOUNTING_FI_VIEW]);
  const canSetup = hasAllPermissions([ACCOUNTING_SETUP_MANAGE]);

  if (!canGl) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu bölümü görüntülemek için &quot;Hesap planını görüntüle&quot; (muhasebe) yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="page-banner rounded-[1.4rem] p-4 text-white sm:p-5">
        <div className="relative z-10 flex items-start justify-between gap-4">
          <div className="min-w-0 space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
              <Sparkles className="h-3.5 w-3.5" />
              Muhasebe
            </div>
            <p className="max-w-2xl text-sm leading-6 text-white/82">
              Hesap planı, FI belgeleri ve şube / kasa / banka tanımlarına buradan geçin.
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <LayoutDashboard className="h-5 w-5" aria-hidden />
          </div>
        </div>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md">
          <div className="flex items-start gap-4">
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-100 text-sky-900">
              <ListOrdered className="h-5 w-5" />
            </span>
            <div className="min-w-0 flex-1">
              <h3 className="font-semibold text-slate-900">Hesap planı</h3>
              <p className="mt-1 text-sm text-slate-600">GL hesapları ve eşlemeler (API hazır).</p>
              <Link
                href="/dashboard/accounting/hesap-plani"
                className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-sky-900 hover:text-sky-950"
              >
                Git
                <ArrowRight className="h-4 w-4" />
              </Link>
            </div>
          </div>
        </Card>

        {canFi && (
          <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md">
            <div className="flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-emerald-100 text-emerald-900">
                <ClipboardList className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-slate-900">Muhasebe belgeleri</h3>
                <p className="mt-1 text-sm text-slate-600">FI belge listesi ve detay (API hazır).</p>
                <Link
                  href="/dashboard/accounting/belgeler"
                  className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-emerald-900 hover:text-emerald-950"
                >
                  Git
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </Card>
        )}

        {canSetup && (
          <Card className="rounded-2xl border-slate-200/90 p-6 transition hover:border-sky-200 hover:shadow-md sm:col-span-2">
            <div className="flex items-start gap-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-amber-100 text-amber-900">
                <Settings2 className="h-5 w-5" />
              </span>
              <div className="min-w-0 flex-1">
                <h3 className="font-semibold text-slate-900">Tanımlar</h3>
                <p className="mt-1 text-sm text-slate-600">Şube, kasa defteri ve banka hesabı (API hazır).</p>
                <Link
                  href="/dashboard/accounting/tanimlar"
                  className="mt-4 inline-flex items-center gap-1.5 text-sm font-semibold text-amber-900 hover:text-amber-950"
                >
                  Git
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
