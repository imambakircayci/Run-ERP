'use client';

import { Suspense } from 'react';
import StockMovementWorkspace from '@/features/stock/components/StockMovementWorkspace';

export default function YeniStokHareketiPage() {
  return (
    <Suspense fallback={null}>
      <StockMovementWorkspace />
    </Suspense>
  );
}
