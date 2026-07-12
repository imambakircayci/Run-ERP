'use client';

import { Suspense } from 'react';

import { SalesInvoiceWorkspace } from '@/features/sales/components/SalesInvoiceWorkspace';

export default function SalesInvoicePage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-[#ebebeb] bg-white px-4 py-8 text-center text-sm text-[#888]">
          Yükleniyor…
        </div>
      }
    >
      <SalesInvoiceWorkspace />
    </Suspense>
  );
}
