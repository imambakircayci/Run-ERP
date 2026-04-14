'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Loader2, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import { PROCUREMENT_REQUEST_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import { listBomsByMaterial, getBomTree } from '@/features/bom/services/bomApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import type { BomTreeNode, MaterialResponse, UnitOfMeasureResponse } from '@/types';

const selectClass =
  'block h-10 w-full rounded-lg border border-border bg-white px-3 text-sm text-text-heading focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';
const inputClass =
  'h-10 w-full rounded-lg border border-border bg-white px-3 text-sm text-text-heading focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

type RequestLine = {
  key: string;
  material_id: string;
  unit_of_measure_id: string;
  quantity: string;
  unit_price: string;
  price_source: 'master' | 'revised';
};

type BundleComponentPricing = {
  material_id: string;
  material_number: string;
  material_name: string;
  quantity: number;
  unit_code: string;
  master_sales_price: number;
  revised_sales_price: string;
};

function parseNum(value: string): number | null {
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

function sanitizeDecimalInput(value: string): string {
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

function formatDecimal(value: string, maxFractionDigits = 4): string {
  const n = parseNum(value);
  if (n == null) return '';
  return n.toLocaleString('tr-TR', {
    minimumFractionDigits: 0,
    maximumFractionDigits: maxFractionDigits,
  });
}

function lineTotal(quantity: string, unitPrice: string): number {
  const q = parseNum(quantity) ?? 0;
  const p = parseNum(unitPrice) ?? 0;
  return q * p;
}

function collectDirectComponents(root: BomTreeNode): Array<{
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

function emptyLine(): RequestLine {
  return {
    key: crypto.randomUUID(),
    material_id: '',
    unit_of_measure_id: '',
    quantity: '1',
    unit_price: '',
    price_source: 'master',
  };
}

export default function ProcurementTalepPage() {
  const { hasAllPermissions } = usePermissions();
  const can = hasAllPermissions([PROCUREMENT_REQUEST_VIEW]);
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [lines, setLines] = useState<RequestLine[]>([emptyLine()]);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [bundleLoadingByLine, setBundleLoadingByLine] = useState<Record<string, boolean>>({});
  const [bundleComponentsByLine, setBundleComponentsByLine] = useState<
    Record<string, BundleComponentPricing[]>
  >({});

  if (!can) {
    return (
      <div className="rounded-lg border border-neutral-200/90 bg-white p-6 text-text-body">
        Bu sayfa için satınalma talebi yetkisi gerekir.
      </div>
    );
  }

  const materialById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const unitCodeById = useMemo(() => new Map(units.map((u) => [u.id, u.code])), [units]);

  const loadRefs = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const [materialRows, unitRows] = await Promise.all([listMaterials(), listUnitsOfMeasure()]);
      setMaterials(materialRows);
      setUnits(unitRows);
    } catch {
      setError('Malzeme verileri yüklenemedi.');
      setMaterials([]);
      setUnits([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  const loadBundleComponents = useCallback(
    async (lineKey: string, materialId: string) => {
      const selected = materialById.get(materialId);
      if (!selected || !selected.bundle_type) {
        setBundleComponentsByLine((prev) => {
          const next = { ...prev };
          delete next[lineKey];
          return next;
        });
        return;
      }
      setBundleLoadingByLine((prev) => ({ ...prev, [lineKey]: true }));
      try {
        const boms = await listBomsByMaterial(materialId);
        const active = boms.find((b) => b.is_active) ?? boms[0];
        if (!active) {
          setBundleComponentsByLine((prev) => ({ ...prev, [lineKey]: [] }));
          return;
        }
        const tree = await getBomTree(active.id);
        const direct = collectDirectComponents(tree);
        const rows: BundleComponentPricing[] = direct.map((item) => {
          const componentMaterial = materialById.get(item.material_id);
          const masterPrice = parseNum(componentMaterial?.sales_price ?? '') ?? 0;
          return {
            material_id: item.material_id,
            material_number: item.material_number,
            material_name: item.material_name,
            quantity: item.quantity,
            unit_code: unitCodeById.get(item.unit_of_measure_id) ?? '—',
            master_sales_price: masterPrice,
            revised_sales_price: masterPrice.toLocaleString('tr-TR', {
              minimumFractionDigits: 0,
              maximumFractionDigits: 4,
            }),
          };
        });
        setBundleComponentsByLine((prev) => ({ ...prev, [lineKey]: rows }));
      } catch {
        setBundleComponentsByLine((prev) => ({ ...prev, [lineKey]: [] }));
      } finally {
        setBundleLoadingByLine((prev) => ({ ...prev, [lineKey]: false }));
      }
    },
    [materialById, unitCodeById],
  );

  const updateLine = (key: string, patch: Partial<RequestLine>) => {
    setLines((prev) =>
      prev.map((line) => {
        if (line.key !== key) return line;
        const next = { ...line, ...patch };
        if (patch.material_id != null && patch.material_id !== line.material_id) {
          const mat = materialById.get(patch.material_id);
          if (mat) {
            next.unit_of_measure_id = mat.sales_unit_of_measure_id?.trim() || mat.base_unit_of_measure_id;
            next.unit_price = formatDecimal(mat.sales_price, 4);
            next.price_source = 'master';
          } else {
            next.unit_of_measure_id = '';
            next.unit_price = '';
            next.price_source = 'master';
          }
        }
        return next;
      }),
    );
  };

  const addLine = () => setLines((prev) => [...prev, emptyLine()]);

  const removeLine = (key: string) => {
    setLines((prev) => (prev.length <= 1 ? prev : prev.filter((line) => line.key !== key)));
    setBundleComponentsByLine((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setExpanded((prev) => {
      const next = { ...prev };
      delete next[key];
      return next;
    });
  };

  const toggleExpand = (line: RequestLine) => {
    const nextOpen = !expanded[line.key];
    setExpanded((prev) => ({ ...prev, [line.key]: nextOpen }));
    if (nextOpen && line.material_id) {
      void loadBundleComponents(line.key, line.material_id);
    }
  };

  const reviseBundleComponentPrice = (lineKey: string, materialId: string, value: string) => {
    const normalized = sanitizeDecimalInput(value);
    setBundleComponentsByLine((prev) => {
      const rows = prev[lineKey] ?? [];
      const nextRows = rows.map((row) =>
        row.material_id === materialId ? { ...row, revised_sales_price: normalized } : row,
      );
      return { ...prev, [lineKey]: nextRows };
    });
  };

  const commitBundleRevisionToParent = (lineKey: string) => {
    const rows = bundleComponentsByLine[lineKey] ?? [];
    if (!rows.length) return;
    const revised = rows.reduce((sum, row) => {
      const p = parseNum(row.revised_sales_price);
      return sum + row.quantity * (p ?? row.master_sales_price);
    }, 0);
    setLines((prev) =>
      prev.map((line) =>
        line.key === lineKey
          ? {
              ...line,
              unit_price: revised.toLocaleString('tr-TR', {
                minimumFractionDigits: 0,
                maximumFractionDigits: 4,
              }),
              price_source: 'revised',
            }
          : line,
      ),
    );
  };

  const grandTotal = useMemo(
    () => lines.reduce((sum, line) => sum + lineTotal(line.quantity, line.unit_price), 0),
    [lines],
  );

  return (
    <div className="-mx-4 -mb-8 min-h-[calc(100dvh-7rem)] bg-white sm:-mx-6 lg:-mx-8">
      <div className="space-y-5 px-4 py-6 sm:px-6 lg:px-10 lg:py-8">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-neutral-900 sm:text-2xl">
            Satınalma talebi - görüntüle
          </h1>
          <p className="mt-1 max-w-3xl text-sm text-neutral-500">
            Malzeme detaylarını görüntüleyebilir, fiyatları ana verideki satış fiyatından alabilir ve
            paketli malzemelerde bileşen bazlı revizyon ile üst malzeme fiyatını güncelleyebilirsiniz.
          </p>
        </div>

        {error ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
            {error}
          </div>
        ) : null}

        {loading ? (
          <div className="flex items-center gap-2 rounded-lg border border-border bg-slate-50 px-4 py-5 text-sm text-text-muted">
            <Loader2 className="h-4 w-4 animate-spin" />
            Malzeme verileri yükleniyor...
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-slate-50/70 px-4 py-3">
              <p className="text-sm text-text-body">
                Talep satırları: <strong>{lines.length}</strong>
              </p>
              <Button type="button" variant="secondary" size="sm" onClick={addLine}>
                <Plus className="h-4 w-4" />
                Satır ekle
              </Button>
            </div>

            <div className="space-y-3">
              {lines.map((line, index) => {
                const material = line.material_id ? materialById.get(line.material_id) : undefined;
                const isBundle = Boolean(material?.bundle_type);
                const componentRows = bundleComponentsByLine[line.key] ?? [];
                const lineExpanded = Boolean(expanded[line.key]);
                const lineLoading = Boolean(bundleLoadingByLine[line.key]);
                return (
                  <div key={line.key} className="rounded-xl border border-border bg-white shadow-sm">
                    <div className="grid gap-3 px-3 py-3 sm:grid-cols-12">
                      <div className="sm:col-span-1">
                        <button
                          type="button"
                          className="inline-flex h-10 w-10 items-center justify-center rounded-lg border border-border text-text-muted hover:bg-slate-50"
                          onClick={() => toggleExpand(line)}
                          aria-expanded={lineExpanded}
                        >
                          {lineExpanded ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                        </button>
                      </div>
                      <div className="sm:col-span-4">
                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                          Malzeme
                        </label>
                        <select
                          className={selectClass}
                          value={line.material_id}
                          onChange={(e) => updateLine(line.key, { material_id: e.target.value })}
                        >
                          <option value="">Seçin</option>
                          {materials.map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.material_number} - {m.name}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                          Birim
                        </label>
                        <select
                          className={selectClass}
                          value={line.unit_of_measure_id}
                          onChange={(e) => updateLine(line.key, { unit_of_measure_id: e.target.value })}
                        >
                          <option value="">-</option>
                          {units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.code}
                            </option>
                          ))}
                        </select>
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                          Miktar
                        </label>
                        <input
                          className={inputClass}
                          value={line.quantity}
                          inputMode="decimal"
                          onChange={(e) => updateLine(line.key, { quantity: sanitizeDecimalInput(e.target.value) })}
                          onBlur={() =>
                            updateLine(line.key, {
                              quantity: formatDecimal(
                                lines.find((l) => l.key === line.key)?.quantity ?? '',
                                3,
                              ),
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="mb-1 block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                          Birim fiyat
                        </label>
                        <input
                          className={inputClass}
                          value={line.unit_price}
                          inputMode="decimal"
                          onChange={(e) => updateLine(line.key, { unit_price: sanitizeDecimalInput(e.target.value) })}
                          onBlur={() =>
                            updateLine(line.key, {
                              unit_price: formatDecimal(
                                lines.find((l) => l.key === line.key)?.unit_price ?? '',
                                4,
                              ),
                              price_source: 'revised',
                            })
                          }
                        />
                      </div>
                      <div className="sm:col-span-1 flex items-end justify-end">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-rose-700"
                          onClick={() => removeLine(line.key)}
                          disabled={lines.length <= 1}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 border-t border-border px-3 py-2 text-[11px]">
                      <span className="rounded-full bg-slate-100 px-2 py-0.5 text-text-muted">Satır #{index + 1}</span>
                      <span
                        className={`rounded-full px-2 py-0.5 ${
                          line.price_source === 'master'
                            ? 'bg-emerald-50 text-emerald-700'
                            : 'bg-amber-50 text-amber-700'
                        }`}
                      >
                        {line.price_source === 'master' ? 'Fiyat: Ana veri satış fiyatı' : 'Fiyat: Revize'}
                      </span>
                      {isBundle ? (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-indigo-700">
                          Paket: {material?.bundle_type}
                        </span>
                      ) : null}
                      <span className="ml-auto font-semibold text-text-heading">
                        Satır toplam: {lineTotal(line.quantity, line.unit_price).toLocaleString('tr-TR', { maximumFractionDigits: 2 })}
                      </span>
                    </div>

                    {lineExpanded && material ? (
                      <div className="space-y-3 border-t border-border bg-slate-50/40 px-3 py-3">
                        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 text-xs">
                          <p><span className="text-text-muted">Kod:</span> <span className="font-medium">{material.material_number}</span></p>
                          <p><span className="text-text-muted">Ad:</span> <span className="font-medium">{material.name}</span></p>
                          <p><span className="text-text-muted">Tür:</span> <span className="font-medium">{materialTypeLabel(material.material_type)}</span></p>
                          <p><span className="text-text-muted">Ana satış fiyatı:</span> <span className="font-medium">{formatDecimal(material.sales_price, 4)}</span></p>
                        </div>

                        {isBundle ? (
                          <div className="rounded-lg border border-border bg-white p-3">
                            <div className="mb-2 flex items-center justify-between gap-2">
                              <p className="text-sm font-semibold text-text-heading">
                                Paket bileşen fiyat revizyonu
                              </p>
                              <Button
                                type="button"
                                variant="secondary"
                                size="sm"
                                onClick={() => commitBundleRevisionToParent(line.key)}
                                disabled={lineLoading || componentRows.length === 0}
                              >
                                Revizyonu üst malzemeye uygula
                              </Button>
                            </div>
                            {lineLoading ? (
                              <div className="flex items-center gap-2 text-xs text-text-muted">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                Paket bileşenleri yükleniyor...
                              </div>
                            ) : componentRows.length === 0 ? (
                              <p className="text-xs text-text-muted">
                                Bu paket için aktif BOM bileşeni bulunamadı.
                              </p>
                            ) : (
                              <div className="overflow-x-auto">
                                <table className="w-full min-w-[640px] text-xs">
                                  <thead>
                                    <tr className="border-b border-border text-left text-text-muted">
                                      <th className="py-2 pr-2">Bileşen</th>
                                      <th className="py-2 pr-2 text-right">Miktar</th>
                                      <th className="py-2 pr-2 text-right">Ana satış fiyatı</th>
                                      <th className="py-2 pr-2 text-right">Revize fiyat</th>
                                      <th className="py-2 text-right">Toplam etkisi</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {componentRows.map((component) => {
                                      const revised =
                                        parseNum(component.revised_sales_price) ?? component.master_sales_price;
                                      const effect = revised * component.quantity;
                                      return (
                                        <tr key={component.material_id} className="border-b border-border/70">
                                          <td className="py-2 pr-2">
                                            {component.material_number} - {component.material_name}
                                          </td>
                                          <td className="py-2 pr-2 text-right">
                                            {component.quantity.toLocaleString('tr-TR')} {component.unit_code}
                                          </td>
                                          <td className="py-2 pr-2 text-right">
                                            {component.master_sales_price.toLocaleString('tr-TR', {
                                              maximumFractionDigits: 4,
                                            })}
                                          </td>
                                          <td className="py-2 pr-2 text-right">
                                            <input
                                              className={`${inputClass} ml-auto h-8 w-32 text-right`}
                                              value={component.revised_sales_price}
                                              inputMode="decimal"
                                              onChange={(e) =>
                                                reviseBundleComponentPrice(
                                                  line.key,
                                                  component.material_id,
                                                  e.target.value,
                                                )
                                              }
                                              onBlur={() =>
                                                reviseBundleComponentPrice(
                                                  line.key,
                                                  component.material_id,
                                                  formatDecimal(
                                                    (bundleComponentsByLine[line.key] ?? []).find(
                                                      (row) => row.material_id === component.material_id,
                                                    )?.revised_sales_price ?? '',
                                                    4,
                                                  ),
                                                )
                                              }
                                            />
                                          </td>
                                          <td className="py-2 text-right font-semibold text-text-heading">
                                            {effect.toLocaleString('tr-TR', { maximumFractionDigits: 4 })}
                                          </td>
                                        </tr>
                                      );
                                    })}
                                  </tbody>
                                </table>
                              </div>
                            )}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <div className="sticky bottom-0 rounded-lg border border-border bg-white/95 px-4 py-3 shadow-sm backdrop-blur">
              <div className="flex flex-wrap items-center gap-4 text-sm">
                <span className="text-text-muted">Genel toplam</span>
                <strong className="text-lg text-text-heading">
                  {grandTotal.toLocaleString('tr-TR', { maximumFractionDigits: 2 })}
                </strong>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
