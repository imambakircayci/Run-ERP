'use client';

import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { RequirementsPlanningView } from '@/features/procurement/RequirementsPlanningView';
import { useProcurementFormRemountKey } from '@/features/procurement/useProcurementFormRemountKey';

function IhtiyacPlanningInner() {
  const remountSeq = useProcurementFormRemountKey('/dashboard/procurement/ihtiyac-planlamasi');
  const searchParams = useSearchParams();
  return <RequirementsPlanningView key={`${remountSeq}-${searchParams.toString()}`} />;
}

function Fallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
      <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
      Yükleniyor…
    </div>
  );
}

export default function ProcurementIhtiyacPlanlamasiPage() {
  return (
    <Suspense fallback={<Fallback />}>
      <IhtiyacPlanningInner />
    </Suspense>
  );
}
