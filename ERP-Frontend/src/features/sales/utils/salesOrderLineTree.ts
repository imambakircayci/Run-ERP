import type { SalesOrderHeaderResponse, SalesOrderLineResponse } from '../services/salesApi';

export type SalesOrderLineDisplayRow = {
  line: SalesOrderLineResponse;
  depth: 0 | 1;
  isPackageRoot: boolean;
  /** Yalnızca `PACKAGE_ROOT` satırlarında; alt BOM / paket bileşen sayısı */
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
      hideChildren = row.isPackageRoot && !(expandedPackageIds[row.line.id] ?? false);
      continue;
    }
    if (!hideChildren) out.push(row);
  }
  return out;
}
