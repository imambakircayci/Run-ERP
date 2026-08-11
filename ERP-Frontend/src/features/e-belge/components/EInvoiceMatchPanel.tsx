'use client';

import { Fragment, useCallback, useEffect, useMemo, useState } from 'react';
import { useRouter } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Building2,
  CheckCircle2,
  FileText,
  Info,
  Loader2,
  Package,
  Plus,
  RotateCcw,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import {
  createFromEInvoice,
  reconcileFromEInvoice,
  fetchIncomingMatchView,
  suggestMaterialMapping,
  saveMaterialMapping,
  answerIncoming,
  type IncomingMatchView,
  type MakLineRow,
  type ReconcileExtraLine,
} from '@/features/e-belge/services/ebelgeApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import type { MaterialResponse, WarehouseResponse } from '@/types';
import { ProcurementSearchableSelect, type ProcurementSelectOption } from '@/features/procurement/ProcurementSearchableSelect';
import { ProcurementConfirmDialog } from '@/features/procurement/ProcurementConfirmDialog';
import A2ReconcilePanel from '@/features/procurement/A2ReconcilePanel';
import { cn } from '@/utils/cn';

// ────────────────────────── Yardımcılar ──────────────────────────

type RowState = 'exact' | 'deviation' | 'new';

function lineState(s: IncomingMatchView['suggestion'][number]): RowState {
  if (!s.matched) return 'new';
  const f = s.flags as { price_match?: boolean; qty_match?: boolean };
  return f.price_match && f.qty_match ? 'exact' : 'deviation';
}

const STATE_META: Record<RowState, { label: string; cls: string; Icon: typeof CheckCircle2 }> = {
  exact: { label: 'Birebir', cls: 'bg-emerald-50 text-emerald-700 border-emerald-200', Icon: CheckCircle2 },
  deviation: { label: 'Sapma', cls: 'bg-amber-50 text-amber-700 border-amber-200', Icon: AlertTriangle },
  new: { label: 'Yeni satır', cls: 'bg-sky-50 text-sky-700 border-sky-200', Icon: Plus },
};

const money = (v: string | undefined, cur = 'TRY') => {
  const n = parseFloat((v || '0').replace(',', '.'));
  if (!Number.isFinite(n)) return v ?? '—';
  return `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${cur === 'TRY' ? '₺' : cur}`;
};

type LineMapping = {
  mode: 'stock' | 'hizmet';
  material_id: string;
  warehouse_id: string;
  unit_price: string;
};

type StepStatus = 'complete' | 'current' | 'upcoming';
type StepDef = { label: string; status: StepStatus };

function StepIndicator({ steps }: { steps: StepDef[] }) {
  return (
    <div className="flex items-center rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
      {steps.map((step, i) => (
        <Fragment key={i}>
          {i > 0 && (
            <div className={cn(
              'mx-1 h-0.5 flex-1 rounded-full transition-colors',
              step.status !== 'upcoming' ? 'bg-emerald-400' : 'bg-slate-200',
            )} />
          )}
          <div className="flex items-center gap-2">
            <div className={cn(
              'flex h-6 w-6 items-center justify-center rounded-full text-[10px] font-bold transition-all',
              step.status === 'complete'
                ? 'bg-emerald-500 text-white'
                : step.status === 'current'
                  ? 'border-2 border-[var(--primary)] bg-[var(--primary)]/10 text-[var(--primary)] ring-2 ring-[var(--primary)]/20'
                  : 'border-2 border-slate-300 bg-white text-slate-400',
            )}>
              {step.status === 'complete' ? <CheckCircle2 className="h-3.5 w-3.5" /> : i + 1}
            </div>
            <span className={cn(
              'text-[11px] font-medium whitespace-nowrap',
              step.status === 'complete'
                ? 'text-emerald-600'
                : step.status === 'current'
                  ? 'font-semibold text-[var(--primary)]'
                  : 'text-slate-400',
            )}>
              {step.label}
            </span>
          </div>
        </Fragment>
      ))}
    </div>
  );
}

// ────────────────────────── Ana bileşen ──────────────────────────

export default function EInvoiceMatchPanel({ uuid, needsGibAccept = false, onClose, onApplied: onAppliedProp }: { uuid: string; needsGibAccept?: boolean; onClose: () => void; onApplied?: () => void }) {
  const [view, setView] = useState<IncomingMatchView | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);

  useEffect(() => {
    setLoading(true);
    setError(null);
    fetchIncomingMatchView(uuid)
      .then(setView)
      .catch(() => setError('Fatura karşılaştırması alınamadı.'))
      .finally(() => setLoading(false));
  }, [uuid]);

  useEffect(() => {
    void Promise.all([
      listMaterials({ limit: 10000 }).catch(() => [] as MaterialResponse[]),
      listWarehouses().catch(() => [] as WarehouseResponse[]),
    ]).then(([m, w]) => {
      setMaterials(m);
      setWarehouses(w);
    });
  }, []);

  const materialOptions = useMemo<ProcurementSelectOption[]>(
    () => materials.map((m) => ({ value: m.id, prefix: m.material_number, title: m.name })),
    [materials],
  );

  const extraMakLines: MakLineRow[] = useMemo(() => {
    if (!view) return [];
    const matchedIds = new Set(view.suggestion.filter((s) => s.matched).map((s) => s.receipt_line_id));
    return view.mak_lines.filter((m) => !matchedIds.has(m.receipt_line_id));
  }, [view]);

  const reload = useCallback(() => {
    setLoading(true);
    fetchIncomingMatchView(uuid)
      .then(setView)
      .catch(() => undefined)
      .finally(() => setLoading(false));
    onAppliedProp?.();
  }, [uuid, onAppliedProp]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (loading) {
    return (
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', minHeight: '50vh', gap: 10, color: 'var(--ink-3)', fontSize: 13 }}>
        <Loader2 className="h-5 w-5 animate-spin" style={{ color: 'var(--primary)' }} /> Fatura yükleniyor…
      </div>
    );
  }

  if (error || !view) {
    return (
      <div className="space-y-3">
        <button type="button" onClick={onClose} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-[12px] font-medium text-slate-600 transition hover:bg-slate-50">
          <ArrowLeft className="h-3.5 w-3.5" /> Geri dön
        </button>
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-[13px] text-rose-700">
          {error || 'Fatura bulunamadı.'}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <button
            type="button"
            onClick={onClose}
            style={{
              height: 32, padding: '0 12px', borderRadius: 8, fontSize: 12, fontWeight: 600,
              background: '#f8fafc', color: 'var(--ink-2)', border: '1px solid var(--border-soft)',
              cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6, fontFamily: 'inherit',
              transition: 'all 0.15s ease',
            }}
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Listeye dön
          </button>
          <div>
            <div style={{ fontSize: 15, fontWeight: 700, color: 'var(--ink)', letterSpacing: '-0.01em' }}>Fatura Eşleştirme</div>
            <div style={{ fontSize: 11, color: 'var(--ink-4)', marginTop: 2 }}>Gelen faturayı satınalma kayıtlarınıza bağlayın</div>
          </div>
        </div>
      </div>

      <MatchPanel
        uuid={uuid}
        view={view}
        needsGibAccept={needsGibAccept}
        extraMakLines={extraMakLines}
        materialOptions={materialOptions}
        materials={materials}
        warehouses={warehouses}
        onApplied={reload}
      />
    </div>
  );
}

// ────────────────────────── Eşleştirme paneli ──────────────────────────

function MatchPanel({
  uuid,
  view,
  needsGibAccept,
  extraMakLines,
  materialOptions,
  materials,
  warehouses,
  onApplied,
}: {
  uuid: string;
  view: IncomingMatchView;
  needsGibAccept: boolean;
  extraMakLines: MakLineRow[];
  materialOptions: ProcurementSelectOption[];
  materials: MaterialResponse[];
  warehouses: WarehouseResponse[];
  onApplied: () => void;
}) {
  const router = useRouter();
  const cur = view.header?.currency || 'TRY';
  const reconcile = view.scenario === 'reconcile';
  const processed = Boolean(view.already_processed);
  // Satıcı yoksa hiçbir eşleştirme/kayıt işlemi yapılamaz — önce tedarikçi kartı oluşturulur.
  const supplierMissing = !view.partner.found && !processed;
  const goCreateSupplier = useCallback(
    () => router.push(`/dashboard/cari/yeni?einvoice=${uuid}`),
    [router, uuid],
  );

  const defaultWh = warehouses[0]?.id ?? '';

  // ── Create modu state: her satır için mode/material/warehouse/qty/price/deleted ──
  const [mapping, setMapping] = useState<Record<number, LineMapping>>(() => {
    const init: Record<number, LineMapping> = {};
    view.lines.forEach((ln, i) => {
      init[i] = {
        mode: 'stock',
        material_id: '',
        warehouse_id: defaultWh,
        unit_price: ln.unit_price || '',
      };
    });
    return init;
  });

  // ── Reconcile extra satırlar için state ──
  const [extraMapping, setExtraMapping] = useState<Record<number, { mode: 'stock' | 'hizmet'; material_id: string; warehouse_id: string }>>({});

  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [confirmKind, setConfirmKind] = useState<'create' | 'reconcile' | null>(null);
  const [autoSuggested, setAutoSuggested] = useState<Record<number, boolean>>({});

  // Otomatik malzeme önerisi: create modunda her satır için önceki eşleşmeleri ara
  useEffect(() => {
    if (view.scenario !== 'create' || view.lines.length === 0 || materials.length === 0) return;
    let cancelled = false;
    const suggest = async () => {
      for (let i = 0; i < view.lines.length; i++) {
        const ln = view.lines[i];
        const code = ln.seller_item_code || undefined;
        const name = ln.name || undefined;
        if (!code && !name) continue;
        try {
          const suggestions = await suggestMaterialMapping(code, name);
          if (cancelled) return;
          if (suggestions.length > 0 && suggestions[0].our_material_id) {
            const mat = materials.find((m) => m.id === suggestions[0].our_material_id);
            if (mat) {
              setMapping((prev) => {
                if (prev[i]?.material_id) return prev;
                return { ...prev, [i]: { ...prev[i], material_id: mat.id, mode: 'stock' } };
              });
              setAutoSuggested((prev) => ({ ...prev, [i]: true }));
            }
          }
        } catch { /* ignore */ }
      }
    };
    void suggest();
    return () => { cancelled = true; };
  }, [view.scenario, view.lines, materials]);

  const setLine = (i: number, patch: Partial<LineMapping>) =>
    setMapping((m) => ({ ...m, [i]: { ...m[i], ...patch } }));

  const setExtra = (i: number, patch: Partial<{ mode: 'stock' | 'hizmet'; material_id: string; warehouse_id: string }>) =>
    setExtraMapping((m) => ({ ...m, [i]: { ...(m[i] || { mode: 'hizmet', material_id: '', warehouse_id: defaultWh }), ...patch } }));

  // ── Create hazırlık ──
  const activeLines = useMemo(() => view.lines.map((_, i) => i), [view.lines]);
  const createReady = useMemo(() => {
    if (processed || !view.partner.found || activeLines.length === 0) return false;
    return activeLines.every((i) => {
      const m = mapping[i];
      if (m.mode === 'hizmet') return true;
      return m.material_id && m.warehouse_id;
    });
  }, [processed, view.partner.found, activeLines, mapping]);

  async function handleCreate() {
    if (!createReady) return;
    setBusy(true);
    setNotice(null);
    try {
      const lines = activeLines.map((i) => {
        const m = mapping[i];
        const ln = view.lines[i];
        const priceOrig = parseFloat((ln.unit_price || '0').replace(',', '.'));
        const priceOverride = parseFloat((m.unit_price || '0').replace(',', '.'));
        return {
          incoming_index: i,
          mode: m.mode as 'stock' | 'hizmet',
          material_id: m.mode === 'stock' ? m.material_id : null,
          warehouse_id: m.mode === 'stock' ? m.warehouse_id : null,
          quantity_override: null,
          unit_price_override: Number.isFinite(priceOverride) && priceOverride !== priceOrig ? priceOverride : null,
        };
      });
      // Önce kaydı oluştur; kayıt başarısız olursa fatura GİB'de KABUL EDİLMEZ,
      // beklemede kalır (kullanıcı vazgeçmiş gibi). Kabul yalnız eşleştirme
      // başarıyla bittikten sonra gönderilir.
      const r = await createFromEInvoice(uuid, { partner_id: view.partner.id, lines });
      if (needsGibAccept) {
        await answerIncoming(uuid, 'KABUL', 'Eşleştirme ile kabul edildi');
      }
      setNotice({
        kind: 'ok',
        text: needsGibAccept
          ? `Kayıt oluşturuldu ve fatura kabul edildi: ${r.document_no || r.receipt_id || r.invoice_no || ''}`
          : `Oluşturuldu: ${r.document_no || r.receipt_id || r.invoice_no || ''}`,
      });
      // Başarılı işlem sonrası malzeme eşleştirmelerini kaydet
      for (const i of activeLines) {
        const m = mapping[i];
        if (m.mode !== 'stock' || !m.material_id) continue;
        const ln = view.lines[i];
        const mat = materialOptions.find((o) => o.value === m.material_id);
        saveMaterialMapping({
          supplier_material_code: ln.seller_item_code || null,
          supplier_material_name: ln.name || null,
          our_material_id: m.material_id,
          our_material_code: mat?.prefix || null,
          our_material_name: mat?.title || null,
          partner_id: view.partner.id,
          partner_name: view.partner.name || view.header?.supplier_name || null,
        }).catch(() => {});
      }
      onApplied();
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setNotice({ kind: 'err', text: msg ? `Hata: ${msg}` : 'İşlem başarısız.' });
    } finally {
      setBusy(false);
      setConfirmKind(null);
    }
  }

  // ── Reconcile (Senaryo A) ──
  // Birden çok aday mal kabul varsa kullanıcı hangisiyle eşleşeceğini seçer.
  const [selectedReceiptId, setSelectedReceiptId] = useState<string | null>(
    view.candidates.length === 1 ? view.candidates[0].receipt_id : null,
  );
  const singleReceipt = useMemo(
    () => view.candidates.find((c) => c.receipt_id === selectedReceiptId) ?? null,
    [view.candidates, selectedReceiptId],
  );
  const reconcileMatches = useMemo(() => {
    if (!singleReceipt) return [] as { incoming_index: number; receipt_line_id: string }[];
    const ids = new Set(singleReceipt.lines.map((l) => l.receipt_line_id));
    return view.suggestion
      .filter((s) => s.matched && s.receipt_line_id && ids.has(s.receipt_line_id))
      .map((s) => ({ incoming_index: s.incoming_index, receipt_line_id: s.receipt_line_id as string }));
  }, [singleReceipt, view.suggestion]);

  // Eşleşmeyen e-fatura satırları (extra)
  const unmatchedIncoming = useMemo(() => {
    const matchedIdx = new Set(reconcileMatches.map((m) => m.incoming_index));
    return view.lines.map((_, i) => i).filter((i) => !matchedIdx.has(i));
  }, [view.lines, reconcileMatches]);

  // Reconcile modunda eşleşmeyen satırlar için de otomatik öneri
  const [extraAutoSuggested, setExtraAutoSuggested] = useState<Record<number, boolean>>({});
  useEffect(() => {
    if (view.scenario !== 'reconcile' || unmatchedIncoming.length === 0 || materials.length === 0) return;
    let cancelled = false;
    const suggest = async () => {
      for (const i of unmatchedIncoming) {
        const ln = view.lines[i];
        const code = ln?.seller_item_code || undefined;
        const name = ln?.name || undefined;
        if (!code && !name) continue;
        try {
          const suggestions = await suggestMaterialMapping(code, name);
          if (cancelled) return;
          if (suggestions.length > 0 && suggestions[0].our_material_id) {
            const mat = materials.find((m) => m.id === suggestions[0].our_material_id);
            if (mat) {
              setExtraMapping((prev) => {
                if (prev[i]?.material_id) return prev;
                return { ...prev, [i]: { mode: 'stock', material_id: mat.id, warehouse_id: defaultWh } };
              });
              setExtraAutoSuggested((prev) => ({ ...prev, [i]: true }));
            }
          }
        } catch { /* ignore */ }
      }
    };
    void suggest();
    return () => { cancelled = true; };
  }, [view.scenario, unmatchedIncoming, view.lines, materials, defaultWh]);

  const reconcileReady = useMemo(() => {
    if (processed || !singleReceipt || reconcileMatches.length === 0) return false;
    // Extra satırlarda stok olanlar için malzeme+depo kontrolü
    for (const i of unmatchedIncoming) {
      const em = extraMapping[i];
      if (em?.mode === 'stock' && (!em.material_id || !em.warehouse_id)) return false;
    }
    return true;
  }, [processed, singleReceipt, reconcileMatches, unmatchedIncoming, extraMapping]);

  const stepsDone = notice?.kind === 'ok' || processed;
  const matchSteps: StepDef[] = reconcile
    ? [
        { label: 'Fatura Bilgileri', status: 'complete' },
        { label: 'Mal Kabul Seçimi', status: supplierMissing ? 'upcoming' : selectedReceiptId ? 'complete' : 'current' },
        { label: 'Kalem Eşleştirme', status: supplierMissing ? 'upcoming' : stepsDone ? 'complete' : selectedReceiptId ? (reconcileReady ? 'complete' : 'current') : 'upcoming' },
        { label: 'Onay', status: supplierMissing ? 'upcoming' : stepsDone ? 'complete' : reconcileReady ? 'current' : 'upcoming' },
      ]
    : [
        { label: 'Fatura Bilgileri', status: 'complete' },
        { label: 'Malzeme Eşleme', status: supplierMissing ? 'upcoming' : stepsDone ? 'complete' : createReady ? 'complete' : 'current' },
        { label: 'Onay', status: supplierMissing ? 'upcoming' : stepsDone ? 'complete' : createReady ? 'current' : 'upcoming' },
      ];

  async function handleReconcile() {
    if (!reconcileReady || !singleReceipt) return;
    setBusy(true);
    setNotice(null);
    try {
      const extra_lines: ReconcileExtraLine[] = unmatchedIncoming.map((i) => {
        const em = extraMapping[i] || { mode: 'hizmet' as const, material_id: '', warehouse_id: '' };
        return {
          incoming_index: i,
          mode: em.mode,
          material_id: em.mode === 'stock' ? em.material_id : null,
          warehouse_id: em.mode === 'stock' ? em.warehouse_id : null,
        };
      });
      // Önce faturalandır; başarısız olursa fatura GİB'de KABUL EDİLMEZ, beklemede
      // kalır. Kabul yalnız eşleştirme başarıyla bittikten sonra gönderilir.
      const r = await reconcileFromEInvoice(uuid, {
        receipt_id: singleReceipt.receipt_id,
        matches: reconcileMatches,
        extra_lines: extra_lines.length > 0 ? extra_lines : undefined,
      });
      if (needsGibAccept) {
        await answerIncoming(uuid, 'KABUL', 'Eşleştirme ile kabul edildi');
      }
      setNotice({
        kind: 'ok',
        text: needsGibAccept
          ? `Faturalandı ve fatura kabul edildi: ${r.document_no || r.receipt_id}`
          : `Faturalandı: ${r.document_no || r.receipt_id}`,
      });
      // Eşleşen + extra satırlar için malzeme mapping kaydet
      for (const rm of reconcileMatches) {
        const ln = view.lines[rm.incoming_index];
        const sug = view.suggestion.find((s) => s.incoming_index === rm.incoming_index);
        const mak = sug?.matched && sug.mak_index != null ? view.mak_lines[sug.mak_index] : null;
        if (mak?.material_id) {
          saveMaterialMapping({
            supplier_material_code: ln?.seller_item_code || null,
            supplier_material_name: ln?.name || null,
            our_material_id: mak.material_id,
            our_material_code: mak.material_code || null,
            our_material_name: mak.material_name || null,
            partner_id: view.partner.id,
            partner_name: view.partner.name || view.header?.supplier_name || null,
          }).catch(() => {});
        }
      }
      for (const i of unmatchedIncoming) {
        const em = extraMapping[i];
        if (em?.mode === 'stock' && em.material_id) {
          const ln = view.lines[i];
          const mat = materialOptions.find((o) => o.value === em.material_id);
          saveMaterialMapping({
            supplier_material_code: ln?.seller_item_code || null,
            supplier_material_name: ln?.name || null,
            our_material_id: em.material_id,
            our_material_code: mat?.prefix || null,
            our_material_name: mat?.title || null,
            partner_id: view.partner.id,
            partner_name: view.partner.name || view.header?.supplier_name || null,
          }).catch(() => {});
        }
      }
      onApplied();
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setNotice({ kind: 'err', text: msg ? `Hata: ${msg}` : 'İşlem başarısız.' });
    } finally {
      setBusy(false);
      setConfirmKind(null);
    }
  }

  return (
    <div className="space-y-4">
      {notice ? (
        <div className={cn('rounded-xl border px-4 py-2.5 text-[13px] font-medium', notice.kind === 'ok' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-rose-200 bg-rose-50 text-rose-700')}>
          {notice.text}
        </div>
      ) : null}

      {!processed && <StepIndicator steps={matchSteps} />}

      {/* Kabul uyarısı — fatura henüz GİB'den yanıtlanmadıysa */}
      {needsGibAccept && !processed ? (
        <div className="flex items-start gap-2.5 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3">
          <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-emerald-600" />
          <div className="text-[12px] leading-relaxed text-emerald-800">
            <strong>Bu fatura eşleştirme tamamlanınca GİB&apos;de KABUL edilecek.</strong>{' '}
            Eşleştirmeden vazgeçerseniz (Listeye dön) fatura kabul edilmez, beklemede kalır.
          </div>
        </div>
      ) : null}

      {/* Kılavuz şerit — kullanıcıya senaryoyu ve ne yapması gerektiğini anlatır */}
      {!processed ? (
        <div className={cn(
          'flex items-start gap-3 rounded-xl border px-4 py-3',
          reconcile ? 'border-indigo-200 bg-indigo-50/60' : 'border-sky-200 bg-sky-50/60',
        )}>
          <div className={cn(
            'flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-lg',
            reconcile ? 'bg-indigo-100 text-indigo-600' : 'bg-sky-100 text-sky-600',
          )}>
            {reconcile ? <Package className="h-4 w-4" /> : <Plus className="h-4 w-4" />}
          </div>
          <div className="min-w-0 flex-1">
            <div className={cn('text-[12.5px] font-semibold', reconcile ? 'text-indigo-800' : 'text-sky-800')}>
              {reconcile
                ? 'Bu tedarikçiden bekleyen mal kabul bulundu — faturayı onunla eşleştirin'
                : 'Bu fatura için mal kabul yok — kalemleri eşleyip yeni kayıt oluşturun'}
            </div>
            <div className={cn('mt-0.5 text-[11.5px] leading-relaxed', reconcile ? 'text-indigo-600/90' : 'text-sky-600/90')}>
              {reconcile
                ? 'Eşleşen kalemler otomatik işaretlendi. Aşağıdaki tabloları kontrol edip "Eşleştirmeyi Uygula" ile mal kabulü faturalayın.'
                : 'Her fatura kalemi için Stok/Hizmet türünü ve karşılık gelen malzemeyi seçin. Daha önce eşlediğiniz malzemeler otomatik doldurulur. Sonra "Kayıt Oluştur"a basın.'}
            </div>
          </div>
        </div>
      ) : (
        <div className="flex items-center gap-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 text-[12px] text-slate-600">
          <Info className="h-4 w-4 flex-shrink-0 text-slate-400" />
          Bu fatura zaten işlenmiş ({view.already_processed}). Yalnızca görüntüleme modundasınız.
        </div>
      )}

      {/* Fatura başlığı */}
      <div className="flex items-start gap-4 rounded-xl border border-slate-200 bg-gradient-to-br from-slate-50 via-white to-slate-50/50 p-4 shadow-sm">
        <div className="flex h-11 w-11 flex-shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
          <FileText className="h-5 w-5" />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2.5">
            <h2 className="font-mono text-lg font-bold tracking-tight text-slate-900">{view.header?.invoice_no || '—'}</h2>
            <span className={cn('rounded-lg border px-2.5 py-0.5 text-[10.5px] font-semibold', reconcile ? 'border-indigo-200 bg-indigo-50 text-indigo-700' : 'border-sky-200 bg-sky-50 text-sky-700')}>
              {reconcile ? 'Mal kabul mevcut' : 'Yeni kayıt'}
            </span>
            {cur !== 'TRY' ? (
              <span className="rounded-lg border border-violet-200 bg-violet-50 px-2 py-0.5 text-[10.5px] font-semibold text-violet-700">
                {cur}
              </span>
            ) : null}
            {processed ? (
              <span className="rounded-lg border border-slate-200 bg-slate-100 px-2.5 py-0.5 text-[10.5px] font-semibold text-slate-500">
                İşlenmiş: {view.already_processed}
              </span>
            ) : null}
          </div>
          <div className="mt-1.5 flex items-center gap-1.5 text-[12.5px] text-slate-500">
            <Building2 className="h-3.5 w-3.5 text-slate-400" />
            {view.header?.supplier_name || '—'} · VKN {view.partner.vkn || '—'} · {view.header?.issue_date || '—'}
          </div>
          <div className="mt-1 text-[12px]">
            {view.partner.found ? (
              <span className="inline-flex items-center gap-1.5 text-emerald-600">
                <CheckCircle2 className="h-3.5 w-3.5" /> Cari bulundu: {view.partner.name}
              </span>
            ) : (
              <span className="inline-flex items-center gap-1.5 text-amber-600">
                <AlertTriangle className="h-3.5 w-3.5" /> Bu VKN için cari kartı bulunamadı.
              </span>
            )}
          </div>
        </div>
        <div className="flex-shrink-0 rounded-xl border border-slate-100 bg-white px-4 py-2.5 text-right shadow-sm">
          <div className="text-[10.5px] uppercase tracking-wide text-slate-400">Ödenecek</div>
          <div className="font-mono text-xl font-bold text-[var(--primary-strong)]">
            {money(view.header?.payable_amount, cur)}
          </div>
        </div>
      </div>

      {/* ═══ SATICI KONTROLÜ — cari yoksa tüm işlemler kilitli ═══ */}
      {supplierMissing ? (
        <div className="rounded-2xl border border-amber-200 bg-gradient-to-b from-amber-50/80 to-white p-8 text-center">
          <div className="mx-auto flex h-14 w-14 animate-pulse items-center justify-center rounded-full bg-amber-100 ring-4 ring-amber-100/50">
            <UserPlus className="h-7 w-7 text-amber-600" />
          </div>
          <h3 className="mt-4 text-[16px] font-bold text-slate-800">Tedarikçi Kartı Gerekli</h3>
          <p className="mx-auto mt-2 max-w-md text-[12.5px] leading-relaxed text-slate-500">
            <span className="font-semibold text-slate-700">{view.header?.supplier_name || 'Bu tedarikçi'}</span>{' '}
            (VKN {view.partner.vkn || '—'}) henüz sisteminizde kayıtlı değil. Bu faturayı eşleştirmek
            veya kayıt oluşturmak için önce cari kartını oluşturmanız gerekir. Faturadaki bilgiler
            otomatik olarak forma aktarılacak.
          </p>
          <button
            type="button"
            onClick={goCreateSupplier}
            className="mt-5 inline-flex items-center gap-2 rounded-xl bg-amber-600 px-6 py-3 text-[14px] font-bold text-white shadow-md transition hover:bg-amber-700 hover:shadow-lg active:scale-[0.98]"
          >
            <UserPlus className="h-5 w-5" /> Tedarikçi Kartı Oluştur
          </button>
          <div className="mx-auto mt-3 flex max-w-xs items-center justify-center gap-1.5 text-[11px] text-slate-400">
            <ArrowRight className="h-3 w-3 flex-shrink-0" />
            Tedarikçiyi kaydettikten sonra bu faturanın eşleştirme ekranına otomatik dönersiniz.
          </div>
        </div>
      ) : null}

      {/* Senaryo A2 — faturalı mal kabulle mutabakat (üstte, opsiyonel) */}
      {view.partner.found && !processed ? (
        <A2ReconcilePanel
          uuid={uuid}
          partnerId={view.partner.id}
          materialOptions={materialOptions}
          warehouses={warehouses}
          currency={cur}
          onApplied={onApplied}
        />
      ) : null}

      {/* ═══════ CREATE MODU (Senaryo B) — mal kabul yok, yeni oluştur ═══════ */}
      {!reconcile && !processed && view.partner.found ? (
        <>
          <div className="overflow-visible rounded-xl border border-slate-200">
            <table className="w-full border-collapse text-[12px]">
              <thead>
                <tr className="bg-slate-50 text-[10.5px] uppercase tracking-wide text-slate-500">
                  <th className="px-3 py-2 text-left">Gelen fatura kalemi</th>
                  <th className="w-24 px-3 py-2 text-center">Tür</th>
                  <th className="w-24 px-3 py-2 text-right">Miktar</th>
                  <th className="w-28 px-3 py-2 text-right">Birim Fiyat</th>
                  <th className="px-3 py-2 text-left" style={{ minWidth: 200 }}>Malzeme</th>
                  <th className="px-3 py-2 text-left" style={{ minWidth: 140 }}>Depo</th>
                  <th className="w-20 px-3 py-2 text-right">Tutar</th>
                </tr>
              </thead>
              <tbody>
                {view.lines.map((ln, i) => {
                  const m = mapping[i];
                  const isHizmet = m?.mode === 'hizmet';
                  const qty = parseFloat((ln.quantity || '0').replace(',', '.'));
                  const price = parseFloat((m?.unit_price || ln.unit_price || '0').replace(',', '.'));
                  const lineTotal = Number.isFinite(qty) && Number.isFinite(price) ? qty * price : 0;
                  return (
                    <tr key={i} className={cn('border-t border-slate-100 align-top', i % 2 === 1 && 'bg-slate-50/50')}>
                      <td className="px-3 py-2">
                        <div className="font-medium text-slate-800">{ln.name}</div>
                        <div className="text-[10.5px] text-slate-400">
                          KDV %{ln.vat_percent}
                          {ln.discount_amount && parseFloat(ln.discount_amount) > 0 ? (
                            <span className="ml-1 text-amber-500">· İsk. {money(ln.discount_amount, cur)}</span>
                          ) : null}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-center">
                        <select
                          value={m?.mode || 'stock'}
                          onChange={(e) => setLine(i, { mode: e.target.value as 'stock' | 'hizmet' })}
                          className={cn('h-8 w-full rounded-lg border px-1.5 text-[11px] font-semibold outline-none', isHizmet ? 'border-violet-200 bg-violet-50 text-violet-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700')}
                        >
                          <option value="stock">Stok</option>
                          <option value="hizmet">Hizmet</option>
                        </select>
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[12px] text-slate-700">
                        {ln.quantity}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[12px] text-slate-700">
                        {money(ln.unit_price, cur)}
                      </td>
                      <td className="px-3 py-2">
                        {isHizmet ? (
                          <span className="text-[11px] text-slate-400">—</span>
                        ) : (
                          <div>
                            <ProcurementSearchableSelect
                              value={m?.material_id ?? ''}
                              onChange={(v) => { setLine(i, { material_id: v }); setAutoSuggested((p) => ({ ...p, [i]: false })); }}
                              options={materialOptions}
                              placeholder="Malzeme seç…"
                              searchPlaceholder="Malzeme no / ad…"
                              presentation="modal"
                              modalTitle="Malzeme seç"
                              className="w-full"
                            />
                            {autoSuggested[i] ? (
                              <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-600 shadow-sm">
                                <Sparkles className="h-3 w-3" /> Otomatik eşlendi
                              </span>
                            ) : null}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2">
                        {isHizmet ? (
                          <span className="text-[11px] text-slate-400">—</span>
                        ) : (
                          <select
                            value={m?.warehouse_id ?? ''}
                            onChange={(e) => setLine(i, { warehouse_id: e.target.value })}
                            className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[11.5px] outline-none focus:border-[var(--primary)]"
                          >
                            <option value="">Depo seç…</option>
                            {warehouses.map((w) => (
                              <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                            ))}
                          </select>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-[12px] font-semibold text-slate-700">
                        {money(lineTotal.toFixed(2), cur)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-200 bg-slate-50">
                  <td colSpan={6} className="px-3 py-2.5 text-right text-[12px] font-semibold text-slate-600">
                    Satır Toplamı
                  </td>
                  <td className="px-3 py-2.5 text-right font-mono text-[13px] font-bold text-slate-800">
                    {money(
                      view.lines.reduce((sum, ln, i) => {
                        const q = parseFloat((ln.quantity || '0').replace(',', '.'));
                        const p = parseFloat((mapping[i]?.unit_price || ln.unit_price || '0').replace(',', '.'));
                        return sum + (Number.isFinite(q) && Number.isFinite(p) ? q * p : 0);
                      }, 0).toFixed(2),
                      cur,
                    )}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>

          {/* Alt bilgi + buton */}
          <div className="space-y-3 border-t border-slate-200 pt-4">
            <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11.5px] text-slate-500">
              <Info className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" />
              {activeLines.length === 0
                ? 'Hiç satır seçili değil.'
                : activeLines.every((i) => mapping[i]?.mode === 'hizmet')
                  ? 'Tüm satırlar hizmet olarak seçildi. Sadece cari fişi oluşturulacak, stok hareketi yapılmayacak.'
                  : `${activeLines.filter((i) => mapping[i]?.mode === 'stock').length} stok satırı mal kabul + ${activeLines.filter((i) => mapping[i]?.mode === 'hizmet').length} hizmet satırı cari matrah kaydı oluşturulacak.`}
            </div>
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setConfirmKind('create')}
                disabled={!createReady || busy}
                className={cn(
                  'inline-flex items-center gap-2 rounded-xl px-7 py-3 text-[14px] font-bold text-white shadow-md transition',
                  createReady && !busy
                    ? 'bg-[var(--primary)] hover:opacity-90 hover:shadow-lg active:scale-[0.98]'
                    : 'cursor-not-allowed bg-slate-300 text-slate-500 shadow-none',
                )}
              >
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <Plus className="h-5 w-5" />}
                Kayıt Oluştur
              </button>
            </div>
          </div>
        </>
      ) : null}

      {/* ═══════ RECONCILE MODU (Senaryo A) — mal kabul mevcut ═══════ */}
      {reconcile && !processed && view.partner.found ? (
        <>
          {/* Aday seçimi — birden çok mal kabul varsa hangisiyle eşleşeceğini seç */}
          {view.candidates.length > 1 ? (
            <div className="overflow-hidden rounded-xl border border-indigo-200">
              <div className="flex items-center gap-2 bg-indigo-50 px-3 py-2 text-[11.5px] font-semibold text-indigo-700">
                <Package className="h-3.5 w-3.5" /> Bu tedarikçiden {view.candidates.length} aday mal kabul var — birini seçin
              </div>
              <div className="divide-y divide-slate-100">
                {view.candidates.map((c) => {
                  const total = c.lines.reduce((s, l) => s + parseFloat((l.line_amount || '0').replace(',', '.') || '0'), 0);
                  const active = c.receipt_id === selectedReceiptId;
                  return (
                    <button
                      key={c.receipt_id}
                      type="button"
                      onClick={() => setSelectedReceiptId(c.receipt_id)}
                      className={cn(
                        'flex w-full items-center gap-3 px-4 py-2.5 text-left transition',
                        active ? 'bg-indigo-50/70' : 'hover:bg-slate-50',
                      )}
                    >
                      <span className={cn('flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full border-2', active ? 'border-indigo-500' : 'border-slate-300')}>
                        {active ? <span className="h-2 w-2 rounded-full bg-indigo-500" /> : null}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-mono text-[12.5px] font-semibold text-slate-800">{c.document_no || '—'}</span>
                        <span className="block text-[11px] text-slate-400">{(c.receipt_date || '').slice(0, 10)} · {c.lines.length} kalem</span>
                      </span>
                      <span className="font-mono text-[12.5px] font-semibold text-slate-700">{money(total.toFixed(2), c.currency || cur)}</span>
                    </button>
                  );
                })}
              </div>
              {!selectedReceiptId ? (
                <div className="bg-indigo-50/40 px-4 py-1.5 text-[11px] text-indigo-600">
                  Eşleştirmeye devam etmek için bir mal kabul seçin.
                </div>
              ) : null}
            </div>
          ) : null}

          {/* Bölüm 1: Eşleşen kalemler */}
          {reconcileMatches.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-emerald-200">
              <div className="flex items-center gap-2 bg-emerald-50 px-3 py-2 text-[11.5px] font-semibold text-emerald-700">
                <CheckCircle2 className="h-3.5 w-3.5" /> Eşleşen Kalemler · {reconcileMatches.length} satır
              </div>
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="bg-emerald-50/40 text-[10.5px] uppercase tracking-wide text-emerald-600">
                    <th className="px-3 py-2 text-left">Gelen fatura kalemi</th>
                    <th className="px-3 py-2 text-right">Miktar × Fiyat</th>
                    <th className="px-3 py-2 text-center">Durum</th>
                    <th className="px-3 py-2 text-left">Mal kabuldeki karşılığı</th>
                  </tr>
                </thead>
                <tbody>
                  {reconcileMatches.map((rm, ri) => {
                    const ln = view.lines[rm.incoming_index];
                    const sug = view.suggestion.find((s) => s.incoming_index === rm.incoming_index);
                    const state = sug ? lineState(sug) : 'exact';
                    const meta = STATE_META[state];
                    const mak = sug?.matched && sug.mak_index != null ? view.mak_lines[sug.mak_index] : null;
                    return (
                      <tr key={rm.incoming_index} className={cn('border-t border-emerald-100 align-top', ri % 2 === 1 && 'bg-emerald-50/20')}>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-800">{ln?.name}</div>
                          <div className="text-[10.5px] text-slate-400">KDV %{ln?.vat_percent}</div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-700">
                          {ln?.quantity} × {money(ln?.unit_price, cur)}
                          <div className="text-[11px] text-slate-400">= {money(ln?.line_amount, cur)}</div>
                        </td>
                        <td className="px-3 py-2 text-center">
                          <span className={cn('inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[10.5px] font-semibold', meta.cls)}>
                            <meta.Icon className="h-3 w-3" /> {meta.label}
                          </span>
                        </td>
                        <td className="px-3 py-2">
                          {mak ? (
                            <div>
                              <div className="font-medium text-slate-800">{mak.material_name || mak.material_code || '—'}</div>
                              <div className="font-mono text-[11px] text-slate-500">
                                {mak.quantity} × {money(mak.unit_price, cur)}
                              </div>
                            </div>
                          ) : '—'}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {/* Bölüm 2: MAK'ta olup e-faturada olmayan — ters kayıt */}
          {singleReceipt && extraMakLines.length > 0 ? (
            <div className="overflow-hidden rounded-xl border border-rose-200">
              <div className="flex items-center gap-2 bg-rose-50 px-3 py-2 text-[11.5px] font-semibold text-rose-700">
                <RotateCcw className="h-3.5 w-3.5" /> Ters Kayıt Yapılacak Kalemler · {extraMakLines.length} satır
              </div>
              <div className="bg-rose-50/20 px-3 py-1.5 text-[10.5px] text-rose-600">
                Bu kalemler mal kabulünüzde var ama gelen faturada yok. Otomatik olarak ters kayıt (stok 122 + cari ters) yapılacak.
              </div>
              <table className="w-full border-collapse text-[12px]">
                <tbody>
                  {extraMakLines.map((m, mi) => (
                    <tr key={m.receipt_line_id} className={cn('border-t border-rose-100', mi % 2 === 1 && 'bg-rose-50/20')}>
                      <td className="px-3 py-2 font-medium text-slate-800">{m.material_name || m.material_code || '—'}</td>
                      <td className="px-3 py-2 text-right font-mono text-slate-700">
                        {m.quantity} × {money(m.unit_price, cur)} = {money(m.line_amount, cur)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}

          {/* Bölüm 3: E-faturada olup MAK'ta olmayan — stok/hizmet seçimi */}
          {singleReceipt && unmatchedIncoming.length > 0 ? (
            <div className="overflow-visible rounded-xl border border-sky-200">
              <div className="flex items-center gap-2 bg-sky-50 px-3 py-2 text-[11.5px] font-semibold text-sky-700">
                <Plus className="h-3.5 w-3.5" /> Yeni Kalemler · {unmatchedIncoming.length} satır
              </div>
              <div className="bg-sky-50/20 px-3 py-1.5 text-[10.5px] text-sky-600">
                Bu kalemler e-faturada var ama mal kabulünüzde yok. Her biri için stok (ek MAK) veya hizmet (cari matrah) seçin.
              </div>
              <table className="w-full border-collapse text-[12px]">
                <thead>
                  <tr className="bg-sky-50/40 text-[10.5px] uppercase tracking-wide text-sky-600">
                    <th className="px-3 py-2 text-left">Kalem</th>
                    <th className="px-3 py-2 text-right">Miktar × Fiyat</th>
                    <th className="w-24 px-3 py-2 text-center">Tür</th>
                    <th className="px-3 py-2 text-left" style={{ minWidth: 180 }}>Malzeme</th>
                    <th className="px-3 py-2 text-left" style={{ minWidth: 130 }}>Depo</th>
                  </tr>
                </thead>
                <tbody>
                  {unmatchedIncoming.map((i, ui) => {
                    const ln = view.lines[i];
                    const em = extraMapping[i] || { mode: 'hizmet', material_id: '', warehouse_id: defaultWh };
                    const isStock = em.mode === 'stock';
                    return (
                      <tr key={i} className={cn('border-t border-sky-100 align-top', ui % 2 === 1 && 'bg-sky-50/20')}>
                        <td className="px-3 py-2">
                          <div className="font-medium text-slate-800">{ln?.name}</div>
                          <div className="text-[10.5px] text-slate-400">KDV %{ln?.vat_percent}</div>
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-slate-700">
                          {ln?.quantity} × {money(ln?.unit_price, cur)}
                        </td>
                        <td className="px-3 py-2 text-center">
                          <select
                            value={em.mode}
                            onChange={(e) => setExtra(i, { mode: e.target.value as 'stock' | 'hizmet' })}
                            className={cn('h-8 w-full rounded-lg border px-1.5 text-[11px] font-semibold outline-none', isStock ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-violet-200 bg-violet-50 text-violet-700')}
                          >
                            <option value="hizmet">Hizmet</option>
                            <option value="stock">Stok</option>
                          </select>
                        </td>
                        <td className="px-3 py-2">
                          {isStock ? (
                            <div>
                              <ProcurementSearchableSelect
                                value={em.material_id}
                                onChange={(v) => { setExtra(i, { material_id: v }); setExtraAutoSuggested((p) => ({ ...p, [i]: false })); }}
                                options={materialOptions}
                                placeholder="Malzeme seç…"
                                searchPlaceholder="Malzeme no / ad…"
                                presentation="modal"
                                modalTitle="Malzeme seç"
                                className="w-full"
                              />
                              {extraAutoSuggested[i] ? (
                                <span className="mt-1 inline-flex items-center gap-1 rounded-md border border-emerald-200 bg-emerald-50 px-2.5 py-1 text-[10.5px] font-semibold text-emerald-600 shadow-sm">
                                  <Sparkles className="h-3 w-3" /> Otomatik eşlendi
                                </span>
                              ) : null}
                            </div>
                          ) : <span className="text-[11px] text-slate-400">—</span>}
                        </td>
                        <td className="px-3 py-2">
                          {isStock ? (
                            <select
                              value={em.warehouse_id}
                              onChange={(e) => setExtra(i, { warehouse_id: e.target.value })}
                              className="h-8 w-full rounded-lg border border-slate-200 bg-white px-2 text-[11.5px] outline-none focus:border-[var(--primary)]"
                            >
                              <option value="">Depo seç…</option>
                              {warehouses.map((w) => (
                                <option key={w.id} value={w.id}>{w.code} · {w.name}</option>
                              ))}
                            </select>
                          ) : <span className="text-[11px] text-slate-400">—</span>}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}

          {/* Mutabakat özeti */}
          {singleReceipt ? (
            <div className="grid grid-cols-3 gap-3 rounded-xl border border-slate-200 bg-white p-3">
              <div className="flex items-center gap-2.5 rounded-lg bg-emerald-50 px-3 py-2.5">
                <CheckCircle2 className="h-4 w-4 flex-shrink-0 text-emerald-600" />
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wide text-emerald-600">Eşleşen</div>
                  <div className="text-[15px] font-bold text-emerald-700">{reconcileMatches.length}</div>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-lg bg-rose-50 px-3 py-2.5">
                <RotateCcw className="h-4 w-4 flex-shrink-0 text-rose-600" />
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wide text-rose-600">Ters Kayıt</div>
                  <div className="text-[15px] font-bold text-rose-700">{extraMakLines.length}</div>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-lg bg-sky-50 px-3 py-2.5">
                <Plus className="h-4 w-4 flex-shrink-0 text-sky-600" />
                <div>
                  <div className="text-[10px] font-medium uppercase tracking-wide text-sky-600">Yeni Satır</div>
                  <div className="text-[15px] font-bold text-sky-700">{unmatchedIncoming.length}</div>
                </div>
              </div>
            </div>
          ) : null}

          {/* Aksiyon butonları */}
          <div className="space-y-3 border-t border-slate-200 pt-4">
            {!singleReceipt ? (
              <div className="flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-[11.5px] text-slate-500">
                <Info className="h-3.5 w-3.5 flex-shrink-0 text-slate-400" />
                {view.candidates.length > 1
                  ? 'Yukarıdan bir aday mal kabul seçin.'
                  : 'Eşleştirilecek aday mal kabul bulunamadı.'}
              </div>
            ) : !reconcileReady ? (
              <div className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-[11.5px] text-amber-600">
                <AlertTriangle className="h-3.5 w-3.5 flex-shrink-0" />
                En az bir eşleşme ve stok satırları için malzeme/depo seçimi gerekli.
              </div>
            ) : (
              <div className="flex items-center gap-2 rounded-lg bg-emerald-50 px-3 py-2 text-[11.5px] text-emerald-600">
                <CheckCircle2 className="h-3.5 w-3.5 flex-shrink-0" />
                {reconcileMatches.length} eşleşen kalem faturalanacak{extraMakLines.length > 0 ? `, ${extraMakLines.length} kalem ters kayıt yapılacak` : ''}{unmatchedIncoming.length > 0 ? `, ${unmatchedIncoming.length} yeni kalem eklenecek` : ''}.
              </div>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setConfirmKind('reconcile')}
                disabled={!reconcileReady || busy}
                className={cn(
                  'inline-flex items-center gap-2 rounded-xl px-7 py-3 text-[14px] font-bold text-white shadow-md transition',
                  reconcileReady && !busy
                    ? 'bg-[var(--primary)] hover:opacity-90 hover:shadow-lg active:scale-[0.98]'
                    : 'cursor-not-allowed bg-slate-300 text-slate-500 shadow-none',
                )}
              >
                {busy ? <Loader2 className="h-5 w-5 animate-spin" /> : <CheckCircle2 className="h-5 w-5" />}
                Eşleştirmeyi Uygula
              </button>
            </div>
          </div>
        </>
      ) : null}

      {/* Onay diyalogları */}
      <ProcurementConfirmDialog
        open={confirmKind === 'create'}
        tone="positive"
        badge="Gelen e-Fatura · Kayıt oluştur"
        title="Kayıt oluşturulacak"
        message={
          (needsGibAccept ? `• Fatura önce GİB'de KABUL edilecek\n` : '') +
          (activeLines.every((i) => mapping[i]?.mode === 'hizmet')
            ? `Tüm satırlar hizmet olarak seçildi.\n\n` +
              `• Stok hareketi OLUŞMAYACAK\n` +
              `• Tedarikçi cariye BORÇ kaydedilecek\n` +
              `• Tedarikçi: ${view.partner.name || view.header?.supplier_name || '—'}\n\n` +
              `Onaylıyor musunuz?`
            : `Bu işlem aşağıdaki kayıtları oluşturur:\n\n` +
              `• ${activeLines.filter((i) => mapping[i]?.mode === 'stock').length} stok satırından mal kabul (stok girişi)\n` +
              `• ${activeLines.filter((i) => mapping[i]?.mode === 'hizmet').length} hizmet satırı cari matrah\n` +
              `• Tedarikçi faturası → cariye BORÇ yazılır\n` +
              `• Tedarikçi: ${view.partner.name || view.header?.supplier_name || '—'}\n\n` +
              `Onaylıyor musunuz?`)
        }
        cancelLabel="Vazgeç"
        confirmLabel="Oluştur ve kaydet"
        confirmLoading={busy}
        closeOnBackdrop={!busy}
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => void handleCreate()}
      />
      <ProcurementConfirmDialog
        open={confirmKind === 'reconcile'}
        tone="warning"
        badge="Gelen e-Fatura · Eşleştirme"
        title="Eşleştirme uygulanacak"
        message={
          `Mal kabul gelen e-fatura değerleriyle faturalanır:\n\n` +
          (needsGibAccept ? `• Fatura önce GİB'de KABUL edilecek\n` : '') +
          `• ${reconcileMatches.length} eşleşen kalem faturalanacak\n` +
          (extraMakLines.length > 0 ? `• ${extraMakLines.length} fazla MAK kalemi ters kayıt yapılacak\n` : '') +
          (unmatchedIncoming.length > 0 ? `• ${unmatchedIncoming.length} yeni kalem eklenecek\n` : '') +
          `• Tedarikçi: ${view.partner.name || view.header?.supplier_name || '—'}\n\n` +
          `Onaylıyor musunuz?`
        }
        cancelLabel="Vazgeç"
        confirmLabel="Eşleştirmeyi uygula"
        confirmLoading={busy}
        closeOnBackdrop={!busy}
        onCancel={() => setConfirmKind(null)}
        onConfirm={() => void handleReconcile()}
      />
    </div>
  );
}
