'use client';

import { useSearchParams } from 'next/navigation';
import MalKabulScreen from '@/features/procurement/MalKabulScreen';
import { useProcurementFormRemountKey } from '@/features/procurement/useProcurementFormRemountKey';

export default function MalKabulMaterialsClient() {
  const remountSeq = useProcurementFormRemountKey('/dashboard/materials/mal-kabul');
  const searchParams = useSearchParams();
  const materialId = searchParams.get('materialId');
  return (
    <MalKabulScreen
      key={`${remountSeq}-${searchParams.toString()}`}
      entryContext="materials"
      initialMaterialId={materialId}
      useProcurementChrome
    />
  );
}
