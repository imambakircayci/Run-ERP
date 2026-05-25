'use client';

import { Suspense } from 'react';

import { SalesDeliveryWorkspace } from '@/features/sales/components/SalesDeliveryWorkspace';

export default function SalesDeliveryPage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-xl border border-[#ebebeb] bg-white px-4 py-8 text-center text-sm text-[#888]">
          Yükleniyor…
        </div>
      }
    >
      <SalesDeliveryWorkspace />
    </Suspense>
  );
}
