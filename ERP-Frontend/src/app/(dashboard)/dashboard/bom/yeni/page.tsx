'use client';

import { Suspense, useState, useEffect, useMemo, useCallback, type FormEvent } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { ArrowLeft, Loader2, Plus, Trash2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';

import { createBom } from '@/features/bom/services/bomApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { BomLineInput, MaterialResponse, UnitOfMeasureResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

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

function BomYeniContent() {
  const searchParams = useSearchParams();
  const preMaterialId = searchParams.get('materialId') ?? '';
  const canCreate = true;

  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');
  const [success, setSuccess] = useState('');

  const [materialId, setMaterialId] = useState(preMaterialId);
  const [bomCode, setBomCode] = useState('');
  const [name, setName] = useState('');
  const [version, setVersion] = useState('1');
  const [baseQty, setBaseQty] = useState('1');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([
    {
      key: newLineKey(),
      line_number: 1,
      component_material_id: '',
      quantity: '1',
      unit_of_measure_id: '',
      scrap_rate: '0',
      unit_price_snapshot: '0',
      is_critical: false,
      note: '',
    },
  ]);

  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [m, u] = await Promise.all([listMaterials(), listUnitsOfMeasure()]);
      setMaterials(m);
      setUnits(u);
    } catch {
      /* */
    } finally {
      setLoadingRefs(false);
    }
  }, []);

  useEffect(() => {
    void loadRefs();
  }, [loadRefs]);

  useEffect(() => {
    if (!preMaterialId || !materials.length) return;
    const m = materials.find((x) => x.id === preMaterialId);
    if (m) {
      setMaterialId(m.id);
      setBaseUnitId(m.base_unit_of_measure_id);
    }
  }, [preMaterialId, materials]);

  function onMaterialChange(id: string) {
    setMaterialId(id);
    const m = matById.get(id);
    if (m) {
      setBaseUnitId(m.base_unit_of_measure_id);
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
          unit_of_measure_id: baseUnitId || units[0]?.id || '',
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
    setFormError('');
    setSuccess('');
    if (!canCreate) {
      setFormError('Yetkiniz yok.');
      return;
    }
    if (!materialId.trim() || !bomCode.trim() || !name.trim()) {
      setFormError('Mamul, BOM kodu ve ad zorunludur.');
      return;
    }
    if (!baseUnitId) {
      setFormError('Baz birim seçin.');
      return;
    }
    const payloadLines: BomLineInput[] = [];
    for (const l of lines) {
      if (!l.component_material_id.trim()) continue;
      if (l.component_material_id === materialId) {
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
      const created = await createBom({
        material_id: materialId,
        bom_code: bomCode.trim(),
        name: name.trim(),
        description: null,
        version: Math.max(1, parseInt(version, 10) || 1),
        status: 'DRAFT',
        base_quantity: baseQty.trim() || '1',
        base_unit_id: baseUnitId,
        lines: payloadLines,
      });
      setSuccess('BOM oluşturuldu.');
      window.location.href = `/dashboard/bom/duzenle/${created.id}`;
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
    }
  }

  if (!canCreate) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        BOM oluşturmak için yetkiniz yok.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/bom"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <div>
          <h1 className="text-2xl font-bold text-text-heading">Yeni BOM</h1>
          <p className="mt-1 text-sm text-text-body">Mamul malzeme ve bileşen satırlarını tanımlayın.</p>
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
            <div className="space-y-1.5 sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-800">Mamul malzeme</label>
              <select
                className={selectClass}
                value={materialId}
                onChange={(e) => onMaterialChange(e.target.value)}
                disabled={loadingRefs}
                required
              >
                <option value="">— Seçin —</option>
                {materials.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.material_number} — {m.name}
                  </option>
                ))}
              </select>
            </div>
            <Input label="BOM kodu" value={bomCode} onChange={(e) => setBomCode(e.target.value)} required maxLength={40} />
            <Input label="Ad" value={name} onChange={(e) => setName(e.target.value)} required maxLength={200} />
            <Input
              label="Versiyon"
              type="number"
              min={1}
              value={version}
              onChange={(e) => setVersion(e.target.value)}
            />
            <Input
              label="Baz miktar"
              value={baseQty}
              onChange={(e) => setBaseQty(e.target.value)}
              placeholder="1"
            />
            <div className="space-y-1.5 sm:col-span-2">
              <label className="block text-sm font-semibold text-slate-800">Baz ölçü birimi</label>
              <select
                className={selectClass}
                value={baseUnitId}
                onChange={(e) => setBaseUnitId(e.target.value)}
                disabled={loadingRefs}
                required
              >
                <option value="">— Seçin —</option>
                {units.map((u) => (
                  <option key={u.id} value={u.id}>
                    {u.code} — {u.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
        </Card>

        <Card className="rounded-2xl border-slate-200/90 p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-lg font-semibold text-text-heading">Bileşen satırları</h2>
            <Button type="button" variant="secondary" onClick={addLine}>
              <Plus className="h-4 w-4" />
              Satır ekle
            </Button>
          </div>
          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="min-w-full text-sm">
              <thead className="bg-slate-50 text-left text-slate-600">
                <tr>
                  <th className="px-3 py-2 font-semibold">#</th>
                  <th className="px-3 py-2 font-semibold min-w-[200px]">Bileşen malzeme</th>
                  <th className="px-3 py-2 font-semibold">Miktar</th>
                  <th className="px-3 py-2 font-semibold">Birim</th>
                  <th className="px-3 py-2 font-semibold min-w-[90px]">Birim fiyat</th>
                  <th className="px-3 py-2 font-semibold">Fire %</th>
                  <th className="px-3 py-2 font-semibold text-center">Kritik</th>
                  <th className="px-3 py-2 font-semibold min-w-[120px]">Not</th>
                  <th className="px-3 py-2 w-10" />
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
                      >
                        <option value="">— Seçin —</option>
                        {materials
                          .filter((m) => m.id !== materialId)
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
                      />
                    </td>
                    <td className="px-3 py-2 min-w-[140px]">
                      <select
                        className={selectClass}
                        value={l.unit_of_measure_id}
                        onChange={(e) => updateLine(l.key, { unit_of_measure_id: e.target.value })}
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
                      />
                    </td>
                    <td className="px-3 py-2 w-24">
                      <Input
                        label=""
                        value={l.scrap_rate}
                        onChange={(e) => updateLine(l.key, { scrap_rate: e.target.value })}
                        className="h-10"
                      />
                    </td>
                    <td className="px-3 py-2 text-center">
                      <input
                        type="checkbox"
                        checked={l.is_critical}
                        onChange={(e) => updateLine(l.key, { is_critical: e.target.checked })}
                        className="h-4 w-4 rounded border-border"
                        aria-label="Kritik bileşen"
                      />
                    </td>
                    <td className="px-3 py-2 min-w-[100px]">
                      <input
                        className={selectClass}
                        value={l.note}
                        onChange={(e) => updateLine(l.key, { note: e.target.value })}
                        placeholder="Not"
                      />
                    </td>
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
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>

        <div className="flex justify-end gap-2">
          <Button type="submit" disabled={submitting || loadingRefs}>
            {submitting ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" /> Kaydediliyor…
              </>
            ) : (
              'Oluştur'
            )}
          </Button>
        </div>
      </form>
    </div>
  );
}

export default function BomYeniPage() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20 text-text-muted">Yükleniyor…</div>
      }
    >
      <BomYeniContent />
    </Suspense>
  );
}
