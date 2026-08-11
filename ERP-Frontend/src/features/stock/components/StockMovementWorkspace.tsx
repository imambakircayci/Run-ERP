'use client';

/**
 * StockMovementWorkspace — "Yeni Stok Hareketi" birleşik giriş ekranı.
 * Tasarım kaynağı: Downloads/Stok Hareketi - Yeni Hareket (standalone).html (claude.ai/design) birebir uyarlaması.
 * 5 hareket türü tek ekranda: Giriş / Çıkış / Transfer / Sayım-Düzeltme / Fire-Zayi.
 *
 * Başlangıç türü URL'den okunur: ?type=IN|OUT|TRANSFER|COUNT|SCRAP (stok listesi butonları buraya yönlendirir).
 *
 * Gerçek API eşlemesi (manuel movement type kodları):
 *   IN→501, OUT→201, SCRAP→551, COUNT→561(+)/562(−, farka göre), TRANSFER→warehouse-transfer.
 */

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeft,
  ArrowRightLeft,
  ArrowUpFromLine,
  Check,
  ClipboardCheck,
  ClipboardList,
  Info,
  Loader2,
  type LucideIcon,
  Package,
  Plus,
  Search,
  ScanLine,
  X,
} from 'lucide-react';

import { cn } from '@/utils/cn';
import FullscreenWizardShell from '@/components/ui/FullscreenWizardShell';
import { getBalance, postMovementBatch, postWarehouseTransferBatch } from '@/features/stock/services/stockApi';
import { listWarehouses } from '@/features/stock/services/warehouseApi';
import { isServiceMaterial } from '@/features/materials/materialLabels';
import { listMaterials } from '@/features/materials/services/materialApi';
import { listUnitsOfMeasure } from '@/features/materials/services/unitOfMeasureApi';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { parseDecimalFlexible } from '@/utils/amountInput';
import type { AxiosError } from 'axios';
import type { MaterialResponse, UnitOfMeasureResponse, WarehouseResponse } from '@/types';

type MType = 'IN' | 'OUT' | 'TRANSFER' | 'COUNT' | 'SCRAP';

interface TypeDef {
  k: MType;
  label: string;
  sub: string;
  tone: 'success' | 'danger' | 'info' | 'accent' | 'warning';
  icon: LucideIcon;
  src: boolean;
  dst: boolean;
  count: boolean;
  reason: boolean;
}

const TYPES: TypeDef[] = [
  { k: 'IN', label: 'Giriş', sub: 'Mal kabul · stok +', tone: 'success', icon: ArrowDownToLine, src: false, dst: true, count: false, reason: false },
  { k: 'OUT', label: 'Çıkış', sub: 'Sevk / sarf · stok −', tone: 'danger', icon: ArrowUpFromLine, src: true, dst: false, count: false, reason: false },
  { k: 'TRANSFER', label: 'Transfer', sub: 'Depolar arası taşıma', tone: 'info', icon: ArrowRightLeft, src: true, dst: true, count: false, reason: false },
  { k: 'COUNT', label: 'Sayım / Düzeltme', sub: 'Fiili sayım · fark', tone: 'accent', icon: ClipboardCheck, src: false, dst: false, count: true, reason: false },
  { k: 'SCRAP', label: 'Fire / Zayi', sub: 'Hurda · imha · kayıp', tone: 'warning', icon: AlertTriangle, src: true, dst: false, count: false, reason: true },
];

const TONES: Record<TypeDef['tone'], { border: string; bg: string; icon: string; text: string }> = {
  success: { border: 'border-emerald-500', bg: 'bg-emerald-50', icon: 'text-emerald-600', text: 'text-emerald-700' },
  danger: { border: 'border-error', bg: 'bg-red-50', icon: 'text-error', text: 'text-red-700' },
  info: { border: 'border-blue-500', bg: 'bg-blue-50', icon: 'text-blue-600', text: 'text-blue-700' },
  accent: { border: 'border-primary', bg: 'bg-primary-soft', icon: 'text-primary', text: 'text-primary-strong' },
  warning: { border: 'border-amber-500', bg: 'bg-amber-50', icon: 'text-amber-600', text: 'text-amber-700' },
};

const SCRAP_REASONS = ['Hasar / Kırılma', 'Son kullanma geçti', 'Üretim firesi', 'Sayım kaybı', 'Diğer'];
const DOC_OPTIONS = ['', 'İrsaliye', 'Satınalma Siparişi', 'Satış Siparişi', 'Üretim Emri'];

const inputClass =
  'h-10 w-full rounded-[10px] border border-border bg-slate-50 px-3 text-[13.5px] text-text-heading outline-none transition focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10';
const monoInputClass = cn(inputClass, 'font-mono');
const selectClass = cn(inputClass, 'appearance-none');
const fieldLabel = 'mb-1.5 block text-[12.5px] font-semibold text-text-body';
const cellInput =
  'h-[34px] w-full rounded-lg border border-border bg-white px-2.5 text-right font-mono text-[13px] text-text-heading outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15';

function parseTR(s: string): number {
  const n = parseDecimalFlexible(s);
  return Number.isFinite(n) ? n : 0;
}
function fmt2(n: number): string {
  return (Number(n) || 0).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
function fmtQty(n: number): string {
  return (Number(n) || 0).toLocaleString('tr-TR', { maximumFractionDigits: 2 });
}

interface Line {
  key: string;
  materialId: string;
  code: string;
  name: string;
  unitId: string;
  unit: string;
  system: number;
  qty: string;
  cost: string;
  lot: string;
}

function Section({
  icon: Icon,
  title,
  desc,
  right,
  children,
}: {
  icon: LucideIcon;
  title: string;
  desc: string;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-2xl border border-border-soft bg-white shadow-[0_1px_3px_rgba(8,31,72,0.05),0_8px_24px_rgba(8,31,72,0.05)]">
      <div className="flex items-center justify-between gap-2.5 border-b border-border-soft bg-slate-50/70 px-4 py-3.5">
        <div className="flex items-center gap-2.5">
          <Icon className="h-[17px] w-[17px] text-primary" strokeWidth={1.85} />
          <div>
            <div className="text-[14px] font-bold tracking-[-0.01em] text-text-heading">{title}</div>
            <div className="mt-px text-[11.5px] text-text-muted">{desc}</div>
          </div>
        </div>
        {right}
      </div>
      {children}
    </div>
  );
}

export default function StockMovementWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialType = (() => {
    const t = (searchParams.get('type') || '').toUpperCase();
    return (TYPES.find((x) => x.k === t)?.k ?? 'IN') as MType;
  })();

  const [type, setType] = useState<MType>(initialType);
  const [lines, setLines] = useState<Line[]>([]);
  const [query, setQuery] = useState('');
  const [barcode, setBarcode] = useState('');
  const [sourceWh, setSourceWh] = useState('');
  const [destWh, setDestWh] = useState('');
  const [docDate, setDocDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [refDoc, setRefDoc] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [notice, setNotice] = useState<{ tone: 'success' | 'danger'; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
  const [unitMap, setUnitMap] = useState<Record<string, string>>({});
  const [warehouses, setWarehouses] = useState<WarehouseResponse[]>([]);

  useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const [m, u, w] = await Promise.all([
          listMaterials({ limit: 1000 }),
          listUnitsOfMeasure(),
          listWarehouses(false),
        ]);
        if (!alive) return;
        setMaterials(m.filter((x) => x.is_active !== false));
        const um: Record<string, string> = {};
        (u as UnitOfMeasureResponse[]).forEach((x) => {
          um[x.id] = x.code || x.name;
        });
        setUnitMap(um);
        setWarehouses(w);
        const def = w.find((x) => x.is_default) ?? w[0];
        if (def) {
          setSourceWh((p) => p || def.id);
          setDestWh((p) => p || def.id);
        }
      } catch {
        /* referans verisi yüklenemese de form çalışır */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  const def = TYPES.find((t) => t.k === type) ?? TYPES[0];
  const isCount = def.count;
  const showValueCols = !isCount;
  const tone = TONES[def.tone];

  async function addMaterial(m: MaterialResponse) {
    const exists = lines.find((l) => l.materialId === m.id);
    if (exists) {
      setLines((s) => s.map((l) => (l.materialId === m.id ? { ...l, qty: String(parseTR(l.qty) + 1) } : l)));
      setQuery('');
      setNotice(null);
      return;
    }
    let system = 0;
    try {
      // Sistem miktarı, hareketin BASILACAĞI depodan okunmalı (sayım deposu = sourceWh).
      // Depo seçili değilse param'sız okuma merkez depoya düşer; submit de aynı depoya yazar.
      const countWh = sourceWh || destWh;
      const bal = await getBalance(m.id, countWh ? { warehouse_id: countWh } : undefined);
      system = Number(bal.on_hand_quantity) || 0;
    } catch {
      /* bakiye alınamazsa 0 */
    }
    const unitId = m.stock_unit_of_measure_id || m.base_unit_of_measure_id;
    const nl: Line = {
      key: `${m.id}-${Math.random().toString(36).slice(2, 7)}`,
      materialId: m.id,
      code: m.material_number,
      name: m.name,
      unitId,
      unit: unitMap[unitId] || '',
      system,
      cost: m.last_purchase_unit_price ? String(m.last_purchase_unit_price).replace('.', ',') : '0,00',
      qty: isCount ? String(system) : '1',
      lot: '',
    };
    setLines((s) => [...s, nl]);
    setQuery('');
    setNotice(null);
  }

  function submitBarcode() {
    const v = barcode.trim();
    if (!v) return;
    const m = materials.find((x) => !isServiceMaterial(x) && (x.material_number.toLowerCase() === v.toLowerCase() || x.gtin === v));
    if (m) {
      void addMaterial(m);
      setBarcode('');
    } else {
      setNotice({ tone: 'danger', text: `“${v}” ile eşleşen malzeme bulunamadı. Kod veya barkodu kontrol edin.` });
    }
  }

  function changeType(k: MType) {
    setType(k);
    setNotice(null);
    if (k === 'COUNT') {
      setLines((s) => s.map((l) => ({ ...l, qty: l.qty && l.qty !== '' ? l.qty : String(l.system) })));
    }
  }

  const q = query.trim().toLowerCase();
  const added = useMemo(() => new Set(lines.map((l) => l.materialId)), [lines]);
  const results = useMemo(
    () =>
      q
        ? materials
            .filter((m) => !isServiceMaterial(m) && (m.name.toLowerCase().includes(q) || m.material_number.toLowerCase().includes(q)))
            .slice(0, 6)
        : [],
    [q, materials],
  );

  const totals = useMemo(() => {
    let qty = 0,
      amount = 0,
      diff = 0;
    for (const l of lines) {
      const qn = parseTR(l.qty);
      qty += qn;
      amount += qn * parseTR(l.cost);
      diff += qn - l.system;
    }
    return { qty, amount, diff };
  }, [lines]);

  async function doSave() {
    setNotice(null);
    if (lines.length === 0) {
      setNotice({ tone: 'danger', text: 'Kaydetmeden önce en az bir kalem ekleyin.' });
      return;
    }
    if (def.src && !sourceWh) {
      setNotice({ tone: 'danger', text: `${def.k === 'TRANSFER' ? 'Kaynak depo' : 'Çıkış deposu'} seçin.` });
      return;
    }
    if (def.dst && !destWh) {
      setNotice({ tone: 'danger', text: `${def.k === 'TRANSFER' ? 'Hedef depo' : 'Giriş deposu'} seçin.` });
      return;
    }
    if (def.k === 'TRANSFER' && sourceWh === destWh) {
      setNotice({ tone: 'danger', text: 'Kaynak ve hedef depo farklı olmalı.' });
      return;
    }

    setSubmitting(true);
    const noteFull = [def.reason && reason ? `Neden: ${reason}` : '', note.trim()].filter(Boolean).join(' · ') || null;
    try {
      // Tüm satırlar TEK batch çağrısında (backend tek transaction) — biri reddedilirse
      // hepsi geri alınır, kısmi belge oluşmaz.
      if (def.k === 'TRANSFER') {
        const items = lines
          .filter((l) => parseTR(l.qty) > 0)
          .map((l) => ({
            from_warehouse_id: sourceWh,
            to_warehouse_id: destWh,
            material_id: l.materialId,
            quantity: String(parseTR(l.qty)),
            note: noteFull,
          }));
        if (items.length === 0) {
          setNotice({ tone: 'danger', text: 'Kaydedilecek geçerli satır yok.' });
          setSubmitting(false);
          return;
        }
        await postWarehouseTransferBatch(items);
      } else if (def.k === 'COUNT') {
        const items = lines
          .map((l) => ({ d: parseTR(l.qty) - l.system, l }))
          .filter(({ d }) => d !== 0)
          .map(({ d, l }) => ({
            movement_type: d > 0 ? '561' : '562',
            material_id: l.materialId,
            quantity: String(Math.abs(d)),
            unit_of_measure_id: l.unitId,
            warehouse_id: sourceWh || destWh || null,
            note: noteFull,
          }));
        if (items.length === 0) {
          setNotice({ tone: 'danger', text: 'Sayım farkı olan satır yok.' });
          setSubmitting(false);
          return;
        }
        await postMovementBatch(items);
      } else {
        const code = def.k === 'IN' ? '501' : def.k === 'SCRAP' ? '551' : '201';
        const items = lines
          .filter((l) => parseTR(l.qty) > 0)
          .map((l) => ({
            movement_type: code,
            material_id: l.materialId,
            quantity: String(parseTR(l.qty)),
            unit_of_measure_id: l.unitId,
            warehouse_id: def.k === 'IN' ? destWh || null : sourceWh || null,
            note: noteFull,
          }));
        if (items.length === 0) {
          setNotice({ tone: 'danger', text: 'Kaydedilecek geçerli satır yok.' });
          setSubmitting(false);
          return;
        }
        await postMovementBatch(items);
      }
      setNotice({ tone: 'success', text: 'Stok hareketi kaydedildi.' });
      setTimeout(() => router.push('/dashboard/stock/hareketler'), 1400);
    } catch (err) {
      setNotice({ tone: 'danger', text: getAxiosErrorMessage(err as AxiosError) });
      setSubmitting(false);
    }
  }

  const sourceLabel = def.k === 'TRANSFER' ? 'Kaynak Depo' : 'Çıkış Deposu';
  const destLabel = def.k === 'TRANSFER' ? 'Hedef Depo' : 'Giriş Deposu';

  // satır grid kolonları
  let gridCols = '34px minmax(200px,1fr) 84px 116px';
  if (showValueCols) gridCols += ' 132px 116px';
  if (isCount) gridCols += ' 120px 96px';
  gridCols += ' 116px 38px';

  const WarehouseSelect = ({ label, value, onChange }: { label: string; value: string; onChange: (v: string) => void }) => (
    <div>
      <span className={fieldLabel}>{label}</span>
      <select className={selectClass} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Depo seçin…</option>
        {warehouses.map((w) => (
          <option key={w.id} value={w.id}>
            {w.code} — {w.name}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <FullscreenWizardShell>
      {/* Header */}
      <div className="flex flex-wrap items-center gap-3">
        <Link
          href="/dashboard/stock/hareketler"
          className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 py-2 text-[12.5px] text-text-body transition hover:border-primary hover:text-primary"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Geri
        </Link>
        <div className="min-w-[220px] flex-1">
          <h1 className="text-[23px] font-semibold tracking-[-0.4px] text-text-heading">Yeni Stok Hareketi</h1>
          <p className="mt-0.5 text-[12.5px] text-text-muted">Malzeme &amp; Stok · Hareket Girişi</p>
        </div>
        <div className="flex shrink-0 gap-2">
          <Link
            href="/dashboard/stock/hareketler"
            className="inline-flex h-10 items-center rounded-[10px] px-3.5 text-[13px] font-medium text-text-body transition hover:bg-slate-100"
          >
            İptal
          </Link>
          <button
            type="button"
            onClick={() => void doSave()}
            disabled={submitting}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-gradient-to-br from-primary to-primary-glow px-4 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.3)] transition hover:opacity-95 disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-[15px] w-[15px]" strokeWidth={2.4} />}
            Kaydet ve Onayla
          </button>
        </div>
      </div>

      {/* Banner */}
      {notice && (
        <div
          className={cn(
            'flex items-center gap-2.5 rounded-xl border px-3.5 py-3 text-[12.5px] font-medium',
            notice.tone === 'success' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-red-200 bg-red-50 text-red-700',
          )}
        >
          {notice.tone === 'success' ? <Check className="h-[15px] w-[15px] shrink-0" strokeWidth={2.2} /> : <Info className="h-[15px] w-[15px] shrink-0" strokeWidth={2.2} />}
          <span>{notice.text}</span>
        </div>
      )}

      {/* Tür Seçici */}
      <Section icon={ArrowRightLeft} title="Hareket Türü" desc="İşlem tipini seçin — alanlar buna göre uyarlanır">
        <div className="flex flex-wrap gap-2.5 p-4">
          {TYPES.map((tp) => {
            const on = tp.k === type;
            const tc = TONES[tp.tone];
            const Icon = tp.icon;
            return (
              <button
                key={tp.k}
                type="button"
                onClick={() => changeType(tp.k)}
                className={cn(
                  'flex min-w-[168px] flex-1 items-start gap-3 rounded-xl border-[1.5px] p-3.5 text-left transition',
                  on ? cn(tc.border, tc.bg, 'shadow-[0_8px_20px_rgba(0,45,98,0.10)]') : 'border-border bg-white shadow-[0_1px_3px_rgba(8,31,72,0.05)] hover:border-slate-300',
                )}
              >
                <span className={cn('grid h-9 w-9 shrink-0 place-items-center rounded-[9px]', on ? 'bg-white' : 'bg-slate-50', tc.icon)}>
                  <Icon className="h-[18px] w-[18px]" strokeWidth={1.9} />
                </span>
                <span className="flex min-w-0 flex-col gap-0.5">
                  <span className={cn('text-[13.5px] font-semibold', on ? tc.text : 'text-text-heading')}>{tp.label}</span>
                  <span className="text-[11.5px] leading-tight text-text-muted">{tp.sub}</span>
                </span>
              </button>
            );
          })}
        </div>
      </Section>

      {/* Hareket Detayı */}
      <Section
        icon={ClipboardList}
        title="Hareket Detayı"
        desc="Depo, belge ve tarih bilgileri"
        right={
          <span className={cn('inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-semibold', tone.bg, tone.text)}>
            <span className={cn('h-1.5 w-1.5 rounded-full', tone.icon.replace('text-', 'bg-'))} />
            {def.label}
          </span>
        }
      >
        <div className="grid grid-cols-1 gap-4 p-4 sm:grid-cols-2 lg:grid-cols-3">
          {def.src && <WarehouseSelect label={sourceLabel} value={sourceWh} onChange={setSourceWh} />}
          {def.dst && <WarehouseSelect label={destLabel} value={destWh} onChange={setDestWh} />}
          {isCount && <WarehouseSelect label="Sayım Deposu" value={sourceWh} onChange={setSourceWh} />}
          <div>
            <span className={fieldLabel}>Hareket Tarihi</span>
            <input type="date" className={inputClass} value={docDate} onChange={(e) => setDocDate(e.target.value)} />
          </div>
          <div>
            <span className={fieldLabel}>İlgili Belge</span>
            <select className={selectClass} value={refDoc} onChange={(e) => setRefDoc(e.target.value)}>
              <option value="">— Bağlı belge yok —</option>
              {DOC_OPTIONS.filter(Boolean).map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
          </div>
          {def.reason && (
            <div>
              <span className={fieldLabel}>Fire / Zayi Nedeni</span>
              <select className={selectClass} value={reason} onChange={(e) => setReason(e.target.value)}>
                <option value="">Neden seçin…</option>
                {SCRAP_REASONS.map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </div>
          )}
          <div className="sm:col-span-2 lg:col-span-3">
            <span className={fieldLabel}>Açıklama</span>
            <textarea
              rows={2}
              className="w-full rounded-[10px] border border-border bg-slate-50 px-3 py-2.5 text-[13.5px] text-text-heading outline-none transition focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/10"
              placeholder="Hareket ile ilgili not…"
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>
        </div>
      </Section>

      {/* Kalemler */}
      <Section
        icon={Package}
        title="Kalemler"
        desc="Malzeme arayın, barkod okutun veya listeden ekleyin"
        right={
          <span className="inline-flex items-center rounded-full bg-primary-soft px-2.5 py-1 text-[11.5px] font-semibold text-primary-strong">
            {lines.length} kalem
          </span>
        }
      >
        {/* add bar */}
        <div className="flex flex-wrap gap-2.5 border-b border-border-soft p-4">
          <div className="relative flex-[2_1_280px]">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className={cn(inputClass, 'pl-9')}
              placeholder="Malzeme ara — ad veya koda göre…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {q.length > 0 && (
              <div className="absolute left-0 right-0 top-[46px] z-20 max-h-[264px] overflow-y-auto rounded-xl border border-border bg-white shadow-[0_24px_60px_rgba(8,31,72,0.14)]">
                {results.length === 0 ? (
                  <div className="px-3 py-3.5 text-center text-[12.5px] text-text-muted">Eşleşen malzeme bulunamadı.</div>
                ) : (
                  results.map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => void addMaterial(m)}
                      className="flex w-full items-center gap-2.5 border-b border-border-soft px-3 py-2.5 text-left transition last:border-b-0 hover:bg-slate-50"
                    >
                      <span className="shrink-0 rounded-md bg-primary-soft px-1.5 py-0.5 font-mono text-[11px] font-bold text-primary-strong">{m.material_number}</span>
                      <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-text-heading">{m.name}</span>
                      <span className="shrink-0 font-mono text-[11.5px] text-text-muted">{added.has(m.id) ? 'Listede' : 'Stokta'}</span>
                    </button>
                  ))
                )}
              </div>
            )}
          </div>
          <div className="flex flex-[1_1_220px] gap-2">
            <div className="relative flex-1">
              <ScanLine className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-primary" />
              <input
                className={cn(monoInputClass, 'pl-9')}
                placeholder="Barkod / kod okut + Enter"
                value={barcode}
                onChange={(e) => setBarcode(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    submitBarcode();
                  }
                }}
              />
            </div>
            <button
              type="button"
              onClick={submitBarcode}
              title="Ekle"
              className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-gradient-to-br from-primary to-primary-glow text-white shadow-[0_8px_18px_rgba(0,102,204,0.24)]"
            >
              <Plus className="h-4 w-4" strokeWidth={2.2} />
            </button>
          </div>
        </div>

        {/* table head */}
        <div
          className="grid items-center gap-x-2.5 border-b border-border-soft bg-white px-4 py-2.5 text-[10.5px] font-bold uppercase tracking-[0.06em] text-slate-400"
          style={{ gridTemplateColumns: gridCols }}
        >
          <span className="text-right">#</span>
          <span>MALZEME</span>
          <span>BİRİM</span>
          <span className="text-right">{isCount ? 'SAYILAN MİK.' : 'MİKTAR'}</span>
          {showValueCols && (
            <>
              <span className="text-right">BİRİM MALİYET</span>
              <span className="text-right">TUTAR</span>
            </>
          )}
          {isCount && (
            <>
              <span className="text-right">SİSTEM MİK.</span>
              <span className="text-center">FARK</span>
            </>
          )}
          <span>LOT / SERİ</span>
          <span />
        </div>

        {/* rows */}
        {lines.map((l, i) => {
          const qn = parseTR(l.qty);
          const amount = qn * parseTR(l.cost);
          const diff = qn - l.system;
          const diffCls = diff > 0 ? 'bg-emerald-50 text-emerald-700' : diff < 0 ? 'bg-red-50 text-red-700' : 'bg-slate-100 text-slate-600';
          return (
            <div
              key={l.key}
              className="grid items-center gap-x-2.5 border-b border-border-soft px-4 py-2.5"
              style={{ gridTemplateColumns: gridCols }}
            >
              <span className="text-right font-mono text-[12px] text-slate-400">{i + 1}</span>
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex min-w-0 items-center gap-2">
                  <span className="shrink-0 rounded-[5px] bg-primary-soft px-1.5 py-0.5 font-mono text-[10.5px] font-bold text-primary-strong">{l.code}</span>
                  <span className="truncate text-[13px] font-medium text-text-heading">{l.name}</span>
                </div>
                <span className="font-mono text-[11px] text-slate-400">Mevcut: {fmtQty(l.system)} {l.unit}</span>
              </div>
              <span className="text-[12.5px] text-text-body">{l.unit}</span>
              <input className={cellInput} value={l.qty} onChange={(e) => setLines((s) => s.map((x) => (x.key === l.key ? { ...x, qty: e.target.value } : x)))} />
              {showValueCols && (
                <>
                  <div className="relative">
                    <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 font-mono text-[12px] text-slate-400">₺</span>
                    <input className={cn(cellInput, 'pl-5')} value={l.cost} onChange={(e) => setLines((s) => s.map((x) => (x.key === l.key ? { ...x, cost: e.target.value } : x)))} />
                  </div>
                  <span className="text-right font-mono text-[13px] font-semibold text-text-heading">₺{fmt2(amount)}</span>
                </>
              )}
              {isCount && (
                <>
                  <span className="text-right font-mono text-[13px] text-text-muted">{fmtQty(l.system)}</span>
                  <span className={cn('mx-auto inline-flex h-6 min-w-[60px] items-center justify-center rounded-full px-2 font-mono text-[12px] font-semibold', diffCls)}>
                    {diff > 0 ? '+' : ''}
                    {fmtQty(diff)}
                  </span>
                </>
              )}
              <input
                className="h-[34px] w-full rounded-lg border border-border bg-white px-2.5 text-[12.5px] text-text-body outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15"
                placeholder="—"
                value={l.lot}
                onChange={(e) => setLines((s) => s.map((x) => (x.key === l.key ? { ...x, lot: e.target.value } : x)))}
              />
              <button
                type="button"
                onClick={() => setLines((s) => s.filter((x) => x.key !== l.key))}
                title="Satırı sil"
                className="grid h-[30px] w-[30px] place-items-center rounded-lg border border-border-soft bg-white text-slate-400 transition hover:border-error hover:text-error"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          );
        })}

        {/* empty */}
        {lines.length === 0 && (
          <div className="flex flex-col items-center gap-2.5 px-4 py-10 text-center">
            <span className="grid h-14 w-14 place-items-center rounded-2xl border border-border-soft bg-slate-50 text-slate-400">
              <Package className="h-6 w-6" strokeWidth={1.6} />
            </span>
            <div className="text-[13.5px] font-semibold text-text-body">Henüz kalem yok</div>
            <div className="max-w-[300px] text-[12px] text-slate-400">Yukarıdan malzeme arayın veya barkod okutarak hareket kalemlerini ekleyin.</div>
          </div>
        )}

        {/* footer summary */}
        <div className="flex flex-wrap items-center justify-end gap-x-6 gap-y-1 border-t border-border-soft bg-slate-50/70 px-4 py-3.5">
          <span className="text-[12px] text-text-muted">
            {lines.length} kalem · Toplam miktar <b className="font-mono text-text-heading">{fmtQty(totals.qty)}</b>
          </span>
          {showValueCols && (
            <span className="text-[12.5px] text-text-body">
              Toplam Tutar <b className="ml-1 font-mono text-[15px] text-primary-strong">₺{fmt2(totals.amount)}</b>
            </span>
          )}
          {isCount && (
            <span className="text-[12.5px] text-text-body">
              Net Fark{' '}
              <b className={cn('ml-1 font-mono text-[15px]', totals.diff > 0 ? 'text-emerald-700' : totals.diff < 0 ? 'text-red-700' : 'text-text-heading')}>
                {totals.diff > 0 ? '+' : ''}
                {fmtQty(totals.diff)}
              </b>
            </span>
          )}
        </div>
      </Section>

      {/* Bottom bar */}
      <div className="flex items-center justify-between gap-3 px-0.5 py-0.5">
        <span className="text-[11.5px] text-slate-400">Kaydetmeden çıkarsanız değişiklikler kaybolur.</span>
        <div className="flex gap-2">
          <Link
            href="/dashboard/stock/hareketler"
            className="inline-flex h-10 items-center rounded-[10px] px-3.5 text-[13px] font-medium text-text-body transition hover:bg-slate-100"
          >
            Vazgeç
          </Link>
          <button
            type="button"
            onClick={() => void doSave()}
            disabled={submitting}
            className="inline-flex h-10 items-center gap-2 rounded-[10px] bg-gradient-to-br from-primary to-primary-glow px-4 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.3)] transition hover:opacity-95 disabled:opacity-60"
          >
            {submitting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Check className="h-[15px] w-[15px]" strokeWidth={2.4} />}
            Hareketi Kaydet
          </button>
        </div>
      </div>
    </FullscreenWizardShell>
  );
}
