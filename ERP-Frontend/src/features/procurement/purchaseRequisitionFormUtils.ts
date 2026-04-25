import type { BomTreeNode } from '@/types';
import type { PurchaseRequisitionHeaderResponse } from '@/features/procurement/services/procurementApi';
import { cn } from '@/utils/cn';

export const fieldBase =
  'h-8 w-full rounded-lg border border-slate-200/80 bg-white/90 px-2.5 text-xs text-slate-800 shadow-sm shadow-slate-900/5 outline-none transition-all placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60';
export const selectClass = cn('block', fieldBase);
export const inputClass = fieldBase;

export type RequestLine = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  price_source: 'master' | 'revised';
};

export type BundleComponentPricing = {
  material_id: string;
  material_number: string;
  material_name: string;
  quantity: number;
  unit_code: string;
  master_sales_price: number;
  revised_sales_price: string;
};

export function parseNum(value: string): number | null {
  const raw = value.trim();
  if (!raw) return null;
  const stripped = raw.replace(/\s/g, '');
  const hasComma = stripped.includes(',');
  const hasDot = stripped.includes('.');
  let normalized = stripped;
  if (hasComma && hasDot) {
    normalized = stripped.replace(/\./g, '').replace(',', '.');
  } else if (hasComma) {
    normalized = stripped.replace(',', '.');
  }
  const n = Number(normalized);
  return Number.isFinite(n) ? n : null;
}

export function sanitizeDecimalInput(value: string): string {
  const trimmed = value.replace(/\s/g, '');
  let out = '';
  let hasSep = false;
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch >= '0' && ch <= '9') {
      out += ch;
      continue;
    }
    if ((ch === '.' || ch === ',') && !hasSep) {
      out += ',';
      hasSep = true;
    }
  }
  return out;
}

export function formatDecimal(value: string, maxFractionDigits = 4): string {
  const n = parseNum(value);
  if (n == null) return '';
  return n.toLocaleString('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFractionDigits,
  });
}

export function lineTotal(quantity: string, unitPrice: string): number {
  const q = parseNum(quantity) ?? 0;
  const p = parseNum(unitPrice) ?? 0;
  return q * p;
}

export function headerTotalFromApi(h: PurchaseRequisitionHeaderResponse): number {
  return (h.lines ?? []).reduce((sum, l) => {
    const q = Number(l.quantity);
    const p = l.unit_price != null && l.unit_price !== '' ? Number(l.unit_price) : 0;
    const qq = Number.isFinite(q) ? q : 0;
    const pp = Number.isFinite(p) ? p : 0;
    return sum + qq * pp;
  }, 0);
}

export function collectDirectComponents(
  root: BomTreeNode,
): Array<{
  material_id: string;
  material_number: string;
  material_name: string;
  quantity: number;
  unit_of_measure_id: string;
}> {
  return (root.children ?? []).map((child) => ({
    material_id: child.material_id,
    material_number: child.material_number ?? '—',
    material_name: child.material_name ?? '—',
    quantity: parseNum(child.quantity) ?? 0,
    unit_of_measure_id: child.unit_of_measure_id,
  }));
}

export function emptyLine(): RequestLine {
  return {
    key: crypto.randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    quantity: '1',
    unit_price: '',
    price_source: 'master',
  };
}

export function todayIsoDate(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function linesFromServerHeader(h: PurchaseRequisitionHeaderResponse): RequestLine[] {
  const rows = h.lines ?? [];
  if (rows.length === 0) return [emptyLine()];
  return rows.map((l) => ({
    key: crypto.randomUUID(),
    material_id: l.material_id,
    unit_of_measure_id: l.unit_of_measure_id,
    quantity: formatDecimal(String(l.quantity), 3),
    unit_price: l.unit_price != null && l.unit_price !== '' ? formatDecimal(String(l.unit_price), 4) : '',
    price_source: 'master',
  }));
}

export function buildPayload(
  lines: RequestLine[],
  requestDate: string,
  notes: string,
  context?: {
    branchId: string;
    warehouseId: string;
    partnerId: string;
  },
): {
  request_date: string;
  notes: string | null;
  branch_id: string;
  warehouse_id: string;
  partner_id: string | null;
  contact_person: string | null;
  lines: { material_id: string; unit_of_measure_id: string; quantity: number; unit_price: number }[];
} | null {
  const br = context?.branchId?.trim() || '';
  const wh = context?.warehouseId?.trim() || '';
  if (!br || !wh) return null;
  const payloadLines = lines
    .filter((l) => l.material_id && l.unit_of_measure_id)
    .map((l) => {
      const q = parseNum(l.quantity);
      const up = parseNum(l.unit_price);
      return {
        material_id: l.material_id,
        unit_of_measure_id: l.unit_of_measure_id,
        quantity: q ?? 0,
        unit_price: up,
      };
    })
    .filter(
      (l) =>
        l.quantity > 0 &&
        l.unit_price != null &&
        Number.isFinite(l.unit_price) &&
        l.unit_price >= 0,
    )
    .map((l) => ({
      material_id: l.material_id,
      unit_of_measure_id: l.unit_of_measure_id,
      quantity: l.quantity,
      unit_price: l.unit_price!,
    }));
  if (!payloadLines.length) return null;
  const pr = context?.partnerId?.trim() || null;
  return {
    request_date: requestDate,
    notes: notes.trim() || null,
    branch_id: br,
    warehouse_id: wh,
    partner_id: pr,
    contact_person: null,
    lines: payloadLines,
  };
}
