'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

/** Eski doğrudan URL'ler: `/dashboard/sales/fatura?orderId=…` ile birleştirildi. */
function IadeSiparisiRedirectInner() {
  const router = useRouter();
  const sp = useSearchParams();

  useEffect(() => {
    const orderId = sp.get('orderId')?.trim() || sp.get('returnOrderId')?.trim() || '';
    const creditNoteId = sp.get('creditNoteId')?.trim() || '';
    const returnTo = sp.get('returnTo')?.trim() || '';
    const sourceInvoiceId = sp.get('sourceInvoiceId')?.trim() || '';

    const qs = new URLSearchParams();
    if (orderId) qs.set('orderId', orderId);
    if (sourceInvoiceId) qs.set('sourceInvoiceId', sourceInvoiceId);
    if (creditNoteId) qs.set('creditNoteId', creditNoteId);
    if (returnTo) qs.set('returnTo', returnTo);

    router.replace(qs.toString() ? `/dashboard/sales/fatura?${qs.toString()}` : '/dashboard/sales/fatura');
  }, [router, sp]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center text-sm text-text-muted">Yönlendiriliyorsunuz…</div>
  );
}

export default function IadeSiparisiPage() {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-[40vh] items-center justify-center text-sm text-text-muted">Yükleniyor…</div>
      }
    >
      <IadeSiparisiRedirectInner />
    </Suspense>
  );
}
