'use client';

import { Suspense, useState, useEffect, useMemo, useCallback, type FormEvent } from 'react';
import { useParams, useSearchParams } from 'next/navigation';

import {
  activateBom,
  deactivateBom,
  getBom,
  getBomTree,
  patchBom,
  produceBom,
} from '@/features/bom/services/bomApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { BomHeaderResponse, BomLineInput, BomTreeNode, MaterialResponse, UnitOfMeasureResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';
import Link from 'next/link';
import { ArrowLeft, GitBranch, Loader2, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';

type LineDraft = {
  key: string;
  line_number: number;
  component_material_id: string;
  quantity: string;
  unit_of_measure_id: string;
  scrap_rate: string;
  unit_price_snapshot: string;
  is_critical: boolean;
  note: string;
};

const selectClass =
  'block w-full h-11 px-3 rounded-xl border border-border bg-white text-text-heading text-sm focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary disabled:opacity-60';

function newLineKey() {
  return `line-${Math.random().toString(36).slice(2)}`;
}

function numFromApi(v: string | null | undefined, fallback: string): string {
  if (v == null || v === '') return fallback;
  const n = Number(v);
  return Number.isFinite(n) ? String(n) : fallback;
}

function linesFromResponse(b: BomHeaderResponse): LineDraft[] {
  return b.lines.map((l) => ({
    key: newLineKey(),
    line_number: l.line_number,
    component_material_id: l.component_material_id,
    quantity: String(l.quantity),
    unit_of_measure_id: l.unit_of_measure_id,
    scrap_rate: String(l.scrap_rate),
    unit_price_snapshot:
      l.unit_price_snapshot != null && l.unit_price_snapshot !== ''
        ? numFromApi(l.unit_price_snapshot, '0')
        : '',
    is_critical: Boolean(l.is_critical),
    note: l.note ?? '',
  }));
}

function TreeIndent({ node, depth }: { node: BomTreeNode; depth: number }) {
  const pad = depth * 16;
  return (
    <div className="space-y-1">
      <div
        className="rounded-lg border border-slate-100 bg-slate-50/80 px-3 py-2 text-sm"
        style={{ marginLeft: pad }}
      >
        <span className="font-medium text-text-heading">
          {node.material_number ?? '—'} {node.material_name ? `— ${node.material_name}` : ''}
        </span>
        <span className="ml-2 tabular-nums text-text-body">
          × {node.quantity} (satır {node.line_number})
        </span>
      </div>
      {node.children.map((ch, i) => (
        <TreeIndent key={`${ch.material_id}-${i}`} node={ch} depth={depth + 1} />
      ))}
    </div>
  );
}

function BomDuzenleContent() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = typeof params.id === 'string' ? params.id : '';
  const viewOnly = searchParams.get('view') === 'true';
  const canView = true;
  const canUpdate = true;
  const canProduce = true;
  const isReadOnly = viewOnly || !canUpdate;

  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');

  const [bom, setBom] = useState<BomHeaderResponse | null>(null);
  const [name, setName] = useState('');
  const [version, setVersion] = useState('1');
  const [status, setStatus] = useState('DRAFT');
  const [baseQty, setBaseQty] = useState('1');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([]);

  const [tree, setTree] = useState<BomTreeNode | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [showTree, setShowTree] = useState(false);

  const [produceQty, setProduceQty] = useState('1');
  const [produceBusy, setProduceBusy] = useState(false);

  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setFormError('');
    try {
      const [b, m, u] = await Promise.all([getBom(id), listMaterials(), listUnitsOfMeasure()]);
      setBom(b);
      setMaterials(m);
      setUnits(u);
      setName(b.name);
      setVersion(String(b.version));
      setStatus(b.status);
      setBaseQty(String(b.base_quantity));
      setBaseUnitId(b.base_unit_id);
      setLines(linesFromResponse(b));
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
      setBom(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (canView && id) void load();
  }, [canView, id, load]);

  async function loadTree() {
    if (!id) return;
    setTreeLoading(true);
    setTree(null);
    try {
      const t = await getBomTree(id);
      setTree(t);
      setShowTree(true);
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setTreeLoading(false);
    }
  }

  function addLine() {
    setLines((prev) => {
      const nextNum = prev.length ? Math.max(...prev.map((l) => l.line_number)) + 1 : 1;
      return [
        ...prev,
        {
          key: newLineKey(),
          line_number: nextNum,
          component_material_id: '',
          quantity: '1',
          unit_of_measure_id: units[0]?.id || '',
          scrap_rate: '0',
          unit_price_snapshot: '0',
          is_critical: false,
          note: '',
        },
      ];
    });
  }

  function removeLine(key: string) {
    setLines((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((l) => l.key !== key);
      return next.map((l, i) => ({ ...l, line_number: i + 1 }));
    });
  }

  function updateLine(key: string, patch: Partial<LineDraft>) {
    setLines((prev) =>
      prev.map((l) => {
        if (l.key !== key) return l;
        const next = { ...l, ...patch };
        if (patch.component_material_id != null) {
          const mat = matById.get(patch.component_material_id);
          if (mat) {
            next.unit_price_snapshot = numFromApi(mat.purchase_price, '0');
            const uid = mat.stock_unit_of_measure_id || mat.base_unit_of_measure_id;
            if (uid) next.unit_of_measure_id = uid;
          }
        }
        return next;
      }),
    );
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!id || !bom || isReadOnly) return;
    setFormError('');
    setSuccess('');
    if (!baseUnitId) {
      setFormError('Baz birim seçin.');
      return;
    }
    const mid = bom.material_id;
    const payloadLines: BomLineInput[] = [];
    for (const l of lines) {
      if (!l.component_material_id.trim()) continue;
      if (l.component_material_id === mid) {
        setFormError('Bileşen mamul ile aynı olamaz.');
        return;
      }
      if (!l.unit_of_measure_id) {
        setFormError('Her satırda ölçü birimi seçin.');
        return;
      }
      const snap = Number(l.unit_price_snapshot) || 0;
      payloadLines.push({
        line_number: l.line_number,
        component_material_id: l.component_material_id,
        quantity: l.quantity.trim() || '1',
        unit_of_measure_id: l.unit_of_measure_id,
        scrap_rate: l.scrap_rate.trim() || '0',
        is_critical: l.is_critical,
        note: l.note.trim() || null,
        unit_price_snapshot: snap > 0 ? snap.toFixed(4) : null,
      });
    }

    setSubmitting(true);
    try {
      const updated = await patchBom(id, {
        name: name.trim(),
        version: Math.max(1, parseInt(version, 10) || 1),
        status: status as 'DRAFT' | 'ACTIVE' | 'PASSIVE',
        base_quantity: baseQty.trim() || '1',
        base_unit_id: baseUnitId,
        lines: payloadLines,
      });
      setBom(updated);
      setSuccess('BOM güncellendi.');
      void load();
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
    }
  }

  async function handleActivate() {
    if (!id || isReadOnly) return;
    setFormError('');
    try {
      const b = await activateBom(id);
      setBom(b);
      setStatus(b.status);
      setSuccess('BOM etkinleştirildi.');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    }
  }

  async function handleDeactivate() {
    if (!id || isReadOnly) return;
    setFormError('');
    try {
      const b = await deactivateBom(id);
      setBom(b);
      setStatus(b.status);
      setSuccess('BOM pasifleştirildi.');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    }
  }

  async function handleProduce() {
    if (!id || !canProduce) return;
    setFormError('');
    setProduceBusy(true);
    try {
      await produceBom(id, { quantity: produceQty.trim() || '1' });
      setSuccess('Üretim hareketleri oluşturuldu.');
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setProduceBusy(false);
    }
  }

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfayı görüntülemek için yetkiniz yok.
      </div>
    );
  }

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20 text-text-muted">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (!bom) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        BOM bulunamadı veya yüklenemedi. {formError && <span className="block mt-2 text-error">{formError}</span>}
      </div>
    );
  }

  const mamul = matById.get(bom.material_id);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/bom/liste"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-text-heading">
            {isReadOnly ? 'BOM (görüntüle)' : 'BOM düzenle'}
          </h1>
          <p className="mt-1 text-sm text-text-body">
            {bom.bom_code} — Mamul: {mamul ? `${mamul.material_number} — ${mamul.name}` : bom.material_id}
          </p>
        </div>
      </div>

      {(formError || success) && (
        <div
          className={
            formError
              ? 'rounded-xl bg-error/8 border border-error/20 px-4 py-3 text-sm text-error'
              : 'rounded-xl bg-primary/8 border border-primary/20 px-4 py-3 text-sm text-primary'
          }
          role="alert"
        >
          {formError || success}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-6">
        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">Başlık</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            <Input
              label="Ad"
              value={name}
              onChange={(e) => setName(e.target.value)}
              disabled={isReadOnly}
              required
              maxLength={200}
            />
            <Input
              label="Versiyon"
              type="number"
              min={1}
              value={version}
              onChange={(e) => setVersion(e.target.value)}
              disabled={isReadOnly}
            />
            <div className="space-y-1.5">
              <label className="block text-sm font-semibold text-slate-800">Durum</label>
              <select
                className={selectClass}
                value={status}
                onChange={(e) => setStatus(e.target.value)}
                disabled={isReadOnly}
              >
                <option value="DRAFT">DRAFT</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="PASSIVE">PASSIVE</option>
              </select>
            </div>
            <Input
              label="Baz miktar"
              value={baseQty}
              onChange={(e) => setBaseQty(e.target.value)}
              disabled={isReadOnly}
            />
            <div className="space-y-1.5 sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-800">Baz ölçü birimi</label>
              <select
                className={selectClass}
                value={baseUnitId}
                onChange={(e) => setBaseUnitId(e.target.value)}
                disabled={isReadOnly}
                required
              >
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {!isReadOnly && (
            <div className="flex flex-wrap gap-2 pt-2">
              <Button type="button" variant="secondary" onClick={() => void handleActivate()}>
                Etkinleştir (tek aktif)
              </Button>
              <Button type="button" variant="secondary" onClick={() => void handleDeactivate()}>
                Pasifleştir
              </Button>
            </div>
          )}
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-text-heading">Bileşen satırları</h2>
            {!isReadOnly && (
              <Button type="button" variant="secondary" onClick={addLine}>
                <Plus className="h-4 w-4" />
                Satır ekle
              </Button>
            )}
          </div>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">#</th>
                  <th className="px-3 py-2 font-semibold min-w-[200px]">Bileşen</th>
                  <th className="px-3 py-2 font-semibold">Miktar</th>
                  <th className="px-3 py-2 font-semibold">Birim</th>
                  <th className="px-3 py-2 font-semibold min-w-[90px]">Birim fiyat</th>
                  <th className="px-3 py-2 font-semibold">Fire %</th>
                  <th className="px-3 py-2 font-semibold text-center">Kritik</th>
                  <th className="px-3 py-2 font-semibold min-w-[140px]">Not</th>
                  {!isReadOnly && <th className="px-3 py-2 w-10" />}
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {lines.map((l) => (
                  <tr key={l.key}>
                    <td className="px-3 py-2 tabular-nums text-text-muted">{l.line_number}</td>
                    <td className="px-3 py-2">
                      <select
                        className={selectClass}
                        value={l.component_material_id}
                        onChange={(e) => updateLine(l.key, { component_material_id: e.target.value })}
                        disabled={isReadOnly}
                      >
                        <option value="">— Seçin —</option>
                        {materials
                          .filter((m) => m.id !== bom.material_id)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.material_number} — {m.name}
                            </option>
                          ))}
                      </select>
                    </td>
                    <td className="px-3 py-2 w-28">
                      <Input
                        label=""
                        value={l.quantity}
                        onChange={(e) => updateLine(l.key, { quantity: e.target.value })}
                        className="h-10"
                        disabled={isReadOnly}
                      />
                    </td>
                    <td className="px-3 py-2 min-w-[140px]">
                      <select
                        className={selectClass}
                        value={l.unit_of_measure_id}
                        onChange={(e) => updateLine(l.key, { unit_of_measure_id: e.target.value })}
                        disabled={isReadOnly}
                      >
                        <option value="">—</option>
                        {units.map((u) => (
                          <option key={u.id} value={u.id}>
                            {u.code}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-3 py-2 w-28">
                      <Input
                        label=""
                        type="number"
                        step="0.01"
                        min={0}
                        value={l.unit_price_snapshot}
                        onChange={(e) => updateLine(l.key, { unit_price_snapshot: e.target.value })}
                        className="h-10"
                        disabled={isReadOnly}
                      />
                    </td>
                    <td className="px-3 py-2 w-24">
                      <Input
                        label=""
                        value={l.scrap_rate}
                        onChange={(e) => updateLine(l.key, { scrap_rate: e.target.value })}
                        className="h-10"
                        disabled={isReadOnly}
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={l.is_critical}
                        onChange={(e) => updateLine(l.key, { is_critical: e.target.checked })}
                        disabled={isReadOnly}
                        className="h-4 w-4 rounded border-border"
                        aria-label="Kritik bileşen"
                      />
                    </td>
                    <td className="px-3 py-2 min-w-[120px]">
                      <input
                        className={selectClass}
                        value={l.note}
                        onChange={(e) => updateLine(l.key, { note: e.target.value })}
                        disabled={isReadOnly}
                        placeholder="Not"
                      />
                    </td>
                    {!isReadOnly && (
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          className="rounded-lg p-2 text-error hover:bg-error/10"
                          onClick={() => removeLine(l.key)}
                          disabled={lines.length <= 1}
                          aria-label="Satırı sil"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {!isReadOnly && (
            <div className="flex justify-end">
              <Button type="submit" disabled={submitting}>
                {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Kaydet'}
              </Button>
            </div>
          )}
        </Card>
      </form>

      <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-lg font-semibold text-text-heading flex items-center gap-2">
            <GitBranch className="h-5 w-5 text-primary" />
            Ağaç görünümü
          </h2>
          <Button type="button" variant="secondary" onClick={() => void loadTree()} disabled={treeLoading}>
            {treeLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Yükle / yenile'}
          </Button>
        </div>
        {showTree && tree && <TreeIndent node={tree} depth={0} />}
        {showTree && !tree && !treeLoading && <p className="text-sm text-text-muted">Ağaç yüklenemedi.</p>}
      </Card>

      {canProduce && (
        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <h2 className="text-lg font-semibold text-text-heading">Üretim (261 / 131)</h2>
          <p className="text-sm text-text-body">
            Yalnızca ACTIVE ve satırlı BOM ile çalışır. Stok yetersizse sunucu hata döner.
          </p>
          <div className="flex flex-wrap items-end gap-3">
            <div className="w-40">
              <Input
                label="Miktar"
                value={produceQty}
                onChange={(e) => setProduceQty(e.target.value)}
                disabled={produceBusy}
              />
            </div>
            <Button type="button" onClick={() => void handleProduce()} disabled={produceBusy}>
              {produceBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Üret'}
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}

export default function BomDuzenlePage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20 text-text-muted">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      }
    >
      <BomDuzenleContent />
    </Suspense>
  );
}
