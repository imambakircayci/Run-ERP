'use client';

import { Suspense, useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import { PurchaseOrderCreateScreen } from '@/features/procurement/PurchaseOrderScreen';
import { PROCUREMENT_SIPARIS_YENI_RESET_QS } from '@/features/procurement/procurementUi';
import { randomUUID } from '@/utils/randomUUID';

function SasFormFallback() {
  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
      <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
      Form yükleniyor…
    </div>
  );
}

function SiparisYeniInner() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const qs = searchParams.toString();

  /** Liste ↔ yeni gidişleri zaten tam sayfa kurar; `_f` aynı URL’ye tekrar tıklanınca formu sıfırlar. */
  const [visitId, setVisitId] = useState(() => randomUUID());

  useEffect(() => {
    const p = new URLSearchParams(qs);
    if (!p.has(PROCUREMENT_SIPARIS_YENI_RESET_QS)) return;
    p.delete(PROCUREMENT_SIPARIS_YENI_RESET_QS);
    setVisitId(randomUUID());
    const next = p.toString();
    router.replace(`${pathname}${next ? `?${next}` : ''}`, { scroll: false });
  }, [pathname, qs, router]);

  /** `pr` anahtara dahil edilmez; talep seçimi form içi URL senkronu ile güncellenir, böylece `pr` silinince form sıfırlanırken tam remount olmaz. */
  const bootKeyPo = searchParams.get('id')?.trim();
  const bootKey = bootKeyPo ? `id:${bootKeyPo}` : 'yeni';
  return <PurchaseOrderCreateScreen key={`${visitId}-${bootKey}`} />;
}

export default function SiparisYeniPage() {
  return (
    <Suspense fallback={<SasFormFallback />}>
      <SiparisYeniInner />
    </Suspense>
  );
}
