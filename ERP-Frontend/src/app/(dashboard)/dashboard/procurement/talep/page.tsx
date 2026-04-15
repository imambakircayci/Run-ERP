'use client';

import { PROCUREMENT_REQUEST_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';

export default function ProcurementTalepPage() {
  const { hasAllPermissions } = usePermissions();
  const can = hasAllPermissions([PROCUREMENT_REQUEST_VIEW]);

  if (!can) {
    return (
      <div className="rounded-lg border border-neutral-200/90 bg-white p-6 text-text-body">
        Bu sayfa için satınalma talebi yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="-mx-4 -mb-8 min-h-[calc(100dvh-7rem)] bg-white sm:-mx-6 lg:-mx-8">
      <div className="px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        <h1 className="text-xl font-semibold tracking-tight text-neutral-900 sm:text-2xl">Satınalma talebi</h1>
        <p className="mt-1 max-w-3xl text-sm text-neutral-500">
          Talep oluşturma ve onay akışı eklendiğinde bu alan doldurulacaktır.
        </p>
        <p className="mt-6 text-sm leading-relaxed text-neutral-600">
          Bu modül henüz geliştirilmedi. Talep oluşturma, onay ve SAS’ye dönüşüm akışı eklenecektir.
        </p>
      </div>
    </div>
  );
}
