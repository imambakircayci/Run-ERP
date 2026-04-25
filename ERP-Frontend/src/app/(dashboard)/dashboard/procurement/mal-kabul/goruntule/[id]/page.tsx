'use client';

import { useEffect } from 'react';
import { Loader2 } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { PROCUREMENT_MAK_YENI_HREF } from '@/features/procurement/procurementUi';

/** Eski `/goruntule/{id}` bağlantıları `yeni?mak=` ekranına yönlendirilir. */
export default function ProcurementMalKabulGoruntulePage() {
  const params = useParams();
  const router = useRouter();
  const id = typeof params.id === 'string' ? params.id : Array.isArray(params.id) ? params.id[0] : '';

  useEffect(() => {
    if (!id) return;
    router.replace(`${PROCUREMENT_MAK_YENI_HREF}?mak=${encodeURIComponent(id)}`);
  }, [id, router]);

  if (!id) {
    return <div className="p-4 text-sm text-[var(--pr-ink-3)]">Geçersiz mal kabul bağlantısı.</div>;
  }

  return (
    <div className="flex min-h-[40vh] items-center justify-center gap-2 text-sm text-[var(--pr-ink-3)]">
      <Loader2 className="h-5 w-5 animate-spin text-[var(--pr-blue)]" />
      Belge formu açılıyor…
    </div>
  );
}
