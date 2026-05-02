'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

/** Eski `/iade` ve order-bound redirect'ler: RETURN siparişi bağlı iade → `iade-siparisi`; aksi `/fatura`. */
export default function SalesIadeRedirectPage() {
  const router = useRouter();
  const sp = useSearchParams();

  useEffect(() => {
    const invoiceId = sp.get('invoiceId')?.trim() ?? '';
    const creditNoteId = sp.get('creditNoteId')?.trim() ?? '';
    const orderId = sp.get('orderId')?.trim() ?? '';
    const returnOrderId = sp.get('returnOrderId')?.trim() ?? '';
    const returnTo = sp.get('returnTo')?.trim() ?? '';

    const ro = orderId || returnOrderId;
    if (ro) {
      const q = new URLSearchParams();
      q.set('orderId', ro);
      if (creditNoteId) q.set('creditNoteId', creditNoteId);
      if (returnTo) q.set('returnTo', returnTo);
      router.replace(`/dashboard/sales/iade-siparisi?${q.toString()}`);
      return;
    }

    const q = new URLSearchParams();
    if (invoiceId) q.set('sourceInvoiceId', invoiceId);
    if (creditNoteId) q.set('creditNoteId', creditNoteId);
    if (returnTo) q.set('returnTo', returnTo);

    if (q.toString()) {
      router.replace(`/dashboard/sales/fatura?${q.toString()}`);
    }
  }, [router, sp]);

  return (
    <div className="mx-auto max-w-lg space-y-4 p-8 text-center text-text-body">
      <p className="text-sm text-text-muted">Yönlendiriliyorsunuz…</p>
      <Link href="/dashboard/sales/fatura" className="text-sm font-semibold text-primary underline">
        Yükleme takılırsa buraya tıklayın
      </Link>
      <div>
        <Link href="/dashboard/sales/teklif-listesi?tab=invoice" className="text-xs text-text-muted underline">
          Belge listesi
        </Link>
      </div>
    </div>
  );
}
