'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, Fragment } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronRight, Loader2, Package, Plus, Save, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import type { AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import { listBranches } from '@/features/finance/services/accountingSetupApi';
import { getPartner } from '@/features/partners/services/partnerApi';
import { SALES_QUOTE_TO_ORDER_KEY, type PersistedSalesDraft } from '@/features/sales/components/SalesOrderDraftForm';
import { createSalesOrder } from '@/features/sales/services/salesApi';
import type { SalesOrderCreatePayload } from '@/features/sales/services/salesApi';
import {
  applyLineDiscounts,
  computeOrderMoneyTotals,
  formatMoneyTr,
  lineGrossExVat,
  lineVatAmount,
} from '@/features/sales/utils/salesTotals';
import {
  deleteQuote,
  loadQuoteIndex,
  type QuoteSnapshot,
  type QuoteStatus,
  QUOTE_STATUS_LABELS,
  upsertQuote,
  type SavedQuoteRecord,
} from '@/features/sales/utils/quoteStorage';
import { getBomTree, listBomsByMaterial } from '@/features/bom/services/bomApi';
import { materialTypeLabel, procurementTypeLabel } from '@/features/materials/materialLabels';
import type { BomTreeNode, MaterialResponse, PartnerAddressDto, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

/** Mockup benzeri kompakt alanlar */
const qField =
  'text-xs font-sans px-2.5 py-1.5 border border-[#e0e0e0] rounded-lg bg-[#fafafa] text-[#1a1a1a] w-full outline-none transition-[border,box-shadow,background] focus:border-[#7F77DD] focus:bg-white focus:shadow-[0_0_0_3px_#EEEDFE] disabled:opacity-60';
const qLabel = 'text-[10px] font-bold uppercase tracking-[0.06em] text-[#888]';
const qCard = 'rounded-xl border border-[#ebebeb] bg-white overflow-hidden shadow-sm';
const qCardHead = 'flex items-center justify-between border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5';
const qCardHeadTitle = 'text-[10px] font-bold uppercase tracking-[0.09em] text-[#888]';
const qSep = 'h-px bg-[#f0f0f0] my-3.5';

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function parseNum(s: string): number | null {
  const t = s.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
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

type LineDraft = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  line_discount_percent: string;
  line_discount_amount: string;
  vat_rate: string;
};

function emptyLine(): LineDraft {
  return {
    key: crypto.randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    quantity: '1',
    unit_price: '',
    line_discount_percent: '',
    line_discount_amount: '',
    vat_rate: '',
  };
}

function snapshotFromState(args: {
  branchId: string;
  partnerId: string;
  orderDate: string;
  dueDate: string;
  quoteValidUntil: string;
  currency: string;
  exchangeRateToTry: string;
  exchangeNote: string;
  documentNo: string;
  referenceNo: string;
  warehouseId: string;
  deliveryPolicy: 'REQUIRED' | 'NOT_USED';
  headerDiscountType: 'none' | 'percent' | 'amount';
  headerDiscountValue: string;
  notes: string;
  addressSelectionIndex: string;
  addressDetailText: string;
  lines: LineDraft[];
}): QuoteSnapshot {
  return {
    branch_id: args.branchId,
    partner_id: args.partnerId,
    order_date: args.orderDate,
    due_date: args.dueDate,
    quote_valid_until: args.quoteValidUntil,
    currency: args.currency,
    exchange_rate_to_try: args.exchangeRateToTry,
    exchange_note: args.exchangeNote,
    document_no: args.documentNo,
    reference_no: args.referenceNo,
    warehouse_id: args.warehouseId,
    delivery_policy: args.deliveryPolicy,
    header_discount_type: args.headerDiscountType,
    header_discount_value: args.headerDiscountValue,
    notes: args.notes,
    address_selection_index: args.addressSelectionIndex,
    address_detail_text: args.addressDetailText,
    lines: args.lines.map((l) => ({
      material_id: l.material_id,
      unit_of_measure_id: l.unit_of_measure_id,
      quantity: l.quantity,
      unit_price: l.unit_price,
      line_discount_percent: l.line_discount_percent,
      line_discount_amount: l.line_discount_amount,
      vat_rate: l.vat_rate,
    })),
  };
}

function applySnapshot(s: QuoteSnapshot, setters: {
  setBranchId: (v: string) => void;
  setPartnerId: (v: string) => void;
  setOrderDate: (v: string) => void;
  setDueDate: (v: string) => void;
  setQuoteValidUntil: (v: string) => void;
  setCurrency: (v: string) => void;
  setExchangeRateToTry: (v: string) => void;
  setExchangeNote: (v: string) => void;
  setDocumentNo: (v: string) => void;
  setReferenceNo: (v: string) => void;
  setWarehouseId: (v: string) => void;
  setDeliveryPolicy: (v: 'REQUIRED' | 'NOT_USED') => void;
  setHeaderDiscountType: (v: 'none' | 'percent' | 'amount') => void;
  setHeaderDiscountValue: (v: string) => void;
  setNotes: (v: string) => void;
  setAddressSelectionIndex: (v: string) => void;
  setAddressDetailText: (v: string) => void;
  setLines: (v: LineDraft[]) => void;
}) {
  setters.setBranchId(s.branch_id ?? '');
  setters.setPartnerId(s.partner_id ?? '');
  setters.setOrderDate(s.order_date || todayIsoDate());
  setters.setDueDate(s.due_date ?? '');
  setters.setQuoteValidUntil(s.quote_valid_until ?? '');
  setters.setCurrency(s.currency || 'TRY');
  setters.setExchangeRateToTry(s.exchange_rate_to_try ?? '');
  setters.setExchangeNote(s.exchange_note ?? '');
  setters.setDocumentNo(s.document_no ?? '');
  setters.setReferenceNo(s.reference_no ?? '');
  setters.setWarehouseId(s.warehouse_id ?? '');
  setters.setDeliveryPolicy(s.delivery_policy ?? 'REQUIRED');
  setters.setHeaderDiscountType(s.header_discount_type ?? 'none');
  setters.setHeaderDiscountValue(s.header_discount_value ?? '');
  setters.setNotes(s.notes ?? '');
  setters.setAddressSelectionIndex(s.address_selection_index ?? '');
  setters.setAddressDetailText(s.address_detail_text ?? '');
  setters.setLines(
    s.lines?.length
      ? s.lines.map((l) => ({
          key: crypto.randomUUID(),
          material_id: l.material_id,
          unit_of_measure_id: l.unit_of_measure_id,
          quantity: l.quantity,
          unit_price: l.unit_price,
          line_discount_percent: l.line_discount_percent,
          line_discount_amount: l.line_discount_amount,
          vat_rate: l.vat_rate,
        }))
      : [emptyLine()],
  );
}

type Props = {
  canWriteOrder: boolean;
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

export function SalesQuoteWorkspace({
  canWriteOrder,
  loadingRefs,
  partners,
  materials,
  units,
  warehouses,
  initialQuoteId = null,
  mode = 'edit',
}: Props) {
  const router = useRouter();
  const readOnly = mode === 'view';
  const customers = useMemo(() => partners.filter((p) => p.roles?.is_customer), [partners]);

  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [quoteId, setQuoteId] = useState(() => crypto.randomUUID());
  const [quoteName, setQuoteName] = useState('');
  const [status, setStatus] = useState<QuoteStatus>('DRAFT');
  const urlIdPrevRef = useRef<string | undefined>(undefined);

  const [branchId, setBranchId] = useState('');
  const [partnerId, setPartnerId] = useState('');
  const [partnerDetail, setPartnerDetail] = useState<PartnerResponse | null>(null);
  const [orderDate, setOrderDate] = useState(todayIsoDate);
  const [dueDate, setDueDate] = useState('');
  const [quoteValidUntil, setQuoteValidUntil] = useState('');
  const [currency, setCurrency] = useState('TRY');
  const [exchangeRateToTry, setExchangeRateToTry] = useState('');
  const [exchangeNote, setExchangeNote] = useState('');
  const [documentNo, setDocumentNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [deliveryPolicy, setDeliveryPolicy] = useState<'REQUIRED' | 'NOT_USED'>('REQUIRED');
  const [headerDiscountType, setHeaderDiscountType] = useState<'none' | 'percent' | 'amount'>('none');
  const [headerDiscountValue, setHeaderDiscountValue] = useState('');
  const [notes, setNotes] = useState('');
  const [addressSelectionIndex, setAddressSelectionIndex] = useState('');
  const [addressDetailText, setAddressDetailText] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const [expandedLineKeys, setExpandedLineKeys] = useState<Record<string, boolean>>({});
  const [bomByLineKey, setBomByLineKey] = useState<Record<string, LineBomState>>({});

  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void listBranches()
      .then(setBranches)
      .catch(() => setBranches([]));
  }, []);

  const warehousesForBranch = useMemo(() => {
    if (!branchId.trim()) return warehouses;
    return warehouses.filter((w) => w.branch_id === branchId);
  }, [warehouses, branchId]);

  useEffect(() => {
    if (!partnerId) {
      setPartnerDetail(null);
      setAddressSelectionIndex('');
      return;
    }
    let cancelled = false;
    void getPartner(partnerId)
      .then((p) => {
        if (cancelled) return;
        setPartnerDetail(p);
        if (!p.addresses.length) {
          setAddressSelectionIndex('');
          return;
        }
        setAddressSelectionIndex((prevIdx) => {
          const n = Number(prevIdx);
          if (prevIdx !== '' && Number.isFinite(n) && p.addresses[n]) return prevIdx;
          const def = p.addresses.findIndex((a) => a.is_default_delivery);
          const pick = def >= 0 ? def : 0;
          return String(pick);
        });
        setAddressDetailText((prevText) => {
          if (prevText.trim()) return prevText;
          const def = p.addresses.findIndex((a) => a.is_default_delivery);
          const pick = def >= 0 ? def : 0;
          return formatAddress(p.addresses[pick]);
        });
      })
      .catch(() => {
        if (!cancelled) setPartnerDetail(null);
      });
    return () => {
      cancelled = true;
    };
  }, [partnerId]);

  const onAddressSelectChange = (idxStr: string) => {
    setAddressSelectionIndex(idxStr);
    if (!partnerDetail?.addresses.length) return;
    const i = Number(idxStr);
    const a = partnerDetail.addresses[i];
    if (a) setAddressDetailText(formatAddress(a));
  };

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const sortedMaterials = useMemo(
    () => [...materials].sort((a, b) => a.material_number.localeCompare(b.material_number, 'tr')),
    [materials],
  );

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
        return {
          quantity: qty,
          unitPriceEx: unitEx,
          vatRatePercent: vat,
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

  const tryEquivalent = useMemo(() => {
    const cur = currency.trim().toUpperCase();
    if (cur === 'TRY' || cur === 'TL') return null;
    const r = parseNum(exchangeRateToTry);
    if (r == null || r <= 0) return null;
    return totalsInput.grandIncVat * r;
  }, [currency, exchangeRateToTry, totalsInput.grandIncVat]);

  const buildPersistedDraftForOrder = useCallback((): PersistedSalesDraft => {
    return {
      v: 2,
      branch_id: branchId,
      exchange_rate_to_try: exchangeRateToTry,
      exchange_note: exchangeNote,
      quote_valid_until: quoteValidUntil,
      partner_id: partnerId,
      order_date: orderDate,
      due_date: dueDate,
      currency,
      document_no: documentNo,
      reference_no: referenceNo,
      warehouse_id: warehouseId,
      delivery_policy: deliveryPolicy,
      header_discount_type: headerDiscountType,
      header_discount_value: headerDiscountValue,
      notes: notes.trim()
        ? `${notes.trim()}\nTeklif adres özeti:\n${addressDetailText.trim()}`.trim()
        : `Teklif adres özeti:\n${addressDetailText.trim()}`.trim(),
      lines: lines.map((l) => ({
        material_id: l.material_id,
        unit_of_measure_id: l.unit_of_measure_id,
        quantity: l.quantity,
        unit_price: l.unit_price,
        line_discount_percent: l.line_discount_percent,
        line_discount_amount: l.line_discount_amount,
        vat_rate: l.vat_rate,
      })),
    };
  }, [
    branchId,
    exchangeRateToTry,
    exchangeNote,
    quoteValidUntil,
    partnerId,
    orderDate,
    dueDate,
    currency,
    documentNo,
    referenceNo,
    warehouseId,
    deliveryPolicy,
    headerDiscountType,
    headerDiscountValue,
    notes,
    addressDetailText,
    lines,
  ]);

  const pushToOrderScreen = () => {
    try {
      sessionStorage.setItem(SALES_QUOTE_TO_ORDER_KEY, JSON.stringify(buildPersistedDraftForOrder()));
    } catch {
      /* ignore */
    }
    router.push('/dashboard/sales/siparis?import=1');
  };

  const applyFromRecord = useCallback((rec: SavedQuoteRecord) => {
    setQuoteId(rec.id);
    setQuoteName(rec.name);
    setStatus(rec.status);
    if (rec.snapshot.partner_id) {
      void getPartner(rec.snapshot.partner_id).then(setPartnerDetail).catch(() => setPartnerDetail(null));
    } else {
      setPartnerDetail(null);
    }
    applySnapshot(rec.snapshot, {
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
      setNotes,
      setAddressSelectionIndex,
      setAddressDetailText,
      setLines,
    });
    setExpandedLineKeys({});
    setBomByLineKey({});
  }, []);

  const resetToNewDraft = useCallback(() => {
    setQuoteId(crypto.randomUUID());
    setQuoteName('');
    setStatus('DRAFT');
    setBranchId('');
    setPartnerId('');
    setPartnerDetail(null);
    setOrderDate(todayIsoDate());
    setDueDate('');
    setQuoteValidUntil('');
    setCurrency('TRY');
    setExchangeRateToTry('');
    setExchangeNote('');
    setDocumentNo('');
    setReferenceNo('');
    setWarehouseId('');
    setDeliveryPolicy('REQUIRED');
    setHeaderDiscountType('none');
    setHeaderDiscountValue('');
    setNotes('');
    setAddressSelectionIndex('');
    setAddressDetailText('');
    setLines([emptyLine()]);
    setExpandedLineKeys({});
    setBomByLineKey({});
    setFormError('');
  }, []);

  useEffect(() => {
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
          setBomByLineKey((p) => ({
            ...p,
            [lineKey]: { status: 'tree', tree, bomCode: active.bom_code },
          }));
          return;
        }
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
    [materialById],
  );

  const saveLocalQuote = () => {
    if (!partnerId.trim()) {
      setFormError('Kayıt için müşteri seçin.');
      setSuccess('');
      return;
    }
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
      documentNo,
      referenceNo,
      warehouseId,
      deliveryPolicy,
      headerDiscountType,
      headerDiscountValue,
      notes,
      addressSelectionIndex,
      addressDetailText,
      lines,
    });
    const name =
      quoteName.trim() ||
      (documentNo.trim() ? `Teklif ${documentNo.trim()}` : `Teklif ${new Date().toLocaleDateString('tr-TR')}`);
    const rec: SavedQuoteRecord = {
      id: quoteId,
      name,
      status,
      updated_at: new Date().toISOString(),
      snapshot: snap,
    };
    upsertQuote(rec);
    router.replace(`/dashboard/sales/teklif?id=${encodeURIComponent(rec.id)}`);
    setSuccess('Teklif kaydedildi (tarayıcı).');
  };

  const newQuote = () => {
    resetToNewDraft();
    setSuccess('Yeni teklif taslağı.');
    router.replace('/dashboard/sales/teklif');
  };

  const removeSaved = () => {
    if (!loadQuoteIndex().some((r) => r.id === quoteId)) return;
    deleteQuote(quoteId);
    resetToNewDraft();
    setSuccess('Teklif silindi.');
    router.replace('/dashboard/sales/teklif');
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
            next.unit_price = Number.isFinite(sp) ? String(sp) : '';
            const vr = mat.sales_vat_rate ?? mat.vat_rate;
            const v = parseFloat(vr);
            next.vat_rate = Number.isFinite(v) ? String(v) : '';
          }
        }
        return next;
      }),
    );
  };

  const addLine = () => setLines((prev) => [...prev, emptyLine()]);
  const removeLine = (key: string) => {
    setBomByLineKey((p) => {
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

  const onSubmitOrder = async (e: FormEvent) => {
    e.preventDefault();
    if (readOnly) return;
    setFormError('');
    setSuccess('');
    if (!canWriteOrder) {
      setFormError('Sipariş oluşturmak için yetki gerekir.');
      return;
    }
    if (!partnerId) {
      setFormError('Müşteri seçin.');
      return;
    }
    const payloadLines = lines
      .filter((l) => l.material_id && l.unit_of_measure_id)
      .map((l) => {
        const up = l.unit_price.trim();
        const vatRaw = l.vat_rate.trim();
        const pDisc = l.line_discount_percent.trim();
        const aDisc = l.line_discount_amount.trim();
        return {
          material_id: l.material_id,
          unit_of_measure_id: l.unit_of_measure_id,
          quantity: Number(l.quantity),
          unit_price: up === '' ? null : Number(up.replace(',', '.')),
          line_discount_percent: pDisc === '' ? null : Number(pDisc.replace(',', '.')),
          line_discount_amount: aDisc === '' ? null : Number(aDisc.replace(',', '.')),
          vat_rate: vatRaw === '' ? null : Number(vatRaw.replace(',', '.')),
        };
      });
    if (!payloadLines.length) {
      setFormError('En az bir satır girin.');
      return;
    }
    for (const pl of payloadLines) {
      if (!Number.isFinite(pl.quantity) || pl.quantity <= 0) {
        setFormError('Miktarlar pozitif olmalıdır.');
        return;
      }
    }
    const hdv = headerDiscountValue.trim();
    const payload: SalesOrderCreatePayload = {
      partner_id: partnerId,
      order_date: orderDate,
      due_date: dueDate.trim() ? dueDate : null,
      currency_code: currency,
      document_no: documentNo.trim() || null,
      reference_no: referenceNo.trim() || null,
      delivery_note_policy: deliveryPolicy,
      warehouse_id: warehouseId.trim() ? warehouseId : null,
      header_discount_type: headerDiscountType,
      header_discount_value: hdv === '' ? null : Number(hdv.replace(',', '.')),
      notes: [
        notes.trim(),
        exchangeNote.trim() ? `Kur notu: ${exchangeNote.trim()}` : '',
        tryEquivalent != null && exchangeRateToTry.trim()
          ? `Teklif: 1 ${currency.toUpperCase()} = ${exchangeRateToTry.trim()} TRY (yaklaşık toplam ${formatMoneyTr(tryEquivalent, 'TRY')})`
          : '',
        addressDetailText.trim() ? `Adres:\n${addressDetailText.trim()}` : '',
      ]
        .filter(Boolean)
        .join('\n\n')
        .trim() || null,
      lines: payloadLines,
    };
    setSubmitting(true);
    try {
      await createSalesOrder(payload);
      setSuccess('Sipariş taslak olarak oluşturuldu.');
      setStatus('WON');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
    }
  };

  const customerRole = partnerDetail?.customer;

  const dis = readOnly || loadingRefs;
  const filledLineCount = useMemo(
    () => lines.filter((l) => l.material_id?.trim() && l.unit_of_measure_id?.trim()).length,
    [lines],
  );
  const canDeletePersisted = useMemo(() => loadQuoteIndex().some((r) => r.id === quoteId), [quoteId]);

  return (
    <form className="text-[13px] leading-normal text-[#1a1a1a]" onSubmit={onSubmitOrder}>
      {formError ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{formError}</div>
      ) : null}
      {success ? (
        <div className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{success}</div>
      ) : null}
      {readOnly ? (
        <div className="mb-4 rounded-lg border border-[#c8c4f0] bg-[#f1f0f8]/90 px-3 py-2 text-xs font-medium text-[#3C3489]">
          Salt okunur görünüm — düzenlemek için &quot;Düzenle&quot;ye basın.
        </div>
      ) : null}

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <Link
          href="/dashboard/sales/teklif-listesi"
          className="inline-flex h-9 items-center rounded-lg border border-[#c8c4f0] bg-white px-3 text-xs font-semibold text-[#534AB7] transition-colors hover:bg-[#f1f0f8]"
        >
          Teklif listesi
        </Link>
        {readOnly ? (
          <Link
            href={`/dashboard/sales/teklif?id=${encodeURIComponent(quoteId)}`}
            className="inline-flex h-9 items-center rounded-lg bg-[#534AB7] px-3 text-xs font-semibold text-white transition-colors hover:bg-[#3C3489]"
          >
            Düzenle
          </Link>
        ) : null}
        {!readOnly ? (
          <>
            <select
              className={`${qField} h-9 w-[min(100%,152px)]`}
              value={status}
              onChange={(e) => setStatus(e.target.value as QuoteStatus)}
            >
              {(Object.keys(QUOTE_STATUS_LABELS) as QuoteStatus[]).map((k) => (
                <option key={k} value={k}>
                  {QUOTE_STATUS_LABELS[k]}
                </option>
              ))}
            </select>
            <Button type="button" variant="secondary" size="sm" onClick={newQuote} disabled={loadingRefs}>
              Yeni teklif
            </Button>
            <Button type="button" variant="ghost" size="sm" className="text-red-700" onClick={removeSaved} disabled={!canDeletePersisted || dis}>
              Sil
            </Button>
            <Button type="button" size="sm" onClick={pushToOrderScreen} disabled={dis}>
              Siparişe aktar
            </Button>
          </>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_260px] lg:items-start">
        <div className="min-w-0 space-y-4">
          <div className={qCard}>
            <div className={qCardHead}>
              <span className={qCardHeadTitle}>Müşteri &amp; teklif bilgileri</span>
            </div>
            <div className="space-y-4 p-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-end sm:justify-between">
                <div className="min-w-0 max-w-xl flex-1">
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
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full border border-[#c8c4f0] bg-[#f1f0f8] px-2.5 py-0.5 text-[11px] font-semibold text-[#534AB7]">
                    {documentNo.trim() || 'Belge no —'}
                  </span>
                  <span
                    className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      status === 'WON'
                        ? 'border-[#97c459] bg-[#eaf3de] text-[#27500a]'
                        : status === 'LOST' || status === 'EXPIRED'
                          ? 'border-[#ddd] bg-[#f5f5f5] text-[#555]'
                          : 'border-[#AFA9EC] bg-[#f1f0f8] text-[#3C3489]'
                    }`}
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-current" />
                    {QUOTE_STATUS_LABELS[status]}
                  </span>
                  <span className="rounded-full border border-[#ddd] bg-[#f5f5f5] px-2.5 py-0.5 text-[11px] font-semibold text-[#555]">
                    {currency.toUpperCase()}
                  </span>
                </div>
              </div>
              <div className={qSep} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Şube</span>
                  <select
                    className={qField}
                    value={branchId}
                    onChange={(e) => {
                      setBranchId(e.target.value);
                      setWarehouseId('');
                    }}
                    disabled={dis}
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
                  <span className={qLabel}>Sevkiyat deposu</span>
                  <select className={qField} value={warehouseId} onChange={(e) => setWarehouseId(e.target.value)} disabled={dis}>
                    <option value="">Varsayılan (otomatik)</option>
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
              <div className="grid gap-3 sm:grid-cols-3">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Teklif / sipariş tarihi</span>
                  <input className={qField} type="date" value={orderDate} onChange={(e) => setOrderDate(e.target.value)} disabled={dis} />
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Termin</span>
                  <input className={qField} type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} disabled={dis} />
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Geçerlilik bitişi</span>
                  <input className={qField} type="date" value={quoteValidUntil} onChange={(e) => setQuoteValidUntil(e.target.value)} disabled={dis} />
                </div>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Belge no</span>
                  <input className={qField} value={documentNo} onChange={(e) => setDocumentNo(e.target.value)} disabled={dis} />
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Referans</span>
                  <input className={qField} value={referenceNo} onChange={(e) => setReferenceNo(e.target.value)} disabled={dis} />
                </div>
              </div>
              <div className={qSep} />
              <div className="grid gap-4 lg:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Müşteri</span>
                  <select
                    className={qField}
                    value={partnerId}
                    onChange={(e) => {
                      const v = e.target.value;
                      setPartnerId(v);
                      setAddressDetailText('');
                      setAddressSelectionIndex('');
                    }}
                    disabled={dis}
                  >
                    <option value="">Seçin</option>
                    {customers.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.code} — {p.legal_name || p.search_name || p.id}
                      </option>
                    ))}
                  </select>
                  {partnerDetail ? (
                    <div className="mt-2 grid gap-1.5 rounded-lg border border-[#ebebeb] bg-[#fafafa] p-3 text-[11px] text-[#444]">
                      <p>
                        <span className="text-[#888]">Ünvan:</span>{' '}
                        <span className="font-medium text-[#111]">{partnerDetail.legal_name || partnerDetail.search_name || '—'}</span>
                      </p>
                      <p>
                        <span className="text-[#888]">VKN / TCKN:</span> {partnerDetail.tax_id ?? '—'}
                      </p>
                      <p>
                        <span className="text-[#888]">Vergi dairesi:</span> {partnerDetail.tax_office ?? '—'}
                      </p>
                      <p>
                        <span className="text-[#888]">Ülke:</span> {partnerDetail.country}
                      </p>
                      <p>
                        <span className="text-[#888]">Telefon / e-posta:</span>{' '}
                        {[partnerDetail.phone1, partnerDetail.email1].filter(Boolean).join(' · ') || '—'}
                      </p>
                      {customerRole ? (
                        <>
                          <p>
                            <span className="text-[#888]">Ödeme vadesi (gün):</span> {customerRole.sales_term_days ?? '—'}
                          </p>
                          <p>
                            <span className="text-[#888]">Varsayılan iskonto %:</span>{' '}
                            {customerRole.default_discount_rate != null ? `${customerRole.default_discount_rate}` : '—'}
                          </p>
                          <p>
                            <span className="text-[#888]">Min. sipariş tutarı:</span> {customerRole.min_order_amount ?? '—'}
                          </p>
                          <p>
                            <span className="text-[#888]">Kredi limiti:</span> {customerRole.credit_limit ?? '—'}
                          </p>
                          <p>
                            <span className="text-[#888]">E-fatura:</span> {customerRole.e_invoice_status ?? '—'}
                          </p>
                        </>
                      ) : (
                        <p className="text-[#888]">Müşteri rolü tanımı yok.</p>
                      )}
                    </div>
                  ) : null}
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Kayıtlı adres seç</span>
                  {partnerDetail && partnerDetail.addresses.length > 0 ? (
                    <select className={qField} value={addressSelectionIndex} onChange={(e) => onAddressSelectChange(e.target.value)} disabled={dis}>
                      {partnerDetail.addresses.map((a, i) => (
                        <option key={`${i}-${a.label}`} value={String(i)}>
                          {a.label} — {a.district}, {a.city}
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
                  <input
                    className={`${qField} uppercase`}
                    value={currency}
                    onChange={(e) => setCurrency(e.target.value.slice(0, 3).toUpperCase())}
                    placeholder="TRY"
                    disabled={dis}
                  />
                </div>
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>1 birim = ? TRY</span>
                  <input
                    className={qField}
                    value={exchangeRateToTry}
                    onChange={(e) => setExchangeRateToTry(e.target.value)}
                    placeholder={currency.toUpperCase() === 'TRY' ? 'TRY için gerekmez' : 'Örn. 34,25'}
                    disabled={dis || currency.toUpperCase() === 'TRY' || currency === 'TL'}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className={qLabel}>Kur notu / kaynak</span>
                <input className={qField} value={exchangeNote} onChange={(e) => setExchangeNote(e.target.value)} disabled={dis} />
              </div>
              <div className={qSep} />
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="flex flex-col gap-1">
                  <span className={qLabel}>Başlık iskontosu</span>
                  <select
                    className={qField}
                    value={headerDiscountType}
                    onChange={(e) => setHeaderDiscountType(e.target.value as 'none' | 'percent' | 'amount')}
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
                    onChange={(e) => setHeaderDiscountValue(e.target.value)}
                    placeholder={headerDiscountType === 'percent' ? 'Örn. 5' : 'Örn. 500'}
                    disabled={dis}
                  />
                </div>
              </div>
              <div className="flex flex-col gap-1">
                <span className={qLabel}>İrsaliye (siparişe aktarımda)</span>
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
            </div>
          </div>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-[#ebebeb] bg-white shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#f0f0f0] bg-[#fafafa] px-4 py-2.5">
          <span className={qCardHeadTitle}>Kalemler</span>
          {!readOnly ? (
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
          <table className="w-full min-w-[880px] border-collapse table-fixed text-[12px]">
            <thead>
              <tr className="border-b border-[#ebebeb] bg-[#fafafa] text-[10px] font-bold uppercase tracking-wide text-[#888]">
                <th className="w-8 px-1 py-2 text-center">#</th>
                <th className="w-8 px-0 py-2" />
                <th className="min-w-[200px] px-1 py-2 text-left">Malzeme</th>
                <th className="w-[88px] px-1 py-2 text-left">Tür</th>
                <th className="w-20 px-1 py-2 text-right">Miktar</th>
                <th className="w-12 px-1 py-2 text-center">Br</th>
                <th className="w-24 px-1 py-2 text-right">Birim fiyat</th>
                <th className="w-14 px-1 py-2 text-center">KDV%</th>
                <th className="w-14 px-1 py-2 text-center">İsk%</th>
                <th className="w-28 px-1 py-2 text-right pr-3">Tutar (KDV dahil)</th>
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
                const grossEx = lineGrossExVat(qty, unitEx);
                const netAfterDisc = applyLineDiscounts(
                  grossEx,
                  parseNum(line.line_discount_percent),
                  parseNum(line.line_discount_amount),
                );
                const vatAmt = lineVatAmount(netAfterDisc, vatP);
                const lineInc = netAfterDisc + vatAmt;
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
                          disabled={dis}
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
                          onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                          disabled={dis}
                        />
                      </td>
                      <td className="px-1 py-1.5 text-center text-[10px] text-[#888] align-middle">{uomLabel}</td>
                      <td className="px-1 py-1.5 text-right align-middle">
                        <input
                          className={`${qField} h-9 text-right tabular-nums`}
                          value={line.unit_price}
                          onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                          disabled={dis}
                        />
                      </td>
                      <td className="px-1 py-1.5 align-middle">
                        <input
                          className={`${qField} h-9 text-center tabular-nums`}
                          value={line.vat_rate}
                          onChange={(e) => updateLine(line.key, { vat_rate: e.target.value })}
                          disabled={dis}
                        />
                      </td>
                      <td className="px-1 py-1.5 align-middle">
                        <input
                          className={`${qField} h-9 text-center tabular-nums`}
                          value={line.line_discount_percent}
                          onChange={(e) => updateLine(line.key, { line_discount_percent: e.target.value })}
                          disabled={dis}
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
                        <td colSpan={11} className="px-4 py-3 text-[11px] text-[#444]">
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
                              <span className="text-[#888]">Satır net (hariç) / KDV:</span>{' '}
                              {formatMoneyTr(netAfterDisc, currency)} / {formatMoneyTr(vatAmt, currency)}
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
                                <ul className="space-y-1">
                                  <BomTreeRows node={lineBom.tree} depth={0} units={units} />
                                </ul>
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
                                onChange={(e) => updateLine(line.key, { line_discount_amount: e.target.value })}
                                disabled={dis}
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

      <div className="mt-4 flex flex-col gap-3 border-t border-[#ebebeb] pt-4 sm:flex-row sm:items-center sm:justify-between">
        <p className="text-[11px] font-medium text-[#aaa]">
          {filledLineCount > 0 ? `${filledLineCount} kalem tanımlı` : 'Henüz kalem yok'}
        </p>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/dashboard/sales/teklif-listesi"
            className="inline-flex h-9 items-center rounded-lg border border-[#ddd] bg-white px-3 text-xs font-semibold text-[#333] hover:bg-[#f5f5f5]"
          >
            Listeye dön
          </Link>
          {!readOnly ? (
            <Button type="submit" disabled={submitting || !canWriteOrder || readOnly} size="sm" className="bg-[#534AB7] hover:bg-[#3C3489]">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Sipariş taslak oluştur'}
            </Button>
          ) : null}
        </div>
      </div>

      <div className="sticky bottom-0 z-20 mt-4 rounded-t-xl border border-[#ebebeb] border-b-0 bg-white/95 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] shadow-[0_-8px_32px_rgba(15,23,42,0.08)] backdrop-blur-md">
        <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex min-w-0 flex-1 flex-wrap gap-x-4 gap-y-1 text-[#666]">
            <span>
              Net: <strong className="tabular-nums text-[#111]">{formatMoneyTr(totalsInput.netExAfterHeader, currency)}</strong>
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
          {!readOnly ? (
            <Button type="button" variant="secondary" size="sm" onClick={saveLocalQuote} disabled={dis} className="shrink-0">
              <Save className="mr-1 h-4 w-4" />
              Teklifi kaydet
            </Button>
          ) : null}
        </div>
      </div>
    </form>
  );
}
