'use client';

import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import MalKabulScreen from '@/features/procurement/MalKabulScreen';
import { useProcurementFormRemountKey } from '@/features/procurement/useProcurementFormRemountKey';

function MalKabulYeniInner() {
  const remountSeq = useProcurementFormRemountKey('/dashboard/procurement/mal-kabul/yeni');
  const searchParams = useSearchParams();
  const mak = searchParams.get('mak')?.trim() || null;
  const pol = mak ? null : searchParams.get('pol')?.trim() || null;
  /**
   * Aynı /yeni route’u ?mak= / ?pol= ile açıp sonra sorgusuz açınca state sıfırlanmazdı;
   * sorgu imzası değişince tam remount. Menü ile çıkıp girmek için ayrıca remountSeq.
   */
  const screenKey = searchParams.toString();
  return (
    <MalKabulScreen
      key={`${remountSeq}-${screenKey}`}
      entryContext="procurement"
      initialPurchaseReceiptId={mak}
      initialPurchaseOrderLineId={pol}
    />
  );
}

function MalKabulYeniFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
      <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
      Form yükleniyor…
    </div>
  );
}

export default function ProcurementMalKabulYeniPage() {
  return (
    <Suspense fallback={<MalKabulYeniFallback />}>
      <MalKabulYeniInner />
    </Suspense>
  );
}
