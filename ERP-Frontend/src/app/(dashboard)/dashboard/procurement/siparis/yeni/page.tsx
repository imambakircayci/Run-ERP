'use client';

import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { PurchaseOrderCreateScreen } from '@/features/procurement/PurchaseOrderScreen';
import { useProcurementFormRemountKey } from '@/features/procurement/useProcurementFormRemountKey';

function SasFormFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
      <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
      Form yükleniyor…
    </div>
  );
}

function SiparisYeniInner() {
  const remountSeq = useProcurementFormRemountKey('/dashboard/procurement/siparis/yeni');
  const searchParams = useSearchParams();
  /** Yalnızca ?pr=/?id= değişiminde remount; boş URL'de hep aynı anahtar (talebi URL'den zorlamasın). */
  const bootKeyPo = searchParams.get('id')?.trim();
  const bootKeyPr = searchParams.get('pr')?.trim();
  const bootKey = bootKeyPo ? `id:${bootKeyPo}` : bootKeyPr ? `pr:${bootKeyPr}` : 'yeni';
  return <PurchaseOrderCreateScreen key={`${remountSeq}-${bootKey}`} />;
}

export default function SiparisYeniPage() {
  return (
    <Suspense fallback={<SasFormFallback />}>
      <SiparisYeniInner />
    </Suspense>
  );
}
