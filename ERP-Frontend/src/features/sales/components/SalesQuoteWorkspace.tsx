'use client';

import { useCallback, useEffect, useMemo, useRef, useState, Fragment } from 'react';
import Link from 'next/link';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import {
  BarChart3,
  ChevronDown,
  ChevronRight,
  Copy,
  Eye,
  Loader2,
  Pencil,
  Plus,
  Save,
  Search,
  Trash2,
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
import { workspaceLinesDisplayTree, visibleWorkspaceTreeRows, mergeWorkspaceLinesWithOrderMetrics } from '@/features/sales/utils/salesOrderLineTree';
import {
  MATERIAL_COMBO_MIN_CHARS,
  filterMaterialsByComboInput,
  normalizeMaterialComboQuery,
} from '@/features/sales/utils/salesMaterialCombo';
import {
  getGeneralExchangeRatesByDate,
  getSalesOrder,
  listSalesDeliveries,
  listSalesOrdersFlowSummary,
  type SalesOrderFlowSummaryItem,
} from '@/features/sales/services/salesApi';
import { findFlowSummaryByQuoteRef, normalizeQuoteRefKey } from '@/features/sales/utils/salesFlowDocumentResolve';
import {
  applyQuoteSnapshot,
  emptyQuoteLine,
  isWorkspaceLinePayloadRow,
  snapshotFromState,
  todayIsoDate,
  type QuoteWorkspaceLineDraft,
} from '@/features/sales/utils/quoteSnapshotApply';
import {
  deleteQuote,
  duplicateQuote,
  loadQuoteIndex,
  type QuoteStatus,
  QUOTE_STATUS_LABELS,
  upsertQuote,
  type SavedQuoteRecord,
} from '@/features/sales/utils/quoteStorage';
import {
  printQuoteDocument,
  type QuotePrintLineRow,
  type QuotePrintExchangeRow,
  QUOTE_PRINT_COMPANY_DEFAULT,
  QUOTE_PRINT_TERMS_DEFAULT,
  QUOTE_PRINT_BANK_DEFAULT,
} from '@/features/sales/utils/quotePrint';
import { partnerAddressRowToSnapshot } from '@/features/sales/utils/partnerAddressSnapshot';
import { cn } from '@/utils/cn';
import { randomUUID } from '@/utils/randomUUID';
import {
  reserveNextQuoteNumber,
  bumpDocumentSequenceFromExisting,
} from '@/features/sales/utils/documentNumbering';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import { PartnerInsightCard } from '@/features/sales/components/workspace/PartnerInsightCard';
import { WorkspaceFooter } from '@/features/sales/components/workspace/WorkspaceFooter';
import { SALES_FOOTER_PRIMARY_LINK } from '@/features/sales/components/workspace/salesWorkspaceFooterClasses';
import {
  SalesFooterListLink,
  SalesFooterMetric,
  SalesFooterPrintPdfButton,
  SalesFooterProfitabilityButton,
  WorkspaceFooterActionsSection,
  WorkspaceFooterTotalsSection,
} from '@/features/sales/components/workspace/SalesFooterPresetButtons';
import { SalesFlowLinks, type SalesFlowNavMode } from '@/features/sales/components/workspace/SalesFlowLinks';
import { WorkspaceTopbar } from '@/features/sales/components/workspace/WorkspaceTopbar';
import { SalesViewBannerStack } from '@/features/sales/components/workspace/SalesViewBannerStack';
import {
  SalesFlowActionPopup,
  type SalesFlowPopupAction,
} from '@/features/sales/components/workspace/SalesFlowActionPopup';
import { SALES_VIEW_TABLE_CLASS } from '@/features/sales/components/workspace/salesViewLineTableClasses';
import { MaterialSearchHelpDialog } from '@/features/sales/components/MaterialSearchHelpDialog';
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

/** Teklif müşteri öneri kutusu — sipariş ekranıyla aynı: cari fiş `partnerQuickFilterRows` süzümü + Listeyi genişlet. */
const PARTNER_QUICK_INITIAL_LIMIT = 40;
const PARTNER_QUICK_EXPAND_STEP = 40;

/** Mockup (asset_08) Field/Card stilleri ile birebir */
const qField =
  'h-9 w-full rounded-lg border border-border bg-[#f1f5f9] px-3 text-[13px] text-text-heading shadow-[inset_0_1px_1px_rgba(15,23,42,0.03)] outline-none transition-[border,box-shadow,background] focus:border-primary/50 focus:bg-white focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)] disabled:opacity-60';
const qLabel = 'text-[11px] font-medium tracking-[0.02em] text-text-body';
const qCard = 'overflow-hidden rounded-[14px] border border-border bg-white shadow-[var(--shadow-soft)]';
const qCardHead = 'flex items-center gap-3 border-b border-border-soft bg-slate-50/50 px-[18px] py-3';
const qCardHeadTitle = 'text-[13.5px] font-semibold text-text-heading';
const CURRENCY_OPTIONS = ['TRY', 'USD', 'EUR', 'GBP'] as const;
const TAX_RATE_OPTIONS = ['0', '1', '8', '10', '18', '20'] as const;
const MAX_EXCHANGE_RATE_FALLBACK_DAYS = 7;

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

/** Alt bileşen düzenleme taslağı — BOM bileşenlerinin adet & birim tutarı düzenlenebilir. */
type BomComponentPriceDraft = {
  material_id: string;
  material_number: string;
  material_name: string;
  quantity: string;
  unit_label: string;
  unit_price: string;
};

type LineDraft = QuoteWorkspaceLineDraft;


type Props = {
  loadingRefs: boolean;
  partners: PartnerResponse[];
  materials: MaterialResponse[];
  units: UnitOfMeasureResponse[];
  warehouses: WarehouseResponse[];
  /** URL ?id= ile açılan kayıt */
  initialQuoteId?: string | null;
  /** ?mode=view salt okunur */
  mode?: 'edit' | 'view';
};

function quoteStatusTone(status: QuoteStatus): 'info' | 'success' | 'warning' | 'danger' | 'default' {
  if (status === 'WON') return 'success';
  if (status === 'LOST') return 'danger';
  if (status === 'EXPIRED') return 'warning';
  if (status === 'CONVERTED') return 'default';
  return 'info';
}

export function SalesQuoteWorkspace({
  loadingRefs,
  partners,
  materials,
  units,
  warehouses,
  initialQuoteId = null,
  mode = 'edit',
}: Props) {
  const router = useRouter();
  const pathname = usePathname();
  const urlSearch = useSearchParams();
  const returnToTeklif = useMemo(() => {
    const q = urlSearch.toString();
    const base = pathname?.startsWith('/') ? pathname : '/dashboard/sales/teklif';
    return q ? `${base}?${q}` : base;
  }, [pathname, urlSearch]);
  const readOnlyByMode = mode === 'view';
  const customers = useMemo(() => partners.filter((p) => p.roles?.is_customer), [partners]);

  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [quoteId, setQuoteId] = useState(() => randomUUID());
  const [quoteName, setQuoteName] = useState('');
  const [status, setStatus] = useState<QuoteStatus>('DRAFT');
  const urlIdPrevRef = useRef<string | undefined>(undefined);
  const branchSelectRef = useRef<HTMLSelectElement | null>(null);
  const warehouseSelectRef = useRef<HTMLSelectElement | null>(null);
  const partnerComboWrapRef = useRef<HTMLDivElement | null>(null);
  const partnerComboInputRef = useRef<HTMLInputElement | null>(null);
  /** Siparişe aktar doğrulamasında eksik alanı odakla/görünür yap. */
  const deliveryPolicyRef = useRef<HTMLButtonElement | null>(null);
  const exchangeRateRef = useRef<HTMLInputElement | null>(null);
  const linesSectionRef = useRef<HTMLDivElement | null>(null);
  const [partnerMenuOpen, setPartnerMenuOpen] = useState(false);
  const [partnerQuery, setPartnerQuery] = useState('');
  const [partnerQuickVisibleCount, setPartnerQuickVisibleCount] = useState(PARTNER_QUICK_INITIAL_LIMIT);
  const [prevPartnerQuery, setPrevPartnerQuery] = useState('');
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
  const [quoteValidUntil, setQuoteValidUntil] = useState('');
  const [currency, setCurrency] = useState('TRY');
  const [exchangeRateToTry, setExchangeRateToTry] = useState('');
  const [manualExchangeRate, setManualExchangeRate] = useState(false);
  const [exchangeNote, setExchangeNote] = useState('');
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
  const [quoteLinkedFlow, setQuoteLinkedFlow] = useState<SalesOrderFlowSummaryItem | null>(null);
  const [quoteFlowFirstDeliveryId, setQuoteFlowFirstDeliveryId] = useState<string | null>(null);
  const [quoteFlowResolving, setQuoteFlowResolving] = useState(false);
  const [lines, setLines] = useState<LineDraft[]>([emptyQuoteLine()]);
  const [materialSearchByLine, setMaterialSearchByLine] = useState<Record<string, string>>({});
  /** Malzeme canlı arama: hangi satırın açılır listesi açık (3+ karakter sonrası). */
  const [materialMenuOpenKey, setMaterialMenuOpenKey] = useState<string | null>(null);
  const [materialShOpen, setMaterialShOpen] = useState(false);
  const materialShLineRef = useRef<string | null>(null);
  const [expandedLineKeys, setExpandedLineKeys] = useState<Record<string, boolean>>({});
  const [bomByLineKey, setBomByLineKey] = useState<Record<string, LineBomState>>({});
  /** Satır bazlı BOM alt-bileşen düzenleme taslakları (adet + birim tutar). */
  const [bomComponentDraftsByLineKey, setBomComponentDraftsByLineKey] = useState<
    Record<string, BomComponentPriceDraft[]>
  >({});
  /** Malzeme bazlı "paket veya BOM içeriyor mu" — alt bileşen detay butonunun görünürlüğü için. Paketler `bundle_type` ile senkron, diğerleri tek seferlik BOM lookup ile çözülür. */
  const [materialBomPresence, setMaterialBomPresence] = useState<Record<string, boolean>>({});

  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [flowPopup, setFlowPopup] = useState<{ message: string; actions: SalesFlowPopupAction[] } | null>(null);
  const [showProfitability, setShowProfitability] = useState(false);
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false);
  /** Zararına satış uyarı popup'ı (kaydet sırasında). */
  const [lossWarningOpen, setLossWarningOpen] = useState(false);
  const [generalRatesData, setGeneralRatesData] = useState<ExchangeRateDatePayload | null>(null);
  const [generalRatesLoading, setGeneralRatesLoading] = useState(false);
  const [generalRatesError, setGeneralRatesError] = useState('');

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

  const selectedPartnerSummary = useMemo(() => {
    const p = customers.find((x) => x.id === partnerId);
    if (!p) return '';
    return `${p.code} — ${partnerDisplayName(p)}`;
  }, [customers, partnerId]);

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

  useEffect(() => {
    void listBranches()
      .then(setBranches)
      .catch(() => setBranches([]));
  }, []);

  /** Bu teklif no ile eşleşen sipariş / teslimat / fatura (ekran üstü geçişler). */
  useEffect(() => {
    const lookupRef =
      normalizeQuoteRefKey(documentNo) || normalizeQuoteRefKey(referenceNo);
    if (!partnerId.trim() || !lookupRef) {
      /* eslint-disable react-hooks/set-state-in-effect -- geçersiz girişte (boş cari/ref) async ile dolan akış state'ini temizle; türetilemez */
      setQuoteLinkedFlow(null);
      setQuoteFlowFirstDeliveryId(null);
      /* eslint-enable react-hooks/set-state-in-effect */
      return;
    }
    let cancelled = false;
    setQuoteFlowResolving(true);
    void listSalesOrdersFlowSummary({ partner_id: partnerId, limit: 400 })
      .then(async (rows) => {
        if (cancelled) return;
        const order = findFlowSummaryByQuoteRef(rows, lookupRef, orderDate);
        if (!order) {
          setQuoteLinkedFlow(null);
          setQuoteFlowFirstDeliveryId(null);
          return;
        }
        setQuoteLinkedFlow(order);
        if (order.posted_delivery_count > 0) {
          try {
            const dels = await listSalesDeliveries({ sales_order_id: order.id, status: 'POSTED', limit: 1 });
            if (cancelled) return;
            setQuoteFlowFirstDeliveryId(dels[0]?.id ?? null);
          } catch {
            if (!cancelled) setQuoteFlowFirstDeliveryId(null);
          }
        } else {
          setQuoteFlowFirstDeliveryId(null);
        }
      })
      .catch(() => {
        if (!cancelled) {
          setQuoteLinkedFlow(null);
          setQuoteFlowFirstDeliveryId(null);
        }
      })
      .finally(() => {
        if (!cancelled) setQuoteFlowResolving(false);
      });
    return () => {
      cancelled = true;
    };
  }, [partnerId, documentNo, referenceNo, orderDate]);

  /** Bağlı sipariş varsa sipariş / teslim / faturalanan miktarlarını satırlara taşır. */
  useEffect(() => {
    const oid = quoteLinkedFlow?.id?.trim();
    if (!oid) return;
    let cancelled = false;
    void getSalesOrder(oid)
      .then((ord) => {
        if (cancelled) return;
        setLines((prev) => mergeWorkspaceLinesWithOrderMetrics(prev, ord));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [quoteLinkedFlow?.id]);

  /** Hub’da yerel durum gecikse bile düzenle URL’siyle açıldıysa, sipariş varsa görüntüle moduna geç. */
  useEffect(() => {
    if (mode === 'view') return;
    const id = initialQuoteId?.trim();
    if (!id) return;
    const lookupKey = normalizeQuoteRefKey(documentNo) || normalizeQuoteRefKey(referenceNo);
    const pid = partnerId.trim();
    if (!pid || !lookupKey) return;
    let cancelled = false;
    void listSalesOrdersFlowSummary({ partner_id: pid, limit: 400 }).then((rows) => {
      if (cancelled) return;
      if (findFlowSummaryByQuoteRef(rows, lookupKey, orderDate)) {
        router.replace(`/dashboard/sales/teklif?id=${encodeURIComponent(id)}&mode=view`);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [mode, initialQuoteId, partnerId, documentNo, referenceNo, orderDate, router]);

  /** Yerel CONVERTED veya sunucuda bağlı sipariş varsa düzenle URL'ini görüntüle moduna çevir. */
  useEffect(() => {
    if (mode === 'view') return;
    const id = initialQuoteId?.trim();
    if (!id) return;
    if (status !== 'CONVERTED' && !quoteLinkedFlow) return;
    router.replace(`/dashboard/sales/teklif?id=${encodeURIComponent(id)}&mode=view`);
  }, [mode, initialQuoteId, status, quoteLinkedFlow, router]);

  /** Yeni teklifte varsayılan şube: `is_default`, yoksa sıralı ilk aktif şube. */
  useEffect(() => {
    if (initialQuoteId?.trim()) return;
    if (branchId.trim()) return;
    const active = branches.filter((b) => b.is_active);
    if (!active.length) return;
    const def = active.find((b) => b.is_default) ?? [...active].sort((a, b) => a.sort_order - b.sort_order)[0];
    // Async yüklenen şubelerden varsayılanı seç; kullanıcı boş seçeneğe düşürünce de geri yaz (reaktif sync, türetilemez).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if (def) setBranchId(def.id);
  }, [branches, initialQuoteId, branchId]);

  /** Şubeye göre varsayılan depo: `is_default`, yoksa ilk aktif depo. */
  useEffect(() => {
    if (!branchId.trim()) return;
    const list = warehouses.filter((w) => w.is_active && w.branch_id === branchId);
    if (!list.length) return;
    const needPick = !warehouseId.trim() || !list.some((w) => w.id === warehouseId);
    if (needPick) {
      const pick = list.find((w) => w.is_default) ?? list[0];
      // Şube değişince / depo prop'u geç gelince o şubenin varsayılan deposunu seç (reaktif sync, türetilemez).
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (pick) setWarehouseId(pick.id);
    }
  }, [branchId, warehouses, warehouseId]);

  useEffect(() => {
    if (!orderDate) {
      /* eslint-disable react-hooks/set-state-in-effect -- tarih boşken async ile dolan kur state'ini temizle; türetilemez */
      setGeneralRatesData(null);
      setGeneralRatesError('');
      /* eslint-enable react-hooks/set-state-in-effect */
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
      /* eslint-disable react-hooks/set-state-in-effect -- cari boşken async ile dolan cari/adres state'ini temizle; türetilemez */
      setPartnerDetail(null);
      setAddressSelectionIndex('');
      setAddressOptions([]);
      /* eslint-enable react-hooks/set-state-in-effect */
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
      /* eslint-disable react-hooks/set-state-in-effect -- cari boşken async ile dolan bakiye state'ini temizle; türetilemez */
      setVoucherBalance(null);
      setBalanceLoading(false);
      /* eslint-enable react-hooks/set-state-in-effect */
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

  // Arama metni değişince "daha fazla göster" sayacını başa al. Effect yerine
  // render sırasında önceki-değer karşılaştırması (React'in önerdiği kalıp) —
  // cascading render yok, set-state-in-effect uyarısı oluşmaz.
  if (partnerQuery !== prevPartnerQuery) {
    setPrevPartnerQuery(partnerQuery);
    setPartnerQuickVisibleCount(PARTNER_QUICK_INITIAL_LIMIT);
  }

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
    if (readOnlyByMode || status === 'CONVERTED') return;
    if (dueDateManual) return;
    if (!partnerId.trim()) return;
    const p = customers.find((x) => x.id === partnerId);
    const term = Number(p?.customer?.sales_term_days ?? partnerDetail?.customer?.sales_term_days ?? 0);
    if (!Number.isFinite(term) || term < 0) return;
    // Termin = sipariş tarihi + cari vade gün sayısı; async yüklenen partnerDetail'e bağlı, elle düzenleme korunur (reaktif sync).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setDueDate(addDaysToIso(orderDate, Math.floor(term)));
  }, [readOnlyByMode, status, dueDateManual, customers, orderDate, partnerDetail?.customer?.sales_term_days, partnerId]);

  const onAddressSelectChange = (key: string) => {
    setAddressSelectionIndex(key);
    const o = addressOptions.find((x) => x.key === key);
    if (o) setAddressDetailText(o.snapshot);
  };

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
    /* eslint-disable react-hooks/set-state-in-effect -- döviz/kur senkronizasyonu: TRY'de sıfırla, aksi halde async yüklenen genel kuru otomatik uygula (manuel düzenleme korunur); türetilemez */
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
    /* eslint-enable react-hooks/set-state-in-effect */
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

  const handlePrintQuote = useCallback(() => {
    const cur = currency.toUpperCase();
    /** 4A satır hücreleri sembolsüz (ör. "1.250,00"). */
    const plainMoney = (v: number) =>
      Number.isFinite(v) ? v.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '—';
    const printLines: QuotePrintLineRow[] = [];
    const vatRates = new Set<number>();
    let n = 0;
    for (const line of lines) {
      if (!line.material_id || !line.unit_of_measure_id || !isWorkspaceLinePayloadRow(line)) continue;
      const mat = materialById.get(line.material_id);
      const qty = parseNum(line.quantity) ?? 0;
      if (qty <= 0) continue;
      n += 1;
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
      vatRates.add(vatP);
      const gross = lineGrossExVat(qty, unitEx);
      const discPct = parseNum(line.line_discount_percent);
      const discAmt = parseNum(line.line_discount_amount);
      const netAfter = applyLineDiscounts(gross, discPct, discAmt);
      let discountDisplay = '–';
      if (discPct != null && discPct > 0) {
        discountDisplay = `%${formatPercentInput(String(discPct))}`;
      } else if (discAmt != null && discAmt > 0) {
        discountDisplay = plainMoney(discAmt);
      }
      const uom = units.find((u) => u.id === line.unit_of_measure_id)?.code ?? '—';
      printLines.push({
        lineNo: n,
        materialName: mat?.name ?? '',
        materialCode: mat?.material_number ?? '',
        qty: line.quantity,
        uom,
        unitPriceEx: plainMoney(unitEx),
        discountDisplay,
        lineNetEx: plainMoney(netAfter),
      });
    }
    if (!printLines.length) {
      setFormError('Yazdırmak için en az bir geçerli satır girin.');
      setSuccess('');
      return;
    }
    setFormError('');

    const vatLabel = vatRates.size === 1 ? `KDV %${formatPercentInput(String([...vatRates][0]))}` : 'KDV';

    // Kur bilgileri (KUR BİLGİLERİ) — TCMB genel kur tablosundan USD/EUR/GBP.
    const exchangeRows: QuotePrintExchangeRow[] = [];
    for (const code of ['USD', 'EUR', 'GBP'] as const) {
      const rate = generalRatesByCurrency.get(code);
      if (rate != null && rate > 0) {
        exchangeRows.push({
          pair: `${code}/TRY`,
          value: rate.toLocaleString('tr-TR', { minimumFractionDigits: 4, maximumFractionDigits: 4 }),
        });
      }
    }
    const rd = generalRatesData?.resolved_date;
    const rdTr = rd && /^\d{4}-\d{2}-\d{2}$/.test(rd) ? `${rd.slice(8, 10)}.${rd.slice(5, 7)}.${rd.slice(0, 4)}` : rd;
    const exchangeLabel = rdTr ? `KUR BİLGİLERİ · TCMB ${rdTr}` : 'KUR BİLGİLERİ';

    // Müşteri (SAYIN) künyesi — tek satır: adres · VKN/TCKN · cari kod.
    const customerName =
      partnerDetail?.legal_name || partnerDetail?.search_name || selectedPartnerSummary || '—';
    const subParts = [
      addressDetailText.trim().replace(/\s*\n\s*/g, ' · '),
      partnerDetail?.tax_id ? `VKN/TCKN ${partnerDetail.tax_id}` : '',
      partnerDetail?.code ? `Cari ${partnerDetail.code}` : '',
    ].filter((x) => x && x.trim());

    printQuoteDocument({
      companyName: QUOTE_PRINT_COMPANY_DEFAULT.name,
      companyLines: QUOTE_PRINT_COMPANY_DEFAULT.lines,
      title: 'TEKLİF',
      quoteNo: documentNo.trim() || '—',
      quoteDate: orderDate,
      validUntil: quoteValidUntil.trim() || '—',
      currency: cur,
      customerName,
      customerSubLine: subParts.join(' · ') || '—',
      lines: printLines,
      exchangeLabel,
      exchangeRows,
      subtotalEx: formatMoneyTr(totalsInput.subtotalEx, currency),
      discountTotal: formatMoneyTr(totalsInput.lineLevelDiscountEx + totalsInput.headerDiscountEx, currency),
      discountIsZero: totalsInput.lineLevelDiscountEx + totalsInput.headerDiscountEx <= 0,
      otvTotal: totalsInput.otvTotal > 0 ? formatMoneyTr(totalsInput.otvTotal, currency) : undefined,
      vatLabel,
      vatTotal: formatMoneyTr(totalsInput.vatTotal, currency),
      grandTotal: formatMoneyTr(totalsInput.grandIncVat, currency),
      descriptionText: [QUOTE_PRINT_TERMS_DEFAULT.description, notes.trim(), referenceNo.trim() ? `Ref: ${referenceNo.trim()}` : '']
        .filter(Boolean)
        .join(' '),
      paymentText: QUOTE_PRINT_TERMS_DEFAULT.payment,
      deliveryText: QUOTE_PRINT_TERMS_DEFAULT.delivery,
      bankHeaderRight: QUOTE_PRINT_BANK_DEFAULT.headerRight,
      bankAccounts: QUOTE_PRINT_BANK_DEFAULT.accounts,
      preparedByLabel: 'Hazırlayan',
      authorizedLabel: 'Yetkili İmza & Kaşe',
    });
  }, [
    lines,
    materialById,
    units,
    totalsInput,
    partnerDetail,
    selectedPartnerSummary,
    addressDetailText,
    documentNo,
    orderDate,
    quoteValidUntil,
    currency,
    notes,
    referenceNo,
    generalRatesByCurrency,
    generalRatesData,
  ]);

  const applyFromRecord = useCallback((rec: SavedQuoteRecord) => {
    setQuoteId(rec.id);
    setQuoteName(rec.name);
    setStatus(rec.status);
    setPartnerMenuOpen(false);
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
      setQuoteValidUntil,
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
    const resolvedQuoteNo = rec.snapshot.document_no?.trim() || rec.quote_no?.trim();
    if (resolvedQuoteNo) {
      setDocumentNo(resolvedQuoteNo);
      bumpDocumentSequenceFromExisting('quote', resolvedQuoteNo);
    } else {
      setDocumentNo('');
    }
    setExpandedLineKeys({});
    setBomByLineKey({});
    setBomComponentDraftsByLineKey({});
    setDueDateManual(true);
  }, []);

  const resetToNewDraft = useCallback(() => {
    setQuoteId(randomUUID());
    setQuoteName('');
    setStatus('DRAFT');
    setBranchId('');
    setPartnerId('');
    setPartnerMenuOpen(false);
    setPartnerQuery('');
    setPartnerDetail(null);
    setOrderDate(todayIsoDate());
    setDueDate('');
    setDueDateManual(false);
    setQuoteValidUntil('');
    setCurrency('TRY');
    setExchangeRateToTry('');
    setExchangeNote('');
    setDocumentNo('');
    setReferenceNo('');
    setWarehouseId('');
    setDeliveryPolicy('');
    setManualExchangeRate(false);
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
    setBomComponentDraftsByLineKey({});
    setFormError('');
  }, []);

  useEffect(() => {
    /* eslint-disable react-hooks/set-state-in-effect -- yerel kayıttan teklif yükleme / yeni taslağa sıfırlama: id (URL) değişince dış veriyi state'e taşır, türetilemez */
    const id = initialQuoteId?.trim() || null;
    if (id) {
      const rec = loadQuoteIndex().find((r) => r.id === id);
      if (rec) {
        applyFromRecord(rec);
        setSuccess('Teklif yüklendi.');
        setFormError('');
      } else {
        setFormError('Teklif bulunamadı (yerel kayıt).');
      }
      urlIdPrevRef.current = id;
      return;
    }
    if (urlIdPrevRef.current !== undefined) {
      resetToNewDraft();
      setSuccess('Yeni teklif taslağı.');
    }
    urlIdPrevRef.current = undefined;
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [initialQuoteId, applyFromRecord, resetToNewDraft]);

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

  const blurBomComponentDraftField = (lineKey: string, materialId: string, field: 'quantity' | 'unit_price') => {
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

  const saveLocalQuote = (opts?: { skipLossWarn?: boolean }) => {
    if (!branchId.trim()) {
      setFormError('Kayıt için şube seçin.');
      setSuccess('');
      branchSelectRef.current?.focus();
      return;
    }
    const hasNonServiceLine = lines.some((l) => l.material_id && !isServiceMaterial(materialById.get(l.material_id)));
    if (!warehouseId.trim() && hasNonServiceLine) {
      setFormError('Kayıt için depo seçin.');
      setSuccess('');
      warehouseSelectRef.current?.focus();
      return;
    }
    if (!partnerId.trim()) {
      setFormError('Kayıt için müşteri seçin.');
      setSuccess('');
      partnerComboInputRef.current?.focus();
      return;
    }
    if (!opts?.skipLossWarn && lossRows.length > 0) {
      setLossWarningOpen(true);
      return;
    }
    const currentNo = documentNo.trim();
    const resolvedQuoteNo = /^1\d{7}$/.test(currentNo) ? currentNo : reserveNextQuoteNumber();
    if (currentNo !== resolvedQuoteNo) {
      setDocumentNo(resolvedQuoteNo);
    }
    bumpDocumentSequenceFromExisting('quote', resolvedQuoteNo);
    setFormError('');
    const snap = snapshotFromState({
      branchId,
      partnerId,
      orderDate,
      dueDate,
      quoteValidUntil,
      currency,
      exchangeRateToTry,
      exchangeNote,
      documentNo: resolvedQuoteNo,
      referenceNo,
      warehouseId,
      deliveryPolicy: deliveryPolicy || 'REQUIRED',
      headerDiscountType,
      headerDiscountValue,
      specialCaseCode,
      specialCaseNote,
      notes,
      addressSelectionIndex,
      addressDetailText,
      lines,
    });
    const name =
      quoteName.trim() ||
      (resolvedQuoteNo ? `Teklif ${resolvedQuoteNo}` : `Teklif ${new Date().toLocaleDateString('tr-TR')}`);
    const existing = loadQuoteIndex().find((x) => x.id === quoteId);
    const isVersionedChange = Boolean(existing?.quote_no);
    const nextVersion = isVersionedChange ? (existing?.version ?? 1) + 1 : (existing?.version ?? 1);
    const rec: SavedQuoteRecord = {
      id: quoteId,
      quote_no: resolvedQuoteNo,
      name,
      status,
      updated_at: new Date().toISOString(),
      snapshot: snap,
      parent_quote_id: existing?.parent_quote_id,
      version: nextVersion,
      revision_note: existing?.revision_note,
    };
    upsertQuote(rec);
    router.replace(`/dashboard/sales/teklif?id=${encodeURIComponent(rec.id)}`);
    setSuccess(isVersionedChange ? `Teklif değiştirildi (v${nextVersion}).` : 'Teklif yaratıldı.');
    setFlowPopup({
      message: isVersionedChange ? 'Teklif güncellendi.' : 'Teklif kaydedildi.',
      actions: [
        { label: 'Teklifi aç', href: `/dashboard/sales/teklif?id=${encodeURIComponent(rec.id)}&mode=view`, variant: 'primary' },
      ],
    });
  };

  const newQuote = () => {
    resetToNewDraft();
    setSuccess('Yeni teklif taslağı.');
    router.replace('/dashboard/sales/teklif');
  };

  const performDeleteQuote = () => {
    if (!loadQuoteIndex().some((r) => r.id === quoteId)) return;
    deleteQuote(quoteId);
    resetToNewDraft();
    setSuccess('Teklif silindi.');
    setFlowPopup({
      message: 'Teklif silindi.',
      actions: [{ label: 'Teklif listesi', href: '/dashboard/sales/teklif-listesi?tab=quote' }],
    });
    setDeleteConfirmOpen(false);
    router.replace('/dashboard/sales/teklif');
  };

  const duplicateCurrentQuote = () => {
    const copied = duplicateQuote(quoteId);
    if (!copied) {
      setFormError('Kopyalanacak kayıt bulunamadı.');
      setSuccess('');
      return;
    }
    setSuccess(`Teklif kopyalandı. Yeni taslak: ${copied.snapshot.reference_no || copied.id.slice(0, 8)}`);
    setFormError('');
    router.replace(`/dashboard/sales/teklif?id=${encodeURIComponent(copied.id)}`);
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
            next.vat_rate = '';
            next.otv_rate = '';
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
              next.vat_rate = Number.isFinite(v)
                ? taxRateSelectValue(formatPercentInput(String(v)), TAX_RATE_OPTIONS)
                : '';
              const otv = parseFloat(String(mat.special_consumption_tax_rate ?? '0'));
              next.otv_rate =
                Number.isFinite(otv) && otv > 0
                  ? taxRateSelectValue(formatPercentInput(String(otv)), TAX_RATE_OPTIONS)
                  : '';
            }
          }
        }
        return next;
      }),
    );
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
    setBomComponentDraftsByLineKey((p) => {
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
  const isConverted = status === 'CONVERTED';
  const readOnly = readOnlyByMode || isConverted;
  const dis = readOnly || loadingRefs;
  const canDeletePersisted = useMemo(() => loadQuoteIndex().some((r) => r.id === quoteId), [quoteId]);
  const canDeleteQuote = canDeletePersisted && !isConverted;
  const showQuoteActions = canDeletePersisted;
  const hasQuoteNumber = /^1\d{7}$/.test(documentNo.trim());
  const quoteViewBannerItems = useMemo(() => {
    const items: { id: string; tone: 'info' | 'warning' | 'success' | 'error'; content: string }[] = [];
    if (formError) items.push({ id: 'error', tone: 'error', content: formError });
    if (success) items.push({ id: 'success', tone: 'success', content: success });
    if (isConverted || Boolean(quoteLinkedFlow)) {
      items.push({
        id: 'converted',
        tone: 'warning',
        content: 'Bu teklif siparişe aktarılmış sayılır; içerik yalnızca görüntülenebilir.',
      });
    }
    if (readOnly) {
      items.push({
        id: 'readonly',
        tone: 'info',
        content: isConverted
          ? 'Bu teklif siparişe dönüştürüldü; değişiklik yapılamaz.'
          : 'Salt okunur görünüm — düzenlemek için "Değiştir"ye basın.',
      });
    }
    return items;
  }, [formError, success, isConverted, quoteLinkedFlow, readOnly]);
  const saveButtonLabel = hasQuoteNumber ? 'Kaydet' : 'Teklifi yarat';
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
  // Deps (= [profitabilityRows]) gövdeyle birebir doğru; React Compiler `filter`'ın
  // dependency dizisinden eleman alias'lamasını çözemediği için memo'yu "koruyamıyor".
  // Manuel memo kalsın: kararlı kimlik (dialog prop'u) için gerekli, çalışma zamanında doğru.
  // eslint-disable-next-line react-hooks/preserve-manual-memoization
  const lossRows = useMemo(
    () => profitabilityRows.filter((r) => r.profitTry != null && r.profitTry < 0),
    [profitabilityRows],
  );

  const workspaceLineTreeRows = useMemo(() => workspaceLinesDisplayTree(lines), [lines]);
  const visibleWorkspaceLineRows = useMemo(
    () => visibleWorkspaceTreeRows(workspaceLineTreeRows, expandedLineKeys),
    [workspaceLineTreeRows, expandedLineKeys],
  );

  /** Paket üst kalemleri varsayılan AÇIK gelsin (alt malzeme/bileşenler görünür). Kullanıcının elle kapattığı korunur. */
  useEffect(() => {
    const pkgKeys = workspaceLineTreeRows
      .filter((r) => r.isPackageRoot && (r.packageChildCount ?? 0) > 0)
      .map((r) => r.line.key);
    if (pkgKeys.length === 0) return;
    // Yeni gelen paket köklerini varsayılan AÇIK işaretle; kullanıcının elle kapattığı korunur (funct. updater ile birleştirme).
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setExpandedLineKeys((prev) => {
      let changed = false;
      const next = { ...prev };
      for (const k of pkgKeys) {
        if (!(k in next)) {
          next[k] = true;
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [workspaceLineTreeRows]);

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
      const resolved: Array<[string, boolean]> = [];
      for (const id of probeIds) {
        try {
          const boms = await listBomsByMaterial(id);
          resolved.push([id, boms.length > 0]);
        } catch {
          resolved.push([id, false]);
        }
      }
      if (cancelled) return;
      setMaterialBomPresence((prev) => {
        const next = { ...prev };
        for (const [k, v] of resolved) next[k] = v;
        return next;
      });
    })();
    return () => {
      cancelled = true;
    };
  }, [lines, materialById, materialBomPresence]);

  const quoteFlowRow = useMemo(() => {
    const rt = returnToTeklif;
    const quoteStep: SalesFlowNavMode = { kind: 'current' };

    let orderStep: SalesFlowNavMode;
    if (quoteLinkedFlow) {
      orderStep = {
        kind: 'href',
        state: 'created',
        href: `/dashboard/sales/siparis?id=${encodeURIComponent(quoteLinkedFlow.id)}&mode=view&returnTo=${encodeURIComponent(rt)}`,
      };
    } else {
      orderStep = {
        kind: 'disabled',
        title: 'Sipariş, Sipariş listesi ekranından oluşturulur',
      };
    }

    let deliveryStep: SalesFlowNavMode;
    if (quoteLinkedFlow) {
      const deliveryCreated = quoteLinkedFlow.posted_delivery_count > 0;
      const directInvoice =
        (quoteLinkedFlow.delivery_note_policy ?? 'REQUIRED').trim().toUpperCase() === 'NOT_USED';
      if (deliveryCreated) {
        const href =
          quoteFlowFirstDeliveryId
            ? `/dashboard/sales/teslimat?orderId=${encodeURIComponent(quoteLinkedFlow.id)}&deliveryId=${encodeURIComponent(quoteFlowFirstDeliveryId)}&mode=view&returnTo=${encodeURIComponent(rt)}`
            : `/dashboard/sales/teslimat?orderId=${encodeURIComponent(quoteLinkedFlow.id)}&returnTo=${encodeURIComponent(rt)}`;
        deliveryStep = { kind: 'href', href, state: 'created' };
      } else if (directInvoice) {
        // Doğrudan fatura (irsaliyesiz): teslimat adımı kullanılmaz → pasif.
        deliveryStep = { kind: 'disabled', title: 'Doğrudan fatura: bu siparişte teslimat (irsaliye) kullanılmaz' };
      } else {
        deliveryStep = {
          kind: 'href',
          state: 'next',
          href: `/dashboard/sales/teslimat?orderId=${encodeURIComponent(quoteLinkedFlow.id)}&returnTo=${encodeURIComponent(rt)}`,
        };
      }
    } else {
      deliveryStep = { kind: 'disabled', title: 'Önce sipariş oluşturulmalı' };
    }

    let invoiceStep: SalesFlowNavMode;
    if (quoteLinkedFlow?.latest_posted_invoice_id) {
      invoiceStep = {
        kind: 'href',
        state: 'created',
        href: `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(quoteLinkedFlow.latest_posted_invoice_id)}&returnTo=${encodeURIComponent(rt)}`,
      };
    } else if (quoteLinkedFlow) {
      invoiceStep = {
        kind: 'href',
        state: 'next',
        href: `/dashboard/sales/fatura?orderId=${encodeURIComponent(quoteLinkedFlow.id)}&returnTo=${encodeURIComponent(rt)}`,
      };
    } else {
      invoiceStep = { kind: 'disabled', title: 'Sipariş olmadan fatura kesilemez' };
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
        trailingSlot={quoteFlowResolving ? <Loader2 className="h-4 w-4 animate-spin text-text-muted" aria-hidden /> : null}
      />
    );
  }, [
    returnToTeklif,
    quoteLinkedFlow,
    quoteFlowFirstDeliveryId,
    quoteFlowResolving,
  ]);

  return (
    <form
      onSubmit={(e) => e.preventDefault()}
      onKeyDown={(e) => {
        // Enter ile istemsiz native GET submit (sayfa reload → düzenleme kaybı) engellenir; textarea hariç.
        const t = e.target as HTMLElement;
        if (e.key === 'Enter' && t.tagName !== 'TEXTAREA') e.preventDefault();
      }}
      className="flex h-full min-h-0 flex-col text-[13px] leading-normal text-text-body"
    >
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-y-contain px-3 sm:px-4 lg:px-5">
      <WorkspaceTopbar
        eyebrow="SATIŞ / TEKLİF"
        title="Satış teklifi"
        subtitle="Teklif kaydı, müşteri ve satırlar. Sonraki belge adımları üst şeritteki akıştan izlenir."
        backHref="/dashboard/sales/teklif-listesi"
        backLabel="Teklif listesine dön"
        statusPills={
          <>
            <StatusPill label={QUOTE_STATUS_LABELS[status]} tone={quoteStatusTone(status)} />
            <StatusPill label={currency.toUpperCase()} tone="info" />
            {documentNo ? <StatusPill label={`Belge: ${documentNo}`} /> : null}
          </>
        }
        utilityActions={
          documentNo ? (
            <>
              <Link
                href={`/dashboard/sales/teklif?id=${encodeURIComponent(quoteId)}&mode=view`}
                title="Görüntüle"
                aria-label="Görüntüle"
                className={cn(
                  'grid h-8 w-8 place-items-center rounded-lg border transition',
                  readOnly
                    ? 'border-primary bg-primary-soft text-primary'
                    : 'border-border bg-white text-text-muted hover:bg-primary-soft hover:text-primary',
                )}
              >
                <Eye className="h-4 w-4" />
              </Link>
              {!isConverted ? (
                <Link
                  href={`/dashboard/sales/teklif?id=${encodeURIComponent(quoteId)}`}
                  title="Değiştir"
                  aria-label="Değiştir"
                  className={cn(
                    'grid h-8 w-8 place-items-center rounded-lg border transition',
                    !readOnly
                      ? 'border-primary bg-primary-soft text-primary'
                      : 'border-border bg-white text-text-muted hover:bg-primary-soft hover:text-primary',
                  )}
                >
                  <Pencil className="h-4 w-4" />
                </Link>
              ) : null}
            </>
          ) : undefined
        }
        flowLinks={quoteFlowRow}
        className="mb-4"
      />
      <SalesViewBannerStack items={quoteViewBannerItems} className="mb-4" />

      <div className="mb-4 flex flex-col gap-4 rounded-xl border border-border bg-white p-4 shadow-sm sm:flex-row sm:items-end sm:justify-between">
        <div className="min-w-0 max-w-md flex-1">
          <span className={qLabel}>Belge no</span>
          <input
            className={qField}
            value={documentNo}
            disabled
            readOnly
            placeholder="Kaydetmede otomatik atanır"
            aria-label="Belge numarası"
          />
          <p className="mt-1 text-[11px] text-text-muted">
            Teklif kaydedildiğinde 8 haneli takip numarası üretilir (<code>1xxxxxxx</code>).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill label={QUOTE_STATUS_LABELS[status]} tone={quoteStatusTone(status)} />
          <StatusPill label={currency.toUpperCase()} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px] lg:items-start">
        <div className="min-w-0 space-y-4">
          <div className={qCard}>
            <div className={qCardHead}>
              <span className={qCardHeadTitle}>Müşteri &amp; teklif bilgileri</span>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 p-[18px] lg:grid-cols-4">
              <div className="flex flex-col gap-1 lg:col-span-4">
                <span className={qLabel}>Teklif başlığı (listede görünür)</span>
                <input
                  type="text"
                  className={`${qField} font-medium`}
                  value={quoteName}
                  onChange={(e) => setQuoteName(e.target.value)}
                  placeholder="Örn. Müşteri adı — teklif"
                  disabled={dis}
                />
              </div>
              <div className="rounded-xl border-2 border-primary/40 bg-primary-soft/40 p-3 lg:col-span-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-[0.08em] text-primary">İrsaliye politikası (siparişe aktarımda) *</span>
                  {!deliveryPolicy ? (
                    <span className="rounded-md bg-amber-100 px-2 py-0.5 text-[10px] font-semibold text-amber-800">Seçim bekleniyor</span>
                  ) : null}
                </div>
                <div className="mt-2 grid gap-2 sm:grid-cols-2">
                  <button
                    ref={deliveryPolicyRef}
                    type="button"
                    onClick={() => setDeliveryPolicy('REQUIRED')}
                    disabled={dis}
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
                    disabled={dis}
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
                    disabled={dis}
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
                    disabled={dis}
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
                  <span className={qLabel}>Teklif / sipariş tarihi</span>
                  <input
                    className={qField}
                    type="date"
                    value={orderDate}
                    onChange={(e) => {
                      setOrderDate(e.target.value);
                      setDueDateManual(false);
                    }}
                    disabled={dis}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Termin</span>
                  <input
                    className={qField}
                    type="date"
                    value={dueDate}
                    onChange={(e) => {
                      setDueDate(e.target.value);
                      setDueDateManual(true);
                    }}
                    disabled={dis}
                  />
                  {customerRole?.sales_term_days != null ? (
                    <p className="text-[11px] text-text-muted">
                      Cari kartı satış vadesi: {customerRole.sales_term_days} gün (tarih alanına eklenir).
                    </p>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Geçerlilik bitişi</span>
                  <input className={qField} type="date" value={quoteValidUntil} onChange={(e) => setQuoteValidUntil(e.target.value)} disabled={dis} />
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className={qLabel}>Referans</span>
                <input className={qField} value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} disabled={dis} />
              </div>
              <div className="contents">
                <div className="flex flex-col gap-1 lg:col-span-2">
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
                          if (dis) return;
                          setPartnerMenuOpen(true);
                        }}
                        onChange={(e) => {
                          setPartnerMenuOpen(true);
                          setPartnerQuery(e.target.value);
                        }}
                        placeholder="Cari ara (kod, arama adı, ünvan, VKN)… (SH)"
                        disabled={dis}
                        autoComplete="off"
                      />
                    </div>
                    <button
                      type="button"
                      disabled={dis}
                      onClick={() => {
                        setPartnerAdvPickOpen(true);
                      }}
                      className="inline-flex shrink-0 items-center justify-center rounded-lg border border-border bg-white px-3 py-2 text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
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
                  {partnerId && !dis ? (
                    <button
                      type="button"
                      className="mt-1 w-fit text-[11px] text-primary underline-offset-2 hover:underline"
                      onClick={() => {
                        setPartnerId('');
                        setDueDateManual(false);
                        setPartnerMenuOpen(false);
                        setPartnerQuery('');
                        setAddressDetailText('');
                        setAddressSelectionIndex('');
                      }}
                    >
                      Müşteri seçimini temizle
                    </button>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1 lg:col-span-2">
                  <span className={qLabel}>Kayıtlı adres seç</span>
                  {partnerDetail && addressOptions.length > 0 ? (
                    <select
                      className={qField}
                      value={addressSelectionIndex}
                      onChange={(e) => onAddressSelectChange(e.target.value)}
                      disabled={dis}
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
              </div>
              <div className="contents">
                <div className="flex flex-col gap-1 lg:col-span-2">
                  <span className={qLabel}>Adres detayı</span>
                  <textarea
                    className={`${qField} h-auto min-h-[110px] resize-y leading-relaxed`}
                    value={addressDetailText}
                    onChange={(e) => setAddressDetailText(e.target.value)}
                    placeholder="Seçilen adres veya serbest metin."
                    disabled={dis}
                  />
                </div>
                <div className="flex flex-col gap-1 lg:col-span-2">
                  <span className={qLabel}>Genel notlar</span>
                  <textarea
                    className={`${qField} h-auto min-h-[110px] resize-y leading-relaxed`}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    disabled={dis}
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
                    disabled={dis}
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
                          disabled={dis}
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
                      dis ||
                      selectedCurrencyCode === 'TRY' ||
                      selectedCurrencyCode === 'TL' ||
                      (canAutoUseGeneralRate && !manualExchangeRate)
                    }
                    inputMode="decimal"
                  />
                  {selectedCurrencyCode !== 'TRY' && selectedCurrencyCode !== 'TL' ? (
                    <p className="text-[11px] text-text-muted">
                      {generalRatesLoading
                        ? 'Genel kur tablosu yükleniyor...'
                        : canAutoUseGeneralRate && generalRatesData
                          ? `Genel kurdan otomatik: 1 ${selectedCurrencyCode} = ${formatMoneyTr(
                              selectedCurrencyGeneralRate ?? 0,
                              'TRY',
                            )} (${generalRatesData.resolved_date}${generalRatesData.used_fallback ? ', fallback' : ''})`
                          : generalRatesError
                            ? 'Genel kur bulunamadı; manuel kur girebilirsiniz.'
                            : 'Seçili para birimi için genel kur kaydı yok; manuel kur girebilirsiniz.'}
                    </p>
                  ) : null}
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className={qLabel}>Kur notu / kaynak</span>
                <input className={qField} value={exchangeNote} onChange={(e) => setExchangeNote(e.target.value)} disabled={dis} />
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
                    disabled={dis}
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
                    disabled={dis}
                    inputMode="decimal"
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className={qLabel}>Özel durum</span>
                <select className={qField} value={specialCaseCode} onChange={(e) => setSpecialCaseCode(e.target.value)} disabled={dis}>
                  <option value="NONE">Yok</option>
                  <option value="URGENT">Acil</option>
                  <option value="SAMPLE">Numune</option>
                  <option value="PROMOTION">Kampanya</option>
                  <option value="RETURN_RELATED">İade bağlantılı</option>
                </select>
              </div>
              <div className="flex flex-col gap-1">
                <span className={qLabel}>Özel durum notu</span>
                <input
                  className={qField}
                  value={specialCaseNote}
                  onChange={(e) => setSpecialCaseNote(e.target.value)}
                  disabled={dis}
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
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-b border-[#f0f0f0] py-2 text-[12px]">
                <span className="shrink-0 text-[#666]">ÖTV</span>
                <span className="min-w-0 break-words text-right tabular-nums text-[#333]">
                  {formatMoneyTr(totalsInput.otvTotal, currency)}
                </span>
              </div>
              {(vatBreakdown.vatByRate.length > 0
                ? vatBreakdown.vatByRate
                : [{ ratePercent: 0, baseEx: 0, amount: totalsInput.vatTotal }]
              ).map((r) => (
                <div
                  key={`kdv-${r.ratePercent}`}
                  className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 border-b border-[#f0f0f0] py-2 text-[12px]"
                >
                  <span className="shrink-0 text-[#666]">
                    {vatBreakdown.vatByRate.length > 0 ? `KDV %${r.ratePercent}` : 'KDV'}
                  </span>
                  <span className="min-w-0 break-words text-right tabular-nums text-[#333]">
                    {formatMoneyTr(r.amount, currency)}
                  </span>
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
                  {totalsByCurrency.length === 0 ? (
                    <p className="text-[11px] text-[#888]">Kur dönüşümü için seçili para biriminin TRY kuru gerekli.</p>
                  ) : null}
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>

      <div ref={linesSectionRef} className="mt-4 overflow-hidden rounded-[14px] border border-border bg-white shadow-[var(--shadow-soft)]">
        <div className="flex flex-wrap items-center gap-3 border-b border-border-soft bg-slate-50/50 px-[18px] py-3">
          <span className="text-[13.5px] font-semibold text-text-heading">Teklif kalemleri</span>
          <span className="font-mono text-[11px] text-text-muted">{filledLineCount} kalem</span>
          <span className="flex-1" />
          {!readOnly ? (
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
          <table className={cn('w-full min-w-[980px] border-collapse text-xs', readOnly && SALES_VIEW_TABLE_CLASS)}>
            <thead className="bg-slate-50">
              <tr>
                <th className="w-8 border-b-2 border-slate-200 px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">#</th>
                <th className="border-b-2 border-slate-200 px-2 py-2 text-left text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Malzeme</th>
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
                const rowDis = dis || isComponent;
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
                        'group/qline border-b border-slate-200 transition-colors hover:bg-[#faf9ff]',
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
                            {rowDis ? (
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
                                    disabled={rowDis}
                                    autoComplete="off"
                                  />
                                  <button
                                    type="button"
                                    className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-primary/45 bg-primary-soft text-primary transition hover:bg-primary/15 disabled:opacity-50"
                                    onClick={() => openMaterialSearchHelp(line.key)}
                                    disabled={rowDis}
                                    title="Malzeme arama — listeden seç"
                                    aria-label="Malzeme arama"
                                  >
                                    <Search className="h-4 w-4" aria-hidden />
                                  </button>
                                  {materialMenuOpenKey === line.key && !rowDis ? (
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
                      {/* MİKTAR */}
                      <td className="px-2 py-2 text-right">
                        <input
                          className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-right text-xs font-semibold tabular-nums text-text-heading outline-none transition focus:border-primary focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)] disabled:border-transparent disabled:bg-transparent disabled:px-1 disabled:shadow-none"
                          value={line.quantity}
                          onChange={(e) => updateLine(line.key, { quantity: sanitizeDecimalInput(e.target.value) })}
                          onBlur={() =>
                            updateLine(line.key, {
                              quantity: formatDecimalInput(lines.find((l) => l.key === line.key)?.quantity ?? '', 2),
                            })
                          }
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
                          className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-right text-xs tabular-nums text-text-heading outline-none transition focus:border-primary focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)] disabled:border-transparent disabled:bg-transparent disabled:px-1 disabled:shadow-none"
                          value={line.unit_price}
                          onChange={(e) => updateLine(line.key, { unit_price: sanitizeDecimalInput(e.target.value) })}
                          onBlur={() =>
                            updateLine(line.key, {
                              unit_price: formatDecimalInput(lines.find((l) => l.key === line.key)?.unit_price ?? '', 2, 2),
                            })
                          }
                          disabled={rowDis}
                          inputMode="decimal"
                        />
                      </td>
                      {/* İSKONTO */}
                      <td className="px-2 py-2 text-center align-middle">
                        <input
                          className="h-8 w-full rounded-md border border-slate-300 bg-white px-2 text-center text-xs tabular-nums text-amber-700 outline-none transition placeholder:text-slate-300 focus:border-primary focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)] disabled:border-transparent disabled:bg-transparent disabled:px-1 disabled:shadow-none"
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
                          disabled={rowDis}
                          inputMode="decimal"
                          placeholder="—"
                        />
                      </td>
                      {/* KDV */}
                      <td className="px-2 py-2 text-center align-middle">
                        <select
                          className="h-8 w-full rounded-md border border-slate-300 bg-white px-1 text-center text-xs tabular-nums text-text-body outline-none transition focus:border-primary focus:shadow-[0_0_0_2px_rgba(0,102,204,0.12)] disabled:border-transparent disabled:bg-transparent disabled:shadow-none"
                          value={taxRateSelectValue(line.vat_rate, TAX_RATE_OPTIONS)}
                          onChange={(e) => updateLine(line.key, { vat_rate: e.target.value })}
                          disabled={rowDis}
                          title="KDV %"
                        >
                          {TAX_RATE_OPTIONS.map((rate) => (
                            <option key={`qt-vat-${rate}`} value={rate}>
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
                      {/* Sil (yalnızca düzenleme kipinde, satır üzerine gelince) */}
                      <td className="px-0 py-2 text-center align-middle">
                        {!isComponent && !readOnly ? (
                          <button
                            type="button"
                            className="mx-auto flex h-7 w-7 items-center justify-center rounded-md text-[#ccc] opacity-0 transition hover:bg-[#FCEBEB] hover:text-[#A32D2D] disabled:opacity-30 group-hover/qline:opacity-100"
                            onClick={() => removeLine(line.key)}
                            disabled={billableRowsCount <= 1 || dis}
                            title="Satırı kaldır"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        ) : null}
                      </td>
                    </tr>
                    {open && mat ? (
                      <tr className="border-b border-[#ebebeb] bg-[#fafafa]">
                        <td colSpan={9} className="px-4 py-3 text-[11px] text-[#444]">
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
                                          disabled={dis}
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
                                                        disabled={dis}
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
                                                      disabled={dis}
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
              {visibleWorkspaceLineRows.length} görünen satır · {workspaceLineTreeRows.length} ağaç · {filledLineCount} faturalanabilir kalem
            </span>
            <span className="rounded-full bg-sky-100 px-2.5 py-1 font-bold text-sky-900">{filledLineCount} faturalanacak</span>
            <span className="rounded-full bg-emerald-100 px-2.5 py-1 font-bold text-emerald-900">{qtyFilledLineCount} miktar girildi</span>
          </div>
        </div>
      </div>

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
              <SalesFooterPrintPdfButton onClick={handlePrintQuote} disabled={dis || filledLineCount === 0} />
              <SalesFooterListLink href="/dashboard/sales/teklif-listesi" label="Teklif listesi" />
              {showQuoteActions ? (
                <Button type="button" variant="secondary" size="sm" onClick={duplicateCurrentQuote}>
                  <Copy className="h-4 w-4" />
                  Kopyala
                </Button>
              ) : null}
              {!readOnly && showQuoteActions ? (
                <Button type="button" variant="secondary" size="sm" onClick={newQuote} disabled={loadingRefs}>
                  <Plus className="h-4 w-4" />
                  Yeni teklif
                </Button>
              ) : null}
            </>
          }
          primary={
            readOnly ? (
              <>
                {!isConverted ? (
                  <Link href={`/dashboard/sales/teklif?id=${encodeURIComponent(quoteId)}`} className={SALES_FOOTER_PRIMARY_LINK}>
                    <Pencil className="h-4 w-4" />
                    Değiştir
                  </Link>
                ) : null}
                {canDeleteQuote ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-red-700"
                    onClick={() => setDeleteConfirmOpen(true)}
                  >
                    <Trash2 className="h-4 w-4" />
                    Sil
                  </Button>
                ) : null}
              </>
            ) : (
              <>
                {canDeleteQuote ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="text-red-700"
                    onClick={() => setDeleteConfirmOpen(true)}
                    disabled={dis}
                  >
                    <Trash2 className="h-4 w-4" />
                    Sil
                  </Button>
                ) : null}
                <Button type="button" variant="primary" size="sm" onClick={() => saveLocalQuote()} disabled={dis}>
                  <Save className="h-4 w-4" />
                  {saveButtonLabel}
                </Button>
              </>
            )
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
            aria-labelledby="quote-profitability-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-border bg-gradient-to-r from-primary-soft/80 to-white px-5 py-4">
              <div className="min-w-0">
                <div className="flex items-center gap-2">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <BarChart3 className="h-5 w-5" aria-hidden />
                  </span>
                  <div>
                    <h2 id="quote-profitability-title" className="text-lg font-semibold text-text-heading">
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
                      <span
                        className={profitabilityTotals.profitTry != null && profitabilityTotals.profitTry >= 0 ? 'text-emerald-700' : 'text-rose-700'}
                      >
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

      <MaterialSearchHelpDialog
        open={materialShOpen}
        materials={sortedMaterials}
        onClose={closeMaterialSearchHelp}
        onSelect={handleMaterialSearchHelpPick}
      />

      <SalesFlowActionPopup
        open={flowPopup != null}
        message={flowPopup?.message ?? ''}
        actions={flowPopup?.actions ?? []}
        onClose={() => setFlowPopup(null)}
      />

      <SalesLossWarningDialog
        open={lossWarningOpen}
        lossRows={lossRows}
        onCancel={() => setLossWarningOpen(false)}
        onConfirm={() => {
          setLossWarningOpen(false);
          saveLocalQuote({ skipLossWarn: true });
        }}
      />

      <ConfirmDialog
        open={deleteConfirmOpen}
        title="Teklifi sil"
        description="Bu teklif kalıcı olarak silinecek. Siparişe dönüşmemiş teklifler silinebilir. Devam edilsin mi?"
        confirmLabel="Sil"
        cancelLabel="Vazgeç"
        tone="danger"
        onConfirm={performDeleteQuote}
        onClose={() => setDeleteConfirmOpen(false)}
      />

      <PartnerPickModal
        open={partnerAdvPickOpen}
        onClose={() => setPartnerAdvPickOpen(false)}
        title="Müşteri seç — gelişmiş arama"
        partners={customers}
        branches={branches}
        currentBranchId={branchId}
        fieldClass={qField}
        disabled={dis}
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
    </form>
  );
}
