'use client';

import './bomEditor.css';

import type { FormEvent } from 'react';
import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { ArrowLeft, Loader2 } from 'lucide-react';

import { createBom } from '@/features/bom/services/bomApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import type { BomLineInput, MaterialResponse, UnitOfMeasureResponse } from '@/types';
import { materialTypeLabel } from '@/features/materials/materialLabels';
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

function formatMoneyTr(n: number): string {
  return '₺' + n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function BomCreateInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const preMaterialId = searchParams.get('materialId')?.trim() ?? '';

  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [units, setUnits] = useState<UnitOfMeasureResponse[]>([]);
  const [loadingRefs, setLoadingRefs] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState('');

  const [finishedMaterialId, setFinishedMaterialId] = useState('');
  const [version, setVersion] = useState('1');
  // Yeni BOM varsayılan olarak ACTIVE (aktif) açılır: üretim tipli malzemenin BOM'u
  // hemen üretim/sipariş onayında kullanılabilsin. Kullanıcı gerekirse Taslak'a çevirebilir.
  const [status, setStatus] = useState('ACTIVE');
  const [baseQty, setBaseQty] = useState('1');
  const [baseUnitId, setBaseUnitId] = useState('');
  const [validFrom, setValidFrom] = useState('');
  const [validTo, setValidTo] = useState('');
  const [revisionNote, setRevisionNote] = useState('');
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

  const [modalOpen, setModalOpen] = useState(false);
  const [modalTarget, setModalTarget] = useState<'mamul' | 'line'>('mamul');
  const [modalLineKey, setModalLineKey] = useState<string | null>(null);

  const matById = useMemo(() => new Map(materials.map((m) => [m.id, m])), [materials]);

  const mamulPool = useMemo(() => filterMaterialsForBomHeader(materials), [materials]);

  const headerMaterial = finishedMaterialId ? matById.get(finishedMaterialId) : undefined;

  const derivedBomCode = useMemo(() => {
    if (!headerMaterial) return '';
    const v = Math.max(1, parseInt(version, 10) || 1);
    return `${headerMaterial.material_number}-R${v}`.slice(0, 40);
  }, [headerMaterial, version]);

  const derivedBomName = useMemo(() => {
    if (!headerMaterial) return '';
    return `${headerMaterial.name} — Reçete`.slice(0, 200);
  }, [headerMaterial]);

  const loadRefs = useCallback(async () => {
    setLoadingRefs(true);
    try {
      const [m, u] = await Promise.all([listMaterials({ limit: 2000 }), listUnitsOfMeasure()]);
      setMaterials(m);
      setUnits(u);
      if (u[0]) {
        setLines((prev) =>
          prev.map((line, idx) =>
            idx === 0 && !line.unit_of_measure_id ? { ...line, unit_of_measure_id: u[0].id } : line,
          ),
        );
      }
    } catch {
      setMaterials([]);
      setUnits([]);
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
    if (!m || !isEligibleBomHeaderMaterial(m)) {
      if (m && !isEligibleBomHeaderMaterial(m)) {
        setFormError(
          'URL ile gelen malzeme reçete başlığı için uygun değil (yarı mamul/mamul, üretim tedarikli, paket/set değil).',
        );
      }
      return;
    }
    setFinishedMaterialId(m.id);
    setBaseUnitId(m.base_unit_of_measure_id);
    setFormError('');
    setLines((prev) =>
      prev.map((l, i) =>
        i === 0 && !l.unit_of_measure_id ? { ...l, unit_of_measure_id: m.base_unit_of_measure_id } : l,
      ),
    );
  }, [preMaterialId, materials]);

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

  function onMamulPicked(m: MaterialResponse) {
    setFinishedMaterialId(m.id);
    setBaseUnitId(m.base_unit_of_measure_id);
    setBaseQty('1');
    setFormError('');
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setFormError('');
    if (!finishedMaterialId.trim() || !derivedBomCode.trim() || !derivedBomName.trim()) {
      setFormError('Üretim malzemesi seçin. Kod ve ad, seçilen malzeme kartından otomatik üretilir.');
      return;
    }
    if (!baseUnitId) {
      setFormError('Seçilen malzemenin kartında baz birim tanımlı olmalıdır.');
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
      const created = await createBom({
        material_id: finishedMaterialId,
        bom_code: derivedBomCode.trim(),
        name: derivedBomName.trim(),
        description: null,
        revision_note: revisionNote.trim() || null,
        valid_from: validFrom.trim() ? validFrom : null,
        valid_to: validTo.trim() ? validTo : null,
        version: Math.max(1, parseInt(version, 10) || 1),
        status,
        base_quantity: baseQty.trim() || '1',
        base_unit_id: baseUnitId,
        lines: payloadLines,
      });
      router.push(`/dashboard/bom/duzenle/${created.id}`);
    } catch (err) {
      setFormError(getAxiosErrorMessage(err as AxiosError));
    } finally {
      setSubmitting(false);
    }
  }

  function openMamulModal() {
    setModalTarget('mamul');
    setModalLineKey(null);
    setModalOpen(true);
  }

  function openLineModal(lineKey: string) {
    setModalTarget('line');
    setModalLineKey(lineKey);
    setModalOpen(true);
  }

  function onPickMaterial(m: MaterialResponse) {
    if (modalTarget === 'mamul') {
      if (!isEligibleBomHeaderMaterial(m)) return;
      onMamulPicked(m);
      return;
    }
    if (modalLineKey) updateLine(modalLineKey, { component_material_id: m.id });
  }

  const lineCount = lines.filter((l) => l.component_material_id).length;

  if (loadingRefs && !materials.length) {
    return (
      <div className="bom-editor flex items-center justify-center py-24 text-[var(--be-text-m)]">
        <Loader2 className="h-8 w-8 animate-spin" />
      </div>
    );
  }

  return (
    <div className="bom-editor min-h-0 w-full">
      <form id="bom-create-form" onSubmit={handleSubmit}>
        <div className="be-page">
          <div className="be-col-main">
            <div>
              <div className="be-page-nav">
                <Link href="/dashboard/materials/paket-ve-recete" className="be-back-btn" aria-label="Geri">
                  <ArrowLeft className="h-4 w-4" />
                </Link>
                <div>
                  <div className="be-page-title">Yeni reçete (BOM)</div>
                  <div className="be-page-meta">
                    <span className={statusPillClass(status)}>● {statusLabel(status)}</span>
                    <span>·</span>
                    <span style={{ color: 'var(--be-text-m)' }}>Taslak kayıt oluşturulacak</span>
                  </div>
                </div>
              </div>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-xl border border-error/20 bg-error/8 px-4 py-3 text-sm text-error"
              >
                {formError}
              </div>
            )}

            <div className="be-card">
              <div className="be-card-hd">
                <div>
                  <div className="be-card-title">Başlık Bilgileri</div>
                  <div className="be-card-sub">Üretim malzemesi ve geçerlilik (kod/ad malzeme kartından gelir)</div>
                </div>
              </div>
              <div className="be-card-body">
                <div style={{ marginBottom: 12 }}>
                  <label className="be-lbl">
                    Üretim malzemesi <span style={{ color: 'var(--be-red)' }}>*</span>
                  </label>
                  <button
                    type="button"
                    className={`be-search-trigger ${headerMaterial ? 'be-filled' : ''}`}
                    onClick={openMamulModal}
                    disabled={loadingRefs}
                  >
                    <span style={{ fontSize: 15 }}>📦</span>
                    <span style={{ flex: 1, textAlign: 'left' }}>
                      {headerMaterial ? (
                        <>
                          <span style={{ fontWeight: 600, color: 'var(--be-text-h)', display: 'block', fontSize: 13 }}>
                            {headerMaterial.name}
                          </span>
                          <span style={{ fontSize: 11, color: 'var(--be-text-m)' }}>
                            {headerMaterial.material_number} · {materialTypeLabel(headerMaterial.material_type)}
                          </span>
                        </>
                      ) : (
                        <span style={{ color: 'var(--be-text-m)', fontSize: 13 }}>
                          Yarı mamul / mamul seçin…
                        </span>
                      )}
                    </span>
                    <span style={{ color: 'var(--be-text-m)', fontSize: 12 }}>🔍</span>
                  </button>
                </div>

                <div className="be-g3">
                  <div>
                    <label className="be-lbl">Durum</label>
                    <select className="be-sel" value={status} onChange={(e) => setStatus(e.target.value)}>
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
                      onChange={(e) => setVersion(e.target.value)}
                    />
                    <div className="be-inp-hint">Kod soneki (ör. -R2) buna bağlı güncellenir</div>
                  </div>
                  <div>
                    <label className="be-lbl">Baz miktar</label>
                    <input
                      className="be-inp"
                      type="number"
                      min={0.001}
                      step={0.001}
                      value={baseQty}
                      onChange={(e) => setBaseQty(e.target.value)}
                    />
                  </div>
                  <div className="be-span2">
                    <label className="be-lbl">Baz birim</label>
                    <div
                      className="be-inp"
                      style={{
                        opacity: headerMaterial ? 1 : 0.7,
                        cursor: 'default',
                        background: 'var(--be-slate-lt)',
                      }}
                    >
                      {headerMaterial
                        ? (() => {
                            const u = units.find((x) => x.id === baseUnitId);
                            return u ? `${u.code} — ${u.name}` : '—';
                          })()
                        : 'Önce üretim malzemesi seçin'}
                    </div>
                    <div className="be-inp-hint">Malzeme ana verisindeki temel birim</div>
                  </div>
                </div>

                <div className="be-divider" style={{ marginTop: 14 }}>
                  Geçerlilik & Notlar
                </div>
                <div className="be-g2">
                  <div>
                    <label className="be-lbl">Geçerlilik Başlangıç</label>
                    <input className="be-inp" type="date" value={validFrom} onChange={(e) => setValidFrom(e.target.value)} />
                  </div>
                  <div>
                    <label className="be-lbl">Geçerlilik Bitiş</label>
                    <input className="be-inp" type="date" value={validTo} onChange={(e) => setValidTo(e.target.value)} />
                    <div className="be-inp-hint">Boş bırakılırsa süresiz geçerlidir</div>
                  </div>
                  <div className="be-span2">
                    <label className="be-lbl">Revizyon Notu</label>
                    <input
                      className="be-inp"
                      value={revisionNote}
                      onChange={(e) => setRevisionNote(e.target.value)}
                      placeholder="İlk oluşturma notu (isteğe bağlı)"
                    />
                  </div>
                </div>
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
                      {lineCount} kalem
                    </span>
                  </div>
                  <div className="be-card-sub">Malzeme seçimi ve miktarlar</div>
                </div>
                <button type="button" className="be-btn be-btn-primary be-btn-sm" onClick={addLine}>
                  ＋ Bileşen Ekle
                </button>
              </div>
              <div className="be-comp-wrap">
                <table className="be-comp-tbl">
                  <thead>
                    <tr>
                      <th style={{ width: 32 }}>#</th>
                      <th>Bileşen Malzeme</th>
                      <th style={{ width: 88 }}>Miktar</th>
                      <th style={{ width: 68 }}>Birim</th>
                      <th style={{ width: 92 }}>Bileşen fire %</th>
                      <th style={{ width: 80 }}>Birim Fiyat</th>
                      <th style={{ width: 36, textAlign: 'center' }}>KRT</th>
                      <th style={{ width: 130 }}>Not</th>
                      <th style={{ width: 30 }} />
                    </tr>
                  </thead>
                  <tbody>
                    {lines.map((l) => {
                      const comp = l.component_material_id ? matById.get(l.component_material_id) : undefined;
                      return (
                        <tr key={l.key}>
                          <td
                            style={{
                              fontSize: 11,
                              color: 'var(--be-text-m)',
                              fontWeight: 700,
                              textAlign: 'center',
                            }}
                          >
                            {l.line_number}
                          </td>
                          <td>
                            <button
                              type="button"
                              className={`be-search-trigger ${comp ? 'be-filled' : ''}`}
                              style={{ height: 32, padding: '0 10px', borderRadius: 8, fontSize: 12 }}
                              onClick={() => openLineModal(l.key)}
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
                            />
                          </td>
                          <td>
                            <select
                              className="be-tbl-sel"
                              style={{ width: 58 }}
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
                          <td>
                            <input
                              className="be-tbl-inp"
                              style={{ width: 58 }}
                              value={l.scrap_rate}
                              onChange={(e) => updateLine(l.key, { scrap_rate: e.target.value })}
                              title="Bileşen fire oranı (%)"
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
                            />
                          </td>
                          <td style={{ textAlign: 'center' }}>
                            <button
                              type="button"
                              className={`be-crit-toggle ${l.is_critical ? 'be-on' : ''}`}
                              onClick={() => updateLine(l.key, { is_critical: !l.is_critical })}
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
                              placeholder="—"
                            />
                          </td>
                          <td>
                            <button type="button" className="be-del-btn" onClick={() => removeLine(l.key)}>
                              ✕
                            </button>
                          </td>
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
                  justifyContent: 'space-between',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                <div style={{ fontSize: 12, color: 'var(--be-text-m)' }}>
                  Tahmini malzeme (fire dahil):{' '}
                  <strong style={{ color: 'var(--be-text-h)' }}>{formatMoneyTr(costs.withScrap)}</strong>
                </div>
                <button type="button" className="be-btn be-btn-sec be-btn-sm" onClick={addLine}>
                  ＋ Bileşen Ekle
                </button>
              </div>
            </div>

            <div className="be-card">
              <div className="be-card-hd">
                <div className="be-card-title">Sonraki adımlar</div>
              </div>
              <div className="be-card-body" style={{ fontSize: 12, color: 'var(--be-text-m)', lineHeight: 1.55 }}>
                Kayıt tamamlandığında ürün ağacı, stok kontrolü ve üretim sekmeleri düzenleme ekranında açılır. Aktif
                reçete için önce bileşenleri ekleyip ardından &quot;Etkinleştir&quot; kullanın.
              </div>
            </div>
          </div>

          <div className="be-col-side">
            <div className="be-card">
              <div className="be-card-hd">
                <div className="be-card-title">Maliyet Özeti</div>
                <span style={{ fontSize: 11, color: 'var(--be-text-m)' }}>1 birim (tahmini)</span>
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
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--be-brand)' }}>Toplam</span>
                <span style={{ fontSize: 18, fontWeight: 700, color: 'var(--be-brand)' }}>
                  {formatMoneyTr(costs.withScrap)}
                </span>
              </div>
            </div>

            <div className="be-card">
              <div className="be-card-hd">
                <div className="be-card-title">Kontrol Listesi</div>
              </div>
              <div className="be-chk-row">
                <div className={`be-chk-icon ${headerMaterial ? 'be-chk-ok' : 'be-chk-err'}`}>
                  {headerMaterial ? '✓' : '✕'}
                </div>
                <div>Üretim malzemesi seçildi</div>
              </div>
              <div className="be-chk-row">
                <div
                  className={`be-chk-icon ${
                    derivedBomCode.trim() && derivedBomName.trim() ? 'be-chk-ok' : 'be-chk-err'
                  }`}
                >
                  {derivedBomCode.trim() && derivedBomName.trim() ? '✓' : '✕'}
                </div>
                <div>Reçete kodu ve adı (malzeme kartından)</div>
              </div>
              <div className="be-chk-row">
                <div className={`be-chk-icon ${baseUnitId ? 'be-chk-ok' : 'be-chk-err'}`}>{baseUnitId ? '✓' : '✕'}</div>
                <div>Baz birim</div>
              </div>
              <div className="be-chk-row">
                <div className={`be-chk-icon ${lineCount > 0 ? 'be-chk-ok' : 'be-chk-warn'}`}>{lineCount > 0 ? '✓' : '!'}</div>
                <div>
                  Bileşen (satır etkinleştirme için en az 1)
                  <div style={{ fontSize: 10.5, color: 'var(--be-text-m)', marginTop: 1 }}>
                    Satırsız da kaydedilebilir (taslak)
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </form>

      <div className="be-save-bar">
        <div style={{ fontSize: 12, color: 'var(--be-text-m)' }}>
          <strong style={{ color: 'var(--be-text-h)' }}>Yeni reçete</strong>
          {derivedBomCode.trim() ? ` · ${derivedBomCode.trim()}` : ''} · {lineCount} bileşen
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Link href="/dashboard/materials/paket-ve-recete" className="be-btn be-btn-sec" style={{ textDecoration: 'none' }}>
            İptal
          </Link>
          <button type="submit" className="be-btn be-btn-primary" disabled={submitting || loadingRefs} form="bom-create-form">
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : 'Oluştur ve aç'}
          </button>
        </div>
      </div>

      <BomMaterialPickerModal
        open={modalOpen}
        title={modalTarget === 'mamul' ? 'Üretim malzemesi seç (yarı mamul / mamul)' : 'Bileşen seç'}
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

export function BomCreateScreen() {
  return (
    <Suspense
      fallback={
        <div className="flex items-center justify-center py-20 text-text-muted">
          <Loader2 className="h-8 w-8 animate-spin" />
        </div>
      }
    >
      <BomCreateInner />
    </Suspense>
  );
}
