'use client';

import { MATERIAL_CREATE, MATERIAL_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import MaterialForm from '@/features/materials/MaterialForm';

export default function YeniMalzemePage() {
  const { hasAllPermissions } = usePermissions();
  const canAccess = hasAllPermissions([MATERIAL_VIEW, MATERIAL_CREATE]);

  if (!canAccess) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Malzeme oluşturmak için gerekli yetkilere sahip değilsiniz.
      </div>
    );
  }

  return <MaterialForm mode="create" creationScope="standard" />;
}
