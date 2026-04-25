'use client';

import { useSearchParams } from 'next/navigation';
import MalKabulScreen from '@/features/procurement/MalKabulScreen';

export default function MalKabulMaterialsClient() {
  const searchParams = useSearchParams();
  const materialId = searchParams.get('materialId');
  return (
    <MalKabulScreen entryContext="materials" initialMaterialId={materialId} useProcurementChrome />
  );
}
