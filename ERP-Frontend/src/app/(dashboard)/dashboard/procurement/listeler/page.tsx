'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';

/** Eski birleşik liste rotası: `?tur=` değerine göre ayrı liste ekranına yönlendirir. */
const TUR_ROUTE: Record<string, string> = {
  sat: 'talepler',
  siparis: 'siparisler',
  mak: 'mal-kabuller',
  fatura: 'faturalar',
  iade: 'iadeler',
};

function ListelerRedirect() {
  const router = useRouter();
  const searchParams = useSearchParams();
  useEffect(() => {
    const tur = (searchParams.get('tur') || 'sat').toLowerCase();
    const seg = TUR_ROUTE[tur] ?? 'talepler';
    const rest = new URLSearchParams(searchParams.toString());
    rest.delete('tur');
    const qs = rest.toString();
    router.replace(`/dashboard/procurement/${seg}${qs ? `?${qs}` : ''}`);
  }, [router, searchParams]);
  return (
    <div className="flex min-h-[240px] items-center justify-center text-sm text-slate-500">
      Yönlendiriliyor…
    </div>
  );
}

export default function ProcurementListelerPage() {
  return (
    <Suspense fallback={null}>
      <ListelerRedirect />
    </Suspense>
  );
}
