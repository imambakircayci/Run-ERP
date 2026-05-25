'use client';

import { Suspense } from 'react';

import { StandaloneSalesInvoiceWorkspace } from '@/features/sales/components/StandaloneSalesInvoiceWorkspace';

export default function StandaloneSalesInvoicePage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-[#ebebeb] bg-white px-4 py-8 text-center text-sm text-[#888]">
          Yükleniyor…
        </div>
      }
    >
      <StandaloneSalesInvoiceWorkspace />
    </Suspense>
  );
}
