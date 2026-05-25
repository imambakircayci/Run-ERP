'use client';

import { Suspense, useEffect, useMemo } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';

import { SalesReturnsScreen } from '@/features/sales/components/SalesReturnsScreen';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';

/**
 * `/dashboard/sales/iade` — İade yönetimi.
 *
 * - Derin bağlantı parametreleri (invoiceId/creditNoteId/orderId…) varsa eski davranış korunur:
 *   doğrudan fatura ekranındaki iade (kredi) akışına yönlendirilir.
 * - Parametre yoksa iade yönetim ekranı (iade siparişleri + iade faturaları) gösterilir.
 */
function SalesIadeRouter() {
  const router = useRouter();
  const sp = useSearchParams();

  const hasDeepLink = useMemo(
    () =>
      Boolean(
        sp.get('invoiceId')?.trim() ||
          sp.get('creditNoteId')?.trim() ||
          sp.get('orderId')?.trim() ||
          sp.get('returnOrderId')?.trim(),
      ),
    [sp],
  );

  useEffect(() => {
    if (!hasDeepLink) return;

    const invoiceId = sp.get('invoiceId')?.trim() ?? '';
    const creditNoteId = sp.get('creditNoteId')?.trim() ?? '';
    const orderId = sp.get('orderId')?.trim() ?? '';
    const returnOrderId = sp.get('returnOrderId')?.trim() ?? '';
    const returnTo = sp.get('returnTo')?.trim() ?? '';

    const ro = orderId || returnOrderId;
    if (ro) {
      const q = new URLSearchParams();
      q.set('orderId', ro);
      q.set('creditFlow', '1');
      q.set('entry', 'credit');
      if (creditNoteId) q.set('creditNoteId', creditNoteId);
      if (returnTo) q.set('returnTo', returnTo);
      router.replace(`/dashboard/sales/fatura?${q.toString()}`);
      return;
    }

    const q = new URLSearchParams();
    if (invoiceId) q.set('sourceInvoiceId', invoiceId);
    q.set('creditFlow', '1');
    q.set('entry', 'credit');
    if (creditNoteId) q.set('creditNoteId', creditNoteId);
    if (returnTo) q.set('returnTo', returnTo);

    if (q.toString()) {
      router.replace(`/dashboard/sales/fatura?${q.toString()}`);
    }
  }, [router, sp, hasDeepLink]);

  if (hasDeepLink) {
    return (
      <div className="mx-auto max-w-lg space-y-4 p-8 text-center text-text-body">
        <p className="text-sm text-text-muted">Yönlendiriliyorsunuz…</p>
        <Link href="/dashboard/sales/fatura" className="text-sm font-semibold text-primary underline">
          Yükleme takılırsa buraya tıklayın
        </Link>
      </div>
    );
  }

  return <SalesReturnsScreen />;
}

export default function SalesIadePage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto py-2 sm:py-3">
        <Suspense fallback={<div className="px-4 py-10 text-center text-sm text-text-muted">Yükleniyor…</div>}>
          <SalesIadeRouter />
        </Suspense>
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
