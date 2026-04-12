'use client';

import { useMemo } from 'react';
import { Sparkles, Warehouse } from 'lucide-react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { STOCK_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';

export default function StockHubPage() {
  const catalogRoutes = useAuthorizationStore((s) => s.catalog?.routes);
  const { hasAllPermissions, hasAnyPermission } = usePermissions();
  const canView = hasAllPermissions([STOCK_VIEW]);

  const candidates = useMemo(
    () =>
      buildSectionShortcutCandidates(
        '/dashboard/materials',
        catalogRoutes,
        hasAllPermissions,
        hasAnyPermission,
      ),
    [catalogRoutes, hasAllPermissions, hasAnyPermission],
  );

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfayı görüntülemek için yetkiniz yok.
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
              Stok
            </div>
            <p className="max-w-2xl text-sm leading-6 text-white/82">
              Bakiyeler, manuel stok hareketleri ve hareket geçmişi. Kısayollar malzeme menüsü ile ortaktır.
            </p>
          </div>
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
            <Warehouse className="h-5 w-5" aria-hidden />
          </div>
        </div>
      </div>

      <SectionShortcutGrid
        sectionKey="/dashboard/materials"
        description="Malzeme menüsü kısayolları (stok, BOM, malzeme kartları vb.)."
        candidates={candidates}
      />
    </div>
  );
}
