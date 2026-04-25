'use client';

import { Suspense } from 'react';
import ProcurementProcessListsView from '@/features/procurement/ProcurementProcessListsView';

function ListelerFallback() {
  return (
    <div className="flex min-h-[240px] items-center justify-center rounded-xl border border-slate-200/80 bg-slate-50/50 text-sm text-slate-500">
      Yükleniyor…
    </div>
  );
}

export default function ProcurementListelerPage() {
  return (
    <Suspense fallback={<ListelerFallback />}>
      <ProcurementProcessListsView />
    </Suspense>
  );
}
