'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { ChevronDown, ChevronRight } from 'lucide-react';
import Button from '@/components/ui/Button';
import {
  SALES_ORDER_VIEW,
  SALES_ORDER_WRITE,
} from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import { listBranches } from '@/features/finance/services/accountingSetupApi';
import type { AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import {
  SalesOrderDraftForm,
  type PersistedSalesDraft,
  SALES_QUOTE_TO_ORDER_KEY,
} from '@/features/sales/components/SalesOrderDraftForm';
import {
  cancelSalesOrder,
  confirmSalesOrder,
  createSalesOrder,
  listSalesOrders,
  type SalesOrderHeaderResponse,
} from '@/features/sales/services/salesApi';
import {
  applyLineDiscounts,
  computeOrderMoneyTotals,
  formatMoneyTr,
  lineGrossExVat,
  lineVatAmount,
} from '@/features/sales/utils/salesTotals';
import { bumpDocumentSequenceFromExisting } from '@/features/sales/utils/documentNumbering';
import type { PartnerResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

function buildOutputPreview(order: SalesOrderHeaderResponse): { label: string; qty: string; hidden: boolean }[] {
  const showComp = order.show_package_components_on_order_output;
  const out: { label: string; qty: string; hidden: boolean }[] = [];
  const byId = new Map(order.lines.map((l) => [l.id, l]));
  for (const ln of order.lines) {
    if (ln.line_kind === 'PACKAGE_COMPONENT' && !showComp) {
      out.push({
        label: `${ln.material_name_snapshot ?? ln.material_id} (bileşen — çıktıda gizli)`,
        qty: ln.quantity,
        hidden: true,
      });
      continue;
    }
    if (ln.parent_line_id && !showComp) continue;
    const name = ln.material_name_snapshot ?? ln.material_id;
    const parent = ln.parent_line_id ? byId.get(ln.parent_line_id) : null;
    const prefix = ln.line_kind === 'PACKAGE_COMPONENT' ? '  └ ' : '';
    const pack = parent?.material_name_snapshot ? ` [${parent.material_name_snapshot}]` : '';
    out.push({
      label: `${prefix}${name}${pack}`,
      qty: ln.quantity,
      hidden: false,
    });
  }
  return out;
}

function orderTotals(order: SalesOrderHeaderResponse) {
  const lines = order.lines.map((ln) => {
    const qty = Number(ln.quantity);
    const unitEx = ln.unit_price != null ? Number(ln.unit_price) : 0;
    const vat = Number(ln.vat_rate);
    return {
      quantity: qty,
      unitPriceEx: unitEx,
      vatRatePercent: vat,
      lineDiscountPercent: ln.line_discount_percent != null ? Number(ln.line_discount_percent) : null,
      lineDiscountAmount: ln.line_discount_amount != null ? Number(ln.line_discount_amount) : null,
    };
  });
  const hd =
    order.header_discount_value != null && order.header_discount_value !== ''
      ? Number(order.header_discount_value)
      : null;
  const t = computeOrderMoneyTotals({
    lines,
    headerDiscountType: order.header_discount_type as 'none' | 'percent' | 'amount',
    headerDiscountValue: hd,
  });
  return { ...t, currency: order.currency_code };
}

export default function SalesOrderPage() {
  const searchParams = useSearchParams();
  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([SALES_ORDER_VIEW]);
  const canWrite = hasAllPermissions([SALES_ORDER_WRITE]);

  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [orders, setOrders] = useState<SalesOrderHeaderResponse[]>([]);
  const [listLoading, setListLoading] = useState(true);

  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [expandedOrders, setExpandedOrders] = useState<Record<string, boolean>>({});
  const [detailPkgOpen, setDetailPkgOpen] = useState<Record<string, boolean>>({});
  const [bootstrapDraft, setBootstrapDraft] = useState<PersistedSalesDraft | null>(null);
  const [formKey, setFormKey] = useState(0);

  const partnerById = useMemo(() => new Map(partners.map((p) => [p.id, p])), [partners]);
  const warehouseById = useMemo(() => new Map(warehouses.map((w) => [w.id, w])), [warehouses]);

  const [materials, setMaterials] = useState<Awaited<ReturnType<typeof listMaterials>>>([]);
  const [units, setUnits] = useState<Awaited<ReturnType<typeof listUnitsOfMeasure>>>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);

  const loadRefsFull = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [p, m, u, w, b] = await Promise.all([
        getPartners(),
        listMaterials(),
        listUnitsOfMeasure(),
        listWarehouses(true),
        listBranches().catch(() => [] as AccountingBranch[]),
      ]);
      setPartners(p);
      setMaterials(m);
      setUnits(u);
      setWarehouses(w);
      setBranches(b);
    } catch {
      setPartners([]);
      setMaterials([]);
      setUnits([]);
      setWarehouses([]);
      setBranches([]);
    } finally {
      setLoadingRefs(false);
    }
  }, []);

  useEffect(() => {
    void loadRefsFull();
  }, [loadRefsFull]);

  useEffect(() => {
    if (searchParams.get('import') !== '1') return;
    try {
      const raw = sessionStorage.getItem(SALES_QUOTE_TO_ORDER_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as PersistedSalesDraft;
        if (parsed && (parsed.v === 1 || parsed.v === 2)) {
          setBootstrapDraft(parsed);
        }
      }
    } catch {
      /* ignore */
    }
    sessionStorage.removeItem(SALES_QUOTE_TO_ORDER_KEY);
  }, [searchParams]);

  const loadOrders = useCallback(async () => {
    if (!canView) return;
    setListLoading(true);
    try {
      const rows = await listSalesOrders({ limit: 50 });
      setOrders(rows);
      for (const row of rows) {
        bumpDocumentSequenceFromExisting('order', row.document_no);
      }
    } catch {
      setOrders([]);
    } finally {
      setListLoading(false);
    }
  }, [canView]);

  useEffect(() => {
    void loadOrders();
  }, [loadOrders]);

  const toggleOrder = (id: string) => {
    setExpandedOrders((p) => ({ ...p, [id]: !p[id] }));
  };

  const togglePkgDetail = (orderId: string) => {
    setDetailPkgOpen((p) => ({ ...p, [orderId]: !p[orderId] }));
  };

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-white p-6 text-text-body">
        Bu sayfa için satış siparişi görüntüleme yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="-mx-4 -mb-8 min-h-[calc(100dvh-7rem)] bg-white sm:-mx-6 lg:-mx-8">
      <header className="border-b border-neutral-200/90 bg-white px-4 py-4 sm:px-6 lg:px-10">
        <h1 className="text-xl font-semibold tracking-tight text-neutral-900 sm:text-2xl">Satış siparişi</h1>
        <p className="mt-1 max-w-3xl text-sm text-neutral-500">
          Teklif ekranı ile aynı düzen üzerinde sipariş detaylarını yönetin.
        </p>
      </header>

      <div className="space-y-6 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        <section className="min-w-0">
          <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-border bg-white p-4 shadow-sm sm:p-6">
            <SalesOrderDraftForm
              key={formKey}
              mode="order"
              canPersistOrder={canWrite}
              loadingRefs={loadingRefs}
              partners={partners}
              materials={materials}
              units={units}
              warehouses={warehouses}
              branches={branches}
              submitting={submitting}
              formError={formError}
              success={success}
              onClearMessages={() => {
                setFormError('');
                setSuccess('');
              }}
              onValidationError={setFormError}
              bootstrapDraft={bootstrapDraft}
              onBootstrapConsumed={() => setBootstrapDraft(null)}
              onSubmitOrder={async (payload) => {
                setSubmitting(true);
                try {
                  await createSalesOrder(payload);
                  setSuccess('Sipariş kaydedildi.');
                  setFormKey((k) => k + 1);
                  await loadOrders();
                } catch (err) {
                  setFormError(getAxiosErrorMessage(err as AxiosError));
                } finally {
                  setSubmitting(false);
                }
              }}
            />
          </div>
        </section>

        
      </div>
    </div>
  );
}
