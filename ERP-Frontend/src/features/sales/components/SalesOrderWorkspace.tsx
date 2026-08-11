'use client';

import { useCallback, useEffect, useMemo, useRef, useState, Fragment } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  Ban,
  BarChart3,
  Check,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  Copy,
  Eye,
  Loader2,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
  Truck,
  Undo2,
  X,
} from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { SalesLossWarningDialog } from '@/features/sales/components/SalesLossWarningDialog';
import PartnerPickModal from '@/components/finance/PartnerPickModal';
import {
  PartnerQuickPickTable,
  partnerQuickFilterRows,
  cariPartnerQuerySuffix,
} from '@/components/finance/CariFisShell';
import type { AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { listBranches } from '@/features/finance/services/accountingSetupApi';
import {
  getPartner,
  getPartnerVoucherBalanceSummary,
  listPartnerAddresses,
  type PartnerAddressApiRow,
} from '@/features/partners/services/partnerApi';
import { partnerDisplayName } from '@/features/partners/partnerLabels';
import {
  applyLineDiscounts,
  computeOrderMoneyTotals,
  computeTaxBreakdown,
  formatMoneyTr,
  lineGrossExVat,
  lineOtvAmount,
  lineVatAmount,
} from '@/features/sales/utils/salesTotals';
import { useWithholdingRatioMap } from '@/features/sales/utils/useWithholdingRatioMap';
import { computeSalesProfitabilityRows, materialListPriceInDocumentCurrency, sumProfitabilityTry } from '@/features/sales/utils/salesProfitability';
import { filterMaterialsByComboInput, MATERIAL_COMBO_MIN_CHARS, normalizeMaterialComboQuery } from '@/features/sales/utils/salesMaterialCombo';
import {
  cancelSalesOrder,
  confirmSalesOrder,
  createSalesOrder,
  createSalesOrderFromQuote,
  createReturnOrderDraft,
  deleteSalesOrder,
  getGeneralExchangeRatesByDate,
  getSalesOrder,
  getSalesRequirementPlan,
  listSalesDeliveries,
  listSalesOrdersFlowSummary,
  updateSalesOrder,
  type SalesInvoiceListItem,
  type SalesOrderFlowSummaryItem,
  type SalesOrderHeaderResponse,
  type SalesOrderLineInput,
  type SalesRequirementPlanDetail,
} from '@/features/sales/services/salesApi';
import { findFlowSummaryByOrderId, findLocalQuoteForOrder } from '@/features/sales/utils/salesFlowDocumentResolve';
import { ORDER_STATUS_LOGISTICS_ALLOWED } from '@/features/sales/utils/salesHubOrderConstants';
import { buildSalesOrderFromQuotePayload, normalizeSalesCurrencyCode } from '@/features/sales/utils/salesOrderFromQuotePayload';
import { parseLegacyOrderNotes } from '@/features/sales/utils/salesOrderLegacyNotes';
import {
  applyQuoteSnapshot,
  emptyQuoteLine,
  isWorkspaceLinePayloadRow,
  todayIsoDate,
  type QuoteWorkspaceLineDraft,
} from '@/features/sales/utils/quoteSnapshotApply';
import {
  rootPackageDeliveredEquivalent,
  rootPackageInvoicedEquivalent,
  salesOrderLinesDisplayTree,
  visibleWorkspaceTreeRows,
  workspaceLinesDisplayTree,
} from '@/features/sales/utils/salesOrderLineTree';
import { loadQuoteIndex, type SavedQuoteRecord } from '@/features/sales/utils/quoteStorage';
import { QuoteSearchHelpDialog } from '@/features/sales/components/QuoteSearchHelpDialog';
import { SalesOrderProductionPanel } from '@/features/sales/components/SalesOrderProductionPanel';
import { MaterialSearchHelpDialog } from '@/features/sales/components/MaterialSearchHelpDialog';
import { ReturnableInvoiceSearchHelpDialog } from '@/features/sales/components/ReturnableInvoiceSearchHelpDialog';
import { listBalances } from '@/features/stock/services/stockApi';
import { partnerAddressRowToSnapshot } from '@/features/sales/utils/partnerAddressSnapshot';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import { randomUUID } from '@/utils/randomUUID';
import type { AxiosError } from 'axios';
import { reserveNextOrderNumber, bumpDocumentSequenceFromExisting } from '@/features/sales/utils/documentNumbering';
import { PartnerInsightCard } from '@/features/sales/components/workspace/PartnerInsightCard';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import { WorkspaceFooter } from '@/features/sales/components/workspace/WorkspaceFooter';
import {
  SALES_FOOTER_LIST_LINK,
  SALES_FOOTER_PRIMARY_LINK,
} from '@/features/sales/components/workspace/salesWorkspaceFooterClasses';
import {
  SalesFooterListLink,
  SalesFooterMetric,
  SalesFooterPrintPdfButton,
  SalesFooterProfitabilityButton,
  WorkspaceFooterActionsSection,
  WorkspaceFooterTotalsSection,
} from '@/features/sales/components/workspace/SalesFooterPresetButtons';
import { SalesFlowLinks, type SalesFlowNavMode } from '@/features/sales/components/workspace/SalesFlowLinks';
import { SalesViewBannerStack } from '@/features/sales/components/workspace/SalesViewBannerStack';
import { SalesRequirementPlanView } from '@/features/sales/components/SalesRequirementPlanView';
import {
  SalesFlowActionPopup,
  type SalesFlowPopupAction,
} from '@/features/sales/components/workspace/SalesFlowActionPopup';
import { WorkspaceTopbar } from '@/features/sales/components/workspace/WorkspaceTopbar';
import { SALES_VIEW_TABLE_CLASS } from '@/features/sales/components/workspace/salesViewLineTableClasses';
import { getBomTree, listBomsByMaterial } from '@/features/bom/services/bomApi';
import { isServiceMaterial, materialTypeLabel, procurementTypeLabel } from '@/features/materials/materialLabels';
import type {
  BomTreeNode,
  ExchangeRateDatePayload,
  MaterialResponse,
  PartnerAddressDto,
  PartnerResponse,
  UnitOfMeasureResponse,
  WarehouseResponse,
} from '@/types';

/** Mockup (asset_07/08) Field/Card stilleri ile birebir */
const qField =
  'h-9 w-full rounded-lg border border-border bg-[#f1f5f9] px-3 text-[13px] text-text-heading shadow-[inset_0_1px_1px_rgba(15,23,42,0.03)] outline-none transition-[border,box-shadow,background] focus:border-primary/50 focus:bg-white focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)] disabled:opacity-60';
const qLabel = 'text-[11px] font-medium tracking-[0.02em] text-text-body';
const qCard = 'overflow-hidden rounded-[14px] border border-border bg-white shadow-[var(--shadow-soft)]';
const qCardHead =
  'flex items-center gap-3 border-b border-border-soft bg-slate-50/50 px-[18px] py-3';
const qCardHeadTitle = 'text-[13.5px] font-semibold text-text-heading';
const CURRENCY_OPTIONS = ['TRY', 'USD', 'EUR', 'GBP'] as const;
const TAX_RATE_OPTIONS = ['0', '1', '8', '10', '18', '20'] as const;
const MAX_EXCHANGE_RATE_FALLBACK_DAYS = 7;
/** Sipariş müşteri öneri kutusu — cari fiş `partnerQuickFilterRows` ile aynı süzüm; ilk yüklemede sonra Listeyi genişlet. */
const PARTNER_QUICK_INITIAL_LIMIT = 40;
const PARTNER_QUICK_EXPAND_STEP = 40;

function parseNum(s: string): number | null {
  const raw = s.trim();
  if (raw === '') return null;
  const stripped = raw.replace(/\s/g, '');
  const hasComma = stripped.includes(',');
  const hasDot = stripped.includes('.');
  let normalized = stripped;
  if (hasComma && hasDot) {
    normalized = stripped.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    normalized = stripped.replace(',', '.');
  } else if (stripped.split('.').length > 2) {
    const parts = stripped.split('.');
    const decimal = parts.pop() ?? '';
    normalized = `${parts.join('')}.${decimal}`;
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

function taxRateSelectValue(raw: string, options: typeof TAX_RATE_OPTIONS): string {
  const t = raw?.trim() ?? '';
  if ((options as readonly string[]).includes(t)) return t;
  const n = parseNum(t);
  if (n == null || !Number.isFinite(n)) return '0';
  const s = String(Math.round(n * 100) / 100);
  if ((options as readonly string[]).includes(s)) return s;
  let best: string = options[0];
  let bestDiff = Infinity;
  for (const o of options) {
    const d = Math.abs(Number(o) - n);
    if (d < bestDiff) {
      bestDiff = d;
      best = o;
    }
  }
  return best;
}

function addDaysToIso(baseIso: string, days: number): string {
  const [y, m, d] = baseIso.split('-').map((x) => Number(x));
  if (!Number.isFinite(y) || !Number.isFinite(m) || !Number.isFinite(d)) return baseIso;
  const dt = new Date(y, m - 1, d);
  dt.setDate(dt.getDate() + days);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

function sanitizeDecimalInput(value: string): string {
  const trimmed = value.replace(/\s/g, '');
  let out = '';
  let hasSep = false;
  let hasSign = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
      continue;
    }
    if ((ch === ',' || ch === '.') && !hasSep) {
      out += ',';
      hasSep = true;
      continue;
    }
    if (ch === '-' && !hasSign && out.length === 0) {
      out += '-';
      hasSign = true;
    }
  }
  return out;
}

function formatDecimalInput(value: string, maxFractionDigits = 2, minFractionDigits = 0): string {
  const parsed = parseNum(value);
  if (parsed == null) return '';
  return parsed.toLocaleString('tr-TR', {
    minimumFractionDigits: minFractionDigits,
    maximumFractionDigits: maxFractionDigits,
  });
}

function formatAmountInput(value: string): string {
  return formatDecimalInput(value, 2, 2);
}

function formatPercentInput(value: string): string {
  return formatDecimalInput(value, 2, 2);
}

function normalizeTaxRateValue(raw: string | number | null | undefined): string {
  const parsed = parseNum(String(raw ?? ''));
  if (parsed == null || parsed < 0) return '0';
  const normalized = Number.isInteger(parsed) ? String(parsed) : String(parsed);
  return TAX_RATE_OPTIONS.includes(normalized as (typeof TAX_RATE_OPTIONS)[number]) ? normalized : '0';
}

function formatAddress(a: PartnerAddressDto): string {
  const parts = [a.line1, a.line2, a.neighborhood, a.district, a.city, a.postal_code, a.country].filter(
    (x) => x != null && String(x).trim() !== '',
  );
  return `${a.label} (${String(a.type)})\n${parts.join(', ')}`;
}

type LineBomState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'error'; message?: string }
  | { status: 'dynamic'; message: string }
  | { status: 'tree'; tree: BomTreeNode; bomCode: string };

/** Alt bileşen düzenleme taslağı — Sipariş'te BOM bileşenlerinin adet & birim tutarı düzenlenebilir. */
type BomComponentPriceDraft = {
  material_id: string;
  material_number: string;
  material_name: string;
  quantity: string;
  unit_label: string;
  unit_price: string;
};

type LineDraft = QuoteWorkspaceLineDraft;

/** Kaynak fatura satırlı iade kalemi: API tavanı ile fatura satır adedinin küçüğü. */
function returnOrderLineQuantityCap(line: LineDraft): number | null {
  if (!(line.source_invoice_line_id ?? '').trim()) return null;
  const maxRet = parseNum(line.return_max_returnable_quantity ?? '');
  const ftr = parseNum(line.return_source_invoice_quantity ?? '');
  if (maxRet != null && Number.isFinite(maxRet) && ftr != null && Number.isFinite(ftr)) {
    return Math.min(maxRet, ftr);
  }
  if (maxRet != null && Number.isFinite(maxRet)) return maxRet;
  if (ftr != null && Number.isFinite(ftr)) return ftr;
  return null;
}


type Props = {
  loadingRefs: boolean;
  partners: PartnerResponse[];
  materials: MaterialResponse[];
  units: UnitOfMeasureResponse[];
  warehouses: WarehouseResponse[];
  /** URL ?id= ile açılan sipariş */
  initialOrderId?: string | null;
  /** URL ?quoteId= ile tekliften yeni sipariş taslağı aç */
  initialQuoteId?: string | null;
  /** URL ?copyFrom=<sipariş id> ile mevcut sipariş içeriğini teklifsiz taslağa kopyala */
  initialCopyFromOrderId?: string | null;
  /** ?mode=view salt okunur */
  mode?: 'edit' | 'view';
  /** Sipariş listesi "Düzenle" aksiyonundan gelince formu düzenleme kipinde aç */
  initialEditing?: boolean;
  /** ?newReturn=1 — iade siparişi taslağı için kaynak fatura seçim akışı */
  initialNewReturn?: boolean;
};

const ORDER_FETCH_FAIL_MSG = 'Sipariş bulunamadı veya yüklenemedi.';
const ORDER_COPY_FAIL_MSG = 'Kopyalanacak sipariş yüklenemedi.';

const ORDER_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Taslak',
  CONFIRMED: 'Onaylı',
  PARTIALLY_DELIVERED: 'Kısmen teslim',
  DELIVERED: 'Teslim',
  PARTIALLY_INVOICED: 'Kısmen faturalı',
  INVOICED: 'Faturalı',
  CANCELLED: 'İptal',
};

function orderStatusTone(status: string): 'info' | 'success' | 'warning' | 'danger' | 'default' {
  switch (status) {
    case 'CONFIRMED':
      return 'info';
    case 'DELIVERED':
    case 'PARTIALLY_DELIVERED':
    case 'INVOICED':
    case 'PARTIALLY_INVOICED':
      return 'success';
    case 'CANCELLED':
      return 'danger';
    default:
      return 'warning';
  }
}

export function SalesOrderWorkspace({
  loadingRefs,
  partners,
  materials,
  units,
  warehouses,
  initialOrderId = null,
  initialQuoteId = null,
  initialCopyFromOrderId = null,
  mode = 'edit',
  initialEditing = false,
  initialNewReturn = false,
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [orderStatus, setOrderStatus] = useState('DRAFT');
  const [loadedOrderId, setLoadedOrderId] = useState<string | null>(null);
  /** Teslimat / açık miktar kontrolleri için son yüklenen API siparişi */
  const [loadedOrderHeader, setLoadedOrderHeader] = useState<SalesOrderHeaderResponse | null>(null);
  const [editingExistingOrder, setEditingExistingOrder] = useState(initialEditing);
  const [orderLoadError, setOrderLoadError] = useState('');
  const [orderTitle, setOrderTitle] = useState('');
  const [linkedQuoteSource, setLinkedQuoteSource] = useState<SavedQuoteRecord | null>(null);
  const [persistedQuoteRef, setPersistedQuoteRef] = useState('');
  const [persistedQuoteDate, setPersistedQuoteDate] = useState('');
  const [quoteValidUntilShadow, setQuoteValidUntilShadow] = useState('');
  const [quoteSearchOpen, setQuoteSearchOpen] = useState(false);
  const [returnInvoiceSearchOpen, setReturnInvoiceSearchOpen] = useState(false);
  const [returnDraftBusy, setReturnDraftBusy] = useState(false);
  const [stockHints, setStockHints] = useState<Array<{ level: 'short' | 'critical'; msg: string }>>([]);
  const urlIdPrevRef = useRef<string | undefined>(undefined);
  const quoteIdPrevRef = useRef<string | undefined>(undefined);
  const branchSelectRef = useRef<HTMLSelectElement | null>(null);
  const warehouseSelectRef = useRef<HTMLSelectElement | null>(null);
  const partnerComboWrapRef = useRef<HTMLDivElement | null>(null);
  const partnerComboInputRef = useRef<HTMLInputElement | null>(null);
  /** Kaydet doğrulamasında eksik alanı odakla/görünür yap. */
  const dueDateRef = useRef<HTMLInputElement | null>(null);
  const deliveryPolicyRef = useRef<HTMLButtonElement | null>(null);
  const exchangeRateRef = useRef<HTMLInputElement | null>(null);
  const linesSectionRef = useRef<HTMLDivElement | null>(null);
  const [partnerMenuOpen, setPartnerMenuOpen] = useState(false);
  const [partnerQuery, setPartnerQuery] = useState('');
  const [partnerQuickVisibleCount, setPartnerQuickVisibleCount] = useState(PARTNER_QUICK_INITIAL_LIMIT);
  const [partnerAdvPickOpen, setPartnerAdvPickOpen] = useState(false);
  const [voucherBalance, setVoucherBalance] = useState<{
    borc: string;
    alacak: string;
    bakiye: string;
  } | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);

  const [branchId, setBranchId] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [partnerDetail, setPartnerDetail] = useState<PartnerResponse | null>(null);
  const [orderDate, setOrderDate] = useState(todayIsoDate);
  const [dueDate, setDueDate] = useState('');
  const [dueDateManual, setDueDateManual] = useState(false);
  const [currency, setCurrency] = useState('TRY');
  const [exchangeRateToTry, setExchangeRateToTry] = useState('');
  const [manualExchangeRate, setManualExchangeRate] = useState(false);
  const [, setExchangeNote] = useState('');
  const [documentNo, setDocumentNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [deliveryPolicy, setDeliveryPolicy] = useState<'' | 'REQUIRED' | 'NOT_USED'>('');
  const [headerDiscountType, setHeaderDiscountType] = useState<'none' | 'percent' | 'amount'>('none');
  const [headerDiscountValue, setHeaderDiscountValue] = useState('');
  const [specialCaseCode, setSpecialCaseCode] = useState('NONE');
  const [specialCaseNote, setSpecialCaseNote] = useState('');
  const [notes, setNotes] = useState('');
  const [addressSelectionIndex, setAddressSelectionIndex] = useState('');
  const [addressDetailText, setAddressDetailText] = useState('');
  const [addressOptions, setAddressOptions] = useState<Array<{ key: string; label: string; snapshot: string }>>([]);
  const [orderSaving, setOrderSaving] = useState(false);
  const [orderActionLoading, setOrderActionLoading] = useState(false);
  const [lines, setLines] = useState<LineDraft[]>([emptyQuoteLine()]);
  const [materialSearchByLine, setMaterialSearchByLine] = useState<Record<string, string>>({});
  /** Malzeme canlı arama: hangi satırın açılır listesi açık (3+ karakter sonrası) — Teklif ile aynı. */
  const [materialMenuOpenKey, setMaterialMenuOpenKey] = useState<string | null>(null);
  const [materialShOpen, setMaterialShOpen] = useState(false);
  const materialShLineRef = useRef<string | null>(null);
  const runSaveAfterOrderCreateConfirmRef = useRef(false);
  const [orderCreateConfirmOpen, setOrderCreateConfirmOpen] = useState(false);
  /** Zararına satış uyarı popup'ı (kaydet sırasında). */
  const [lossWarningOpen, setLossWarningOpen] = useState(false);
  const [orderCancelConfirmOpen, setOrderCancelConfirmOpen] = useState(false);
  const returnPackageChildRatioRef = useRef<Record<string, Record<string, number>>>({});
  const [expandedLineKeys, setExpandedLineKeys] = useState<Record<string, boolean>>({});
  const [bomByLineKey, setBomByLineKey] = useState<Record<string, LineBomState>>({});
  /** Satır bazlı BOM alt-bileşen düzenleme taslakları (adet + birim tutar). */
  const [bomComponentDraftsByLineKey, setBomComponentDraftsByLineKey] = useState<
    Record<string, BomComponentPriceDraft[]>
  >({});
  /** Malzeme bazlı "paket veya BOM içeriyor mu" — alt bileşen detay butonunun görünürlüğü için. Paketler `bundle_type` ile senkron, diğerleri tek seferlik BOM lookup ile çözülür. */
  const [materialBomPresence, setMaterialBomPresence] = useState<Record<string, boolean>>({});
  /** Malzeme bazlı "aktif (ACTIVE) BOM var mı" — üretim tipli malzemenin onay öncesi uyarısı için. */
  const [materialActiveBom, setMaterialActiveBom] = useState<Record<string, boolean>>({});

  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [flowPopup, setFlowPopup] = useState<{ message: string; actions: SalesFlowPopupAction[] } | null>(null);
  const [requirementPlanPopupOrderId, setRequirementPlanPopupOrderId] = useState<string | null>(null);
  /** İhtiyaç planı accordion'u (sipariş için oluşacak üretim/satınalma kalemleri) — istenirse açılır. */
  const [reqPlanOpen, setReqPlanOpen] = useState(false);
  const [reqPlanDetail, setReqPlanDetail] = useState<SalesRequirementPlanDetail | null>(null);
  const [reqPlanLoading, setReqPlanLoading] = useState(false);
  const [reqPlanError, setReqPlanError] = useState('');
  const [showProfitability, setShowProfitability] = useState(false);
  const [generalRatesData, setGeneralRatesData] = useState<ExchangeRateDatePayload | null>(null);
  const [, setGeneralRatesLoading] = useState(false);
  const [, setGeneralRatesError] = useState('');
  const [hasPostedInvoice, setHasPostedInvoice] = useState(false);
  const [orderFlowRow, setOrderFlowRow] = useState<SalesOrderFlowSummaryItem | null>(null);
  const [orderFlowFirstDeliveryId, setOrderFlowFirstDeliveryId] = useState<string | null>(null);
  const [orderFlowResolving, setOrderFlowResolving] = useState(false);
  const [hardDeleteAllowed, setHardDeleteAllowed] = useState(false);
  const [orderHardDeleteOpen, setOrderHardDeleteOpen] = useState(false);
  const [orderHardDeleteLoading, setOrderHardDeleteLoading] = useState(false);

  /** Kayıtlı siparişler görüntüyle açılır; "Düzenlemeye geç" ile taslakta güncelleme yapılır. */
  const formLocked = mode === 'view' || (loadedOrderId != null && !editingExistingOrder);
  const customers = useMemo(() => partners.filter((p) => p.roles?.is_customer), [partners]);

  const returnToCurrentSiparis = useMemo(() => {
    const q = searchParams.toString();
    const base = pathname && pathname.startsWith('/') ? pathname : '/dashboard/sales/siparis';
    return q ? `${base}?${q}` : base;
  }, [pathname, searchParams]);

  const isReturnOrderUi = loadedOrderHeader?.order_kind?.toUpperCase() === 'RETURN';

  const teslimatFromOrderEligible = useMemo(() => {
    if (!loadedOrderId || !loadedOrderHeader || loadedOrderHeader.id !== loadedOrderId) return false;
    if (loadedOrderHeader.delivery_note_policy !== 'REQUIRED') return false;
    if (!['CONFIRMED', 'PARTIALLY_DELIVERED', 'PARTIALLY_INVOICED'].includes(loadedOrderHeader.status)) return false;
    return loadedOrderHeader.lines.some((ln) => {
      if (ln.line_kind === 'PACKAGE_ROOT') return false;
      const open = Number(ln.quantity) - Number(ln.delivered_quantity ?? 0);
      return open > 0;
    });
  }, [loadedOrderId, loadedOrderHeader]);

  /** Kayıtlı başlık öncelikli; yeni taslakta formdaki irsaliye politikası. */
  const resolvedOrderDeliveryPolicy = useMemo((): 'REQUIRED' | 'NOT_USED' | null => {
    const h = loadedOrderHeader?.delivery_note_policy?.trim().toUpperCase();
    if (h === 'REQUIRED' || h === 'NOT_USED') return h;
    if (deliveryPolicy === 'REQUIRED' || deliveryPolicy === 'NOT_USED') return deliveryPolicy;
    return null;
  }, [loadedOrderHeader?.delivery_note_policy, deliveryPolicy]);

  const orderFullyDeliveredFromFlow = useMemo(() => {
    if (!orderFlowRow) return false;
    return orderFlowRow.teslimat_step === 'done' || orderFlowRow.delivery_ratio >= 0.999;
  }, [orderFlowRow]);

  /** İrsaliye politikasında teslimat: politika/posta uygun mu (onay ayrı). */
  const teslimatPolicyHookEligible = useMemo(() => {
    if (!loadedOrderId) return false;
    if (resolvedOrderDeliveryPolicy !== 'REQUIRED') return false;
    if (hasPostedInvoice) return false;
    if (orderStatus === 'CANCELLED') return false;
    if (!orderFullyDeliveredFromFlow) return true;
    return (orderFlowRow?.posted_delivery_count ?? 0) > 0;
  }, [
    loadedOrderId,
    resolvedOrderDeliveryPolicy,
    hasPostedInvoice,
    orderStatus,
    orderFullyDeliveredFromFlow,
    orderFlowRow?.posted_delivery_count,
  ]);

  const logisticsNavEligible = ORDER_STATUS_LOGISTICS_ALLOWED.has(orderStatus);

  /** Son iade (CREDIT_NOTE) «en son fatura» olabilir; iade başlatmak için ilk standart POSTED fatura. */
  const linkedQuoteRecordNav = useMemo(
    () =>
      persistedQuoteRef.trim()
        ? findLocalQuoteForOrder(loadQuoteIndex(), persistedQuoteRef, persistedQuoteDate.trim() || null)
        : null,
    [persistedQuoteRef, persistedQuoteDate],
  );

  useEffect(() => {
    if (
      !loadedOrderId ||
      !loadedOrderHeader ||
      loadedOrderHeader.id !== loadedOrderId ||
      !loadedOrderHeader.partner_id
    ) {
      setOrderFlowRow(null);
      setOrderFlowFirstDeliveryId(null);
      return;
    }
    let cancelled = false;
    setOrderFlowResolving(true);
    void listSalesOrdersFlowSummary({ partner_id: loadedOrderHeader.partner_id, limit: 400 })
      .then(async (rows) => {
        if (cancelled) return;
        const row = findFlowSummaryByOrderId(rows, loadedOrderId);
        setOrderFlowRow(row ?? null);
        if (row && row.posted_delivery_count > 0) {
          try {
            const dels = await listSalesDeliveries({
              sales_order_id: loadedOrderId,
              status: 'POSTED',
              limit: 1,
            });
            if (cancelled) return;
            setOrderFlowFirstDeliveryId(dels[0]?.id ?? null);
          } catch {
            if (!cancelled) setOrderFlowFirstDeliveryId(null);
          }
        } else {
          setOrderFlowFirstDeliveryId(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setOrderFlowRow(null);
          setOrderFlowFirstDeliveryId(null);
        }
      })
      .finally(() => {
        if (!cancelled) setOrderFlowResolving(false);
      });
    return () => {
      cancelled = true;
    };
  }, [loadedOrderId, loadedOrderHeader]);

  useEffect(() => {
    setPartnerQuickVisibleCount(PARTNER_QUICK_INITIAL_LIMIT);
  }, [partnerQuery]);

  useEffect(() => {
    if (!showProfitability) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowProfitability(false);
    };
    window.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prevOverflow;
    };
  }, [showProfitability]);

  const customersSorted = useMemo(
    () => [...customers].sort((a, b) => a.code.localeCompare(b.code, 'tr')),
    [customers],
  );

  const partnerMatchedAll = useMemo(() => {
    const qq = partnerQuery.trim();
    if (!qq) return customersSorted;
    return partnerQuickFilterRows(customers, partnerQuery, Math.max(customers.length, 1));
  }, [customers, customersSorted, partnerQuery]);

  const partnerPickList = useMemo(
    () => partnerMatchedAll.slice(0, partnerQuickVisibleCount),
    [partnerMatchedAll, partnerQuickVisibleCount],
  );
  const partnerPickHasMore = partnerMatchedAll.length > partnerPickList.length;
  const selectedPartnerSummary = useMemo(() => {
    const p = customers.find((x) => x.id === partnerId);
    if (!p) return '';
    return `${p.code} — ${partnerDisplayName(p)}`;
  }, [customers, partnerId]);
  /** Satırda teslim miktarı (stok/irsaliye) var mı — paket kökü hariç. */
  const hasDeliveryProgress = useMemo(() => {
    if (!loadedOrderHeader) return false;
    return loadedOrderHeader.lines.some((ln) => {
      if (ln.line_kind === 'PACKAGE_ROOT') return false;
      return Number(ln.delivered_quantity ?? 0) > 0;
    });
  }, [loadedOrderHeader]);

  /** İş kuralı: teslimat veya fatura sonrası düzenleme yok; taslakta da teslim varsa kilit. */
  const orderEditableEligible = useMemo(() => {
    if (!loadedOrderId) return false;
    if (hasDeliveryProgress) return false;
    if (orderFlowRow) {
      if (orderFlowRow.posted_delivery_count > 0) return false;
      if (orderFlowRow.teslimat_step === 'partial' || orderFlowRow.teslimat_step === 'done') return false;
    }
    if (orderStatus === 'DRAFT') return true;
    return orderStatus === 'CONFIRMED' && !hasPostedInvoice;
  }, [hasPostedInvoice, hasDeliveryProgress, loadedOrderId, orderStatus, orderFlowRow]);

  const canEditLoadedOrder = useMemo(
    () => orderEditableEligible && mode !== 'view',
    [mode, orderEditableEligible],
  );

  useEffect(() => {
    if (!loadedOrderId) return;
    if (!orderEditableEligible && editingExistingOrder) setEditingExistingOrder(false);
  }, [loadedOrderId, orderEditableEligible, editingExistingOrder]);

  useEffect(() => {
    if (!partnerMenuOpen) return;
    const onDown = (e: MouseEvent) => {
      const el = partnerComboWrapRef.current;
      if (el && e.target instanceof Node && !el.contains(e.target)) {
        setPartnerMenuOpen(false);
        setPartnerQuery('');
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [partnerMenuOpen]);

  useEffect(() => {
    if (loadedOrderId || dueDateManual) return;
    if (!partnerId.trim()) return;
    const p = customers.find((x) => x.id === partnerId);
    const term = Number(p?.customer?.sales_term_days ?? partnerDetail?.customer?.sales_term_days ?? 0);
    if (!Number.isFinite(term) || term < 0) return;
    setDueDate(addDaysToIso(orderDate, Math.floor(term)));
  }, [customers, dueDateManual, loadedOrderId, orderDate, partnerDetail?.customer?.sales_term_days, partnerId]);

  useEffect(() => {
    void listBranches()
      .then(setBranches)
      .catch(() => setBranches([]));
  }, []);

  /** Depo listesi sonradan geldiğinde şubeyi sipariş deposundan türet. */
  useEffect(() => {
    if (!loadedOrderId || !warehouseId.trim() || !warehouses.length) return;
    const wrow = warehouses.find((w) => w.id === warehouseId);
    if (wrow?.branch_id) setBranchId(wrow.branch_id);
  }, [loadedOrderId, warehouseId, warehouses]);

  /** Yeni teklifte varsayılan şube: `is_default`, yoksa sıralı ilk aktif şube. */
  useEffect(() => {
    if (initialOrderId?.trim()) return;
    if (initialNewReturn && !loadedOrderId) return;
    if (branchId.trim()) return;
    const active = branches.filter((b) => b.is_active);
    if (!active.length) return;
    const def = active.find((b) => b.is_default) ?? [...active].sort((a, b) => a.sort_order - b.sort_order)[0];
    if (def) setBranchId(def.id);
  }, [branches, initialOrderId, initialNewReturn, loadedOrderId, branchId]);

  /** Şubeye göre varsayılan depo: `is_default`, yoksa ilk aktif depo. */
  useEffect(() => {
    if (initialNewReturn && !loadedOrderId) return;
    if (!branchId.trim()) return;
    const list = warehouses.filter((w) => w.is_active && w.branch_id === branchId);
    if (!list.length) return;
    const needPick = !warehouseId.trim() || !list.some((w) => w.id === warehouseId);
    if (needPick) {
      const pick = list.find((w) => w.is_default) ?? list[0];
      if (pick) setWarehouseId(pick.id);
    }
  }, [branchId, warehouses, warehouseId, initialNewReturn, loadedOrderId]);

  useEffect(() => {
    if (!orderDate) {
      setGeneralRatesData(null);
      setGeneralRatesError('');
      return;
    }
    let cancelled = false;
    setGeneralRatesLoading(true);
    setGeneralRatesError('');
    void getGeneralExchangeRatesByDate({
      date: orderDate,
      max_fallback_days: MAX_EXCHANGE_RATE_FALLBACK_DAYS,
    })
      .then((payload) => {
        if (cancelled) return;
        setGeneralRatesData(payload);
      })
      .catch(() => {
        if (cancelled) return;
        setGeneralRatesData(null);
        setGeneralRatesError('Genel kur tablosu yüklenemedi.');
      })
      .finally(() => {
        if (!cancelled) setGeneralRatesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [orderDate]);

  const warehousesForBranch = useMemo(() => {
    const active = warehouses.filter((w) => w.is_active);
    if (!branchId.trim()) return active;
    return active.filter((w) => w.branch_id === branchId);
  }, [warehouses, branchId]);

  useEffect(() => {
    if (!partnerId) {
      setPartnerDetail(null);
      setAddressSelectionIndex('');
      setAddressOptions([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const p = await getPartner(partnerId);
        if (cancelled) return;
        setPartnerDetail(p);
        let apiRows: PartnerAddressApiRow[] = [];
        try {
          apiRows = await listPartnerAddresses(partnerId, 'DELIVERY');
        } catch {
          apiRows = [];
        }
        let opts: Array<{ key: string; label: string; snapshot: string }>;
        if (apiRows.length) {
          const sorted = [...apiRows].sort((a, b) => Number(b.is_default_delivery) - Number(a.is_default_delivery));
          opts = sorted.map((a) => ({
            key: `api:${a.id}`,
            label: `${a.label} — ${a.district}, ${a.city}`,
            snapshot: partnerAddressRowToSnapshot(a),
          }));
        } else {
          opts = (p.addresses ?? []).map((a, i) => ({
            key: `json:${i}`,
            label: `${a.label} — ${a.district}, ${a.city}`,
            snapshot: formatAddress(a),
          }));
        }
        setAddressOptions(opts);
        setAddressSelectionIndex((prev) => {
          if (prev && opts.some((o) => o.key === prev)) return prev;
          return opts[0]?.key ?? '';
        });
        setAddressDetailText((prevText) => {
          if (prevText.trim()) return prevText;
          return opts[0]?.snapshot ?? '';
        });
      } catch {
        if (!cancelled) {
          setPartnerDetail(null);
          setAddressOptions([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [partnerId]);

  useEffect(() => {
    if (!partnerId.trim()) {
      setVoucherBalance(null);
      setBalanceLoading(false);
      return;
    }
    let cancelled = false;
    setBalanceLoading(true);
    void getPartnerVoucherBalanceSummary(partnerId.trim())
      .then((rows) => {
        if (cancelled) return;
        const hit = rows[0];
        if (hit) {
          setVoucherBalance({
            borc: hit.borc_total,
            alacak: hit.alacak_total,
            bakiye: hit.bakiye,
          });
        } else {
          setVoucherBalance({ borc: '0', alacak: '0', bakiye: '0' });
        }
      })
      .catch(() => {
        if (!cancelled) setVoucherBalance(null);
      })
      .finally(() => {
        if (!cancelled) setBalanceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [partnerId]);

  const onAddressSelectChange = (key: string) => {
    setAddressSelectionIndex(key);
    const o = addressOptions.find((x) => x.key === key);
    if (o) setAddressDetailText(o.snapshot);
  };

  const orderFlowPopupActions = useCallback(
    (ord: { id: string; delivery_note_policy?: string | null; order_kind?: string | null; source_invoice_id?: string | null }) => {
      const actions: SalesFlowPopupAction[] = [
        { label: 'Siparişi aç', href: `/dashboard/sales/siparis?id=${encodeURIComponent(ord.id)}&mode=view` },
      ];
      const isReturn = (ord.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN';
      if (isReturn) {
        const q = new URLSearchParams({ orderId: ord.id, creditFlow: '1', entry: 'credit' });
        const src = (ord.source_invoice_id ?? '').trim();
        if (src) q.set('sourceInvoiceId', src);
        actions.push({ label: 'İade faturasına aktar', href: `/dashboard/sales/fatura?${q.toString()}`, variant: 'primary' });
        return actions;
      }
      actions.push({
        label: 'İhtiyaç planlaması',
        variant: 'secondary',
        onClick: () => {
          setFlowPopup(null);
          setRequirementPlanPopupOrderId(ord.id);
        },
      });
      return actions;
    },
    [],
  );

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const sortedMaterials = useMemo(
    // Pasif veya satışa kapalı (sales_blocked) malzemeler satış seçicisinde listelenmez.
    // (Backend de reddeder; bu ön-filtre kullanıcının onları hiç seçememesini sağlar.)
    () =>
      materials
        .filter((m) => m.is_active !== false && !m.sales_blocked)
        .sort((a, b) => a.material_number.localeCompare(b.material_number, 'tr')),
    [materials],
  );

  useEffect(() => {
    if (!warehouseId.trim()) {
      setStockHints([]);
      return;
    }
    let cancelled = false;
    void listBalances({ warehouse_id: warehouseId, limit: 500 })
      .then((rows) => {
        if (cancelled) return;
        const byMat = new Map(rows.map((r) => [r.material_id, r]));
        const next: Array<{ level: 'short' | 'critical'; msg: string }> = [];
        for (const ln of lines) {
          if (!ln.material_id?.trim() || !ln.unit_of_measure_id?.trim()) continue;
          const mat = materialById.get(ln.material_id);
          if (!mat?.stock_management_enabled) continue;
          const qty = parseNum(ln.quantity) ?? 0;
          if (qty <= 0) continue;
          const row = byMat.get(ln.material_id);
          const avail = row ? Number.parseFloat(row.available_quantity) : Number.NaN;
          if (!Number.isFinite(avail)) continue;
          const crit = Number.parseFloat(mat.critical_stock_level || '0');
          if (avail < qty) {
            next.push({
              level: 'short',
              msg: `${mat.material_number}: sipariş ${qty.toLocaleString('tr-TR')}, kullanılabilir stok ${avail.toLocaleString('tr-TR')}`,
            });
          } else if (Number.isFinite(crit) && crit > 0 && avail <= crit) {
            next.push({
              level: 'critical',
              msg: `${mat.material_number}: stok kritik seviye veya altı (kritik: ${crit.toLocaleString('tr-TR')}, stok: ${avail.toLocaleString('tr-TR')})`,
            });
          }
        }
        setStockHints(next);
      })
      .catch(() => {
        if (!cancelled) setStockHints([]);
      });
    return () => {
      cancelled = true;
    };
  }, [warehouseId, lines, materialById]);

  useEffect(() => {
    if (formLocked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F4') return;
      if (loadedOrderId) return;
      e.preventDefault();
      if (initialNewReturn) setReturnInvoiceSearchOpen(true);
      else setQuoteSearchOpen(true);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [formLocked, loadedOrderId, initialNewReturn]);

  const whtRatioByCode = useWithholdingRatioMap();
  const moneyLines = useMemo(() => {
    return lines
      .filter((l) => l.material_id && l.unit_of_measure_id && isWorkspaceLinePayloadRow(l))
      .map((l) => {
        const mat = materialById.get(l.material_id);
        const qty = parseNum(l.quantity) ?? 0;
        let unitEx = parseNum(l.unit_price);
        if (unitEx == null && mat) {
          const sp = parseFloat(mat.sales_price);
          unitEx = Number.isFinite(sp) ? sp : 0;
        }
        unitEx = unitEx ?? 0;
        let vat = parseNum(l.vat_rate);
        if (vat == null && mat) {
          const v = parseFloat(mat.sales_vat_rate ?? mat.vat_rate);
          vat = Number.isFinite(v) ? v : 0;
        }
        vat = vat ?? 0;
        let otv = parseNum(l.otv_rate);
        if (otv == null && mat) {
          const o = parseFloat(String(mat.special_consumption_tax_rate ?? '0'));
          otv = Number.isFinite(o) ? o : 0;
        }
        otv = otv ?? 0;
        const wcode = mat?.withholding_tax_code ?? '';
        return {
          quantity: qty,
          unitPriceEx: unitEx,
          vatRatePercent: vat,
          otvRatePercent: otv,
          withholdingRatio: wcode ? (whtRatioByCode[wcode] ?? null) : null,
          lineDiscountPercent: parseNum(l.line_discount_percent),
          lineDiscountAmount: parseNum(l.line_discount_amount),
        };
      })
      .filter((l) => l.quantity > 0);
  }, [lines, materialById, whtRatioByCode]);

  const totalsInput = useMemo(() => {
    const hdv = parseNum(headerDiscountValue);
    return computeOrderMoneyTotals({ lines: moneyLines, headerDiscountType, headerDiscountValue: hdv });
  }, [moneyLines, headerDiscountType, headerDiscountValue]);

  // Dip toplam için oran-bazlı KDV kırılımı (totalsInput ile aynı kaynak/hesap).
  const vatBreakdown = useMemo(() => {
    const hdv = parseNum(headerDiscountValue);
    return computeTaxBreakdown({ lines: moneyLines, headerDiscountType, headerDiscountValue: hdv });
  }, [moneyLines, headerDiscountType, headerDiscountValue]);

  const selectedCurrencyCode = useMemo(() => currency.trim().toUpperCase(), [currency]);
  const generalRatesByCurrency = useMemo(() => {
    const map = new Map<string, number>();
    for (const row of generalRatesData?.rates ?? []) {
      const unit = Number(row.unit) > 0 ? Number(row.unit) : 1;
      const rawValue = parseNum(String(row.value)) ?? Number(String(row.value).replace(',', '.'));
      if (!Number.isFinite(rawValue) || rawValue <= 0) continue;
      const ratePerOne = rawValue / unit;
      if (Number.isFinite(ratePerOne) && ratePerOne > 0) {
        map.set(row.currency_code.toUpperCase(), ratePerOne);
      }
    }
    return map;
  }, [generalRatesData]);
  const selectedCurrencyGeneralRate = useMemo(() => {
    if (selectedCurrencyCode === 'TRY' || selectedCurrencyCode === 'TL') return null;
    return generalRatesByCurrency.get(selectedCurrencyCode) ?? null;
  }, [generalRatesByCurrency, selectedCurrencyCode]);
  const canAutoUseGeneralRate = selectedCurrencyGeneralRate != null && selectedCurrencyGeneralRate > 0;

  useEffect(() => {
    if (selectedCurrencyCode === 'TRY' || selectedCurrencyCode === 'TL') {
      if (exchangeRateToTry) setExchangeRateToTry('');
      if (manualExchangeRate) setManualExchangeRate(false);
      return;
    }
    if (manualExchangeRate) return;
    if (!canAutoUseGeneralRate || selectedCurrencyGeneralRate == null) return;
    /** Input nokta ondalık ister; virgül HTML number tipinde geçersiz. */
    const formattedRate = (Math.round(selectedCurrencyGeneralRate * 1_000_000) / 1_000_000).toFixed(4);
    setExchangeRateToTry((prev) => (prev === formattedRate ? prev : formattedRate));
    const nextNote = generalRatesData
      ? `Genel kur (${generalRatesData.resolved_date}${generalRatesData.used_fallback ? ', fallback' : ''})`
      : 'Genel kur';
    setExchangeNote((prev) => (prev === nextNote ? prev : nextNote));
  }, [
    canAutoUseGeneralRate,
    exchangeRateToTry,
    generalRatesData,
    manualExchangeRate,
    selectedCurrencyCode,
    selectedCurrencyGeneralRate,
  ]);

  const effectiveRateToTry = useMemo(() => {
    if (selectedCurrencyCode === 'TRY' || selectedCurrencyCode === 'TL') return null;
    if (!manualExchangeRate && selectedCurrencyGeneralRate != null && selectedCurrencyGeneralRate > 0) return selectedCurrencyGeneralRate;
    const parsed = parseNum(exchangeRateToTry);
    if (parsed == null || parsed <= 0) return null;
    return parsed;
  }, [exchangeRateToTry, manualExchangeRate, selectedCurrencyCode, selectedCurrencyGeneralRate]);

  const tryEquivalent = useMemo(() => {
    if (effectiveRateToTry == null || effectiveRateToTry <= 0) return null;
    return totalsInput.grandIncVat * effectiveRateToTry;
  }, [effectiveRateToTry, totalsInput.grandIncVat]);
  const totalsByCurrency = useMemo(() => {
    const cur = selectedCurrencyCode;
    const baseRateToTry = cur === 'TRY' || cur === 'TL' ? 1 : effectiveRateToTry;
    if (baseRateToTry == null || baseRateToTry <= 0) return [];
    const totalTry = totalsInput.grandIncVat * baseRateToTry;
    return CURRENCY_OPTIONS.map((target) => {
      if (target === 'TRY') {
        return { currency: target, amount: totalTry };
      }
      const targetRateToTry = generalRatesByCurrency.get(target);
      if (targetRateToTry == null || targetRateToTry <= 0) {
        return { currency: target, amount: null };
      }
      return { currency: target, amount: totalTry / targetRateToTry };
    });
  }, [effectiveRateToTry, generalRatesByCurrency, selectedCurrencyCode, totalsInput.grandIncVat]);

  const applyLinkedQuoteRecord = useCallback((rec: SavedQuoteRecord) => {
    setLinkedQuoteSource(rec);
    setPartnerQuery('');
    if (rec.snapshot.partner_id) {
      void getPartner(rec.snapshot.partner_id).then(setPartnerDetail).catch(() => setPartnerDetail(null));
    } else {
      setPartnerDetail(null);
    }
    applyQuoteSnapshot(rec.snapshot, {
      setBranchId,
      setPartnerId,
      setOrderDate,
      setDueDate,
      setQuoteValidUntil: setQuoteValidUntilShadow,
      setCurrency,
      setExchangeRateToTry,
      setExchangeNote,
      setDocumentNo,
      setReferenceNo,
      setWarehouseId,
      setDeliveryPolicy,
      setHeaderDiscountType,
      setHeaderDiscountValue,
      setSpecialCaseCode,
      setSpecialCaseNote,
      setNotes,
      setAddressSelectionIndex,
      setAddressDetailText,
      setLines,
    });
    setDocumentNo('');
    setDueDateManual(false);
    setManualExchangeRate(false);
    setHasPostedInvoice(false);
    setExpandedLineKeys({});
    setBomByLineKey({});
    setFormError('');
    setSuccess('Teklif verileri yüklendi.');
  }, []);

  const applyOrderHeader = useCallback((o: SalesOrderHeaderResponse) => {
    setLoadedOrderId(o.id);
    setLoadedOrderHeader(o);
    setHardDeleteAllowed(Boolean(o.hard_delete_allowed));
    const anyInvoiced =
      o.status === 'PARTIALLY_INVOICED' ||
      o.status === 'INVOICED' ||
      o.lines.some((ln) => Number(ln.invoiced_quantity ?? 0) > 0);
    const anyDelivered = o.lines.some(
      (ln) => ln.line_kind !== 'PACKAGE_ROOT' && Number(ln.delivered_quantity ?? 0) > 0,
    );
    setEditingExistingOrder(
      initialEditing &&
        mode !== 'view' &&
        (o.status === 'DRAFT' || o.status === 'CONFIRMED') &&
        !anyDelivered &&
        !anyInvoiced,
    );
    setOrderStatus(o.status);
    setPartnerId(o.partner_id);
    setOrderDate(o.order_date);
    setDueDate(o.due_date?.trim() ?? '');
    setDueDateManual(true);
    setCurrency(o.currency_code || 'TRY');
    setHasPostedInvoice(anyInvoiced);
    const xr = o.exchange_rate != null && o.exchange_rate !== '' ? Number.parseFloat(String(o.exchange_rate)) : NaN;
    /** Input nokta ondalık ister; virgül HTML number tipinde geçersiz. */
    setExchangeRateToTry(Number.isFinite(xr) && xr > 0 ? (Math.round(xr * 1_000_000) / 1_000_000).toFixed(4) : '');
    setManualExchangeRate(Number.isFinite(xr) && xr > 0);
    setReferenceNo(o.reference_no?.trim() ?? '');
    const wid = o.warehouse_id ?? '';
    setWarehouseId(wid);
    const wrow = warehouses.find((w) => w.id === wid);
    if (wrow?.branch_id) setBranchId(wrow.branch_id);
    setDeliveryPolicy((o.delivery_note_policy as 'REQUIRED' | 'NOT_USED') || '');
    setHeaderDiscountType((o.header_discount_type as 'none' | 'percent' | 'amount') || 'none');
    const hdv = o.header_discount_value;
    setHeaderDiscountValue(hdv != null && hdv !== '' ? String(hdv).replace('.', ',') : '');
    // Adres/başlık/özel durum artık ayrı kolonlarda. Dedicated alan boşsa (eski kayıt)
    // notes blob'undan geriye dönük ayrıştır; böylece Genel notlar temiz görünür ve re-save'de veri kaybı olmaz.
    const hasDedicatedOrderFields = Boolean(
      (o.ship_to_address_snapshot ?? '').trim() ||
        (o.order_title ?? '').trim() ||
        (o.special_case_code ?? '').trim() ||
        (o.special_case_note ?? '').trim(),
    );
    const legacyNotes = hasDedicatedOrderFields ? null : parseLegacyOrderNotes(o.notes);
    setNotes(legacyNotes ? legacyNotes.description : (o.notes ?? ''));
    setAddressDetailText(o.ship_to_address_snapshot ?? legacyNotes?.shipTo ?? '');
    setOrderTitle(o.order_title ?? legacyNotes?.title ?? '');
    setSpecialCaseCode(o.special_case_code ?? (legacyNotes?.specialCode || 'NONE'));
    setSpecialCaseNote(o.special_case_note ?? legacyNotes?.specialNote ?? '');
    setDocumentNo(o.document_no?.trim() ?? '');
    setPersistedQuoteRef(o.quote_reference?.trim() ?? '');
    setPersistedQuoteDate(o.quote_date?.trim() ?? '');
    setLinkedQuoteSource(null);
    const idToKey = new Map<string, string>();
    const displayRows = salesOrderLinesDisplayTree(o);
    const mapped: QuoteWorkspaceLineDraft[] = [];
    for (const row of displayRows) {
      const ln = row.line;
      const key = randomUUID();
      idToKey.set(ln.id, key);
      mapped.push({
        key,
        material_id: ln.material_id,
        unit_of_measure_id: ln.unit_of_measure_id,
        quantity: formatDecimalInput(String(ln.quantity), 2),
        unit_price: ln.unit_price != null && ln.unit_price !== '' ? formatDecimalInput(String(ln.unit_price), 2, 2) : '',
        line_discount_percent:
          ln.line_discount_percent != null && ln.line_discount_percent !== ''
            ? String(ln.line_discount_percent).replace('.', ',')
            : '',
        line_discount_amount:
          ln.line_discount_amount != null && ln.line_discount_amount !== ''
            ? String(ln.line_discount_amount).replace('.', ',')
            : '',
        vat_rate: normalizeTaxRateValue(ln.vat_rate),
        otv_rate: normalizeTaxRateValue(ln.otv_rate),
        line_kind: ln.line_kind,
        parent_key: ln.parent_line_id ? idToKey.get(ln.parent_line_id) ?? null : null,
        source_invoice_line_id: ln.source_invoice_line_id?.trim() ?? null,
        return_source_invoice_quantity:
          ln.return_source_invoice_quantity != null && String(ln.return_source_invoice_quantity).trim() !== ''
            ? String(ln.return_source_invoice_quantity)
            : null,
        return_already_returned_quantity:
          ln.return_already_returned_quantity != null && String(ln.return_already_returned_quantity).trim() !== ''
            ? String(ln.return_already_returned_quantity)
            : null,
        return_max_returnable_quantity:
          ln.return_max_returnable_quantity != null && String(ln.return_max_returnable_quantity).trim() !== ''
            ? String(ln.return_max_returnable_quantity)
            : null,
        ...(() => {
          const hasPkgChildren = o.lines.some(
            (x) => x.parent_line_id === ln.id && x.line_kind === 'PACKAGE_COMPONENT',
          );
          if (ln.line_kind === 'PACKAGE_ROOT' && hasPkgChildren) {
            return {
              delivered_quantity: String(rootPackageDeliveredEquivalent(ln, o)),
              invoiced_quantity: String(rootPackageInvoicedEquivalent(ln, o)),
            };
          }
          return {
            delivered_quantity:
              ln.delivered_quantity != null && String(ln.delivered_quantity).trim() !== ''
                ? String(ln.delivered_quantity)
                : '',
            invoiced_quantity:
              ln.invoiced_quantity != null && String(ln.invoiced_quantity).trim() !== ''
                ? String(ln.invoiced_quantity)
                : '',
          };
        })(),
      });
    }
    setLines(mapped.length ? mapped : [emptyQuoteLine()]);
    if ((o.order_kind ?? 'NORMAL').trim().toUpperCase() === 'RETURN') {
      setExpandedLineKeys(
        Object.fromEntries(
          mapped
            .filter((ln) => ln.line_kind === 'PACKAGE_ROOT')
            .map((ln) => [ln.key, true]),
        ),
      );
    } else {
      setExpandedLineKeys({});
    }
    setBomByLineKey({});
    void getPartner(o.partner_id).then(setPartnerDetail).catch(() => setPartnerDetail(null));
  }, [initialEditing, mode, warehouses]);

  const resetToNewDraft = useCallback(() => {
    setLoadedOrderId(null);
    setLoadedOrderHeader(null);
    setHardDeleteAllowed(false);
    setEditingExistingOrder(false);
    setOrderStatus('DRAFT');
    setOrderLoadError('');
    setOrderTitle('');
    setLinkedQuoteSource(null);
    setPersistedQuoteRef('');
    setPersistedQuoteDate('');
    setQuoteValidUntilShadow('');
    setBranchId('');
    setPartnerId('');
    setPartnerQuery('');
    setPartnerDetail(null);
    setOrderDate(todayIsoDate());
    setDueDate('');
    setDueDateManual(false);
    setCurrency('TRY');
    setExchangeRateToTry('');
    setManualExchangeRate(false);
    setHasPostedInvoice(false);
    setExchangeNote('');
    setDocumentNo('');
    setReferenceNo('');
    setWarehouseId('');
    setDeliveryPolicy('');
    setHeaderDiscountType('none');
    setHeaderDiscountValue('');
    setSpecialCaseCode('NONE');
    setSpecialCaseNote('');
    setNotes('');
    setAddressSelectionIndex('');
    setAddressDetailText('');
    setAddressOptions([]);
    setLines([emptyQuoteLine()]);
    setExpandedLineKeys({});
    setBomByLineKey({});
    setFormError('');
    setSuccess('');
  }, []);

  useEffect(() => {
    if (initialCopyFromOrderId?.trim()) return;
    const id = initialOrderId?.trim() || null;
    let cancelled = false;
    if (!id) {
      if (urlIdPrevRef.current !== undefined) {
        resetToNewDraft();
        setSuccess('Yeni sipariş taslağı.');
      }
      urlIdPrevRef.current = undefined;
      setOrderLoadError('');
      setFormError((prev) =>
        prev === ORDER_FETCH_FAIL_MSG || prev === ORDER_COPY_FAIL_MSG ? '' : prev,
      );
      return;
    }
    setOrderLoadError('');
    void getSalesOrder(id)
      .then((o) => {
        if (cancelled) return;
        applyOrderHeader(o);
        setSuccess('Sipariş yüklendi.');
        setFormError('');
      })
      .catch(() => {
        if (!cancelled) {
          setOrderLoadError(ORDER_FETCH_FAIL_MSG);
        }
      });
    urlIdPrevRef.current = id;
    return () => {
      cancelled = true;
    };
  }, [initialCopyFromOrderId, initialOrderId, resetToNewDraft, applyOrderHeader]);

  useEffect(() => {
    let cancelled = false;
    const copyId = initialCopyFromOrderId?.trim() || null;
    if (!copyId) {
      return;
    }
    setOrderLoadError('');
    void getSalesOrder(copyId)
      .then((o) => {
        if (cancelled) return;
        applyOrderHeader(o);
        setLoadedOrderId(null);
        setLoadedOrderHeader(null);
        setHardDeleteAllowed(false);
        setPersistedQuoteRef('');
        setPersistedQuoteDate('');
        setQuoteValidUntilShadow('');
        setLinkedQuoteSource(null);
        setDocumentNo('');
        setOrderStatus('DRAFT');
        setHasPostedInvoice(false);
        setEditingExistingOrder(false);
        setOrderFlowRow(null);
        setOrderFlowFirstDeliveryId(null);
        setLines((prev) =>
          prev.map((ln) => ({
            ...ln,
            delivered_quantity: '',
            invoiced_quantity: '',
          })),
        );
        urlIdPrevRef.current = undefined;
        setSuccess('İçerik kopyalandı; teklif bilgisi kaldırıldı. Kaydederek yeni sipariş oluşturabilirsiniz.');
        setFormError('');
        router.replace('/dashboard/sales/siparis?editing=1');
      })
      .catch(() => {
        if (!cancelled) {
          setOrderLoadError(ORDER_COPY_FAIL_MSG);
          setSuccess('');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [initialCopyFromOrderId, applyOrderHeader, router]);

  useEffect(() => {
    if (initialOrderId?.trim()) return;
    if (initialNewReturn) return;
    if (initialCopyFromOrderId?.trim()) return;
    const qid = initialQuoteId?.trim() || null;
    if (!qid) {
      quoteIdPrevRef.current = undefined;
      return;
    }
    if (quoteIdPrevRef.current === qid) return;
    const rec = loadQuoteIndex().find((r) => r.id === qid);
    if (!rec) {
      setFormError('Kaynak teklif bulunamadı.');
      setSuccess('');
      quoteIdPrevRef.current = qid;
      return;
    }
    applyLinkedQuoteRecord(rec);
    quoteIdPrevRef.current = qid;
  }, [initialOrderId, initialQuoteId, initialNewReturn, initialCopyFromOrderId, applyLinkedQuoteRecord]);

  const saveOrder = async (opts?: { skipLossWarn?: boolean }) => {
    if (loadedOrderId && !canEditLoadedOrder) {
      setFormError('Bu sipariş güncellenemez. Fatura oluşmuş siparişlerde düzenleme kapalıdır.');
      setSuccess('');
      return;
    }
    if (!dueDate.trim()) {
      setFormError('Termin tarihi zorunludur.');
      setSuccess('');
      dueDateRef.current?.focus();
      return;
    }
    if (!branchId.trim()) {
      setFormError('Şube seçimi zorunlu.');
      setSuccess('');
      branchSelectRef.current?.focus();
      return;
    }
    const hasNonServiceLine = lines.some((l) => l.material_id && !isServiceMaterial(materialById.get(l.material_id)));
    if (!warehouseId.trim() && hasNonServiceLine) {
      setFormError('Depo seçimi zorunlu.');
      setSuccess('');
      warehouseSelectRef.current?.focus();
      return;
    }
    if (!partnerId.trim()) {
      setFormError('Müşteri seçimi zorunlu.');
      setSuccess('');
      partnerComboInputRef.current?.focus();
      return;
    }
    if (!deliveryPolicy) {
      setFormError('İrsaliye politikası zorunlu.');
      setSuccess('');
      deliveryPolicyRef.current?.focus();
      deliveryPolicyRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    const cc = normalizeSalesCurrencyCode(currency);
    if (cc !== 'TRY') {
      const r = parseNum(exchangeRateToTry);
      if (r == null || r <= 0) {
        setFormError('TRY dışı para biriminde kur (1 birim döviz = ? TRY) zorunludur.');
        setSuccess('');
        exchangeRateRef.current?.focus();
        return;
      }
    }
    if (loadedOrderHeader?.order_kind?.toUpperCase() === 'RETURN') {
      for (const l of lines) {
        if (l.line_kind === 'PACKAGE_ROOT') continue;
        if (!(l.source_invoice_line_id ?? '').trim()) continue;
        const cap = parseNum(l.return_max_returnable_quantity ?? '');
        const q = parseNum(l.quantity);
        if (cap != null && q != null && q > cap + 1e-6) {
          setFormError(`Bir satırda iade miktarı kalan tavanı (${cap}) aşıyor.`);
          setSuccess('');
          return;
        }
      }
    }
    const isReturnOrderPayload = loadedOrderHeader?.order_kind?.toUpperCase() === 'RETURN';
    const payloadLines: SalesOrderLineInput[] = lines
      .filter((l) => l.material_id && l.unit_of_measure_id && (isReturnOrderPayload || isWorkspaceLinePayloadRow(l)))
      .map((l) => {
        const up = l.unit_price.trim();
        const vatRaw = l.vat_rate.trim();
        const otvRaw = l.otv_rate.trim();
        const pDisc = l.line_discount_percent.trim();
        const aDisc = l.line_discount_amount.trim();
        const isReturn = loadedOrderHeader?.order_kind?.toUpperCase() === 'RETURN';
        const srcLn = l.source_invoice_line_id?.trim() ?? '';
        return {
          line_key: isReturn ? l.key : undefined,
          parent_key: isReturn ? (l.parent_key ?? null) : undefined,
          line_kind: isReturn ? ((l.line_kind ?? 'NORMAL') as SalesOrderLineInput['line_kind']) : undefined,
          material_id: l.material_id,
          unit_of_measure_id: l.unit_of_measure_id,
          quantity: parseNum(l.quantity) ?? 0,
          unit_price: up === '' ? null : parseNum(up),
          line_discount_percent: pDisc === '' ? null : parseNum(pDisc),
          line_discount_amount: aDisc === '' ? null : parseNum(aDisc),
          vat_rate: vatRaw === '' ? null : parseNum(vatRaw),
          otv_rate: otvRaw === '' ? null : parseNum(otvRaw),
          source_invoice_line_id:
            isReturn && l.line_kind !== 'PACKAGE_ROOT' && srcLn ? srcLn : undefined,
        };
      });
    if (!payloadLines.length) {
      setFormError('En az bir geçerli satır girin.');
      setSuccess('');
      linesSectionRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
      return;
    }
    for (const pl of payloadLines) {
      if (!Number.isFinite(pl.quantity) || pl.quantity <= 0) {
        setFormError('Miktarlar pozitif olmalıdır.');
        setSuccess('');
        return;
      }
    }
    const hdv = headerDiscountValue.trim();
    // Adres/başlık/özel durum artık `notes`'a birleştirilmiyor; ayrı alanlarda saklanır (Genel notlar temiz kalır).
    const notesPayload = notes.trim() || null;
    const shipToPayload = addressDetailText.trim() || null;
    const orderTitlePayload = orderTitle.trim() || null;
    const specialCaseCodePayload = specialCaseCode !== 'NONE' ? specialCaseCode : null;
    const specialCaseNotePayload = specialCaseNote.trim() || null;
    const fxDate = orderDate;

    if (linkedQuoteSource) {
      const vu = quoteValidUntilShadow.trim();
      if (vu) {
        const d = new Date();
        const today = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
        if (vu < today) {
          setFormError('Teklif geçerlilik tarihi dolmuş; bu teklifle sipariş oluşturulamaz.');
          setSuccess('');
          return;
        }
      }
      const quoteRef = (
        linkedQuoteSource.snapshot.document_no?.trim() ||
        linkedQuoteSource.quote_no?.trim() ||
        ''
      ).trim();
      if (!quoteRef) {
        setFormError('Kaynak teklif belge numarası eksik.');
        setSuccess('');
        return;
      }
    }

    if (!opts?.skipLossWarn && lossRows.length > 0) {
      setLossWarningOpen(true);
      return;
    }

    if (!loadedOrderId && !initialNewReturn && !runSaveAfterOrderCreateConfirmRef.current) {
      setOrderCreateConfirmOpen(true);
      return;
    }
    runSaveAfterOrderCreateConfirmRef.current = false;

    setFormError('');
    setSuccess('');
    setOrderSaving(true);
    try {
      if (linkedQuoteSource) {
        const quoteRef = (
          linkedQuoteSource.snapshot.document_no?.trim() ||
          linkedQuoteSource.quote_no?.trim() ||
          ''
        ).trim();
        const currentNo = documentNo.trim();
        const resolvedNo = /^2\d{7}$/.test(currentNo) ? currentNo : reserveNextOrderNumber();
        if (currentNo !== resolvedNo) setDocumentNo(resolvedNo);
        bumpDocumentSequenceFromExisting('order', resolvedNo);
        const ord = await createSalesOrderFromQuote(
          buildSalesOrderFromQuotePayload({
            partner_id: partnerId,
            order_date: orderDate,
            due_date: dueDate.trim() ? dueDate : null,
            currency_code: cc,
            exchange_rate: cc !== 'TRY' ? parseNum(exchangeRateToTry) : null,
            exchange_rate_date: cc !== 'TRY' ? fxDate : null,
            document_no: resolvedNo,
            reference_no: referenceNo.trim() || quoteRef,
            delivery_note_policy: deliveryPolicy,
            warehouse_id: warehouseId.trim() ? warehouseId : null,
            header_discount_type: headerDiscountType,
            header_discount_value: parseNum(hdv),
            notes: notesPayload,
            ship_to_address_snapshot: shipToPayload,
            order_title: orderTitlePayload,
            special_case_code: specialCaseCodePayload,
            special_case_note: specialCaseNotePayload,
            lines: payloadLines,
            quote_reference: quoteRef,
            quote_date: linkedQuoteSource.snapshot.order_date || orderDate,
          }),
        );
        setLinkedQuoteSource(null);
        setQuoteValidUntilShadow('');
        router.replace(`/dashboard/sales/siparis?id=${encodeURIComponent(ord.id)}`);
        setSuccess('Tekliften sipariş oluşturuldu.');
        setFlowPopup({
          message: 'Sipariş oluşturuldu.',
          actions: orderFlowPopupActions(ord),
        });
      } else {
        const currentNo = documentNo.trim();
        const resolvedNo =
          loadedOrderId && /^2\d{7}$/.test(currentNo)
            ? currentNo
            : /^2\d{7}$/.test(currentNo)
              ? currentNo
              : reserveNextOrderNumber();
        if (currentNo !== resolvedNo) setDocumentNo(resolvedNo);
        bumpDocumentSequenceFromExisting('order', resolvedNo);
        const payload = {
          partner_id: partnerId,
          order_date: orderDate,
          due_date: dueDate.trim() ? dueDate : null,
          currency_code: cc,
          exchange_rate: cc !== 'TRY' ? parseNum(exchangeRateToTry) : null,
          exchange_rate_date: cc !== 'TRY' ? fxDate : null,
          document_no: resolvedNo,
          reference_no: referenceNo.trim() || null,
          delivery_note_policy: deliveryPolicy,
          warehouse_id: warehouseId.trim() ? warehouseId : null,
          header_discount_type: headerDiscountType,
          header_discount_value: parseNum(hdv),
          notes: notesPayload,
          ship_to_address_snapshot: shipToPayload,
          order_title: orderTitlePayload,
          special_case_code: specialCaseCodePayload,
          special_case_note: specialCaseNotePayload,
          lines: payloadLines,
        };
        const ord = loadedOrderId
          ? await updateSalesOrder(loadedOrderId, payload)
          : await createSalesOrder(payload);
        applyOrderHeader(ord);
        router.replace(`/dashboard/sales/siparis?id=${encodeURIComponent(ord.id)}`);
        setSuccess(loadedOrderId ? 'Sipariş güncellendi.' : 'Sipariş kaydedildi.');
        setFlowPopup({
          message: loadedOrderId ? 'Sipariş güncellendi.' : 'Sipariş kaydedildi.',
          actions: orderFlowPopupActions(ord),
        });
      }
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setOrderSaving(false);
    }
  };

  const newOrder = () => {
    resetToNewDraft();
    setSuccess('Yeni sipariş taslağı.');
    router.replace('/dashboard/sales/siparis');
  };

  const revertExistingOrderEdits = async () => {
    if (!loadedOrderId) return;
    setOrderSaving(true);
    setFormError('');
    try {
      const fresh = await getSalesOrder(loadedOrderId);
      applyOrderHeader(fresh);
      setSuccess('Sipariş son kayıtlı haliyle geri yüklendi.');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setOrderSaving(false);
    }
  };

  const confirmOrder = async () => {
    if (!loadedOrderId) return;
    setOrderActionLoading(true);
    setFormError('');
    try {
      const o = await confirmSalesOrder(loadedOrderId);
      applyOrderHeader(o);
      setSuccess('Sipariş onaylandı. SAT ve planlı üretim emirleri otomatik işlendi.');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setOrderActionLoading(false);
    }
  };

  const cancelOrder = async () => {
    if (!loadedOrderId) return;
    setOrderActionLoading(true);
    setFormError('');
    try {
      const o = await cancelSalesOrder(loadedOrderId);
      applyOrderHeader(o);
      setOrderCancelConfirmOpen(false);
      setSuccess('Onay iptal edildi; sipariş taslak durumunda. SAT/planlı üretim sıfırlandı.');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setOrderActionLoading(false);
    }
  };

  const loadBomForLine = useCallback(
    async (lineKey: string, materialId: string) => {
      const mat = materialById.get(materialId);
      setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'loading' } }));
      try {
        const boms = await listBomsByMaterial(materialId);
        const active = boms.find((b) => b.is_active) ?? boms[0];
        if (active) {
          const tree = await getBomTree(active.id);
          const directRows: BomComponentPriceDraft[] = (tree.children ?? []).map((child) => {
            const component = materialById.get(child.material_id);
            const unitLabel = units.find((u) => u.id === child.unit_of_measure_id)?.code ?? '—';
            const masterPrice = parseNum(component?.sales_price ?? '') ?? 0;
            return {
              material_id: child.material_id,
              material_number: child.material_number ?? '—',
              material_name: child.material_name ?? '—',
              quantity: formatDecimalInput(String(parseNum(child.quantity) ?? 0), 4, 0),
              unit_label: unitLabel,
              unit_price: masterPrice.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
            };
          });
          setBomComponentDraftsByLineKey((prev) => ({ ...prev, [lineKey]: directRows }));
          setBomByLineKey((p) => ({
            ...p,
            [lineKey]: { status: 'tree', tree, bomCode: active.bom_code },
          }));
          return;
        }
        setBomComponentDraftsByLineKey((prev) => {
          const n = { ...prev };
          delete n[lineKey];
          return n;
        });
        if (mat?.bundle_type === 'DYNAMIC') {
          setBomByLineKey((p) => ({
            ...p,
            [lineKey]: {
              status: 'dynamic',
              message:
                'Dinamik paket: sipariş onayında bileşen ihtiyaçları BOM’a göre otomatik hesaplanır; sabit BOM ağacı yok.',
            },
          }));
          return;
        }
        setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'none' } }));
      } catch {
        setBomByLineKey((p) => ({
          ...p,
          [lineKey]: { status: 'error', message: 'BOM / paket bilgisi yüklenemedi.' },
        }));
      }
    },
    [materialById, units],
  );

  const updateBomComponentDraftField = (
    lineKey: string,
    materialId: string,
    field: 'quantity' | 'unit_price',
    rawValue: string,
  ) => {
    const sanitized = sanitizeDecimalInput(rawValue);
    setBomComponentDraftsByLineKey((prev) => {
      const rows = prev[lineKey] ?? [];
      return {
        ...prev,
        [lineKey]: rows.map((row) => (row.material_id === materialId ? { ...row, [field]: sanitized } : row)),
      };
    });
  };

  const blurBomComponentDraftField = (
    lineKey: string,
    materialId: string,
    field: 'quantity' | 'unit_price',
  ) => {
    setBomComponentDraftsByLineKey((prev) => {
      const rows = prev[lineKey] ?? [];
      return {
        ...prev,
        [lineKey]: rows.map((row) =>
          row.material_id === materialId
            ? { ...row, [field]: formatDecimalInput(row[field], field === 'quantity' ? 4 : 2, field === 'quantity' ? 0 : 2) }
            : row,
        ),
      };
    });
  };

  /** Alt bileşen taslağındaki adet × birim tutar toplamını üst kalemin birim fiyatına yazar. */
  const applyBomDraftToParentLine = (lineKey: string) => {
    const rows = bomComponentDraftsByLineKey[lineKey] ?? [];
    if (!rows.length) return;
    const total = rows.reduce((sum, row) => sum + (parseNum(row.quantity) ?? 0) * (parseNum(row.unit_price) ?? 0), 0);
    updateLine(lineKey, { unit_price: formatAmountInput(String(total)) });
  };

  const updateLine = (key: string, patch: Partial<LineDraft>) => {
    const existing = lines.find((l) => l.key === key);
    if (existing?.line_kind === 'PACKAGE_COMPONENT') return;
    if (patch.material_id != null) {
      const prevLine = lines.find((l) => l.key === key);
      if (prevLine && patch.material_id !== prevLine.material_id) {
        setBomByLineKey((p) => {
          const n = { ...p };
          delete n[key];
          return n;
        });
        setBomComponentDraftsByLineKey((p) => {
          const n = { ...p };
          delete n[key];
          return n;
        });
      }
    }
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.material_id != null && patch.material_id !== l.material_id) {
          const mid = patch.material_id.trim();
          if (!mid) {
            next.unit_of_measure_id = '';
            next.unit_price = '';
            next.line_discount_percent = '';
            next.line_discount_amount = '';
            next.vat_rate = '0';
            next.otv_rate = '0';
          } else {
            const mat = materialById.get(mid);
            if (mat) {
              const u = mat.sales_unit_of_measure_id?.trim() || mat.base_unit_of_measure_id;
              next.unit_of_measure_id = u;
              const sp = parseFloat(mat.sales_price);
              const docFromCard = materialListPriceInDocumentCurrency(mat, {
                documentCurrency: currency,
                documentRateToTry: effectiveRateToTry,
                rates: generalRatesByCurrency,
              });
              if (docFromCard != null && Number.isFinite(docFromCard) && docFromCard > 0) {
                next.unit_price = formatAmountInput(String(docFromCard));
              } else if (Number.isFinite(sp) && sp > 0) {
                next.unit_price = formatAmountInput(String(sp));
              } else {
                next.unit_price = '';
              }
              const vr = mat.sales_vat_rate ?? mat.vat_rate;
              const v = parseFloat(vr);
              next.vat_rate = Number.isFinite(v) ? normalizeTaxRateValue(v) : '0';
              const otv = parseFloat(String(mat.special_consumption_tax_rate ?? '0'));
              next.otv_rate = Number.isFinite(otv) && otv > 0 ? normalizeTaxRateValue(otv) : '0';
            }
          }
        }
        return next;
      }),
    );
  };

  const updateReturnPackageRootQuantity = (lineKey: string, rawValue: string) => {
    const root = lines.find((l) => l.key === lineKey);
    if (!isReturnOrderUi || root?.line_kind !== 'PACKAGE_ROOT') {
      updateLine(lineKey, { quantity: rawValue });
      return;
    }
    const prevRootQty = parseNum(root.quantity) ?? 0;
    const nextRootQty = parseNum(rawValue);
    if (prevRootQty > 0) {
      const ratios: Record<string, number> = {};
      for (const child of lines) {
        if (child.parent_key !== lineKey || child.line_kind !== 'PACKAGE_COMPONENT') continue;
        const childQty = parseNum(child.quantity) ?? 0;
        if (childQty > 0) ratios[child.key] = childQty / prevRootQty;
      }
      if (Object.keys(ratios).length > 0) returnPackageChildRatioRef.current[lineKey] = ratios;
    }
    setLines((prev) =>
      prev.map((l) => {
        if (l.key === lineKey) return { ...l, quantity: rawValue };
        if (l.parent_key !== lineKey || l.line_kind !== 'PACKAGE_COMPONENT') return l;
        const childQty = parseNum(l.quantity) ?? 0;
        const ratio =
          prevRootQty > 0 && childQty > 0
            ? childQty / prevRootQty
            : returnPackageChildRatioRef.current[lineKey]?.[l.key];
        if (nextRootQty == null || ratio == null || ratio <= 0) return l;
        const nextChildQty = nextRootQty * ratio;
        return { ...l, quantity: formatDecimalInput(String(nextChildQty), 4) };
      }),
    );
  };

  const commitReturnLineQuantityBlur = (lineKey: string) => {
    const line = lines.find((l) => l.key === lineKey);
    if (!line) return;
    const raw = line.quantity ?? '';
    if (!isReturnOrderUi || !(line.source_invoice_line_id ?? '').trim()) {
      updateLine(lineKey, { quantity: formatDecimalInput(raw, 2) });
      return;
    }
    const cap = returnOrderLineQuantityCap(line);
    if (cap == null) {
      updateLine(lineKey, { quantity: formatDecimalInput(raw, 2) });
      return;
    }
    const q = parseNum(raw);
    if (q == null) {
      updateLine(lineKey, { quantity: formatDecimalInput(raw, 2) });
      return;
    }
    if (q > cap + 1e-9) {
      const capFormatted = formatDecimalInput(String(cap), 2);
      setSuccess('');
      setFormError(
        `Girilen miktar, kalan iade edilebilir miktarı (${cap.toLocaleString('tr-TR', {
          maximumFractionDigits: 4,
        })} adet) aştı. Miktar bu üst sınıra (fatura satırı / kalan tavan) indirildi.`,
      );
      updateLine(lineKey, { quantity: capFormatted });
      return;
    }
    updateLine(lineKey, { quantity: formatDecimalInput(raw, 3) });
  };

  const addLine = () => setLines((prev) => [...prev, emptyQuoteLine()]);
  const removeLine = (key: string) => {
    const target = lines.find((l) => l.key === key);
    if (target?.line_kind === 'PACKAGE_COMPONENT') return;
    const keysToDrop = new Set<string>([key]);
    for (const l of lines) {
      if (l.parent_key === key) keysToDrop.add(l.key);
    }
    setBomByLineKey((p) => {
      const n = { ...p };
      for (const k of keysToDrop) delete n[k];
      return n;
    });
    setLines((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((l) => !keysToDrop.has(l.key));
      return next.length === 0 ? prev : next;
    });
  };

  const toggleLineExpand = (key: string) => {
    const nextOpen = !expandedLineKeys[key];
    setExpandedLineKeys((p) => ({ ...p, [key]: nextOpen }));
    if (nextOpen) {
      const line = lines.find((l) => l.key === key);
      if (line?.material_id && line.line_kind !== 'PACKAGE_COMPONENT') void loadBomForLine(key, line.material_id);
    }
  };

  const openMaterialSearchHelp = (lineKey: string) => {
    materialShLineRef.current = lineKey;
    setMaterialShOpen(true);
  };

  const closeMaterialSearchHelp = () => {
    materialShLineRef.current = null;
    setMaterialShOpen(false);
  };

  const handleMaterialSearchHelpPick = (m: MaterialResponse) => {
    const key = materialShLineRef.current;
    if (!key) return;
    setMaterialSearchByLine((prev) => {
      const n = { ...prev };
      delete n[key];
      return n;
    });
    updateLine(key, { material_id: m.id });
    closeMaterialSearchHelp();
  };

  const customerRole = partnerDetail?.customer;
  const isReturnOrderScreen = initialNewReturn || isReturnOrderUi;

  const dis = formLocked || loadingRefs;
  const headerDis = dis || (isReturnOrderUi && canEditLoadedOrder) || (initialNewReturn && !loadedOrderId);
  const lineGridLocked = dis || (initialNewReturn && !loadedOrderId);
  const orderViewBannerItems = useMemo(() => {
    const items: { id: string; tone: 'info' | 'warning' | 'success' | 'error'; content: string }[] = [];
    if (formError) items.push({ id: 'formError', tone: 'error', content: formError });
    if (success) items.push({ id: 'success', tone: 'success', content: success });
    if (formLocked) {
      items.push({
        id: 'readonly',
        tone: 'info',
        content:
          loadedOrderId && orderEditableEligible
            ? 'Kayıtlı sipariş görüntüleniyor. Alt bardan "Değiştir" ile düzenlemeye geçebilirsiniz.'
            : loadedOrderId
              ? 'Kayıtlı sipariş görüntüleniyor; bu durumda satırlar salt okunur (faturalanan siparişler düzenlenemez).'
              : 'Salt okunur görünüm.',
      });
    }
    if (orderLoadError && orderLoadError !== formError) {
      items.push({ id: 'loadError', tone: 'error', content: orderLoadError });
    }
    return items;
  }, [formError, success, formLocked, loadedOrderId, orderEditableEligible, orderLoadError]);
  const filledLineCount = useMemo(
    () =>
      lines.filter(
        (l) => l.material_id?.trim() && l.unit_of_measure_id?.trim() && isWorkspaceLinePayloadRow(l),
      ).length,
    [lines],
  );
  const qtyFilledLineCount = useMemo(
    () => lines.filter((l) => isWorkspaceLinePayloadRow(l) && (parseNum(l.quantity) ?? 0) > 0).length,
    [lines],
  );
  /** Akış durumu kartı: sipariş satırlarından teslim/fatura ilerlemesi (paket üst kalemleri hariç). */
  const orderFlowProgress = useMemo(() => {
    let ordered = 0;
    let delivered = 0;
    let invoiced = 0;
    for (const l of lines) {
      if (!isWorkspaceLinePayloadRow(l) || l.line_kind === 'PACKAGE_ROOT' || !l.material_id?.trim()) continue;
      ordered += Math.max(parseNum(l.quantity) ?? 0, 0);
      delivered += Math.max(parseNum(l.delivered_quantity ?? '') ?? 0, 0);
      invoiced += Math.max(parseNum(l.invoiced_quantity ?? '') ?? 0, 0);
    }
    return {
      ordered,
      delivered,
      invoiced,
      deliveryPct: ordered > 0 ? Math.min(100, (delivered / ordered) * 100) : 0,
      invoicePct: ordered > 0 ? Math.min(100, (invoiced / ordered) * 100) : 0,
      hasFlow: delivered > 0 || invoiced > 0,
    };
  }, [lines]);
  /** İhtiyaç planı accordion'u açıldığında, kayıtlı sipariş için sunucudaki gerçek planı (BOM patlatılmış üretim/satınalma ihtiyaçları) lazy çeker. */
  useEffect(() => {
    if (!reqPlanOpen || !loadedOrderId) return;
    if (reqPlanDetail?.sales_order_id === loadedOrderId) return;
    let cancelled = false;
    setReqPlanLoading(true);
    setReqPlanError('');
    void getSalesRequirementPlan(loadedOrderId)
      .then((d) => {
        if (!cancelled) setReqPlanDetail(d);
      })
      .catch((e) => {
        if (cancelled) return;
        setReqPlanDetail(null);
        setReqPlanError(getAxiosErrorMessage(e));
      })
      .finally(() => {
        if (!cancelled) setReqPlanLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reqPlanOpen, loadedOrderId, reqPlanDetail?.sales_order_id]);
  const profitabilityRows = useMemo(
    () =>
      computeSalesProfitabilityRows(lines.filter((l) => isWorkspaceLinePayloadRow(l)), materialById, {
        documentCurrency: currency,
        documentRateToTry: effectiveRateToTry,
        rates: generalRatesByCurrency,
      }),
    [lines, materialById, currency, effectiveRateToTry, generalRatesByCurrency],
  );
  const profitabilityTotals = useMemo(() => sumProfitabilityTry(profitabilityRows), [profitabilityRows]);
  /** Alış fiyatının altında satılan (zarar) kalemler — kaydet uyarısı için. */
  const lossRows = useMemo(
    () => profitabilityRows.filter((r) => r.profitTry != null && r.profitTry < 0),
    [profitabilityRows],
  );

  const workspaceLineTreeRows = useMemo(() => workspaceLinesDisplayTree(lines), [lines]);
  const visibleWorkspaceLineRows = useMemo(
    () => visibleWorkspaceTreeRows(workspaceLineTreeRows, expandedLineKeys),
    [workspaceLineTreeRows, expandedLineKeys],
  );

  /** Paket olmayan satır malzemeleri için BOM varlığını tek seferlik tara (alt bileşen detay butonu görünürlüğü). Paketler `bundle_type` ile zaten senkron çözülür. */
  useEffect(() => {
    const probeIds = Array.from(
      new Set(
        lines
          .filter((l) => l.line_kind !== 'PACKAGE_COMPONENT' && (l.material_id ?? '').trim())
          .map((l) => (l.material_id as string).trim()),
      ),
    ).filter((id) => !(id in materialBomPresence) && !materialById.get(id)?.bundle_type);
    if (!probeIds.length) return;
    let cancelled = false;
    void (async () => {
      // [presence, hasActiveBom]
      const resolved: Array<[string, boolean, boolean]> = [];
      for (const id of probeIds) {
        try {
          const boms = await listBomsByMaterial(id);
          const hasActive = boms.some((b) => (b.status || '').toUpperCase() === 'ACTIVE' && b.is_active);
          resolved.push([id, boms.length > 0, hasActive]);
        } catch {
          resolved.push([id, false, false]);
        }
      }
      if (cancelled) return;
      setMaterialBomPresence((prev) => {
        const next = { ...prev };
        for (const [k, v] of resolved) next[k] = v;
        return next;
      });
      setMaterialActiveBom((prev) => {
        const next = { ...prev };
        for (const [k, , active] of resolved) next[k] = active;
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [lines, materialById, materialBomPresence]);

  /** Üretim tipli olup aktif BOM'u OLMAYAN (kesin biliniyorsa) satır malzemeleri — sipariş yaratma uyarısı için. */
  const inactiveBomProductionNames = useMemo(() => {
    const names: string[] = [];
    const seen = new Set<string>();
    for (const l of lines) {
      if (l.line_kind === 'PACKAGE_COMPONENT') continue;
      const mid = (l.material_id ?? '').trim();
      if (!mid || seen.has(mid)) continue;
      const mat = materialById.get(mid);
      if (!mat || (mat.procurement_type ?? '') !== 'production') continue;
      // Yalnızca kesin olarak "aktif BOM yok" bilindiğinde uyar (henüz taranmadıysa uyarma).
      if (materialActiveBom[mid] !== false) continue;
      seen.add(mid);
      names.push(mat.material_number || mat.name || mid);
    }
    return names;
  }, [lines, materialById, materialActiveBom]);

  const handlePrintOrder = useCallback(() => {
    if (filledLineCount === 0) {
      setFormError('Yazdırmak için en az bir geçerli satır girin.');
      setSuccess('');
      return;
    }
    setFormError('');
    window.print();
  }, [filledLineCount]);

  const handleReturnSourceInvoicePicked = useCallback(
    async (inv: SalesInvoiceListItem) => {
      setFormError('');
      setSuccess('');
      setReturnDraftBusy(true);
      try {
        const ord = await createReturnOrderDraft({ source_invoice_id: inv.id });
        router.replace(`/dashboard/sales/siparis?id=${encodeURIComponent(ord.id)}&editing=1`);
      } catch (e) {
        setFormError(getAxiosErrorMessage(e));
        setSuccess('');
      } finally {
        setReturnDraftBusy(false);
      }
    },
    [router],
  );

  const orderFlowLinksRow = useMemo(() => {
    const rt = returnToCurrentSiparis;

    const quoteStep: SalesFlowNavMode = linkedQuoteRecordNav
      ? {
          kind: 'href',
          state: 'created',
          href: `/dashboard/sales/teklif?id=${encodeURIComponent(linkedQuoteRecordNav.id)}&mode=view&returnTo=${encodeURIComponent(rt)}`,
        }
      : { kind: 'disabled', title: 'Bu siparişe bağlı yerel teklif kaydı yok' };

    const orderStep: SalesFlowNavMode = loadedOrderId
      ? { kind: 'current' }
      : { kind: 'disabled', title: 'Sipariş kaydı henüz yok' };

    let deliveryStep: SalesFlowNavMode;
    if (!loadedOrderId) {
      deliveryStep = { kind: 'disabled', title: 'Önce siparişi kaydedin' };
    } else if (teslimatPolicyHookEligible && logisticsNavEligible) {
      const deliveryCreated = Boolean(orderFlowFirstDeliveryId) || (orderFlowRow?.posted_delivery_count ?? 0) > 0;
      deliveryStep = {
        kind: 'href',
        state: deliveryCreated ? 'created' : 'next',
        href:
          orderFlowFirstDeliveryId
            ? `/dashboard/sales/teslimat?orderId=${encodeURIComponent(loadedOrderId)}&deliveryId=${encodeURIComponent(orderFlowFirstDeliveryId)}${(orderFlowRow?.posted_delivery_count ?? 0) > 0 ? `&mode=view` : ''}&returnTo=${encodeURIComponent(rt)}`
            : `/dashboard/sales/teslimat?orderId=${encodeURIComponent(loadedOrderId)}&returnTo=${encodeURIComponent(rt)}`,
        label: (orderFlowRow?.posted_delivery_count ?? 0) > 0 ? 'Teslimat (görüntüle)' : 'Teslimat',
      };
    } else if (teslimatPolicyHookEligible && !logisticsNavEligible) {
      deliveryStep = { kind: 'disabled', title: 'Önce siparişi onaylayın (teslimat için)' };
    } else {
      deliveryStep = {
        kind: 'disabled',
        title: 'Bu sipariş için teslimat politikası uygun değil veya sipariş iptal',
      };
    }

    const directInvoiceNavEligible =
      resolvedOrderDeliveryPolicy === 'NOT_USED' &&
      !hasPostedInvoice &&
      orderStatus !== 'CANCELLED' &&
      (loadedOrderHeader?.order_kind ?? 'NORMAL').toUpperCase() !== 'RETURN';

    let invoiceStep: SalesFlowNavMode;
    if (!loadedOrderId || orderStatus === 'CANCELLED') {
      invoiceStep = { kind: 'disabled', title: 'Geçerli sipariş yok' };
    } else if (orderFlowRow?.latest_posted_invoice_id) {
      invoiceStep = {
        kind: 'href',
        state: 'created',
        href: `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(orderFlowRow.latest_posted_invoice_id)}&returnTo=${encodeURIComponent(rt)}`,
      };
    } else if (
      loadedOrderHeader?.order_kind?.toUpperCase() === 'RETURN' &&
      resolvedOrderDeliveryPolicy === 'NOT_USED' &&
      !hasPostedInvoice &&
      orderStatus !== 'CANCELLED'
    ) {
      invoiceStep = {
        kind: 'href',
        state: 'next',
        label: 'İade faturası',
        href: `/dashboard/sales/fatura?orderId=${encodeURIComponent(loadedOrderId)}&creditFlow=1&entry=credit${
            loadedOrderHeader.source_invoice_id
              ? `&sourceInvoiceId=${encodeURIComponent(loadedOrderHeader.source_invoice_id)}`
              : ''
          }&returnTo=${encodeURIComponent(rt)}`,
      };
    } else if (directInvoiceNavEligible && logisticsNavEligible) {
      invoiceStep = {
        kind: 'href',
        state: 'next',
        href: `/dashboard/sales/fatura?orderId=${encodeURIComponent(loadedOrderId)}&returnTo=${encodeURIComponent(rt)}`,
      };
    } else if (directInvoiceNavEligible && !logisticsNavEligible) {
      invoiceStep = { kind: 'disabled', title: 'Önce siparişi onaylayın (faturalama için)' };
    } else {
      invoiceStep = {
        kind: 'disabled',
        title: 'İrsaliye akışında önce teslimatı tamamlayın veya fatura için uygun durum değil',
      };
    }

    // Satış iadesi yalnızca fatura ekranında ve fatura numarası dolu iken seçilebilir.
    const creditStep: SalesFlowNavMode = {
      kind: 'disabled',
      label: 'Satış iadesi',
      title: 'Satış iadesi yalnızca fatura ekranından, kayıtlı (numaralı) fatura üzerinden açılır',
    };

    return (
      <SalesFlowLinks
        quote={quoteStep}
        order={orderStep}
        delivery={deliveryStep}
        invoice={invoiceStep}
        credit={creditStep}
        trailingSlot={orderFlowResolving ? <Loader2 className="h-4 w-4 animate-spin text-text-muted" aria-hidden /> : null}
      />
    );
  }, [
    returnToCurrentSiparis,
    linkedQuoteRecordNav,
    loadedOrderId,
    teslimatPolicyHookEligible,
    logisticsNavEligible,
    orderFlowFirstDeliveryId,
    orderFlowRow?.posted_delivery_count,
    orderFlowRow?.latest_posted_invoice_id,
    orderStatus,
    resolvedOrderDeliveryPolicy,
    hasPostedInvoice,
    loadedOrderHeader?.order_kind,
    loadedOrderHeader?.source_invoice_id,
    orderFlowResolving,
  ]);

  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        // Enter ile istemsiz form submit/reload engellenir; textarea hariç.
        const t = e.target as HTMLElement;
        if (e.key === 'Enter' && t.tagName !== 'TEXTAREA') e.preventDefault();
      }}
      className="flex h-full min-h-0 flex-col text-[13px] leading-normal text-text-body"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 sm:px-4 lg:px-5">
      <WorkspaceTopbar
        eyebrow={isReturnOrderScreen ? 'SATIŞ / İADE SİPARİŞİ' : 'SATIŞ / SİPARİŞ'}
        title={isReturnOrderScreen ? 'İade siparişi' : 'Satış siparişi'}
        subtitle={
          isReturnOrderScreen
            ? 'Kaynak fatura seçimiyle iade siparişi taslağı oluşturulur; miktar ve kalan iade tavanı takip edilir.'
            : 'Müşteri, teslim tarihi, satırlar ve toplamlar. Belge akışı üst şeritte; taslak siparişler bu ekranda güncellenebilir.'
        }
        backHref="/dashboard/sales/siparis-listesi"
        backLabel="Sipariş listesine dön"
        statusPills={
          <>
            <StatusPill label={ORDER_STATUS_LABELS[orderStatus] ?? orderStatus} tone={orderStatusTone(orderStatus)} />
            <StatusPill label={currency.toUpperCase()} tone="info" />
            {documentNo ? <StatusPill label={`Belge: ${documentNo}`} /> : null}
          </>
        }
        flowLinks={orderFlowLinksRow}
        utilityActions={
          loadedOrderId ? (
            <>
              <Link
                href={`/dashboard/sales/siparis?id=${encodeURIComponent(loadedOrderId)}&mode=view`}
                title="Görüntüle"
                aria-label="Görüntüle"
                className={cn(
                  'grid h-8 w-8 place-items-center rounded-lg border transition',
                  formLocked
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border bg-white text-text-muted hover:bg-primary-soft hover:text-primary',
                )}
              >
                <Eye className="h-4 w-4" />
              </Link>
              {orderEditableEligible ? (
                <Link
                  href={`/dashboard/sales/siparis?id=${encodeURIComponent(loadedOrderId)}&editing=1`}
                  title="Değiştir"
                  aria-label="Değiştir"
                  className={cn(
                    'grid h-8 w-8 place-items-center rounded-lg border transition',
                    !formLocked
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border bg-white text-text-muted hover:bg-primary-soft hover:text-primary',
                  )}
                >
                  <Pencil className="h-4 w-4" />
                </Link>
              ) : null}
              {(loadedOrderHeader?.order_kind ?? 'NORMAL').toUpperCase() !== 'RETURN' ? (
                <button
                  type="button"
                  onClick={() => setRequirementPlanPopupOrderId(loadedOrderId)}
                  className="inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-primary shadow-sm hover:bg-primary-soft/70"
                >
                  <ClipboardList className="h-3.5 w-3.5" aria-hidden />
                  İhtiyaç planlaması
                </button>
              ) : null}
            </>
          ) : undefined
        }
        className="mb-4"
      />
      {loadedOrderId && loadedOrderHeader?.order_kind?.toUpperCase() === 'RETURN' && loadedOrderHeader.source_invoice_id ? (
        <div className="mb-4 rounded-xl border border-teal-200 bg-teal-50/80 px-4 py-3 text-xs text-teal-950">
          <span className="font-semibold">İade siparişi.</span> Teslimat politikasına göre irsaliye veya doğrudan iade faturası
          adımlarını izleyin; standart satış faturası kesilemez.
          <Link
            href={`/dashboard/sales/fatura?orderId=${encodeURIComponent(loadedOrderId)}&creditFlow=1&entry=credit&sourceInvoiceId=${encodeURIComponent(loadedOrderHeader.source_invoice_id)}&returnTo=${encodeURIComponent(returnToCurrentSiparis)}`}
            className="ml-2 font-semibold text-primary underline"
          >
            Kaynak fatura / iade
          </Link>
        </div>
      ) : null}
      <SalesViewBannerStack items={orderViewBannerItems} className="mb-4" />

      {loadedOrderId && orderStatus === 'CONFIRMED' && (loadedOrderHeader?.order_kind ?? 'NORMAL').toUpperCase() !== 'RETURN' ? (
        <SalesOrderProductionPanel salesOrderId={loadedOrderId} orderKind={loadedOrderHeader?.order_kind} />
      ) : null}

      {(linkedQuoteSource || persistedQuoteRef) ? (
        <div className="mb-4 rounded-xl border border-primary/20 bg-primary-soft/40 p-4 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <span className={qLabel}>Kaynak teklif</span>
              <p className="mt-1 text-sm text-text-heading">
                {linkedQuoteSource
                  ? `${linkedQuoteSource.snapshot.document_no?.trim() || linkedQuoteSource.quote_no || '—'} — ${linkedQuoteSource.name}`
                  : persistedQuoteRef
                    ? `${persistedQuoteRef}${persistedQuoteDate ? ` (${persistedQuoteDate})` : ''}`
                    : '—'}
              </p>
              {linkedQuoteSource && quoteValidUntilShadow ? (
                <p className="mt-1 text-[11px] text-text-muted">Geçerlilik: {quoteValidUntilShadow}</p>
              ) : null}
            </div>
            {!formLocked && linkedQuoteSource ? (
              <Button type="button" variant="ghost" size="sm" onClick={() => { setLinkedQuoteSource(null); setQuoteValidUntilShadow(''); }}>
                Teklifi kaldır
              </Button>
            ) : null}
          </div>
        </div>
      ) : null}

      {!formLocked && stockHints.length > 0 ? (
        <div className="mb-4 rounded-xl border border-amber-200 bg-amber-50/90 px-4 py-3 text-xs text-amber-950">
          <p className="font-semibold">Stok bilgisi (seçili depo)</p>
          <ul className="mt-2 list-inside list-disc space-y-1">
            {stockHints.map((h, i) => (
              <li key={i} className={h.level === 'short' ? 'font-medium' : ''}>
                {h.msg}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="mb-4 flex flex-col gap-4 rounded-xl border border-border bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 max-w-md flex-1">
          <span className={qLabel}>Belge no</span>
          <div className="flex flex-wrap items-center gap-2">
            <input
              className={`${qField} flex-1`}
              value={documentNo}
              disabled
              readOnly
              placeholder="Kaydetmede otomatik atanır"
              aria-label="Belge numarası"
            />
            {!loadedOrderId ? (
              initialNewReturn ? (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setReturnInvoiceSearchOpen(true)}
                  disabled={dis || returnDraftBusy}
                >
                  {returnDraftBusy ? (
                    <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />
                  ) : (
                    <Search className="mr-1 h-4 w-4" aria-hidden />
                  )}
                  Sipariş seç (F4)
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => setQuoteSearchOpen(true)}
                  disabled={dis}
                >
                  <Search className="mr-1 h-4 w-4" aria-hidden />
                  Teklif seç (F4)
                </Button>
              )
            ) : null}
          </div>
          <p className="mt-1 text-[11px] text-text-muted">
            Kayıtta 8 haneli sipariş numarası üretilir (<code>2xxxxxxx</code>).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill label={ORDER_STATUS_LABELS[orderStatus] ?? orderStatus} tone={orderStatusTone(orderStatus)} />
          <StatusPill label={currency.toUpperCase()} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="min-w-0 space-y-4">
          <div className={qCard}>
            <div className={qCardHead}>
              <span className={qCardHeadTitle}>Müşteri &amp; sipariş bilgileri</span>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 p-[18px] lg:grid-cols-4">
              <div className="flex flex-col gap-1 lg:col-span-4">
                <span className={qLabel}>Dahili başlık (isteğe bağlı, notlara eklenir)</span>
                <input
                  type="text"
                  className={`${qField} font-medium`}
                  value={orderTitle}
                  onChange={(e) => setOrderTitle(e.target.value)}
                  placeholder="Örn. Proje adı — dahili"
                  disabled={headerDis}
                />
              </div>
              <div className="rounded-xl border-2 border-primary/40 bg-primary-soft/40 p-3 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-primary">İrsaliye politikası *</span>
                  {!deliveryPolicy ? (
                    <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Seçim bekleniyor</span>
                  ) : null}
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <button
                    ref={deliveryPolicyRef}
                    type="button"
                    onClick={() => setDeliveryPolicy('REQUIRED')}
                    disabled={headerDis}
                    className={cn(
                      'rounded-lg border px-3 py-2 text-left text-xs font-semibold transition',
                      deliveryPolicy === 'REQUIRED'
                        ? 'border-primary bg-primary-soft text-primary shadow-md ring-2 ring-primary/30'
                        : 'border-border bg-white text-text-body hover:border-primary/40',
                    )}
                  >
                    İrsaliye ile sevkiyat
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeliveryPolicy('NOT_USED')}
                    disabled={headerDis}
                    className={cn(
                      'rounded-lg border px-3 py-2 text-left text-xs font-semibold transition',
                      deliveryPolicy === 'NOT_USED'
                        ? 'border-primary bg-primary-soft text-primary shadow-md ring-2 ring-primary/30'
                        : 'border-border bg-white text-text-body hover:border-primary/40',
                    )}
                  >
                    Doğrudan faturada stok çıkışı
                  </button>
                </div>
              </div>
              <div className="contents">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Şube *</span>
                  <select
                    ref={branchSelectRef}
                    className={qField}
                    value={branchId}
                    onChange={(e) => {
                      setBranchId(e.target.value);
                      setWarehouseId('');
                    }}
                    disabled={headerDis}
                    required
                  >
                    <option value="">Şube seçin</option>
                    {branches.filter((b) => b.is_active).map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} — {b.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Sevkiyat deposu *</span>
                  <select
                    ref={warehouseSelectRef}
                    className={qField}
                    value={warehouseId}
                    onChange={(e) => setWarehouseId(e.target.value)}
                    disabled={headerDis}
                    required
                  >
                    <option value="">Depo seçin</option>
                    {warehousesForBranch.map((w) => (
                      <option key={w.id} value={w.id}>
                        {w.code} — {w.name}
                      </option>
                    ))}
                  </select>
                  {branchId && warehousesForBranch.length === 0 ? (
                    <p className="text-[11px] text-amber-800">Bu şubeye bağlı depo bulunamadı.</p>
                  ) : null}
                </div>
              </div>
              <div className="contents">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Sipariş tarihi</span>
                  <input
                    className={qField}
                    type="date"
                    value={orderDate}
                    onChange={(e) => {
                      setOrderDate(e.target.value);
                      if (!loadedOrderId) {
                        setDueDateManual(false);
                      }
                    }}
                    disabled={headerDis}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Termin *</span>
                  <input
                    ref={dueDateRef}
                    className={qField}
                    type="date"
                    value={dueDate}
                    onChange={(e) => {
                      setDueDate(e.target.value);
                      setDueDateManual(true);
                    }}
                    disabled={headerDis}
                  />
                  {customerRole?.sales_term_days != null ? (
                    <p className="text-[11px] text-text-muted">
                      Cari kartı satış vadesi: {customerRole.sales_term_days} gün (sipariş tarihine eklenir).
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-col gap-1 lg:col-span-2">
                <span className={qLabel}>Referans</span>
                <input className={qField} value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} disabled={headerDis} />
              </div>
              <div className="grid gap-4 lg:col-span-4 lg:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Müşteri *</span>
                  <div className="relative flex gap-2" ref={partnerComboWrapRef}>
                    <div className="relative min-w-0 flex-1">
                      <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                      <input
                        ref={partnerComboInputRef}
                        type="search"
                        className={qField}
                        value={partnerMenuOpen ? partnerQuery : selectedPartnerSummary}
                        onFocus={() => {
                          if (headerDis) return;
                          setPartnerMenuOpen(true);
                        }}
                        onChange={(e) => {
                          setPartnerMenuOpen(true);
                          setPartnerQuery(e.target.value);
                        }}
                        placeholder="Cari ara (kod, arama adı, ünvan, VKN)… (SH)"
                        disabled={headerDis}
                        autoComplete="off"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={headerDis}
                      onClick={() => {
                        setPartnerAdvPickOpen(true);
                      }}
                      className={cn(
                        'inline-flex shrink-0 items-center justify-center rounded-lg border border-border bg-white px-3 py-2 text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50',
                      )}
                      aria-label="Gelişmiş müşteri arama"
                      title="Gelişmiş arama: VKN, ünvan, arama adı, şube, sıralama (cari fiş ile aynı)"
                    >
                      <Search className="h-4 w-4" aria-hidden />
                    </button>
                    {partnerMenuOpen ? (
                      <div
                        className="absolute left-0 top-full z-30 mt-1 w-full min-w-[280px] overflow-hidden rounded-lg border border-border bg-white text-xs shadow-lg max-sm:max-w-none sm:min-w-[520px]"
                        role="listbox"
                        onMouseDown={(e) => e.preventDefault()}
                      >
                        <div className="max-h-56 overflow-auto">
                          <PartnerQuickPickTable
                            rows={partnerPickList}
                            branches={branches}
                            activeId={partnerId}
                            emptyMessage={
                              partnerQuery.trim()
                                ? 'Kriterlere uygun müşteri yok.'
                                : 'Kayıtlı müşteri bulunamadı.'
                            }
                            showCapHint={false}
                            onPick={(p) => {
                              setPartnerId(p.id);
                              setDueDateManual(false);
                              setAddressDetailText('');
                              setAddressSelectionIndex('');
                              setPartnerMenuOpen(false);
                              setPartnerQuery(`${p.code} ${cariPartnerQuerySuffix(p)}`.trim());
                              partnerComboInputRef.current?.blur();
                            }}
                          />
                        </div>
                        {partnerPickHasMore ? (
                          <div className="border-t border-border px-2 py-2 text-center">
                            <button
                              type="button"
                              className="text-[11px] font-semibold text-primary underline-offset-2 hover:underline"
                              onClick={() =>
                                setPartnerQuickVisibleCount((n) => n + PARTNER_QUICK_EXPAND_STEP)
                              }
                            >
                              Listeyi genişlet ({partnerPickList.length} / {partnerMatchedAll.length})
                            </button>
                          </div>
                        ) : partnerMatchedAll.length > 0 ? (
                          <p className="border-t border-border px-3 py-2 text-[10px] text-text-muted">
                            {partnerMatchedAll.length === customers.length
                              ? 'Tüm müşteriler listelendi.'
                              : `${partnerMatchedAll.length} müşteri listelendi.`}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                  {partnerId && !headerDis ? (
                    <button
                      type="button"
                      className="mt-1 w-fit text-[11px] text-primary underline-offset-2 hover:underline"
                      onClick={() => {
                        setPartnerId('');
                        setPartnerMenuOpen(false);
                        setDueDateManual(false);
                        setPartnerQuery('');
                        setAddressDetailText('');
                        setAddressSelectionIndex('');
                      }}
                    >
                      Müşteri seçimini temizle
                    </button>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Kayıtlı adres seç</span>
                  {partnerDetail && addressOptions.length > 0 ? (
                    <select
                      className={qField}
                      value={addressSelectionIndex}
                      onChange={(e) => onAddressSelectChange(e.target.value)}
                      disabled={headerDis}
                    >
                      {addressOptions.map((o) => (
                        <option key={o.key} value={o.key}>
                          {o.label}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <p className="text-[11px] text-[#888]">Önce müşteri seçin; adres yoksa aşağıya yazın.</p>
                  )}
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Adres detayı</span>
                  <textarea
                    className={`${qField} h-auto min-h-[110px] resize-y leading-relaxed`}
                    value={addressDetailText}
                    onChange={(e) => setAddressDetailText(e.target.value)}
                    placeholder="Seçilen adres veya serbest metin."
                    disabled={headerDis}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Genel notlar</span>
                  <textarea
                    className={`${qField} h-auto min-h-[110px] resize-y leading-relaxed`}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    disabled={headerDis}
                  />
                </div>
              </div>
              <div className="contents">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Para birimi</span>
                  <select
                    className={qField}
                    value={currency}
                    onChange={(e) => {
                      setCurrency(e.target.value);
                      setManualExchangeRate(false);
                    }}
                    disabled={headerDis}
                  >
                    {CURRENCY_OPTIONS.map((cur) => (
                      <option key={cur} value={cur}>
                        {cur}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className={qLabel}>1 birim = ? TRY</span>
                    {selectedCurrencyCode !== 'TRY' && selectedCurrencyCode !== 'TL' ? (
                      <label className="inline-flex items-center gap-1 text-[11px] text-text-muted">
                        <input
                          type="checkbox"
                          checked={manualExchangeRate}
                          onChange={(e) => setManualExchangeRate(e.target.checked)}
                          disabled={headerDis}
                        />
                        Elle değiştir
                      </label>
                    ) : null}
                  </div>
                  <input
                    ref={exchangeRateRef}
                    className={qField}
                    value={exchangeRateToTry}
                    onChange={(e) => setExchangeRateToTry(sanitizeDecimalInput(e.target.value))}
                    onBlur={() => setExchangeRateToTry((prev) => formatDecimalInput(prev, 6, 2))}
                    placeholder={currency.toUpperCase() === 'TRY' ? 'TRY için gerekmez' : 'Örn. 34,25'}
                    disabled={
                      headerDis ||
                      selectedCurrencyCode === 'TRY' ||
                      selectedCurrencyCode === 'TL' ||
                      (!manualExchangeRate && canAutoUseGeneralRate)
                    }
                    inputMode="decimal"
                  />
                </div>
              </div>
              <div className="contents">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Başlık iskontosu</span>
                  <select
                    className={qField}
                    value={headerDiscountType}
                    onChange={(e) => {
                      setHeaderDiscountType(e.target.value as 'none' | 'percent' | 'amount');
                      setHeaderDiscountValue('');
                    }}
                    disabled={headerDis}
                  >
                    <option value="none">Yok</option>
                    <option value="percent">Yüzde (%)</option>
                    <option value="amount">Tutar</option>
                  </select>
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>İskonto değeri</span>
                  <input
                    className={qField}
                    value={headerDiscountValue}
                    onChange={(e) => setHeaderDiscountValue(sanitizeDecimalInput(e.target.value))}
                    onBlur={() =>
                      setHeaderDiscountValue((prev) =>
                        headerDiscountType === 'percent' ? formatPercentInput(prev) : formatAmountInput(prev),
                      )
                    }
                    placeholder={headerDiscountType === 'percent' ? 'Örn. 5' : 'Örn. 500'}
                    disabled={headerDis}
                    inputMode="decimal"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className={qLabel}>Özel durum</span>
                <select
                  className={qField}
                  value={specialCaseCode}
                  onChange={(e) => setSpecialCaseCode(e.target.value)}
                  disabled={headerDis}
                >
                  <option value="NONE">Yok</option>
                  <option value="URGENT">Acil</option>
                  <option value="SAMPLE">Numune</option>
                  <option value="PROMOTION">Kampanya</option>
                  <option value="RETURN_RELATED">İade bağlantılı</option>
                </select>
              </div>
              <div className="flex flex-col gap-1 lg:col-span-3">
                <span className={qLabel}>Özel durum notu</span>
                <input
                  className={qField}
                  value={specialCaseNote}
                  onChange={(e) => setSpecialCaseNote(e.target.value)}
                  disabled={headerDis}
                  placeholder="Örn. müşteri öncelikli sevk"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-4 lg:sticky lg:top-4">
          {partnerDetail ? (
            <PartnerInsightCard
              partnerDetail={partnerDetail}
              customerRole={customerRole}
              voucherBalance={voucherBalance}
              balanceLoading={balanceLoading}
            />
          ) : null}
          <div className={qCard}>
            <div className={qCardHead}>
              <span className={qCardHeadTitle}>Toplam</span>
            </div>
            <div className="space-y-0 p-4">
              <div className="flex items-center justify-between border-b border-[#f0f0f0] py-2 text-[12px]">
                <span className="text-[#666]">Kalem sayısı</span>
                <span className="font-semibold tabular-nums text-[#333]">{filledLineCount}</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#f0f0f0] py-2 text-[12px]">
                <span className="text-[#666]">Ara toplam (hariç)</span>
                <span className="font-semibold tabular-nums text-[#333]">{formatMoneyTr(totalsInput.subtotalEx, currency)}</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#f0f0f0] py-2 text-[12px]">
                <span className="text-[#666]">Satır isk.</span>
                <span className="tabular-nums text-[#333]">−{formatMoneyTr(totalsInput.lineLevelDiscountEx, currency)}</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#f0f0f0] py-2 text-[12px]">
                <span className="text-[#666]">Başlık isk.</span>
                <span className="tabular-nums text-[#333]">−{formatMoneyTr(totalsInput.headerDiscountEx, currency)}</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#f0f0f0] py-2 text-[12px]">
                <span className="text-[#666]">Net (hariç)</span>
                <span className="font-semibold tabular-nums text-[#333]">{formatMoneyTr(totalsInput.netExAfterHeader, currency)}</span>
              </div>
              <div className="flex items-center justify-between border-b border-[#f0f0f0] py-2 text-[12px]">
                <span className="text-[#666]">ÖTV</span>
                <span className="tabular-nums text-[#333]">{formatMoneyTr(totalsInput.otvTotal, currency)}</span>
              </div>
              {(vatBreakdown.vatByRate.length > 0
                ? vatBreakdown.vatByRate
                : [{ ratePercent: 0, baseEx: 0, amount: totalsInput.vatTotal }]
              ).map((r) => (
                <div
                  key={`kdv-${r.ratePercent}`}
                  className="flex items-center justify-between border-b border-[#f0f0f0] py-2 text-[12px]"
                >
                  <span className="text-[#666]">
                    {vatBreakdown.vatByRate.length > 0 ? `KDV %${r.ratePercent}` : 'KDV'}
                  </span>
                  <span className="tabular-nums text-[#333]">{formatMoneyTr(r.amount, currency)}</span>
                </div>
              ))}
              {totalsInput.withheldTotal > 0 ? (
                <div className="flex items-center justify-between border-b border-[#f0f0f0] py-2 text-[12px]">
                  <span className="text-[#666]">Tevkifat</span>
                  <span className="tabular-nums text-[#333]">−{formatMoneyTr(totalsInput.withheldTotal, currency)}</span>
                </div>
              ) : null}
              <div className="mt-3 rounded-[10px] border border-primary/25 bg-primary-soft px-3 py-2.5">
                <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-primary">
                  {totalsInput.withheldTotal > 0 ? 'Ödenecek tutar' : 'Genel toplam'}
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-1">
                  <span className="text-xl font-bold tabular-nums text-primary-strong">
                    {formatMoneyTr(totalsInput.withheldTotal > 0 ? totalsInput.payable : totalsInput.grandIncVat, currency)}
                  </span>
                  <span className="text-[12px] font-semibold text-primary">{currency.toUpperCase()}</span>
                </div>
                {totalsInput.withheldTotal > 0 ? (
                  <div className="mt-0.5 text-[10px] text-primary/70">
                    KDV dahil {formatMoneyTr(totalsInput.grandIncVat, currency)}
                  </div>
                ) : null}
              </div>
              {tryEquivalent != null ? (
                <p className="mt-3 text-[11px] text-[#666]">
                  Yaklaşık TRY: <span className="font-semibold tabular-nums text-primary">{formatMoneyTr(tryEquivalent, 'TRY')}</span>
                </p>
              ) : null}
              <div className="mt-3 rounded-lg border border-[#ecebfa] bg-[#faf9ff] px-2.5 py-2">
                <p className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#6b67b8]">Kur bazlı toplam</p>
                <div className="mt-1.5 space-y-1.5">
                  {totalsByCurrency.map((row) => (
                    <div key={row.currency} className="flex items-center justify-between text-[11px]">
                      <span className="text-[#666]">{row.currency}</span>
                      <span className="font-semibold tabular-nums text-[#333]">
                        {row.amount == null ? '—' : formatMoneyTr(row.amount, row.currency)}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          </div>
          {orderFlowProgress.hasFlow ? (
            <div className={qCard}>
              <div className={qCardHead}>
                <span className={qCardHeadTitle}>Akış durumu</span>
              </div>
              <div className="space-y-3 p-4">
                <div>
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-[#666]">Teslimat ilerleme</span>
                    <span className="font-semibold tabular-nums text-[#333]">%{orderFlowProgress.deliveryPct.toFixed(0)}</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-emerald-500" style={{ width: `${orderFlowProgress.deliveryPct}%` }} />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between text-[12px]">
                    <span className="text-[#666]">Fatura ilerleme</span>
                    <span className="font-semibold tabular-nums text-[#333]">%{orderFlowProgress.invoicePct.toFixed(0)}</span>
                  </div>
                  <div className="mt-1 h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                    <div className="h-full rounded-full bg-sky-500" style={{ width: `${orderFlowProgress.invoicePct}%` }} />
                  </div>
                </div>
                <div className="flex items-center justify-between border-t border-[#f0f0f0] pt-2 text-[12px]">
                  <span className="text-[#666]">Teslim edilen</span>
                  <span className="font-semibold tabular-nums text-[#333]">
                    {orderFlowProgress.delivered.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} /{' '}
                    {orderFlowProgress.ordered.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} birim
                  </span>
                </div>
                <div className="flex items-center justify-between text-[12px]">
                  <span className="text-[#666]">Faturalanan</span>
                  <span className="font-semibold tabular-nums text-[#333]">
                    {orderFlowProgress.invoiced.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} /{' '}
                    {orderFlowProgress.ordered.toLocaleString('tr-TR', { maximumFractionDigits: 2 })} birim
                  </span>
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </div>

      <div ref={linesSectionRef} className="mt-4 overflow-hidden rounded-[14px] border border-border bg-white shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap items-center gap-3 border-b border-border-soft bg-slate-50/50 px-[18px] py-3">
          <span className="text-[13.5px] font-semibold text-text-heading">Sipariş kalemleri</span>
          <span className="flex-1" />
          {!formLocked && !(initialNewReturn && !loadedOrderId) ? (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-primary/25 bg-transparent px-3 py-1.5 text-[11px] font-bold text-primary transition-colors hover:border-solid hover:bg-primary-soft"
              onClick={addLine}
            >
              <Plus className="h-3.5 w-3.5" />
              Kalem ekle
            </button>
          ) : null}
        </div>
        <div className="mx-4 mt-3 rounded-lg border border-primary/25 bg-primary-soft/40 px-3 py-2 text-[11px] text-primary">
          <p>
            Malzeme: <strong>SH</strong> ile listeden seçin veya kod/ad yazarak eşleştirin; <strong>›</strong> ile satır detayı açılır. Paket / BOM için
            tabloda yalnız üst ana malzeme görünür; alt bileşenler detay çubuğu ile birlikte aynı düğmeden genişler.
          </p>
        </div>
        <div className="overflow-x-auto p-2 pb-0">
          <table
            className={cn(
              'w-full border-collapse text-xs',
              isReturnOrderUi ? 'min-w-[1180px]' : 'min-w-[980px]',
              formLocked && SALES_VIEW_TABLE_CLASS,
            )}
          >
            <thead className="bg-slate-50">
              <tr>
                <th className="w-8 border-b-2 border-slate-200 px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">#</th>
                <th className="border-b-2 border-slate-200 px-2 py-2 text-left text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Malzeme</th>
                {isReturnOrderUi ? (
                  <>
                    <th className="border-b-2 border-slate-200 px-2 py-2 text-left text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Kaynak</th>
                    <th className="border-b-2 border-slate-200 px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Ftr</th>
                    <th className="border-b-2 border-slate-200 px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">İade</th>
                    <th className="border-b-2 border-slate-200 px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Kalan</th>
                  </>
                ) : null}
                <th className="border-b-2 border-slate-200 px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Miktar</th>
                <th className="border-b-2 border-slate-200 px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Birim</th>
                <th className="border-b-2 border-slate-200 px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Birim fiyat</th>
                <th className="border-b-2 border-slate-200 px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">İskonto</th>
                <th className="border-b-2 border-slate-200 px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">KDV</th>
                <th className="border-b-2 border-slate-200 px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Satır toplam</th>
                <th className="w-10 border-b-2 border-slate-200 px-0 py-2" />
              </tr>
            </thead>
            <tbody>
              {visibleWorkspaceLineRows.map(({ line, depth: rowDepth, isPackageRoot: rowPkgRoot, packageChildCount: pkgChildN }, idx) => {
                const mat = line.material_id ? materialById.get(line.material_id) : undefined;
                const open = expandedLineKeys[line.key];
                const qty = parseNum(line.quantity) ?? 0;
                let unitEx = parseNum(line.unit_price);
                if (unitEx == null && mat) {
                  const sp = parseFloat(mat.sales_price);
                  unitEx = Number.isFinite(sp) ? sp : 0;
                }
                unitEx = unitEx ?? 0;
                let vatP = parseNum(line.vat_rate);
                if (vatP == null && mat) {
                  const v = parseFloat(mat.sales_vat_rate ?? mat.vat_rate);
                  vatP = Number.isFinite(v) ? v : 0;
                }
                vatP = vatP ?? 0;
                let otvP = parseNum(line.otv_rate);
                if (otvP == null && mat) {
                  const o = parseFloat(String(mat.special_consumption_tax_rate ?? '0'));
                  otvP = Number.isFinite(o) ? o : 0;
                }
                otvP = otvP ?? 0;
                const grossEx = lineGrossExVat(qty, unitEx);
                const netAfterDisc = applyLineDiscounts(
                  grossEx,
                  parseNum(line.line_discount_percent),
                  parseNum(line.line_discount_amount),
                );
                const otvAmt = lineOtvAmount(netAfterDisc, otvP);
                const vatAmt = lineVatAmount(netAfterDisc + otvAmt, vatP);
                const lineBom = bomByLineKey[line.key];
                const isComponent = line.line_kind === 'PACKAGE_COMPONENT';
                const rowDis = lineGridLocked || isComponent;
                const isPkgRootWithChildren = rowPkgRoot && (pkgChildN ?? 0) > 0;
                const matIsPackage = Boolean(mat?.bundle_type);
                const matHasBom =
                  matIsPackage ||
                  (line.material_id ? materialBomPresence[line.material_id] === true : false) ||
                  lineBom?.status === 'tree';
                const showSubComponentButton =
                  rowDepth === 0 && !isComponent && (isPkgRootWithChildren || matHasBom);
                const subComponentButtonTitle = isPkgRootWithChildren
                  ? `Paket üst kalemi — ${pkgChildN} alt kalem`
                  : matIsPackage
                    ? 'Paket alt bileşen detayı'
                    : 'BOM alt bileşen detayı';
                const returnLineQtyOnly =
                  isReturnOrderUi && Boolean((line.source_invoice_line_id ?? '').trim());
                const materialPickLocked = rowDis || returnLineQtyOnly;
                const taxRowLocked = rowDis || returnLineQtyOnly;
                const ftrNum = parseNum(line.return_source_invoice_quantity ?? '');
                const qtyNumForKalan = parseNum(line.quantity) ?? 0;
                const kalanAfterQty =
                  returnLineQtyOnly && ftrNum != null && Number.isFinite(ftrNum)
                    ? Math.max(0, ftrNum - qtyNumForKalan)
                    : null;
                const billableRowsCount = lines.filter(
                  (l) =>
                    isWorkspaceLinePayloadRow(l) && l.material_id?.trim() && l.unit_of_measure_id?.trim(),
                ).length;
                const isPkgRootBill = rowPkgRoot && (pkgChildN ?? 0) > 0;
                const qtyForMoneyNorm = isPkgRootBill ? 0 : qty;
                const grossNorm = lineGrossExVat(qtyForMoneyNorm, unitEx);
                const netNorm = applyLineDiscounts(
                  grossNorm,
                  parseNum(line.line_discount_percent),
                  parseNum(line.line_discount_amount),
                );
                return (
                  <Fragment key={line.key}>
                    <tr
                      className={cn(
                        'border-b border-slate-200 transition-colors hover:bg-[#faf9ff]',
                        isComponent && 'bg-slate-50/70',
                        rowPkgRoot && (pkgChildN ?? 0) > 0 && 'bg-sky-50/40',
                      )}
                    >
                      <td className="px-2 py-2 text-center align-middle">
                        <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-md bg-slate-200 text-[10.5px] font-bold text-slate-600">
                          {idx + 1}
                        </span>
                      </td>
                      <td className={cn('px-2 py-2 align-middle', (isComponent || rowDepth >= 1) && 'pl-3')}>
                        <div className={cn('flex min-w-0 items-start gap-1', rowDepth > 0 && 'pl-3')}>
                          {rowDepth > 0 ? (
                            <span className="mr-0.5 shrink-0 pt-2 text-[10px] text-slate-500">↳</span>
                          ) : null}
                          {showSubComponentButton ? (
                            <button
                              type="button"
                              className="mr-1 mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-white text-primary transition hover:bg-primary-soft disabled:opacity-50"
                              onClick={() => toggleLineExpand(line.key)}
                              aria-expanded={open}
                              disabled={loadingRefs}
                              title={subComponentButtonTitle}
                            >
                              {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                            </button>
                          ) : null}
                          <div className="min-w-0 flex-1">
                            {materialPickLocked ? (
                              <div className="flex flex-col gap-0.5">
                                <div className="flex flex-wrap items-center gap-1.5">
                                  <span
                                    className={cn(
                                      'font-mono text-[11.5px] font-semibold',
                                      isComponent ? 'text-slate-500' : 'text-primary',
                                    )}
                                  >
                                    {mat?.material_number ?? '—'}
                                  </span>
                                  {rowPkgRoot && (pkgChildN ?? 0) > 0 ? (
                                    <span className="inline-flex items-center rounded bg-primary-soft px-1.5 py-0.5 text-[9px] font-bold uppercase tracking-[0.06em] text-primary-strong">
                                      Paket
                                    </span>
                                  ) : null}
                                  {isComponent ? (
                                    <span className="text-[9px] font-semibold uppercase tracking-[0.06em] text-slate-400">
                                      Bileşen
                                    </span>
                                  ) : null}
                                </div>
                                <span
                                  className={cn(
                                    'text-[12.5px] leading-snug',
                                    isComponent ? 'text-text-muted' : 'text-text-heading',
                                  )}
                                >
                                  {mat?.name ?? '—'}
                                </span>
                                {isComponent
                                  ? (() => {
                                      const parent = lines.find((l) => l.key === line.parent_key);
                                      const parentQty = parseNum(parent?.quantity ?? '') ?? 0;
                                      const compQty = parseNum(line.quantity) ?? 0;
                                      const perUnit = parentQty > 0 ? compQty / parentQty : 0;
                                      if (perUnit <= 0 || parentQty <= 0) return null;
                                      const compUnit = units.find((u) => u.id === line.unit_of_measure_id)?.code ?? '';
                                      const parentUnit = units.find((u) => u.id === parent?.unit_of_measure_id)?.code ?? '';
                                      return (
                                        <span className="text-[10px] text-slate-400">
                                          {perUnit.toLocaleString('tr-TR', { maximumFractionDigits: 4 })} {compUnit}
                                          {parentUnit ? ` / ${parentUnit}` : ''} ×{' '}
                                          {parentQty.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}
                                        </span>
                                      );
                                    })()
                                  : null}
                              </div>
                            ) : (
                              <>
                                <div className="relative flex min-w-0 items-center gap-1">
                                  <input
                                    className={`${qField} h-9 min-w-0 flex-1 text-xs`}
                                    value={materialSearchByLine[line.key] ?? (line.material_id ? `${mat?.material_number ?? ''} — ${mat?.name ?? ''}` : '')}
                                    onChange={(e) => {
                                      const raw = e.target.value;
                                      setMaterialMenuOpenKey(line.key);
                                      if (!normalizeMaterialComboQuery(raw)) {
                                        setMaterialSearchByLine((prev) => {
                                          const n = { ...prev };
                                          delete n[line.key];
                                          return n;
                                        });
                                        updateLine(line.key, { material_id: '' });
                                        return;
                                      }
                                      setMaterialSearchByLine((prev) => ({ ...prev, [line.key]: raw }));
                                      const nq = normalizeMaterialComboQuery(raw);
                                      const exact = sortedMaterials.find(
                                        (m) => normalizeMaterialComboQuery(`${m.material_number} ${m.name}`) === nq,
                                      );
                                      if (exact) {
                                        setMaterialSearchByLine((prev) => {
                                          const n = { ...prev };
                                          delete n[line.key];
                                          return n;
                                        });
                                        updateLine(line.key, { material_id: exact.id });
                                        setMaterialMenuOpenKey(null);
                                      }
                                    }}
                                    onFocus={() => setMaterialMenuOpenKey(line.key)}
                                    onBlur={() => {
                                      window.setTimeout(
                                        () => setMaterialMenuOpenKey((k) => (k === line.key ? null : k)),
                                        160,
                                      );
                                    }}
                                    placeholder={`Kod/ad yazın (${MATERIAL_COMBO_MIN_CHARS}+ harf)`}
                                    disabled={materialPickLocked}
                                    autoComplete="off"
                                  />
                                  <button
                                    type="button"
                                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/45 bg-primary-soft text-primary transition hover:bg-primary/15 disabled:opacity-50"
                                    onClick={() => openMaterialSearchHelp(line.key)}
                                    disabled={materialPickLocked}
                                    title="Malzeme arama — listeden seç"
                                    aria-label="Malzeme arama"
                                  >
                                    <Search className="h-4 w-4" aria-hidden />
                                  </button>
                                  {materialMenuOpenKey === line.key && !materialPickLocked ? (
                                    <div
                                      className="absolute left-0 top-full z-30 mt-1 max-h-60 w-full min-w-[300px] overflow-auto rounded-lg border border-border bg-white text-xs shadow-lg"
                                      role="listbox"
                                      onMouseDown={(e) => e.preventDefault()}
                                    >
                                      {(() => {
                                        const q = materialSearchByLine[line.key] ?? '';
                                        if (normalizeMaterialComboQuery(q).length < MATERIAL_COMBO_MIN_CHARS) {
                                          return (
                                            <p className="px-3 py-2 text-[11px] text-text-muted">
                                              Aramak için en az {MATERIAL_COMBO_MIN_CHARS} karakter yazın…
                                            </p>
                                          );
                                        }
                                        const matches = filterMaterialsByComboInput(sortedMaterials, q);
                                        if (matches.length === 0) {
                                          return <p className="px-3 py-2 text-[11px] text-text-muted">Eşleşen malzeme yok.</p>;
                                        }
                                        return matches.map((m) => (
                                          <button
                                            key={m.id}
                                            type="button"
                                            className="flex w-full flex-col items-start gap-0.5 border-b border-border-soft px-3 py-1.5 text-left last:border-b-0 hover:bg-primary-soft"
                                            onClick={() => {
                                              updateLine(line.key, { material_id: m.id });
                                              setMaterialSearchByLine((prev) => {
                                                const n = { ...prev };
                                                delete n[line.key];
                                                return n;
                                              });
                                              setMaterialMenuOpenKey(null);
                                            }}
                                          >
                                            <span className="font-mono text-[11px] font-semibold text-primary">{m.material_number}</span>
                                            <span className="text-text-body">{m.name}</span>
                                          </button>
                                        ));
                                      })()}
                                    </div>
                                  ) : null}
                                </div>
                                {rowPkgRoot && (pkgChildN ?? 0) > 0 ? (
                                  <div className="mt-0.5 text-[9px] font-bold text-slate-500">({pkgChildN} alt kalem)</div>
                                ) : null}
                              </>
                            )}
                          </div>
                        </div>
                      </td>
                      {isReturnOrderUi ? (
                        <>
                          <td className="px-2 py-2 align-middle font-mono text-[10px] text-slate-600" title={line.source_invoice_line_id ?? ''}>
                            {line.source_invoice_line_id ? `${line.source_invoice_line_id.slice(0, 8)}…` : '—'}
                          </td>
                          <td className="px-2 py-2 text-right align-middle tabular-nums text-xs text-slate-700">
                            {line.return_source_invoice_quantity ?? '—'}
                          </td>
                          <td className="px-2 py-2 text-right align-middle tabular-nums text-xs text-slate-700">
                            {line.return_already_returned_quantity ?? '—'}
                          </td>
                          <td className="px-2 py-2 text-right align-middle tabular-nums text-xs font-semibold text-emerald-700">
                            {kalanAfterQty != null
                              ? kalanAfterQty.toLocaleString('tr-TR', {
                                  minimumFractionDigits: 0,
                                  maximumFractionDigits: 4,
                                })
                              : (line.return_max_returnable_quantity ?? '—')}
                          </td>
                        </>
                      ) : null}
                      {/* MİKTAR */}
                      <td className="px-2 py-2 text-right">
                        <input
                          className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-right text-xs font-semibold tabular-nums text-text-heading outline-none transition focus:border-primary focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)] disabled:cursor-not-allowed disabled:bg-slate-100"
                          value={line.quantity}
                          onChange={(e) => updateReturnPackageRootQuantity(line.key, sanitizeDecimalInput(e.target.value))}
                          onBlur={() => commitReturnLineQuantityBlur(line.key)}
                          disabled={rowDis}
                          inputMode="decimal"
                        />
                      </td>
                      {/* BİRİM */}
                      <td className="px-2 py-2 text-center align-middle">
                        <span className="text-[11px] font-medium text-text-muted">
                          {units.find((u) => u.id === line.unit_of_measure_id)?.code ?? '—'}
                        </span>
                      </td>
                      {/* BİRİM FİYAT */}
                      <td className="px-2 py-2 text-right">
                        <input
                          className={`${qField} h-8 text-right text-xs font-semibold tabular-nums`}
                          value={line.unit_price}
                          onChange={(e) => updateLine(line.key, { unit_price: sanitizeDecimalInput(e.target.value) })}
                          onBlur={() =>
                            updateLine(line.key, {
                              unit_price: formatDecimalInput(
                                lines.find((l) => l.key === line.key)?.unit_price ?? '',
                                2,
                                2,
                              ),
                            })
                          }
                          disabled={taxRowLocked}
                          inputMode="decimal"
                        />
                      </td>
                      {/* İSKONTO */}
                      <td className="px-2 py-2 align-middle">
                        <input
                          className={`${qField} h-8 text-center text-xs tabular-nums`}
                          value={line.line_discount_percent}
                          onChange={(e) => updateLine(line.key, { line_discount_percent: sanitizeDecimalInput(e.target.value) })}
                          onBlur={() =>
                            updateLine(line.key, {
                              line_discount_percent: formatDecimalInput(
                                lines.find((l) => l.key === line.key)?.line_discount_percent ?? '',
                                2,
                                2,
                              ),
                            })
                          }
                          disabled={taxRowLocked}
                          inputMode="decimal"
                          placeholder="—"
                        />
                      </td>
                      {/* KDV */}
                      <td className="px-2 py-2 align-middle">
                        <select
                          className={`${qField} h-8 min-w-[4.25rem] text-center text-xs tabular-nums`}
                          value={taxRateSelectValue(line.vat_rate, TAX_RATE_OPTIONS)}
                          onChange={(e) => updateLine(line.key, { vat_rate: e.target.value })}
                          disabled={taxRowLocked}
                          title="KDV %"
                        >
                          {TAX_RATE_OPTIONS.map((rate) => (
                            <option key={`vat-so-${rate}`} value={rate}>
                              %{rate}
                            </option>
                          ))}
                        </select>
                      </td>
                      {/* SATIR TOPLAM (KDV hariç) */}
                      <td
                        className={cn(
                          'px-2 py-2 text-right text-xs tabular-nums',
                          isComponent
                            ? 'italic text-slate-400'
                            : qtyForMoneyNorm > 0
                              ? 'font-bold text-text-heading'
                              : 'text-[11px] text-slate-500',
                        )}
                      >
                        {isPkgRootBill ? (
                          <span className="text-[9px] font-semibold text-slate-500">Alt satırlar</span>
                        ) : (
                          `${formatMoneyTr(netNorm, currency)} ₺`
                        )}
                      </td>
                      <td className="px-0 py-2 text-center align-middle">
                        <button
                          type="button"
                          className="mx-auto flex h-7 w-7 items-center justify-center rounded-md text-[#ccc] hover:bg-[#FCEBEB] hover:text-[#A32D2D] disabled:opacity-30"
                          onClick={() => removeLine(line.key)}
                          disabled={isComponent || billableRowsCount <= 1 || lineGridLocked}
                          title="Satırı kaldır"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                    {open && mat ? (
                      <tr className="border-b border-[#ebebeb] bg-[#fafafa]">
                        <td colSpan={isReturnOrderUi ? 13 : 9} className="px-4 py-3 text-[11px] text-[#444]">
                          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                            <p>
                              <span className="text-[#888]">Malzeme türü:</span>{' '}
                              <span className="font-medium text-[#111]">{materialTypeLabel(mat.material_type)}</span>
                            </p>
                            <p>
                              <span className="text-[#888]">Kısa ad:</span> {mat.short_name ?? '—'}
                            </p>
                            <p>
                              <span className="text-[#888]">Tedarik tipi:</span> {procurementTypeLabel(mat.procurement_type)}
                            </p>
                            <p>
                              <span className="text-[#888]">Kart para birimi:</span> {mat.currency}
                            </p>
                            <p>
                              <span className="text-[#888]">Liste satış fiyatı:</span> {mat.sales_price}
                            </p>
                            <p>
                              <span className="text-[#888]">GTIN:</span> {mat.gtin ?? '—'}
                            </p>
                            <p>
                              <span className="text-[#888]">Paket tipi:</span> {mat.bundle_type ?? '—'}
                            </p>
                            <p>
                              <span className="text-[#888]">ÖTV %:</span> {mat.special_consumption_tax_rate}
                            </p>
                            <p>
                              <span className="text-[#888]">Stok yönetimi:</span> {mat.stock_management_enabled ? 'Evet' : 'Hayır'}
                            </p>
                            <p>
                              <span className="text-[#888]">Satır net (hariç) / ÖTV / KDV:</span>{' '}
                              {formatMoneyTr(netAfterDisc, currency)} / {formatMoneyTr(otvAmt, currency)} /{' '}
                              {formatMoneyTr(vatAmt, currency)}
                            </p>
                          </div>
                          {line.material_id ? (
                            isComponent ? (
                              <div className="mt-3 rounded-lg border border-dashed border-border bg-white p-3 text-xs leading-relaxed text-[#666]">
                                Bu satır paket bileşenidir. BOM ve paket kırılımı üst paket satırından görüntülenir.
                              </div>
                            ) : (
                              <div className="mt-3 rounded-lg border border-dashed border-primary/25 bg-white p-3">
                                {!lineBom || lineBom.status === 'loading' ? (
                                  <div className="flex items-center gap-2 text-xs text-[#888]">
                                    <Loader2 className="h-4 w-4 animate-spin" />
                                    Alt kalem bilgisi yükleniyor…
                                  </div>
                                ) : null}
                                {lineBom?.status === 'tree' ? (
                                  (bomComponentDraftsByLineKey[line.key] ?? []).length > 0 ? (
                                    <div className="rounded-lg border border-border bg-slate-50/40 p-2.5">
                                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-[11px] font-semibold text-text-heading">
                                          Alt kalem adet / tutar düzenleme · BOM {lineBom.bomCode}
                                        </p>
                                        <Button
                                          type="button"
                                          size="sm"
                                          variant="secondary"
                                          onClick={() => applyBomDraftToParentLine(line.key)}
                                          disabled={rowDis}
                                        >
                                          Üst kalem fiyatına uygula
                                        </Button>
                                      </div>
                                      <div className="overflow-x-auto">
                                        <table className="w-full min-w-[640px] text-[11px]">
                                          <thead>
                                            <tr className="border-b border-border text-left text-text-muted">
                                              <th className="px-2 py-1.5">Alt kalem</th>
                                              <th className="px-2 py-1.5 text-right">Adet</th>
                                              <th className="px-2 py-1.5 text-right">Birim tutar</th>
                                              <th className="px-2 py-1.5 text-right">Satır tutar</th>
                                            </tr>
                                          </thead>
                                          <tbody>
                                            {(bomComponentDraftsByLineKey[line.key] ?? []).map((c) => {
                                              const cQty = parseNum(c.quantity) ?? 0;
                                              const cPrice = parseNum(c.unit_price) ?? 0;
                                              const cTotal = cQty * cPrice;
                                              return (
                                                <tr key={c.material_id} className="border-b border-border/60">
                                                  <td className="px-2 py-1.5">
                                                    <span className="font-mono font-semibold text-text-heading">{c.material_number}</span> -{' '}
                                                    {c.material_name}
                                                  </td>
                                                  <td className="px-2 py-1.5">
                                                    <div className="flex items-center justify-end gap-1">
                                                      <input
                                                        className={`${qField} h-8 w-24 text-right`}
                                                        value={c.quantity}
                                                        onChange={(e) =>
                                                          updateBomComponentDraftField(line.key, c.material_id, 'quantity', e.target.value)
                                                        }
                                                        onBlur={() => blurBomComponentDraftField(line.key, c.material_id, 'quantity')}
                                                        disabled={rowDis}
                                                        inputMode="decimal"
                                                      />
                                                      <span className="shrink-0 text-[10px] text-text-muted">{c.unit_label}</span>
                                                    </div>
                                                  </td>
                                                  <td className="px-2 py-1.5">
                                                    <input
                                                      className={`${qField} h-8 w-28 text-right`}
                                                      value={c.unit_price}
                                                      onChange={(e) =>
                                                        updateBomComponentDraftField(line.key, c.material_id, 'unit_price', e.target.value)
                                                      }
                                                      onBlur={() => blurBomComponentDraftField(line.key, c.material_id, 'unit_price')}
                                                      disabled={rowDis}
                                                      inputMode="decimal"
                                                    />
                                                  </td>
                                                  <td className="px-2 py-1.5 text-right tabular-nums font-medium text-text-heading">
                                                    {formatMoneyTr(cTotal, currency)}
                                                  </td>
                                                </tr>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  ) : (
                                    <p className="text-xs text-[#888]">Bu BOM kaydında alt kalem tanımlı değil.</p>
                                  )
                                ) : null}
                                {lineBom?.status === 'dynamic' ? (
                                  <p className="text-xs leading-relaxed">{lineBom.message}</p>
                                ) : null}
                                {lineBom?.status === 'none' ? (
                                  <p className="text-xs text-[#888]">
                                    {mat.bundle_type === 'STATIC'
                                      ? 'Bu paket (STATIC) için BOM kaydı bulunamadı. Malzeme kartında BOM tanımlı olduğundan emin olun.'
                                      : 'Bu malzeme için aktif BOM kaydı bulunamadı (paket değilse veya tanım yoksa normaldir).'}
                                  </p>
                                ) : null}
                                {lineBom?.status === 'error' ? (
                                  <p className="text-xs text-red-700">{lineBom.message ?? 'BOM bilgisi alınamadı.'}</p>
                                ) : null}
                              </div>
                            )
                          ) : null}
                          <div className="mt-2 flex flex-wrap gap-3">
                            <label className="text-[11px] text-[#888]">
                              İskonto tutar (satır)
                              <input
                                className={`${qField} mt-0.5 h-9 w-28 text-xs`}
                                value={line.line_discount_amount}
                                onChange={(e) =>
                                  updateLine(line.key, { line_discount_amount: sanitizeDecimalInput(e.target.value) })
                                }
                                onBlur={() =>
                                  updateLine(line.key, {
                                    line_discount_amount: formatDecimalInput(
                                      lines.find((l) => l.key === line.key)?.line_discount_amount ?? '',
                                      2,
                                      2,
                                    ),
                                  })
                                }
                                disabled={rowDis}
                                inputMode="decimal"
                              />
                            </label>
                          </div>
                          {mat.description ? (
                            <p className="mt-2 rounded-lg bg-white p-2 text-[#444] ring-1 ring-[#ebebeb]">
                              <span className="font-semibold text-[#111]">Açıklama: </span>
                              {mat.description}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 bg-[#fafbfc] px-4 py-2 text-[11px] text-slate-600">
              <span className="rounded-full bg-slate-200 px-2.5 py-1 font-bold text-slate-800">
                {visibleWorkspaceLineRows.length} görünen satır · {workspaceLineTreeRows.length} ağaç · {filledLineCount}{' '}
                faturalanabilir kalem
              </span>
              <span className="rounded-full bg-sky-100 px-2.5 py-1 font-bold text-sky-900">{filledLineCount} faturalanacak</span>
              <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-bold text-emerald-900">{qtyFilledLineCount} miktar girildi</span>
            </div>
        </div>
      </div>

      {loadedOrderId ? (
        <div className="mt-4 overflow-hidden rounded-[14px] border border-border bg-white shadow-[var(--shadow-soft)]">
          <button
            type="button"
            onClick={() => setReqPlanOpen((v) => !v)}
            aria-expanded={reqPlanOpen}
            className="flex w-full flex-wrap items-center gap-2 border-b border-border-soft bg-slate-50/50 px-[18px] py-3 text-left transition hover:bg-slate-100/70"
          >
            {reqPlanOpen ? (
              <ChevronDown className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            ) : (
              <ChevronRight className="h-4 w-4 shrink-0 text-primary" aria-hidden />
            )}
            <span className="text-[13.5px] font-semibold text-text-heading">İhtiyaç planı — oluşacak üretim &amp; satınalma</span>
            <span className="text-[11px] text-text-muted">İhtiyaç planlamasına göre üretim emirleri ve satınalma talepleri</span>
            <span className="ml-auto text-[11px] font-semibold text-primary">{reqPlanOpen ? 'Gizle' : 'Göster'}</span>
          </button>
          {reqPlanOpen ? (
            <div className="p-4">
              {reqPlanLoading ? (
                <div className="flex items-center gap-2 text-xs text-text-muted">
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
                  Plan yükleniyor…
                </div>
              ) : reqPlanError ? (
                <p className="text-xs text-red-700">{reqPlanError}</p>
              ) : reqPlanDetail ? (
                reqPlanDetail.lines_production.length === 0 && reqPlanDetail.lines_purchase.length === 0 ? (
                  <p className="text-[11px] text-text-muted">Bu sipariş için üretim veya satınalma ihtiyacı oluşmuyor.</p>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.06em] text-amber-700">
                        Üretim emirleri ({reqPlanDetail.lines_production.length})
                      </div>
                      {reqPlanDetail.lines_production.length > 0 ? (
                        <div className="space-y-1.5">
                          {reqPlanDetail.lines_production.map((ln) => (
                            <div
                              key={`prod-${ln.id}`}
                              className="flex items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50/60 px-3 py-2"
                            >
                              <span className="min-w-0 truncate text-[11.5px] text-text-body">
                                <span className="font-mono font-semibold text-text-heading">{ln.material_number ?? '—'}</span> ·{' '}
                                {ln.material_name ?? '—'}
                              </span>
                              <span className="shrink-0 font-mono text-[11.5px] font-semibold text-text-heading">
                                {Number(String(ln.requirement_qty).replace(',', '.')).toLocaleString('tr-TR', {
                                  maximumFractionDigits: 4,
                                })}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-text-muted">Üretim gerektiren kalem yok.</p>
                      )}
                    </div>
                    <div>
                      <div className="mb-2 text-[11px] font-bold uppercase tracking-[0.06em] text-primary">
                        Satınalma talepleri ({reqPlanDetail.lines_purchase.length})
                      </div>
                      {reqPlanDetail.lines_purchase.length > 0 ? (
                        <div className="space-y-1.5">
                          {reqPlanDetail.lines_purchase.map((ln) => (
                            <div
                              key={`pur-${ln.id}`}
                              className="flex items-center justify-between gap-2 rounded-lg border border-primary/20 bg-primary-soft/40 px-3 py-2"
                            >
                              <span className="min-w-0 truncate text-[11.5px] text-text-body">
                                <span className="font-mono font-semibold text-text-heading">{ln.material_number ?? '—'}</span> ·{' '}
                                {ln.material_name ?? '—'}
                              </span>
                              <span className="shrink-0 font-mono text-[11.5px] font-semibold text-text-heading">
                                {Number(
                                  String(ln.purchase_qty ?? ln.suggested_qty ?? ln.requirement_qty).replace(',', '.'),
                                ).toLocaleString('tr-TR', { maximumFractionDigits: 4 })}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <p className="text-[11px] text-text-muted">Satınalma gerektiren kalem yok.</p>
                      )}
                    </div>
                    {reqPlanDetail.procurement_requisition_ids.length > 0 ? (
                      <div>
                        <div className="mb-1 text-[11px] font-semibold text-text-heading">Oluşturulan satınalma talepleri</div>
                        <div className="flex flex-wrap gap-2">
                          {reqPlanDetail.procurement_requisition_ids.map((id) => (
                            <Link
                              key={id}
                              href={`/dashboard/procurement/talep/yeni?id=${encodeURIComponent(id)}`}
                              className="rounded-lg border border-border bg-primary-soft/40 px-2.5 py-1 text-[11px] font-semibold text-primary hover:bg-primary-soft"
                            >
                              SAT {id.slice(0, 8)}…
                            </Link>
                          ))}
                        </div>
                      </div>
                    ) : null}
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      <button
                        type="button"
                        onClick={() => setRequirementPlanPopupOrderId(loadedOrderId)}
                        className="text-[11px] font-semibold text-primary hover:underline"
                      >
                        İhtiyaç planlamasını aç →
                      </button>
                      <Link
                        href={`/dashboard/production/satis-talepleri?sales_order_id=${encodeURIComponent(loadedOrderId)}`}
                        className="text-[11px] font-semibold text-primary hover:underline"
                      >
                        Siparişe bağlı üretim talepleri →
                      </Link>
                    </div>
                  </div>
                )
              ) : (
                <p className="text-[11px] text-text-muted">Plan bulunamadı.</p>
              )}
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="mt-4 border-t border-border pt-4">
        <p className="text-[11px] font-medium text-text-muted">
          {filledLineCount > 0 ? `${filledLineCount} kalem tanımlı` : 'Henüz kalem yok'}
        </p>
      </div>
      </div>

      <WorkspaceFooter className="!relative z-20 mt-0 w-full max-w-full rounded-t-xl border-t border-x-0 sm:px-3 lg:px-5">
        <WorkspaceFooterTotalsSection
          metrics={
            <>
              <SalesFooterMetric label="Net" value={formatMoneyTr(totalsInput.netExAfterHeader, currency)} />
              <SalesFooterMetric label="ÖTV" value={formatMoneyTr(totalsInput.otvTotal, currency)} />
              <SalesFooterMetric label="KDV" value={formatMoneyTr(totalsInput.vatTotal, currency)} />
              {totalsInput.withheldTotal > 0 ? (
                <SalesFooterMetric label="Tevkifat" value={`−${formatMoneyTr(totalsInput.withheldTotal, currency)}`} />
              ) : null}
              <SalesFooterMetric
                label={totalsInput.withheldTotal > 0 ? 'Ödenecek' : 'Genel'}
                value={formatMoneyTr(totalsInput.withheldTotal > 0 ? totalsInput.payable : totalsInput.grandIncVat, currency)}
                currency={currency.toUpperCase()}
                highlight
                last={tryEquivalent == null}
              />
              {tryEquivalent != null ? (
                <SalesFooterMetric label="≈ TRY" value={formatMoneyTr(tryEquivalent, 'TRY')} last />
              ) : null}
            </>
          }
          rightSlot={
            <SalesFooterProfitabilityButton active={showProfitability} onClick={() => setShowProfitability(true)} />
          }
        />

        <WorkspaceFooterActionsSection
          secondary={
            <>
              <SalesFooterPrintPdfButton onClick={handlePrintOrder} disabled={dis || filledLineCount === 0} />
              <SalesFooterListLink href="/dashboard/sales/siparis-listesi" label="Sipariş listesi" />
              {loadedOrderId && (loadedOrderHeader?.order_kind ?? 'NORMAL').toUpperCase() !== 'RETURN' ? (
                <button
                  type="button"
                  onClick={() => setRequirementPlanPopupOrderId(loadedOrderId)}
                  className={SALES_FOOTER_LIST_LINK}
                >
                  <ClipboardList className="h-4 w-4" />
                  İhtiyaç planlaması
                </button>
              ) : null}
              {loadedOrderId && (loadedOrderHeader?.order_kind ?? 'NORMAL').toUpperCase() !== 'RETURN' ? (
                <button
                  type="button"
                  onClick={() =>
                    router.push(
                      `/dashboard/sales/siparis?copyFrom=${encodeURIComponent(loadedOrderId)}&editing=1`,
                    )
                  }
                  className={SALES_FOOTER_LIST_LINK}
                >
                  <Copy className="h-4 w-4" />
                  Siparişi kopyala
                </button>
              ) : null}
              {teslimatFromOrderEligible && loadedOrderId ? (
                <Link
                  href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(loadedOrderId)}&returnTo=${encodeURIComponent(returnToCurrentSiparis)}`}
                  className={SALES_FOOTER_LIST_LINK}
                >
                  <Truck className="h-4 w-4" />
                  Teslimata git
                </Link>
              ) : null}
              <Button type="button" variant="secondary" size="sm" onClick={newOrder} disabled={loadingRefs}>
                <Plus className="h-4 w-4" />
                Yeni sipariş
              </Button>
            </>
          }
          primary={
            <>
              {loadedOrderId && orderEditableEligible && formLocked && mode === 'view' ? (
                <Link
                  href={`/dashboard/sales/siparis?id=${encodeURIComponent(loadedOrderId)}&editing=1`}
                  className={SALES_FOOTER_PRIMARY_LINK}
                >
                  <Pencil className="h-4 w-4" />
                  Değiştir
                </Link>
              ) : null}
              {loadedOrderId && orderEditableEligible && formLocked && mode !== 'view' ? (
                <Button type="button" variant="secondary" size="sm" onClick={() => setEditingExistingOrder(true)}>
                  <Pencil className="h-4 w-4" />
                  Değiştir
                </Button>
              ) : null}
              {loadedOrderId && editingExistingOrder ? (
                <Button type="button" variant="ghost" size="sm" onClick={() => void revertExistingOrderEdits()} disabled={orderSaving}>
                  <Undo2 className="h-4 w-4" />
                  Düzenlemeyi iptal
                </Button>
              ) : null}
              {loadedOrderId && orderStatus === 'DRAFT' ? (
                <Button type="button" variant="secondary" size="sm" disabled={orderActionLoading} onClick={() => void confirmOrder()}>
                  {orderActionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-4 w-4" />}
                  Onayla
                </Button>
              ) : null}
              {loadedOrderId && orderStatus === 'CONFIRMED' ? (
                <Button type="button" variant="secondary" size="sm" disabled={orderActionLoading} onClick={() => setOrderCancelConfirmOpen(true)}>
                  <Ban className="h-4 w-4" />
                  Onay iptali
                </Button>
              ) : null}
              {loadedOrderId && hardDeleteAllowed ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-red-700"
                  disabled={orderSaving || orderActionLoading || orderHardDeleteLoading}
                  onClick={() => setOrderHardDeleteOpen(true)}
                >
                  <Trash2 className="h-4 w-4" />
                  Sil
                </Button>
              ) : null}
              {!formLocked ? (
                <Button
                  type="button"
                  variant="primary"
                  size="sm"
                  disabled={dis || orderSaving || returnDraftBusy || (initialNewReturn && !loadedOrderId)}
                  onClick={() => void saveOrder()}
                >
                  {orderSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                  Kaydet
                </Button>
              ) : null}
            </>
          }
        />
      </WorkspaceFooter>

      {showProfitability ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
          role="presentation"
          onClick={() => setShowProfitability(false)}
        >
          <Card
            noPadding
            className="flex max-h-[min(90vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-[1.5rem] border border-border/90 bg-white shadow-[0_24px_64px_rgba(15,23,42,0.18)]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="order-profitability-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-gradient-to-r from-primary-soft/80 to-white px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <BarChart3 className="h-5 w-5" aria-hidden />
                  </span>
                  <div>
                    <h2 id="order-profitability-title" className="text-lg font-semibold text-text-heading">
                      Tahmini karlılık
                    </h2>
                    <p className="mt-0.5 text-xs text-text-muted">
                      Kar ve oran, tutarları önce genel kurla <strong>TRY</strong>ye çevirerek hesaplanır. Malzeme kartındaki alış (kart PB) ve
                      satırdaki satış (evrak PB) fiyatlarından türetilir; KDV/ÖTV dahil değildir.
                    </p>
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                <Link
                  href="/dashboard/materials/paketler"
                  className="hidden text-xs font-semibold text-primary hover:underline sm:inline"
                  onClick={() => setShowProfitability(false)}
                >
                  Paket listesi
                </Link>
                <button
                  type="button"
                  className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-white text-text-muted transition hover:bg-slate-50 hover:text-text-heading"
                  aria-label="Kapat"
                  onClick={() => setShowProfitability(false)}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
              {profitabilityRows.length > 0 ? (
                <>
                  <div className="overflow-x-auto rounded-xl border border-border bg-slate-50/40">
                    <table className="w-full min-w-[900px] text-left text-xs">
                      <thead className="sticky top-0 z-[1] border-b border-border bg-slate-100/95 text-text-muted backdrop-blur-sm">
                        <tr>
                          <th className="px-3 py-2.5 font-semibold">Malzeme</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Miktar</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Alış (TRY)</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Satış (TRY)</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Satır (evrak)</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Liste (evrak)</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Kar (TRY)</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Kar %</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Detay</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-white">
                        {profitabilityRows.map((row) => {
                          const mcur = (row.material.currency || 'TRY').toUpperCase();
                          return (
                            <tr key={row.material.id} className="hover:bg-primary-soft/30">
                              <td className="px-3 py-2.5">
                                <div className="font-medium text-text-heading">
                                  {row.material.material_number} — {row.material.name}
                                </div>
                                <div className="mt-1 text-[10px] leading-relaxed text-text-muted">
                                  Kart {mcur} (dönüştürülmemiş): alış {formatMoneyTr(row.purchaseRawInMaterialCurrency, mcur)} — liste satış{' '}
                                  {formatMoneyTr(row.listSalesRawInMaterialCurrency, mcur)}
                                </div>
                                {row.hasIncompleteRates ? (
                                  <div className="mt-0.5 text-[10px] text-amber-800">Bazı kurlar eksik; TRY satırları kısmi olabilir.</div>
                                ) : null}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums text-text-body">
                                {row.quantity.toLocaleString('tr-TR')}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums text-text-body">
                                {row.purchaseTry == null ? '—' : formatMoneyTr(row.purchaseTry, 'TRY')}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums text-text-body">
                                {row.salesTry == null ? '—' : formatMoneyTr(row.salesTry, 'TRY')}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums text-text-body">
                                {formatMoneyTr(row.salesLineDocument, currency)}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums text-text-body">
                                {row.listSalesInDocument == null ? '—' : formatMoneyTr(row.listSalesInDocument, currency)}
                              </td>
                              <td
                                className={`px-3 py-2.5 text-right text-sm font-semibold tabular-nums ${
                                  (row.profitTry ?? 0) >= 0 ? 'text-emerald-700' : 'text-rose-700'
                                }`}
                              >
                                {row.profitTry == null ? '—' : formatMoneyTr(row.profitTry, 'TRY')}
                              </td>
                              <td className="px-3 py-2.5 text-right tabular-nums text-text-body">
                                {row.profitTry == null ? '—' : `${row.profitRate.toFixed(1)}%`}
                              </td>
                              <td className="px-3 py-2.5 text-right">
                                <Link
                                  href={`/dashboard/materials/duzenle/${row.material.id}${row.material.bundle_type ? '?tab=bom' : ''}`}
                                  className="font-semibold text-primary hover:underline"
                                  onClick={() => setShowProfitability(false)}
                                >
                                  {row.material.bundle_type ? 'Paket detayı' : 'Kart detayı'}
                                </Link>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border bg-slate-50/80 px-4 py-3 text-xs text-text-body">
                    <span>
                      Toplam alış:{' '}
                      <strong className="tabular-nums text-text-heading">
                        {profitabilityTotals.purchaseTry == null ? '—' : formatMoneyTr(profitabilityTotals.purchaseTry, 'TRY')}
                      </strong>
                    </span>
                    <span>
                      Toplam satış:{' '}
                      <strong className="tabular-nums text-text-heading">
                        {profitabilityTotals.salesTry == null ? '—' : formatMoneyTr(profitabilityTotals.salesTry, 'TRY')}
                      </strong>
                    </span>
                    {profitabilityTotals.incomplete ? (
                      <span className="text-amber-800">Genel kur tablosu eksik olduğu için toplam kar TRY hesaplanamadı; satırları kontrol edin.</span>
                    ) : (
                      <span className={profitabilityTotals.profitTry != null && profitabilityTotals.profitTry >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                        Kar:{' '}
                        <strong className="tabular-nums">
                          {profitabilityTotals.profitTry == null ? '—' : formatMoneyTr(profitabilityTotals.profitTry, 'TRY')}
                        </strong>
                        {profitabilityTotals.profitTry != null ? ` (${profitabilityTotals.profitRate.toFixed(1)}%)` : null}
                      </span>
                    )}
                  </div>
                </>
              ) : (
                <div className="rounded-xl border border-dashed border-border bg-slate-50/60 px-4 py-10 text-center text-sm text-text-muted">
                  Karlılık hesaplamak için satış satırlarına malzeme ve pozitif miktar girin.
                </div>
              )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-t border-border bg-white px-5 py-3">
              <Button type="button" variant="secondary" size="sm" onClick={() => setShowProfitability(false)}>
                Kapat
              </Button>
            </div>
          </Card>
        </div>
      ) : null}

      <QuoteSearchHelpDialog
        open={quoteSearchOpen}
        onClose={() => setQuoteSearchOpen(false)}
        partners={partners}
        onSelect={(rec: SavedQuoteRecord) => {
          applyLinkedQuoteRecord(rec);
          setQuoteSearchOpen(false);
        }}
      />

      <PartnerPickModal
        open={partnerAdvPickOpen}
        onClose={() => setPartnerAdvPickOpen(false)}
        title="Müşteri seç — gelişmiş arama"
        partners={customers}
        branches={branches}
        currentBranchId={branchId}
        fieldClass={qField}
        disabled={headerDis}
        initialSearchSeed={partnerQuery.trim() ? partnerQuery : selectedPartnerSummary}
        onSelect={(p) => {
          setPartnerId(p.id);
          setDueDateManual(false);
          setAddressDetailText('');
          setAddressSelectionIndex('');
          setPartnerMenuOpen(false);
          setPartnerAdvPickOpen(false);
          setPartnerQuery(`${p.code} ${cariPartnerQuerySuffix(p)}`.trim());
        }}
      />

      <ReturnableInvoiceSearchHelpDialog
        open={returnInvoiceSearchOpen}
        onClose={() => setReturnInvoiceSearchOpen(false)}
        partners={partners}
        onSelect={(inv) => {
          void handleReturnSourceInvoicePicked(inv);
        }}
      />

      <MaterialSearchHelpDialog
        open={materialShOpen}
        materials={sortedMaterials}
        onClose={closeMaterialSearchHelp}
        onSelect={handleMaterialSearchHelpPick}
      />


      <ConfirmDialog
        open={orderCreateConfirmOpen}
        title="Siparişi oluştur"
        description={
          inactiveBomProductionNames.length > 0
            ? `UYARI: Şu üretim tipli malzeme(ler)in aktif (ACTIVE) BOM'u yok: ${inactiveBomProductionNames.join(', ')}. ` +
              'Bu haliyle sipariş ONAYLANAMAZ (üretim emri oluşmaz). Önce ilgili ürün ağacını (BOM) aktif edin. ' +
              'Sipariş yine de taslak olarak kaydedilsin mi?'
            : 'Sipariş kaydı oluşturulacak. Bilgileri kontrol ettiniz mi?'
        }
        confirmLabel="Kaydet"
        cancelLabel="Vazgeç"
        tone={inactiveBomProductionNames.length > 0 ? 'danger' : 'primary'}
        onClose={() => setOrderCreateConfirmOpen(false)}
        onConfirm={() => {
          setOrderCreateConfirmOpen(false);
          runSaveAfterOrderCreateConfirmRef.current = true;
          void saveOrder();
        }}
      />

      <SalesLossWarningDialog
        open={lossWarningOpen}
        lossRows={lossRows}
        saving={orderSaving}
        onCancel={() => setLossWarningOpen(false)}
        onConfirm={() => {
          setLossWarningOpen(false);
          runSaveAfterOrderCreateConfirmRef.current = true;
          void saveOrder({ skipLossWarn: true });
        }}
      />

      <ConfirmDialog
        open={orderCancelConfirmOpen}
        title="Onay iptal edilsin mi?"
        description="Sipariş tekrar taslak durumuna alınır. Teslimat veya fatura oluşmuşsa işlem yapılmaz. Bağlı SAS'a dönüşmemiş satın alma talepleri ve bekleyen planlı üretim emirleri sıfırlanır."
        confirmLabel="Onay iptal et"
        cancelLabel="Vazgeç"
        tone="danger"
        loading={orderActionLoading}
        onConfirm={() => void cancelOrder()}
        onClose={() => {
          if (orderActionLoading) return;
          setOrderCancelConfirmOpen(false);
        }}
      />

      <SalesFlowActionPopup
        open={flowPopup != null}
        message={flowPopup?.message ?? ''}
        actions={flowPopup?.actions ?? []}
        onClose={() => setFlowPopup(null)}
      />

      {requirementPlanPopupOrderId ? (
        <div
          className="fixed inset-0 z-[140] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-[1px]"
          role="presentation"
          onClick={() => setRequirementPlanPopupOrderId(null)}
        >
          <Card
            noPadding
            className="flex max-h-[92vh] w-full max-w-[min(96vw,1420px)] flex-col overflow-hidden rounded-2xl border border-border bg-white shadow-[0_30px_80px_rgba(2,8,23,0.35)]"
            role="dialog"
            aria-modal="true"
            aria-labelledby="req-plan-popup-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-border bg-gradient-to-r from-primary-soft/60 to-white px-4 py-3">
              <div>
                <h2 id="req-plan-popup-title" className="text-sm font-semibold text-text-heading">
                  Satınalma / üretim ihtiyaç popup
                </h2>
                <p className="text-[11px] text-text-muted">Sipariş onayında SAT ve planlı üretim emirleri otomatik oluşturulur.</p>
              </div>
              <button
                type="button"
                className="flex h-9 w-9 items-center justify-center rounded-lg border border-border bg-white text-text-muted hover:bg-slate-50 hover:text-text-heading"
                onClick={() => setRequirementPlanPopupOrderId(null)}
                aria-label="Kapat"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4">
              <SalesRequirementPlanView orderId={requirementPlanPopupOrderId} embedded />
            </div>
          </Card>
        </div>
      ) : null}

      <ConfirmDialog
        open={orderHardDeleteOpen}
        title="Satış siparişini sil"
        description="Kayıt kalıcı olarak kaldırılır. Satış faturası veya post edilmiş teslimat yoksa işlem tamamlanır; taslak irsaliyeler silinir, açık stok rezervasyonları serbest bırakılır."
        confirmLabel="Siparişi sil"
        cancelLabel="Vazgeç"
        tone="danger"
        loading={orderHardDeleteLoading}
        onConfirm={() => {
          if (!loadedOrderId) return;
          const id = loadedOrderId;
          setOrderHardDeleteLoading(true);
          setFormError('');
          void deleteSalesOrder(id)
            .then(() => {
              setOrderHardDeleteOpen(false);
              resetToNewDraft();
              router.replace('/dashboard/sales/siparis');
              window.setTimeout(() => setSuccess('Satış siparişi silindi.'), 0);
              setFlowPopup({
                message: 'Sipariş silindi.',
                actions: [{ label: 'Sipariş listesi', href: '/dashboard/sales/siparis-listesi' }],
              });
            })
            .catch((e) => {
              setFormError(getAxiosErrorMessage(e as AxiosError));
            })
            .finally(() => setOrderHardDeleteLoading(false));
        }}
        onClose={() => {
          if (orderHardDeleteLoading) return;
          setOrderHardDeleteOpen(false);
        }}
      />
    </form>
  );
}
