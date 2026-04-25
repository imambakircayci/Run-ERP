'use client';

import { Suspense, useState, useEffect, useCallback } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import Card from '@/components/ui/Card';

import { SalesQuoteWorkspace } from '@/features/sales/components/SalesQuoteWorkspace';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';

function TeklifEditorShell({
  loadingRefs,
  partners,
  materials,
  units,
  warehouses,
}: {
  loadingRefs: boolean;
  partners: Awaited<ReturnType<typeof getPartners>>;
  materials: Awaited<ReturnType<typeof listMaterials>>;
  units: Awaited<ReturnType<typeof listUnitsOfMeasure>>;
  warehouses: Awaited<ReturnType<typeof listWarehouses>>;
}) {
  const sp = useSearchParams();
  const id = sp.get('id');
  const mode = sp.get('mode') === 'view' ? 'view' : 'edit';

  return (
    <SalesQuoteWorkspace
      loadingRefs={loadingRefs}
      partners={partners}
      materials={materials}
      units={units}
      warehouses={warehouses}
      initialQuoteId={id}
      mode={mode}
    />
  );
}

export default function SalesQuotePage() {
  const canQuote = true;

  const [partners, setPartners] = useState<Awaited<ReturnType<typeof getPartners>>>([]);
  const [materials, setMaterials] = useState<Awaited<ReturnType<typeof listMaterials>>>([]);
  const [units, setUnits] = useState<Awaited<ReturnType<typeof listUnitsOfMeasure>>>([]);
  const [warehouses, setWarehouses] = useState<Awaited<ReturnType<typeof listWarehouses>>>([]);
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

  if (!canQuote) {
    return (
      <SalesWorkspaceShell className="bg-white">
        <SalesWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
          <div className="space-y-6">
            <div className="flex flex-wrap items-center gap-4">
              <Link
                href="/dashboard/sales"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
                aria-label="Geri"
              >
                <ArrowLeft className="h-4 w-4" />
              </Link>
              <h1 className="text-2xl font-bold text-text-heading">Satış teklifi</h1>
            </div>
            <Card className="rounded-2xl border-slate-200/90 p-6 text-sm text-text-body leading-relaxed">
              Bu sayfa için &quot;Satış teklifi ekranı&quot; yetkisi gerekir. Lisans paketine{' '}
              <code className="rounded bg-slate-100 px-1 text-xs">dashboard.sales.quote.view</code> ekleyin.
            </Card>
          </div>
        </SalesWorkspaceBody>
      </SalesWorkspaceShell>
    );
  }

  return (
    <SalesWorkspaceShell className="bg-white">
      <SalesWorkspaceBody className="flex h-full min-h-0 flex-col overflow-hidden p-0 sm:px-0">
        <Suspense
          fallback={
            <div className="rounded-xl border border-[#ebebeb] bg-white px-4 py-8 text-center text-sm text-[#888]">Yükleniyor…</div>
          }
        >
          <TeklifEditorShell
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
