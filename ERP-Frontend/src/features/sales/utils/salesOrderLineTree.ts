import type { QuoteWorkspaceLineDraft } from '@/features/sales/utils/quoteSnapshotApply';
import type { SalesOrderHeaderResponse, SalesOrderLineResponse } from '../services/salesApi';

export type SalesOrderLineDisplayRow = {
  line: SalesOrderLineResponse;
  depth: 0 | 1;
  isPackageRoot: boolean;
  /** Yalnızca `PACKAGE_ROOT` satırlarında; alt BOM / paket bileşen sayısı */
  packageChildCount?: number;
};

/** Teklif/sipariş taslak satırları — API `PACKAGE_ROOT` + `PACKAGE_COMPONENT` hiyerarşisi için. */
export type WorkspaceLineDisplayRow = {
  line: QuoteWorkspaceLineDraft;
  depth: 0 | 1;
  isPackageRoot: boolean;
  packageChildCount?: number;
};

export type PackageLineAgg = {
  ordered: number;
  delivered: number;
  invoiced: number;
  open: number;
};

/** Paket üst satırının altındaki faturalanabilir / teslim satırları için özet miktarlar */
export function aggregatePackageChildLines(
  order: SalesOrderHeaderResponse,
  parentLineId: string,
  openQty: (ln: SalesOrderLineResponse) => number,
): PackageLineAgg {
  const children = order.lines.filter((l) => l.parent_line_id === parentLineId);
  return children.reduce(
    (a, ln) => ({
      ordered: a.ordered + Math.max(Number(ln.quantity), 0),
      delivered: a.delivered + Math.max(Number(ln.delivered_quantity), 0),
      invoiced: a.invoiced + Math.max(Number(ln.invoiced_quantity), 0),
      open: a.open + openQty(ln),
    }),
    { ordered: 0, delivered: 0, invoiced: 0, open: 0 },
  );
}

/** Paket biriminde teslim edilmiş adet (bileşenlerden min oran). */
export function rootPackageDeliveredEquivalent(root: SalesOrderLineResponse, order: SalesOrderHeaderResponse): number {
  const rq = Math.max(Number(root.quantity), 0);
  if (rq <= 0) return 0;
  const children = order.lines.filter((l) => l.parent_line_id === root.id && l.line_kind === 'PACKAGE_COMPONENT');
  if (!children.length) return 0;
  let m = Infinity;
  for (const ch of children) {
    const cq = Math.max(Number(ch.quantity), 0);
    if (cq <= 0) continue;
    const del = Math.max(Number(ch.delivered_quantity), 0);
    m = Math.min(m, (del * rq) / cq);
  }
  return m === Infinity ? 0 : m;
}

/** Paket biriminde faturalanan adet (bileşenlerden min oran). */
export function rootPackageInvoicedEquivalent(root: SalesOrderLineResponse, order: SalesOrderHeaderResponse): number {
  const rq = Math.max(Number(root.quantity), 0);
  if (rq <= 0) return 0;
  const children = order.lines.filter((l) => l.parent_line_id === root.id && l.line_kind === 'PACKAGE_COMPONENT');
  if (!children.length) return 0;
  let m = Infinity;
  for (const ch of children) {
    const cq = Math.max(Number(ch.quantity), 0);
    if (cq <= 0) continue;
    m = Math.min(m, (Number(ch.invoiced_quantity) * rq) / cq);
  }
  return m === Infinity ? 0 : m;
}

function sameWorkspaceOrderLogicalRow(q: WorkspaceLineDisplayRow, o: SalesOrderLineDisplayRow): boolean {
  return (
    (q.line.material_id || '').trim() === (o.line.material_id || '').trim() &&
    (q.line.unit_of_measure_id || '').trim() === (o.line.unit_of_measure_id || '').trim() &&
    (q.line.line_kind ?? 'NORMAL').trim() === (o.line.line_kind ?? 'NORMAL').trim()
  );
}

function orderLineSipDelInvStrings(ol: SalesOrderLineResponse, order: SalesOrderHeaderResponse): {
  quantity: string;
  delivered_quantity: string;
  invoiced_quantity: string;
} {
  const hasPkgChildren = order.lines.some(
    (l) => l.parent_line_id === ol.id && l.line_kind === 'PACKAGE_COMPONENT',
  );
  let del = Number(ol.delivered_quantity);
  let inv = Number(ol.invoiced_quantity);
  if (ol.line_kind === 'PACKAGE_ROOT' && hasPkgChildren) {
    del = rootPackageDeliveredEquivalent(ol, order);
    inv = rootPackageInvoicedEquivalent(ol, order);
  }
  return {
    quantity: String(ol.quantity ?? '0'),
    delivered_quantity: Number.isFinite(del) ? String(del) : '',
    invoiced_quantity: Number.isFinite(inv) ? String(inv) : '',
  };
}

/**
 * Teklif taslak satırlarına bağlı sipariş belgesinden sipariş / teslim / faturalanan miktarlarını yazar.
 * Satırlar malzeme + ölçü birimi + satır türü ile eşleştirilir.
 */
export function mergeWorkspaceLinesWithOrderMetrics(
  lines: QuoteWorkspaceLineDraft[],
  order: SalesOrderHeaderResponse,
): QuoteWorkspaceLineDraft[] {
  if (!lines.length) return lines;
  const qRows = workspaceLinesDisplayTree(lines);
  const oRows = salesOrderLinesDisplayTree(order);
  const byKey = new Map(lines.map((l) => [l.key, { ...l }]));

  const zipOk =
    qRows.length === oRows.length && qRows.every((qr, i) => sameWorkspaceOrderLogicalRow(qr, oRows[i]));

  if (zipOk) {
    for (let i = 0; i < qRows.length; i++) {
      const k = qRows[i].line.key;
      const m = orderLineSipDelInvStrings(oRows[i].line, order);
      const cur = byKey.get(k)!;
      byKey.set(k, { ...cur, ...m });
    }
    return lines.map((l) => byKey.get(l.key)!);
  }

  const unused = new Set(oRows.map((_, i) => i));
  for (const qr of qRows) {
    let found = -1;
    for (const i of unused) {
      if (sameWorkspaceOrderLogicalRow(qr, oRows[i])) {
        found = i;
        break;
      }
    }
    if (found < 0) continue;
    unused.delete(found);
    const k = qr.line.key;
    const m = orderLineSipDelInvStrings(oRows[found].line, order);
    const cur = byKey.get(k)!;
    byKey.set(k, { ...cur, ...m });
  }
  return lines.map((l) => byKey.get(l.key)!);
}

/**
 * Sipariş satırlarını paket üst kalem + bileşenler sırasıyla düz liste olarak üretir
 * (sipariş / teslimat / fatura tablolarında ortak ağaç görünümü).
 */
export function salesOrderLinesDisplayTree(order: SalesOrderHeaderResponse): SalesOrderLineDisplayRow[] {
  const rows = [...order.lines].sort((a, b) => a.line_no - b.line_no);
  const rootIds = new Set(rows.filter((l) => l.line_kind === 'PACKAGE_ROOT').map((l) => l.id));
  const childByParent = new Map<string, SalesOrderLineResponse[]>();
  for (const ln of rows) {
    if (!ln.parent_line_id) continue;
    const bucket = childByParent.get(ln.parent_line_id) ?? [];
    bucket.push(ln);
    childByParent.set(ln.parent_line_id, bucket);
  }

  const emittedChildren = new Set<string>();
  const result: SalesOrderLineDisplayRow[] = [];
  for (const ln of rows) {
    if (ln.parent_line_id && rootIds.has(ln.parent_line_id)) {
      if (emittedChildren.has(ln.id)) continue;
      emittedChildren.add(ln.id);
      result.push({ line: ln, depth: 1, isPackageRoot: false });
      continue;
    }
    if (ln.line_kind === 'PACKAGE_ROOT') {
      const children = (childByParent.get(ln.id) ?? []).sort((a, b) => a.line_no - b.line_no);
      result.push({ line: ln, depth: 0, isPackageRoot: true, packageChildCount: children.length });
      for (const ch of children) {
        if (emittedChildren.has(ch.id)) continue;
        emittedChildren.add(ch.id);
        result.push({ line: ch, depth: 1, isPackageRoot: false });
      }
      continue;
    }
    result.push({ line: ln, depth: 0, isPackageRoot: false });
  }
  return result;
}

/**
 * Paket üst satırları varsayılan kapalı: `expandedPackageIds[lineId] === true` ise alt satırlar gösterilir.
 */
export function visibleSalesOrderTreeRows(
  rows: SalesOrderLineDisplayRow[],
  expandedPackageIds: Readonly<Record<string, boolean>>,
): SalesOrderLineDisplayRow[] {
  const out: SalesOrderLineDisplayRow[] = [];
  let hideChildren = false;
  for (const row of rows) {
    if (row.depth === 0) {
      out.push(row);
      hideChildren =
        row.isPackageRoot &&
        // Alt satırı olan paket ana kaleminde bileşenler varsayılan gizli; `true` ise genişler.
        (row.packageChildCount ?? 0) > 0 &&
        !(expandedPackageIds[row.line.id] ?? false);
      continue;
    }
    if (!hideChildren) out.push(row);
  }
  return out;
}

/**
 * Sipariş / teklif formundaki kalemleri (parent_key ile) paket üst + bileşen sırasına dizer.
 */
export function workspaceLinesDisplayTree(rows: QuoteWorkspaceLineDraft[]): WorkspaceLineDisplayRow[] {
  const list = rows;
  const rootKeys = new Set(list.filter((l) => (l.line_kind ?? '').trim() === 'PACKAGE_ROOT').map((l) => l.key));
  const childByParent = new Map<string, QuoteWorkspaceLineDraft[]>();
  for (const ln of list) {
    const pk = (ln.parent_key ?? '').trim();
    if (!pk) continue;
    const bucket = childByParent.get(pk) ?? [];
    bucket.push(ln);
    childByParent.set(pk, bucket);
  }
  const emittedChildren = new Set<string>();
  const result: WorkspaceLineDisplayRow[] = [];
  for (const ln of list) {
    const pKey = (ln.parent_key ?? '').trim();
    if (pKey && rootKeys.has(pKey)) {
      if (emittedChildren.has(ln.key)) continue;
      emittedChildren.add(ln.key);
      result.push({ line: ln, depth: 1, isPackageRoot: false });
      continue;
    }
    if ((ln.line_kind ?? '').trim() === 'PACKAGE_ROOT') {
      const children = [...(childByParent.get(ln.key) ?? [])].sort((a, b) => list.indexOf(a) - list.indexOf(b));
      result.push({ line: ln, depth: 0, isPackageRoot: true, packageChildCount: children.length });
      for (const ch of children) {
        if (emittedChildren.has(ch.key)) continue;
        emittedChildren.add(ch.key);
        result.push({ line: ch, depth: 1, isPackageRoot: false });
      }
      continue;
    }
    result.push({ line: ln, depth: 0, isPackageRoot: false });
  }
  return result;
}

/**
 * Varsayılan: paket alt kalemleri gizli. `expandedLineKeys[lineKey] === true` ise gösterilir.
 */
export function visibleWorkspaceTreeRows(
  rows: WorkspaceLineDisplayRow[],
  expandedPackageKeys: Readonly<Record<string, boolean>>,
): WorkspaceLineDisplayRow[] {
  const out: WorkspaceLineDisplayRow[] = [];
  let hideChildren = false;
  for (const row of rows) {
    if (row.depth === 0) {
      out.push(row);
      hideChildren =
        row.isPackageRoot &&
        (row.packageChildCount ?? 0) > 0 &&
        !(expandedPackageKeys[row.line.key] ?? false);
      continue;
    }
    if (!hideChildren) out.push(row);
  }
  return out;
}
