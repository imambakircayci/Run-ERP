'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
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

  return (
    <SalesOrderWorkspace
      loadingRefs={loadingRefs}
      partners={partners}
      materials={materials}
      units={units}
      warehouses={warehouses}
      initialOrderId={id}
      initialQuoteId={quoteId}
      mode="edit"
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
      <SalesWorkspaceShell className="bg-white">
        <SalesWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
          <div className="rounded-lg border border-border bg-white p-6 text-text-body">
            Bu sayfa için satış siparişi görüntüleme yetkisi gerekir.
          </div>
        </SalesWorkspaceBody>
      </SalesWorkspaceShell>
    );
  }

  return (
    <SalesWorkspaceShell className="min-h-0 bg-white">
      <SalesWorkspaceBody className="min-h-0 overflow-y-auto">
        <header className="border-b border-neutral-200/90 bg-white py-4">
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900 sm:text-2xl">Satış siparişi</h1>
          <p className="mt-1 max-w-3xl text-sm text-neutral-500">
            Teklif seçerek veya manuel olarak yeni sipariş oluşturun. Kayıtlı siparişler <code className="text-xs">?id=</code> ile
            açılır.
          </p>
        </header>

        <div className="space-y-6 py-6">
          <div className="flex flex-wrap gap-2">
            <Link
              href="/dashboard/sales"
              className="inline-flex h-9 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-body transition-colors hover:bg-slate-50"
            >
              Satış modülü
            </Link>
          </div>

          <div className="bg-white pb-28">
            <Suspense
              fallback={
                <div className="rounded-xl border border-[#ebebeb] bg-white px-4 py-8 text-center text-sm text-[#888]">
                  Yükleniyor…
                </div>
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
          </div>
        </div>
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
