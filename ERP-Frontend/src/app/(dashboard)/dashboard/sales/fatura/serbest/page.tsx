'use client';

import { Fragment, Suspense, useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, Loader2, Plus, ReceiptText, RefreshCw, Save, Search, Trash2, Truck, Zap } from 'lucide-react';

import Button from '@/components/ui/Button';
import { getPartner, getPartners, listPartnerAddresses, type PartnerAddressApiRow } from '@/features/partners/services/partnerApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { MaterialSearchHelpDialog } from '@/features/sales/components/MaterialSearchHelpDialog';
import { partnerAddressRowToSnapshot } from '@/features/sales/utils/partnerAddressSnapshot';
import { findMaterialByComboInput, normalizeMaterialComboQuery } from '@/features/sales/utils/salesMaterialCombo';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import {
  createStandaloneSalesInvoiceDraft,
  deleteSalesInvoice,
  getGeneralExchangeRatesByDate,
  getSalesInvoice,
  postStandaloneSalesInvoice,
  sendSalesInvoiceEInvoice,
  updateStandaloneSalesInvoiceDraft,
  type SalesInvoiceHeaderResponse,
  type SalesInvoiceStandaloneUpsert,
} from '@/features/sales/services/salesApi';
import { WorkspaceFooter } from '@/features/sales/components/workspace/WorkspaceFooter';
import {
  SalesFooterListLink,
  SalesFooterPrintPdfButton,
  SalesFooterProfitabilityButton,
  WorkspaceFooterActionsSection,
  WorkspaceFooterTotalsSection,
} from '@/features/sales/components/workspace/SalesFooterPresetButtons';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { WorkspaceTopbar } from '@/features/sales/components/workspace/WorkspaceTopbar';
import { SalesFlowLinks } from '@/features/sales/components/workspace/SalesFlowLinks';
import { SalesWorkspaceFlowModalTrigger } from '@/features/sales/components/workspace/SalesWorkspaceFlowModalTrigger';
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
} from '@/features/sales/utils/salesInvoiceEInvoice';
import {
  applyLineDiscounts,
  computeOrderMoneyTotals,
  formatMoneyTr,
  lineGrossExVat,
  lineOtvAmount,
  lineVatAmount,
  type LineMoneyInput,
} from '@/features/sales/utils/salesTotals';
import type { ExchangeRateDatePayload, MaterialResponse, PartnerAddressDto, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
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

const pageVars: CSSProperties = {
  '--brand': '#0066cc',
  '--brand-dk': '#002d62',
  '--brand-lt': '#e8f4ff',
  '--brand-mid': '#a8cce9',
  '--brand-text': '#002d62',
  '--green': '#16a34a',
  '--green-lt': '#dcfce7',
  '--green-bd': '#86efac',
  '--amber': '#d97706',
  '--amber-lt': '#fef3c7',
  '--red': '#dc2626',
  '--red-lt': '#fee2e2',
  '--blue': '#1d4ed8',
  '--blue-lt': '#eff6ff',
  '--teal': '#0d9488',
  '--teal-lt': '#f0fdfa',
  '--teal-bd': '#99f6e4',
  '--gray': '#64748b',
  '--bg': '#f3f4f8',
  '--card': '#ffffff',
  '--border': '#e4e8f0',
  '--border-lt': '#f1f5f9',
  '--text': '#111827',
  '--text-sm': '#374151',
  '--text-xs': '#6b7280',
  '--text-xxs': '#94a3b8',
} as CSSProperties;

const TAX_RATE_OPTIONS = ['0', '1', '8', '10', '18', '20'] as const;

/** Sipariş satırı alanlarıyla uyumlu kompakt stil */
const lineFieldClass =
  'w-full rounded-lg border border-[var(--border)] bg-white px-2.5 py-1.5 text-xs text-[var(--text-sm)] outline-none transition-[border,box-shadow] focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)] disabled:opacity-60';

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

function parseNum(raw: string): number {
  const n = Number(String(raw).replace(',', '.').trim());
  return Number.isFinite(n) ? n : 0;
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

function StandaloneInvoiceEditor() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const queryInvoiceId = searchParams.get('invoiceId')?.trim() ?? '';
  const returnTo = searchParams.get('returnTo')?.trim() ?? '';

  const backHref = returnTo || '/dashboard/sales/teklif-listesi?tab=invoice';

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
  const [flowPopup, setFlowPopup] = useState<{ message: string; actions: SalesFlowPopupAction[] } | null>(null);

  const partnerComboWrapRef = useRef<HTMLDivElement | null>(null);
  const partnerComboInputRef = useRef<HTMLInputElement | null>(null);
  const [partnerMenuOpen, setPartnerMenuOpen] = useState(false);
  const [partnerQuery, setPartnerQuery] = useState('');
  const [materialSearchByLine, setMaterialSearchByLine] = useState<Record<string, string>>({});
  const [materialShOpen, setMaterialShOpen] = useState(false);
  const materialShLineRef = useRef<string | null>(null);
  const hydratingAddressFromInvoiceRef = useRef(false);

  const materialOptions = useMemo(() => invoiceLineMaterials(materials), [materials]);
  const customers = useMemo(() => partners.filter((p) => p.roles?.is_customer), [partners]);
  const sortedMaterials = useMemo(
    () => [...materialOptions].sort((a, b) => a.material_number.localeCompare(b.material_number, 'tr')),
    [materialOptions],
  );
  const partnerPickList = useMemo(() => {
    const q = partnerQuery.trim().toLowerCase();
    const base = [...customers].sort((a, b) => a.code.localeCompare(b.code, 'tr'));
    if (!q) return base.slice(0, 100);
    return base
      .filter((p) => {
        const name = partnerDisplayName(p).toLowerCase();
        const legal = (p.legal_name ?? '').toLowerCase();
        const sn = (p.search_name ?? '').toLowerCase();
        const code = p.code.toLowerCase();
        return code.includes(q) || name.includes(q) || legal.includes(q) || sn.includes(q);
      })
      .slice(0, 100);
  }, [customers, partnerQuery]);

  const selectedPartnerSummary = useMemo(() => {
    const p = customers.find((x) => x.id === partnerId);
    if (!p) return '';
    return `${p.code} — ${partnerDisplayName(p)}`;
  }, [customers, partnerId]);

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const statusUp = (loaded?.status ?? 'DRAFT').toUpperCase();
  const isPosted = statusUp === 'POSTED';
  const isDraft = statusUp === 'DRAFT';
  const readOnly = isPosted || !isDraft;
  const canEdit = !readOnly;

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
    if (auto != null && auto > 0 && !exchangeRateStr.trim()) {
      setExchangeRateStr(String(auto));
    }
  }, [currencyCode, generalRatesByCurrency, exchangeRateStr]);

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
        const kind = (inv.invoice_kind ?? 'STANDARD').toUpperCase();
        if (kind === 'CREDIT_NOTE') {
          setError('Serbest satış sayfası yalnızca normal faturalar içindir. İade için satış faturası menüsünden İade belgesi ile başlatın.');
          return;
        }
        setLoaded(inv);
        setSavedId(inv.id);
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

  const totals = useMemo(() => {
    const moneyLines: LineMoneyInput[] = lines.map((l) => ({
      quantity: parseNum(l.quantity),
      unitPriceEx: parseNum(l.unit_price),
      vatRatePercent: parseNum(l.vat_rate),
      otvRatePercent: parseNum(l.otv_rate),
      lineDiscountPercent: l.line_discount_percent.trim() ? parseNum(l.line_discount_percent) : null,
      lineDiscountAmount: l.line_discount_amount.trim() ? parseNum(l.line_discount_amount) : null,
    }));
    return computeOrderMoneyTotals({
      lines: moneyLines,
      headerDiscountType: 'none',
      headerDiscountValue: null,
    });
  }, [lines]);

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
          { label: 'Taslağı aç', href: `/dashboard/sales/fatura/serbest?invoiceId=${encodeURIComponent(inv.id)}` },
          { label: 'Onayla', onClick: () => void onPost(), variant: 'primary' },
        ],
      });
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  const onPost = async () => {
    if (!savedId) {
      setError('Önce taslak kaydedin.');
      return;
    }
    setError('');
    setMsg('');
    setBusy(true);
    try {
      const inv = await postStandaloneSalesInvoice(savedId);
      setLoaded(inv);
      setMsg('Fatura onaylandı (stok ve cari fiş).');
      showToast('Fatura onaylandı.', 'success');
      setFlowPopup({
        message: 'Fatura onaylandı.',
        actions: [
          { label: 'Faturayı aç', href: `/dashboard/sales/fatura/serbest?invoiceId=${encodeURIComponent(inv.id)}` },
          { label: 'Fatura listesi', href: '/dashboard/sales/teklif-listesi?tab=invoice', variant: 'primary' },
        ],
      });
    } catch (e) {
      setError(getAxiosErrorMessage(e as AxiosError));
    } finally {
      setBusy(false);
    }
  };

  const onDeleteDraft = async () => {
    if (!savedId) return;
    if (!window.confirm('Taslak fatura silinsin mi?')) return;
    setBusy(true);
    setError('');
    try {
      await deleteSalesInvoice(savedId);
      showToast('Taslak silindi.', 'gray');
      setFlowPopup({
        message: 'Taslak silindi.',
        actions: [{ label: 'Fatura listesi', href: '/dashboard/sales/teklif-listesi?tab=invoice' }],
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

  const onSubmitForm = async (e: FormEvent) => {
    e.preventDefault();
    await onSaveDraft();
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
      <SalesWorkspaceFlowModalTrigger>
        <SalesFlowLinks
          quote={{ kind: 'disabled', title: 'Serbest faturada teklif adımı yok' }}
          order={{ kind: 'disabled', title: 'Serbest faturada sipariş adımı yok' }}
          delivery={{ kind: 'disabled', title: 'Serbest faturada teslimat adımı yok' }}
          invoice={{ kind: 'current', label: 'Serbest fatura' }}
          credit={{ kind: 'disabled', title: 'İade için siparişli fatura veya iade akışını kullanın' }}
        />
      </SalesWorkspaceFlowModalTrigger>
    ),
    [],
  );

  const boundInvoiceHref = returnTo.trim()
    ? `/dashboard/sales/fatura?returnTo=${encodeURIComponent(returnTo)}`
    : '/dashboard/sales/fatura';

  const freeInvoiceWorkspaceTopbar = (
    <WorkspaceTopbar
      title="Serbest satış faturası"
      subtitle="Sipariş ve irsaliye olmadan doğrudan fatura kesimi."
      backHref={backHref}
      backLabel="Fatura listesine dön"
      badges={
        <>
          <StatusPill label={freeInvoiceStatusLabel} tone={freeInvoiceStatusTone} />
          <StatusPill label={selectedCurrencyCode} />
          {freeInvoiceDocumentNo ? <StatusPill label={`Belge: ${freeInvoiceDocumentNo}`} /> : null}
          {invoiceViewMode && loaded ? (
            <div className="mr-3 hidden text-right sm:block">
              <p className="text-[9px] font-extrabold uppercase tracking-[0.08em] text-[var(--text-xxs)]">Genel tutar</p>
              <p className="text-sm font-extrabold tabular-nums text-[var(--brand)]">
                {fmt(totals.grandIncVat, 2)} {selectedCurrencyCode}
              </p>
            </div>
          ) : null}
        </>
      }
      flowLinks={freeInvoiceFlowLinksRow}
      utilityActions={
        <>
          {canSendEInvoiceFromToolbar ? (
            <button
              type="button"
              onClick={() => void onSendEInvoice()}
              disabled={eInvoiceSendBusy}
              className="inline-flex items-center gap-1 rounded-md border border-primary/25 bg-primary-soft px-2.5 py-1.5 text-xs font-semibold text-primary transition hover:brightness-[0.97] disabled:opacity-60"
              title="e-Fatura gönderim kaydı oluşturur (entegrasyon öncesi yerel işaretleme)"
            >
              {eInvoiceSendBusy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Zap className="h-3.5 w-3.5" />}
              e-Fatura gönder
            </button>
          ) : null}
          <Link
            href={boundInvoiceHref}
            className="hidden items-center rounded-lg border border-[var(--border)] bg-white px-2.5 py-1 text-[11px] font-bold text-[var(--text-sm)] shadow-sm hover:bg-slate-50 sm:inline-flex"
          >
            Siparişli fatura
          </Link>
          <span className="hidden h-5 w-px bg-[var(--border)] sm:block" aria-hidden />
          <button
            type="button"
            onClick={() => void loadRefs()}
            className="grid h-8 w-8 place-items-center rounded-lg text-[var(--text-xs)] transition hover:bg-[var(--brand-lt)] hover:text-[var(--brand)]"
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
    <SalesWorkspaceShell style={pageVars} className="min-h-0 bg-[var(--bg)] text-[var(--text)]">
      <SalesWorkspaceBody className="flex min-h-0 flex-1 flex-col overflow-hidden px-3 pb-0 pt-2 sm:px-4 sm:pt-3 lg:px-5">
        <div className="flex min-h-0 flex-1 flex-col overflow-hidden">
          {freeInvoiceWorkspaceTopbar}
          <form onSubmit={onSubmitForm} className="flex min-h-0 flex-1 flex-col overflow-hidden">
            <div className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-y-contain">
            <SalesViewBannerStack items={freeInvoiceBannerItems} className="mb-1" />

            <div className="grid items-start gap-3 lg:grid-cols-[minmax(0,1fr)_272px]">
              <div className="space-y-3">
                <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Serbest fatura</span>
                    <span className="text-[10px] text-[var(--text-xxs)]">Sipariş ve irsaliye yok</span>
                  </div>
                  <div className="space-y-3 p-4">
                    <div className="space-y-1">
                      <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Cari *</label>
                      <div className="relative" ref={partnerComboWrapRef}>
                        <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
                        <input
                          ref={partnerComboInputRef}
                          type="search"
                          className="h-10 w-full rounded-xl border border-[var(--border)] bg-white px-3 pr-9 text-sm outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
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
                          placeholder="Kod veya ünvan ile ara… (SH)"
                          disabled={!canEdit}
                          autoComplete="off"
                        />
                        {partnerMenuOpen && canEdit ? (
                          <ul
                            className="absolute z-30 mt-1 max-h-56 w-full overflow-auto rounded-lg border border-[var(--border)] bg-white py-1 text-xs shadow-lg"
                            role="listbox"
                          >
                            {partnerPickList.length === 0 ? (
                              <li className="px-3 py-2 text-[var(--text-xs)]">Sonuç yok</li>
                            ) : (
                              partnerPickList.map((p) => (
                                <li key={p.id}>
                                  <button
                                    type="button"
                                    className="flex w-full items-baseline gap-2 px-3 py-2 text-left hover:bg-slate-50"
                                    onMouseDown={(e) => e.preventDefault()}
                                    onClick={() => {
                                      setPartnerId(p.id);
                                      setPartnerMenuOpen(false);
                                      setPartnerQuery('');
                                      setShipExtra('');
                                      setBillExtra('');
                                      setShipAddrKey('');
                                      setBillAddrKey('');
                                    }}
                                  >
                                    <span className="shrink-0 font-mono text-[11px] text-[var(--text-xxs)]">{p.code}</span>
                                    <span className="min-w-0 font-medium text-[var(--text-sm)]">{partnerDisplayName(p)}</span>
                                  </button>
                                </li>
                              ))
                            )}
                            {customers.length > 100 && !partnerQuery.trim() ? (
                              <li className="border-t border-[var(--border)] px-3 py-1.5 text-[10px] text-[var(--text-xxs)]">
                                İlk 100 müşteri listelenir; daraltmak için arama yazın.
                              </li>
                            ) : null}
                          </ul>
                        ) : null}
                      </div>
                      {partnerId && canEdit ? (
                        <button
                          type="button"
                          className="mt-1 w-fit text-[11px] font-semibold text-[var(--brand)] underline-offset-2 hover:underline"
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
                      <p className="text-[10px] text-[var(--text-xxs)]">
                        Sipariş veya teslimat seçilmez; cari ve cari adresleri API&apos;den yüklenir (sipariş ekranıyla aynı kaynak).
                      </p>
                    </div>
                    {partnerId.trim() ? (
                      <div className="grid gap-2 rounded-xl border border-[var(--brand-mid)] bg-gradient-to-br from-[var(--brand-lt)] to-[#eeedf8] p-3 sm:grid-cols-3">
                        <div>
                          <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Cari kod</p>
                          <p className="font-mono text-xs font-semibold text-[var(--brand-text)]">{partner?.code ?? '—'}</p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Para birimi</p>
                          <p className="text-xs font-semibold text-[var(--brand-text)]">{selectedCurrencyCode}</p>
                        </div>
                        <div>
                          <p className="mb-0.5 text-[9px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Kaynak</p>
                          <span className="inline-flex rounded-md border border-amber-200 bg-[var(--amber-lt)] px-2 py-0.5 text-[10px] font-bold text-[var(--amber)]">
                            Serbest
                          </span>
                        </div>
                      </div>
                    ) : null}
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Fatura Başlık Bilgileri</span>
                  </div>
                  <div className="space-y-3 p-4">
                    <div className="grid gap-3 md:grid-cols-3">
                      <div className="space-y-1">
                        <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Fatura tarihi *</label>
                        <input
                          type="date"
                          value={invoiceDate}
                          onChange={(e) => setInvoiceDate(e.target.value)}
                          disabled={!canEdit}
                          className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Belge no</label>
                        <input
                          value={documentNo}
                          onChange={(e) => setDocumentNo(e.target.value)}
                          disabled={!canEdit}
                          placeholder="Otomatik veya manuel"
                          className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                        />
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Vade</label>
                        <input
                          type="date"
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          disabled={!canEdit}
                          className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 md:grid-cols-2">
                      <div className="space-y-1">
                        <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]"> Stok çıkış deposu</label>
                        <select
                          value={warehouseId}
                          onChange={(e) => setWarehouseId(e.target.value)}
                          disabled={!canEdit}
                          className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                        >
                          <option value="">Varsayılan depo</option>
                          {warehouses.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.code} — {w.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="space-y-1">
                        <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Not</label>
                        <textarea
                          value={note}
                          onChange={(e) => setNote(e.target.value)}
                          disabled={!canEdit}
                          placeholder="Fatura notu, ödeme koşulları…"
                          className="min-h-14 w-full resize-y rounded-lg border border-[var(--border)] px-2.5 py-2 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                        />
                      </div>
                    </div>
                    <div className="grid gap-3 md:grid-cols-3">
                      <div className="space-y-1">
                        <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Para birimi</label>
                        <select
                          value={currencyCode}
                          onChange={(e) => {
                            setCurrencyCode(e.target.value.toUpperCase());
                            setExchangeRateStr('');
                          }}
                          disabled={!canEdit}
                          className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                        >
                          <option value="TRY">TRY</option>
                          <option value="USD">USD</option>
                          <option value="EUR">EUR</option>
                          <option value="GBP">GBP</option>
                        </select>
                      </div>
                      {currencyCode !== 'TRY' ? (
                        <>
                          <div className="space-y-1">
                            <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Kur tarihi</label>
                            <input
                              type="date"
                              value={rateDateStr || invoiceDate}
                              onChange={(e) => setRateDateStr(e.target.value)}
                              disabled={!canEdit}
                              className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                            />
                          </div>
                          <div className="space-y-1">
                            <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Kur (TRY)</label>
                            <input
                              value={exchangeRateStr}
                              onChange={(e) => setExchangeRateStr(e.target.value)}
                              disabled={!canEdit}
                              className="h-9 w-full rounded-lg border border-[var(--border)] px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                            />
                          </div>
                        </>
                      ) : null}
                    </div>
                    {currencyCode !== 'TRY' ? (
                      <p className="text-[10px] text-[var(--text-xxs)]">
                        {generalRatesData
                          ? `TCMB: ${generalRatesData.resolved_date}${generalRatesData.used_fallback ? ' (fallback)' : ''}`
                          : 'Kur bilgisi yüklenemedi; elle girin.'}
                      </p>
                    ) : null}
                  </div>
                </section>

                <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Sevk &amp; Fatura Adresi</span>
                    <span className="text-[10px] text-[var(--text-xxs)]">Anlık görüntü olarak kaydedilir</span>
                  </div>
                  <div className="grid gap-3 p-4 md:grid-cols-2">
                    <div className="overflow-hidden rounded-lg border border-[var(--border-lt)]">
                      <div className="flex items-center gap-2 border-b border-[var(--border-lt)] bg-[var(--blue-lt)] px-3 py-2">
                        <span className="grid h-6 w-6 place-items-center rounded-md bg-white/70 text-[var(--blue)]">
                          <Truck className="h-3.5 w-3.5" />
                        </span>
                        <span className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-[var(--blue)]">Sevk Adresi</span>
                      </div>
                      <div className="space-y-2 p-3">
                        <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Kayıtlı sevk adresi</label>
                        {partner && shipAddrOptions.length > 0 ? (
                          <select
                            value={shipAddrKey}
                            onChange={(e) => onShipAddrChange(e.target.value)}
                            disabled={!canEdit}
                            className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                          >
                            <option value="">Kayıtlı adres seçin…</option>
                            {shipAddrOptions.map((o) => (
                              <option key={o.key} value={o.key}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="text-[10px] text-[var(--text-xxs)]">Önce müşteri seçin; kayıtlı adres yoksa aşağıya yazın.</p>
                        )}
                        <textarea
                          value={shipExtra}
                          onChange={(e) => setShipExtra(e.target.value)}
                          disabled={!canEdit}
                          placeholder={shipSnapshotHint.trim() ? shipSnapshotHint : 'Sevk adres detayı'}
                          className="min-h-[90px] w-full rounded-lg border border-[var(--border)] px-2.5 py-2 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                        />
                      </div>
                    </div>
                    <div className="overflow-hidden rounded-lg border border-[var(--border-lt)]">
                      <div className="flex items-center gap-2 border-b border-[var(--border-lt)] bg-[var(--brand-lt)] px-3 py-2">
                        <span className="grid h-6 w-6 place-items-center rounded-md bg-white/70 text-[var(--brand)]">
                          <ReceiptText className="h-3.5 w-3.5" />
                        </span>
                        <span className="text-[10px] font-extrabold uppercase tracking-[0.07em] text-[var(--brand)]">Fatura Adresi</span>
                      </div>
                      <div className="space-y-2 p-3">
                        <label className="text-[10px] font-extrabold uppercase tracking-[0.06em] text-[var(--text-xs)]">Kayıtlı fatura adresi</label>
                        {partner && billAddrOptions.length > 0 ? (
                          <select
                            value={billAddrKey}
                            onChange={(e) => onBillAddrChange(e.target.value)}
                            disabled={!canEdit}
                            className="h-9 w-full rounded-lg border border-[var(--border)] bg-white px-2.5 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                          >
                            <option value="">Kayıtlı adres seçin…</option>
                            {billAddrOptions.map((o) => (
                              <option key={o.key} value={o.key}>
                                {o.label}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="text-[10px] text-[var(--text-xxs)]">Önce müşteri seçin; kayıtlı adres yoksa aşağıya yazın.</p>
                        )}
                        <textarea
                          value={billExtra}
                          onChange={(e) => setBillExtra(e.target.value)}
                          disabled={!canEdit}
                          placeholder={billSnapshotHint.trim() ? billSnapshotHint : 'Fatura adres detayı'}
                          className="min-h-[90px] w-full rounded-lg border border-[var(--border)] px-2.5 py-2 text-xs outline-none focus:border-[var(--brand)] focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)]"
                        />
                      </div>
                    </div>
                  </div>
                </section>

                {loaded && ((loaded.e_invoice_uuid ?? '').trim() || (loaded.e_invoice_sent_at ?? '').toString().trim()) ? (
                  <section className="overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                    <div className="flex items-center justify-between border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                      <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">e-Fatura Durumu</span>
                      <span className="inline-flex items-center gap-1 rounded-full border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-2 py-0.5 text-[10px] font-semibold text-[var(--teal)]">
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />
                        Kayıtlı
                      </span>
                    </div>
                    <div className="p-4">
                      <div className="flex gap-3 rounded-xl border border-[var(--teal-bd)] bg-gradient-to-br from-[var(--teal-lt)] to-[#f0fafa] p-3">
                        <div className="grid h-8 w-8 place-items-center rounded-lg bg-[var(--teal)] text-white">
                          <Check className="h-4 w-4" />
                        </div>
                        <div className="min-w-0 flex-1 space-y-1.5 text-xs text-[var(--text-sm)]">
                          <div className="font-semibold text-[var(--teal)]">e-Fatura gönderim kaydı</div>
                          <div>
                            <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">UUID</span>
                            <span className="rounded border border-[var(--teal-bd)] bg-white px-1.5 py-0.5 font-mono text-[10px] text-[var(--teal)]">
                              {loaded.e_invoice_uuid ?? '—'}
                            </span>
                          </div>
                          <div>
                            <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">Tür</span>
                            {loaded.e_invoice_type ?? 'e-Fatura'}
                          </div>
                          <div>
                            <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">Gönderim</span>
                            {toTrDateTime(loaded.e_invoice_sent_at ?? loaded.created_at)}
                          </div>
                          <div>
                            <span className="mr-1 text-[10px] font-bold uppercase tracking-[0.06em] text-[var(--text-xxs)]">Durum</span>
                            <span className="font-semibold text-[var(--green)]">{loaded.e_invoice_status ?? '—'}</span>
                          </div>
                        </div>
                      </div>
                    </div>
                  </section>
                ) : null}

                <section className="mt-1 overflow-hidden rounded-xl border border-primary/25 bg-gradient-to-b from-[#f7f7ff] to-white shadow-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[var(--border-lt)] bg-[#fafafa] px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--brand)]">Kalemler</span>
                    {canEdit ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[var(--brand-mid)] bg-transparent px-3 py-1.5 text-[11px] font-bold text-[var(--brand)] transition-colors hover:border-solid hover:bg-[var(--brand-lt)]"
                        onClick={() => setLines((prev) => [...prev, emptyDraftLine()])}
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Kalem ekle
                      </button>
                    ) : null}
                  </div>
                  <div className="mx-4 mt-3 rounded-lg border border-[var(--brand-mid)]/40 bg-[var(--brand-lt)]/50 px-3 py-2 text-[11px] text-[var(--brand-text)]">
                    <p>
                      Malzeme: Sağdaki <strong>SH</strong> ile listeden seçin veya koda göre yazarak eşleştirin (sipariş satırı ile aynı). Paket ve
                      hizmet kalemleri dahildir.
                    </p>
                    {selectedCurrencyCode !== 'TRY' && selectedCurrencyCode !== 'TL' && sourceRateToTry != null && sourceRateToTry > 0 ? (
                      <p className="mt-1 text-[10px] opacity-90">
                        TRY sütunları: 1 {selectedCurrencyCode} = {formatMoneyTr(sourceRateToTry, 'TRY')} (üstteki kur).
                      </p>
                    ) : null}
                  </div>
                  <div className="overflow-x-auto p-2 pb-4">
                    <table className={cn('w-full min-w-[1180px] border-collapse text-[12px]', invoiceViewMode && SALES_VIEW_TABLE_CLASS)}>
                      <thead>
                        <tr className="border-b border-[#ebebeb] bg-[#fafafa] text-[10px] font-bold uppercase tracking-wide text-[#888]">
                          <th className="w-8 px-1 py-2 text-center">#</th>
                          <th className="min-w-[220px] px-1 py-2 text-left">Malzeme</th>
                          <th className="w-[88px] px-1 py-2 text-left">Tür</th>
                          <th className="w-20 px-1 py-2 text-left">Birim</th>
                          <th className="w-20 px-1 py-2 text-right">Miktar</th>
                          <th className="w-24 px-1 py-2 text-right">Birim fiyat</th>
                          <th className="w-[88px] px-1 py-2 text-right">Birim (TRY)</th>
                          <th className="w-[100px] px-1 py-2 text-right">Tutar (TRY) vd</th>
                          <th className="w-16 px-1 py-2 text-center">ÖTV%</th>
                          <th className="w-16 px-1 py-2 text-center">KDV%</th>
                          <th className="w-20 px-1 py-2 text-right">ÖTV tut.</th>
                          <th className="w-20 px-1 py-2 text-right">KDV tut.</th>
                          <th className="w-12 px-1 py-2 text-center">İsk%</th>
                          <th className="w-24 px-1 py-2 text-right">İsk tut.</th>
                          <th className="w-28 px-1 py-2 text-right pr-2">Tutar (vd)</th>
                          <th className="w-9 px-0 py-2" />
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
                          return (
                            <Fragment key={ln.key}>
                              <tr className="border-b border-[#f4f4f4] transition-colors hover:bg-[#fafafa]">
                                <td className="px-1 py-1.5 text-center text-[11px] font-semibold text-[#aaa]">{rowIdx + 1}</td>
                                <td className="px-1 py-1.5 align-middle">
                                  <div className="flex min-w-0 items-center gap-1">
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
                                            prev.map((x) => (x.key === ln.key ? applyMaterialDefaults({ ...x, material_id: hit.id }, hit) : x)),
                                          );
                                        }
                                      }}
                                      placeholder="Kod veya ad (SH ile liste)"
                                      disabled={rowDis || refsLoading}
                                    />
                                    <button
                                      type="button"
                                      className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-[var(--brand-mid)] bg-[var(--brand-lt)] px-2 text-[10px] font-bold tracking-tight text-[var(--brand)] hover:bg-primary-soft disabled:opacity-50"
                                      onClick={() => openMaterialSearchHelp(ln.key)}
                                      disabled={rowDis}
                                      title="Malzeme listeden seç"
                                    >
                                      SH
                                    </button>
                                  </div>
                                </td>
                                <td className="px-1 py-1.5 align-middle">
                                  {mat ? (
                                    <span
                                      className="block max-w-[88px] truncate rounded-full bg-[var(--brand-lt)] px-1.5 py-0.5 text-[9px] font-semibold text-[var(--brand)] ring-1 ring-[var(--brand-mid)]"
                                      title={materialTypeLabel(mat.material_type ?? '')}
                                    >
                                      {materialTypeLabel(mat.material_type ?? '')}
                                    </span>
                                  ) : (
                                    <span className="text-[#ccc]">—</span>
                                  )}
                                </td>
                                <td className="px-1 py-1.5 align-middle">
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
                                <td className="px-1 py-1.5 text-right align-middle">
                                  <input
                                    className={`${lineFieldClass} h-9 text-right tabular-nums`}
                                    value={ln.quantity}
                                    onChange={(e) =>
                                      setLines((prev) => prev.map((x) => (x.key === ln.key ? { ...x, quantity: sanitizeDecimalInput(e.target.value) } : x)))
                                    }
                                    onBlur={() =>
                                      setLines((prev) =>
                                        prev.map((x) =>
                                          x.key === ln.key ? { ...x, quantity: formatDecimalInput(x.quantity, 3, 0) } : x,
                                        ),
                                      )
                                    }
                                    disabled={rowDis}
                                    inputMode="decimal"
                                  />
                                </td>
                                <td className="px-1 py-1.5 text-right align-middle">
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
                                </td>
                                <td className="px-1 py-1.5 text-right align-middle text-[10px] tabular-nums text-[#334155]">
                                  {unitInTry == null ? '—' : formatMoneyTr(unitInTry, 'TRY')}
                                </td>
                                <td className="px-1 py-1.5 text-right align-middle text-[10px] tabular-nums text-[#334155]">
                                  {lineTotalInTry == null ? '—' : formatMoneyTr(lineTotalInTry, 'TRY')}
                                </td>
                                <td className="px-1 py-1.5 align-middle">
                                  <select
                                    className={`${lineFieldClass} h-9 min-w-[72px] text-center tabular-nums`}
                                    value={ln.otv_rate}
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
                                </td>
                                <td className="px-1 py-1.5 align-middle">
                                  <select
                                    className={`${lineFieldClass} h-9 min-w-[72px] text-center tabular-nums`}
                                    value={ln.vat_rate}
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
                                <td className="px-1 py-1.5 text-right align-middle font-medium tabular-nums text-[#444]">
                                  {formatMoneyTr(otvAmt, selectedCurrencyCode)}
                                </td>
                                <td className="px-1 py-1.5 text-right align-middle font-medium tabular-nums text-[#444]">
                                  {formatMoneyTr(vatAmt, selectedCurrencyCode)}
                                </td>
                                <td className="px-1 py-1.5 align-middle">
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
                                  />
                                </td>
                                <td className="px-1 py-1.5 align-middle">
                                  <input
                                    className={`${lineFieldClass} h-9 text-right tabular-nums`}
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
                                </td>
                                <td className="px-1 py-1.5 text-right align-middle font-semibold tabular-nums text-[#111]">
                                  {formatMoneyTr(lineInc, selectedCurrencyCode)}
                                </td>
                                <td className="px-0 py-1.5 text-center align-middle">
                                  <button
                                    type="button"
                                    className="mx-auto flex h-7 w-7 items-center justify-center rounded-md text-[#ccc] hover:bg-rose-50 hover:text-rose-700 disabled:opacity-30"
                                    onClick={() => setLines((prev) => prev.filter((x) => x.key !== ln.key))}
                                    disabled={rowDis || lines.length <= 1}
                                    aria-label="Satırı sil"
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </button>
                                </td>
                              </tr>
                            </Fragment>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </section>
              </div>

              <div className="flex flex-col gap-3">
                <section className="order-2 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Müşteri</span>
                  </div>
                  <div className="border-b border-[var(--border-lt)] px-3 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <span className="grid h-8 w-8 place-items-center rounded-lg border border-[var(--brand-mid)] bg-[var(--brand-lt)] text-xs font-bold text-[var(--brand)]">
                        {(partner?.legal_name ?? partner?.search_name ?? 'C').trim().charAt(0).toUpperCase() || 'C'}
                      </span>
                      <div className="min-w-0">
                        <div className="truncate text-sm font-semibold text-[var(--brand-text)]">
                          {partner?.legal_name ?? partner?.search_name ?? 'Müşteri seçilmedi'}
                        </div>
                        <div className="text-[10px] font-bold text-[var(--brand)]">
                          {partner?.code ?? '—'} · {partner?.tax_id ?? '—'}
                        </div>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-1.5 px-3 py-2.5 text-[11px]">
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-xxs)]">Vergi Dairesi</span>
                      <span className="max-w-[60%] truncate text-right font-semibold text-[var(--text-sm)]">{partner?.tax_office ?? '—'}</span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-xxs)]">Ödeme Vadesi</span>
                      <span className="font-semibold text-[var(--text-sm)]">
                        {dueDate.trim()
                          ? toTrDate(dueDate)
                          : partner?.customer?.sales_term_days != null
                            ? `${partner.customer.sales_term_days} gün`
                            : '—'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between">
                      <span className="text-[9.5px] font-bold uppercase tracking-[0.05em] text-[var(--text-xxs)]">Kredi limiti</span>
                      <span className="font-semibold text-[var(--text-sm)]">
                        {partner?.customer?.credit_limit != null && Number.isFinite(partner.customer.credit_limit)
                          ? `${fmt(partner.customer.credit_limit, 2)} ${partner?.credit_limit_currency ?? 'TRY'}`
                          : partner?.credit_limit?.trim()
                            ? `${partner.credit_limit}${partner.credit_limit_currency ? ` ${partner.credit_limit_currency}` : ''}`
                            : '—'}
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1.5 px-3 pb-3">
                    {partner?.customer?.e_invoice_status === 'YES' ? (
                      <span className="rounded-md border border-[var(--teal-bd)] bg-[var(--teal-lt)] px-2 py-0.5 text-[10px] font-bold text-[var(--teal)]">
                        e-Fatura Mükellefi
                      </span>
                    ) : partner?.customer?.e_invoice_status ? (
                      <span className="rounded-md border border-[var(--border)] bg-slate-50 px-2 py-0.5 text-[10px] font-bold text-[var(--text-xs)]">
                        e-Fatura: {partner.customer.e_invoice_status}
                      </span>
                    ) : null}
                    {partner?.customer?.sales_blocked ? (
                      <span className="rounded-md border border-rose-200 bg-rose-50 px-2 py-0.5 text-[10px] font-bold text-rose-800">
                        Satış bloke
                      </span>
                    ) : partner?.customer?.credit_limit != null || partner?.credit_limit?.trim() ? (
                      <span className="rounded-md border border-[var(--green-bd)] bg-[var(--green-lt)] px-2 py-0.5 text-[10px] font-bold text-[var(--green)]">
                        Kredi tanımlı
                      </span>
                    ) : null}
                  </div>
                </section>

                <section className="order-3 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Fatura Özeti</span>
                  </div>
                  <div className="space-y-0 px-4 py-3 text-[11.5px]">
                    <div className="flex items-center justify-between py-1.5">
                      <span className="text-[var(--text-xs)]">Faturalanacak kalem</span>
                      <span className="font-semibold text-[var(--text-sm)]">{validLineCount}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                      <span className="text-[var(--text-xs)]">Ara toplam</span>
                      <span className="font-semibold text-[var(--text-sm)]">{formatMoneyTr(totals.subtotalEx, selectedCurrencyCode)}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                      <span className="text-[var(--text-xs)]">Satır iskontolar</span>
                      <span className="font-semibold text-[var(--red)]">−{formatMoneyTr(totals.lineLevelDiscountEx, selectedCurrencyCode)}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                      <span className="text-[var(--text-xs)]">Net (KDV hariç)</span>
                      <span className="text-xs font-bold text-[var(--text)]">{formatMoneyTr(totals.netExAfterHeader, selectedCurrencyCode)}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                      <span className="text-[var(--text-xs)]">ÖTV</span>
                      <span className="font-semibold text-[var(--text-sm)]">{formatMoneyTr(totals.otvTotal, selectedCurrencyCode)}</span>
                    </div>
                    <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-1.5">
                      <span className="text-[var(--text-xs)]">KDV</span>
                      <span className="font-semibold text-[var(--text-sm)]">{formatMoneyTr(totals.vatTotal, selectedCurrencyCode)}</span>
                    </div>

                    <div className="mt-2 rounded-xl bg-gradient-to-br from-[#002d62] to-[#0066cc] px-3.5 py-3 shadow-[0_4px_16px_rgba(0,102,204,0.22)]">
                      <p className="text-[9.5px] font-extrabold uppercase tracking-[0.1em] text-white/70">Fatura Tutarı</p>
                      <div className="mt-1 flex items-baseline">
                        <span className="text-2xl font-extrabold leading-none tracking-tight text-white">{fmt(totals.grandIncVat, 2)}</span>
                        <span className="ml-1 text-sm font-bold text-white/75">{selectedCurrencyCode}</span>
                      </div>
                      <div className="mt-1 flex justify-between text-[11px] text-white/65">
                        <span>Belge tipi</span>
                        <strong className="text-white/85">Serbest fatura</strong>
                      </div>
                    </div>

                    <div className="mt-2 rounded-lg border border-[#e8e4f7] bg-[#faf9ff] px-3 py-2">
                      <p className="mb-1 text-[9.5px] font-extrabold uppercase tracking-[0.09em] text-[var(--text-xxs)]">Kur bilgisi</p>
                      <div className="flex items-center justify-between py-0.5">
                        <span className="text-[var(--text-xs)]">Para birimi</span>
                        <span className="font-semibold text-[var(--text-sm)]">{selectedCurrencyCode}</span>
                      </div>
                      <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-0.5">
                        <span className="text-[var(--text-xs)]">1 {selectedCurrencyCode} (TRY)</span>
                        <span className="font-semibold text-[var(--text-sm)]">
                          {sourceRateToTry == null ? '—' : fmt(sourceRateToTry, 4)}
                        </span>
                      </div>
                      <div className="flex items-center justify-between border-t border-[var(--border-lt)] py-0.5">
                        <span className="text-[var(--text-xs)]">≈ USD</span>
                        <span className="font-semibold text-[var(--text-sm)]">{usdApprox == null ? '—' : fmt(usdApprox)}</span>
                      </div>
                      <div className="border-t border-[var(--border-lt)] pt-1 text-[10px] text-[var(--text-xxs)]">
                        {generalRatesData
                          ? `TCMB: ${generalRatesData.resolved_date}${generalRatesData.used_fallback ? ' (fallback)' : ''}`
                          : 'Kur verisi yüklenemedi'}
                      </div>
                    </div>
                  </div>
                </section>

                <section className="order-1 overflow-hidden rounded-xl border border-[var(--border)] bg-[var(--card)] shadow-sm">
                  <div className="border-b border-[var(--border)] bg-gradient-to-b from-slate-50 to-slate-100 px-4 py-2.5">
                    <span className="text-[10px] font-extrabold uppercase tracking-[0.1em] text-[var(--text-xs)]">Hazırlık Kontrol</span>
                  </div>
                  <div className="space-y-1.5 p-4 text-[11.5px]">
                    {checklist.map((item) => (
                      <div key={item.label} className="flex items-center gap-2">
                        <span
                          className={`grid h-4 w-4 place-items-center rounded-full border ${
                            item.ok
                              ? 'border-[var(--green)] bg-[var(--green)] text-white'
                              : 'border-amber-300 bg-[var(--amber-lt)] text-[var(--amber)]'
                          }`}
                        >
                          {item.ok ? <Check className="h-2.5 w-2.5" /> : <span className="h-1.5 w-1.5 rounded-full bg-current" />}
                        </span>
                        <span className={item.ok ? 'text-[var(--text-sm)]' : 'font-semibold text-[var(--amber)]'}>{item.label}</span>
                      </div>
                    ))}
                    <p className="pt-1 text-[10.5px] leading-relaxed text-[var(--text-xxs)]">
                      Tüm kontroller tamamlanınca fatura kaydedilebilir.
                    </p>
                  </div>
                </section>
              </div>
            </div>
          </div>

          <WorkspaceFooter className="!relative z-20 mt-0 w-full max-w-full rounded-t-xl border-t border-x-0 sm:px-3 lg:px-5">
            <WorkspaceFooterTotalsSection
              metrics={
                <>
                  <span>
                    Net:{' '}
                    <strong className="tabular-nums text-[#111]">{formatMoneyTr(totals.netExAfterHeader, selectedCurrencyCode)}</strong>
                  </span>
                  <span>
                    ÖTV: <strong className="tabular-nums text-[#111]">{formatMoneyTr(totals.otvTotal, selectedCurrencyCode)}</strong>
                  </span>
                  <span>
                    KDV: <strong className="tabular-nums text-[#111]">{formatMoneyTr(totals.vatTotal, selectedCurrencyCode)}</strong>
                  </span>
                  <span className="font-semibold text-primary">
                    Genel:{' '}
                    <strong className="tabular-nums text-primary-strong">{formatMoneyTr(totals.grandIncVat, selectedCurrencyCode)}</strong>
                  </span>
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
                  {isDraft && savedId ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="text-red-700"
                      disabled={busy}
                      onClick={() => void onDeleteDraft()}
                    >
                      Taslağı sil
                    </Button>
                  ) : null}
                  <Button type="submit" variant="primary" size="sm" disabled={busy || !canEdit}>
                    {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    Kaydet (taslak)
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    className="border border-[var(--brand-dk)] bg-[var(--brand-dk)]"
                    disabled={busy || !savedId || !isDraft}
                    onClick={() => void onPost()}
                  >
                    Onayla
                  </Button>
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
              ? 'bg-[var(--green)]'
              : toast.tone === 'brand'
                ? 'bg-[var(--brand)]'
                : 'bg-[var(--gray)]'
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
    </SalesWorkspaceShell>
  );
}

export default function StandaloneSalesInvoicePage() {
  return (
    <Suspense
      fallback={
        <SalesWorkspaceShell style={pageVars} className="min-h-0 bg-[var(--bg)] text-[var(--text)]">
          <SalesWorkspaceBody className="py-8 text-center text-sm text-[var(--text-xs)]">Yükleniyor…</SalesWorkspaceBody>
        </SalesWorkspaceShell>
      }
    >
      <StandaloneInvoiceEditor />
    </Suspense>
  );
}
