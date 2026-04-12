import { Suspense } from 'react';
import MalKabulMaterialsClient from './MalKabulMaterialsClient';

export default function MaterialsMalKabulPage() {
  return (
    <Suspense fallback={<div className="p-6 text-sm text-text-muted">Yükleniyor…</div>}>
      <MalKabulMaterialsClient />
    </Suspense>
  );
}
