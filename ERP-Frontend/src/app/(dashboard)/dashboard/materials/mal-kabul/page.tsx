import { Suspense } from 'react';
import { PrVisualFontRoot } from '@/app/(dashboard)/dashboard/procurement/talep/PrVisualFontRoot';
import MalKabulMaterialsClient from './MalKabulMaterialsClient';

export default function MaterialsMalKabulPage() {
  return (
    <PrVisualFontRoot>
      <Suspense fallback={<div className="p-6 text-sm text-[var(--pr-ink-3)]">Yükleniyor…</div>}>
        <MalKabulMaterialsClient />
      </Suspense>
    </PrVisualFontRoot>
  );
}
