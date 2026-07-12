'use client';

import { Suspense } from 'react';
import ProcurementProcessListsView from '@/features/procurement/ProcurementProcessListsView';
import { useProcurementFormRemountKey } from '@/features/procurement/useProcurementFormRemountKey';

function ListFallback() {
  return (
    <div className="flex min-h-[240px] items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50/50 text-sm text-slate-500">
      Yükleniyor…
    </div>
  );
}

function Inner() {
  const remountSeq = useProcurementFormRemountKey('/dashboard/procurement/siparisler');
  return <ProcurementProcessListsView key={remountSeq} fixedTur="siparis" />;
}

export default function ProcurementSiparislerPage() {
  return (
    <Suspense fallback={<ListFallback />}>
      <Inner />
    </Suspense>
  );
}
