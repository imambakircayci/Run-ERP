/** Satış satırları: birim fiyatlar KDV hariç (ERP kartı ile uyumlu). */

/**
 * Türkçe biçimli ("1.500,00" → 1500) veya düz ("1500.00") ondalık metni sayıya çevirir; geçersiz/boşsa null.
 * Tüm satış ekranlarının ORTAK parser'ı — naif `Number(x.replace(',','.'))` binlik noktayı temizlemediği
 * için "1.500,00" → NaN → 0 yapıyordu (sessiz veri kaybı). Bu fonksiyon binlik "." ayıracını doğru ele alır.
 */
export function parseSalesDecimal(raw: string | number | null | undefined): number | null {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : null;
  if (raw == null) return null;
  const trimmed = String(raw).trim();
  if (trimmed === '') return null;
  const stripped = trimmed.replace(/\s/g, '');
  const hasComma = stripped.includes(',');
  const hasDot = stripped.includes('.');
  let normalized = stripped;
  if (hasComma && hasDot) {
    // Türk biçimi: binlik "." sil, ondalık ","→"."
    normalized = stripped.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    normalized = stripped.replace(',', '.');
  } else if (stripped.split('.').length > 2) {
    // Virgül yok + birden fazla nokta → tümü binlik ayıracı (örn. "1.234.567" → 1234567).
    // (Tek nokta bu dala girmez; "1500.00" düz ondalık olarak Number'a bırakılır.)
    normalized = stripped.replace(/\./g, '');
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export type LineMoneyInput = {
  quantity: number;
  unitPriceEx: number;
  vatRatePercent: number;
  /** ÖTV % — net (iskonto sonrası) üzerinden hesaplanır; KDV matrahı net+ÖTV. */
  otvRatePercent?: number | null;
  /**
   * KDV tevkifat oranı **kesir** olarak (ör. 4/10 → 0.4). Malzemenin tevkifat kodundan
   * (`rate_numerator/10`) çözülür. Doluysa satırın KDV'sinin bu oranı tevkif edilir;
   * ödenecek tutar bu kadar düşer (backend `ebelge_ubl` ile aynı mantık).
   */
  withholdingRatio?: number | null;
  lineDiscountPercent: number | null;
  lineDiscountAmount: number | null;
};

export function applyLineDiscounts(
  lineNetEx: number,
  pct: number | null,
  amt: number | null,
): number {
  let n = lineNetEx;
  if (pct != null && Number.isFinite(pct) && pct > 0) {
    n -= n * (pct / 100);
  }
  if (amt != null && Number.isFinite(amt) && amt > 0) {
    n -= amt;
  }
  return Math.max(0, n);
}

export function lineGrossExVat(qty: number, unitEx: number): number {
  if (!Number.isFinite(qty) || !Number.isFinite(unitEx)) return 0;
  return qty * unitEx;
}

export function lineVatAmount(netExAfterLineDiscount: number, vatPct: number): number {
  if (!Number.isFinite(netExAfterLineDiscount) || !Number.isFinite(vatPct)) return 0;
  return netExAfterLineDiscount * (vatPct / 100);
}

export function lineOtvAmount(netExAfterLineDiscount: number, otvPct: number): number {
  if (!Number.isFinite(netExAfterLineDiscount) || !Number.isFinite(otvPct) || otvPct <= 0) return 0;
  return netExAfterLineDiscount * (otvPct / 100);
}

export type OrderTotalsInput = {
  lines: LineMoneyInput[];
  headerDiscountType: 'none' | 'percent' | 'amount';
  headerDiscountValue: number | null;
};

export type OrderTotalsResult = {
  subtotalEx: number;
  lineLevelDiscountEx: number;
  afterLineDiscountEx: number;
  headerDiscountEx: number;
  netExAfterHeader: number;
  otvTotal: number;
  vatTotal: number;
  grandIncVat: number;
  /** Tevkif edilen toplam KDV (satırların withholdingRatio'suyla). Tevkifat yoksa 0. */
  withheldTotal: number;
  /** Ödenecek tutar = KDV-dahil toplam − tevkif edilen KDV. Tevkifat yoksa grandIncVat'a eşit. */
  payable: number;
};

export function computeOrderMoneyTotals(input: OrderTotalsInput): OrderTotalsResult {
  const lineNets = input.lines.map((l) => {
    const gross = lineGrossExVat(l.quantity, l.unitPriceEx);
    const after = applyLineDiscounts(gross, l.lineDiscountPercent, l.lineDiscountAmount);
    const otv = l.otvRatePercent != null && Number.isFinite(l.otvRatePercent) ? l.otvRatePercent : 0;
    const wht = l.withholdingRatio != null && Number.isFinite(l.withholdingRatio) ? l.withholdingRatio : 0;
    return { netEx: after, vat: l.vatRatePercent, otv, wht };
  });

  const subtotalEx = input.lines.reduce((s, l) => s + lineGrossExVat(l.quantity, l.unitPriceEx), 0);
  const afterLineDiscountEx = lineNets.reduce((s, x) => s + x.netEx, 0);
  const lineLevelDiscountEx = Math.max(0, subtotalEx - afterLineDiscountEx);

  let headerDiscountEx = 0;
  let adjusted = lineNets.map((x) => ({ ...x }));

  if (input.headerDiscountType === 'percent' && input.headerDiscountValue != null) {
    const p = input.headerDiscountValue;
    if (Number.isFinite(p) && p > 0) {
      const factor = 1 - p / 100;
      headerDiscountEx = afterLineDiscountEx * (p / 100);
      adjusted = lineNets.map((x) => ({ netEx: x.netEx * factor, vat: x.vat, otv: x.otv, wht: x.wht }));
    }
  } else if (input.headerDiscountType === 'amount' && input.headerDiscountValue != null) {
    const amt = input.headerDiscountValue;
    if (Number.isFinite(amt) && amt > 0 && afterLineDiscountEx > 0) {
      const applied = Math.min(amt, afterLineDiscountEx);
      headerDiscountEx = applied;
      adjusted = lineNets.map((x) => {
        const ratio = x.netEx / afterLineDiscountEx;
        return { netEx: Math.max(0, x.netEx - applied * ratio), vat: x.vat, otv: x.otv, wht: x.wht };
      });
    }
  }

  const netExAfterHeader = adjusted.reduce((s, x) => s + x.netEx, 0);
  const otvTotal = adjusted.reduce((s, x) => s + lineOtvAmount(x.netEx, x.otv), 0);
  const vatTotal = adjusted.reduce((s, x) => {
    const otvAmt = lineOtvAmount(x.netEx, x.otv);
    return s + lineVatAmount(x.netEx + otvAmt, x.vat);
  }, 0);
  const grandIncVat = netExAfterHeader + otvTotal + vatTotal;
  // Tevkifat: satırın KDV'sinin withholdingRatio kadarı tevkif edilir (backend `ebelge_ubl` ile aynı).
  const withheldTotal = adjusted.reduce((s, x) => {
    if (!(x.wht > 0)) return s;
    const otvAmt = lineOtvAmount(x.netEx, x.otv);
    const vatAmt = lineVatAmount(x.netEx + otvAmt, x.vat);
    return vatAmt > 0 ? s + vatAmt * x.wht : s;
  }, 0);
  const payable = grandIncVat - withheldTotal;

  return {
    subtotalEx,
    lineLevelDiscountEx,
    afterLineDiscountEx,
    headerDiscountEx,
    netExAfterHeader,
    otvTotal,
    vatTotal,
    grandIncVat,
    withheldTotal,
    payable,
  };
}

/** Dip toplam için oran-bazlı vergi kırılımı: her KDV oranı ayrı, ÖTV toplam. */
export type TaxBreakdownRow = { ratePercent: number; baseEx: number; amount: number };
export type TaxBreakdown = {
  vatByRate: TaxBreakdownRow[]; // KDV oranına göre (azalan), base = KDV matrahı (ÖTV dahil)
  otvTotal: number;
  vatTotal: number;
  withholdingTotal: number; // tevkif edilen toplam KDV (satır withholdingRatio'suyla); yoksa 0
};

/**
 * `computeOrderMoneyTotals` ile AYNI iskonto/başlık mantığını kullanarak KDV'yi oran
 * bazında kırar (dip toplamda "KDV %20 / KDV %10" ayrı satırlar). ÖTV KDV matrahına eklenir.
 */
export function computeTaxBreakdown(input: OrderTotalsInput): TaxBreakdown {
  const lineNets = input.lines.map((l) => {
    const gross = lineGrossExVat(l.quantity, l.unitPriceEx);
    const after = applyLineDiscounts(gross, l.lineDiscountPercent, l.lineDiscountAmount);
    const otv = l.otvRatePercent != null && Number.isFinite(l.otvRatePercent) ? l.otvRatePercent : 0;
    const wht = l.withholdingRatio != null && Number.isFinite(l.withholdingRatio) ? l.withholdingRatio : 0;
    return { netEx: after, vat: l.vatRatePercent, otv, wht };
  });
  const afterLineDiscountEx = lineNets.reduce((s, x) => s + x.netEx, 0);

  let adjusted = lineNets.map((x) => ({ ...x }));
  if (input.headerDiscountType === 'percent' && input.headerDiscountValue != null) {
    const p = input.headerDiscountValue;
    if (Number.isFinite(p) && p > 0) {
      const factor = 1 - p / 100;
      adjusted = lineNets.map((x) => ({ netEx: x.netEx * factor, vat: x.vat, otv: x.otv, wht: x.wht }));
    }
  } else if (input.headerDiscountType === 'amount' && input.headerDiscountValue != null) {
    const amt = input.headerDiscountValue;
    if (Number.isFinite(amt) && amt > 0 && afterLineDiscountEx > 0) {
      const applied = Math.min(amt, afterLineDiscountEx);
      adjusted = lineNets.map((x) => {
        const ratio = x.netEx / afterLineDiscountEx;
        return { netEx: Math.max(0, x.netEx - applied * ratio), vat: x.vat, otv: x.otv, wht: x.wht };
      });
    }
  }

  const byRate = new Map<number, { baseEx: number; amount: number }>();
  let otvTotal = 0;
  let vatTotal = 0;
  let withholdingTotal = 0;
  for (const x of adjusted) {
    const otvAmt = lineOtvAmount(x.netEx, x.otv);
    const kdvBase = x.netEx + otvAmt;
    const vatAmt = lineVatAmount(kdvBase, x.vat);
    otvTotal += otvAmt;
    vatTotal += vatAmt;
    if (x.wht > 0 && vatAmt > 0) withholdingTotal += vatAmt * x.wht;
    const key = Number(x.vat) || 0;
    const cur = byRate.get(key) ?? { baseEx: 0, amount: 0 };
    cur.baseEx += kdvBase;
    cur.amount += vatAmt;
    byRate.set(key, cur);
  }
  const vatByRate = [...byRate.entries()]
    .map(([ratePercent, v]) => ({ ratePercent, baseEx: v.baseEx, amount: v.amount }))
    .sort((a, b) => b.ratePercent - a.ratePercent);

  return { vatByRate, otvTotal, vatTotal, withholdingTotal };
}

export function formatMoneyTr(n: number, currency = 'TRY'): string {
  if (!Number.isFinite(n)) return '—';
  return new Intl.NumberFormat('tr-TR', {
    style: 'currency',
    currency: currency.length === 3 ? currency : 'TRY',
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(n);
}
