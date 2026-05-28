'use client';

import { Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import PackageMaterialWizard from '@/features/materials/PackageMaterialWizard';

function YeniPaketMalzemeInner() {
  const searchParams = useSearchParams();
  const id = searchParams.get('id');
  const modeParam = searchParams.get('mode');
  const mode: 'new' | 'view' | 'edit' = id
    ? modeParam === 'edit'
      ? 'edit'
      : 'view'
    : 'new';
  return (
    <div className="flex h-full min-h-0 w-full min-w-0 flex-1 flex-col">
      <PackageMaterialWizard existingMaterialId={id} mode={mode} />
    </div>
  );
}

export default function YeniPaketMalzemePage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-border bg-card p-6 text-text-body">Yükleniyor…</div>
      }
    >
      <YeniPaketMalzemeInner />
    </Suspense>
  );
}
