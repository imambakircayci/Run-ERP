'use client';

import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import ProcurementProcessListsView from '@/features/procurement/ProcurementProcessListsView';
import { useProcurementFormRemountKey } from '@/features/procurement/useProcurementFormRemountKey';

function ListelerFallback() {
  return (
    <div className="flex min-h-[240px] items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50/50 text-sm text-slate-500">
      Yükleniyor…
    </div>
  );
}

function ListelerInner() {
  const remountSeq = useProcurementFormRemountKey('/dashboard/procurement/listeler');
  return <ProcurementProcessListsView key={remountSeq} />;
}

export default function ProcurementListelerPage() {
  return (
    <Suspense fallback={<ListelerFallback />}>
      <ListelerInner />
    </Suspense>
  );
}
