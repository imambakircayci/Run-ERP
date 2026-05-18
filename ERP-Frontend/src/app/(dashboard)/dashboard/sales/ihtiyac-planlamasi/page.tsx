'use client';

import { Suspense } from 'react';
import { Loader2 } from 'lucide-react';
import { useSearchParams } from 'next/navigation';
import { SalesRequirementPlanView } from '@/features/sales/components/SalesRequirementPlanView';

function SalesRequirementPlanInner() {
  const sp = useSearchParams();
  const orderId = (sp.get('orderId') ?? '').trim();
  return <SalesRequirementPlanView orderId={orderId} />;
}

function Fallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-text-muted">
      <Loader2 className="h-5 w-5 animate-spin text-primary" aria-hidden />
      Yükleniyor…
    </div>
  );
}

export default function SalesIhtiyacPlanlamasiPage() {
  return (
    <Suspense fallback={<Fallback />}>
      <SalesRequirementPlanInner />
    </Suspense>
  );
}
