'use client';

import { useCallback, useEffect, useMemo, useRef, useState, Fragment } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BarChart3, ChevronDown, ChevronRight, Loader2, Package, Plus, Search, Trash2, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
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
  formatMoneyTr,
  lineGrossExVat,
  lineOtvAmount,
  lineVatAmount,
} from '@/features/sales/utils/salesTotals';
import {
  cancelSalesOrder,
  confirmSalesOrder,
  createSalesOrder,
  createSalesOrderFromQuote,
  getGeneralExchangeRatesByDate,
  getSalesOrder,
  type SalesOrderHeaderResponse,
  type SalesOrderLineInput,
} from '@/features/sales/services/salesApi';
import { buildSalesOrderFromQuotePayload, normalizeSalesCurrencyCode } from '@/features/sales/utils/salesOrderFromQuotePayload';
import {
  applyQuoteSnapshot,
  emptyQuoteLine,
  todayIsoDate,
  type QuoteWorkspaceLineDraft,
} from '@/features/sales/utils/quoteSnapshotApply';
import { loadQuoteIndex, type SavedQuoteRecord } from '@/features/sales/utils/quoteStorage';
import { QuoteSearchHelpDialog } from '@/features/sales/components/QuoteSearchHelpDialog';
import { listBalances } from '@/features/stock/services/stockApi';
import { partnerAddressRowToSnapshot } from '@/features/sales/utils/partnerAddressSnapshot';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import { reserveNextOrderNumber, bumpDocumentSequenceFromExisting } from '@/features/sales/utils/documentNumbering';
import { PartnerInsightCard } from '@/features/sales/components/workspace/PartnerInsightCard';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import { WorkspaceFooter } from '@/features/sales/components/workspace/WorkspaceFooter';
import { WorkspaceTopbar } from '@/features/sales/components/workspace/WorkspaceTopbar';
import { getBomTree, listBomsByMaterial } from '@/features/bom/services/bomApi';
import { materialTypeLabel, procurementTypeLabel } from '@/features/materials/materialLabels';
import type {
  BomTreeNode,
  ExchangeRateDatePayload,
  MaterialResponse,
  PartnerAddressDto,
  PartnerResponse,
  UnitOfMeasureResponse,
  WarehouseResponse,
} from '@/types';

/** Mockup benzeri kompakt alanlar */
const qField =
  'w-full rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs text-text-body outline-none transition-[border,box-shadow] focus:border-primary/50 focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)] disabled:opacity-60';
const qLabel = 'text-[10px] font-bold uppercase tracking-[0.06em] text-text-muted';
const qCard = 'overflow-hidden rounded-xl border border-border bg-white shadow-sm';
const qCardHead = 'flex items-center justify-between border-b border-border bg-slate-50/70 px-4 py-2.5';
const qCardHeadTitle = 'text-[10px] font-bold uppercase tracking-[0.09em] text-text-muted';
const qSep = 'my-3.5 h-px bg-border';
const CURRENCY_OPTIONS = ['TRY', 'USD', 'EUR', 'GBP'] as const;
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

function BomTreeRows({
  node,
  depth,
  units,
}: {
  node: BomTreeNode;
  depth: number;
  units: UnitOfMeasureResponse[];
}) {
  const pad = depth * 12;
  const uom = units.find((u) => u.id === node.unit_of_measure_id)?.code ?? '—';
  return (
    <li className="list-none">
      <div
        className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 rounded-lg bg-[#f0f0f0] py-1.5 text-[11px] text-[#333]"
        style={{ paddingLeft: pad }}
      >
        <span className="font-mono text-[#666]">{node.material_number ?? '—'}</span>
        <span className="font-medium text-[#111]">{node.material_name ?? '—'}</span>
        <span className="tabular-nums text-[#666]">
          × {node.quantity} {uom}
        </span>
      </div>
      {node.children?.length ? (
        <ul className="mt-1 space-y-1 border-l border-[#d4d4d4] pl-2">
          {node.children.map((ch, i) => (
            <BomTreeRows key={`${ch.material_id}-${i}`} node={ch} depth={depth + 1} units={units} />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

type LineBomState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'none' }
  | { status: 'error'; message?: string }
  | { status: 'dynamic'; message: string }
  | { status: 'tree'; tree: BomTreeNode; bomCode: string };

type LineDraft = QuoteWorkspaceLineDraft;

type BomComponentPriceDraft = {
  material_id: string;
  material_number: string;
  material_name: string;
  quantity: number;
  unit_label: string;
  unit_price: string;
};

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
  /** ?mode=view salt okunur */
  mode?: 'edit' | 'view';
};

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
  mode = 'edit',
}: Props) {
  const router = useRouter();

  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [orderStatus, setOrderStatus] = useState('DRAFT');
  const [loadedOrderId, setLoadedOrderId] = useState<string | null>(null);
  const [orderLoadError, setOrderLoadError] = useState('');
  const [orderTitle, setOrderTitle] = useState('');
  const [linkedQuoteSource, setLinkedQuoteSource] = useState<SavedQuoteRecord | null>(null);
  const [persistedQuoteRef, setPersistedQuoteRef] = useState('');
  const [persistedQuoteDate, setPersistedQuoteDate] = useState('');
  const [quoteValidUntilShadow, setQuoteValidUntilShadow] = useState('');
  const [quoteSearchOpen, setQuoteSearchOpen] = useState(false);
  const [stockHints, setStockHints] = useState<Array<{ level: 'short' | 'critical'; msg: string }>>([]);
  const urlIdPrevRef = useRef<string | undefined>(undefined);
  const quoteIdPrevRef = useRef<string | undefined>(undefined);
  const branchSelectRef = useRef<HTMLSelectElement | null>(null);
  const warehouseSelectRef = useRef<HTMLSelectElement | null>(null);
  const partnerComboWrapRef = useRef<HTMLDivElement | null>(null);
  const partnerComboInputRef = useRef<HTMLInputElement | null>(null);
  const [partnerMenuOpen, setPartnerMenuOpen] = useState(false);
  const [partnerQuery, setPartnerQuery] = useState('');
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
  const [currency, setCurrency] = useState('TRY');
  const [exchangeRateToTry, setExchangeRateToTry] = useState('');
  const [, setExchangeNote] = useState('');
  const [documentNo, setDocumentNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [deliveryPolicy, setDeliveryPolicy] = useState<'REQUIRED' | 'NOT_USED'>('REQUIRED');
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
  const [expandedLineKeys, setExpandedLineKeys] = useState<Record<string, boolean>>({});
  const [bomByLineKey, setBomByLineKey] = useState<Record<string, LineBomState>>({});
  const [bomComponentDraftsByLineKey, setBomComponentDraftsByLineKey] = useState<
    Record<string, BomComponentPriceDraft[]>
  >({});

  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [showProfitability, setShowProfitability] = useState(false);
  const [generalRatesData, setGeneralRatesData] = useState<ExchangeRateDatePayload | null>(null);
  const [generalRatesLoading, setGeneralRatesLoading] = useState(false);
  const [generalRatesError, setGeneralRatesError] = useState('');

  /** Kayıtlı sipariş: form alanları kilit; üst aksiyonlar (Onayla vb.) açık kalır. */
  const formLocked = mode === 'view' || loadedOrderId != null;
  const customers = useMemo(() => partners.filter((p) => p.roles?.is_customer), [partners]);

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
    if (branchId.trim()) return;
    const active = branches.filter((b) => b.is_active);
    if (!active.length) return;
    const def = active.find((b) => b.is_default) ?? [...active].sort((a, b) => a.sort_order - b.sort_order)[0];
    if (def) setBranchId(def.id);
  }, [branches, initialOrderId, branchId]);

  /** Şubeye göre varsayılan depo: `is_default`, yoksa ilk aktif depo. */
  useEffect(() => {
    if (!branchId.trim()) return;
    const list = warehouses.filter((w) => w.is_active && w.branch_id === branchId);
    if (!list.length) return;
    const needPick = !warehouseId.trim() || !list.some((w) => w.id === warehouseId);
    if (needPick) {
      const pick = list.find((w) => w.is_default) ?? list[0];
      if (pick) setWarehouseId(pick.id);
    }
  }, [branchId, warehouses, warehouseId]);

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

  const onAddressSelectChange = (key: string) => {
    setAddressSelectionIndex(key);
    const o = addressOptions.find((x) => x.key === key);
    if (o) setAddressDetailText(o.snapshot);
  };

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const sortedMaterials = useMemo(
    () => [...materials].sort((a, b) => a.material_number.localeCompare(b.material_number, 'tr')),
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
      if (e.key === 'F4') {
        e.preventDefault();
        setQuoteSearchOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [formLocked]);

  const totalsInput = useMemo(() => {
    const moneyLines = lines
      .filter((l) => l.material_id && l.unit_of_measure_id)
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
        return {
          quantity: qty,
          unitPriceEx: unitEx,
          vatRatePercent: vat,
          otvRatePercent: otv,
          lineDiscountPercent: parseNum(l.line_discount_percent),
          lineDiscountAmount: parseNum(l.line_discount_amount),
        };
      })
      .filter((l) => l.quantity > 0);

    const hdv = parseNum(headerDiscountValue);
    return computeOrderMoneyTotals({
      lines: moneyLines,
      headerDiscountType,
      headerDiscountValue: hdv,
    });
  }, [lines, materialById, headerDiscountType, headerDiscountValue]);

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
      return;
    }
    if (!canAutoUseGeneralRate || selectedCurrencyGeneralRate == null) return;
    const formattedRate = selectedCurrencyGeneralRate.toLocaleString('tr-TR', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 6,
    });
    setExchangeRateToTry((prev) => (prev === formattedRate ? prev : formattedRate));
    const nextNote = generalRatesData
      ? `Genel kur (${generalRatesData.resolved_date}${generalRatesData.used_fallback ? ', fallback' : ''})`
      : 'Genel kur';
    setExchangeNote((prev) => (prev === nextNote ? prev : nextNote));
  }, [
    canAutoUseGeneralRate,
    exchangeRateToTry,
    generalRatesData,
    selectedCurrencyCode,
    selectedCurrencyGeneralRate,
  ]);

  const effectiveRateToTry = useMemo(() => {
    if (selectedCurrencyCode === 'TRY' || selectedCurrencyCode === 'TL') return null;
    if (selectedCurrencyGeneralRate != null && selectedCurrencyGeneralRate > 0) return selectedCurrencyGeneralRate;
    const parsed = parseNum(exchangeRateToTry);
    if (parsed == null || parsed <= 0) return null;
    return parsed;
  }, [exchangeRateToTry, selectedCurrencyCode, selectedCurrencyGeneralRate]);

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
    setExpandedLineKeys({});
    setBomByLineKey({});
    setBomComponentDraftsByLineKey({});
    setFormError('');
    setSuccess('Teklif verileri yüklendi.');
  }, []);

  const applyOrderHeader = useCallback((o: SalesOrderHeaderResponse) => {
    setLoadedOrderId(o.id);
    setOrderStatus(o.status);
    setPartnerId(o.partner_id);
    setOrderDate(o.order_date);
    setDueDate(o.due_date?.trim() ?? '');
    setCurrency(o.currency_code || 'TRY');
    const xr = o.exchange_rate != null && o.exchange_rate !== '' ? Number.parseFloat(String(o.exchange_rate)) : NaN;
    setExchangeRateToTry(Number.isFinite(xr) && xr > 0 ? xr.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 6 }) : '');
    setReferenceNo(o.reference_no?.trim() ?? '');
    const wid = o.warehouse_id ?? '';
    setWarehouseId(wid);
    const wrow = warehouses.find((w) => w.id === wid);
    if (wrow?.branch_id) setBranchId(wrow.branch_id);
    setDeliveryPolicy((o.delivery_note_policy as 'REQUIRED' | 'NOT_USED') || 'REQUIRED');
    setHeaderDiscountType((o.header_discount_type as 'none' | 'percent' | 'amount') || 'none');
    const hdv = o.header_discount_value;
    setHeaderDiscountValue(hdv != null && hdv !== '' ? String(hdv).replace('.', ',') : '');
    setNotes(o.notes ?? '');
    setDocumentNo(o.document_no?.trim() ?? '');
    setPersistedQuoteRef(o.quote_reference?.trim() ?? '');
    setPersistedQuoteDate(o.quote_date?.trim() ?? '');
    setLinkedQuoteSource(null);
    const rootLines = [...o.lines]
      .filter((ln) => ln.line_kind === 'NORMAL' || ln.line_kind === 'PACKAGE_ROOT')
      .sort((a, b) => a.line_no - b.line_no);
    setLines(
      rootLines.length
        ? rootLines.map((ln) => ({
            key: crypto.randomUUID(),
            material_id: ln.material_id,
            unit_of_measure_id: ln.unit_of_measure_id,
            quantity: String(ln.quantity),
            unit_price: ln.unit_price != null && ln.unit_price !== '' ? String(ln.unit_price).replace('.', ',') : '',
            line_discount_percent:
              ln.line_discount_percent != null && ln.line_discount_percent !== ''
                ? String(ln.line_discount_percent).replace('.', ',')
                : '',
            line_discount_amount:
              ln.line_discount_amount != null && ln.line_discount_amount !== ''
                ? String(ln.line_discount_amount).replace('.', ',')
                : '',
            vat_rate: String(ln.vat_rate).replace('.', ','),
            otv_rate: ln.otv_rate != null && ln.otv_rate !== '' ? String(ln.otv_rate).replace('.', ',') : '',
          }))
        : [emptyQuoteLine()],
    );
    setExpandedLineKeys({});
    setBomByLineKey({});
    setBomComponentDraftsByLineKey({});
    void getPartner(o.partner_id).then(setPartnerDetail).catch(() => setPartnerDetail(null));
  }, [warehouses]);

  const resetToNewDraft = useCallback(() => {
    setLoadedOrderId(null);
    setOrderStatus('DRAFT');
    setOrderLoadError('');
    setOrderTitle('');
    setLinkedQuoteSource(null);
    setPersistedQuoteRef('');
    setPersistedQuoteDate('');
    setQuoteValidUntilShadow('');
    setBranchId('');
    setPartnerId('');
    setPartnerMenuOpen(false);
    setPartnerQuery('');
    setPartnerDetail(null);
    setOrderDate(todayIsoDate());
    setDueDate('');
    setCurrency('TRY');
    setExchangeRateToTry('');
    setExchangeNote('');
    setDocumentNo('');
    setReferenceNo('');
    setWarehouseId('');
    setDeliveryPolicy('REQUIRED');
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
    setSuccess('');
  }, []);

  useEffect(() => {
    const id = initialOrderId?.trim() || null;
    let cancelled = false;
    if (!id) {
      if (urlIdPrevRef.current !== undefined) {
        resetToNewDraft();
        setSuccess('Yeni sipariş taslağı.');
      }
      urlIdPrevRef.current = undefined;
      setOrderLoadError('');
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
          setOrderLoadError('Sipariş bulunamadı veya yüklenemedi.');
          setFormError('Sipariş bulunamadı veya yüklenemedi.');
        }
      });
    urlIdPrevRef.current = id;
    return () => {
      cancelled = true;
    };
  }, [initialOrderId, resetToNewDraft, applyOrderHeader]);

  useEffect(() => {
    if (initialOrderId?.trim()) return;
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
  }, [initialOrderId, initialQuoteId, applyLinkedQuoteRecord]);

  const saveOrder = async () => {
    if (loadedOrderId) {
      setFormError('Kayıtlı sipariş bu ekranda düzenlenemez; yeni sipariş için "Yeni sipariş"e geçin.');
      return;
    }
    if (!dueDate.trim()) {
      setFormError('Termin tarihi zorunludur.');
      setSuccess('');
      return;
    }
    if (!branchId.trim()) {
      setFormError('Şube seçimi zorunlu.');
      setSuccess('');
      branchSelectRef.current?.focus();
      return;
    }
    if (!warehouseId.trim()) {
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
    const cc = normalizeSalesCurrencyCode(currency);
    if (cc !== 'TRY') {
      const r = parseNum(exchangeRateToTry);
      if (r == null || r <= 0) {
        setFormError('TRY dışı para biriminde kur (1 birim döviz = ? TRY) zorunludur.');
        setSuccess('');
        return;
      }
    }
    const payloadLines: SalesOrderLineInput[] = lines
      .filter((l) => l.material_id && l.unit_of_measure_id)
      .map((l) => {
        const up = l.unit_price.trim();
        const vatRaw = l.vat_rate.trim();
        const otvRaw = l.otv_rate.trim();
        const pDisc = l.line_discount_percent.trim();
        const aDisc = l.line_discount_amount.trim();
        return {
          material_id: l.material_id,
          unit_of_measure_id: l.unit_of_measure_id,
          quantity: parseNum(l.quantity) ?? 0,
          unit_price: up === '' ? null : parseNum(up),
          line_discount_percent: pDisc === '' ? null : parseNum(pDisc),
          line_discount_amount: aDisc === '' ? null : parseNum(aDisc),
          vat_rate: vatRaw === '' ? null : parseNum(vatRaw),
          otv_rate: otvRaw === '' ? null : parseNum(otvRaw),
        };
      });
    if (!payloadLines.length) {
      setFormError('En az bir geçerli satır girin.');
      setSuccess('');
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
    const addrBlock = addressDetailText.trim() ? `Teslimat adresi:\n${addressDetailText.trim()}` : '';
    const titleBlock = orderTitle.trim() ? `Başlık: ${orderTitle.trim()}` : '';
    const mergedNotes = [notes.trim(), addrBlock, titleBlock].filter(Boolean).join('\n\n').trim() || null;
    const specParts = [
      specialCaseCode !== 'NONE' ? `Özel durum: ${specialCaseCode}` : '',
      specialCaseNote.trim() ? `Özel durum notu: ${specialCaseNote.trim()}` : '',
    ].filter(Boolean);
    const notesPayload = [mergedNotes, ...specParts].filter(Boolean).join('\n').trim() || null;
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
            header_discount_value: hdv === '' ? null : Number(hdv.replace(',', '.')),
            notes: notesPayload,
            lines: payloadLines,
            quote_reference: quoteRef,
            quote_date: linkedQuoteSource.snapshot.order_date || orderDate,
          }),
        );
        setLinkedQuoteSource(null);
        setQuoteValidUntilShadow('');
        router.replace(`/dashboard/sales/siparis?id=${encodeURIComponent(ord.id)}`);
        setSuccess('Tekliften sipariş oluşturuldu.');
      } else {
        const currentNo = documentNo.trim();
        const resolvedNo = /^2\d{7}$/.test(currentNo) ? currentNo : reserveNextOrderNumber();
        if (currentNo !== resolvedNo) setDocumentNo(resolvedNo);
        bumpDocumentSequenceFromExisting('order', resolvedNo);
        const ord = await createSalesOrder({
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
          header_discount_value: hdv === '' ? null : Number(hdv.replace(',', '.')),
          notes: notesPayload,
          lines: payloadLines,
        });
        router.replace(`/dashboard/sales/siparis?id=${encodeURIComponent(ord.id)}`);
        setSuccess('Sipariş kaydedildi.');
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

  const confirmOrder = async () => {
    if (!loadedOrderId) return;
    setOrderActionLoading(true);
    setFormError('');
    try {
      const o = await confirmSalesOrder(loadedOrderId);
      applyOrderHeader(o);
      setSuccess('Sipariş onaylandı.');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setOrderActionLoading(false);
    }
  };

  const cancelOrder = async () => {
    if (!loadedOrderId) return;
    if (!window.confirm('Onaylı sipariş iptali yalnızca teslimat/fatura yoksa yapılabilir. Devam?')) return;
    setOrderActionLoading(true);
    setFormError('');
    try {
      const o = await cancelSalesOrder(loadedOrderId);
      applyOrderHeader(o);
      setSuccess('Sipariş iptal edildi.');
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
              quantity: parseNum(child.quantity) ?? 0,
              unit_label: unitLabel,
            unit_price: masterPrice.toLocaleString('tr-TR', {
              minimumFractionDigits: 2,
              maximumFractionDigits: 2,
            }),
            };
          });
          setBomComponentDraftsByLineKey((prev) => ({ ...prev, [lineKey]: directRows }));
          setBomByLineKey((p) => ({
            ...p,
            [lineKey]: { status: 'tree', tree, bomCode: active.bom_code },
          }));
          return;
        }
        if (mat?.bundle_type === 'DYNAMIC') {
          setBomComponentDraftsByLineKey((prev) => {
            const next = { ...prev };
            delete next[lineKey];
            return next;
          });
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
        setBomComponentDraftsByLineKey((prev) => {
          const next = { ...prev };
          delete next[lineKey];
          return next;
        });
        setBomByLineKey((p) => ({ ...p, [lineKey]: { status: 'none' } }));
      } catch {
        setBomComponentDraftsByLineKey((prev) => {
          const next = { ...prev };
          delete next[lineKey];
          return next;
        });
        setBomByLineKey((p) => ({
          ...p,
          [lineKey]: { status: 'error', message: 'BOM / paket bilgisi yüklenemedi.' },
        }));
      }
    },
    [materialById, units],
  );

  const updateBomComponentUnitPrice = (lineKey: string, materialId: string, rawValue: string) => {
    const sanitized = sanitizeDecimalInput(rawValue);
    setBomComponentDraftsByLineKey((prev) => {
      const rows = prev[lineKey] ?? [];
      return {
        ...prev,
        [lineKey]: rows.map((row) =>
          row.material_id === materialId ? { ...row, unit_price: sanitized } : row,
        ),
      };
    });
  };

  const applyBomDraftToParentLine = (lineKey: string) => {
    const rows = bomComponentDraftsByLineKey[lineKey] ?? [];
    if (!rows.length) return;
    const total = rows.reduce((sum, row) => {
      const up = parseNum(row.unit_price) ?? 0;
      return sum + row.quantity * up;
    }, 0);
    updateLine(lineKey, { unit_price: formatAmountInput(String(total)) });
  };

  const updateLine = (key: string, patch: Partial<LineDraft>) => {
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
          const mat = materialById.get(patch.material_id);
          if (mat) {
            const u = mat.sales_unit_of_measure_id?.trim() || mat.base_unit_of_measure_id;
            next.unit_of_measure_id = u;
            const sp = parseFloat(mat.sales_price);
            next.unit_price = Number.isFinite(sp) ? formatAmountInput(String(sp)) : '';
            const vr = mat.sales_vat_rate ?? mat.vat_rate;
            const v = parseFloat(vr);
            next.vat_rate = Number.isFinite(v) ? formatPercentInput(String(v)) : '';
            const otv = parseFloat(String(mat.special_consumption_tax_rate ?? '0'));
            next.otv_rate =
              Number.isFinite(otv) && otv > 0 ? formatPercentInput(String(otv)) : '';
          }
        }
        return next;
      }),
    );
  };

  const addLine = () => setLines((prev) => [...prev, emptyQuoteLine()]);
  const removeLine = (key: string) => {
    setBomByLineKey((p) => {
      if (!(key in p)) return p;
      const n = { ...p };
      delete n[key];
      return n;
    });
    setBomComponentDraftsByLineKey((p) => {
      if (!(key in p)) return p;
      const n = { ...p };
      delete n[key];
      return n;
    });
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const toggleLineExpand = (key: string) => {
    const nextOpen = !expandedLineKeys[key];
    setExpandedLineKeys((p) => ({ ...p, [key]: nextOpen }));
    if (nextOpen) {
      const line = lines.find((l) => l.key === key);
      if (line?.material_id) void loadBomForLine(key, line.material_id);
    }
  };

  const customerRole = partnerDetail?.customer;

  const dis = formLocked || loadingRefs;
  const filledLineCount = useMemo(
    () => lines.filter((l) => l.material_id?.trim() && l.unit_of_measure_id?.trim()).length,
    [lines],
  );
  const profitabilityRows = useMemo(() => {
    const grouped = new Map<
      string,
      {
        material: MaterialResponse;
        quantity: number;
        salesAmount: number;
        purchaseAmount: number;
      }
    >();

    for (const line of lines) {
      if (!line.material_id) continue;
      const material = materialById.get(line.material_id);
      if (!material) continue;
      const qty = parseNum(line.quantity) ?? 0;
      if (qty <= 0) continue;
      const salesUnit = parseNum(line.unit_price) ?? parseNum(material.sales_price) ?? 0;
      const purchaseUnit = parseNum(material.purchase_price) ?? 0;
      const prev = grouped.get(material.id) ?? {
        material,
        quantity: 0,
        salesAmount: 0,
        purchaseAmount: 0,
      };
      prev.quantity += qty;
      prev.salesAmount += qty * salesUnit;
      prev.purchaseAmount += qty * purchaseUnit;
      grouped.set(material.id, prev);
    }

    return [...grouped.values()]
      .map((row) => {
        const profitAmount = row.salesAmount - row.purchaseAmount;
        const profitRate = row.salesAmount > 0 ? (profitAmount / row.salesAmount) * 100 : 0;
        return {
          ...row,
          profitAmount,
          profitRate,
        };
      })
      .sort((a, b) => b.profitAmount - a.profitAmount);
  }, [lines, materialById]);
  const profitabilityTotals = useMemo(() => {
    const salesAmount = profitabilityRows.reduce((sum, row) => sum + row.salesAmount, 0);
    const purchaseAmount = profitabilityRows.reduce((sum, row) => sum + row.purchaseAmount, 0);
    const profitAmount = salesAmount - purchaseAmount;
    const profitRate = salesAmount > 0 ? (profitAmount / salesAmount) * 100 : 0;
    return { salesAmount, purchaseAmount, profitAmount, profitRate };
  }, [profitabilityRows]);

  return (
    <form className="text-[13px] leading-normal text-text-body">
      <WorkspaceTopbar
        title="Satış siparişi"
        subtitle="Müşteri, satırlar ve toplamlar; isteğe bağlı kaynak teklif (F4). Kayıt ERP taslak / onay akışına gider."
        backHref="/dashboard/sales/siparis"
        backLabel="Sipariş ekranı"
        badges={
          <>
            <StatusPill label={ORDER_STATUS_LABELS[orderStatus] ?? orderStatus} tone={orderStatusTone(orderStatus)} />
            <StatusPill label={currency.toUpperCase()} />
            {documentNo ? <StatusPill label={`Belge: ${documentNo}`} /> : null}
          </>
        }
        actions={
          <>
            <Button
              type="button"
              variant={showProfitability ? 'primary' : 'secondary'}
              size="sm"
              onClick={() => setShowProfitability(true)}
            >
              <BarChart3 className="mr-1 h-4 w-4" />
              Karlılık
            </Button>
            {!formLocked && !loadedOrderId ? (
              <Button type="button" variant="secondary" size="sm" onClick={() => setQuoteSearchOpen(true)} disabled={dis}>
                <Search className="mr-1 h-4 w-4" />
                Teklif seç (F4)
              </Button>
            ) : null}
            {loadedOrderId && orderStatus === 'DRAFT' ? (
              <Button type="button" variant="primary" size="sm" disabled={orderActionLoading} onClick={() => void confirmOrder()}>
                {orderActionLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Onayla'}
              </Button>
            ) : null}
            {loadedOrderId && orderStatus === 'CONFIRMED' ? (
              <Button type="button" variant="secondary" size="sm" disabled={orderActionLoading} onClick={() => void cancelOrder()}>
                Siparişi iptal et
              </Button>
            ) : null}
            <Button type="button" variant="secondary" size="sm" onClick={newOrder} disabled={loadingRefs}>
              Yeni sipariş
            </Button>
          </>
        }
        className="mb-4"
      />
      {formError ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{formError}</div>
      ) : null}
      {success ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{success}</div>
      ) : null}
      {formLocked ? (
        <div className="mb-4 rounded-lg border border-[#c8c4f0] bg-[#f1f0f8]/90 px-3 py-2 text-xs font-medium text-[#3C3489]">
          {loadedOrderId
            ? 'Kayıtlı sipariş görüntüleniyor; satırlar salt okunur. Taslakta onay için üstteki «Onayla»yı kullanın.'
            : 'Salt okunur görünüm.'}
        </div>
      ) : null}
      {orderLoadError ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{orderLoadError}</div>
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
          <input
            className={qField}
            value={documentNo}
            disabled
            readOnly
            placeholder="Kaydetmede otomatik atanır"
            aria-label="Belge numarası"
          />
          <p className="mt-1 text-[11px] text-text-muted">
            Kayıtta 8 haneli sipariş numarası üretilir (<code>2xxxxxxx</code>).
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusPill label={ORDER_STATUS_LABELS[orderStatus] ?? orderStatus} tone={orderStatusTone(orderStatus)} />
          <StatusPill label={currency.toUpperCase()} />
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_260px] lg:items-start">
        <div className="min-w-0 space-y-4">
          <div className={qCard}>
            <div className={qCardHead}>
              <span className={qCardHeadTitle}>Müşteri &amp; sipariş bilgileri</span>
            </div>
            <div className="space-y-4 p-4">
              <div className="flex flex-col gap-1">
                <span className={qLabel}>Dahili başlık (isteğe bağlı, notlara eklenir)</span>
                <input
                  type="text"
                  className={`${qField} font-medium`}
                  value={orderTitle}
                  onChange={(e) => setOrderTitle(e.target.value)}
                  placeholder="Örn. Proje adı — dahili"
                  disabled={dis}
                />
              </div>
              <div className={qSep} />
              <div className="grid gap-3 sm:grid-cols-2">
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
              <div className={qSep} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Sipariş tarihi</span>
                  <input className={qField} type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} disabled={dis} />
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Termin *</span>
                  <input className={qField} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={dis} />
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className={qLabel}>Referans</span>
                <input className={qField} value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} disabled={dis} />
              </div>
              <div className={qSep} />
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Müşteri *</span>
                  <div ref={partnerComboWrapRef} className="relative">
                    <input
                      ref={partnerComboInputRef}
                      type="search"
                      className={qField}
                      value={partnerMenuOpen ? partnerQuery : selectedPartnerSummary}
                      onChange={(e) => {
                        setPartnerQuery(e.target.value);
                        setPartnerMenuOpen(true);
                      }}
                      onFocus={() => {
                        setPartnerMenuOpen(true);
                        setPartnerQuery('');
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          setPartnerMenuOpen(false);
                          setPartnerQuery('');
                        }
                      }}
                      placeholder="Kod veya ünvan ile ara…"
                      disabled={dis}
                      autoComplete="off"
                    />
                    {partnerMenuOpen && !dis ? (
                      <ul
                        className="absolute z-40 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-border bg-white py-1 text-xs shadow-lg"
                        role="listbox"
                      >
                        {partnerPickList.length === 0 ? (
                          <li className="px-3 py-2 text-text-muted">Sonuç yok</li>
                        ) : (
                          partnerPickList.map((p) => (
                            <li key={p.id}>
                              <button
                                type="button"
                                className="flex w-full items-baseline gap-2 px-3 py-2 text-left hover:bg-slate-50"
                                onMouseDown={(e) => e.preventDefault()}
                                onClick={() => {
                                  setPartnerId(p.id);
                                  setAddressDetailText('');
                                  setAddressSelectionIndex('');
                                  setPartnerMenuOpen(false);
                                  setPartnerQuery('');
                                }}
                              >
                                <span className="shrink-0 font-mono text-[11px] text-text-muted">{p.code}</span>
                                <span className="min-w-0 font-medium text-text-heading">{partnerDisplayName(p)}</span>
                              </button>
                            </li>
                          ))
                        )}
                        {customers.length > 100 && !partnerQuery.trim() ? (
                          <li className="border-t border-border px-3 py-1.5 text-[10px] text-text-muted">
                            İlk 100 müşteri listelenir; daraltmak için arama yazın.
                          </li>
                        ) : null}
                      </ul>
                    ) : null}
                  </div>
                  {partnerId && !dis ? (
                    <button
                      type="button"
                      className="mt-1 w-fit text-[11px] text-primary underline-offset-2 hover:underline"
                      onClick={() => {
                        setPartnerId('');
                        setPartnerMenuOpen(false);
                        setPartnerQuery('');
                        setAddressDetailText('');
                        setAddressSelectionIndex('');
                      }}
                    >
                      Müşteri seçimini temizle
                    </button>
                  ) : null}
                  {partnerDetail ? (
                    <PartnerInsightCard
                      partnerDetail={partnerDetail}
                      customerRole={customerRole}
                      voucherBalance={voucherBalance}
                      balanceLoading={balanceLoading}
                    />
                  ) : null}
                </div>
                <div className="flex flex-col gap-1">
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
                  <span className={`${qLabel} mt-2`}>Adres detayı</span>
                  <textarea
                    className={`${qField} min-h-[120px] resize-y leading-relaxed`}
                    value={addressDetailText}
                    onChange={(e) => setAddressDetailText(e.target.value)}
                    placeholder="Seçilen adres veya serbest metin."
                    disabled={dis}
                  />
                </div>
              </div>
              <div className={qSep} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Para birimi</span>
                  <select
                    className={qField}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value)}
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
                  <span className={qLabel}>1 birim = ? TRY</span>
                  <input
                    className={qField}
                    value={exchangeRateToTry}
                    onChange={(e) => setExchangeRateToTry(sanitizeDecimalInput(e.target.value))}
                    onBlur={() => setExchangeRateToTry((prev) => formatDecimalInput(prev, 6, 2))}
                    placeholder={currency.toUpperCase() === 'TRY' ? 'TRY için gerekmez' : 'Örn. 34,25'}
                    disabled={dis || selectedCurrencyCode === 'TRY' || selectedCurrencyCode === 'TL' || canAutoUseGeneralRate}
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
              <div className={qSep} />
              <div className="grid gap-3 sm:grid-cols-2">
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
                  <span className={qLabel}>İrsaliye politikası</span>
                <select
                  className={qField}
                  value={deliveryPolicy}
                  onChange={(e) => setDeliveryPolicy(e.target.value as 'REQUIRED' | 'NOT_USED')}
                  disabled={dis}
                >
                  <option value="REQUIRED">İrsaliye ile sevkiyat</option>
                  <option value="NOT_USED">Doğrudan faturada stok çıkışı</option>
                </select>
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
              <div className="flex flex-col gap-1">
                <span className={qLabel}>Genel notlar</span>
                <textarea className={`${qField} min-h-[72px]`} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={dis} />
              </div>
            </div>
          </div>
        </div>

        <div className="min-w-0">
          <div className={qCard}>
            <div className={qCardHead}>
              <span className={qCardHeadTitle}>Özet</span>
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
              <div className="flex items-center justify-between border-b border-[#f0f0f0] py-2 text-[12px]">
                <span className="text-[#666]">KDV</span>
                <span className="tabular-nums text-[#333]">{formatMoneyTr(totalsInput.vatTotal, currency)}</span>
              </div>
              <div className="mt-3 rounded-[10px] border border-[#c8c4f0] bg-[#f1f0f8] px-3 py-2.5">
                <div className="text-[10px] font-bold uppercase tracking-[0.08em] text-[#534AB7]">Genel toplam</div>
                <div className="mt-1 flex flex-wrap items-baseline gap-1">
                  <span className="text-xl font-bold tabular-nums text-[#26215C]">{formatMoneyTr(totalsInput.grandIncVat, currency)}</span>
                  <span className="text-[12px] font-semibold text-[#534AB7]">{currency.toUpperCase()}</span>
                </div>
              </div>
              {tryEquivalent != null ? (
                <p className="mt-3 text-[11px] text-[#666]">
                  Yaklaşık TRY: <span className="font-semibold tabular-nums text-[#534AB7]">{formatMoneyTr(tryEquivalent, 'TRY')}</span>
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

      <div className="mt-4 rounded-xl border border-[#ebebeb] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5">
          <span className={qCardHeadTitle}>Kalemler</span>
          {!formLocked ? (
            <button
              type="button"
              className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-[#c8c4f0] bg-transparent px-3 py-1.5 text-[11px] font-bold text-[#534AB7] transition-colors hover:border-solid hover:bg-[#f1f0f8]"
              onClick={addLine}
            >
              <Plus className="h-3.5 w-3.5" />
              Kalem ekle
            </button>
          ) : null}
        </div>
        <div className="overflow-x-auto p-2 pb-4">
          <table className="w-full min-w-[1020px] border-collapse table-fixed text-[12px]">
            <thead>
              <tr className="border-b border-[#ebebeb] bg-[#fafafa] text-[10px] font-bold uppercase tracking-wide text-[#888]">
                <th className="w-8 px-1 py-2 text-center">#</th>
                <th className="w-8 px-0 py-2" />
                <th className="min-w-[200px] px-1 py-2 text-left">Malzeme</th>
                <th className="w-[88px] px-1 py-2 text-left">Tür</th>
                <th className="w-20 px-1 py-2 text-right">Miktar</th>
                <th className="w-12 px-1 py-2 text-center">Br</th>
                <th className="w-24 px-1 py-2 text-right">Birim fiyat</th>
                <th className="w-12 px-1 py-2 text-center">ÖTV%</th>
                <th className="w-12 px-1 py-2 text-center">KDV%</th>
                <th className="w-20 px-1 py-2 text-right">ÖTV tut.</th>
                <th className="w-20 px-1 py-2 text-right">KDV tut.</th>
                <th className="w-12 px-1 py-2 text-center">İsk%</th>
                <th className="w-28 px-1 py-2 text-right pr-3">Tutar (vergi dahil)</th>
                <th className="w-9 px-0 py-2" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line, idx) => {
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
                const lineInc = netAfterDisc + otvAmt + vatAmt;
                const uomLabel = units.find((u) => u.id === line.unit_of_measure_id)?.code ?? '—';
                const lineBom = bomByLineKey[line.key];
                return (
                  <Fragment key={line.key}>
                    <tr className="border-b border-[#f4f4f4] transition-colors hover:bg-[#fafafa]">
                      <td className="px-1 py-1.5 text-center text-[11px] font-semibold text-[#aaa]">{idx + 1}</td>
                      <td className="px-0 py-1.5 text-center">
                        <button
                          type="button"
                          className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-[#e0e0e0] bg-white text-[#666] hover:bg-[#f5f5f5] disabled:opacity-50"
                          onClick={() => toggleLineExpand(line.key)}
                          aria-expanded={open}
                          disabled={loadingRefs}
                        >
                          {open ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      </td>
                      <td className="px-1 py-1.5 align-middle">
                        <select
                          className={`${qField} h-9 text-[11px]`}
                          value={line.material_id}
                          onChange={(e) => updateLine(line.key, { material_id: e.target.value })}
                          disabled={dis}
                        >
                          <option value="">Malzeme seçin</option>
                          {sortedMaterials.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.material_number} — {m.name} · {materialTypeLabel(m.material_type)}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="px-1 py-1.5 align-middle">
                        {mat ? (
                          <span
                            className="block max-w-[88px] truncate rounded-full bg-[#f1f0f8] px-1.5 py-0.5 text-[9px] font-semibold text-[#534AB7] ring-1 ring-[#c8c4f0]"
                            title={materialTypeLabel(mat.material_type)}
                          >
                            {materialTypeLabel(mat.material_type)}
                          </span>
                        ) : (
                          <span className="text-[#ccc]">—</span>
                        )}
                      </td>
                      <td className="px-1 py-1.5 text-right align-middle">
                        <input
                          className={`${qField} h-9 text-right tabular-nums`}
                          value={line.quantity}
                          onChange={(e) => updateLine(line.key, { quantity: sanitizeDecimalInput(e.target.value) })}
                          onBlur={() =>
                            updateLine(line.key, {
                              quantity: formatDecimalInput(
                                lines.find((l) => l.key === line.key)?.quantity ?? '',
                                3,
                              ),
                            })
                          }
                          disabled={dis}
                          inputMode="decimal"
                        />
                      </td>
                      <td className="px-1 py-1.5 text-center text-[10px] text-[#888] align-middle">{uomLabel}</td>
                      <td className="px-1 py-1.5 text-right align-middle">
                        <input
                          className={`${qField} h-9 text-right tabular-nums`}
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
                          disabled={dis}
                          inputMode="decimal"
                        />
                      </td>
                      <td className="px-1 py-1.5 align-middle">
                        <input
                          className={`${qField} h-9 text-center tabular-nums`}
                          value={line.otv_rate}
                          onChange={(e) => updateLine(line.key, { otv_rate: sanitizeDecimalInput(e.target.value) })}
                          onBlur={() =>
                            updateLine(line.key, {
                              otv_rate: formatDecimalInput(
                                lines.find((l) => l.key === line.key)?.otv_rate ?? '',
                                2,
                                2,
                              ),
                            })
                          }
                          disabled={dis}
                          inputMode="decimal"
                          title="ÖTV %"
                        />
                      </td>
                      <td className="px-1 py-1.5 align-middle">
                        <input
                          className={`${qField} h-9 text-center tabular-nums`}
                          value={line.vat_rate}
                          onChange={(e) => updateLine(line.key, { vat_rate: sanitizeDecimalInput(e.target.value) })}
                          onBlur={() =>
                            updateLine(line.key, {
                              vat_rate: formatDecimalInput(
                                lines.find((l) => l.key === line.key)?.vat_rate ?? '',
                                2,
                                2,
                              ),
                            })
                          }
                          disabled={dis}
                          inputMode="decimal"
                        />
                      </td>
                      <td className="px-1 py-1.5 text-right align-middle font-medium tabular-nums text-[#444]">
                        {formatMoneyTr(otvAmt, currency)}
                      </td>
                      <td className="px-1 py-1.5 text-right align-middle font-medium tabular-nums text-[#444]">
                        {formatMoneyTr(vatAmt, currency)}
                      </td>
                      <td className="px-1 py-1.5 align-middle">
                        <input
                          className={`${qField} h-9 text-center tabular-nums`}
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
                          disabled={dis}
                          inputMode="decimal"
                        />
                      </td>
                      <td className="px-1 py-1.5 text-right align-middle font-semibold tabular-nums text-[#111]">
                        {formatMoneyTr(lineInc, currency)}
                      </td>
                      <td className="px-0 py-1.5 text-center align-middle">
                        <button
                          type="button"
                          className="mx-auto flex h-7 w-7 items-center justify-center rounded-md text-[#ccc] hover:bg-[#FCEBEB] hover:text-[#A32D2D] disabled:opacity-30"
                          onClick={() => removeLine(line.key)}
                          disabled={lines.length <= 1 || dis}
                          title="Satırı kaldır"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                    {open && mat ? (
                      <tr className="border-b border-[#ebebeb] bg-[#fafafa]">
                        <td colSpan={14} className="px-4 py-3 text-[11px] text-[#444]">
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
                            <div className="mt-3 rounded-lg border border-dashed border-[#c8c4f0] bg-white p-3">
                              <p className="mb-2 flex flex-wrap items-center gap-2 text-[11px] font-semibold text-[#111]">
                                <Package className="h-3.5 w-3.5 shrink-0 text-[#534AB7]" aria-hidden />
                                <span>BOM / paket yapısı</span>
                                {lineBom?.status === 'tree' ? (
                                  <span className="font-mono text-[10px] font-normal text-[#888]">({lineBom.bomCode})</span>
                                ) : null}
                              </p>
                              {!lineBom || lineBom.status === 'loading' ? (
                                <div className="flex items-center gap-2 text-xs text-[#888]">
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                  Yükleniyor…
                                </div>
                              ) : null}
                              {lineBom?.status === 'tree' ? (
                                <div className="space-y-2">
                                  <ul className="space-y-1">
                                    <BomTreeRows node={lineBom.tree} depth={0} units={units} />
                                  </ul>
                                  {(bomComponentDraftsByLineKey[line.key] ?? []).length > 0 ? (
                                    <div className="rounded-lg border border-border bg-slate-50/40 p-2.5">
                                      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                        <p className="text-[11px] font-semibold text-text-heading">
                                          Alt kalem adet / tutar düzenleme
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
                                        <table className="w-full min-w-[560px] text-[11px]">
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
                                              const unitPrice = parseNum(c.unit_price) ?? 0;
                                              const lineTotal = c.quantity * unitPrice;
                                              return (
                                                <tr key={c.material_id} className="border-b border-border/60">
                                                  <td className="px-2 py-1.5">
                                                    {c.material_number} - {c.material_name}
                                                  </td>
                                                  <td className="px-2 py-1.5 text-right tabular-nums">
                                                    {c.quantity.toLocaleString('tr-TR', { maximumFractionDigits: 4 })} {c.unit_label}
                                                  </td>
                                                  <td className="px-2 py-1.5">
                                                    <input
                                                      className={`${qField} h-8 text-right`}
                                                      value={c.unit_price}
                                                      onChange={(e) =>
                                                        updateBomComponentUnitPrice(line.key, c.material_id, e.target.value)
                                                      }
                                                      onBlur={() =>
                                                        updateBomComponentUnitPrice(
                                                          line.key,
                                                          c.material_id,
                                                          formatDecimalInput(
                                                            (bomComponentDraftsByLineKey[line.key] ?? []).find(
                                                              (row) => row.material_id === c.material_id,
                                                            )?.unit_price ?? '',
                                                            2,
                                                            2,
                                                          ),
                                                        )
                                                      }
                                                      disabled={dis}
                                                      inputMode="decimal"
                                                    />
                                                  </td>
                                                  <td className="px-2 py-1.5 text-right tabular-nums font-medium text-text-heading">
                                                    {formatMoneyTr(lineTotal, currency)}
                                                  </td>
                                                </tr>
                                              );
                                            })}
                                          </tbody>
                                        </table>
                                      </div>
                                    </div>
                                  ) : null}
                                </div>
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
                                disabled={dis}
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
        </div>
      </div>

      <div className="mt-4 border-t border-border pt-4">
        <p className="text-[11px] font-medium text-text-muted">
          {filledLineCount > 0 ? `${filledLineCount} kalem tanımlı` : 'Henüz kalem yok'}
        </p>
      </div>

      <WorkspaceFooter>
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1 text-[#666]">
            <span>
              Net: <strong className="tabular-nums text-[#111]">{formatMoneyTr(totalsInput.netExAfterHeader, currency)}</strong>
            </span>
            <span>
              ÖTV: <strong className="tabular-nums text-[#111]">{formatMoneyTr(totalsInput.otvTotal, currency)}</strong>
            </span>
            <span>
              KDV: <strong className="tabular-nums text-[#111]">{formatMoneyTr(totalsInput.vatTotal, currency)}</strong>
            </span>
            <span className="font-semibold text-[#534AB7]">
              Genel:{' '}
              <strong className="tabular-nums text-[#26215C]">{formatMoneyTr(totalsInput.grandIncVat, currency)}</strong> {currency.toUpperCase()}
            </span>
            {tryEquivalent != null ? (
              <span className="text-[11px] text-[#666]">
                ≈ TRY <span className="font-semibold tabular-nums text-[#534AB7]">{formatMoneyTr(tryEquivalent, 'TRY')}</span>
              </span>
            ) : null}
          </div>
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
          <Link
            href="/dashboard/sales"
            className="inline-flex h-9 items-center rounded-lg border border-border bg-white px-3 text-xs font-semibold text-text-body transition-colors hover:bg-slate-50"
          >
            Satış modülü
          </Link>
          {formLocked ? (
            <Link
              href="/dashboard/sales/siparis"
              className="inline-flex h-9 items-center rounded-lg bg-primary px-3 text-xs font-semibold text-white transition-colors hover:opacity-95"
            >
              Yeni sipariş oluştur
            </Link>
          ) : (
            <Button
              type="button"
              variant="primary"
              size="sm"
              className="ml-auto"
              disabled={dis || orderSaving}
              onClick={() => void saveOrder()}
            >
              {orderSaving ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : null}
              Siparişi kaydet
            </Button>
          )}
        </div>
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
                      Malzeme kartındaki alış ve teklif satırındaki satış birim fiyatlarına göre özet; KDV/ÖTV dahil değildir.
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
                    <table className="w-full min-w-[700px] text-left text-xs">
                      <thead className="sticky top-0 z-[1] border-b border-border bg-slate-100/95 text-text-muted backdrop-blur-sm">
                        <tr>
                          <th className="px-3 py-2.5 font-semibold">Malzeme</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Miktar</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Alış toplam</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Satış toplam</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Kar</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Kar %</th>
                          <th className="px-3 py-2.5 text-right font-semibold">Detay</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border bg-white">
                        {profitabilityRows.map((row) => (
                          <tr key={row.material.id} className="hover:bg-primary-soft/30">
                            <td className="px-3 py-2.5">
                              <div className="font-medium text-text-heading">
                                {row.material.material_number} — {row.material.name}
                              </div>
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-text-body">
                              {row.quantity.toLocaleString('tr-TR')}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-text-body">
                              {formatMoneyTr(row.purchaseAmount, currency)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-text-body">
                              {formatMoneyTr(row.salesAmount, currency)}
                            </td>
                            <td
                              className={`px-3 py-2.5 text-right text-sm font-semibold tabular-nums ${
                                row.profitAmount >= 0 ? 'text-emerald-700' : 'text-rose-700'
                              }`}
                            >
                              {formatMoneyTr(row.profitAmount, currency)}
                            </td>
                            <td className="px-3 py-2.5 text-right tabular-nums text-text-body">{row.profitRate.toFixed(1)}%</td>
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
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-xl border border-border bg-slate-50/80 px-4 py-3 text-xs text-text-body">
                    <span>
                      Toplam alış:{' '}
                      <strong className="tabular-nums text-text-heading">
                        {formatMoneyTr(profitabilityTotals.purchaseAmount, currency)}
                      </strong>
                    </span>
                    <span>
                      Toplam satış:{' '}
                      <strong className="tabular-nums text-text-heading">
                        {formatMoneyTr(profitabilityTotals.salesAmount, currency)}
                      </strong>
                    </span>
                    <span className={profitabilityTotals.profitAmount >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                      Kar:{' '}
                      <strong className="tabular-nums">{formatMoneyTr(profitabilityTotals.profitAmount, currency)}</strong> (
                      {profitabilityTotals.profitRate.toFixed(1)}%)
                    </span>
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
        onSelect={(rec) => {
          applyLinkedQuoteRecord(rec);
          setQuoteSearchOpen(false);
        }}
      />
    </form>
  );
}
