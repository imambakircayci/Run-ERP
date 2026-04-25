'use client';

import MaterialForm from '@/features/materials/MaterialForm';

export default function YeniMalzemePage() {
  const canAccess = true;

  if (!canAccess) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Malzeme oluşturulamadı.
      </div>
    );
  }

  return <MaterialForm mode="create" creationScope="standard" />;
}