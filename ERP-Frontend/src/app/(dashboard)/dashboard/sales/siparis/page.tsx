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
    <div className="-mx-4 -mb-8 flex min-h-[calc(100dvh-7rem)] flex-col bg-white sm:-mx-6 lg:-mx-8">
      <header className="shrink-0 border-b border-neutral-200/90 bg-white px-4 py-4 sm:px-6 lg:px-10">
        <h1 className="text-xl font-semibold tracking-tight text-neutral-900 sm:text-2xl">Satış siparişi</h1>
        <p className="mt-1 max-w-3xl text-sm text-neutral-500">
          Tam ekran düzen; taslak oluşturun veya son siparişleri yan panelden takip edin.
        </p>
      </header>

      <div className="flex min-h-0 flex-1 flex-col gap-6 px-4 py-6 lg:flex-row lg:gap-8 lg:px-10 lg:py-8">
        <section className="flex min-h-0 min-w-0 flex-1 flex-col lg:overflow-hidden">
          <div className="flex min-h-0 flex-1 flex-col rounded-xl border border-neutral-200/90 bg-white p-4 shadow-[0_1px_3px_rgba(0,0,0,0.04)] sm:p-6">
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
                  setSuccess('Sipariş taslak olarak kaydedildi.');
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

        <aside className="flex w-full shrink-0 flex-col lg:max-w-md xl:max-w-lg">
          <div className="flex max-h-[min(70vh,720px)] min-h-[280px] flex-col overflow-hidden rounded-xl border border-neutral-200/90 bg-white shadow-[0_1px_3px_rgba(0,0,0,0.04)] lg:sticky lg:top-0 lg:max-h-[calc(100dvh-9rem)]">
            <div className="border-b border-neutral-200/80 bg-white px-4 py-3 sm:px-5">
              <h2 className="text-base font-semibold text-neutral-900">Son siparişler</h2>
              <p className="mt-0.5 text-xs text-neutral-500">Son 50 kayıt</p>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-4">
              {listLoading ? (
                <p className="py-6 text-center text-sm text-neutral-500">Yükleniyor…</p>
              ) : orders.length === 0 ? (
                <p className="py-6 text-center text-sm text-neutral-500">Kayıt yok.</p>
              ) : (
                <ul className="divide-y divide-neutral-200/90">
            {orders.map((o) => {
              const open = expandedOrders[o.id];
              const pkgOpen = detailPkgOpen[o.id];
              const preview = buildOutputPreview(o);
              const partner = partnerById.get(o.partner_id);
              const partnerLabel = partner ? `${partner.code} — ${partner.legal_name || partner.search_name || ''}` : o.partner_id;
              const wh = o.warehouse_id ? warehouseById.get(o.warehouse_id) : null;
              const whLabel = wh ? `${wh.code} — ${wh.name}` : 'Varsayılan depo';
              const ot = orderTotals(o);
              return (
                <li key={o.id} className="py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      className="flex items-center gap-1 text-sm font-medium text-primary"
                      onClick={() => toggleOrder(o.id)}
                    >
                      {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                      {o.document_no ?? o.id.slice(0, 8)} — {o.status}
                    </button>
                    <span className="text-xs text-text-muted">{partnerLabel}</span>
                    <span className="text-xs text-text-muted">
                      İrsaliye: {o.delivery_note_policy === 'REQUIRED' ? 'Evet' : 'Hayır (faturada stok)'}
                    </span>
                    {canWrite && o.status === 'DRAFT' ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={async () => {
                          try {
                            await confirmSalesOrder(o.id);
                            await loadOrders();
                          } catch (err) {
                            setFormError(getAxiosErrorMessage(err as AxiosError));
                          }
                        }}
                      >
                        Onayla (rezerv)
                      </Button>
                    ) : null}
                    {canWrite && o.status === 'CONFIRMED' ? (
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-amber-700"
                        onClick={async () => {
                          try {
                            await cancelSalesOrder(o.id);
                            await loadOrders();
                          } catch (err) {
                            setFormError(getAxiosErrorMessage(err as AxiosError));
                          }
                        }}
                      >
                        İptal
                      </Button>
                    ) : null}
                  </div>
                  {open ? (
                    <div className="mt-3 space-y-3 pl-6 text-sm">
                      <div className="grid gap-2 text-xs sm:grid-cols-2 lg:grid-cols-3">
                        <p>
                          <span className="text-text-muted">Sipariş tarihi:</span>{' '}
                          <span className="font-medium text-text-heading">{o.order_date}</span>
                        </p>
                        <p>
                          <span className="text-text-muted">Termin:</span>{' '}
                          <span className="font-medium text-text-heading">{o.due_date ?? '—'}</span>
                        </p>
                        <p>
                          <span className="text-text-muted">Referans:</span>{' '}
                          <span className="font-medium text-text-heading">{o.reference_no ?? '—'}</span>
                        </p>
                        <p>
                          <span className="text-text-muted">Depo:</span>{' '}
                          <span className="font-medium text-text-heading">{whLabel}</span>
                        </p>
                        <p>
                          <span className="text-text-muted">Para birimi:</span>{' '}
                          <span className="font-medium text-text-heading">{o.currency_code}</span>
                        </p>
                        <p>
                          <span className="text-text-muted">Başlık iskonto:</span>{' '}
                          <span className="font-medium text-text-heading">
                            {o.header_discount_type === 'none'
                              ? 'Yok'
                              : o.header_discount_type === 'percent'
                                ? `%${o.header_discount_value ?? '—'}`
                                : `${o.header_discount_value ?? '—'} ${o.currency_code}`}
                          </span>
                        </p>
                      </div>
                      {o.notes ? (
                        <p className="text-xs text-text-body">
                          <span className="font-semibold text-text-heading">Not:</span> {o.notes}
                        </p>
                      ) : null}

                      <div className="rounded-lg border border-neutral-200/90 bg-neutral-50/50 p-3">
                        <p className="text-xs font-semibold text-text-heading">Başlık tutar özeti</p>
                        <div className="mt-2 grid gap-1 text-xs sm:grid-cols-2">
                          <span className="text-text-muted">Ara toplam (KDV hariç)</span>
                          <span className="tabular-nums font-medium">{formatMoneyTr(ot.subtotalEx, ot.currency)}</span>
                          <span className="text-text-muted">Satır iskontoları</span>
                          <span className="tabular-nums">−{formatMoneyTr(ot.lineLevelDiscountEx, ot.currency)}</span>
                          <span className="text-text-muted">Başlık iskontosu</span>
                          <span className="tabular-nums">−{formatMoneyTr(ot.headerDiscountEx, ot.currency)}</span>
                          <span className="text-text-muted">Net (KDV hariç)</span>
                          <span className="tabular-nums font-medium">{formatMoneyTr(ot.netExAfterHeader, ot.currency)}</span>
                          <span className="text-text-muted">KDV</span>
                          <span className="tabular-nums">{formatMoneyTr(ot.vatTotal, ot.currency)}</span>
                          <span className="font-semibold text-text-heading">Genel toplam</span>
                          <span className="tabular-nums font-bold text-primary">{formatMoneyTr(ot.grandIncVat, ot.currency)}</span>
                        </div>
                      </div>

                      <div className="overflow-x-auto rounded-lg border border-neutral-200/90 bg-white">
                        <table className="min-w-[900px] w-full text-left text-xs">
                          <thead className="border-b border-neutral-200/80 bg-white text-neutral-500">
                            <tr>
                              <th className="px-2 py-1.5">No</th>
                              <th className="px-2 py-1.5">Tür</th>
                              <th className="px-2 py-1.5">Malzeme</th>
                              <th className="px-2 py-1.5">Tip</th>
                              <th className="px-2 py-1.5">Miktar</th>
                              <th className="px-2 py-1.5">Birim (hariç)</th>
                              <th className="px-2 py-1.5">Birim (dahil)</th>
                              <th className="px-2 py-1.5">KDV %</th>
                              <th className="px-2 py-1.5">İsk %</th>
                              <th className="px-2 py-1.5">İsk tutar</th>
                              <th className="px-2 py-1.5">Satır net</th>
                              <th className="px-2 py-1.5">KDV</th>
                              <th className="px-2 py-1.5">Dahil</th>
                            </tr>
                          </thead>
                          <tbody>
                            {o.lines
                              .slice()
                              .sort((a, b) => a.line_no - b.line_no)
                              .filter(
                                (ln) =>
                                  ln.line_kind !== 'PACKAGE_COMPONENT' || o.show_package_components_on_order_screen,
                              )
                              .map((ln) => {
                                const qty = Number(ln.quantity);
                                const unitEx = ln.unit_price != null ? Number(ln.unit_price) : 0;
                                const vatP = Number(ln.vat_rate);
                                const grossEx = lineGrossExVat(qty, unitEx);
                                const netEx = applyLineDiscounts(
                                  grossEx,
                                  ln.line_discount_percent != null ? Number(ln.line_discount_percent) : null,
                                  ln.line_discount_amount != null ? Number(ln.line_discount_amount) : null,
                                );
                                const vatAmt = lineVatAmount(netEx, vatP);
                                const unitInc = unitEx * (1 + vatP / 100);
                                const indent = ln.parent_line_id ? 'pl-4' : '';
                                return (
                                  <tr key={ln.id} className="border-t border-border/60">
                                    <td className={`px-2 py-1.5 ${indent}`}>{ln.line_no}</td>
                                    <td className="px-2 py-1.5">{ln.line_kind}</td>
                                    <td className="px-2 py-1.5">
                                      <div className="font-medium text-text-heading">
                                        {ln.material_number_snapshot} {ln.material_name_snapshot}
                                      </div>
                                    </td>
                                    <td className="px-2 py-1.5">{ln.material_type_snapshot ?? '—'}</td>
                                    <td className="px-2 py-1.5 tabular-nums">{ln.quantity}</td>
                                    <td className="px-2 py-1.5 tabular-nums">{formatMoneyTr(unitEx, o.currency_code)}</td>
                                    <td className="px-2 py-1.5 tabular-nums">{formatMoneyTr(unitInc, o.currency_code)}</td>
                                    <td className="px-2 py-1.5">{ln.vat_rate}</td>
                                    <td className="px-2 py-1.5">{ln.line_discount_percent ?? '—'}</td>
                                    <td className="px-2 py-1.5">{ln.line_discount_amount ?? '—'}</td>
                                    <td className="px-2 py-1.5 tabular-nums">{formatMoneyTr(netEx, o.currency_code)}</td>
                                    <td className="px-2 py-1.5 tabular-nums">{formatMoneyTr(vatAmt, o.currency_code)}</td>
                                    <td className="px-2 py-1.5 tabular-nums font-medium">
                                      {formatMoneyTr(netEx + vatAmt, o.currency_code)}
                                    </td>
                                  </tr>
                                );
                              })}
                          </tbody>
                        </table>
                      </div>

                      <p className="text-text-muted text-xs">
                        Ekranda paket bileşenleri: {o.show_package_components_on_order_screen ? 'Açık' : 'Kapalı'}
                      </p>
                      <button
                        type="button"
                        className="flex items-center gap-1 font-medium text-text-heading"
                        onClick={() => togglePkgDetail(o.id)}
                      >
                        {pkgOpen ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        Satır ağacı (ham)
                      </button>
                      {pkgOpen ? (
                        <table className="w-full text-left text-xs">
                          <thead>
                            <tr className="border-b border-border text-text-muted">
                              <th className="py-1 pr-2">Tür</th>
                              <th className="py-1 pr-2">Malzeme</th>
                              <th className="py-1">Miktar</th>
                            </tr>
                          </thead>
                          <tbody>
                            {o.lines
                              .slice()
                              .sort((a, b) => a.line_no - b.line_no)
                              .filter(
                                (ln) =>
                                  ln.line_kind !== 'PACKAGE_COMPONENT' || o.show_package_components_on_order_screen,
                              )
                              .map((ln) => {
                                const indent = ln.parent_line_id ? 'pl-4' : '';
                                return (
                                  <tr key={ln.id} className="border-b border-border/60">
                                    <td className={`py-1 pr-2 ${indent}`}>{ln.line_kind}</td>
                                    <td className="py-1 pr-2">
                                      {ln.material_number_snapshot} {ln.material_name_snapshot}
                                    </td>
                                    <td className="py-1">{ln.quantity}</td>
                                  </tr>
                                );
                              })}
                          </tbody>
                        </table>
                      ) : null}

                      <div className="rounded-lg border border-dashed border-neutral-200/90 bg-white p-3">
                        <p className="text-xs font-semibold text-text-heading">Çıktı önizlemesi (sipariş)</p>
                        <p className="mt-1 text-xs text-text-muted">
                          Paket bileşenleri çıktıda: {o.show_package_components_on_order_output ? 'Göster' : 'Gizle'}
                        </p>
                        <ul className="mt-2 space-y-1 text-xs text-text-body">
                          {preview.map((row, i) => (
                            <li key={i} className={row.hidden ? 'italic text-text-muted' : ''}>
                              {row.label} — {row.qty}
                            </li>
                          ))}
                        </ul>
                      </div>

                      <div className="rounded-lg border border-dashed border-neutral-200/90 bg-white p-3">
                        <p className="text-xs font-semibold text-text-heading">Fatura satır görünümü (sipariş anı)</p>
                        <p className="mt-1 text-xs text-text-muted">
                          Bileşenler faturada:{' '}
                          {o.show_package_components_on_invoice ? 'Göster' : 'Gizle (yalnızca üst kalem)'}
                        </p>
                      </div>
                    </div>
                  ) : null}
                </li>
              );
                })}
                </ul>
              )}
            </div>
          </div>
        </aside>
      </div>
    </div>
  );
}
