'use client';

import { useMemo } from 'react';
import { ShoppingCart, Sparkles } from 'lucide-react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { PROCUREMENT_SUITE_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';

export default function ProcurementHubPage() {
  const catalogRoutes = useAuthorizationStore((s) => s.catalog?.routes);
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const canSuite = hasAllPermissions([PROCUREMENT_SUITE_VIEW]);

  const candidates = useMemo(
    () =>
      buildSectionShortcutCandidates(
        '/dashboard/procurement',
        catalogRoutes,
        hasAllPermissions,
        hasAnyPermission,
      ),
    [catalogRoutes, hasAllPermissions, hasAnyPermission],
  );

  if (!canSuite) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu bölümü görüntülemek için &quot;Satınalma süreçleri (menü)&quot; yetkisi gerekir. Yönetici panelinde
        izin paketine <code className="rounded bg-slate-100 px-1 text-xs">dashboard.procurement.suite.view</code> ve
        alt modül anahtarlarını ekleyin.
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
              Satınalma süreçleri
            </div>
            <p className="max-w-2xl text-sm leading-6 text-white/82">
              Talep, sipariş, mal kabul ve fatura adımlarına buradan geçin. Bazı ekranlar geliştirme aşamasındadır.
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <ShoppingCart className="h-5 w-5" aria-hidden />
          </div>
        </div>
      </div>

      <SectionShortcutGrid
        sectionKey="/dashboard/procurement"
        description="Satınalma menüsündeki uygulamalar; sıra ve görünürlüğü kişiselleştirin."
        candidates={candidates}
      />
    </div>
  );
}
