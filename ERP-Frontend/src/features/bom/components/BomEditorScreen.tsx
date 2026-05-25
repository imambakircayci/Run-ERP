'use client';

import './bomEditor.css';

import type { FormEvent } from 'react';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Loader2 } from 'lucide-react';

import {
  activateBom,
  deactivateBom,
  getBom,
  getBomRevisions,
  getBomStockCheck,
  getBomTree,
  patchBom,
  produceBom,
} from '@/features/bom/services/bomApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type {
  BomHeaderResponse,
  BomLineInput,
  BomRevisionEntry,
  BomStockCheckLine,
  BomTreeNode,
  MaterialResponse,
  UnitOfMeasureResponse,
  WarehouseResponse,
} from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import type { AxiosError } from 'axios';

import { BomMaterialPickerModal } from './BomMaterialPickerModal';
import { filterMaterialsForBomHeader, isEligibleBomHeaderMaterial } from '@/features/bom/bomHeaderMaterialFilter';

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

function formatMoneyTr(n: number): string {
  return (
    '₺' +
    n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
  );
}

function statusPillClass(s: string): string {
  if (s === 'ACTIVE') return 'be-s-pill be-s-active';
  if (s === 'PASSIVE') return 'be-s-pill be-s-passive';
  return 'be-s-pill be-s-draft';
}

function statusLabel(s: string): string {
  if (s === 'ACTIVE') return 'Aktif';
  if (s === 'PASSIVE') return 'Pasif';
  return 'Taslak';
}

function dateInputFromIso(d: string | null | undefined): string {
  if (!d) return '';
  return d.length >= 10 ? d.slice(0, 10) : d;
}

function BomTreeBranch({
  node,
  units,
  depth,
}: {
  node: BomTreeNode;
  units: UnitOfMeasureResponse[];
  depth: number;
}) {
  const u = units.find((x) => x.id === node.unit_of_measure_id)?.code ?? '?';
  const hasSub = node.children.length > 0;
  const px = Number(node.unit_price_snapshot ?? 0);
  const qty = Number(node.quantity);
  const sc = Number(node.scrap_rate);
  const lineCost = qty * px * (1 + sc / 100);

  return (
    <div>
      <div className={`be-tree-child ${hasSub ? 'be-has-sub' : ''}`}>
        {node.is_critical ? (
          <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--be-red)', flexShrink: 0 }} />
        ) : (
          <span style={{ width: 7, flexShrink: 0 }} />
        )}
        <span style={{ fontSize: 14 }}>{hasSub ? '📦' : '🔩'}</span>
        <span style={{ fontSize: 10.5, color: 'var(--be-text-m)', flexShrink: 0 }}>{node.material_number}</span>
        <span
          style={{
            flex: 1,
            fontWeight: 600,
            color: 'var(--be-text-h)',
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {node.material_name}
        </span>
        {hasSub && (
          <span style={{ fontSize: 10.5, color: 'var(--be-brand)', fontWeight: 600 }}>alt BOM</span>
        )}
        {Number(node.scrap_rate) > 0 && (
          <span style={{ fontSize: 10.5, color: 'var(--be-orange)' }}>fire {node.scrap_rate}%</span>
        )}
        <span style={{ fontSize: 11, color: 'var(--be-text-m)', whiteSpace: 'nowrap' }}>
          × {node.quantity} {u}
        </span>
        <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--be-text-h)', whiteSpace: 'nowrap' }}>
          {px > 0 ? formatMoneyTr(lineCost) : '—'}
        </span>
      </div>
      {hasSub && (
        <div className="be-sub-children" style={{ marginLeft: Math.min(depth * 6, 24) }}>
          {node.children.map((sub, j) => (
            <BomTreeBranch key={`${sub.material_id}-${sub.line_number}-${j}`} node={sub} units={units} depth={depth + 1} />
          ))}
        </div>
      )}
    </div>
  );
}

function BomTreeView({ tree, units }: { tree: BomTreeNode; units: UnitOfMeasureResponse[] }) {
  const ru = units.find((x) => x.id === tree.unit_of_measure_id)?.code ?? '?';
  return (
    <div>
      <div className="be-tree-root">
        <span style={{ fontSize: 16 }}>📦</span>
        <span style={{ fontSize: 11, color: 'var(--be-text-m)' }}>{tree.material_number}</span>
        <span style={{ flex: 1, fontWeight: 700, color: 'var(--be-text-h)' }}>{tree.material_name}</span>
        <span style={{ fontSize: 11, color: 'var(--be-text-m)' }}>
          × {tree.quantity} {ru}
        </span>
      </div>
      <div className="be-tree-children">
        {tree.children.map((ch, i) => (
          <BomTreeBranch key={`${ch.material_id}-${ch.line_number}-${i}`} node={ch} units={units} depth={1} />
        ))}
      </div>
    </div>
  );
}

function BomEditorInner() {
  const params = useParams();
  const router = useRouter();
  const searchParams = useSearchParams();
  const id = typeof params.id === 'string' ? params.id : '';
  const viewOnly = searchParams.get('view') === 'true';
  const isReadOnly = viewOnly;

  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);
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
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  const [revisionNote, setRevisionNote] = useState('');
  const [finishedMaterialId, setFinishedMaterialId] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([]);
  const [dirty, setDirty] = useState(false);

  const [tree, setTree] = useState<BomTreeNode | null>(null);
  const [treeLoading, setTreeLoading] = useState(false);
  const [tab, setTab] = useState<'tree' | 'produce' | 'history'>('tree');
  const [revisions, setRevisions] = useState<BomRevisionEntry[]>([]);
  const [revLoading, setRevLoading] = useState(false);
  const [stockLines, setStockLines] = useState<BomStockCheckLine[]>([]);
  const [stockLoading, setStockLoading] = useState(false);

  const [produceQty, setProduceQty] = useState('1');
  const [warehouseId, setWarehouseId] = useState('');
  const [produceDate, setProduceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [produceBusy, setProduceBusy] = useState(false);

  const [modalOpen, setModalOpen] = useState(false);
  const [modalTarget, setModalTarget] = useState<'mamul' | 'line'>('mamul');
  const [modalLineKey, setModalLineKey] = useState<string | null>(null);

  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);
  const mamulPool = useMemo(() => filterMaterialsForBomHeader(materials), [materials]);

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setFormError('');
    try {
      const [b, m, u, wh] = await Promise.all([
        getBom(id),
        listMaterials({ limit: 2000 }),
        listUnitsOfMeasure(),
        listWarehouses(true),
      ]);
      setBom(b);
      setMaterials(m);
      setUnits(u);
      setWarehouses(wh);
      const defWh = wh.find((w) => w.is_default) ?? wh[0];
      if (defWh) setWarehouseId(defWh.id);
      setName(b.name);
      setVersion(String(b.version));
      setStatus(b.status);
      setBaseQty(String(b.base_quantity));
      setBaseUnitId(b.base_unit_id);
      setValidFrom(dateInputFromIso(b.valid_from ?? null));
      setValidTo(dateInputFromIso(b.valid_to ?? null));
      setRevisionNote(b.revision_note ?? '');
      setFinishedMaterialId(b.material_id);
      setLines(linesFromResponse(b));
      setDirty(false);
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
      setBom(null);
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id) void load();
  }, [id, load]);

  const loadTree = useCallback(async () => {
    if (!id) return;
    setTreeLoading(true);
    try {
      const t = await getBomTree(id);
      setTree(t);
    } catch {
      setTree(null);
    } finally {
      setTreeLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id && tab === 'tree') void loadTree();
  }, [id, tab, loadTree]);

  const loadRevisions = useCallback(async () => {
    if (!id) return;
    setRevLoading(true);
    try {
      const r = await getBomRevisions(id);
      setRevisions(r);
    } catch {
      setRevisions([]);
    } finally {
      setRevLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (id && tab === 'history') void loadRevisions();
  }, [id, tab, loadRevisions]);

  const refreshStock = useCallback(async () => {
    if (!id) return;
    setStockLoading(true);
    try {
      const rows = await getBomStockCheck(id, produceQty.trim() || '1');
      setStockLines(rows);
    } catch {
      setStockLines([]);
    } finally {
      setStockLoading(false);
    }
  }, [id, produceQty]);

  useEffect(() => {
    if (!id) return;
    void refreshStock();
  }, [id, refreshStock]);

  const costs = useMemo(() => {
    let raw = 0;
    let withScrap = 0;
    for (const l of lines) {
      if (!l.component_material_id) continue;
      const qty = parseFloat(l.quantity) || 0;
      const scrap = parseFloat(l.scrap_rate) || 0;
      const price = parseFloat(l.unit_price_snapshot) || 0;
      const lineRaw = qty * price;
      const lineFire = lineRaw * (scrap / 100);
      raw += lineRaw;
      withScrap += lineRaw + lineFire;
    }
    return { raw, withScrap, scrapVal: withScrap - raw };
  }, [lines]);

  const unitCostDisplay = costs.withScrap;

  const stockShortages = useMemo(
    () => stockLines.filter((s) => !s.sufficient),
    [stockLines],
  );

  function markDirty() {
    if (!isReadOnly) setDirty(true);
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
    markDirty();
  }

  function removeLine(key: string) {
    setLines((prev) => {
      if (prev.length <= 1) return prev;
      const next = prev.filter((l) => l.key !== key);
      return next.map((l, i) => ({ ...l, line_number: i + 1 }));
    });
    markDirty();
  }

  function updateLine(key: string, patch: Partial<LineDraft>) {
    if (!isReadOnly) setDirty(true);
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
    markDirty();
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
    if (!finishedMaterialId) {
      setFormError('Mamul seçin.');
      return;
    }
    const payloadLines: BomLineInput[] = [];
    for (const l of lines) {
      if (!l.component_material_id.trim()) continue;
      if (l.component_material_id === finishedMaterialId) {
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
      const patchPayload: Parameters<typeof patchBom>[1] = {
        name: name.trim(),
        version: Math.max(1, parseInt(version, 10) || 1),
        status: status as 'DRAFT' | 'ACTIVE' | 'PASSIVE',
        base_quantity: baseQty.trim() || '1',
        base_unit_id: baseUnitId,
        lines: payloadLines,
        revision_note: revisionNote.trim() || null,
        valid_from: validFrom.trim() ? validFrom : null,
        valid_to: validTo.trim() ? validTo : null,
      };
      if (finishedMaterialId !== bom.material_id) {
        patchPayload.material_id = finishedMaterialId;
      }
      const updated = await patchBom(id, patchPayload);
      setBom(updated);
      setSuccess('BOM güncellendi.');
      setDirty(false);
      void load();
      void refreshStock();
      void loadTree();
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
      void load();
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
      void load();
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    }
  }

  async function handleProduce() {
    if (!id) return;
    setFormError('');
    setProduceBusy(true);
    try {
      await produceBom(id, { quantity: produceQty.trim() || '1' });
      setSuccess('Üretim hareketleri oluşturuldu.');
      void refreshStock();
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setProduceBusy(false);
    }
  }

  function openMamulModal() {
    if (isReadOnly) return;
    setModalTarget('mamul');
    setModalLineKey(null);
    setModalOpen(true);
  }

  function openLineModal(lineKey: string) {
    if (isReadOnly) return;
    setModalTarget('line');
    setModalLineKey(lineKey);
    setModalOpen(true);
  }

  function onPickMaterial(m: MaterialResponse) {
    if (modalTarget === 'mamul') {
      if (!isEligibleBomHeaderMaterial(m)) return;
      setFinishedMaterialId(m.id);
      if (!isReadOnly) setDirty(true);
      return;
    }
    if (modalLineKey) {
      updateLine(modalLineKey, { component_material_id: m.id });
    }
  }

  function bumpVersion() {
    setVersion(String((parseInt(version, 10) || 1) + 1));
    markDirty();
  }

  const mamul = finishedMaterialId ? matById.get(finishedMaterialId) : undefined;

  if (loading) {
    return (
      <div className="bom-editor flex items-center justify-center py-24 text-[var(--be-text-m)]">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  if (!bom) {
    return (
      <div className="bom-editor rounded-lg border border-border bg-card p-6 text-text-body">
        BOM bulunamadı veya yüklenemedi. {formError && <span className="mt-2 block text-error">{formError}</span>}
      </div>
    );
  }

  const checklistStockOk = stockShortages.length === 0;

  return (
    <div className="bom-editor min-h-0 w-full">
      <form id="bom-editor-form" onSubmit={handleSubmit}>
        <div className="be-page">
          <div className="be-col-main">
            <div>
              <div className="be-page-nav">
                <Link href="/dashboard/materials/paket-ve-recete" className="be-back-btn" aria-label="Geri">
                  <ArrowLeft className="h-4 w-4" />
                </Link>
                <div>
                  <div className="be-page-title">Ürün Ağacı (BOM)</div>
                  <div className="be-page-meta">
                    <span style={{ fontWeight: 600, color: 'var(--be-text-h)' }}>{bom.bom_code}</span>
                    <span>·</span>
                    <span>v{bom.version}</span>
                    <span>·</span>
                    <span className={statusPillClass(status)}>● {statusLabel(status)}</span>
                    <span>·</span>
                    <span>
                      Mamul:{' '}
                      <strong style={{ color: 'var(--be-text-h)' }}>
                        {mamul ? `${mamul.material_number} — ${mamul.name}` : bom.material_id}
                      </strong>
                    </span>
                  </div>
                </div>
              </div>
            </div>

            {(formError || success) && (
              <div
                role="alert"
                className={
                  formError
                    ? 'rounded-xl border border-error/20 bg-error/8 px-4 py-3 text-sm text-error'
                    : 'rounded-xl border border-primary/20 bg-primary/8 px-4 py-3 text-sm text-primary'
                }
              >
                {formError || success}
              </div>
            )}

            <div className="be-card">
              <div className="be-card-hd">
                <div>
                  <div className="be-card-title">Başlık Bilgileri</div>
                  <div className="be-card-sub">Reçete tanımı ve sürüm</div>
                </div>
                {!isReadOnly && (
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="be-btn be-btn-sec be-btn-sm" onClick={bumpVersion}>
                      Yeni Versiyon
                    </button>
                    <button
                      type="button"
                      className="be-btn be-btn-sec be-btn-sm"
                      style={{ color: 'var(--be-text-m)' }}
                      onClick={() => void handleDeactivate()}
                    >
                      Pasifleştir
                    </button>
                  </div>
                )}
              </div>
              <div className="be-card-body">
                <div style={{ marginBottom: 12 }}>
                  <label className="be-lbl">
                    Üretilecek Mamul <span style={{ color: 'var(--be-red)' }}>*</span>
                  </label>
                  <button
                    type="button"
                    className={`be-search-trigger ${mamul ? 'be-filled' : ''}`}
                    onClick={openMamulModal}
                    disabled={isReadOnly}
                  >
                    <span style={{ fontSize: 15 }}>📦</span>
                    <span style={{ flex: 1, textAlign: 'left' }}>
                      {mamul ? (
                        <>
                          <span style={{ fontWeight: 600, color: 'var(--be-text-h)', display: 'block', fontSize: 13 }}>
                            {mamul.name}
                          </span>
                          <span style={{ fontSize: 11, color: 'var(--be-text-m)' }}>
                            {mamul.material_number} · {mamul.material_type}
                          </span>
                        </>
                      ) : (
                        <span style={{ color: 'var(--be-text-m)', fontSize: 13 }}>Mamul seç…</span>
                      )}
                    </span>
                    <span style={{ color: 'var(--be-text-m)', fontSize: 12 }}>🔍</span>
                  </button>
                </div>

                <div className="be-g3">
                  <div>
                    <label className="be-lbl">
                      BOM Kodu <span style={{ color: 'var(--be-red)' }}>*</span>
                    </label>
                    <input className="be-inp" value={bom.bom_code} readOnly disabled title="Kodu değiştirmek için yeni BOM oluşturun" />
                  </div>
                  <div>
                    <label className="be-lbl">
                      Ad <span style={{ color: 'var(--be-red)' }}>*</span>
                    </label>
                    <input
                      className="be-inp"
                      value={name}
                      onChange={(e) => {
                        setName(e.target.value);
                        markDirty();
                      }}
                      disabled={isReadOnly}
                      required
                      maxLength={200}
                    />
                  </div>
                  <div>
                    <label className="be-lbl">Durum</label>
                    <select
                      className="be-sel"
                      value={status}
                      onChange={(e) => {
                        setStatus(e.target.value);
                        markDirty();
                      }}
                      disabled={isReadOnly}
                    >
                      <option value="DRAFT">Taslak</option>
                      <option value="ACTIVE">Aktif</option>
                      <option value="PASSIVE">Pasif</option>
                    </select>
                  </div>
                  <div>
                    <label className="be-lbl">Versiyon</label>
                    <input
                      className="be-inp"
                      type="number"
                      min={1}
                      value={version}
                      onChange={(e) => {
                        setVersion(e.target.value);
                        markDirty();
                      }}
                      disabled={isReadOnly}
                    />
                  </div>
                  <div>
                    <label className="be-lbl">Baz Miktar</label>
                    <input
                      className="be-inp"
                      type="number"
                      min={0.001}
                      step={0.001}
                      value={baseQty}
                      onChange={(e) => {
                        setBaseQty(e.target.value);
                        markDirty();
                      }}
                      disabled={isReadOnly}
                    />
                  </div>
                  <div>
                    <label className="be-lbl">Baz Birim</label>
                    <select
                      className="be-sel"
                      value={baseUnitId}
                      onChange={(e) => {
                        setBaseUnitId(e.target.value);
                        markDirty();
                      }}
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

                <div className="be-divider" style={{ marginTop: 14 }}>
                  Geçerlilik & Notlar
                </div>
                <div className="be-g2">
                  <div>
                    <label className="be-lbl">Geçerlilik Başlangıç</label>
                    <input
                      className="be-inp"
                      type="date"
                      value={validFrom}
                      onChange={(e) => {
                        setValidFrom(e.target.value);
                        markDirty();
                      }}
                      disabled={isReadOnly}
                    />
                  </div>
                  <div>
                    <label className="be-lbl">Geçerlilik Bitiş</label>
                    <input
                      className="be-inp"
                      type="date"
                      value={validTo}
                      onChange={(e) => {
                        setValidTo(e.target.value);
                        markDirty();
                      }}
                      disabled={isReadOnly}
                    />
                    <div className="be-inp-hint">Boş bırakılırsa süresiz geçerlidir</div>
                  </div>
                  <div className="be-span2">
                    <label className="be-lbl">Revizyon Notu</label>
                    <input
                      className="be-inp"
                      value={revisionNote}
                      onChange={(e) => {
                        setRevisionNote(e.target.value);
                        markDirty();
                      }}
                      disabled={isReadOnly}
                      placeholder="Örn. v3: bileşen güncellendi"
                    />
                  </div>
                </div>

                {!isReadOnly && (
                  <div style={{ marginTop: 12, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="be-btn be-btn-sec be-btn-sm" onClick={() => void handleActivate()}>
                      Etkinleştir (tek aktif)
                    </button>
                  </div>
                )}
              </div>
            </div>

            <div className="be-card">
              <div className="be-card-hd">
                <div>
                  <div className="be-card-title">
                    Bileşenler{' '}
                    <span
                      style={{
                        marginLeft: 6,
                        fontSize: 11,
                        fontWeight: 600,
                        background: 'var(--be-brand-lt)',
                        color: 'var(--be-brand)',
                        borderRadius: 99,
                        padding: '2px 8px',
                        border: '1px solid var(--be-brand-mid)',
                      }}
                    >
                      {lines.filter((l) => l.component_material_id).length} kalem
                    </span>
                  </div>
                  <div className="be-card-sub">Her bileşen için miktar ve fire oranı girin</div>
                </div>
                {!isReadOnly && (
                  <button type="button" className="be-btn be-btn-primary be-btn-sm" onClick={addLine}>
                    ＋ Bileşen Ekle
                  </button>
                )}
              </div>
              <div className="be-comp-wrap">
                <table className="be-comp-tbl">
                  <thead>
                    <tr>
                      <th style={{ width: 32 }}>#</th>
                      <th>Bileşen Malzeme</th>
                      <th style={{ width: 88 }}>Miktar</th>
                      <th style={{ width: 68 }}>Birim</th>
                      <th style={{ width: 76 }}>Fire %</th>
                      <th style={{ width: 80 }}>Birim Fiyat</th>
                      <th style={{ width: 36, textAlign: 'center' }} title="Kritik bileşen">
                        KRT
                      </th>
                      <th style={{ width: 130 }}>Not</th>
                      {!isReadOnly && <th style={{ width: 30 }} />}
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => {
                      const comp = l.component_material_id ? matById.get(l.component_material_id) : undefined;
                      return (
                        <tr key={l.key}>
                          <td style={{ fontSize: 11, color: 'var(--be-text-m)', fontWeight: 700, textAlign: 'center' }}>
                            {l.line_number}
                          </td>
                          <td>
                            <button
                              type="button"
                              className={`be-search-trigger ${comp ? 'be-filled' : ''}`}
                              style={{ height: 32, padding: '0 10px', borderRadius: 8, fontSize: 12 }}
                              onClick={() => openLineModal(l.key)}
                              disabled={isReadOnly}
                            >
                              <span style={{ flex: 1, textAlign: 'left' }}>
                                {comp ? (
                                  <>
                                    <span
                                      style={{
                                        fontWeight: 600,
                                        color: 'var(--be-text-h)',
                                        display: 'block',
                                        fontSize: 12,
                                        lineHeight: 1.2,
                                      }}
                                    >
                                      {comp.name}
                                    </span>
                                    <span style={{ fontSize: 10, color: 'var(--be-text-m)' }}>{comp.material_number}</span>
                                  </>
                                ) : (
                                  <span style={{ color: 'var(--be-text-m)', fontSize: 12 }}>Malzeme seç…</span>
                                )}
                              </span>
                              <span style={{ color: 'var(--be-text-m)', fontSize: 11 }}>🔍</span>
                            </button>
                          </td>
                          <td>
                            <input
                              className="be-tbl-inp"
                              style={{ width: 68 }}
                              value={l.quantity}
                              onChange={(e) => updateLine(l.key, { quantity: e.target.value })}
                              disabled={isReadOnly}
                            />
                          </td>
                          <td>
                            <select
                              className="be-tbl-sel"
                              style={{ width: 58 }}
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
                          <td>
                            <input
                              className="be-tbl-inp"
                              style={{ width: 58 }}
                              value={l.scrap_rate}
                              onChange={(e) => updateLine(l.key, { scrap_rate: e.target.value })}
                              disabled={isReadOnly}
                            />
                          </td>
                          <td>
                            <input
                              className="be-tbl-inp"
                              style={{ width: 72 }}
                              type="number"
                              step={0.01}
                              min={0}
                              value={l.unit_price_snapshot}
                              onChange={(e) => updateLine(l.key, { unit_price_snapshot: e.target.value })}
                              disabled={isReadOnly}
                            />
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className={`be-crit-toggle ${l.is_critical ? 'be-on' : ''}`}
                              onClick={() => updateLine(l.key, { is_critical: !l.is_critical })}
                              disabled={isReadOnly}
                              title="Kritik"
                            >
                              {l.is_critical ? '🔴' : '⚪'}
                            </button>
                          </td>
                          <td>
                            <input
                              className="be-tbl-inp"
                              style={{ width: 120 }}
                              value={l.note}
                              onChange={(e) => updateLine(l.key, { note: e.target.value })}
                              disabled={isReadOnly}
                              placeholder="—"
                            />
                          </td>
                          {!isReadOnly && (
                            <td>
                              <button type="button" className="be-del-btn" onClick={() => removeLine(l.key)}>
                                ✕
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <div
                style={{
                  padding: '10px 18px',
                  background: 'var(--be-slate-lt)',
                  borderTop: '1px solid var(--be-border)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12, color: 'var(--be-text-m)' }}>
                  Toplam malzeme maliyeti (fire dahil):{' '}
                  <strong style={{ color: 'var(--be-text-h)' }}>{formatMoneyTr(costs.withScrap)}</strong>
                </div>
                {!isReadOnly && (
                  <button type="button" className="be-btn be-btn-sec be-btn-sm" onClick={addLine}>
                    ＋ Bileşen Ekle
                  </button>
                )}
              </div>
            </div>

            <div className="be-card">
              <div className="be-tab-bar">
                <button
                  type="button"
                  className={`be-tab-btn ${tab === 'tree' ? 'be-active' : ''}`}
                  onClick={() => setTab('tree')}
                >
                  Ürün Ağacı
                </button>
                <button
                  type="button"
                  className={`be-tab-btn ${tab === 'produce' ? 'be-active' : ''}`}
                  onClick={() => setTab('produce')}
                >
                  Üretim
                </button>
                <button
                  type="button"
                  className={`be-tab-btn ${tab === 'history' ? 'be-active' : ''}`}
                  onClick={() => setTab('history')}
                >
                  Revizyon Geçmişi
                </button>
              </div>
              <div className={`be-tab-panel ${tab === 'tree' ? 'be-active' : ''}`} style={{ padding: '16px 18px' }}>
                <div style={{ fontSize: 12, color: 'var(--be-text-m)', marginBottom: 14 }}>
                  Bileşen hiyerarşisi — alt BOM bağlantısı olan malzemeler genişletilebilir
                </div>
                {treeLoading && (
                  <div className="flex items-center gap-2 text-sm text-[var(--be-text-m)]">
                    <Loader2 className="h-4 w-4 animate-spin" /> Yükleniyor…
                  </div>
                )}
                {!treeLoading && tree && <BomTreeView tree={tree} units={units} />}
                {!treeLoading && !tree && <p style={{ fontSize: 13, color: 'var(--be-text-m)' }}>Ağaç yüklenemedi.</p>}
              </div>
              <div className={`be-tab-panel ${tab === 'produce' ? 'be-active' : ''}`}>
                <div style={{ padding: '16px 18px' }}>
                  {stockShortages.length > 0 && (
                    <div className="be-alert-warn" style={{ marginBottom: 14 }}>
                      <span style={{ fontSize: 15 }}>⚠</span>
                      <div>
                        <strong style={{ display: 'block', marginBottom: 2 }}>Stok uyarısı</strong>
                        {stockShortages.slice(0, 4).map((s) => (
                          <div key={s.material_id} style={{ fontSize: 12 }}>
                            {s.material_number ?? s.material_id}: gerekli {s.quantity_needed}, kullanılabilir{' '}
                            {s.available_quantity}
                          </div>
                        ))}
                        {stockShortages.length > 4 && <div style={{ fontSize: 11 }}>…</div>}
                      </div>
                    </div>
                  )}
                  <div className="be-produce-info">
                    <div className="be-pi-tile">
                      <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--be-text-m)', marginBottom: 2 }}>
                        Malzeme Maliyeti / Birim
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--be-brand)' }}>
                        {formatMoneyTr(unitCostDisplay)}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--be-text-m)', marginTop: 1 }}>fire dahil hesap</div>
                    </div>
                    <div className="be-pi-tile">
                      <div style={{ fontSize: 10.5, fontWeight: 600, color: 'var(--be-text-m)', marginBottom: 2 }}>
                        Toplam Maliyet
                      </div>
                      <div style={{ fontSize: 16, fontWeight: 700, color: 'var(--be-brand)' }}>
                        {formatMoneyTr(unitCostDisplay * (parseFloat(produceQty) || 1))}
                      </div>
                      <div style={{ fontSize: 10, color: 'var(--be-text-m)', marginTop: 1 }}>
                        {(parseFloat(produceQty) || 1).toLocaleString('tr-TR')} birim üretim
                      </div>
                    </div>
                  </div>
                  <div className="be-g3" style={{ maxWidth: 520, marginBottom: 14 }}>
                    <div>
                      <label className="be-lbl">Üretim Miktarı</label>
                      <input
                        className="be-inp"
                        type="number"
                        min={1}
                        value={produceQty}
                        onChange={(e) => setProduceQty(e.target.value)}
                      />
                    </div>
                    <div>
                      <label className="be-lbl">Hedef Depo</label>
                      <select
                        className="be-sel"
                        value={warehouseId}
                        onChange={(e) => setWarehouseId(e.target.value)}
                      >
                        {warehouses.map((w) => (
                          <option key={w.id} value={w.id}>
                            {w.name}
                            {w.is_default ? ' (varsayılan)' : ''}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="be-lbl">Üretim Tarihi</label>
                      <input
                        className="be-inp"
                        type="date"
                        value={produceDate}
                        onChange={(e) => setProduceDate(e.target.value)}
                      />
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    <button type="button" className="be-btn be-btn-sec be-btn-sm" onClick={() => void refreshStock()}>
                      {stockLoading ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Stok Kontrol Et'}
                    </button>
                    <button type="button" className="be-btn be-btn-green be-btn-sm" onClick={() => void handleProduce()} disabled={produceBusy}>
                      {produceBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Üretimi Kaydet'}
                    </button>
                  </div>
                  <div className="be-inp-hint" style={{ marginTop: 8 }}>
                    Üretim kaydı stok hareketleri (261 / 131) oluşturur. ACTIVE BOM gereklidir. Depo seçimi bir sonraki
                    sürümde harekete bağlanacaktır.
                  </div>
                </div>
              </div>
              <div className={`be-tab-panel ${tab === 'history' ? 'be-active' : ''}`} style={{ padding: 0 }}>
                {revLoading && (
                  <div style={{ padding: 24, textAlign: 'center' }}>
                    <Loader2 className="mx-auto h-6 w-6 animate-spin text-[var(--be-text-m)]" />
                  </div>
                )}
                {!revLoading &&
                  revisions.map((r, idx) => (
                    <div
                      key={r.id}
                      style={{
                        display: 'flex',
                        alignItems: 'flex-start',
                        gap: 12,
                        padding: '12px 18px',
                        borderBottom: idx < revisions.length - 1 ? '1px solid var(--be-border)' : undefined,
                      }}
                    >
                      <div
                        style={{
                          width: 10,
                          height: 10,
                          borderRadius: '50%',
                          background: idx === 0 ? 'var(--be-brand)' : 'var(--be-text-m)',
                          marginTop: 4,
                          flexShrink: 0,
                        }}
                      />
                      <div style={{ flex: 1 }}>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                          <span style={{ fontSize: 13, fontWeight: 700, color: 'var(--be-text-h)' }}>v{r.version}</span>
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--be-text-b)', marginTop: 3 }}>{r.note ?? '—'}</div>
                        <div style={{ fontSize: 11, color: 'var(--be-text-m)', marginTop: 2 }}>
                          {new Date(r.created_at).toLocaleString('tr-TR')}
                        </div>
                      </div>
                    </div>
                  ))}
                {!revLoading && revisions.length === 0 && (
                  <div style={{ padding: 24, fontSize: 13, color: 'var(--be-text-m)' }}>Henüz revizyon kaydı yok.</div>
                )}
              </div>
            </div>
          </div>

          <div className="be-col-side">
            <div className="be-card">
              <div className="be-card-hd">
                <div className="be-card-title">Maliyet Özeti</div>
                <span style={{ fontSize: 11, color: 'var(--be-text-m)' }}>1 birim üretim</span>
              </div>
              <div className="be-cost-row">
                <span>Malzeme (fire hariç)</span>
                <strong>{formatMoneyTr(costs.raw)}</strong>
              </div>
              <div className="be-cost-row" style={{ color: 'var(--be-orange)' }}>
                <span>+ Fire payı</span>
                <strong>+ {formatMoneyTr(costs.scrapVal)}</strong>
              </div>
              <div className="be-cost-total">
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--be-brand)' }}>Toplam Malzeme</span>
                <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--be-brand)' }}>
                  {formatMoneyTr(costs.withScrap)}
                </span>
              </div>
              <div style={{ padding: '10px 16px', fontSize: 11, color: 'var(--be-text-m)', lineHeight: 1.5 }}>
                Bu tutar yalnızca malzeme maliyetidir. İşçilik ve genel gider bu hesaba dahil değildir.
              </div>
            </div>

            <div className="be-card">
              <div className="be-card-hd">
                <div className="be-card-title">Kontrol Listesi</div>
              </div>
              <div className="be-chk-row">
                <div className="be-chk-icon be-chk-ok">✓</div>
                <div>
                  Mamul tanımlı
                  <div style={{ fontSize: 10.5, color: 'var(--be-text-m)', display: 'block', marginTop: 1 }}>
                    {mamul?.material_number ?? '—'} bağlı
                  </div>
                </div>
              </div>
              <div className="be-chk-row">
                <div className="be-chk-icon be-chk-ok">✓</div>
                <div>
                  BOM kodu var
                  <div style={{ fontSize: 10.5, color: 'var(--be-text-m)', display: 'block', marginTop: 1 }}>
                    {bom.bom_code}
                  </div>
                </div>
              </div>
              <div className="be-chk-row">
                <div className={`be-chk-icon ${lines.some((l) => l.component_material_id) ? 'be-chk-ok' : 'be-chk-err'}`}>
                  {lines.some((l) => l.component_material_id) ? '✓' : '✕'}
                </div>
                <div>
                  Bileşenler tanımlı
                  <div style={{ fontSize: 10.5, color: 'var(--be-text-m)', display: 'block', marginTop: 1 }}>
                    {lines.filter((l) => l.component_material_id).length} kalem
                  </div>
                </div>
              </div>
              <div className="be-chk-row">
                <div className={`be-chk-icon ${status === 'ACTIVE' ? 'be-chk-ok' : 'be-chk-warn'}`}>
                  {status === 'ACTIVE' ? '✓' : '!'}
                </div>
                <div>
                  BOM aktif
                  <div style={{ fontSize: 10.5, color: 'var(--be-text-m)', display: 'block', marginTop: 1 }}>
                    {status === 'ACTIVE' ? 'Üretimde kullanılabilir' : 'Etkinleştir veya taslak'}
                  </div>
                </div>
              </div>
              <div className="be-chk-row">
                <div className={`be-chk-icon ${checklistStockOk ? 'be-chk-ok' : 'be-chk-warn'}`}>
                  {checklistStockOk ? '✓' : '!'}
                </div>
                <div>
                  Stok durumu (yaprak)
                  <div style={{ fontSize: 10.5, color: 'var(--be-text-m)', display: 'block', marginTop: 1 }}>
                    {stockLoading
                      ? 'Kontrol ediliyor…'
                      : checklistStockOk
                        ? 'Yeterli görünüyor'
                        : `${stockShortages.length} kalem eksik`}
                  </div>
                </div>
              </div>
            </div>

            <div className="be-card">
              <div className="be-card-hd">
                <div className="be-card-title">Bileşen Stokları</div>
                <span style={{ fontSize: 11, color: 'var(--be-text-m)' }}>{produceQty.trim() || '1'} birim üretim</span>
              </div>
              <div>
                {stockLines.map((s) => (
                  <div
                    key={s.material_id}
                    style={{
                      padding: '8px 14px',
                      borderBottom: '1px solid var(--be-border)',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: 8,
                      background: s.sufficient ? undefined : 'var(--be-red-lt)',
                    }}
                  >
                    <span
                      style={{
                        fontSize: 12,
                        flex: 1,
                        minWidth: 0,
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {s.material_name ?? s.material_number}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        color: s.sufficient ? 'var(--be-green)' : 'var(--be-red)',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      {s.available_quantity} / {s.quantity_needed}
                      {s.sufficient ? ' ✓' : ' ✗'}
                    </span>
                  </div>
                ))}
                {!stockLoading && stockLines.length === 0 && (
                  <div style={{ padding: 14, fontSize: 12, color: 'var(--be-text-m)' }}>Satır veya stok verisi yok.</div>
                )}
              </div>
            </div>
          </div>
        </div>
      </form>

      {!isReadOnly && (
        <div className="be-save-bar">
          <div style={{ fontSize: 12, color: 'var(--be-text-m)' }}>
            <strong style={{ color: 'var(--be-text-h)' }}>{bom.bom_code}</strong> · v{version} ·{' '}
            {lines.filter((l) => l.component_material_id).length} bileşen ·{' '}
            {dirty ? 'Kaydedilmemiş değişiklikler' : 'Kayıtlı'}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button
              type="button"
              className="be-btn be-btn-sec"
              onClick={() => {
                void load();
                router.push('/dashboard/materials/paket-ve-recete');
              }}
            >
              İptal
            </button>
            <button type="submit" className="be-btn be-btn-primary" disabled={submitting} form="bom-editor-form">
              {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Kaydet'}
            </button>
          </div>
        </div>
      )}

      <BomMaterialPickerModal
        open={modalOpen}
        title={
          modalTarget === 'mamul'
            ? 'Üretim malzemesi seç (yarı mamul / mamul)'
            : 'Bileşen seç'
        }
        materials={
          modalTarget === 'mamul'
            ? mamulPool
            : materials.filter((m) => m.id !== finishedMaterialId)
        }
        units={units}
        excludeDynamicPackages={modalTarget === 'line'}
        onClose={() => setModalOpen(false)}
        onPick={onPickMaterial}
      />
    </div>
  );
}

export function BomEditorScreen() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20 text-text-muted">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      }
    >
      <BomEditorInner />
    </Suspense>
  );
}
