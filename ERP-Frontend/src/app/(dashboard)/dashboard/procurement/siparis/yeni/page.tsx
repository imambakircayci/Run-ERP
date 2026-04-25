'use client';

import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { PurchaseOrderCreateScreen } from '@/features/procurement/PurchaseOrderScreen';

function SasFormFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
      <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
      Form yükleniyor…
    </div>
  );
}

export default function SiparisYeniPage() {
  return (
    <Suspense fallback={<SasFormFallback />}>
      <PurchaseOrderCreateScreen />
    </Suspense>
  );
}
