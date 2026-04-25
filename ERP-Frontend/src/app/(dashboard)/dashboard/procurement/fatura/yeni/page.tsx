'use client';

import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import ProcurementInvoiceEntryScreen from '@/features/procurement/ProcurementInvoiceEntryScreen';

function FaturaFormFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
      <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
      Yükleniyor…
    </div>
  );
}

export default function ProcurementFaturaYeniPage() {
  return (
    <Suspense fallback={<FaturaFormFallback />}>
      <ProcurementInvoiceEntryScreen />
    </Suspense>
  );
}
