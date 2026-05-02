'use client';

import { useEffect, useMemo, useState } from 'react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import ProcurementHubView from '@/features/procurement/ProcurementHubView';
import { ProcurementDashboardShell } from '@/features/procurement/procurementUi';
import { useProcurementFormRemountKey } from '@/features/procurement/useProcurementFormRemountKey';
import {
  getProcurementWorkspaceSummary,
  type ProcurementWorkspaceSummary,
} from '@/features/procurement/services/procurementApi';
import { buildSectionShortcutCandidates } from '@/features/ui-layout/shortcutCandidates';

export default function ProcurementHubPage() {
  const remountSeq = useProcurementFormRemountKey('/dashboard/procurement');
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
      <ProcurementHubView key={remountSeq} summary={summary} sumLoading={sumLoading} candidates={candidates} />
    </ProcurementDashboardShell>
  );
}
