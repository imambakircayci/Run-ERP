'use client';

/**
 * KDV Raporu — sap-2 / screens-finans.jsx (KdvRaporuScreen) mockup'ından sıfırdan uyarlanmıştır.
 *
 * Yapı:
 *   - Page banner (dönem / beyan son günü + Excel / Beyanname taslağı)
 *   - Dönem seçici (serbest ay seçimi + 3/6/12 dönemlik pencere, otomatik zincirlenen devreden KDV)
 *   - 4 KPI: Hesaplanan / İndirilecek / Devreden (elle düzeltilebilir) / Net sonuç
 *   - Aylara göre KDV durumu kartları
 *   - Oran bazlı kırılım (%20 / %10 / %1)
 *   - Kaynak dağılımı (hangi modülden ne kadar KDV geldiği)
 *   - Sekmeler: Özet · Satış faturaları · Alış faturaları
 *   - Beyanname taslağı modalı (GİB KDV-1 satır yapısına gayriresmi yaklaşım)
 *
 * Backend (istemci agregasyonu) — KDV üreten tüm kayıt kaynakları:
 *   - GET /api/v1/sales/invoices?status=POSTED (+ detay satırları) → satış faturası & iade (CREDIT_NOTE)
 *   - GET /api/v1/purchase-receipts?status=posted → SAF (alış faturası) + SAFI (alış iade)
 *   - GET /api/v1/voucher-entries?status=APPROVED → SAF'sız PI/PRI fişleri + KDV'li cari fişler
 *   - GET /api/v1/partners
 *
 * Çift sayım kuralı: satış/satınalma faturasından otomatik türeyen cari fişler
 * (AUTO_* işaretli veya `linked_purchase_receipt_id` dolu) kaynak belgeden sayılır, fişten sayılmaz.
 */

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Download,
  FileText,
  MinusCircle,
  Receipt,
  RotateCw,
  Search,
  TrendingUp,
  X,
} from 'lucide-react';
import {
  getSalesInvoice,
  listSalesInvoices,
  type SalesInvoiceHeaderResponse,
  type SalesInvoiceListItem,
} from '@/features/sales/services/salesApi';
import {
  listPurchaseReceipts,
  type PurchaseReceiptHeaderResponse,
} from '@/features/procurement/services/procurementApi';
import {
  listVoucherEntries,
  type VoucherEntryResponse,
} from '@/features/finance/services/voucherEntryApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import {
  applyLineDiscounts,
  lineGrossExVat,
  lineOtvAmount,
  lineVatAmount,
  parseSalesDecimal,
} from '@/features/sales/utils/salesTotals';
import type { PartnerResponse } from '@/types';

/* ------------------------- helpers ------------------------- */

function fmtMoney(value: number): string {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: 'TRY',
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${Math.round(value)} ₺`;
  }
}

function fmtMoneyExact(value: number): string {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency: 'TRY',
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ₺`;
  }
}

function partnerLabel(p: PartnerResponse | undefined): string {
  if (!p) return '—';
  if (p.legal_name?.trim()) return p.legal_name;
  const full = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return full || p.search_name || p.code || '—';
}

function monthKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function monthLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const d = new Date(y, m - 1, 1);
  const name = d.toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });
  return name.charAt(0).toUpperCase() + name.slice(1);
}

/** Aylık KDV beyannamesi: izleyen ayın 26'sı (takvim yaklaşımı). */
function beyanSonLabel(ym: string): string {
  const [y, m] = ym.split('-').map(Number);
  const next = new Date(y, m, 26); // m zaten 1-based → Date ay 0-based'te sonraki ay
  return next.toLocaleDateString('tr-TR', { day: 'numeric', month: 'long', year: 'numeric' });
}

function periodBounds(ym: string): { from: string; to: string } {
  const [y, m] = ym.split('-').map(Number);
  const from = `${ym}-01`;
  const last = new Date(y, m, 0).getDate();
  const to = `${ym}-${String(last).padStart(2, '0')}`;
  return { from, to };
}

/** Seçili dönem (anchor) penceresi kapatır; `count` dönem geriye doğru zincirlenir. */
function buildPeriodIds(anchorYm: string, count: number): string[] {
  const [y, m] = anchorYm.split('-').map(Number);
  const out: string[] = [];
  for (let i = count - 1; i >= 0; i--) {
    out.push(monthKey(new Date(y, m - 1 - i, 1)));
  }
  return out;
}

function shiftYm(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number);
  return monthKey(new Date(y, m - 1 + delta, 1));
}

/**
 * Matrahlar gösterim için %20/%10/%1 dilimlerinde toplanır, ancak KDV dilimin
 * nominal oranıyla değil satırın **kendi** oranıyla hesaplanır — aksi halde
 * %18'lik bir satır %20'den, %8'lik bir satır %10'dan vergilendirilirdi.
 */
type RateBucket = {
  base20: number;
  base10: number;
  base1: number;
  vat20: number;
  vat10: number;
  vat1: number;
};

function emptyBucket(): RateBucket {
  return { base20: 0, base10: 0, base1: 0, vat20: 0, vat10: 0, vat1: 0 };
}

function addToBucket(b: RateBucket, rate: number, base: number, sign: number): void {
  const amt = base * sign;
  const vat = amt * (rate / 100);
  if (rate >= 15) {
    b.base20 += amt;
    b.vat20 += vat;
  } else if (rate >= 5) {
    b.base10 += amt;
    b.vat10 += vat;
  } else if (rate > 0) {
    b.base1 += amt;
    b.vat1 += vat;
  }
}

function vatFromBucket(b: RateBucket) {
  return { r20: b.vat20, r10: b.vat10, r1: b.vat1 };
}

function scaleBucket(b: RateBucket, factor: number): RateBucket {
  return {
    base20: b.base20 * factor,
    base10: b.base10 * factor,
    base1: b.base1 * factor,
    vat20: b.vat20 * factor,
    vat10: b.vat10 * factor,
    vat1: b.vat1 * factor,
  };
}

/** KDV'li kayıt üreten kaynaklar — rapor bu listeden beslenir. */
type SourceId =
  | 'sales_invoice'
  | 'sales_credit_note'
  | 'purchase_invoice'
  | 'purchase_return'
  | 'voucher_pi'
  | 'voucher_pri'
  | 'voucher_partner_debit'
  | 'voucher_partner_credit';

const SOURCE_LABEL: Record<SourceId, string> = {
  sales_invoice: 'Satış faturası',
  sales_credit_note: 'Satış iade faturası',
  purchase_invoice: 'Alış faturası (SAF)',
  purchase_return: 'Alış iade faturası (SAFI)',
  voucher_pi: 'Satınalma fatura fişi (PI)',
  voucher_pri: 'Satınalma iade fişi (PRI)',
  voucher_partner_debit: 'KDV’li cari borç fişi',
  voucher_partner_credit: 'KDV’li cari alacak fişi',
};

const SALES_SOURCES: SourceId[] = ['sales_invoice', 'sales_credit_note', 'voucher_partner_debit'];
const PURCHASE_SOURCES: SourceId[] = [
  'purchase_invoice',
  'purchase_return',
  'voucher_pi',
  'voucher_pri',
  'voucher_partner_credit',
];

type VatDocRow = {
  id: string;
  date: string;
  partnerId: string;
  desc: string;
  kind: string;
  source: SourceId;
  sign: 1 | -1;
} & RateBucket;

function salesLineBase(line: SalesInvoiceHeaderResponse['lines'][number]): { rate: number; base: number } {
  const qty = parseSalesDecimal(line.quantity) ?? 0;
  const unit = parseSalesDecimal(line.unit_price) ?? 0;
  const vat = parseSalesDecimal(line.vat_rate) ?? 0;
  const otv = parseSalesDecimal(line.otv_rate) ?? 0;
  const discPct = parseSalesDecimal(line.line_discount_percent);
  const discAmt = parseSalesDecimal(line.line_discount_amount);
  const net = applyLineDiscounts(lineGrossExVat(qty, unit), discPct, discAmt);
  const otvAmt = lineOtvAmount(net, otv);
  const base = net + otvAmt;
  return { rate: vat, base };
}

function docFromSales(inv: SalesInvoiceHeaderResponse): VatDocRow | null {
  const kind = (inv.invoice_kind || 'STANDARD').toUpperCase();
  if (kind !== 'STANDARD' && kind !== 'CREDIT_NOTE') return null;
  const sign: 1 | -1 = kind === 'CREDIT_NOTE' ? -1 : 1;
  const bucket = emptyBucket();
  let desc = '';
  for (const ln of inv.lines || []) {
    const { rate, base } = salesLineBase(ln);
    addToBucket(bucket, rate, base, 1);
    if (!desc && ln.material_name_snapshot) desc = ln.material_name_snapshot;
    else if (!desc && ln.description_snapshot) desc = ln.description_snapshot;
  }
  const fx = parseSalesDecimal(inv.exchange_rate);
  const cur = (inv.currency_code || 'TRY').toUpperCase();
  const mult = cur === 'TRY' ? 1 : fx != null && fx > 0 ? fx : 1;
  return {
    id: inv.document_no || inv.id.slice(0, 8),
    date: inv.invoice_date,
    partnerId: inv.partner_id,
    desc: desc || (kind === 'CREDIT_NOTE' ? 'Satış iade faturası' : 'Satış faturası'),
    kind: inv.e_invoice_type?.toLowerCase().includes('archive')
      ? 'e-arşiv'
      : inv.e_invoice_uuid
        ? 'e-fatura'
        : 'fatura',
    source: kind === 'CREDIT_NOTE' ? 'sales_credit_note' : 'sales_invoice',
    ...scaleBucket(bucket, mult * sign),
    sign,
  };
}

function docFromPurchase(r: PurchaseReceiptHeaderResponse): VatDocRow | null {
  const kind = (r.kind || 'STANDARD').toUpperCase();
  if (kind !== 'STANDARD' && kind !== 'RETURN_INV' && kind !== 'RETURN') return null;
  if (!r.supplier_purchase_invoice_no && !r.purchase_invoice_document_no) return null;
  const sign: 1 | -1 = kind === 'STANDARD' ? 1 : -1;
  const bucket = emptyBucket();
  for (const ln of r.lines || []) {
    const rate =
      parseSalesDecimal(ln.supplier_invoice_vat_rate_percent) ??
      parseSalesDecimal(ln.vat_rate_percent) ??
      0;
    const lineAmt =
      parseSalesDecimal(ln.supplier_invoice_line_amount) ?? parseSalesDecimal(ln.line_amount) ?? 0;
    addToBucket(bucket, rate, lineAmt, 1);
  }
  const date = r.supplier_invoice_date || r.receipt_date;
  const docKind = (r.supplier_invoice_doc_kind || '').toUpperCase();
  return {
    id: r.purchase_invoice_document_no || r.supplier_purchase_invoice_no || r.document_no || r.id.slice(0, 8),
    date,
    partnerId: r.partner_id || '',
    desc: kind === 'STANDARD' ? 'Alış faturası' : 'Alış iade faturası',
    kind: docKind === 'E_ARCHIVE' ? 'e-arşiv' : docKind === 'E_INVOICE' ? 'e-fatura' : 'fatura',
    source: kind === 'STANDARD' ? 'purchase_invoice' : 'purchase_return',
    ...scaleBucket(bucket, sign),
    sign,
  };
}

/** Satış/satınalma faturasından otomatik türeyen cari fişler kaynak belgeden sayılır. */
const VOUCHER_AUTO_MARKERS = [
  'AUTO_SALES_INVOICE:',
  'AUTO_SALES_CREDIT_NOTE:',
  'AUTO_SUPPLIER_PURCHASE_INVOICE:',
];

function voucherIsAutoGenerated(v: VoucherEntryResponse): boolean {
  const label = (v.bank_counterparty_label ?? '').trim().toUpperCase();
  const text = (v.header_text ?? '').trim().toUpperCase();
  return VOUCHER_AUTO_MARKERS.some((m) => label.startsWith(m) || text.startsWith(m));
}

function voucherFxMultiplier(v: VoucherEntryResponse): number {
  if ((v.currency_code || 'TRY').toUpperCase() === 'TRY') return 1;
  const fx = parseSalesDecimal(v.fx_rate);
  return fx != null && fx > 0 ? fx : 1;
}

function docFromVoucher(v: VoucherEntryResponse): VatDocRow | null {
  if (v.status !== 'APPROVED') return null;
  if (voucherIsAutoGenerated(v)) return null;

  const type = (v.voucher_type || '').trim().toUpperCase();
  // Satış faturası / iadesinden türeyen fişler satış faturasından sayılır.
  if (type === 'CUSTOMER_SALES_INVOICE' || type === 'CUSTOMER_SALES_RETURN_INVOICE') return null;

  const mult = voucherFxMultiplier(v);
  const docNo = v.document_number_10
    ? `${v.series_code}-${v.document_number_10}`
    : v.series_code || v.id.slice(0, 8);
  const bucket = emptyBucket();

  if (type === 'SUPPLIER_PURCHASE_INVOICE' || type === 'SUPPLIER_PURCHASE_RETURN_INVOICE') {
    // SAF'a bağlı PI/PRI mal kabul belgesinden sayıldı; burada tekrar eklenmez.
    if (v.linked_purchase_receipt_id) return null;
    const taxable = parseSalesDecimal(v.taxable_amount) ?? 0;
    const rate = parseSalesDecimal(v.vat_rate) ?? 0;
    const otv = parseSalesDecimal(v.otv_rate) ?? 0;
    if (!(taxable > 0) || !(rate > 0)) return null;
    const isReturn = type === 'SUPPLIER_PURCHASE_RETURN_INVOICE';
    const sign: 1 | -1 = isReturn ? -1 : 1;
    addToBucket(bucket, rate, taxable * (1 + otv / 100) * mult, sign);
    const docKind = (v.supplier_invoice_doc_kind || '').toUpperCase();
    return {
      id: v.supplier_invoice_no || docNo,
      date: v.supplier_invoice_date || v.document_date,
      partnerId: v.partner_id ?? '',
      desc: isReturn ? 'Satınalma iade fişi' : 'Satınalma fatura fişi',
      kind: docKind === 'E_ARCHIVE' ? 'e-arşiv' : docKind === 'E_INVOICE' ? 'e-fatura' : 'fiş',
      source: isReturn ? 'voucher_pri' : 'voucher_pi',
      ...bucket,
      sign,
    };
  }

  if (type === 'PARTNER_DEBIT' || type === 'PARTNER_CREDIT') {
    // Eski sürümlerde SAF cari fişi PARTNER_CREDIT olarak açılıyordu; mal kabulden sayılır.
    if (v.linked_purchase_receipt_id) return null;
    let hasVat = false;
    for (const ln of v.lines ?? []) {
      const rate = parseSalesDecimal(ln.vat_rate) ?? 0;
      const amt = parseSalesDecimal(ln.amount_local) ?? 0;
      if (!(rate > 0) || !(amt > 0)) continue;
      addToBucket(bucket, rate, amt * mult, 1);
      hasVat = true;
    }
    if (!hasVat) return null;
    const isDebit = type === 'PARTNER_DEBIT';
    return {
      id: docNo,
      date: v.document_date,
      partnerId: v.partner_id ?? '',
      desc: v.header_text?.trim() || (isDebit ? 'Cari borç fişi' : 'Cari alacak fişi'),
      kind: 'fiş',
      source: isDebit ? 'voucher_partner_debit' : 'voucher_partner_credit',
      ...bucket,
      sign: 1,
    };
  }

  return null;
}

function sumDocs(docs: VatDocRow[]): RateBucket {
  return docs.reduce(
    (a, r) => ({
      base20: a.base20 + r.base20,
      base10: a.base10 + r.base10,
      base1: a.base1 + r.base1,
      vat20: a.vat20 + r.vat20,
      vat10: a.vat10 + r.vat10,
      vat1: a.vat1 + r.vat1,
    }),
    emptyBucket(),
  );
}

function calcVat(sales: VatDocRow[], purchases: VatDocRow[]) {
  const sBase = sumDocs(sales);
  const pBase = sumDocs(purchases);
  const sVat = vatFromBucket(sBase);
  const pVat = vatFromBucket(pBase);
  const hesaplanan = sVat.r20 + sVat.r10 + sVat.r1;
  const buDonemIndirilecek = pVat.r20 + pVat.r10 + pVat.r1;
  return {
    sBase,
    pBase,
    sVat,
    pVat,
    hesaplanan,
    buDonemIndirilecek,
    salesBase: sBase.base20 + sBase.base10 + sBase.base1,
    purchBase: pBase.base20 + pBase.base10 + pBase.base1,
  };
}

async function mapPool<T, R>(items: T[], concurrency: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) {
      const idx = i++;
      out[idx] = await fn(items[idx]);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, () => worker()));
  return out;
}

type TabId = 'ozet' | 'satis' | 'alis';

type ChainPeriod = {
  id: string;
  label: string;
  beyanSon: string;
  sales: VatDocRow[];
  purchases: VatDocRow[];
  calc: ReturnType<typeof calcVat>;
  devirGiris: number;
  toplamIndirim: number;
  net: number;
  devirCikis: number;
};

/* =========================== PAGE =========================== */

export default function KdvRaporuPage() {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [salesDocs, setSalesDocs] = useState<VatDocRow[]>([]);
  const [purchDocs, setPurchDocs] = useState<VatDocRow[]>([]);
  const [partners, setPartners] = useState<Record<string, PartnerResponse>>({});

  const [anchorYm, setAnchorYm] = useState(() => monthKey(new Date()));
  const [periodCount, setPeriodCount] = useState(3);
  const periodIds = useMemo(() => buildPeriodIds(anchorYm, periodCount), [anchorYm, periodCount]);
  const [periodId, setPeriodId] = useState(anchorYm);
  const [tab, setTab] = useState<TabId>('ozet');
  const [query, setQuery] = useState('');
  const [showBeyanname, setShowBeyanname] = useState(false);
  const [devirOverride, setDevirOverride] = useState<Record<string, number>>({});
  const [editingDevir, setEditingDevir] = useState(false);
  const [devirDraft, setDevirDraft] = useState('');

  /** Satış faturası detayları (satır oranları) dönem penceresi büyürken yeniden çekilmesin. */
  const salesDetailCache = useRef(new Map<string, SalesInvoiceHeaderResponse | null>());

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const first = periodIds[0];
      const last = periodIds[periodIds.length - 1];
      if (!first || !last) {
        setSalesDocs([]);
        setPurchDocs([]);
        return;
      }
      const { from } = periodBounds(first);
      const { to } = periodBounds(last);
      const docLimit = Math.min(2000, 250 * periodIds.length);

      const [partnerRows, salesList, receipts, vouchers] = await Promise.all([
        getPartners().catch(() => [] as PartnerResponse[]),
        listSalesInvoices({
          status: 'POSTED',
          invoice_date_from: from,
          invoice_date_to: to,
          limit: docLimit,
        }).catch(() => [] as SalesInvoiceListItem[]),
        // SAF ve SAFI'nin ikisi de tedarikçi fatura no taşır; tarih filtresi API'de yok, istemcide süzülür.
        listPurchaseReceipts({
          status: 'posted',
          has_supplier_purchase_invoice: true,
          limit: docLimit,
        }).catch(() => [] as PurchaseReceiptHeaderResponse[]),
        listVoucherEntries({
          status: 'APPROVED',
          document_date_from: from,
          document_date_to: to,
          limit: docLimit,
        }).catch(() => [] as VoucherEntryResponse[]),
      ]);

      const pMap: Record<string, PartnerResponse> = {};
      for (const p of partnerRows) pMap[p.id] = p;
      setPartners(pMap);

      const cache = salesDetailCache.current;
      const details = await mapPool(salesList, 8, async (row) => {
        const hit = cache.get(row.id);
        if (hit !== undefined) return hit;
        try {
          const full = await getSalesInvoice(row.id);
          cache.set(row.id, full);
          return full;
        } catch {
          cache.set(row.id, null);
          return null;
        }
      });

      const sDocs: VatDocRow[] = [];
      const pDocs: VatDocRow[] = [];
      const inWindow = (d: string) => d >= from && d <= to;

      for (const inv of details) {
        if (!inv) continue;
        const doc = docFromSales(inv);
        if (doc && inWindow(doc.date)) sDocs.push(doc);
      }

      for (const r of receipts) {
        const doc = docFromPurchase(r);
        if (doc && inWindow(doc.date)) pDocs.push(doc);
      }

      for (const v of vouchers) {
        const doc = docFromVoucher(v);
        if (!doc || !inWindow(doc.date)) continue;
        if (SALES_SOURCES.includes(doc.source)) sDocs.push(doc);
        else pDocs.push(doc);
      }

      setSalesDocs(sDocs);
      setPurchDocs(pDocs);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'KDV verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [periodIds]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    setPeriodId((prev) => (periodIds.includes(prev) ? prev : (periodIds[periodIds.length - 1] ?? prev)));
  }, [periodIds]);

  const chain: ChainPeriod[] = useMemo(() => {
    let carry: number | null = null;
    return periodIds.map((id) => {
      const { from, to } = periodBounds(id);
      const sales = salesDocs.filter((d) => d.date >= from && d.date <= to);
      const purchases = purchDocs.filter((d) => d.date >= from && d.date <= to);
      const calc = calcVat(sales, purchases);
      const devirGiris = devirOverride[id] != null ? devirOverride[id]! : (carry ?? 0);
      const toplamIndirim = calc.buDonemIndirilecek + devirGiris;
      const net = calc.hesaplanan - toplamIndirim;
      const devirCikis = Math.max(0, -net);
      carry = devirCikis;
      return {
        id,
        label: monthLabel(id),
        beyanSon: beyanSonLabel(id),
        sales,
        purchases,
        calc,
        devirGiris,
        toplamIndirim,
        net,
        devirCikis,
      };
    });
  }, [periodIds, salesDocs, purchDocs, devirOverride]);

  const cur = chain.find((p) => p.id === periodId) ?? chain[chain.length - 1];

  const rateRows = useMemo(() => {
    if (!cur) return [];
    return [
      {
        label: '%20',
        sBase: cur.calc.sBase.base20,
        sVat: cur.calc.sVat.r20,
        pBase: cur.calc.pBase.base20,
        pVat: cur.calc.pVat.r20,
        color: '#0066cc',
      },
      {
        label: '%10',
        sBase: cur.calc.sBase.base10,
        sVat: cur.calc.sVat.r10,
        pBase: cur.calc.pBase.base10,
        pVat: cur.calc.pVat.r10,
        color: '#0891b2',
      },
      {
        label: '%1',
        sBase: cur.calc.sBase.base1,
        sVat: cur.calc.sVat.r1,
        pBase: cur.calc.pBase.base1,
        pVat: cur.calc.pVat.r1,
        color: '#16a34a',
      },
    ];
  }, [cur]);

  const maxRateVat = Math.max(1, ...rateRows.map((r) => Math.max(r.sVat, r.pVat)));

  /** Seçili dönemde her kaynağın kaç belge ve ne kadar KDV ürettiği. */
  const sourceRows = useMemo(() => {
    const order: SourceId[] = [...SALES_SOURCES, ...PURCHASE_SOURCES];
    const docs = cur ? [...cur.sales, ...cur.purchases] : [];
    return order.map((source) => {
      const rows = docs.filter((d) => d.source === source);
      const bucket = sumDocs(rows);
      const vat = vatFromBucket(bucket);
      return {
        source,
        label: SOURCE_LABEL[source],
        side: SALES_SOURCES.includes(source) ? ('sales' as const) : ('purchase' as const),
        count: rows.length,
        vat: vat.r20 + vat.r10 + vat.r1,
      };
    });
  }, [cur]);

  const filteredSales = useMemo(() => {
    if (!cur) return [];
    const q = query.trim().toLowerCase();
    if (!q) return cur.sales;
    return cur.sales.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        r.desc.toLowerCase().includes(q) ||
        partnerLabel(partners[r.partnerId]).toLowerCase().includes(q),
    );
  }, [cur, query, partners]);

  const filteredPurch = useMemo(() => {
    if (!cur) return [];
    const q = query.trim().toLowerCase();
    if (!q) return cur.purchases;
    return cur.purchases.filter(
      (r) =>
        r.id.toLowerCase().includes(q) ||
        r.desc.toLowerCase().includes(q) ||
        partnerLabel(partners[r.partnerId]).toLowerCase().includes(q),
    );
  }, [cur, query, partners]);

  const openDevirEdit = () => {
    if (!cur) return;
    setDevirDraft(String(Math.round(cur.devirGiris)));
    setEditingDevir(true);
  };
  const saveDevirEdit = () => {
    if (!cur) return;
    const v = Number.parseFloat(devirDraft.replace(/\./g, '').replace(',', '.')) || 0;
    setDevirOverride((prev) => ({ ...prev, [cur.id]: v }));
    setEditingDevir(false);
  };
  const resetDevirEdit = () => {
    if (!cur) return;
    setDevirOverride((prev) => {
      const n = { ...prev };
      delete n[cur.id];
      return n;
    });
    setEditingDevir(false);
  };

  if (!cur) {
    return (
      <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
        <div className="rounded-[10px] bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 ring-1 ring-amber-200">
          Dönem verisi hazırlanamadı.
        </div>
      </div>
    );
  }

  const netOdenecek = cur.net >= 0;

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      {/* ============ Page banner ============ */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              <Receipt className="h-3.5 w-3.5" aria-hidden /> Finans Yönetimi · Vergi
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <FileText className="h-7 w-7 opacity-80" /> KDV raporu
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Hesaplanan ve indirilecek KDV&apos;nin oran bazlı kırılımı, dönemler arası devreden KDV takibi ve
              beyanname öncesi son kontrol. Devreden KDV&apos;yi elle düzeltebilir, dönemleri karşılaştırabilirsiniz.
            </p>
            <div className="mt-3 grid max-w-md grid-cols-2 gap-5">
              <Stat label="Dönem" value={cur.label} />
              <Stat label="Beyan son günü" value={cur.beyanSon} />
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <RotateCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
            </button>
            <button
              type="button"
              disabled
              title="Yakında"
              className="inline-flex h-10 cursor-not-allowed items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/70"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
            <button
              type="button"
              onClick={() => setShowBeyanname(true)}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <FileText className="h-3.5 w-3.5" /> Beyanname taslağı oluştur
            </button>
          </div>
        </div>
      </div>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* ============ Dönem seçici ============ */}
      <div className="surface-panel flex flex-wrap items-center gap-2 rounded-[14px] px-3 py-2.5">
        <span className="mr-0.5 text-[11.5px] font-semibold text-[color:var(--ink-3)]">Dönem:</span>
        <button
          type="button"
          onClick={() => setAnchorYm((ym) => shiftYm(ym, -1))}
          aria-label="Önceki dönem"
          className="grid h-8 w-8 place-items-center rounded-[9px] border border-[color:var(--border)] bg-white text-[color:var(--ink-2)] transition hover:border-[color:var(--primary)]/40"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        {chain.map((p) => (
          <button
            key={p.id}
            type="button"
            onClick={() => {
              setPeriodId(p.id);
              setEditingDevir(false);
              setTab('ozet');
            }}
            className={`rounded-[9px] border px-3.5 py-1.5 text-[12.5px] font-semibold transition ${
              p.id === periodId
                ? 'border-[color:var(--primary)] bg-[color:var(--primary)] text-white'
                : 'border-[color:var(--border)] bg-white text-[color:var(--ink-2)] hover:border-[color:var(--primary)]/40'
            }`}
          >
            {p.label}
          </button>
        ))}
        <button
          type="button"
          onClick={() => setAnchorYm((ym) => shiftYm(ym, 1))}
          aria-label="Sonraki dönem"
          className="grid h-8 w-8 place-items-center rounded-[9px] border border-[color:var(--border)] bg-white text-[color:var(--ink-2)] transition hover:border-[color:var(--primary)]/40"
        >
          <ChevronRight className="h-4 w-4" />
        </button>

        <div className="ml-auto flex flex-wrap items-center gap-2">
          <label className="flex items-center gap-1.5 text-[11.5px] text-[color:var(--ink-3)]">
            Ay
            <input
              type="month"
              value={anchorYm}
              onChange={(e) => {
                const v = e.target.value;
                if (!v) return;
                setAnchorYm(v);
                setPeriodId(v);
                setEditingDevir(false);
              }}
              className="h-8 rounded-[9px] border border-[color:var(--border)] bg-white px-2 text-[12.5px] text-[color:var(--ink)] outline-none focus:border-[color:var(--primary)]"
            />
          </label>
          <label className="flex items-center gap-1.5 text-[11.5px] text-[color:var(--ink-3)]">
            Pencere
            <select
              value={periodCount}
              onChange={(e) => setPeriodCount(Number(e.target.value))}
              className="h-8 rounded-[9px] border border-[color:var(--border)] bg-white px-2 text-[12.5px] text-[color:var(--ink)] outline-none focus:border-[color:var(--primary)]"
            >
              <option value={3}>3 dönem</option>
              <option value={6}>6 dönem</option>
              <option value={12}>12 dönem</option>
            </select>
          </label>
          <button
            type="button"
            onClick={() => {
              const now = monthKey(new Date());
              setAnchorYm(now);
              setPeriodId(now);
              setEditingDevir(false);
            }}
            className="h-8 rounded-[9px] border border-[color:var(--border)] bg-white px-2.5 text-[11.5px] font-semibold text-[color:var(--ink-2)] transition hover:border-[color:var(--primary)]/40"
          >
            Bu ay
          </button>
          <span className="text-[11px] text-[color:var(--ink-3)]">
            dönemler otomatik zincirlenir{loading ? ' · yükleniyor…' : ''}
          </span>
        </div>
      </div>

      {/* ============ 4 KPI ============ */}
      <div className="grid gap-3 grid-cols-1 sm:grid-cols-2 xl:grid-cols-4">
        <div className="surface-panel rounded-[14px] px-4 py-3.5">
          <div className="mb-2 flex items-center gap-2">
            <div className="grid h-7 w-7 place-items-center rounded-lg bg-[rgba(0,102,204,0.10)]">
              <TrendingUp className="h-3.5 w-3.5 text-[color:var(--primary)]" />
            </div>
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              Hesaplanan KDV
            </span>
          </div>
          <div className="font-mono text-[19px] font-bold tabular-nums text-[color:var(--ink)]">
            {loading ? '…' : fmtMoney(cur.calc.hesaplanan)}
          </div>
          <div className="mt-0.5 text-[11px] text-[color:var(--ink-3)]">
            Satış matrahı {fmtMoney(cur.calc.salesBase)}
          </div>
        </div>

        <div className="surface-panel rounded-[14px] px-4 py-3.5">
          <div className="mb-2 flex items-center gap-2">
            <div className="grid h-7 w-7 place-items-center rounded-lg bg-[rgba(22,163,74,0.10)]">
              <MinusCircle className="h-3.5 w-3.5 text-[color:var(--success)]" />
            </div>
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              İndirilecek KDV
            </span>
          </div>
          <div className="font-mono text-[19px] font-bold tabular-nums text-[color:var(--ink)]">
            {loading ? '…' : fmtMoney(cur.calc.buDonemIndirilecek)}
          </div>
          <div className="mt-0.5 text-[11px] text-[color:var(--ink-3)]">
            Alış matrahı {fmtMoney(cur.calc.purchBase)}
          </div>
        </div>

        <div
          className={`surface-panel rounded-[14px] px-4 py-3.5 ${
            devirOverride[cur.id] != null ? 'ring-1 ring-[rgba(0,102,204,0.35)]' : ''
          }`}
        >
          <div className="mb-2 flex items-center gap-2">
            <div className="grid h-7 w-7 place-items-center rounded-lg bg-[rgba(217,119,6,0.10)]">
              <Clock className="h-3.5 w-3.5 text-[color:var(--warning)]" />
            </div>
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              Devreden (önceki dönem)
            </span>
            {devirOverride[cur.id] != null ? (
              <span className="ml-auto rounded bg-[color:var(--primary-soft)] px-1.5 py-px text-[9px] font-bold text-[color:var(--primary)]">
                ELLE
              </span>
            ) : null}
          </div>
          {!editingDevir ? (
            <>
              <div className="font-mono text-[19px] font-bold tabular-nums text-[color:var(--ink)]">
                {loading ? '…' : fmtMoney(cur.devirGiris)}
              </div>
              <div className="mt-0.5 flex items-center justify-between">
                <span className="text-[11px] text-[color:var(--ink-3)]">
                  Toplam indirim {fmtMoney(cur.toplamIndirim)}
                </span>
                <button
                  type="button"
                  onClick={openDevirEdit}
                  className="text-[11px] font-semibold text-[color:var(--primary)] hover:underline"
                >
                  Düzelt
                </button>
              </div>
            </>
          ) : (
            <div>
              <input
                autoFocus
                value={devirDraft}
                onChange={(e) => setDevirDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') saveDevirEdit();
                  if (e.key === 'Escape') setEditingDevir(false);
                }}
                className="h-8 w-full rounded-lg border-[1.5px] border-[color:var(--primary)] px-2.5 font-mono text-[15px] font-bold text-[color:var(--ink)] outline-none"
              />
              <div className="mt-1.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={saveDevirEdit}
                  className="rounded-lg bg-[color:var(--primary)] px-2.5 py-1 text-[11.5px] font-semibold text-white"
                >
                  Kaydet
                </button>
                <button
                  type="button"
                  onClick={() => setEditingDevir(false)}
                  className="rounded-lg px-2.5 py-1 text-[11.5px] font-semibold text-[color:var(--ink-2)] hover:bg-slate-50"
                >
                  Vazgeç
                </button>
                {devirOverride[cur.id] != null ? (
                  <button
                    type="button"
                    onClick={resetDevirEdit}
                    className="rounded-lg px-2.5 py-1 text-[11.5px] font-semibold text-[color:var(--ink-2)] hover:bg-slate-50"
                  >
                    Otomatiğe dön
                  </button>
                ) : null}
              </div>
            </div>
          )}
        </div>

        <div
          className="rounded-[14px] px-4 py-3.5"
          style={{
            background: netOdenecek
              ? 'linear-gradient(135deg, rgba(220,38,38,0.08), rgba(220,38,38,0.03))'
              : 'linear-gradient(135deg, rgba(22,163,74,0.10), rgba(22,163,74,0.03))',
            border: `1px solid ${netOdenecek ? 'rgba(220,38,38,0.25)' : 'rgba(22,163,74,0.25)'}`,
          }}
        >
          <div className="mb-2 flex items-center gap-2">
            <div
              className="grid h-7 w-7 place-items-center rounded-lg"
              style={{
                background: netOdenecek ? 'rgba(220,38,38,0.14)' : 'rgba(22,163,74,0.14)',
              }}
            >
              {netOdenecek ? (
                <AlertTriangle className="h-3.5 w-3.5 text-[color:var(--error)]" />
              ) : (
                <CheckCircle2 className="h-3.5 w-3.5 text-[color:var(--success)]" />
              )}
            </div>
            <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              {netOdenecek ? 'Ödenecek KDV' : 'Devreden KDV'}
            </span>
          </div>
          <div
            className={`font-mono text-[24px] font-extrabold tabular-nums ${
              netOdenecek ? 'text-[color:var(--error)]' : 'text-[color:var(--success)]'
            }`}
          >
            {loading ? '…' : fmtMoney(Math.abs(cur.net))}
          </div>
          <div className="mt-0.5 text-[11px] text-[color:var(--ink-3)]">
            {netOdenecek ? `${cur.beyanSon}'a kadar ödenmeli` : 'Bir sonraki döneme devreder'}
          </div>
        </div>
      </div>

      {/* ============ Aylara göre KDV durumu ============ */}
      <div className="surface-panel rounded-[14px] px-5 py-4">
        <div className="mb-4">
          <div className="text-[13.5px] font-semibold text-[color:var(--ink)]">Aylara göre KDV durumu</div>
          <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">
            Her ay ne kadar KDV tahsil ettiğinizi, ne kadar KDV ödediğinizi ve sonunda devlete ne kadar
            borçlu/alacaklı olduğunuzu gösterir.
          </div>
        </div>
        <div
          className="grid gap-3.5"
          style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))' }}
        >
          {chain.map((p) => {
            const isOdenecek = p.net >= 0;
            const maxBar = Math.max(1, ...chain.map((x) => Math.max(x.calc.hesaplanan, x.toplamIndirim)));
            const selected = p.id === periodId;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => {
                  setPeriodId(p.id);
                  setEditingDevir(false);
                }}
                className={`flex flex-col gap-3 rounded-xl border-[1.5px] p-3.5 text-left transition ${
                  selected
                    ? 'border-[color:var(--primary)] bg-[color:var(--primary-soft)]'
                    : 'border-[color:var(--border-soft)] bg-white hover:border-[color:var(--primary)]/30'
                }`}
              >
                <div
                  className={`text-[13px] font-bold ${
                    selected ? 'text-[color:var(--primary-strong)]' : 'text-[color:var(--ink)]'
                  }`}
                >
                  {p.label}
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-[color:var(--ink-3)]">
                    <span>Sattığınızda tahsil ettiğiniz KDV</span>
                    <span className="font-mono font-bold text-[color:var(--ink)]">{fmtMoney(p.calc.hesaplanan)}</span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-md bg-[color:var(--neutral-soft)]">
                    <div
                      className="h-full rounded-md bg-[color:var(--primary)]"
                      style={{ width: `${(p.calc.hesaplanan / maxBar) * 100}%` }}
                    />
                  </div>
                </div>
                <div>
                  <div className="mb-1 flex justify-between text-[11px] text-[color:var(--ink-3)]">
                    <span>Aldığınızda ödediğiniz + devreden KDV</span>
                    <span className="font-mono font-bold text-[color:var(--ink)]">{fmtMoney(p.toplamIndirim)}</span>
                  </div>
                  <div className="h-3 overflow-hidden rounded-md bg-[color:var(--neutral-soft)]">
                    <div
                      className="h-full rounded-md bg-[color:var(--ink-4)]"
                      style={{ width: `${(p.toplamIndirim / maxBar) * 100}%` }}
                    />
                  </div>
                </div>
                <div
                  className="mt-0.5 flex items-center gap-2.5 rounded-[9px] px-3 py-2.5"
                  style={{
                    background: isOdenecek ? 'rgba(220,38,38,0.08)' : 'rgba(22,163,74,0.08)',
                  }}
                >
                  {isOdenecek ? (
                    <AlertTriangle className="h-4 w-4 shrink-0 text-[color:var(--error)]" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[color:var(--success)]" />
                  )}
                  <div>
                    <div className="text-[10.5px] font-semibold text-[color:var(--ink-3)]">
                      {isOdenecek ? 'Devlete ödeyeceğiniz tutar' : 'Bir sonraki aya devreden tutar'}
                    </div>
                    <div
                      className={`font-mono text-[16px] font-extrabold tabular-nums ${
                        isOdenecek ? 'text-[color:var(--error)]' : 'text-[color:var(--success)]'
                      }`}
                    >
                      {fmtMoney(Math.abs(p.net))}
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* ============ Oran kırılımı ============ */}
      <div className="surface-panel rounded-[14px] px-[18px] py-4">
        <div className="mb-3.5 flex flex-wrap items-center justify-between gap-2">
          <div className="text-[13.5px] font-semibold text-[color:var(--ink)]">
            Oran bazlı KDV kırılımı — {cur.label}
          </div>
          <div className="flex gap-3.5 text-[10.5px] text-[color:var(--ink-3)]">
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[color:var(--primary-strong)]" />
              Hesaplanan (satış)
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-2.5 rounded-sm bg-[color:var(--ink-4)]" />
              İndirilecek (alış)
            </span>
          </div>
        </div>
        <div className="flex flex-col gap-3.5">
          {rateRows.map((r) => (
            <div
              key={r.label}
              className="grid items-center gap-3"
              style={{ gridTemplateColumns: '48px 1fr 110px 1fr 110px' }}
            >
              <div className="flex items-center gap-1.5">
                <span className="h-2.5 w-2.5 rounded-sm" style={{ background: r.color }} />
                <span className="text-[13px] font-bold text-[color:var(--ink)]">{r.label}</span>
              </div>
              <div className="h-4 overflow-hidden rounded bg-[color:var(--neutral-soft)]">
                <div
                  className="h-full rounded"
                  style={{ width: `${(r.sVat / maxRateVat) * 100}%`, background: r.color }}
                />
              </div>
              <span className="font-mono text-[12.5px] font-bold tabular-nums text-[color:var(--ink)]">
                {fmtMoney(r.sVat)}
              </span>
              <div className="h-4 overflow-hidden rounded bg-[color:var(--neutral-soft)]">
                <div
                  className="h-full rounded bg-[color:var(--ink-4)]"
                  style={{ width: `${(r.pVat / maxRateVat) * 100}%` }}
                />
              </div>
              <span className="font-mono text-[12.5px] font-bold tabular-nums text-[color:var(--ink-2)]">
                {fmtMoney(r.pVat)}
              </span>
            </div>
          ))}
        </div>
      </div>

      {/* ============ Sekmeler ============ */}
      <div className="surface-panel inline-flex gap-0.5 self-start rounded-[14px] p-1">
        {(
          [
            ['ozet', 'Özet'],
            ['satis', `Satış Faturaları (${cur.sales.length})`],
            ['alis', `Alış Faturaları (${cur.purchases.length})`],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={`rounded-lg px-4 py-2 text-[12.5px] font-semibold transition ${
              tab === id
                ? 'bg-[color:var(--primary)] text-white'
                : 'bg-transparent text-[color:var(--ink-2)] hover:bg-slate-50'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'ozet' ? (
        <div className="grid gap-3 md:grid-cols-2">
          <div className="surface-panel rounded-[14px] px-[18px] py-4">
            <div className="mb-2.5 text-[13px] font-semibold text-[color:var(--ink)]">Hesaplama özeti</div>
            {(
              [
                ['Hesaplanan KDV (satışlar)', cur.calc.hesaplanan, 'var(--ink)'],
                ['İndirilecek KDV (bu dönem alışlar)', -cur.calc.buDonemIndirilecek, 'var(--ink-2)'],
                [
                  `Devreden KDV (${devirOverride[cur.id] != null ? 'elle girildi' : 'önceki dönemden'})`,
                  -cur.devirGiris,
                  'var(--ink-2)',
                ],
              ] as const
            ).map(([l, v, c]) => (
              <div
                key={l}
                className="flex justify-between border-b border-[color:var(--border-soft)] py-2.5"
              >
                <span className="text-[12.5px] text-[color:var(--ink-3)]">{l}</span>
                <span className="font-mono text-[13px] font-semibold tabular-nums" style={{ color: c }}>
                  {v < 0 ? '− ' : ''}
                  {fmtMoney(Math.abs(v))}
                </span>
              </div>
            ))}
            <div className="flex justify-between pt-3">
              <span className="text-[13px] font-bold text-[color:var(--ink)]">
                {netOdenecek ? 'ÖDENECEK KDV' : 'DEVREDEN KDV'}
              </span>
              <span
                className={`font-mono text-[16px] font-extrabold tabular-nums ${
                  netOdenecek ? 'text-[color:var(--error)]' : 'text-[color:var(--success)]'
                }`}
              >
                {fmtMoney(Math.abs(cur.net))}
              </span>
            </div>
          </div>

          <div className="surface-panel rounded-[14px] px-[18px] py-4">
            <div className="mb-0.5 text-[13px] font-semibold text-[color:var(--ink)]">Kaynak dağılımı</div>
            <div className="mb-2.5 text-[11.5px] text-[color:var(--ink-3)]">
              Rapor, KDV’li kayıt atılan tüm modüllerden beslenir. Faturadan otomatik oluşan cari fişler
              çift sayılmaz.
            </div>
            {sourceRows.map((s) => (
              <div
                key={s.source}
                className="flex items-center justify-between gap-2 border-b border-[color:var(--border-soft)] py-2 last:border-0"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <span
                    className="h-2 w-2 shrink-0 rounded-sm"
                    style={{
                      background: s.side === 'sales' ? 'var(--primary)' : 'var(--ink-4)',
                    }}
                  />
                  <span
                    className={`truncate text-[12.5px] ${
                      s.count > 0 ? 'text-[color:var(--ink-2)]' : 'text-[color:var(--ink-4)]'
                    }`}
                  >
                    {s.label}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-3">
                  <span className="text-[11px] text-[color:var(--ink-3)]">{s.count} belge</span>
                  <span
                    className={`font-mono text-[12.5px] tabular-nums ${
                      s.count > 0
                        ? 'font-semibold text-[color:var(--ink)]'
                        : 'text-[color:var(--ink-4)]'
                    }`}
                  >
                    {fmtMoney(s.vat)}
                  </span>
                </span>
              </div>
            ))}
          </div>

          <div className="surface-panel rounded-[14px] px-[18px] py-4">
            <div className="mb-2.5 text-[13px] font-semibold text-[color:var(--ink)]">
              Beyan takvimi — {cur.label}
            </div>
            <div className="flex flex-col gap-2.5">
              <TimelineRow
                icon={<CheckCircle2 className="h-3.5 w-3.5 text-[color:var(--success)]" />}
                bg="rgba(22,163,74,0.10)"
                title="Dönem kapandı"
                sub={`${cur.label} sonu`}
              />
              <TimelineRow
                icon={<Clock className="h-3.5 w-3.5 text-[color:var(--warning)]" />}
                bg="rgba(217,119,6,0.10)"
                title="Beyanname verilme süresi"
                sub={`${cur.beyanSon}'a kadar`}
              />
              <TimelineRow
                icon={<AlertTriangle className="h-3.5 w-3.5 text-[color:var(--error)]" />}
                bg="rgba(220,38,38,0.10)"
                title="Ödeme son günü"
                sub={`${cur.beyanSon}'a kadar`}
              />
            </div>
          </div>
        </div>
      ) : (
        <>
          <div className="surface-panel flex items-center gap-2 rounded-[14px] px-3 py-2">
            <Search className="h-4 w-4 text-[color:var(--ink-3)]" />
            <input
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Belge no, cari veya açıklama ara…"
              className="h-9 w-full bg-transparent text-[13px] text-[color:var(--ink)] outline-none placeholder:text-[color:var(--ink-4)]"
            />
          </div>
          <InvoiceTable
            rows={tab === 'satis' ? filteredSales : filteredPurch}
            partners={partners}
          />
        </>
      )}

      {showBeyanname ? (
        <BeyannameModal
          period={cur}
          onClose={() => setShowBeyanname(false)}
        />
      ) : null}
    </div>
  );
}

/* ============================ Sub-components ============================ */

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/55">{label}</div>
      <div className="mt-0.5 text-[15px] font-semibold text-white">{value}</div>
    </div>
  );
}

function TimelineRow({
  icon,
  bg,
  title,
  sub,
}: {
  icon: ReactNode;
  bg: string;
  title: string;
  sub: string;
}) {
  return (
    <div className="flex items-center gap-2.5">
      <div className="grid h-[30px] w-[30px] place-items-center rounded-[9px]" style={{ background: bg }}>
        {icon}
      </div>
      <div>
        <div className="text-[12.5px] font-medium text-[color:var(--ink)]">{title}</div>
        <div className="text-[11px] text-[color:var(--ink-3)]">{sub}</div>
      </div>
    </div>
  );
}

function InvoiceTable({
  rows,
  partners,
}: {
  rows: VatDocRow[];
  partners: Record<string, PartnerResponse>;
}) {
  if (rows.length === 0) {
    return (
      <div className="surface-panel rounded-[14px] px-5 py-10 text-center text-[13px] text-[color:var(--ink-3)]">
        Bu dönemde belge bulunamadı.
      </div>
    );
  }
  return (
    <div className="surface-panel overflow-hidden rounded-[14px]">
      <div className="overflow-x-auto">
        <table className="w-full min-w-[880px] border-collapse text-left text-[12.5px]">
          <thead>
            <tr className="border-b border-[color:var(--border-soft)] bg-slate-50/80 text-[10.5px] font-bold uppercase tracking-wider text-[color:var(--ink-3)]">
              <th className="px-4 py-2.5">Belge</th>
              <th className="px-3 py-2.5">Cari / Açıklama</th>
              <th className="px-3 py-2.5">Tip</th>
              <th className="px-3 py-2.5 text-right">Matrah (%20)</th>
              <th className="px-3 py-2.5 text-right">Matrah (%10)</th>
              <th className="px-3 py-2.5 text-right">Matrah (%1)</th>
              <th className="px-3 py-2.5 text-right">KDV Tutarı</th>
              <th className="px-4 py-2.5 text-right">Genel Toplam</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const vat = r.vat20 + r.vat10 + r.vat1;
              const base = r.base20 + r.base10 + r.base1;
              return (
                <tr
                  key={`${r.id}-${r.date}-${r.partnerId}`}
                  className="border-b border-[color:var(--border-soft)] last:border-0 hover:bg-slate-50/50"
                >
                  <td className="px-4 py-2.5">
                    <div className="font-mono font-medium text-[color:var(--ink)]">{r.id}</div>
                    <div className="text-[11px] text-[color:var(--ink-3)]">
                      {new Date(`${r.date}T00:00:00`).toLocaleDateString('tr-TR')}
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <div className="font-medium text-[color:var(--ink)]">{partnerLabel(partners[r.partnerId])}</div>
                    <div className="text-[11.5px] text-[color:var(--ink-3)]">{r.desc}</div>
                  </td>
                  <td className="px-3 py-2.5">
                    <span
                      className={`inline-flex rounded-md px-2 py-0.5 text-[11px] font-semibold ${
                        r.kind === 'e-fatura'
                          ? 'bg-sky-50 text-sky-800'
                          : 'bg-slate-100 text-slate-700'
                      }`}
                    >
                      {r.kind}
                    </span>
                    <div className="mt-0.5 text-[10.5px] text-[color:var(--ink-3)]">
                      {SOURCE_LABEL[r.source]}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[color:var(--ink-2)]">
                    {Math.abs(r.base20) > 0 ? fmtMoneyExact(r.base20) : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[color:var(--ink-2)]">
                    {Math.abs(r.base10) > 0 ? fmtMoneyExact(r.base10) : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono tabular-nums text-[color:var(--ink-2)]">
                    {Math.abs(r.base1) > 0 ? fmtMoneyExact(r.base1) : '—'}
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono font-bold tabular-nums text-[color:var(--primary-strong)]">
                    {fmtMoneyExact(vat)}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono font-bold tabular-nums text-[color:var(--ink)]">
                    {fmtMoneyExact(base + vat)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BeyannameModal({
  period,
  onClose,
}: {
  period: ChainPeriod;
  onClose: () => void;
}) {
  const p = period;
  const line15 = p.calc.hesaplanan;
  const line28 = line15;
  const line32 = p.devirGiris;
  const line33 = p.calc.buDonemIndirilecek;
  const toplamIndirilecek = line32 + line33;
  const line39 = Math.max(0, line28 - toplamIndirilecek);
  const line41 = Math.max(0, toplamIndirilecek - line28);

  const matrahRows = (
    [
      ['%20', p.calc.sBase.base20, p.calc.sVat.r20],
      ['%10', p.calc.sBase.base10, p.calc.sVat.r10],
      ['%1', p.calc.sBase.base1, p.calc.sVat.r1],
    ] as const
  ).filter((r) => Math.abs(r[1]) > 0);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={onClose}>
      <div
        className="max-h-[90vh] w-full max-w-[640px] overflow-y-auto rounded-2xl bg-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal
        aria-labelledby="beyanname-title"
      >
        <div className="flex items-center justify-between border-b border-[color:var(--border-soft)] px-5 py-3.5">
          <h2 id="beyanname-title" className="text-[15px] font-semibold text-[color:var(--ink)]">
            Beyanname taslağı — {p.label}
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg text-[color:var(--ink-3)] hover:bg-slate-100"
            aria-label="Kapat"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex flex-col gap-3.5 px-5 py-4">
          <div className="flex gap-2 rounded-[9px] border border-[rgba(217,119,6,0.25)] bg-[rgba(217,119,6,0.08)] px-3 py-2.5 text-[11.5px] text-[color:var(--ink-2)]">
            <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[color:var(--warning)]" />
            <span>
              Bu taslak, GİB 1 No&apos;lu KDV Beyannamesi&apos;nin &quot;Matrah / Sonuç Hesapları&quot; satır
              yapısına gayriresmi bir yaklaşımdır. Resmi beyanname yerine geçmez; e-Beyanname / Dijital Vergi
              Dairesi üzerinden mali müşavirinizle teyit ederek gönderin.
            </span>
          </div>

          <div>
            <div className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-[color:var(--ink-3)]">
              Matrah — Tablo 1 (oran bazlı)
            </div>
            {matrahRows.length === 0 ? (
              <div className="py-2 text-[12px] text-[color:var(--ink-3)]">Bu dönemde satış matrahı yok.</div>
            ) : (
              matrahRows.map(([rate, base, vat]) => (
                <div
                  key={rate}
                  className="flex justify-between border-b border-[color:var(--border-soft)] py-1.5 text-[12px]"
                >
                  <span className="text-[color:var(--ink-3)]">Teslim ve hizmet bedeli ({rate})</span>
                  <span className="flex gap-[18px]">
                    <span className="font-mono text-[color:var(--ink-2)]">Matrah {fmtMoneyExact(base)}</span>
                    <span className="font-mono font-semibold text-[color:var(--ink)]">
                      KDV {fmtMoneyExact(vat)}
                    </span>
                  </span>
                </div>
              ))
            )}
          </div>

          <div>
            <div className="mb-0.5 text-[11px] font-bold uppercase tracking-wider text-[color:var(--ink-3)]">
              Sonuç hesapları
            </div>
            <BeyanRow no="15" label="Hesaplanan KDV toplamı (Tablo 1+2+3)" val={line15} />
            <BeyanRow no="28" label="Toplam KDV" val={line28} bold />
            <BeyanRow no="32" label="Önceki dönemden devreden KDV" val={line32} indent />
            <BeyanRow no="33" label="Bu döneme ait indirilecek KDV" val={line33} indent />
            <BeyanRow no="—" label="Toplam indirilecek KDV (32+33)" val={toplamIndirilecek} bold />
            <BeyanRow no="39" label="Ödenmesi gereken KDV" val={line39} bold />
            <BeyanRow no="41" label="Sonraki döneme devreden KDV" val={line41} bold />
          </div>

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-[11px] px-3.5 py-2 text-[13px] font-medium text-[color:var(--ink-2)] hover:bg-slate-50"
            >
              Kapat
            </button>
            <button
              type="button"
              disabled
              title="Yakında"
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-[11px] border border-[color:var(--border)] px-3.5 py-2 text-[13px] font-medium text-[color:var(--ink-3)]"
            >
              <Download className="h-3.5 w-3.5" /> PDF indir
            </button>
            <button
              type="button"
              disabled
              title="Yakında"
              className="inline-flex cursor-not-allowed items-center gap-1.5 rounded-[11px] bg-[color:var(--primary)]/50 px-3.5 py-2 text-[13px] font-semibold text-white"
            >
              <FileText className="h-3.5 w-3.5" /> e-Beyanname&apos;ye aktar
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

function BeyanRow({
  no,
  label,
  val,
  bold,
  indent,
}: {
  no: string;
  label: string;
  val: number;
  bold?: boolean;
  indent?: boolean;
}) {
  return (
    <div className="flex items-center gap-2.5 border-b border-[color:var(--border-soft)] py-1.5">
      <span className="w-[26px] shrink-0 font-mono text-[10.5px] text-[color:var(--ink-4)]">{no}</span>
      <span
        className={`flex-1 text-[12.5px] ${bold ? 'font-bold text-[color:var(--ink)]' : 'text-[color:var(--ink-2)]'} ${
          indent ? 'pl-4' : ''
        }`}
      >
        {label}
      </span>
      <span
        className={`font-mono text-[13px] tabular-nums ${
          bold ? 'font-bold text-[color:var(--primary-strong)]' : 'font-medium text-[color:var(--ink)]'
        }`}
      >
        {fmtMoneyExact(val)}
      </span>
    </div>
  );
}
