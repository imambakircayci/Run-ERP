'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';

import { SalesOrderWorkspace } from '@/features/sales/components/SalesOrderWorkspace';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';

function SiparisEditorShell({
  loadingRefs,
  partners,
  materials,
  units,
  warehouses,
}: {
  loadingRefs: boolean;
  partners: PartnerResponse[];
  materials: MaterialResponse[];
  units: UnitOfMeasureResponse[];
  warehouses: WarehouseResponse[];
}) {
  const sp = useSearchParams();
  const id = sp.get('id');
  const quoteId = sp.get('quoteId');
  const mode = sp.get('mode') === 'view' ? 'view' : 'edit';
  const initialEditing = sp.get('editing') === '1';
  const initialNewReturn = sp.get('newReturn') === '1';

  return (
    <SalesOrderWorkspace
      loadingRefs={loadingRefs}
      partners={partners}
      materials={materials}
      units={units}
      warehouses={warehouses}
      initialOrderId={id}
      initialQuoteId={quoteId}
      mode={mode}
      initialEditing={initialEditing}
      initialNewReturn={initialNewReturn}
    />
  );
}

export default function SalesOrderPage() {
  const canView = true;

  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [p, m, u, w] = await Promise.all([
        getPartners(),
        listMaterials(),
        listUnitsOfMeasure(),
        listWarehouses(true),
      ]);
      setPartners(p);
      setMaterials(m);
      setUnits(u);
      setWarehouses(w);
    } catch {
      setPartners([]);
      setMaterials([]);
      setUnits([]);
      setWarehouses([]);
    } finally {
      setLoadingRefs(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  if (!canView) {
    return (
      <SalesWorkspaceShell className="min-h-0 bg-white">
        <SalesWorkspaceBody className="min-h-0 overflow-y-auto py-3 sm:py-4">
          <div className="rounded-lg border border-border bg-white p-6 text-text-body">
            Bu sayfa şu anda kullanılamıyor.
          </div>
        </SalesWorkspaceBody>
      </SalesWorkspaceShell>
    );
  }

  return (
    <SalesWorkspaceShell className="min-h-0 bg-white">
      <SalesWorkspaceBody className="flex h-full min-h-0 flex-col overflow-hidden p-0 sm:px-0">
        <Suspense
          fallback={
            <div className="rounded-xl border border-[#ebebeb] bg-white px-4 py-8 text-center text-sm text-[#888]">Yükleniyor…</div>
          }
        >
          <SiparisEditorShell
            loadingRefs={loadingRefs}
            partners={partners}
            materials={materials}
            units={units}
            warehouses={warehouses}
          />
        </Suspense>
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
