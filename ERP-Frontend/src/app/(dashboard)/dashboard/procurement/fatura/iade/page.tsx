'use client';

import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import ProcurementReturnInvoiceScreen from '@/features/procurement/ProcurementReturnInvoiceScreen';
import { useProcurementFormRemountKey } from '@/features/procurement/useProcurementFormRemountKey';

function IadeFormFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
      <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
      Yükleniyor…
    </div>
  );
}

function IadeYeniInner() {
  const remountSeq = useProcurementFormRemountKey('/dashboard/procurement/fatura/iade');
  const searchParams = useSearchParams();
  return <ProcurementReturnInvoiceScreen key={`${remountSeq}-${searchParams.toString()}`} />;
}

export default function ProcurementFaturaIadePage() {
  return (
    <Suspense fallback={<IadeFormFallback />}>
      <IadeYeniInner />
    </Suspense>
  );
}
