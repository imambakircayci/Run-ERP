'use client';

import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, ChevronDown, ChevronRight, Eye, Loader2, Pencil, Plus, ReceiptText, RefreshCw, Save, Search, Trash2, Truck, Zap } from 'lucide-react';

import Button from '@/components/ui/Button';
import {
  getPartner,
  getPartners,
  getPartnerVoucherBalanceSummary,
  listPartnerAddresses,
  type PartnerAddressApiRow,
} from '@/features/partners/services/partnerApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { MaterialSearchHelpDialog } from '@/features/sales/components/MaterialSearchHelpDialog';
import { partnerAddressRowToSnapshot } from '@/features/sales/utils/partnerAddressSnapshot';
import { findMaterialByComboInput, normalizeMaterialComboQuery } from '@/features/sales/utils/salesMaterialCombo';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getBomTree, listBomsByMaterial } from '@/features/bom/services/bomApi';
import {
  createStandaloneSalesInvoiceDraft,
  deleteSalesInvoice,
  getGeneralExchangeRatesByDate,
  getSalesInvoice,
  postStandaloneSalesInvoice,
  replaceStandaloneSalesInvoice,
  sendSalesInvoiceEInvoice,
  updateStandaloneSalesInvoiceDraft,
  type SalesInvoiceHeaderResponse,
  type SalesInvoiceStandaloneUpsert,
} from '@/features/sales/services/salesApi';
import { WorkspaceFooter } from '@/features/sales/components/workspace/WorkspaceFooter';
import {
  SalesFooterListLink,
  SalesFooterMetric,
  SalesFooterPrintPdfButton,
  SalesFooterProfitabilityButton,
  WorkspaceFooterActionsSection,
  WorkspaceFooterTotalsSection,
} from '@/features/sales/components/workspace/SalesFooterPresetButtons';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { WorkspaceTopbar } from '@/features/sales/components/workspace/WorkspaceTopbar';
import { SalesFlowLinks } from '@/features/sales/components/workspace/SalesFlowLinks';
import { PartnerInsightCard } from '@/features/sales/components/workspace/PartnerInsightCard';
import PartnerPickModal from '@/components/finance/PartnerPickModal';
import {
  PartnerQuickPickTable,
  partnerQuickFilterRows,
  cariPartnerQuerySuffix,
} from '@/components/finance/CariFisShell';
import { SummaryCard } from '@/features/sales/components/workspace/SummaryCard';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import { SalesViewBannerStack } from '@/features/sales/components/workspace/SalesViewBannerStack';
import {
  SalesFlowActionPopup,
  type SalesFlowPopupAction,
} from '@/features/sales/components/workspace/SalesFlowActionPopup';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import {
  canSendSalesInvoiceEInvoice,
  isSalesInvoiceEInvoiceLocked,
  postedStandardSalesInvoiceReturnLocksMutation,
} from '@/features/sales/utils/salesInvoiceEInvoice';
import {
  applyLineDiscounts,
  computeOrderMoneyTotals,
  computeTaxBreakdown,
  formatMoneyTr,
  lineGrossExVat,
  lineOtvAmount,
  lineVatAmount,
  type LineMoneyInput,
} from '@/features/sales/utils/salesTotals';
import { useWithholdingRatioMap } from '@/features/sales/utils/useWithholdingRatioMap';
import type { BomTreeNode, ExchangeRateDatePayload, MaterialResponse, PartnerAddressDto, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';
import { randomUUID } from '@/utils/randomUUID';
import type { AxiosError } from 'axios';
import { SALES_VIEW_TABLE_CLASS } from '@/features/sales/components/workspace/salesViewLineTableClasses';

type ToastTone = 'brand' | 'success' | 'gray';

type DraftLine = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  line_discount_percent: string;
  line_discount_amount: string;
  vat_rate: string;
  otv_rate: string;
};

type LineBomState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'error'; message?: string }
  | { status: 'dynamic'; message: string }
  | { status: 'tree'; tree: BomTreeNode; bomCode: string };

const TAX_RATE_OPTIONS = ['0', '1', '8', '10', '18', '20'] as const;

/** Mockup (asset_11) Field/Card stilleri — Teklif/Teslimat ile aynı */
const qField =
  'h-9 w-full rounded-lg border border-border bg-[#f1f5f9] px-3 text-[13px] text-text-heading shadow-[inset_0_1px_1px_rgba(15,23,42,0.03)] outline-none transition-[border,box-shadow,background] focus:border-primary/50 focus:bg-white focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)] disabled:opacity-60';
const qLabel = 'text-[11px] font-medium tracking-[0.02em] text-text-body';
const qCard = 'overflow-hidden rounded-[14px] border border-border bg-white shadow-[var(--shadow-soft)]';
const qCardHead = 'flex items-center gap-3 border-b border-border-soft bg-slate-50/50 px-[18px] py-3';
const qCardHeadTitle = 'text-[13.5px] font-semibold text-text-heading';
const qCardSub = 'text-[11px] text-text-muted';

/** Sipariş satırı alanlarıyla uyumlu kompakt stil */
const lineFieldClass =
  'w-full rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs text-text-body outline-none transition-[border,box-shadow] focus:border-primary/50 focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)] disabled:opacity-60';

function parseDecimalNullable(s: string): number | null {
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

function sanitizeDecimalInput(value: string): string {
  const trimmed = value.replace(/\s/g, '');
  let out = '';
  let hasSep = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
      continue;
    }
    if ((ch === ',' || ch === '.') && !hasSep) {
      out += ',';
      hasSep = true;
    }
  }
  return out;
}

function formatDecimalInput(value: string, maxFractionDigits = 2, minFractionDigits = 0): string {
  const parsed = parseDecimalNullable(value);
  if (parsed == null) return '';
  return parsed.toLocaleString('tr-TR', {
    minimumFractionDigits: minFractionDigits,
    maximumFractionDigits: maxFractionDigits,
  });
}

/**
 * Vergi oranı <select>'i için ham değeri (ör. malzeme default'undan gelen "20.00") seçenek
 * listesindeki kanonik değere ("20") eşler. Aksi halde eşleşmeyen ham değer select'te İLK
 * seçeneği ("0") gösterir ama hesaplama gerçek oranı kullanır → "KDV 0 görünüp %20 hesaplama" hatası.
 */
function taxRateSelectValue(raw: string, options: typeof TAX_RATE_OPTIONS): string {
  const t = raw?.trim() ?? '';
  if ((options as readonly string[]).includes(t)) return t;
  const n = parseDecimalNullable(t);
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

type PartnerAddrPick = { key: string; label: string; snapshot: string };

function formatAddressEmbedded(a: PartnerAddressDto): string {
  const parts = [a.line1, a.line2, a.neighborhood, a.district, a.city, a.postal_code, a.country].filter(
    (x) => x != null && String(x).trim() !== '',
  );
  return `${a.label} (${String(a.type)})\n${parts.join(', ')}`;
}

function optsFromApiRows(rows: PartnerAddressApiRow[]): PartnerAddrPick[] {
  const sorted = [...rows].sort((a, b) => Number(b.is_default_delivery) - Number(a.is_default_delivery));
  return sorted.map((a) => ({
    key: `api:${a.id}`,
    label: `${a.label} — ${a.district}, ${a.city}`,
    snapshot: partnerAddressRowToSnapshot(a),
  }));
}

function optsFromEmbedded(addrs: PartnerAddressDto[], typeUpper: string | null): PartnerAddrPick[] {
  return addrs
    .map((a, i) => ({ a, i }))
    .filter(({ a }) => !typeUpper || String(a.type).toUpperCase() === typeUpper)
    .map(({ a, i }) => ({
      key: `json:${i}`,
      label: `${a.label} — ${a.district}, ${a.city}`,
      snapshot: formatAddressEmbedded(a),
    }));
}

function fallbackEmbeddedOpts(addrs: PartnerAddressDto[]): PartnerAddrPick[] {
  return (addrs ?? []).map((a, i) => ({
    key: `json:${i}`,
    label: `${a.label} — ${a.district}, ${a.city}`,
    snapshot: formatAddressEmbedded(a),
  }));
}

function fmt(value: number, digits = 2): string {
  return value.toLocaleString('tr-TR', { minimumFractionDigits: digits, maximumFractionDigits: digits });
}

function parseRate(raw: string | number | null | undefined): number | null {
  if (raw == null) return null;
  const n = Number(String(raw).replace(',', '.').trim());
  return Number.isFinite(n) && n > 0 ? n : null;
}

function toTrDate(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('tr-TR');
}

function toTrDateTime(raw: string | null | undefined): string {
  if (!raw) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleString('tr-TR');
}

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function newLineKey(): string {
  return randomUUID();
}

function emptyDraftLine(): DraftLine {
  return {
    key: newLineKey(),
    material_id: '',
    unit_of_measure_id: '',
    quantity: '1',
    unit_price: '0',
    line_discount_percent: '',
    line_discount_amount: '',
    vat_rate: '20',
    otv_rate: '0',
  };
}

function partnerDisplayName(p: PartnerResponse): string {
  if (p.search_name?.trim()) return p.search_name.trim();
  if (p.legal_name?.trim()) return p.legal_name.trim();
  const person = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return person || p.code;
}

/** Müşteri öneri kutusu — sipariş ekranı ile aynı (cari fiş `partnerQuickFilterRows`). */
const PARTNER_QUICK_INITIAL_LIMIT = 40;
const PARTNER_QUICK_EXPAND_STEP = 40;

// Türkçe sayı formatını (binlik ".", ondalık ",") doğru çözen tek parser üzerinden geçer.
// Aksi halde "1.500,00" gibi biçimlenmiş değerler kaydederken NaN→0 olur (birim fiyat sıfırlanır,
// miktar satırı `> 0` filtresinde elenir). Gösterimle aynı `parseDecimalNullable` mantığı kullanılır.
function parseNum(raw: string): number {
  return parseDecimalNullable(raw) ?? 0;
}

function parseNullableBodyNumber(raw: string): number | null {
  const s = raw.trim();
  if (!s) return null;
  const n = parseNum(s);
  return n > 0 ? n : null;
}

/** Sipariş ekranıyla aynı malzeme havuzu: aktif tüm kalemler (paket / hizmet dahil). */
function invoiceLineMaterials(materials: MaterialResponse[]): MaterialResponse[] {
  return materials.filter((m) => m.is_active !== false);
}

function defaultUnitId(m: MaterialResponse): string {
  return (m.sales_unit_of_measure_id || m.base_unit_of_measure_id || '').trim();
}

function applyMaterialDefaults(line: DraftLine, m: MaterialResponse): DraftLine {
  const vat =
    (m.sales_vat_rate ?? m.vat_rate) != null ? String(m.sales_vat_rate ?? m.vat_rate).replace(',', '.') : '20';
  const otv = m.special_consumption_tax_rate != null ? String(m.special_consumption_tax_rate).replace(',', '.') : '0';
  const price = m.sales_price != null ? String(m.sales_price).replace(',', '.') : '0';
  return {
    ...line,
    material_id: m.id,
    unit_of_measure_id: defaultUnitId(m) || line.unit_of_measure_id,
    unit_price: price,
    vat_rate: vat,
    otv_rate: otv,
  };
}

function headerFromResponse(inv: SalesInvoiceHeaderResponse): {
  invoiceDate: string;
  dueDate: string;
  documentNo: string;
  note: string;
  shipExtra: string;
  billExtra: string;
  warehouseId: string;
  currencyCode: string;
  exchangeRateStr: string;
  rateDateStr: string;
  lines: DraftLine[];
} {
  const sorted = [...inv.lines].sort((a, b) => Number(a.line_no) - Number(b.line_no));
  return {
    invoiceDate: inv.invoice_date?.slice(0, 10) ?? todayIsoDate(),
    dueDate: inv.due_date?.slice(0, 10) ?? '',
    documentNo: inv.document_no ?? '',
    note: inv.note ?? '',
    shipExtra: inv.ship_to_address_snapshot ?? '',
    billExtra: inv.billing_address_snapshot ?? '',
    warehouseId: inv.warehouse_id ?? '',
    currencyCode: (inv.currency_code ?? 'TRY').toUpperCase(),
    exchangeRateStr:
      inv.exchange_rate != null && String(inv.exchange_rate).trim() !== '' ? String(inv.exchange_rate) : '',
    rateDateStr: inv.exchange_rate_date?.slice(0, 10) ?? '',
    lines:
      sorted.length > 0
        ? sorted.map((ln) => ({
            key: newLineKey(),
            material_id: ln.material_id ?? '',
            unit_of_measure_id: ln.unit_of_measure_id ?? '',
            quantity: String(ln.quantity ?? '').replace(',', '.') || '0',
            unit_price: String(ln.unit_price ?? '').replace(',', '.') || '0',
            line_discount_percent: ln.line_discount_percent != null ? String(ln.line_discount_percent) : '',
            line_discount_amount: ln.line_discount_amount != null ? String(ln.line_discount_amount) : '',
            vat_rate: String(ln.vat_rate ?? '0').replace(',', '.'),
            otv_rate: String(ln.otv_rate ?? '0').replace(',', '.'),
          }))
        : [emptyDraftLine()],
  };
}

export function StandaloneSalesInvoiceWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryInvoiceId = searchParams.get('invoiceId')?.trim() ?? '';
  const returnTo = searchParams.get('returnTo')?.trim() ?? '';

  // "Fatura listesine dön" her zaman doğrudan listeye gitsin (önceki sayfa/returnTo'ya değil).
  const backHref = '/dashboard/sales/fatura-listesi';

  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
  const [refsLoading, setRefsLoading] = useState(true);

  const [partnerId, setPartnerId] = useState('');
  const [partner, setPartner] = useState<PartnerResponse | null>(null);
  const [invoiceDate, setInvoiceDate] = useState(todayIsoDate);
  const [dueDate, setDueDate] = useState('');
  const [documentNo, setDocumentNo] = useState('');
  const [note, setNote] = useState('');
  const [shipAddrOptions, setShipAddrOptions] = useState<PartnerAddrPick[]>([]);
  const [billAddrOptions, setBillAddrOptions] = useState<PartnerAddrPick[]>([]);
  const [shipAddrKey, setShipAddrKey] = useState('');
  const [billAddrKey, setBillAddrKey] = useState('');
  const [shipExtra, setShipExtra] = useState('');
  const [billExtra, setBillExtra] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [currencyCode, setCurrencyCode] = useState('TRY');
  const [exchangeRateStr, setExchangeRateStr] = useState('');
  const [rateDateStr, setRateDateStr] = useState('');
  const [generalRatesData, setGeneralRatesData] = useState<ExchangeRateDatePayload | null>(null);

  const [lines, setLines] = useState<DraftLine[]>([emptyDraftLine()]);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<SalesInvoiceHeaderResponse | null>(null);

  const [busy, setBusy] = useState(false);
  const [eInvoiceSendBusy, setEInvoiceSendBusy] = useState(false);
  const [error, setError] = useState('');
  const [msg, setMsg] = useState('');
  const [toast, setToast] = useState<{ message: string; tone: ToastTone } | null>(null);
  /** Gözlük/Kalem toggle: true iken düzenlenebilir taslak salt-görüntüleme (önizleme) olur. */
  const [previewMode, setPreviewMode] = useState(false);
  /** Kayıtlı (posted) serbest faturayı yerinde düzenleme kipi (Kaydet → replace). */
  const [reviseMode, setReviseMode] = useState(false);
  const [flowPopup, setFlowPopup] = useState<{ message: string; actions: SalesFlowPopupAction[] } | null>(null);
  const [voucherBalance, setVoucherBalance] = useState<{
    borc: string;
    alacak: string;
    bakiye: string;
  } | null>(null);
  const [balanceLoading, setBalanceLoading] = useState(false);

  const partnerComboWrapRef = useRef<HTMLDivElement | null>(null);
  const partnerComboInputRef = useRef<HTMLInputElement | null>(null);
  const [partnerMenuOpen, setPartnerMenuOpen] = useState(false);
  const [partnerQuery, setPartnerQuery] = useState('');
  const [partnerQuickVisibleCount, setPartnerQuickVisibleCount] = useState(PARTNER_QUICK_INITIAL_LIMIT);
  const [partnerAdvPickOpen, setPartnerAdvPickOpen] = useState(false);
  const [materialSearchByLine, setMaterialSearchByLine] = useState<Record<string, string>>({});
  const [materialShOpen, setMaterialShOpen] = useState(false);
  const materialShLineRef = useRef<string | null>(null);
  /** Paket/BOM alt bileşen detay panelinin açık olduğu satırlar + yüklenen BOM ağacı. */
  const [expandedLineKeys, setExpandedLineKeys] = useState<Record<string, boolean>>({});
  const [bomByLineKey, setBomByLineKey] = useState<Record<string, LineBomState>>({});
  /** Malzeme bazlı "paket veya BOM içeriyor mu" — alt bileşen detay butonunun görünürlüğü için. Paketler `bundle_type` ile senkron, diğerleri tek seferlik BOM lookup ile çözülür. */
  const [materialBomPresence, setMaterialBomPresence] = useState<Record<string, boolean>>({});
  const hydratingAddressFromInvoiceRef = useRef(false);
  // Kullanıcı kur alanına dokundu mu — TCMB auto-fill, bilinçli temizlenen kuru geri yazmasın (S-2).
  const fxRateTouchedRef = useRef(false);

  const materialOptions = useMemo(() => invoiceLineMaterials(materials), [materials]);
  const customers = useMemo(() => partners.filter((p) => p.roles?.is_customer), [partners]);
  const sortedMaterials = useMemo(
    () => [...materialOptions].sort((a, b) => a.material_number.localeCompare(b.material_number, 'tr')),
    [materialOptions],
  );
  const customersSorted = useMemo(
    () => [...customers].sort((a, b) => a.code.localeCompare(b.code, 'tr')),
    [customers],
  );
  const partnerMatchedAll = useMemo(() => {
    if (!partnerQuery.trim()) return customersSorted;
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

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const statusUp = (loaded?.status ?? 'DRAFT').toUpperCase();
  const isPosted = statusUp === 'POSTED';
  const isDraft = statusUp === 'DRAFT';
  /** Yüklü belge bir iade faturası (CREDIT_NOTE) mı — bu ekranda yalnız salt-görüntülenir. */
  const loadedIsCreditNote = (loaded?.invoice_kind ?? 'STANDARD').toUpperCase() === 'CREDIT_NOTE';
  const readOnly = isPosted || !isDraft;
  /** Belge gerçekte düzenlenebilir mi (taslak + e-Fatura kilidi yok + iade faturası değil). previewMode bundan bağımsız. */
  const editableEligible = !readOnly && !isSalesInvoiceEInvoiceLocked(loaded) && !loadedIsCreditNote;
  /** Standart serbest faturaya iade kesilmişse (return_coverage) mutasyon kilitli. İade faturalarında bu kilit yok. */
  const standaloneReturnLocksMutation = useMemo(
    () =>
      (loaded?.invoice_kind ?? 'STANDARD').toUpperCase() === 'STANDARD' &&
      postedStandardSalesInvoiceReturnLocksMutation(loaded?.return_coverage),
    [loaded],
  );
  /** Kayıtlı (posted) standart serbest fatura yerinde düzenlenebilir mi: e-Fatura yok + iade-edilmiş değil + iade faturası değil. Kaydet → replace. */
  const canRevisePosted =
    isPosted && !loadedIsCreditNote && !isSalesInvoiceEInvoiceLocked(loaded) && !standaloneReturnLocksMutation;
  const canEdit = (editableEligible || (canRevisePosted && reviseMode)) && !previewMode;
  /** Belge silinebilir mi: e-Fatura kilidi yok VE standart+iade-edilmiş değil. Taslak/posted/iade faturası dahil. */
  const canDeleteInvoice =
    Boolean(savedId && loaded) && !isSalesInvoiceEInvoiceLocked(loaded) && !standaloneReturnLocksMutation;

  /** Satır malzemesinin BOM/paket ağacını (alt bileşen detayı) yükler. Salt görüntüleme — fiyat düzenlemesi yok. */
  const loadBomForLine = useCallback(
    async (lineKey: string, materialId: string) => {
      const mat = materialById.get(materialId);
      setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'loading' } }));
      try {
        const boms = await listBomsByMaterial(materialId);
        const active = boms.find((b) => b.is_active) ?? boms[0];
        if (active) {
          const tree = await getBomTree(active.id);
          setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'tree', tree, bomCode: active.bom_code } }));
          return;
        }
        if (mat?.bundle_type === 'DYNAMIC') {
          setBomByLineKey((p) => ({
            ...p,
            [lineKey]: {
              status: 'dynamic',
              message:
                'Dinamik paket: bileşen ihtiyaçları sevk/sipariş aşamasında BOM’a göre hesaplanır; sabit BOM ağacı yok.',
            },
          }));
          return;
        }
        setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'none' } }));
      } catch {
        setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'error', message: 'BOM / paket bilgisi yüklenemedi.' } }));
      }
    },
    [materialById],
  );

  const toggleLineExpand = useCallback(
    (key: string) => {
      const nextOpen = !expandedLineKeys[key];
      setExpandedLineKeys((p) => ({ ...p, [key]: nextOpen }));
      if (nextOpen) {
        const line = lines.find((l) => l.key === key);
        if (line?.material_id) void loadBomForLine(key, line.material_id);
      }
    },
    [expandedLineKeys, lines, loadBomForLine],
  );

  /** Paket olmayan satır malzemeleri için BOM varlığını tek seferlik tara (alt bileşen detay butonu görünürlüğü). Paketler `bundle_type` ile zaten senkron çözülür. */
  useEffect(() => {
    const probeIds = Array.from(
      new Set(lines.filter((l) => (l.material_id ?? '').trim()).map((l) => l.material_id.trim())),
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

  const showToast = useCallback((message: string, tone: ToastTone = 'success') => {
    setToast({ message, tone });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 3000);
    return () => window.clearTimeout(t);
  }, [toast]);

  const loadRefs = useCallback(async () => {
    setRefsLoading(true);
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
      setRefsLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      if (currencyCode === 'TRY') {
        setGeneralRatesData(null);
        return;
      }
      const d = (rateDateStr || invoiceDate).slice(0, 10);
      if (!d) return;
      try {
        const data = await getGeneralExchangeRatesByDate({ date: d, currency_code: currencyCode });
        if (!cancelled) setGeneralRatesData(data);
      } catch {
        if (!cancelled) setGeneralRatesData(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [currencyCode, invoiceDate, rateDateStr]);

  const generalRatesByCurrency = useMemo(() => {
    const m = new Map<string, number>();
    for (const row of generalRatesData?.rates ?? []) {
      const unit = Number(row.unit) > 0 ? Number(row.unit) : 1;
      const raw = Number(String(row.value ?? '').replace(',', '.'));
      if (!Number.isFinite(raw) || raw <= 0) continue;
      const perOne = raw / unit;
      if (Number.isFinite(perOne) && perOne > 0) {
        m.set(String(row.currency_code ?? '').toUpperCase(), perOne);
      }
    }
    return m;
  }, [generalRatesData]);

  useEffect(() => {
    if (currencyCode === 'TRY') return;
    const auto = generalRatesByCurrency.get(currencyCode);
    // Kullanıcı kura dokunduysa (ör. bilinçli temizlediyse) otomatik doldurma geri yazmaz.
    if (auto != null && auto > 0 && !exchangeRateStr.trim() && !fxRateTouchedRef.current) {
      setExchangeRateStr(String(auto));
    }
  }, [currencyCode, generalRatesByCurrency, exchangeRateStr]);

  useEffect(() => {
    setPartnerQuickVisibleCount(PARTNER_QUICK_INITIAL_LIMIT);
  }, [partnerQuery]);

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
    if (!partnerId.trim()) {
      setPartner(null);
      setShipAddrOptions([]);
      setBillAddrOptions([]);
      setShipAddrKey('');
      setBillAddrKey('');
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const p = await getPartner(partnerId);
        if (cancelled) return;
        setPartner(p);
        let delApi: PartnerAddressApiRow[] = [];
        let invApi: PartnerAddressApiRow[] = [];
        try {
          [delApi, invApi] = await Promise.all([
            listPartnerAddresses(partnerId, 'DELIVERY'),
            listPartnerAddresses(partnerId, 'INVOICE'),
          ]);
        } catch {
          delApi = [];
          invApi = [];
        }
        const embed = p.addresses ?? [];
        let shipOpts: PartnerAddrPick[] =
          delApi.length > 0 ? optsFromApiRows(delApi) : optsFromEmbedded(embed, 'DELIVERY');
        if (!shipOpts.length) shipOpts = fallbackEmbeddedOpts(embed);
        let billOpts: PartnerAddrPick[] =
          invApi.length > 0 ? optsFromApiRows(invApi) : optsFromEmbedded(embed, 'INVOICE');
        if (!billOpts.length) billOpts = shipOpts.length ? shipOpts : fallbackEmbeddedOpts(embed);

        if (cancelled) return;
        setShipAddrOptions(shipOpts);
        setBillAddrOptions(billOpts);

        if (hydratingAddressFromInvoiceRef.current) {
          hydratingAddressFromInvoiceRef.current = false;
          setShipAddrKey('');
          setBillAddrKey('');
          return;
        }

        setShipExtra((prev) => {
          if (prev.trim()) return prev;
          return shipOpts[0]?.snapshot ?? '';
        });
        setBillExtra((prev) => {
          if (prev.trim()) return prev;
          return billOpts[0]?.snapshot ?? '';
        });

        setShipAddrKey((prev) => {
          if (prev && shipOpts.some((o) => o.key === prev)) return prev;
          return shipOpts[0]?.key ?? '';
        });
        setBillAddrKey((prev) => {
          if (prev && billOpts.some((o) => o.key === prev)) return prev;
          return billOpts[0]?.key ?? '';
        });
      } catch {
        if (!cancelled) {
          setPartner(null);
          setShipAddrOptions([]);
          setBillAddrOptions([]);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [partnerId]);

  useEffect(() => {
    const pid = partnerId.trim();
    if (!pid) {
      setVoucherBalance(null);
      setBalanceLoading(false);
      return;
    }
    let cancelled = false;
    setBalanceLoading(true);
    void getPartnerVoucherBalanceSummary(pid)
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

  useEffect(() => {
    if (!queryInvoiceId) return;
    let cancelled = false;
    void (async () => {
      setBusy(true);
      setError('');
      try {
        const inv = await getSalesInvoice(queryInvoiceId);
        if (cancelled) return;
        if (inv.sales_order_id) {
          setError('Bu fatura siparişe bağlı; siparişli fatura ekranını kullanın.');
          return;
        }
        // Siparişe bağlı olmayan iade faturaları (serbest fatura iadesi, sales_order_id=null) burada
        // salt-görüntüleme olarak gösterilir; order-bazlı ekran bunları buraya yönlendirir.
        setLoaded(inv);
        setSavedId(inv.id);
        setPreviewMode(false);
        setReviseMode(false);
        hydratingAddressFromInvoiceRef.current = true;
        setPartnerId(inv.partner_id);
        const h = headerFromResponse(inv);
        setInvoiceDate(h.invoiceDate);
        setDueDate(h.dueDate);
        setDocumentNo(h.documentNo);
        setNote(h.note);
        setShipExtra(h.shipExtra);
        setBillExtra(h.billExtra);
        setShipAddrKey('');
        setBillAddrKey('');
        setWarehouseId(h.warehouseId);
        setCurrencyCode(h.currencyCode);
        setExchangeRateStr(h.exchangeRateStr);
        setRateDateStr(h.rateDateStr || h.invoiceDate);
        setLines(h.lines);
      } catch (e) {
        if (!cancelled) setError(getAxiosErrorMessage(e as AxiosError));
      } finally {
        if (!cancelled) setBusy(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [queryInvoiceId]);

  const whtRatioByCode = useWithholdingRatioMap();
  const moneyLines = useMemo<LineMoneyInput[]>(
    () =>
      lines.map((l) => {
        // Tevkifat oranı satırın malzemesindeki koddan çözülür (backend snapshot mantığı: malzemeden).
        const wcode = l.material_id ? (materialById.get(l.material_id)?.withholding_tax_code ?? '') : '';
        return {
          quantity: parseNum(l.quantity),
          unitPriceEx: parseNum(l.unit_price),
          vatRatePercent: parseNum(l.vat_rate),
          otvRatePercent: parseNum(l.otv_rate),
          withholdingRatio: wcode ? (whtRatioByCode[wcode] ?? null) : null,
          lineDiscountPercent: l.line_discount_percent.trim() ? parseNum(l.line_discount_percent) : null,
          lineDiscountAmount: l.line_discount_amount.trim() ? parseNum(l.line_discount_amount) : null,
        };
      }),
    [lines, materialById, whtRatioByCode],
  );
  const totals = useMemo(
    () => computeOrderMoneyTotals({ lines: moneyLines, headerDiscountType: 'none', headerDiscountValue: null }),
    [moneyLines],
  );
  // Dip toplam için oran-bazlı KDV kırılımı (totals ile aynı kaynak/hesap).
  const vatBreakdown = useMemo(
    () => computeTaxBreakdown({ lines: moneyLines, headerDiscountType: 'none', headerDiscountValue: null }),
    [moneyLines],
  );

  const validLineCount = useMemo(
    () => lines.filter((l) => l.material_id.trim() && l.unit_of_measure_id.trim() && parseNum(l.quantity) > 0).length,
    [lines],
  );

  const shipSnapshotHint = useMemo(() => {
    const o = shipAddrOptions.find((x) => x.key === shipAddrKey);
    return o?.snapshot ?? '';
  }, [shipAddrOptions, shipAddrKey]);

  const billSnapshotHint = useMemo(() => {
    const o = billAddrOptions.find((x) => x.key === billAddrKey);
    return o?.snapshot ?? '';
  }, [billAddrOptions, billAddrKey]);

  const onShipAddrChange = (key: string) => {
    setShipAddrKey(key);
    if (!key) return;
    const o = shipAddrOptions.find((x) => x.key === key);
    if (o) setShipExtra(o.snapshot);
  };

  const onBillAddrChange = (key: string) => {
    setBillAddrKey(key);
    if (!key) return;
    const o = billAddrOptions.find((x) => x.key === key);
    if (o) setBillExtra(o.snapshot);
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
    const lk = materialShLineRef.current;
    if (!lk) return;
    setMaterialSearchByLine((prev) => {
      const n = { ...prev };
      delete n[lk];
      return n;
    });
    setLines((prev) =>
      prev.map((x) => {
        if (x.key !== lk) return x;
        return applyMaterialDefaults({ ...x, material_id: m.id }, m);
      }),
    );
    closeMaterialSearchHelp();
  };

  const selectedCurrencyCode = useMemo(() => currencyCode.trim().toUpperCase() || 'TRY', [currencyCode]);

  const sourceRateToTry = useMemo(() => {
    if (selectedCurrencyCode === 'TRY' || selectedCurrencyCode === 'TL') return 1;
    return generalRatesByCurrency.get(selectedCurrencyCode) ?? parseRate(exchangeRateStr) ?? null;
  }, [selectedCurrencyCode, generalRatesByCurrency, exchangeRateStr]);

  const usdRateToTry = useMemo(() => generalRatesByCurrency.get('USD') ?? null, [generalRatesByCurrency]);

  const usdApprox = useMemo(() => {
    if (selectedCurrencyCode === 'USD') return totals.grandIncVat;
    if (sourceRateToTry == null || sourceRateToTry <= 0 || usdRateToTry == null || usdRateToTry <= 0) return null;
    const totalTry = totals.grandIncVat * sourceRateToTry;
    return totalTry / usdRateToTry;
  }, [selectedCurrencyCode, sourceRateToTry, totals.grandIncVat, usdRateToTry]);

  const invoiceViewMode = readOnly && !!loaded;
  const canSendEInvoiceFromToolbar = invoiceViewMode && canSendSalesInvoiceEInvoice(loaded);

  const checklist = useMemo(
    () => [
      { label: 'Cari seçildi', ok: Boolean(partnerId.trim()) },
      { label: 'Fatura tarihi girildi', ok: Boolean(invoiceDate.trim()) },
      { label: 'Fatura adresi hazır', ok: Boolean(billExtra.trim() || billAddrKey !== '') },
      { label: 'Sevk adresi hazır', ok: Boolean(shipExtra.trim() || shipAddrKey !== '') },
      {
        label: validLineCount ? `${validLineCount} geçerli satır` : 'En az bir geçerli satır',
        ok: validLineCount > 0,
      },
      {
        label: 'Döviz kuru (TRY dışı)',
        ok: selectedCurrencyCode === 'TRY' || selectedCurrencyCode === 'TL' || parseNum(exchangeRateStr) > 0,
      },
    ],
    [
      partnerId,
      invoiceDate,
      billExtra,
      billAddrKey,
      shipExtra,
      shipAddrKey,
      validLineCount,
      selectedCurrencyCode,
      exchangeRateStr,
    ],
  );

  const checklistAllOk = useMemo(() => checklist.every((item) => item.ok), [checklist]);
  const customerRole = partner?.customer;

  function buildUpsertPayload(): SalesInvoiceStandaloneUpsert {
    const cc = currencyCode.trim().toUpperCase() || 'TRY';
    const fxParsed = parseNullableBodyNumber(exchangeRateStr);
    const rateDate = (rateDateStr || invoiceDate).slice(0, 10);
    const body: SalesInvoiceStandaloneUpsert = {
      partner_id: partnerId.trim(),
      invoice_date: invoiceDate.slice(0, 10),
      document_no: documentNo.trim() || null,
      note: note.trim() || null,
      ship_to_address_snapshot: shipExtra.trim() || null,
      billing_address_snapshot: billExtra.trim() || null,
      warehouse_id: warehouseId.trim() || null,
      currency_code: cc,
      exchange_rate: cc !== 'TRY' ? fxParsed : null,
      exchange_rate_date: cc !== 'TRY' ? rateDate : null,
      due_date: dueDate.trim() ? dueDate.slice(0, 10) : null,
      lines: [],
    };

    const matById = new Map(materials.map((m) => [m.id, m]));
    body.lines = lines
      .filter((l) => l.material_id.trim() && l.unit_of_measure_id.trim() && parseNum(l.quantity) > 0)
      .map((l, i) => {
        const mat = matById.get(l.material_id.trim());
        return {
          line_no: i + 1,
          material_id: l.material_id.trim(),
          unit_of_measure_id: l.unit_of_measure_id.trim(),
          quantity: parseNum(l.quantity),
          unit_price: parseNum(l.unit_price),
          line_discount_percent: l.line_discount_percent.trim() ? parseNum(l.line_discount_percent) : null,
          line_discount_amount: l.line_discount_amount.trim() ? parseNum(l.line_discount_amount) : null,
          vat_rate: parseNum(l.vat_rate),
          otv_rate: parseNum(l.otv_rate),
          material_number_snapshot: mat?.material_number ?? null,
          material_name_snapshot: mat?.name ?? null,
          material_type_snapshot: mat?.material_type ?? null,
          description_snapshot: null,
        };
      });
    return body;
  }

  const onSaveDraft = async () => {
    setError('');
    setMsg('');
    const body = buildUpsertPayload();
    if (!body.partner_id) {
      setError('Cari seçin.');
      return;
    }
    if (!body.lines.length) {
      setError('En az geçerli bir satır girin (malzeme, birim, miktar > 0).');
      return;
    }
    if (currencyCode !== 'TRY' && (!exchangeRateStr.trim() || parseNum(exchangeRateStr) <= 0)) {
      setError('Dövizli belgede kur girin.');
      return;
    }
    setBusy(true);
    try {
      let inv: SalesInvoiceHeaderResponse;
      if (savedId) {
        inv = await updateStandaloneSalesInvoiceDraft(savedId, body);
      } else {
        inv = await createStandaloneSalesInvoiceDraft(body);
        setSavedId(inv.id);
        const q = new URLSearchParams(searchParams.toString());
        q.set('invoiceId', inv.id);
        router.replace(`/dashboard/sales/fatura/serbest?${q.toString()}`);
      }
      setLoaded(inv);
      setMsg('Taslak kaydedildi.');
      showToast('Taslak kaydedildi.', 'success');
      setFlowPopup({
        message: 'Taslak kaydedildi.',
        actions: [
          // Taslak zaten ekranda yüklü/düzenlenebilir; "Taslağı aç" yalnızca popup'ı kapatır.
          { label: 'Taslağı aç', onClick: () => setFlowPopup(null) },
          {
            label: 'Onayla',
            onClick: () => {
              setFlowPopup(null);
              void onPost(inv.id);
            },
            variant: 'primary',
          },
        ],
      });
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  const onPost = async (idArg?: string) => {
    // idArg ile çağrı, kaydet-sonrası popup'taki stale `savedId` (null) sorununu önler.
    const id = idArg ?? savedId;
    if (!id) {
      setError('Önce taslak kaydedin.');
      return;
    }
    setError('');
    setMsg('');
    setBusy(true);
    try {
      const inv = await postStandaloneSalesInvoice(id);
      setLoaded(inv);
      setMsg('Fatura onaylandı (stok ve cari fiş).');
      showToast('Fatura onaylandı.', 'success');
      setFlowPopup({
        message: 'Fatura onaylandı.',
        actions: [
          { label: 'Faturayı aç', href: `/dashboard/sales/fatura/serbest?invoiceId=${encodeURIComponent(inv.id)}` },
          { label: 'Fatura listesi', href: '/dashboard/sales/fatura-listesi', variant: 'primary' },
        ],
      });
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  const onDeleteInvoice = async () => {
    if (!savedId) return;
    const confirmMsg = isDraft
      ? 'Taslak fatura silinsin mi?'
      : 'Fatura silinecek; stok hareketleri ve bağlı cari fiş geri alınacak. Emin misiniz?';
    if (!window.confirm(confirmMsg)) return;
    setBusy(true);
    setError('');
    try {
      await deleteSalesInvoice(savedId);
      const okMsg = isDraft ? 'Taslak silindi.' : 'Fatura silindi.';
      showToast(okMsg, 'gray');
      setFlowPopup({
        message: okMsg,
        actions: [{ label: 'Fatura listesi', href: '/dashboard/sales/fatura-listesi' }],
      });
      router.replace(`/dashboard/sales/fatura/serbest?returnTo=${encodeURIComponent(returnTo)}`);
      setSavedId(null);
      setLoaded(null);
      setPartnerId('');
      setLines([emptyDraftLine()]);
      setDocumentNo('');
      setNote('');
      setMsg('');
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  const onSendEInvoice = async () => {
    if (!savedId || !loaded || !canSendSalesInvoiceEInvoice(loaded)) return;
    setEInvoiceSendBusy(true);
    setError('');
    try {
      const inv = await sendSalesInvoiceEInvoice(savedId);
      setLoaded(inv);
      showToast('e-Fatura kaydı oluşturuldu.', 'success');
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setEInvoiceSendBusy(false);
    }
  };

  /** Kayıtlı serbest faturayı yerinde günceller (replace = rollback + yeniden oluştur + onayla). */
  const onReplaceInvoice = async () => {
    if (!savedId) return;
    setError('');
    setMsg('');
    const body = buildUpsertPayload();
    if (!body.partner_id) {
      setError('Cari seçin.');
      return;
    }
    if (!body.lines.length) {
      setError('En az geçerli bir satır girin (malzeme, birim, miktar > 0).');
      return;
    }
    if (currencyCode !== 'TRY' && (!exchangeRateStr.trim() || parseNum(exchangeRateStr) <= 0)) {
      setError('Dövizli belgede kur girin.');
      return;
    }
    setBusy(true);
    try {
      const inv = await replaceStandaloneSalesInvoice(savedId, body);
      setLoaded(inv);
      setSavedId(inv.id);
      setReviseMode(false);
      setPreviewMode(true);
      const q = new URLSearchParams(searchParams.toString());
      q.set('invoiceId', inv.id);
      router.replace(`/dashboard/sales/fatura/serbest?${q.toString()}`);
      setMsg('Fatura güncellendi.');
      showToast('Fatura güncellendi.', 'success');
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  const onSubmitForm = async (e: FormEvent) => {
    e.preventDefault();
    if (reviseMode) {
      await onReplaceInvoice();
    } else {
      await onSaveDraft();
    }
  };

  const eInvoiceLocked = isSalesInvoiceEInvoiceLocked(loaded);
  const freeInvoiceStatusLabel = invoiceViewMode ? 'Görüntüleme' : isPosted ? 'Kaydedildi' : 'Taslak';
  const freeInvoiceStatusTone: 'info' | 'success' = invoiceViewMode ? 'info' : isPosted ? 'success' : 'info';
  const freeInvoiceDocumentNo = loaded?.document_no?.trim() || '';
  const freeInvoiceBannerItems = useMemo(() => {
    const items: { id: string; tone: 'info' | 'warning' | 'success' | 'error'; content: string }[] = [];
    if (msg) items.push({ id: 'success-msg', tone: 'success', content: msg });
    if (error) items.push({ id: 'error-msg', tone: 'error', content: error });
    if (invoiceViewMode && eInvoiceLocked) {
      items.push({
        id: 'readonly-lock',
        tone: 'warning',
        content: 'Bu fatura e-Fatura kapsamında işlendi veya gönderim kaydı var; belge üzerinde değişiklik yapılamaz.',
      });
    }
    return items;
  }, [msg, error, invoiceViewMode, eInvoiceLocked]);

  const freeInvoiceFlowLinksRow = useMemo(
    () => (
      <SalesFlowLinks
        quote={{ kind: 'disabled', title: 'Serbest faturada teklif adımı yok' }}
        order={{ kind: 'disabled', title: 'Serbest faturada sipariş adımı yok' }}
        delivery={{ kind: 'disabled', title: 'Serbest faturada teslimat adımı yok' }}
        invoice={{ kind: 'current', label: loadedIsCreditNote ? 'Serbest iade faturası' : 'Serbest fatura' }}
        credit={{ kind: 'disabled', title: 'İade için siparişli fatura veya iade akışını kullanın' }}
      />
    ),
    [loadedIsCreditNote],
  );

  const freeInvoiceWorkspaceTopbar = (
    <WorkspaceTopbar
      eyebrow={loadedIsCreditNote ? 'SATIŞ / SERBEST İADE FATURASI' : 'SATIŞ / SERBEST FATURA'}
      title={loadedIsCreditNote ? 'Serbest iade faturası' : 'Serbest satış faturası'}
      subtitle={
        loadedIsCreditNote
          ? 'Siparişe bağlı olmayan satış faturasından kesilen iade (credit note) — salt görüntüleme.'
          : 'Sipariş ve irsaliye olmadan doğrudan fatura kesimi.'
      }
      backHref={backHref}
      backLabel="Fatura listesine dön"
      badges={
        <>
          <StatusPill label={freeInvoiceStatusLabel} tone={freeInvoiceStatusTone} />
          <StatusPill label={selectedCurrencyCode} />
          {freeInvoiceDocumentNo ? <StatusPill label={`Belge: ${freeInvoiceDocumentNo}`} /> : null}
          {invoiceViewMode && loaded ? (
            <div className="mr-3 hidden text-right sm:block">
              <p className="text-[9px] font-extrabold uppercase tracking-[0.08em] text-text-muted">Genel tutar</p>
              <p className="text-sm font-extrabold tabular-nums text-primary">
                {fmt(totals.grandIncVat, 2)} {selectedCurrencyCode}
              </p>
            </div>
          ) : null}
        </>
      }
      flowLinks={freeInvoiceFlowLinksRow}
      utilityActions={
        <>
          {/* Görüntüle (gözlük) — formu salt-görüntülemeye alır; düzenlenebilir belgede aktif geçiş. */}
          <button
            type="button"
            onClick={() => {
              setPreviewMode(true);
              setReviseMode(false);
            }}
            title="Görüntüle"
            aria-label="Görüntüle"
            className={cn(
              'grid h-8 w-8 place-items-center rounded-lg border transition',
              !canEdit
                ? 'border-primary bg-primary-soft text-primary'
                : 'border-border bg-white text-text-muted hover:bg-primary-soft hover:text-primary',
            )}
          >
            <Eye className="h-4 w-4" />
          </button>
          {/* Değiştir (kalem) — taslak/yeni: düzenleme; kayıtlı (kilitsiz) serbest fatura: yerinde revizyon (Kaydet → replace). */}
          <button
            type="button"
            onClick={() => {
              if (editableEligible) {
                setPreviewMode(false);
              } else if (canRevisePosted) {
                setReviseMode(true);
                setPreviewMode(false);
              }
            }}
            disabled={!editableEligible && !canRevisePosted}
            title={
              editableEligible || canRevisePosted
                ? 'Değiştir'
                : 'e-Fatura gönderilmiş veya iade edilmiş belge değiştirilemez'
            }
            aria-label="Değiştir"
            className={cn(
              'grid h-8 w-8 place-items-center rounded-lg border transition',
              !editableEligible && !canRevisePosted
                ? 'cursor-not-allowed border-border bg-slate-100 text-text-muted opacity-60'
                : canEdit
                  ? 'border-primary bg-primary-soft text-primary'
                  : 'border-border bg-white text-text-muted hover:bg-primary-soft hover:text-primary',
            )}
          >
            <Pencil className="h-4 w-4" />
          </button>
          <span className="hidden h-5 w-px bg-border sm:block" aria-hidden />
          <button
            type="button"
            onClick={() => void loadRefs()}
            className="grid h-8 w-8 place-items-center rounded-lg text-text-muted transition hover:bg-primary-soft hover:text-primary"
            title="Yenile"
            aria-label="Yenile"
          >
            <RefreshCw className={cn('h-4 w-4', refsLoading && 'animate-spin')} />
          </button>
        </>
      }
      className="top-2 z-[60] mb-3 shadow-[0_1px_8px_rgba(0,0,0,0.04)]"
    />
  );

  return (
    <SalesWorkspaceShell className="min-h-0 bg-page-background text-text-body">
      <SalesWorkspaceBody className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-0 pt-2 sm:px-4 sm:pt-3 lg:px-5">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {freeInvoiceWorkspaceTopbar}
          <form
            onSubmit={onSubmitForm}
            onKeyDown={(e) => {
              // Enter ile istemsiz form gönderimini engelle (alanlar arası gezinirken yanlışlıkla
              // kaydetmesin). Textarea içindeki satır başına ve gönder butonuna izin ver.
              const target = e.target as HTMLElement;
              if (e.key === 'Enter' && target.tagName !== 'TEXTAREA' && target.getAttribute('type') !== 'submit') {
                e.preventDefault();
              }
            }}
            className="flex min-h-0 flex-1 flex-col overflow-hidden"
          >
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-y-contain">
            <SalesViewBannerStack items={freeInvoiceBannerItems} className="mb-1" />

            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
              <div className="min-w-0 space-y-4">
                <div className={qCard}>
                  <div className={qCardHead}>
                    <span className={qCardHeadTitle}>Cari / serbest fatura</span>
                    <span className={qCardSub}>Sipariş ve irsaliye yok · doğrudan fatura</span>
                  </div>
                  <div className="space-y-3 p-[18px]">
                    <div className="flex flex-col gap-1">
                      <span className={qLabel}>Cari *</span>
                      <div className="relative flex gap-2" ref={partnerComboWrapRef}>
                        <div className="relative min-w-0 flex-1">
                          <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                          <input
                            ref={partnerComboInputRef}
                            type="search"
                            className={qField}
                            value={partnerMenuOpen ? partnerQuery : selectedPartnerSummary}
                            onFocus={() => {
                              if (!canEdit) return;
                              setPartnerMenuOpen(true);
                            }}
                            onChange={(e) => {
                              if (!canEdit) return;
                              setPartnerMenuOpen(true);
                              setPartnerQuery(e.target.value);
                            }}
                            placeholder="Cari ara (kod, arama adı, ünvan, VKN)… (SH)"
                            disabled={!canEdit}
                            autoComplete="off"
                          />
                        </div>
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => setPartnerAdvPickOpen(true)}
                          className="inline-flex shrink-0 items-center justify-center rounded-lg border border-border bg-white px-3 py-2 text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50"
                          aria-label="Gelişmiş müşteri arama"
                          title="Gelişmiş arama: VKN, ünvan, arama adı, sıralama (cari fiş ile aynı)"
                        >
                          <Search className="h-4 w-4" aria-hidden />
                        </button>
                        {partnerMenuOpen && canEdit ? (
                          <div
                            className="absolute left-0 top-full z-30 mt-1 w-full min-w-[min(280px,92vw)] max-w-[92vw] overflow-hidden rounded-lg border border-border bg-white text-xs shadow-lg sm:min-w-[min(520px,92vw)]"
                            role="listbox"
                            onMouseDown={(e) => e.preventDefault()}
                          >
                            <div className="max-h-56 overflow-auto">
                              <PartnerQuickPickTable
                                rows={partnerPickList}
                                branches={[]}
                                activeId={partnerId}
                                emptyMessage={
                                  partnerQuery.trim()
                                    ? 'Kriterlere uygun müşteri yok.'
                                    : 'Kayıtlı müşteri bulunamadı.'
                                }
                                showCapHint={false}
                                onPick={(p) => {
                                  setPartnerId(p.id);
                                  setPartnerMenuOpen(false);
                                  setPartnerQuery(`${p.code} ${cariPartnerQuerySuffix(p)}`.trim());
                                  setShipExtra('');
                                  setBillExtra('');
                                  setShipAddrKey('');
                                  setBillAddrKey('');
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
                      {partnerId && canEdit ? (
                        <button
                          type="button"
                          className="mt-1 w-fit text-[11px] font-semibold text-primary underline-offset-2 hover:underline"
                          onClick={() => {
                            setPartnerId('');
                            setPartnerMenuOpen(false);
                            setPartnerQuery('');
                            setShipExtra('');
                            setBillExtra('');
                            setShipAddrKey('');
                            setBillAddrKey('');
                          }}
                        >
                          Müşteri seçimini temizle
                        </button>
                      ) : null}
                      <p className={qCardSub}>
                        Sipariş veya teslimat seçilmez; cari ve cari adresleri API&apos;den yüklenir.
                      </p>
                    </div>
                    {partnerId.trim() ? (
                      <div className="grid gap-2 rounded-xl border border-primary/20 bg-primary-soft/40 p-3 sm:grid-cols-3">
                        <div>
                          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-primary">Cari kod</p>
                          <p className="font-mono text-xs font-semibold text-text-heading">{partner?.code ?? '—'}</p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-primary">Para birimi</p>
                          <p className="text-xs font-semibold text-text-heading">{selectedCurrencyCode}</p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-primary">Kaynak</p>
                          <span className="inline-flex rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700">
                            Serbest
                          </span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </div>

                <div className={qCard}>
                  <div className={qCardHead}>
                    <span className={qCardHeadTitle}>Fatura başlığı</span>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-3.5 p-[18px] lg:grid-cols-4">
                    <div className="flex flex-col gap-1">
                      <span className={qLabel}>Fatura tarihi *</span>
                      <input
                        type="date"
                        value={invoiceDate}
                        onChange={(e) => setInvoiceDate(e.target.value)}
                        disabled={!canEdit}
                        className={qField}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className={qLabel}>Belge no</span>
                      <input
                        value={documentNo}
                        onChange={(e) => setDocumentNo(e.target.value)}
                        disabled={!canEdit}
                        placeholder="Otomatik veya manuel"
                        className={`${qField} font-mono`}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className={qLabel}>Vade</span>
                      <input
                        type="date"
                        value={dueDate}
                        onChange={(e) => setDueDate(e.target.value)}
                        disabled={!canEdit}
                        className={qField}
                      />
                    </div>
                    <div className="flex flex-col gap-1">
                      <span className={qLabel}>Para birimi</span>
                      <select
                        value={currencyCode}
                        onChange={(e) => {
                          setCurrencyCode(e.target.value.toUpperCase());
                          setExchangeRateStr('');
                          // Para birimi değişti → yeni birim için auto-fill'e tekrar izin ver.
                          fxRateTouchedRef.current = false;
                        }}
                        disabled={!canEdit}
                        className={qField}
                      >
                        <option value="TRY">TRY</option>
                        <option value="USD">USD</option>
                        <option value="EUR">EUR</option>
                        <option value="GBP">GBP</option>
                      </select>
                    </div>
                    <div className="flex flex-col gap-1 lg:col-span-2">
                      <span className={qLabel}>Stok çıkış deposu</span>
                      <select
                        value={warehouseId}
                        onChange={(e) => setWarehouseId(e.target.value)}
                        disabled={!canEdit}
                        className={qField}
                      >
                        <option value="">Varsayılan depo</option>
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.code} — {w.name}
                          </option>
                        ))}
                      </select>
                    </div>
                    {currencyCode !== 'TRY' ? (
                      <>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Kur tarihi</span>
                          <input
                            type="date"
                            value={rateDateStr || invoiceDate}
                            onChange={(e) => setRateDateStr(e.target.value)}
                            disabled={!canEdit}
                            className={qField}
                          />
                        </div>
                        <div className="flex flex-col gap-1">
                          <span className={qLabel}>Kur (TRY)</span>
                          <input
                            value={exchangeRateStr}
                            onChange={(e) => {
                              fxRateTouchedRef.current = true;
                              setExchangeRateStr(e.target.value);
                            }}
                            disabled={!canEdit}
                            className={`${qField} tabular-nums`}
                          />
                        </div>
                      </>
                    ) : null}
                    <div className="flex flex-col gap-1 lg:col-span-4">
                      <span className={qLabel}>Not</span>
                      <textarea
                        value={note}
                        onChange={(e) => setNote(e.target.value)}
                        disabled={!canEdit}
                        placeholder="Fatura notu, ödeme koşulları…"
                        className={`${qField} h-auto min-h-[72px] resize-y leading-relaxed`}
                      />
                    </div>
                    {currencyCode !== 'TRY' ? (
                      <p className={`${qCardSub} lg:col-span-4`}>
                        {generalRatesData
                          ? `TCMB: ${generalRatesData.resolved_date}${generalRatesData.used_fallback ? ' (fallback)' : ''}`
                          : 'Kur bilgisi yüklenemedi; elle girin.'}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className={qCard}>
                  <div className={qCardHead}>
                    <span className={qCardHeadTitle}>Adresler</span>
                    <span className={qCardSub}>Anlık görüntü olarak kaydedilir</span>
                  </div>
                  <div className="grid gap-4 p-[18px] md:grid-cols-2">
                    <div className="flex flex-col gap-2 rounded-xl border border-border bg-slate-50/50 p-3">
                      <div className="flex items-center gap-2">
                        <span className="grid h-7 w-7 place-items-center rounded-md bg-white text-primary shadow-sm">
                          <Truck className="h-3.5 w-3.5" />
                        </span>
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-text-body">Sevk adresi</span>
                      </div>
                      <span className={qLabel}>Kayıtlı sevk adresi</span>
                      {partner && shipAddrOptions.length > 0 ? (
                        <select
                          value={shipAddrKey}
                          onChange={(e) => onShipAddrChange(e.target.value)}
                          disabled={!canEdit}
                          className={qField}
                        >
                          <option value="">Kayıtlı adres seçin…</option>
                          {shipAddrOptions.map((o) => (
                            <option key={o.key} value={o.key}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <p className={qCardSub}>Önce müşteri seçin; kayıtlı adres yoksa aşağıya yazın.</p>
                      )}
                      <textarea
                        value={shipExtra}
                        onChange={(e) => setShipExtra(e.target.value)}
                        disabled={!canEdit}
                        placeholder={shipSnapshotHint.trim() ? shipSnapshotHint : 'Sevk adres detayı'}
                        className={`${qField} h-auto min-h-[88px] resize-y leading-relaxed`}
                      />
                    </div>
                    <div className="flex flex-col gap-2 rounded-xl border border-border bg-slate-50/50 p-3">
                      <div className="flex items-center gap-2">
                        <span className="grid h-7 w-7 place-items-center rounded-md bg-white text-primary shadow-sm">
                          <ReceiptText className="h-3.5 w-3.5" />
                        </span>
                        <span className="text-[11px] font-semibold uppercase tracking-[0.06em] text-text-body">Fatura adresi</span>
                      </div>
                      <span className={qLabel}>Kayıtlı fatura adresi</span>
                      {partner && billAddrOptions.length > 0 ? (
                        <select
                          value={billAddrKey}
                          onChange={(e) => onBillAddrChange(e.target.value)}
                          disabled={!canEdit}
                          className={qField}
                        >
                          <option value="">Kayıtlı adres seçin…</option>
                          {billAddrOptions.map((o) => (
                            <option key={o.key} value={o.key}>
                              {o.label}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <p className={qCardSub}>Önce müşteri seçin; kayıtlı adres yoksa aşağıya yazın.</p>
                      )}
                      <textarea
                        value={billExtra}
                        onChange={(e) => setBillExtra(e.target.value)}
                        disabled={!canEdit}
                        placeholder={billSnapshotHint.trim() ? billSnapshotHint : 'Fatura adres detayı'}
                        className={`${qField} h-auto min-h-[88px] resize-y leading-relaxed`}
                      />
                    </div>
                  </div>
                </div>

                {loaded && ((loaded.e_invoice_uuid ?? '').trim() || (loaded.e_invoice_sent_at ?? '').toString().trim()) ? (
                  <div className={qCard}>
                    <div className={cn(qCardHead, 'justify-between')}>
                      <span className={qCardHeadTitle}>e-Fatura durumu</span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-[10px] font-semibold text-teal-700">
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                        Kayıtlı
                      </span>
                    </div>
                    <div className="p-[18px]">
                      <div className="flex gap-3 rounded-xl border border-teal-200 bg-teal-50/60 p-3">
                        <div className="grid h-8 w-8 place-items-center rounded-lg bg-teal-600 text-white">
                          <Check className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5 text-xs text-text-body">
                          <div className="font-semibold text-teal-800">e-Fatura gönderim kaydı</div>
                          <div>
                            <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-text-muted">UUID</span>
                            <span className="rounded border border-teal-200 bg-white px-1.5 py-0.5 font-mono text-[10px] text-teal-800">
                              {loaded.e_invoice_uuid ?? '—'}
                            </span>
                          </div>
                          <div>
                            <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-text-muted">Tür</span>
                            {loaded.e_invoice_type ?? 'e-Fatura'}
                          </div>
                          <div>
                            <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-text-muted">Gönderim</span>
                            {toTrDateTime(loaded.e_invoice_sent_at ?? loaded.created_at)}
                          </div>
                          <div>
                            <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-text-muted">Durum</span>
                            <span className="font-semibold text-green-700">{loaded.e_invoice_status ?? '—'}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : null}

                <div className={qCard}>
                  <div className={cn(qCardHead, 'flex-wrap justify-between gap-2')}>
                    <span className={qCardHeadTitle}>Fatura kalemleri</span>
                    {canEdit ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-primary/30 bg-transparent px-3 py-1.5 text-[11px] font-bold text-primary transition-colors hover:border-solid hover:bg-primary-soft"
                        onClick={() => setLines((prev) => [...prev, emptyDraftLine()])}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Kalem ekle
                      </button>
                    ) : null}
                  </div>
                  <div className="mx-[18px] mt-3 rounded-lg border border-primary/25 bg-primary-soft/40 px-3 py-2 text-[11px] text-primary">
                    <p>
                      Malzeme: Sağdaki <strong>SH</strong> ile listeden seçin veya koda göre yazarak eşleştirin. ÖTV ve TRY karşılıkları satır
                      detayında görünür.
                    </p>
                    {selectedCurrencyCode !== 'TRY' && selectedCurrencyCode !== 'TL' && sourceRateToTry != null && sourceRateToTry > 0 ? (
                      <p className="mt-1 text-[10px] opacity-90">
                        TRY karşılıkları: 1 {selectedCurrencyCode} = {formatMoneyTr(sourceRateToTry, 'TRY')} (üstteki kur).
                      </p>
                    ) : null}
                  </div>
                  <div className="overflow-x-auto p-2 pb-4">
                    <table className={cn('w-full min-w-[980px] border-collapse text-xs', invoiceViewMode && SALES_VIEW_TABLE_CLASS)}>
                      <thead className="bg-slate-50">
                        <tr>
                          <th className="w-8 border-b-2 border-slate-200 px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">#</th>
                          <th className="border-b-2 border-slate-200 px-2 py-2 text-left text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Malzeme</th>
                          <th className="border-b-2 border-slate-200 px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Birim</th>
                          <th className="border-b-2 border-slate-200 px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Miktar</th>
                          <th className="border-b-2 border-slate-200 px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Birim fiyat</th>
                          <th className="border-b-2 border-slate-200 px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">İskonto</th>
                          <th className="border-b-2 border-slate-200 px-2 py-2 text-center text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">KDV</th>
                          <th className="border-b-2 border-slate-200 px-2 py-2 text-right text-[9.5px] font-extrabold uppercase tracking-[0.06em] text-slate-500">Satır toplam</th>
                          <th className="w-10 border-b-2 border-slate-200 px-0 py-2" />
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((ln, rowIdx) => {
                          const mat = ln.material_id ? materialById.get(ln.material_id) : undefined;
                          const qty = parseDecimalNullable(ln.quantity) ?? 0;
                          let unitEx = parseDecimalNullable(ln.unit_price) ?? 0;
                          if (!ln.unit_price.trim() && mat) {
                            const sp = parseFloat(String(mat.sales_price ?? '0'));
                            unitEx = Number.isFinite(sp) ? sp : 0;
                          }
                          let vatP = parseDecimalNullable(ln.vat_rate) ?? 0;
                          if (!ln.vat_rate.trim() && mat) {
                            const v = parseFloat(String(mat.sales_vat_rate ?? mat.vat_rate ?? '0'));
                            vatP = Number.isFinite(v) ? v : 0;
                          }
                          let otvP = parseDecimalNullable(ln.otv_rate) ?? 0;
                          if (!ln.otv_rate.trim() && mat) {
                            const o = parseFloat(String(mat.special_consumption_tax_rate ?? '0'));
                            otvP = Number.isFinite(o) ? o : 0;
                          }
                          const grossEx = lineGrossExVat(qty, unitEx);
                          const netAfterDisc = applyLineDiscounts(
                            grossEx,
                            ln.line_discount_percent.trim() ? parseDecimalNullable(ln.line_discount_percent) : null,
                            ln.line_discount_amount.trim() ? parseDecimalNullable(ln.line_discount_amount) : null,
                          );
                          const otvAmt = lineOtvAmount(netAfterDisc, otvP);
                          const vatAmt = lineVatAmount(netAfterDisc + otvAmt, vatP);
                          const lineInc = netAfterDisc + otvAmt + vatAmt;
                          const isTryDoc = selectedCurrencyCode === 'TRY' || selectedCurrencyCode === 'TL';
                          const k =
                            isTryDoc || sourceRateToTry == null || sourceRateToTry <= 0 ? null : sourceRateToTry;
                          const unitInTry = k != null ? unitEx * k : isTryDoc ? unitEx : null;
                          const lineTotalInTry = k != null ? lineInc * k : isTryDoc ? lineInc : null;
                          const rowDis = !canEdit;
                          const open = expandedLineKeys[ln.key];
                          const lineBom = bomByLineKey[ln.key];
                          const matIsPackage = Boolean(mat?.bundle_type);
                          const matHasBom =
                            matIsPackage ||
                            (ln.material_id ? materialBomPresence[ln.material_id] === true : false) ||
                            lineBom?.status === 'tree';
                          const subComponentButtonTitle = matIsPackage
                            ? 'Paket alt bileşen detayı'
                            : 'BOM alt bileşen detayı';
                          return (
                            <Fragment key={ln.key}>
                              <tr className="group/qline border-b border-slate-200 transition-colors hover:bg-[#faf9ff]">
                                <td className="px-2 py-2 text-center align-middle">
                                  <span className="inline-flex h-[22px] w-[22px] items-center justify-center rounded-md bg-slate-200 text-[10.5px] font-bold text-slate-600">
                                    {rowIdx + 1}
                                  </span>
                                </td>
                                <td className="px-2 py-2 align-middle">
                                  <div className="flex min-w-0 items-center gap-1">
                                    {matHasBom ? (
                                      <button
                                        type="button"
                                        className="mr-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-primary/30 bg-white text-primary transition hover:bg-primary-soft disabled:opacity-50"
                                        onClick={() => toggleLineExpand(ln.key)}
                                        aria-expanded={open}
                                        disabled={refsLoading}
                                        title={subComponentButtonTitle}
                                      >
                                        {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                                      </button>
                                    ) : null}
                                    <input
                                      className={`${lineFieldClass} h-9 min-w-0 flex-1 text-[11px]`}
                                      value={
                                        materialSearchByLine[ln.key] ??
                                        (ln.material_id ? `${mat?.material_number ?? ''} — ${mat?.name ?? ''}` : '')
                                      }
                                      onChange={(e) => {
                                        const raw = e.target.value;
                                        if (!normalizeMaterialComboQuery(raw)) {
                                          setMaterialSearchByLine((prev) => {
                                            const n = { ...prev };
                                            delete n[ln.key];
                                            return n;
                                          });
                                          setLines((prev) =>
                                            prev.map((x) => (x.key === ln.key ? { ...x, material_id: '' } : x)),
                                          );
                                          return;
                                        }
                                        setMaterialSearchByLine((prev) => ({ ...prev, [ln.key]: raw }));
                                        const hit = findMaterialByComboInput(sortedMaterials, raw);
                                        if (hit) {
                                          setMaterialSearchByLine((prev) => {
                                            const n = { ...prev };
                                            delete n[ln.key];
                                            return n;
                                          });
                                          setLines((prev) =>
                                            prev.map((x) => {
                                              if (x.key !== ln.key) return x;
                                              // Aynı malzemeye yeniden eşleşince default'ları YENİDEN uygulama —
                                              // kullanıcının elle değiştirdiği fiyat/KDV/birim ezilmesin (S-4).
                                              if (x.material_id === hit.id) return x;
                                              return applyMaterialDefaults({ ...x, material_id: hit.id }, hit);
                                            }),
                                          );
                                        }
                                      }}
                                      placeholder="Kod veya ad (SH ile liste)"
                                      disabled={rowDis || refsLoading}
                                    />
                                    <button
                                      type="button"
                                      className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-primary/30 bg-primary-soft px-2 text-[10px] font-bold tracking-tight text-primary hover:bg-primary/10 disabled:opacity-50"
                                      onClick={() => openMaterialSearchHelp(ln.key)}
                                      disabled={rowDis}
                                      title="Malzeme listeden seç"
                                    >
                                      SH
                                    </button>
                                  </div>
                                  {mat ? (
                                    <p className="mt-0.5 text-[10px] text-text-muted">{materialTypeLabel(mat.material_type ?? '')}</p>
                                  ) : null}
                                </td>
                                <td className="px-2 py-2 align-middle">
                                  <select
                                    className={`${lineFieldClass} h-9 text-[11px]`}
                                    value={ln.unit_of_measure_id}
                                    onChange={(e) =>
                                      setLines((prev) =>
                                        prev.map((x) => (x.key === ln.key ? { ...x, unit_of_measure_id: e.target.value } : x)),
                                      )
                                    }
                                    disabled={rowDis}
                                  >
                                    <option value="">—</option>
                                    {units.map((u) => (
                                      <option key={u.id} value={u.id}>
                                        {u.code}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="px-2 py-2 text-right align-middle">
                                  <input
                                    className={`${lineFieldClass} h-9 text-right tabular-nums`}
                                    value={ln.quantity}
                                    onChange={(e) =>
                                      setLines((prev) => prev.map((x) => (x.key === ln.key ? { ...x, quantity: sanitizeDecimalInput(e.target.value) } : x)))
                                    }
                                    onBlur={() =>
                                      setLines((prev) =>
                                        prev.map((x) =>
                                          x.key === ln.key ? { ...x, quantity: formatDecimalInput(x.quantity, 6, 0) } : x,
                                        ),
                                      )
                                    }
                                    disabled={rowDis}
                                    inputMode="decimal"
                                  />
                                </td>
                                <td className="px-2 py-2 text-right align-middle">
                                  <input
                                    className={`${lineFieldClass} h-9 text-right tabular-nums`}
                                    value={ln.unit_price}
                                    onChange={(e) =>
                                      setLines((prev) =>
                                        prev.map((x) => (x.key === ln.key ? { ...x, unit_price: sanitizeDecimalInput(e.target.value) } : x)),
                                      )
                                    }
                                    onBlur={() =>
                                      setLines((prev) =>
                                        prev.map((x) =>
                                          x.key === ln.key ? { ...x, unit_price: formatDecimalInput(x.unit_price, 2, 2) } : x,
                                        ),
                                      )
                                    }
                                    disabled={rowDis}
                                    inputMode="decimal"
                                  />
                                  {unitInTry != null && !isTryDoc ? (
                                    <p className="mt-0.5 text-[10px] tabular-nums text-text-muted">
                                      ≈ {formatMoneyTr(unitInTry, 'TRY')} / birim
                                    </p>
                                  ) : null}
                                </td>
                                <td className="px-2 py-2 align-middle">
                                  <input
                                    className={`${lineFieldClass} h-9 text-center tabular-nums`}
                                    value={ln.line_discount_percent}
                                    onChange={(e) =>
                                      setLines((prev) =>
                                        prev.map((x) =>
                                          x.key === ln.key ? { ...x, line_discount_percent: sanitizeDecimalInput(e.target.value) } : x,
                                        ),
                                      )
                                    }
                                    onBlur={() =>
                                      setLines((prev) =>
                                        prev.map((x) =>
                                          x.key === ln.key
                                            ? { ...x, line_discount_percent: formatDecimalInput(x.line_discount_percent, 2, 2) }
                                            : x,
                                        ),
                                      )
                                    }
                                    disabled={rowDis}
                                    inputMode="decimal"
                                    placeholder="%"
                                  />
                                </td>
                                <td className="px-2 py-2 align-middle">
                                  <select
                                    className={`${lineFieldClass} h-9 min-w-[72px] text-center tabular-nums`}
                                    value={taxRateSelectValue(ln.vat_rate, TAX_RATE_OPTIONS)}
                                    onChange={(e) =>
                                      setLines((prev) => prev.map((x) => (x.key === ln.key ? { ...x, vat_rate: e.target.value } : x)))
                                    }
                                    disabled={rowDis}
                                  >
                                    {TAX_RATE_OPTIONS.map((rate) => (
                                      <option key={`vat-${rate}`} value={rate}>
                                        {rate}
                                      </option>
                                    ))}
                                  </select>
                                </td>
                                <td className="px-2 py-2 text-right align-middle">
                                  <span className="font-semibold tabular-nums text-text-heading">
                                    {formatMoneyTr(netAfterDisc, selectedCurrencyCode)}
                                  </span>
                                  {!isTryDoc && lineTotalInTry != null ? (
                                    <p className="mt-0.5 text-[10px] tabular-nums text-text-muted">
                                      ≈ {formatMoneyTr(lineTotalInTry, 'TRY')} vd
                                    </p>
                                  ) : null}
                                </td>
                                <td className="px-0 py-2 text-center align-middle">
                                  <button
                                    type="button"
                                    className="mx-auto flex h-7 w-7 items-center justify-center rounded-md text-slate-300 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-30"
                                    onClick={() => setLines((prev) => prev.filter((x) => x.key !== ln.key))}
                                    disabled={rowDis || lines.length <= 1}
                                    aria-label="Satırı sil"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </td>
                              </tr>
                              {open && mat ? (
                                <tr className="border-b border-slate-200 bg-slate-50/70">
                                  <td colSpan={9} className="px-4 py-3 text-[11px] text-text-body">
                                    <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
                                      <p>
                                        <span className="text-text-muted">Malzeme türü:</span>{' '}
                                        <span className="font-medium text-text-heading">{materialTypeLabel(mat.material_type ?? '')}</span>
                                      </p>
                                      <p>
                                        <span className="text-text-muted">Kısa ad:</span> {mat.short_name ?? '—'}
                                      </p>
                                      <p>
                                        <span className="text-text-muted">Liste satış fiyatı:</span> {mat.sales_price}
                                      </p>
                                      <p>
                                        <span className="text-text-muted">Paket tipi:</span> {mat.bundle_type ?? '—'}
                                      </p>
                                      <p>
                                        <span className="text-text-muted">GTIN:</span> {mat.gtin ?? '—'}
                                      </p>
                                      <p>
                                        <span className="text-text-muted">Satır net / ÖTV / KDV:</span>{' '}
                                        {formatMoneyTr(netAfterDisc, selectedCurrencyCode)} / {formatMoneyTr(otvAmt, selectedCurrencyCode)} /{' '}
                                        {formatMoneyTr(vatAmt, selectedCurrencyCode)}
                                      </p>
                                      <p>
                                        <span className="text-text-muted">KDV dahil satır:</span>{' '}
                                        {formatMoneyTr(lineInc, selectedCurrencyCode)}
                                      </p>
                                    </div>
                                    <div className="mt-3 flex flex-wrap gap-3">
                                      <label className="text-[11px] text-text-muted">
                                        ÖTV %
                                        <select
                                          className={`${qField} mt-0.5 h-9 w-24 text-xs`}
                                          value={taxRateSelectValue(ln.otv_rate, TAX_RATE_OPTIONS)}
                                          onChange={(e) =>
                                            setLines((prev) => prev.map((x) => (x.key === ln.key ? { ...x, otv_rate: e.target.value } : x)))
                                          }
                                          disabled={rowDis}
                                        >
                                          {TAX_RATE_OPTIONS.map((rate) => (
                                            <option key={`otv-${rate}`} value={rate}>
                                              {rate}
                                            </option>
                                          ))}
                                        </select>
                                      </label>
                                      <label className="text-[11px] text-text-muted">
                                        İskonto tutar (satır)
                                        <input
                                          className={`${qField} mt-0.5 h-9 w-28 text-xs`}
                                          value={ln.line_discount_amount}
                                          onChange={(e) =>
                                            setLines((prev) =>
                                              prev.map((x) =>
                                                x.key === ln.key ? { ...x, line_discount_amount: sanitizeDecimalInput(e.target.value) } : x,
                                              ),
                                            )
                                          }
                                          onBlur={() =>
                                            setLines((prev) =>
                                              prev.map((x) =>
                                                x.key === ln.key
                                                  ? { ...x, line_discount_amount: formatDecimalInput(x.line_discount_amount, 2, 2) }
                                                  : x,
                                              ),
                                            )
                                          }
                                          disabled={rowDis}
                                          inputMode="decimal"
                                        />
                                      </label>
                                    </div>
                                    {lineBom?.status === 'dynamic' ? (
                                      <p className="mt-2 text-xs leading-relaxed text-text-muted">{lineBom.message}</p>
                                    ) : null}
                                    {lineBom?.status === 'error' ? (
                                      <p className="mt-2 text-xs text-red-700">{lineBom.message ?? 'BOM bilgisi alınamadı.'}</p>
                                    ) : null}
                                  </td>
                                </tr>
                              ) : null}
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <aside className="min-w-0 space-y-4 lg:sticky lg:top-4 lg:self-start">
                {partner ? (
                  <PartnerInsightCard
                    partnerDetail={partner}
                    customerRole={customerRole}
                    voucherBalance={voucherBalance}
                    balanceLoading={balanceLoading}
                    className="mt-0"
                  />
                ) : null}
                <SummaryCard
                  title="TOPLAM"
                  rows={[
                    { label: 'Brüt', value: formatMoneyTr(totals.subtotalEx, selectedCurrencyCode) },
                    {
                      label: 'Satır iskontosu',
                      value: `− ${formatMoneyTr(totals.lineLevelDiscountEx, selectedCurrencyCode)}`,
                    },
                    { label: 'Ara toplam', value: formatMoneyTr(totals.netExAfterHeader, selectedCurrencyCode) },
                    ...(totals.otvTotal > 0
                      ? [{ label: 'ÖTV', value: formatMoneyTr(totals.otvTotal, selectedCurrencyCode) }]
                      : []),
                    ...(vatBreakdown.vatByRate.length > 0
                      ? vatBreakdown.vatByRate.map((r) => ({
                          label: `KDV %${r.ratePercent}`,
                          value: formatMoneyTr(r.amount, selectedCurrencyCode),
                        }))
                      : [{ label: 'KDV', value: formatMoneyTr(totals.vatTotal, selectedCurrencyCode) }]),
                    {
                      label: totals.withheldTotal > 0 ? 'KDV Dahil Toplam' : 'GENEL TOPLAM',
                      value: formatMoneyTr(totals.grandIncVat, selectedCurrencyCode),
                      highlight: totals.withheldTotal <= 0,
                    },
                    ...(totals.withheldTotal > 0
                      ? [
                          {
                            label: 'Tevkifat',
                            value: `− ${formatMoneyTr(totals.withheldTotal, selectedCurrencyCode)}`,
                          },
                          {
                            label: 'ÖDENECEK TUTAR',
                            value: formatMoneyTr(totals.payable, selectedCurrencyCode),
                            highlight: true,
                          },
                        ]
                      : []),
                    ...(usdApprox != null ? [{ label: '≈ USD', value: fmt(usdApprox) }] : []),
                  ]}
                />
                <SummaryCard
                  title="VADE / TAHSİLAT"
                  rows={[
                    {
                      label: 'Vade tarihi',
                      value: dueDate.trim()
                        ? toTrDate(dueDate)
                        : partner?.customer?.sales_term_days != null
                          ? `${partner.customer.sales_term_days} gün (cari vadesi)`
                          : '—',
                    },
                    {
                      label: 'Vadeye kalan',
                      value: (() => {
                        const raw = dueDate.trim();
                        if (!raw) return '—';
                        const d = new Date(raw);
                        if (Number.isNaN(d.getTime())) return '—';
                        const t = new Date();
                        t.setHours(0, 0, 0, 0);
                        const diff = Math.round((d.getTime() - t.getTime()) / 86_400_000);
                        return diff > 0 ? `${diff} gün` : diff === 0 ? 'Bugün' : `${Math.abs(diff)} gün gecikmiş`;
                      })(),
                    },
                    { label: 'Tahsil durumu', value: 'Bekliyor' },
                    { label: 'Bağlı çek/ödeme', value: '—' },
                  ]}
                  footer={
                    !checklistAllOk && canEdit ? (
                      <ul className="space-y-1.5 text-[11px] text-text-muted">
                        {checklist
                          .filter((item) => !item.ok)
                          .map((item) => (
                            <li key={item.label}>• {item.label}</li>
                          ))}
                        <li className="pt-1 text-[10px]">Tüm kontroller tamamlanınca fatura kaydedilebilir.</li>
                      </ul>
                    ) : null
                  }
                />
              </aside>
            </div>
          </div>

          <WorkspaceFooter className="!relative z-20 mt-0 w-full max-w-full rounded-t-xl border-t border-x-0 sm:px-3 lg:px-5">
            <WorkspaceFooterTotalsSection
              metrics={
                <>
                  <SalesFooterMetric label="Net" value={formatMoneyTr(totals.netExAfterHeader, selectedCurrencyCode)} />
                  <SalesFooterMetric label="ÖTV" value={formatMoneyTr(totals.otvTotal, selectedCurrencyCode)} />
                  <SalesFooterMetric label="KDV" value={formatMoneyTr(totals.vatTotal, selectedCurrencyCode)} />
                  {totals.withheldTotal > 0 ? (
                    <SalesFooterMetric label="Tevkifat" value={`− ${formatMoneyTr(totals.withheldTotal, selectedCurrencyCode)}`} />
                  ) : null}
                  <SalesFooterMetric
                    label={totals.withheldTotal > 0 ? 'Ödenecek' : 'Genel'}
                    value={formatMoneyTr(totals.withheldTotal > 0 ? totals.payable : totals.grandIncVat, selectedCurrencyCode)}
                    currency={selectedCurrencyCode}
                    highlight
                    last
                  />
                </>
              }
              rightSlot={
                <SalesFooterProfitabilityButton
                  disabled
                  title="Kârlılık teklif ve sipariş ekranlarında kullanılabilir"
                />
              }
            />

            <WorkspaceFooterActionsSection
              secondary={
                <>
                  <SalesFooterPrintPdfButton onClick={() => showToast('Fatura PDF hazırlanıyor…', 'gray')} />
                  <SalesFooterListLink href={backHref} label="Fatura listesi" />
                </>
              }
              primary={
                <>
                  {canSendEInvoiceFromToolbar ? (
                    <Button
                      type="button"
                      variant="secondary"
                      size="sm"
                      disabled={eInvoiceSendBusy}
                      onClick={() => void onSendEInvoice()}
                      title="e-Fatura gönderim kaydı oluşturur (entegrasyon öncesi yerel işaretleme)"
                    >
                      {eInvoiceSendBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Zap className="h-4 w-4" />}
                      e-Fatura gönder
                    </Button>
                  ) : null}
                  {canDeleteInvoice ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-red-700"
                      disabled={busy}
                      onClick={() => void onDeleteInvoice()}
                      title={isDraft ? 'Taslağı sil' : 'Faturayı sil (stok + cari fiş geri alınır)'}
                    >
                      <Trash2 className="h-4 w-4" />
                      Sil
                    </Button>
                  ) : null}
                  <Button type="submit" variant="primary" size="sm" disabled={busy || !canEdit}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    {reviseMode ? 'Değişiklikleri kaydet' : 'Kaydet (taslak)'}
                  </Button>
                  {!reviseMode ? (
                    <Button
                      type="button"
                      variant="primary"
                      size="sm"
                      className="border border-primary-strong bg-primary-strong"
                      disabled={busy || !savedId || !isDraft || loadedIsCreditNote}
                      onClick={() => void onPost()}
                    >
                      Onayla
                    </Button>
                  ) : null}
                </>
              }
            />
          </WorkspaceFooter>
        </form>
        </div>
      </SalesWorkspaceBody>
      <MaterialSearchHelpDialog
        open={materialShOpen}
        materials={sortedMaterials}
        onClose={closeMaterialSearchHelp}
        onSelect={handleMaterialSearchHelpPick}
      />
      {toast ? (
        <div
          className={`fixed bottom-20 right-5 z-[100] inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-semibold text-white shadow-lg ${
            toast.tone === 'success'
              ? 'bg-green-600'
              : toast.tone === 'brand'
                ? 'bg-primary'
                : 'bg-slate-500'
          }`}
        >
          <Check className="h-3.5 w-3.5" />
          {toast.message}
        </div>
      ) : null}
      <SalesFlowActionPopup
        open={flowPopup != null}
        message={flowPopup?.message ?? ''}
        actions={flowPopup?.actions ?? []}
        onClose={() => setFlowPopup(null)}
      />
      <PartnerPickModal
        open={partnerAdvPickOpen}
        onClose={() => setPartnerAdvPickOpen(false)}
        title="Müşteri seç — gelişmiş arama"
        partners={customers}
        branches={[]}
        currentBranchId=""
        fieldClass={qField}
        disabled={!canEdit}
        initialSearchSeed={partnerQuery.trim() ? partnerQuery : selectedPartnerSummary}
        onSelect={(p) => {
          setPartnerId(p.id);
          setPartnerMenuOpen(false);
          setPartnerAdvPickOpen(false);
          setPartnerQuery(`${p.code} ${cariPartnerQuerySuffix(p)}`.trim());
          setShipExtra('');
          setBillExtra('');
          setShipAddrKey('');
          setBillAddrKey('');
        }}
      />
    </SalesWorkspaceShell>
  );
}
