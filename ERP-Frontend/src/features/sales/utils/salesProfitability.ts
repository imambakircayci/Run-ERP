import type { MaterialResponse } from '@/types';

function normalizeCurrencyCode(code: string): string {
  const u = code.trim().toUpperCase();
  if (u === 'TL' || u === 'TRL') return 'TRY';
  return u;
}

/** 1 adet yabancı para = kaç TRY (TCMB genel kurdan) */
function tryPerUnit(currency: string, rates: Map<string, number>): number | null {
  const c = normalizeCurrencyCode(currency);
  if (c === 'TRY') return 1;
  const r = rates.get(c);
  if (r == null || r <= 0) return null;
  return r;
}

/** Miktar (currency cinsinden) → TRY. Kur yoksa null. */
export function amountInCurrencyToTry(
  amount: number,
  fromCurrency: string,
  options: { rates: Map<string, number>; documentCurrency: string; documentRateToTry: number | null },
): number | null {
  const c = normalizeCurrencyCode(fromCurrency);
  if (c === 'TRY') return amount;
  const fromDoc = tryPerUnit(c, options.rates);
  if (fromDoc != null) return amount * fromDoc;
  // Malzeme PB ile evrak PB aynıysa, evraktan gelen 1 yabancı=TRY kuru ile dene
  const docC = normalizeCurrencyCode(options.documentCurrency);
  if (docC === c && options.documentRateToTry != null && options.documentRateToTry > 0) {
    return amount * options.documentRateToTry;
  }
  return null;
}

export function tryToDocumentAmount(
  amountTry: number,
  documentCurrency: string,
  documentRateToTry: number | null,
): number | null {
  const c = normalizeCurrencyCode(documentCurrency);
  if (c === 'TRY') return amountTry;
  if (documentRateToTry == null || documentRateToTry <= 0) return null;
  return amountTry / documentRateToTry;
}

/** Malzeme kartı liste fiyatı (malzeme PB) → evrak para biriminde birim fiyat. Kur yoksa null. */
export function materialListPriceInDocumentCurrency(
  material: MaterialResponse,
  ctx: { documentCurrency: string; documentRateToTry: number | null; rates: Map<string, number> },
): number | null {
  const raw = Number.parseFloat(String(material.sales_price ?? '').replace(/\s/g, '').replace(',', '.'));
  if (!Number.isFinite(raw) || raw <= 0) return null;
  const mcur = material.currency?.trim() ? material.currency : 'TRY';
  const inTry = amountInCurrencyToTry(raw, mcur, {
    rates: ctx.rates,
    documentCurrency: ctx.documentCurrency,
    documentRateToTry: ctx.documentRateToTry,
  });
  if (inTry == null) return null;
  return tryToDocumentAmount(inTry, ctx.documentCurrency, ctx.documentRateToTry);
}

function parseLineNum(s: string | undefined, fallback: string | number): number {
  const raw = s?.trim() ?? '';
  if (raw === '') {
    if (typeof fallback === 'number') return Number.isFinite(fallback) ? fallback : 0;
    const f = String(fallback).replace(/\s/g, '').replace(',', '.');
    const n = Number(f);
    return Number.isFinite(n) ? n : 0;
  }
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
  return Number.isFinite(n) ? n : 0;
}

export type SalesProfitabilityComputedRow = {
  material: MaterialResponse;
  quantity: number;
  /** Satır satış toplamı (evrak para birimi) */
  salesLineDocument: number;
  /** Alış toplamı (malzeme kartı, malzeme PB) — kur dönüşümü yok */
  purchaseRawInMaterialCurrency: number;
  /** Liste satış toplamı (malzeme kartı, malzeme PB) — kur dönüşümü yok */
  listSalesRawInMaterialCurrency: number;
  /** TRY karşılığı: satır satış */
  salesTry: number | null;
  /** TRY karşılığı: alış (kart) */
  purchaseTry: number | null;
  /** Liste satış ≈ evrak PB (gösterim) */
  listSalesInDocument: number | null;
  /** Net kar (TRY) */
  profitTry: number | null;
  /** Kar oranı, satış TRY üzerinden */
  profitRate: number;
  hasIncompleteRates: boolean;
};

export function computeSalesProfitabilityRows(
  lines: { material_id: string; unit_price: string; quantity: string }[],
  materialById: Map<string, MaterialResponse>,
  ctx: { documentCurrency: string; documentRateToTry: number | null; rates: Map<string, number> },
): SalesProfitabilityComputedRow[] {
  const docC = normalizeCurrencyCode(ctx.documentCurrency);

  const grouped = new Map<string, { material: MaterialResponse; quantity: number; salesLineDocument: number; purchaseRaw: number; listRaw: number }>();

  for (const line of lines) {
    if (!line.material_id) continue;
    const material = materialById.get(line.material_id);
    if (!material) continue;
    const qty = parseLineNum(line.quantity, '0');
    if (qty <= 0) continue;
    const salesUnitDoc = parseLineNum(line.unit_price, material.sales_price);
    const lineSalesDoc = qty * salesUnitDoc;
    const purchaseUnit = parseLineNum(material.purchase_price, 0);
    const listUnit = parseLineNum(material.sales_price, 0);
    const purchaseRaw = qty * purchaseUnit;
    const listRaw = qty * listUnit;
    const prev = grouped.get(material.id);
    if (prev) {
      prev.quantity += qty;
      prev.salesLineDocument += lineSalesDoc;
      prev.purchaseRaw += purchaseRaw;
      prev.listRaw += listRaw;
    } else {
      grouped.set(material.id, { material, quantity: qty, salesLineDocument: lineSalesDoc, purchaseRaw, listRaw });
    }
  }

  return [...grouped.values()]
    .map((row) => {
      const mat = row.material;
      const matCur = mat.currency?.trim() ? mat.currency : 'TRY';
      const salesTry = amountInCurrencyToTry(row.salesLineDocument, docC, {
        rates: ctx.rates,
        documentCurrency: ctx.documentCurrency,
        documentRateToTry: ctx.documentRateToTry,
      });
      const purchaseTry = amountInCurrencyToTry(row.purchaseRaw, matCur, {
        rates: ctx.rates,
        documentCurrency: ctx.documentCurrency,
        documentRateToTry: ctx.documentRateToTry,
      });
      const listTry = amountInCurrencyToTry(row.listRaw, matCur, {
        rates: ctx.rates,
        documentCurrency: ctx.documentCurrency,
        documentRateToTry: ctx.documentRateToTry,
      });
      const listInDoc = listTry == null ? null : tryToDocumentAmount(listTry, ctx.documentCurrency, ctx.documentRateToTry);
      const st = salesTry;
      const pt = purchaseTry;
      const net = st != null && pt != null ? st - pt : null;
      const hasIncompleteRates = st == null || pt == null;
      const profitRate = st != null && st > 0 && net != null ? (net / st) * 100 : 0;
      return {
        material: mat,
        quantity: row.quantity,
        salesLineDocument: row.salesLineDocument,
        purchaseRawInMaterialCurrency: row.purchaseRaw,
        listSalesRawInMaterialCurrency: row.listRaw,
        salesTry: st,
        purchaseTry: pt,
        listSalesInDocument: listInDoc,
        profitTry: net,
        profitRate,
        hasIncompleteRates,
      } satisfies SalesProfitabilityComputedRow;
    })
    .sort((a, b) => {
      const ap = a.profitTry ?? -Infinity;
      const bp = b.profitTry ?? -Infinity;
      return bp - ap;
    });
}

export function sumProfitabilityTry(
  rows: SalesProfitabilityComputedRow[],
): { salesTry: number | null; purchaseTry: number | null; profitTry: number | null; profitRate: number; incomplete: boolean } {
  let s = 0;
  let p = 0;
  let incomplete = false;
  for (const r of rows) {
    if (r.salesTry == null || r.purchaseTry == null) incomplete = true;
    if (r.salesTry != null) s += r.salesTry;
    if (r.purchaseTry != null) p += r.purchaseTry;
  }
  if (rows.length === 0) {
    return { salesTry: 0, purchaseTry: 0, profitTry: 0, profitRate: 0, incomplete: false };
  }
  if (incomplete) {
    return { salesTry: s, purchaseTry: p, profitTry: null, profitRate: 0, incomplete: true };
  }
  const profit = s - p;
  const pr = s > 0 ? (profit / s) * 100 : 0;
  return { salesTry: s, purchaseTry: p, profitTry: profit, profitRate: pr, incomplete: false };
}
