'use client';

import { useMemo } from 'react';
import { Sparkles, Store } from 'lucide-react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import SectionShortcutGrid from '@/features/ui-layout/components/SectionShortcutGrid';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';

export default function SalesHubPage() {
  const catalogRoutes = useAuthorizationStore((s) => s.catalog?.routes);
  const canSuite = true;

  const candidates = useMemo(
    () =>
      buildSectionShortcutCandidates('/dashboard/sales', catalogRoutes),
    [catalogRoutes],
  );

  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
        <div className="space-y-6">
          <div className="page-banner rounded-[1.4rem] p-4 text-white sm:p-5">
            <div className="relative z-10 flex items-start justify-between gap-4">
              <div className="min-w-0 space-y-2">
                <div className="inline-flex items-center gap-2 rounded-full border border-white/18 bg-white/10 px-3 py-1 text-xs font-medium text-white/78">
                  <Sparkles className="h-3.5 w-3.5" />
                  Satış süreçleri
                </div>
                <p className="max-w-2xl text-sm leading-6 text-white/82">
                  Sipariş (rezerv), teslimat (601) ve fatura adımları. İrsaliye kullanımı siparişte tanımlanır.
                </p>
              </div>
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/18 bg-white/10 text-white/90">
                <Store className="h-5 w-5" aria-hidden />
              </div>
            </div>
          </div>

          <SectionShortcutGrid
            sectionKey="/dashboard/sales"
            description="Satış menüsündeki uygulamalar; sıra ve görünürlüğü kişiselleştirin."
            candidates={candidates}
          />
        </div>
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
