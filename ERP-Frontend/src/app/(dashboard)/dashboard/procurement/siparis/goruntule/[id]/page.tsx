'use client';

import { useParams } from 'next/navigation';
import { PurchaseOrderDetailView } from '@/features/procurement/PurchaseOrderDetailView';

export default function SiparisGoruntulePage() {
  const params = useParams();
  const id = typeof params.id === 'string' ? params.id : Array.isArray(params.id) ? params.id[0] : '';
  if (!id) {
    return <div className="p-4 text-sm text-[var(--pr-ink-3)]">Geçersiz sipariş bağlantısı.</div>;
  }
  return <PurchaseOrderDetailView orderId={id} />;
}
