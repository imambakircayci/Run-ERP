'use client';

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import type { AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import type { MaterialResponse, PartnerResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';
import type { SalesOrderCreatePayload, SalesOrderLineInput } from '@/features/sales/services/salesApi';
import {
  computeOrderMoneyTotals,
  formatMoneyTr,
  lineGrossExVat,
  lineVatAmount,
  applyLineDiscounts,
} from '@/features/sales/utils/salesTotals';
import {
  reserveNextOrderNumber,
  bumpDocumentSequenceFromExisting,
} from '@/features/sales/utils/documentNumbering';

const selectClass =
  'block w-full rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs text-text-body focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';
const qField =
  'w-full rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs text-text-body outline-none transition-[border,box-shadow] focus:border-primary/50 focus:shadow-[0_0_0_3px_rgba(0,102,204,0.12)] disabled:opacity-60';
const qLabel = 'text-[10px] font-bold uppercase tracking-[0.06em] text-text-muted';
const qCard = 'overflow-hidden rounded-xl border border-border bg-white shadow-sm';
const qCardHead = 'flex items-center justify-between border-b border-border bg-slate-50/70 px-4 py-2.5';
const qCardHeadTitle = 'text-[10px] font-bold uppercase tracking-[0.09em] text-text-muted';

export const SALES_QUOTE_TO_ORDER_KEY = 'sales-quote-to-order';

export type PersistedSalesDraft = {
  v: 1 | 2;
  branch_id?: string;
  exchange_rate_to_try?: string;
  exchange_note?: string;
  quote_valid_until?: string;
  source_quote_no?: string;
  partner_id: string;
  order_date: string;
  due_date: string;
  currency: string;
  document_no: string;
  reference_no: string;
  warehouse_id: string;
  delivery_policy: 'REQUIRED' | 'NOT_USED';
  header_discount_type: 'none' | 'percent' | 'amount';
  header_discount_value: string;
  special_case_code?: string;
  special_case_note?: string;
  notes: string;
  lines: Array<{
    material_id: string;
    unit_of_measure_id: string;
    quantity: string;
    unit_price: string;
    line_discount_percent: string;
    line_discount_amount: string;
    vat_rate: string;
  }>;
};

const CURRENCY_OPTIONS = ['TRY', 'USD', 'EUR', 'GBP'] as const;

export type LineDraft = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  line_discount_percent: string;
  line_discount_amount: string;
  vat_rate: string;
};

function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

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

type Props = {
  mode: 'order' | 'quote';
  canPersistOrder: boolean;
  loadingRefs: boolean;
  partners: PartnerResponse[];
  materials: MaterialResponse[];
  units: UnitOfMeasureResponse[];
  warehouses: WarehouseResponse[];
  branches?: AccountingBranch[];
  onSubmitOrder: (payload: SalesOrderCreatePayload) => Promise<void>;
  submitting: boolean;
  formError: string;
  success: string;
  onClearMessages: () => void;
  onValidationError: (message: string) => void;
  /** Tekliften gelen taslak (bir kez uygulanır) */
  bootstrapDraft?: PersistedSalesDraft | null;
  onBootstrapConsumed?: () => void;
};

export function SalesOrderDraftForm({
  mode,
  canPersistOrder,
  loadingRefs,
  partners,
  materials,
  units,
  warehouses,
  branches = [],
  onSubmitOrder,
  submitting,
  formError,
  success,
  onClearMessages,
  onValidationError,
  bootstrapDraft,
  onBootstrapConsumed,
}: Props) {
  const router = useRouter();
  const customers = useMemo(() => partners.filter((p) => p.roles?.is_customer), [partners]);

  const [partnerId, setPartnerId] = useState('');
  const [orderDate, setOrderDate] = useState(todayIsoDate);
  const [dueDate, setDueDate] = useState('');
  const [currency, setCurrency] = useState('TRY');
  const [documentNo, setDocumentNo] = useState('');
  const [referenceNo, setReferenceNo] = useState('');
  const [branchId, setBranchId] = useState('');
  const [warehouseId, setWarehouseId] = useState('');
  const [deliveryPolicy, setDeliveryPolicy] = useState<'REQUIRED' | 'NOT_USED'>('REQUIRED');
  const [headerDiscountType, setHeaderDiscountType] = useState<'none' | 'percent' | 'amount'>('none');
  const [headerDiscountValue, setHeaderDiscountValue] = useState('');
  const [specialCaseCode, setSpecialCaseCode] = useState('NONE');
  const [specialCaseNote, setSpecialCaseNote] = useState('');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);
  const partnerSelectRef = useRef<HTMLSelectElement | null>(null);
  const branchSelectRef = useRef<HTMLSelectElement | null>(null);
  const warehouseSelectRef = useRef<HTMLSelectElement | null>(null);
  const dueDateInputRef = useRef<HTMLInputElement | null>(null);

  const applyDraft = useCallback((d: PersistedSalesDraft) => {
    setPartnerId(d.partner_id);
    setOrderDate(d.order_date || todayIsoDate());
    setDueDate(d.due_date ?? '');
    setCurrency(d.currency || 'TRY');
    if (d.document_no?.trim()) {
      setDocumentNo(d.document_no);
      bumpDocumentSequenceFromExisting('order', d.document_no);
    } else {
      setDocumentNo('');
    }
    setReferenceNo(d.reference_no?.trim() || d.source_quote_no || '');
    setBranchId(d.v === 2 && d.branch_id ? d.branch_id : '');
    setWarehouseId(d.warehouse_id ?? '');
    setDeliveryPolicy(d.delivery_policy);
    setHeaderDiscountType(d.header_discount_type);
    setHeaderDiscountValue(d.header_discount_value ?? '');
    setSpecialCaseCode(d.special_case_code ?? 'NONE');
    setSpecialCaseNote(d.special_case_note ?? '');
    setNotes(d.notes ?? '');
    setLines(
      d.lines.length
        ? d.lines.map((l) => ({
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
  }, []);

  useEffect(() => {
    if (!bootstrapDraft) return;
    applyDraft(bootstrapDraft);
    onBootstrapConsumed?.();
  }, [bootstrapDraft, applyDraft, onBootstrapConsumed]);

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);

  const warehousesFiltered = useMemo(() => {
    if (!branchId.trim()) return warehouses;
    return warehouses.filter((w) => w.branch_id === branchId);
  }, [warehouses, branchId]);

  const addLine = () => {
    setLines((prev) => [...prev, emptyLine()]);
  };

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((l) => l.key !== key)));
  };

  const updateLine = (key: string, patch: Partial<LineDraft>) => {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.material_id != null && patch.material_id !== l.material_id) {
          const mat = materialById.get(patch.material_id);
          if (mat) {
            const u =
              mat.sales_unit_of_measure_id?.trim() ||
              mat.base_unit_of_measure_id;
            next.unit_of_measure_id = u;
            const sp = parseFloat(mat.sales_price);
            if (Number.isFinite(sp)) {
              next.unit_price = String(sp);
            } else {
              next.unit_price = '';
            }
            const vr = mat.sales_vat_rate ?? mat.vat_rate;
            const v = parseFloat(vr);
            next.vat_rate = Number.isFinite(v) ? String(v) : '';
          }
        }
        return next;
      }),
    );
  };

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

  const persistDraft = (): PersistedSalesDraft => ({
    v: 1,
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
    special_case_code: specialCaseCode,
    special_case_note: specialCaseNote,
    notes,
    lines: lines.map((l) => ({
      material_id: l.material_id,
      unit_of_measure_id: l.unit_of_measure_id,
      quantity: l.quantity,
      unit_price: l.unit_price,
      line_discount_percent: l.line_discount_percent,
      line_discount_amount: l.line_discount_amount,
      vat_rate: l.vat_rate,
    })),
  });

  const pushToOrderScreen = () => {
    try {
      sessionStorage.setItem(SALES_QUOTE_TO_ORDER_KEY, JSON.stringify(persistDraft()));
    } catch {
      /* ignore */
    }
    router.push('/dashboard/sales/siparis?import=1');
  };

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    onClearMessages();
    if (!canPersistOrder) {
      onValidationError('Bu işlem için sipariş oluşturma yetkisi gerekir.');
      return;
    }
    if (!partnerId) {
      onValidationError('Müşteri seçimi zorunludur.');
      partnerSelectRef.current?.focus();
      return;
    }
    if (branches.length > 0 && !branchId.trim()) {
      onValidationError('Şube seçimi zorunludur.');
      branchSelectRef.current?.focus();
      return;
    }
    if (!warehouseId.trim()) {
      onValidationError('Sevkiyat deposu seçimi zorunludur.');
      warehouseSelectRef.current?.focus();
      return;
    }
    if (!dueDate.trim()) {
      onValidationError('Termin tarihi zorunludur.');
      dueDateInputRef.current?.focus();
      return;
    }
    const payloadLines: SalesOrderLineInput[] = lines
      .filter((l) => l.material_id && l.unit_of_measure_id)
      .map((l) => {
        const mat = materialById.get(l.material_id);
        const up = l.unit_price.trim();
        const vatRaw = l.vat_rate.trim();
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
        };
      });
    if (!payloadLines.length) {
      onValidationError('En az bir geçerli satır girin.');
      return;
    }
    for (const pl of payloadLines) {
      if (!Number.isFinite(pl.quantity) || pl.quantity <= 0) {
        onValidationError('Miktarlar pozitif olmalıdır.');
        return;
      }
    }
    const hdv = headerDiscountValue.trim();
    const currentNo = documentNo.trim();
    const resolvedDocumentNo = /^2\d{7}$/.test(currentNo) ? currentNo : reserveNextOrderNumber();
    if (currentNo !== resolvedDocumentNo) {
      setDocumentNo(resolvedDocumentNo);
    }
    bumpDocumentSequenceFromExisting('order', resolvedDocumentNo);
    await onSubmitOrder({
      partner_id: partnerId,
      order_date: orderDate,
      due_date: dueDate.trim() ? dueDate : null,
      currency_code: currency,
      document_no: resolvedDocumentNo,
      reference_no: referenceNo.trim() || null,
      delivery_note_policy: deliveryPolicy,
      warehouse_id: warehouseId.trim() ? warehouseId : null,
      header_discount_type: headerDiscountType,
      header_discount_value: hdv === '' ? null : Number(hdv.replace(',', '.')),
      notes: [
        notes.trim(),
        specialCaseCode !== 'NONE' ? `Özel durum: ${specialCaseCode}` : '',
        specialCaseNote.trim() ? `Özel durum notu: ${specialCaseNote.trim()}` : '',
      ]
        .filter(Boolean)
        .join('\n')
        .trim() || null,
      lines: payloadLines,
    });
  };

  const title = mode === 'quote' ? 'Teklif' : 'Sipariş';
  const subtitle =
    mode === 'quote'
      ? 'Teklif kalemleri sipariş ile aynı mantıkta hesaplanır. Siparişe aktardığınızda ERP taslak sipariş oluşturulur.'
      : 'Sipariş bilgilerini teklif ekranı ile aynı akışta yönetin. Birim fiyatlar KDV hariçtir; varsayılan malzeme kartından gelir.';

  return (
    <form className="flex min-h-0 flex-1 flex-col gap-5 text-[13px] leading-normal text-text-body" onSubmit={onSubmit}>
      {formError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{formError}</div>
      ) : null}
      {success ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{success}</div>
      ) : null}

      <div className={qCard}>
        <div className={qCardHead}>
          <span className={qCardHeadTitle}>Müşteri &amp; sipariş bilgileri</span>
          <span className="text-[11px] text-text-muted">{title}</span>
        </div>
        <div className="space-y-4 p-4">
          <p className="text-sm text-text-body">{subtitle}</p>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div>
          <label className={qLabel}>Müşteri *</label>
          <select
            ref={partnerSelectRef}
            className={`${qField} mt-1 h-9`}
            value={partnerId}
            onChange={(e) => setPartnerId(e.target.value)}
            disabled={loadingRefs || (mode === 'order' && !canPersistOrder)}
          >
            <option value="">Seçin</option>
            {customers.map((p) => (
              <option key={p.id} value={p.id}>
                {p.code} — {p.legal_name || p.search_name || p.id}
              </option>
            ))}
          </select>
        </div>
        {branches.length > 0 ? (
          <div>
            <label className={qLabel}>Şube *</label>
            <select
              ref={branchSelectRef}
              className={`${qField} mt-1 h-9`}
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setWarehouseId('');
              }}
              disabled={loadingRefs || (mode === 'order' && !canPersistOrder)}
            >
              <option value="">Seçin</option>
              {branches
                .filter((b) => b.is_active)
                .map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.code} — {b.name}
                  </option>
                ))}
            </select>
          </div>
        ) : null}
        <div>
          <label className={qLabel}>Sevkiyat deposu *</label>
          <select
            ref={warehouseSelectRef}
            className={`${qField} mt-1 h-9`}
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            disabled={loadingRefs || (mode === 'order' && !canPersistOrder)}
          >
            <option value="">Seçin</option>
            {warehousesFiltered.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={qLabel}>Sipariş tarihi</label>
          <input
            className={`${qField} mt-1 h-9`}
            type="date"
            value={orderDate}
            onChange={(e) => setOrderDate(e.target.value)}
            disabled={mode === 'order' && !canPersistOrder}
          />
        </div>
        <div>
          <label className={qLabel}>Termin tarihi *</label>
          <input
            ref={dueDateInputRef}
            className={`${qField} mt-1 h-9`}
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            disabled={mode === 'order' && !canPersistOrder}
          />
        </div>
        <div>
          <label className={qLabel}>Para birimi</label>
          <select
            className={`${qField} mt-1 h-9`}
            value={currency}
            onChange={(e) => setCurrency(e.target.value)}
            disabled={mode === 'order' && !canPersistOrder}
          >
            {CURRENCY_OPTIONS.map((cur) => (
              <option key={cur} value={cur}>
                {cur}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={qLabel}>Belge no</label>
          <input
            className={`${qField} mt-1 h-9`}
            value={documentNo}
            disabled
            readOnly
            placeholder="Kaydetmede otomatik atanır"
          />
          <p className="mt-1 text-[11px] text-text-muted">
            İç takip numarasıdır (sipariş: <code>2xxxxxxx</code>). Kaydetmede üretilir; evrak ve süreç bu no ile izlenir.
          </p>
        </div>
        <div>
          <label className={qLabel}>Referans / sipariş no (müşteri)</label>
          <input
            className={`${qField} mt-1 h-9`}
            value={referenceNo}
            onChange={(e) => setReferenceNo(e.target.value)}
            disabled={mode === 'order' && !canPersistOrder}
          />
        </div>
        <div className="sm:col-span-2">
          <label className={qLabel}>Bu siparişte irsaliye kullanılacak mı?</label>
          <select
            className={`${qField} mt-1 h-9`}
            value={deliveryPolicy}
            onChange={(e) => setDeliveryPolicy(e.target.value as 'REQUIRED' | 'NOT_USED')}
            disabled={mode === 'order' && !canPersistOrder}
          >
            <option value="REQUIRED">Evet — stok çıkışı teslimatta (601)</option>
            <option value="NOT_USED">Hayır — stok çıkışı faturada (601)</option>
          </select>
        </div>
        <div>
          <label className={qLabel}>Başlık iskontosu</label>
          <select
            className={`${qField} mt-1 h-9`}
            value={headerDiscountType}
            onChange={(e) => {
              setHeaderDiscountType(e.target.value as 'none' | 'percent' | 'amount');
              setHeaderDiscountValue('');
            }}
            disabled={mode === 'order' && !canPersistOrder}
          >
            <option value="none">Yok</option>
            <option value="percent">Yüzde (%)</option>
            <option value="amount">Tutar ({currency})</option>
          </select>
        </div>
        <div>
          <label className={qLabel}>Başlık iskonto değeri</label>
          <input
            className={`${qField} mt-1 h-9`}
            value={headerDiscountValue}
            onChange={(e) => setHeaderDiscountValue(e.target.value)}
            disabled={mode === 'order' && !canPersistOrder}
            placeholder={headerDiscountType === 'percent' ? 'Örn. 5' : 'Örn. 100'}
          />
        </div>
        <div className="sm:col-span-2">
          <label className={qLabel}>Özel durum</label>
          <div className="mt-1 grid gap-2 sm:grid-cols-2">
            <select
              className={`${qField} h-9`}
              value={specialCaseCode}
              onChange={(e) => setSpecialCaseCode(e.target.value)}
              disabled={mode === 'order' && !canPersistOrder}
            >
              <option value="NONE">Yok</option>
              <option value="URGENT">Acil</option>
              <option value="SAMPLE">Numune</option>
              <option value="PROMOTION">Kampanya</option>
              <option value="RETURN_RELATED">İade bağlantılı</option>
            </select>
            <input
              value={specialCaseNote}
              onChange={(e) => setSpecialCaseNote(e.target.value)}
              placeholder="Özel durum notu"
              disabled={mode === 'order' && !canPersistOrder}
            />
          </div>
        </div>
        <div className="sm:col-span-2">
          <label className={qLabel}>Notlar</label>
          <input className={`${qField} mt-1 h-9`} value={notes} onChange={(e) => setNotes(e.target.value)} disabled={mode === 'order' && !canPersistOrder} />
        </div>
          </div>
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-text-heading">Kalemler</span>
          <p className="text-xs text-text-muted">
            Malzeme seçildiğinde satış fiyatı ve KDV oranı karttan gelir. Gösterim: tutarlar KDV hariç / KDV satırı ayrı.
          </p>
          <Button type="button" variant="secondary" size="sm" onClick={addLine} disabled={mode === 'order' && !canPersistOrder}>
            <Plus className="mr-1 h-4 w-4" />
            Satır
          </Button>
        </div>

        <div className="overflow-x-auto rounded-xl border border-border bg-white shadow-sm">
          <table className="min-w-[1100px] w-full text-left text-xs">
            <thead className="border-b border-border bg-slate-50/70 text-text-muted">
              <tr>
                <th className="px-2 py-2 font-medium">Malzeme</th>
                <th className="px-2 py-2 font-medium">Tip</th>
                <th className="px-2 py-2 font-medium">Birim</th>
                <th className="px-2 py-2 font-medium">Miktar</th>
                <th className="px-2 py-2 font-medium">Birim (KDV hariç)</th>
                <th className="px-2 py-2 font-medium">Birim (KDV dahil)</th>
                <th className="px-2 py-2 font-medium">KDV %</th>
                <th className="px-2 py-2 font-medium">İsk. %</th>
                <th className="px-2 py-2 font-medium">İsk. tutar</th>
                <th className="px-2 py-2 font-medium">Satır net (hariç)</th>
                <th className="px-2 py-2 font-medium">KDV</th>
                <th className="px-2 py-2 font-medium">Vergi dahil</th>
                <th className="px-2 py-2 w-10" />
              </tr>
            </thead>
            <tbody>
              {lines.map((line) => {
                const mat = line.material_id ? materialById.get(line.material_id) : undefined;
                const qty = parseNum(line.quantity) ?? 0;
                let unitEx = parseNum(line.unit_price);
                if (unitEx == null && mat) {
                  const sp = parseFloat(mat.sales_price);
                  unitEx = Number.isFinite(sp) ? sp : null;
                }
                unitEx = unitEx ?? 0;
                let vatP = parseNum(line.vat_rate);
                if (vatP == null && mat) {
                  const v = parseFloat(mat.sales_vat_rate ?? mat.vat_rate);
                  vatP = Number.isFinite(v) ? v : 0;
                }
                vatP = vatP ?? 0;
                const grossEx = lineGrossExVat(qty, unitEx);
                const netAfterDisc = applyLineDiscounts(grossEx, parseNum(line.line_discount_percent), parseNum(line.line_discount_amount));
                const vatAmt = lineVatAmount(netAfterDisc, vatP);
                const inc = netAfterDisc + vatAmt;
                const unitInc = unitEx * (1 + vatP / 100);
                return (
                  <tr key={line.key} className="border-t border-border/70 align-top bg-white hover:bg-slate-50/40">
                    <td className="px-2 py-2">
                      <select
                        className={`${selectClass} !h-10 text-xs`}
                        value={line.material_id}
                        onChange={(e) => updateLine(line.key, { material_id: e.target.value })}
                        disabled={loadingRefs || (mode === 'order' && !canPersistOrder)}
                      >
                        <option value="">Seçin</option>
                        {materials.map((m) => (
                          <option key={m.id} value={m.id}>
                            {m.material_number} — {m.name}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2 text-text-body whitespace-nowrap">{mat?.material_type ?? '—'}</td>
                    <td className="px-2 py-2">
                      <select
                        className={`${selectClass} !h-10 text-xs`}
                        value={line.unit_of_measure_id}
                        onChange={(e) => updateLine(line.key, { unit_of_measure_id: e.target.value })}
                        disabled={mode === 'order' && !canPersistOrder}
                      >
                        <option value="">—</option>
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.code}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-2 py-2">
                      <input
                        className={`${qField} h-9 text-right tabular-nums`}
                        value={line.quantity}
                        onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                        disabled={mode === 'order' && !canPersistOrder}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        className={`${qField} h-9 text-right tabular-nums`}
                        value={line.unit_price}
                        onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                        placeholder={mat ? String(parseFloat(mat.sales_price) || '') : ''}
                        disabled={mode === 'order' && !canPersistOrder}
                      />
                    </td>
                    <td className="px-2 py-2 text-text-body tabular-nums">{formatMoneyTr(unitInc, currency)}</td>
                    <td className="px-2 py-2">
                      <input
                        className={`${qField} h-9 text-center tabular-nums`}
                        value={line.vat_rate}
                        onChange={(e) => updateLine(line.key, { vat_rate: e.target.value })}
                        disabled={mode === 'order' && !canPersistOrder}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        className={`${qField} h-9 text-center tabular-nums`}
                        value={line.line_discount_percent}
                        onChange={(e) => updateLine(line.key, { line_discount_percent: e.target.value })}
                        disabled={mode === 'order' && !canPersistOrder}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <input
                        className={`${qField} h-9 text-right tabular-nums`}
                        value={line.line_discount_amount}
                        onChange={(e) => updateLine(line.key, { line_discount_amount: e.target.value })}
                        disabled={mode === 'order' && !canPersistOrder}
                      />
                    </td>
                    <td className="px-2 py-2 text-text-body tabular-nums">{formatMoneyTr(netAfterDisc, currency)}</td>
                    <td className="px-2 py-2 text-text-body tabular-nums">{formatMoneyTr(vatAmt, currency)}</td>
                    <td className="px-2 py-2 text-text-body tabular-nums font-medium">{formatMoneyTr(inc, currency)}</td>
                    <td className="px-2 py-2">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-red-600"
                        onClick={() => removeLine(line.key)}
                        disabled={(mode === 'order' && !canPersistOrder) || lines.length <= 1}
                        aria-label="Satırı sil"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="sticky bottom-0 z-10 -mx-2 mt-auto rounded-xl border border-border bg-white/95 px-4 py-3 shadow-[0_-8px_32px_rgba(15,23,42,0.08)] backdrop-blur-sm sm:-mx-0">
        <div className="flex flex-col gap-2 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
          <div className="grid grid-cols-2 gap-x-6 gap-y-1 text-xs sm:grid-cols-3">
            <span className="text-text-muted">Ara toplam (KDV hariç)</span>
            <span className="font-medium text-text-heading tabular-nums">{formatMoneyTr(totalsInput.subtotalEx, currency)}</span>
            <span className="text-text-muted">Satır iskontoları</span>
            <span className="tabular-nums text-text-body">−{formatMoneyTr(totalsInput.lineLevelDiscountEx, currency)}</span>
            <span className="text-text-muted">Başlık iskontosu</span>
            <span className="tabular-nums text-text-body">−{formatMoneyTr(totalsInput.headerDiscountEx, currency)}</span>
            <span className="text-text-muted">Net (KDV hariç)</span>
            <span className="font-medium tabular-nums text-text-heading">{formatMoneyTr(totalsInput.netExAfterHeader, currency)}</span>
            <span className="text-text-muted">KDV toplamı</span>
            <span className="tabular-nums text-text-body">{formatMoneyTr(totalsInput.vatTotal, currency)}</span>
            <span className="text-text-muted font-semibold text-text-heading">Genel toplam</span>
            <span className="text-base font-bold tabular-nums text-primary">{formatMoneyTr(totalsInput.grandIncVat, currency)}</span>
          </div>
          <div className="flex flex-wrap gap-2 pt-2 sm:pt-0">
            {mode === 'quote' ? (
              <>
                <Button type="button" variant="secondary" onClick={pushToOrderScreen}>
                  Sipariş ekranına aktar
                </Button>
                {canPersistOrder ? (
                  <Button type="submit" disabled={submitting}>
                    {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Doğrudan sipariş kaydet'}
                  </Button>
                ) : null}
              </>
            ) : (
              <Button type="submit" disabled={submitting || !canPersistOrder}>
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Siparişi kaydet'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
