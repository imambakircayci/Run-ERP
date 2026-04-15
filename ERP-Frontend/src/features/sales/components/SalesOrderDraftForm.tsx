'use client';

import { useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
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

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-neutral-200/90 bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

export const SALES_QUOTE_TO_ORDER_KEY = 'sales-quote-to-order';

export type PersistedSalesDraft = {
  v: 1 | 2;
  branch_id?: string;
  exchange_rate_to_try?: string;
  exchange_note?: string;
  quote_valid_until?: string;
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
  const t = s.trim().replace(',', '.');
  if (t === '') return null;
  const n = Number(t);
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
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([emptyLine()]);

  const applyDraft = useCallback((d: PersistedSalesDraft) => {
    setPartnerId(d.partner_id);
    setOrderDate(d.order_date || todayIsoDate());
    setDueDate(d.due_date ?? '');
    setCurrency(d.currency || 'TRY');
    setDocumentNo(d.document_no ?? '');
    setReferenceNo(d.reference_no ?? '');
    setBranchId(d.v === 2 && d.branch_id ? d.branch_id : '');
    setWarehouseId(d.warehouse_id ?? '');
    setDeliveryPolicy(d.delivery_policy);
    setHeaderDiscountType(d.header_discount_type);
    setHeaderDiscountValue(d.header_discount_value ?? '');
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
          quantity: Number(l.quantity),
          unit_price: up === '' ? null : Number(up.replace(',', '.')),
          line_discount_percent: pDisc === '' ? null : Number(pDisc.replace(',', '.')),
          line_discount_amount: aDisc === '' ? null : Number(aDisc.replace(',', '.')),
          vat_rate: vatRaw === '' ? null : Number(vatRaw.replace(',', '.')),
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
    await onSubmitOrder({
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
      notes: notes.trim() || null,
      lines: payloadLines,
    });
  };

  const title = mode === 'quote' ? 'Teklif taslağı' : 'Yeni taslak';
  const subtitle =
    mode === 'quote'
      ? 'Teklif kalemleri sipariş ile aynı mantıkta hesaplanır. Siparişe aktardığınızda ERP taslak sipariş oluşturulur.'
      : 'Onayladığınızda stok rezervasyonu yapılır. Birim fiyatlar KDV hariçtir; malzeme kartından varsayılan gelir.';

  return (
    <form className="flex min-h-0 flex-1 flex-col gap-5" onSubmit={onSubmit}>
      {formError ? (
        <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800">{formError}</div>
      ) : null}
      {success ? (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">{success}</div>
      ) : null}

      <div>
        <h2 className="text-lg font-semibold text-text-heading">{title}</h2>
        <p className="mt-1 text-sm text-text-body">{subtitle}</p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        <div>
          <label className="block text-sm font-semibold text-slate-800">Müşteri</label>
          <select
            className={`${selectClass} mt-1`}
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
            <label className="block text-sm font-semibold text-slate-800">Şube</label>
            <select
              className={`${selectClass} mt-1`}
              value={branchId}
              onChange={(e) => {
                setBranchId(e.target.value);
                setWarehouseId('');
              }}
              disabled={loadingRefs || (mode === 'order' && !canPersistOrder)}
            >
              <option value="">Tümü</option>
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
          <label className="block text-sm font-semibold text-slate-800">Sevkiyat deposu</label>
          <select
            className={`${selectClass} mt-1`}
            value={warehouseId}
            onChange={(e) => setWarehouseId(e.target.value)}
            disabled={loadingRefs || (mode === 'order' && !canPersistOrder)}
          >
            <option value="">Varsayılan depo (otomatik)</option>
            {warehousesFiltered.map((w) => (
              <option key={w.id} value={w.id}>
                {w.code} — {w.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-sm font-semibold text-slate-800">Sipariş tarihi</label>
          <Input
            className="mt-1"
            type="date"
            value={orderDate}
            onChange={(e) => setOrderDate(e.target.value)}
            disabled={mode === 'order' && !canPersistOrder}
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-slate-800">Termin tarihi</label>
          <Input
            className="mt-1"
            type="date"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
            disabled={mode === 'order' && !canPersistOrder}
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-slate-800">Para birimi</label>
          <Input
            className="mt-1 uppercase"
            value={currency}
            onChange={(e) => setCurrency(e.target.value.slice(0, 3).toUpperCase())}
            disabled={mode === 'order' && !canPersistOrder}
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-slate-800">Belge no</label>
          <Input
            className="mt-1"
            value={documentNo}
            onChange={(e) => setDocumentNo(e.target.value)}
            disabled={mode === 'order' && !canPersistOrder}
          />
        </div>
        <div>
          <label className="block text-sm font-semibold text-slate-800">Referans / sipariş no (müşteri)</label>
          <Input
            className="mt-1"
            value={referenceNo}
            onChange={(e) => setReferenceNo(e.target.value)}
            disabled={mode === 'order' && !canPersistOrder}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-sm font-semibold text-slate-800">Bu siparişte irsaliye kullanılacak mı?</label>
          <select
            className={`${selectClass} mt-1`}
            value={deliveryPolicy}
            onChange={(e) => setDeliveryPolicy(e.target.value as 'REQUIRED' | 'NOT_USED')}
            disabled={mode === 'order' && !canPersistOrder}
          >
            <option value="REQUIRED">Evet — stok çıkışı teslimatta (601)</option>
            <option value="NOT_USED">Hayır — stok çıkışı faturada (601)</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-semibold text-slate-800">Başlık iskontosu</label>
          <select
            className={`${selectClass} mt-1`}
            value={headerDiscountType}
            onChange={(e) => setHeaderDiscountType(e.target.value as 'none' | 'percent' | 'amount')}
            disabled={mode === 'order' && !canPersistOrder}
          >
            <option value="none">Yok</option>
            <option value="percent">Yüzde (%)</option>
            <option value="amount">Tutar ({currency})</option>
          </select>
        </div>
        <div>
          <label className="block text-sm font-semibold text-slate-800">Başlık iskonto değeri</label>
          <Input
            className="mt-1"
            value={headerDiscountValue}
            onChange={(e) => setHeaderDiscountValue(e.target.value)}
            disabled={mode === 'order' && !canPersistOrder}
            placeholder={headerDiscountType === 'percent' ? 'Örn. 5' : 'Örn. 100'}
          />
        </div>
        <div className="sm:col-span-2">
          <label className="block text-sm font-semibold text-slate-800">Notlar</label>
          <Input className="mt-1" value={notes} onChange={(e) => setNotes(e.target.value)} disabled={mode === 'order' && !canPersistOrder} />
        </div>
      </div>

      <div className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-sm font-semibold text-slate-800">Kalemler</span>
          <p className="text-xs text-text-muted">
            Malzeme seçildiğinde satış fiyatı ve KDV oranı karttan gelir. Gösterim: tutarlar KDV hariç / KDV satırı ayrı.
          </p>
          <Button type="button" variant="secondary" size="sm" onClick={addLine} disabled={mode === 'order' && !canPersistOrder}>
            <Plus className="mr-1 h-4 w-4" />
            Satır
          </Button>
        </div>

        <div className="overflow-x-auto rounded-xl border border-neutral-200/90 bg-white">
          <table className="min-w-[1100px] w-full text-left text-xs">
            <thead className="border-b border-neutral-200/80 bg-white text-neutral-500">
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
                  <tr key={line.key} className="border-t border-neutral-200/80 align-top bg-white hover:bg-neutral-50/40">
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
                      <Input
                        className="h-10 text-xs"
                        value={line.quantity}
                        onChange={(e) => updateLine(line.key, { quantity: e.target.value })}
                        disabled={mode === 'order' && !canPersistOrder}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        className="h-10 text-xs"
                        value={line.unit_price}
                        onChange={(e) => updateLine(line.key, { unit_price: e.target.value })}
                        placeholder={mat ? String(parseFloat(mat.sales_price) || '') : ''}
                        disabled={mode === 'order' && !canPersistOrder}
                      />
                    </td>
                    <td className="px-2 py-2 text-text-body tabular-nums">{formatMoneyTr(unitInc, currency)}</td>
                    <td className="px-2 py-2">
                      <Input
                        className="h-10 text-xs"
                        value={line.vat_rate}
                        onChange={(e) => updateLine(line.key, { vat_rate: e.target.value })}
                        disabled={mode === 'order' && !canPersistOrder}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        className="h-10 text-xs"
                        value={line.line_discount_percent}
                        onChange={(e) => updateLine(line.key, { line_discount_percent: e.target.value })}
                        disabled={mode === 'order' && !canPersistOrder}
                      />
                    </td>
                    <td className="px-2 py-2">
                      <Input
                        className="h-10 text-xs"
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

      <div className="sticky bottom-0 z-10 -mx-2 mt-auto rounded-xl border border-neutral-200/90 bg-white px-4 py-3 shadow-[0_-8px_32px_rgba(0,0,0,0.06)] backdrop-blur-sm sm:-mx-0">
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
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Taslak kaydet'}
              </Button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
