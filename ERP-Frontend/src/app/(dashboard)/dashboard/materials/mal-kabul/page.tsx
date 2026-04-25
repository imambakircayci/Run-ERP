import { Suspense } from 'react';
import { PrVisualFontRoot } from '@/app/(dashboard)/dashboard/procurement/talep/PrVisualFontRoot';
import { MaterialsWorkspaceBody, MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';
import MalKabulMaterialsClient from './MalKabulMaterialsClient';

export default function MaterialsMalKabulPage() {
  return (
    <PrVisualFontRoot>
      <MaterialsWorkspaceShell>
        <MaterialsWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
          <Suspense fallback={<div className="p-6 text-sm text-[var(--pr-ink-3)]">Yükleniyor…</div>}>
            <MalKabulMaterialsClient />
          </Suspense>
        </MaterialsWorkspaceBody>
      </MaterialsWorkspaceShell>
    </PrVisualFontRoot>
  );
}
