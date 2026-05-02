'use client';

import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { PurchaseRequisitionEditor } from '@/features/procurement/PurchaseRequisitionEditor';
import { useProcurementFormRemountKey } from '@/features/procurement/useProcurementFormRemountKey';

function TalepYeniInner() {
  const remountSeq = useProcurementFormRemountKey('/dashboard/procurement/talep/yeni');
  const searchParams = useSearchParams();
  return <PurchaseRequisitionEditor key={`${remountSeq}-${searchParams.toString()}`} />;
}

function TalepYeniFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-slate-500">
      <Loader2 className="h-5 w-5 animate-spin text-sky-600" />
      Sayfa yüklenmektedir…
    </div>
  );
}

export default function TalepYeniPage() {
  return (
    <Suspense fallback={<TalepYeniFallback />}>
      <TalepYeniInner />
    </Suspense>
  );
}
