'use client';

import { useEffect, useMemo, useState } from 'react';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import ProcurementHubView from '@/features/procurement/ProcurementHubView';
import { ProcurementDashboardShell } from '@/features/procurement/procurementUi';
import {
  getProcurementWorkspaceSummary,
  type ProcurementWorkspaceSummary,
} from '@/features/procurement/services/procurementApi';

export default function ProcurementHubPage() {
  const catalogRoutes = useAuthorizationStore((s) => s.catalog?.routes);
  const [summary, setSummary] = useState<ProcurementWorkspaceSummary | null>(null);
  const [sumLoading, setSumLoading] = useState(true);

  useEffect(() => {
    void getProcurementWorkspaceSummary()
      .then(setSummary)
      .catch(() => setSummary(null))
      .finally(() => setSumLoading(false));
  }, []);

  const candidates = useMemo(
    () => buildSectionShortcutCandidates('/dashboard/procurement', catalogRoutes),
    [catalogRoutes],
  );

  return (
    <ProcurementDashboardShell>
      <ProcurementHubView summary={summary} sumLoading={sumLoading} candidates={candidates} />
    </ProcurementDashboardShell>
  );
}
