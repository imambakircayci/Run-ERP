'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { ArrowLeft } from 'lucide-react';
import Card from '@/components/ui/Card';
import { SALES_ORDER_WRITE, SALES_QUOTE_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { SalesQuoteWorkspace } from '@/features/sales/components/SalesQuoteWorkspace';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';

function TeklifEditorShell({
  canWriteOrder,
  loadingRefs,
  partners,
  materials,
  units,
  warehouses,
}: {
  canWriteOrder: boolean;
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
      canWriteOrder={canWriteOrder}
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
  const { hasAllPermissions } = usePermissions();
  const canQuote = hasAllPermissions([SALES_QUOTE_VIEW]);
  const canWriteOrder = hasAllPermissions([SALES_ORDER_WRITE]);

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
    );
  }

  return (
    <div className="bg-white pb-28">
      <Suspense
        fallback={<div className="rounded-xl border border-[#ebebeb] bg-white px-4 py-8 text-center text-sm text-[#888]">Yükleniyor…</div>}
      >
        <TeklifEditorShell
          canWriteOrder={canWriteOrder}
          loadingRefs={loadingRefs}
          partners={partners}
          materials={materials}
          units={units}
          warehouses={warehouses}
        />
      </Suspense>
    </div>
  );
}
