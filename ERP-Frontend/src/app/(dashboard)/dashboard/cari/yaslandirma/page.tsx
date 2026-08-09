'use client';

/**
 * Vade Yaşlandırma Raporu
 *
 * Anchor (referans) tarih üzerinden cari hareketlerin vade dilimi dağılımı.
 * Hem geçmiş yaşlandırma (vadesi geçmiş — overdue) hem gelecek yaşlandırma
 * (vadesi gelmemiş) tek ekranda; tarih girilerek herhangi bir günde yaşlandırma
 * yapılabilir.
 *
 * Backend: `getAllPartnerVoucherAgingLines` — her satırın `due_date` (yoksa
 * `document_date`) ile anchor arasındaki fark dilim belirler.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  Clock,
  Download,
  FileText,
  RefreshCw,
  Search,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import Link from 'next/link';
import {
  getPartners,
  getAllPartnerVoucherAgingLines,
  type PartnerAgingLine,
} from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';

/* ----------------------------------------------------------- */
/* Helpers                                                     */
/* ----------------------------------------------------------- */

function fmtMoney(value: number): string {
  const n = Math.abs(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? '-' : ''}₺${n}`;
}

function fmtCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `₺${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `₺${(value / 1_000).toFixed(1)}K`;
  return `₺${value.toFixed(0)}`;
}

function num(v: string | null | undefined): number {
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function partnerLabel(p: PartnerResponse): string {
  if (p.legal_name?.trim()) return p.legal_name;
  const full = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return full || p.search_name || p.code;
}

function classifyPartner(p: PartnerResponse): 'musteri' | 'tedarikci' | 'mixed' {
  const c = p.roles.is_customer;
  const s = p.roles.is_supplier;
  if (c && s) return 'mixed';
  if (s) return 'tedarikci';
  return 'musteri';
}

/** İki gün arasındaki tam gün farkı (timezone-free). +N → due geçmiş, −N → gelecekte. */
function daysDiff(anchor: string, dueOrDoc: string): number {
  const a = new Date(`${anchor}T00:00:00Z`).getTime();
  const d = new Date(`${dueOrDoc}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(d)) return 0;
  return Math.round((a - d) / 86_400_000);
}

function Avatar({ p }: { p: PartnerResponse }) {
  const type = classifyPartner(p);
  const colors = type === 'musteri'
    ? { bg: 'linear-gradient(135deg,#dbeafe,#bfdbfe)', fg: '#1d4ed8' }
    : type === 'tedarikci'
      ? { bg: 'linear-gradient(135deg,#fef3c7,#fde68a)', fg: '#a16207' }
      : { bg: 'linear-gradient(135deg,#e0e7ff,#c7d2fe)', fg: '#4338ca' };
  const initials = (() => {
    const label = partnerLabel(p);
    const parts = label.split(/\s+/).filter(Boolean);
    if (parts.length === 0) return '?';
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
  })();
  return (
    <div
      className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px] text-[11px] font-bold"
      style={{ background: colors.bg, color: colors.fg }}
    >
      {initials}
    </div>
  );
}

/* ----------------------------------------------------------- */
/* Bucket tanımları                                            */
/* ----------------------------------------------------------- */

type BucketKey =
  | 'past_90p'
  | 'past_61_90'
  | 'past_31_60'
  | 'past_1_30'
  | 'current'
  | 'future_1_30'
  | 'future_31_60'
  | 'future_61_90'
  | 'future_90p';

type BucketMeta = {
  key: BucketKey;
  label: string;
  short: string;
  side: 'past' | 'current' | 'future';
  match: (diff: number) => boolean;
  color: string;
  stripe: string;
};

const BUCKETS: BucketMeta[] = [
  { key: 'past_90p',    label: '90+ gün geç', short: '90+',  side: 'past',    match: (d) => d > 90,            color: '#7f1d1d', stripe: 'linear-gradient(180deg,#fca5a5,#7f1d1d)' },
  { key: 'past_61_90',  label: '61-90 geç',   short: '61-90', side: 'past',    match: (d) => d > 60 && d <= 90, color: '#b91c1c', stripe: 'linear-gradient(180deg,#fca5a5,#b91c1c)' },
  { key: 'past_31_60',  label: '31-60 geç',   short: '31-60', side: 'past',    match: (d) => d > 30 && d <= 60, color: '#dc2626', stripe: 'linear-gradient(180deg,#fb923c,#dc2626)' },
  { key: 'past_1_30',   label: '1-30 geç',    short: '1-30',  side: 'past',    match: (d) => d > 0 && d <= 30,  color: '#ea580c', stripe: 'linear-gradient(180deg,#fbbf24,#ea580c)' },
  { key: 'current',     label: 'Bugün',       short: 'Bugün', side: 'current', match: (d) => d === 0,           color: '#0f766e', stripe: 'linear-gradient(180deg,#5eead4,#0f766e)' },
  { key: 'future_1_30', label: '1-30 sonra',  short: '1-30',  side: 'future',  match: (d) => d < 0 && d >= -30, color: '#1d4ed8', stripe: 'linear-gradient(180deg,#93c5fd,#1d4ed8)' },
  { key: 'future_31_60',label: '31-60 sonra', short: '31-60', side: 'future',  match: (d) => d < -30 && d >= -60, color: '#1e40af', stripe: 'linear-gradient(180deg,#93c5fd,#1e40af)' },
  { key: 'future_61_90',label: '61-90 sonra', short: '61-90', side: 'future',  match: (d) => d < -60 && d >= -90, color: '#1e3a8a', stripe: 'linear-gradient(180deg,#a5b4fc,#1e3a8a)' },
  { key: 'future_90p',  label: '90+ gün sonra', short: '90+', side: 'future',  match: (d) => d < -90,           color: '#312e81', stripe: 'linear-gradient(180deg,#c7d2fe,#312e81)' },
];

type Buckets = Record<BucketKey, number>;
const EMPTY_BUCKETS: Buckets = {
  past_90p: 0, past_61_90: 0, past_31_60: 0, past_1_30: 0,
  current: 0,
  future_1_30: 0, future_31_60: 0, future_61_90: 0, future_90p: 0,
};

function bucketKeyForDays(diff: number): BucketKey {
  return BUCKETS.find((b) => b.match(diff))?.key ?? 'current';
}

/* ----------------------------------------------------------- */
/* Sayfa                                                        */
/* ----------------------------------------------------------- */

type TipKey = 'musteri' | 'tedarikci';

export default function YaslandirmaPage() {
  const today = useMemo(() => new Date().toISOString().slice(0, 10), []);
  const [anchorDate, setAnchorDate] = useState<string>(today);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [lines, setLines] = useState<PartnerAgingLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [tip, setTip] = useState<TipKey>('musteri');
  /** Bir bucket'a tıklayınca tabloyu o dilime filtrele. */
  const [activeBucket, setActiveBucket] = useState<BucketKey | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [pl, ln] = await Promise.all([
        getPartners(),
        getAllPartnerVoucherAgingLines().catch(() => [] as PartnerAgingLine[]),
      ]);
      setPartners(pl);
      setLines(ln);
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { detail?: string; message?: string } } };
      setErr(ax.response?.data?.detail || ax.response?.data?.message || 'Veri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const partnerMap = useMemo(() => {
    const m = new Map<string, PartnerResponse>();
    for (const p of partners) m.set(p.id, p);
    return m;
  }, [partners]);

  /** Anchor tarihine göre her partner için bucket toplamları + signed net. */
  const aggregated = useMemo(() => {
    type Row = { partner: PartnerResponse; buckets: Buckets; total: number; net: number };
    const byPartner = new Map<string, Row>();

    for (const ln of lines) {
      const p = partnerMap.get(ln.partner_id);
      if (!p) continue;
      const effectiveDue = ln.due_date?.trim() || ln.document_date;
      const diff = daysDiff(anchorDate, effectiveDue);
      const signedAmount = num(ln.borc_local) - num(ln.alacak_local); // + = cari bize borçlu (alacaklıyız)
      if (signedAmount === 0) continue;

      let row = byPartner.get(ln.partner_id);
      if (!row) {
        row = { partner: p, buckets: { ...EMPTY_BUCKETS }, total: 0, net: 0 };
        byPartner.set(ln.partner_id, row);
      }

      /** Dilime **işaretli** tutar düşer (+ cari borçlu, − cari lehine). */
      const key = bucketKeyForDays(diff);
      row.buckets[key] += signedAmount;
      row.net += signedAmount;
      row.total += Math.abs(signedAmount);
    }

    return Array.from(byPartner.values());
  }, [lines, partnerMap, anchorDate]);

  /**
   * Filtre: cari **rolüne** göre (bakiye işaretine göre değil).
   * Karma cariler her iki sekmede de görünür — böylece pozitif bakiyeli bir
   * tedarikçi "Müşteriler (Alacak)" altında listelenmez.
   */
  const filtered = useMemo(() => {
    return aggregated
      .filter((r) => {
        if (r.net === 0) return false;
        const cls = classifyPartner(r.partner);
        if (tip === 'musteri' && cls === 'tedarikci') return false;
        if (tip === 'tedarikci' && cls === 'musteri') return false;
        if (query.trim() && !partnerLabel(r.partner).toLowerCase().includes(query.toLowerCase())) {
          return false;
        }
        if (activeBucket && !((r.buckets[activeBucket] || 0))) return false;
        return true;
      })
      .sort((a, b) => Math.abs(b.net) - Math.abs(a.net));
  }, [aggregated, tip, query, activeBucket]);

  /**
   * Dilim toplamları **işaretli** tutulur: bir tahsilat (alacak) satırı borcu azaltır,
   * mutlak değerle toplanırsa vadesi geçmiş tutarı şişirir ve tablonun kendi "Net"
   * sütunuyla çelişir. Grafik ve oran çubuğu görsel oran için büyüklüğe ihtiyaç
   * duyduğundan mutlak toplamlar ayrıca (`*Abs`) tutulur.
   */
  const totals = useMemo(() => {
    const t: Buckets = { ...EMPTY_BUCKETS };
    const tAbs: Buckets = { ...EMPTY_BUCKETS };
    let grandAbs = 0;
    let netTotal = 0;
    let pastTotal = 0;
    let futureTotal = 0;
    let pastAbs = 0;
    let futureAbs = 0;
    let overdueCount = 0;
    for (const r of filtered) {
      for (const b of BUCKETS) {
        const v = r.buckets[b.key] || 0;
        t[b.key] += v;
        tAbs[b.key] += Math.abs(v);
        grandAbs += Math.abs(v);
        if (b.side === 'past') { pastTotal += v; pastAbs += Math.abs(v); }
        else if (b.side === 'future') { futureTotal += v; futureAbs += Math.abs(v); }
      }
      netTotal += r.net;
      const hasOverdue = BUCKETS.some((b) => b.side === 'past' && (r.buckets[b.key] || 0) !== 0);
      if (hasOverdue) overdueCount += 1;
    }
    return { buckets: t, bucketsAbs: tAbs, grandAbs, netTotal, pastTotal, futureTotal, pastAbs, futureAbs, overdueCount };
  }, [filtered]);

  /* --------------------------------------------------------- */
  /* Render                                                    */
  /* --------------------------------------------------------- */

  const bucketBarMax = useMemo(() => Math.max(...BUCKETS.map((b) => totals.bucketsAbs[b.key] || 0), 1), [totals]);

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/cari"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Cari yönetimine dön
      </Link>

      {/* Banner */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">Cari Yönetimi</div>
            <h1 className="mt-1.5 flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <Clock className="h-7 w-7 opacity-80" /> Vade yaşlandırma raporu
            </h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Referans tarihi belirleyin; vadesi geçmiş (geriye) ve vadesi gelmemiş (ileriye) tutarlar dilim
              dilim dağıtılır. Geçmiş yaşlandırma tahsilat takibi, gelecek yaşlandırma nakit planlaması için.
            </p>
          </div>
          <div className="flex shrink-0 items-end gap-2">
            <div className="flex flex-col gap-1">
              <span className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/65">Referans tarih</span>
              <div className="flex items-center gap-2 rounded-[11px] border border-white/25 bg-white/10 px-3 py-2 backdrop-blur">
                <Calendar className="h-3.5 w-3.5 text-white/80" />
                <input
                  type="date"
                  value={anchorDate}
                  onChange={(e) => setAnchorDate(e.target.value)}
                  className="bg-transparent text-[13px] font-medium text-white outline-none [color-scheme:dark]"
                />
                {anchorDate !== today && (
                  <button
                    type="button"
                    onClick={() => setAnchorDate(today)}
                    title="Bugüne dön"
                    className="ml-1 text-[10.5px] font-semibold text-white/70 hover:text-white"
                  >
                    Bugün
                  </button>
                )}
              </div>
            </div>
            <button
              type="button"
              disabled
              title="Excel dışa aktarım yakında"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/20 bg-white/10 px-3 text-[13px] font-medium text-white backdrop-blur disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
            <button
              type="button"
              disabled
              title="PDF çıktı yakında"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] disabled:opacity-60"
            >
              <FileText className="h-3.5 w-3.5" /> PDF
            </button>
          </div>
        </div>
      </div>

      {/* Üst KPI: Geçmiş / Bugün / Gelecek + Overdue cari sayısı */}
      <div className="grid grid-cols-[repeat(auto-fit,minmax(220px,1fr))] gap-3">
        <div className="surface-panel relative overflow-hidden rounded-[14px] px-4 py-3.5 pl-5">
          <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: 'linear-gradient(180deg,#fca5a5,#7f1d1d)' }} />
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
            <TrendingDown size={12} className="text-[color:var(--error)]" /> Vadesi Geçmiş
          </div>
          <div className="mt-1 font-mono text-[22px] font-bold tabular-nums text-[color:var(--error)]">{fmtMoney(totals.pastTotal)}</div>
          <div className="mt-1 text-[11.5px] text-[color:var(--ink-3)]">{totals.overdueCount} cari · acil takip</div>
        </div>
        <div className="surface-panel relative overflow-hidden rounded-[14px] px-4 py-3.5 pl-5">
          <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: 'linear-gradient(180deg,#5eead4,#0f766e)' }} />
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
            <Calendar size={12} className="text-[color:#0f766e]" /> Bugün Vadesinde
          </div>
          <div className="mt-1 font-mono text-[22px] font-bold tabular-nums" style={{ color: '#0f766e' }}>{fmtMoney(totals.buckets.current)}</div>
          <div className="mt-1 text-[11.5px] text-[color:var(--ink-3)]">Referans tarihi: {anchorDate}</div>
        </div>
        <div className="surface-panel relative overflow-hidden rounded-[14px] px-4 py-3.5 pl-5">
          <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: 'linear-gradient(180deg,#93c5fd,#1e3a8a)' }} />
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
            <TrendingUp size={12} className="text-[color:var(--primary)]" /> Vadesi Gelmemiş
          </div>
          <div className="mt-1 font-mono text-[22px] font-bold tabular-nums" style={{ color: 'var(--primary)' }}>{fmtMoney(totals.futureTotal)}</div>
          <div className="mt-1 text-[11.5px] text-[color:var(--ink-3)]">Nakit planlama</div>
        </div>
        <div className="surface-panel relative overflow-hidden rounded-[14px] px-4 py-3.5 pl-5">
          <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: 'linear-gradient(180deg,#94a3b8,#475569)' }} />
          <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
            <AlertTriangle size={12} className="text-[color:var(--ink-2)]" /> Genel Toplam
          </div>
          <div className="mt-1 font-mono text-[22px] font-bold tabular-nums text-[color:var(--ink)]">{fmtMoney(totals.netTotal)}</div>
          <div className="mt-1 text-[11.5px] text-[color:var(--ink-3)]">{filtered.length} cari · tüm dilimler</div>
        </div>
      </div>

      {/* Bucket grafiği — yatay bar chart, tıklanır */}
      <div className="surface-panel rounded-[14px] p-[16px_18px]">
        <div className="mb-2.5 flex items-center justify-between">
          <div>
            <h3 className="text-[14px] font-semibold text-[color:var(--ink)]">Dilim Dağılımı</h3>
            <p className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">
              Geçmiş ← {anchorDate} → Gelecek · dilime tıklayarak tabloyu filtreleyin
            </p>
          </div>
          {activeBucket && (
            <button
              type="button"
              onClick={() => setActiveBucket(null)}
              className="rounded-full border border-border bg-white px-3 py-1 text-[11.5px] font-medium text-[color:var(--ink-2)] hover:bg-slate-50"
            >
              Filtreyi temizle
            </button>
          )}
        </div>

        {/* Çubuklar — 9 dilim grid */}
        <div className="grid grid-cols-9 gap-1.5 items-end" style={{ height: 140 }}>
          {BUCKETS.map((b) => {
            const v = totals.buckets[b.key] || 0;
            // Çubuk yüksekliği büyüklüğe, etiket/tooltip işaretli değere göre.
            const mag = totals.bucketsAbs[b.key] || 0;
            const pct = bucketBarMax > 0 ? (mag / bucketBarMax) * 100 : 0;
            const active = activeBucket === b.key;
            return (
              <button
                key={b.key}
                type="button"
                onClick={() => setActiveBucket(active ? null : b.key)}
                className="group relative flex h-full flex-col items-stretch justify-end rounded-[8px] transition"
                style={{
                  background: active ? `${b.color}10` : 'transparent',
                  outline: active ? `2px solid ${b.color}80` : 'none',
                  outlineOffset: 2,
                }}
                title={`${b.label}: ${fmtMoney(v)}`}
              >
                <div
                  className="w-full rounded-t-[6px] transition-all"
                  style={{
                    height: `${Math.max(pct, mag > 0 ? 6 : 0)}%`,
                    background: b.stripe,
                    boxShadow: active ? `0 4px 14px ${b.color}40` : undefined,
                  }}
                />
                <div className="pointer-events-none absolute inset-x-0 -top-5 text-center text-[10px] font-mono tabular-nums text-[color:var(--ink-3)] opacity-0 group-hover:opacity-100">
                  {mag > 0 ? fmtCompact(v) : ''}
                </div>
              </button>
            );
          })}
        </div>

        {/* X axis etiketleri */}
        <div className="mt-1.5 grid grid-cols-9 gap-1.5">
          {BUCKETS.map((b) => (
            <div key={`label-${b.key}`} className="text-center">
              <div className="text-[10px] font-semibold uppercase tracking-[0.05em]" style={{ color: b.color }}>
                {b.short}
              </div>
              <div className="text-[9.5px] text-[color:var(--ink-4)]">
                {b.side === 'past' ? 'geç' : b.side === 'future' ? 'sonra' : 'bugün'}
              </div>
            </div>
          ))}
        </div>

        {/* Aşağı: oran bar (past vs future) */}
        <div className="mt-3 flex items-center gap-2">
          <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[color:var(--error)]">Geçmiş</span>
          <div className="flex h-2 flex-1 overflow-hidden rounded-full bg-[color:var(--neutral-soft,#f1f5f9)]">
            {totals.grandAbs > 0 && (
              <>
                <div style={{ width: `${(totals.pastAbs / totals.grandAbs) * 100}%`, background: 'linear-gradient(90deg,#dc2626,#fb923c)' }} />
                <div style={{ width: `${(Math.abs(totals.bucketsAbs.current) / totals.grandAbs) * 100}%`, background: '#0f766e' }} />
                <div style={{ width: `${(totals.futureAbs / totals.grandAbs) * 100}%`, background: 'linear-gradient(90deg,#93c5fd,#1e3a8a)' }} />
              </>
            )}
          </div>
          <span className="text-[10px] font-semibold uppercase tracking-[0.06em] text-[color:var(--primary)]">Gelecek</span>
        </div>
      </div>

      {/* Toolbar */}
      <div className="surface-panel flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari ara…"
            className="block w-full rounded-[10px] border border-border bg-white px-3 py-2 pl-9 text-[13px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
        </div>
        <div className="flex gap-1.5">
          {([
            { id: 'musteri' as const, label: 'Müşteriler' },
            { id: 'tedarikci' as const, label: 'Tedarikçiler' },
          ]).map((c) => {
            const active = tip === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setTip(c.id)}
                className="rounded-full border px-3 py-1.5 text-[12.5px] transition"
                style={{
                  borderColor: active ? 'var(--primary)' : 'var(--border)',
                  background: active ? 'var(--primary-soft)' : '#fff',
                  color: active ? 'var(--primary-strong)' : 'var(--ink-2)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 text-[12.5px] text-[color:var(--ink-2)] hover:bg-slate-50"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
        </button>
      </div>

      {err && <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">{err}</div>}

      {/* Tablo */}
      <div className="surface-panel overflow-hidden rounded-[14px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1200px] text-left text-[12.5px]">
            <thead className="border-b border-border-soft bg-white/60">
              <tr>
                <th className="sticky left-0 z-[1] bg-white/95 px-4 py-3 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">Cari</th>
                {BUCKETS.filter((b) => b.side === 'past').map((b) => (
                  <th key={b.key} className="px-2 py-3 text-right text-[10px] font-semibold uppercase tracking-[0.05em]" style={{ color: b.color }}>
                    {b.short} geç
                  </th>
                ))}
                <th className="px-2 py-3 text-right text-[10px] font-semibold uppercase tracking-[0.05em]" style={{ color: '#0f766e' }}>Bugün</th>
                {BUCKETS.filter((b) => b.side === 'future').map((b) => (
                  <th key={b.key} className="px-2 py-3 text-right text-[10px] font-semibold uppercase tracking-[0.05em]" style={{ color: b.color }}>
                    {b.short} ileri
                  </th>
                ))}
                <th className="px-4 py-3 text-right text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">Net</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={11} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-4)]">Yükleniyor…</td></tr>
              ) : filtered.length === 0 ? (
                <tr><td colSpan={11} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-4)]">
                  Bu filtreyle yaşlandırma satırı yok.
                </td></tr>
              ) : filtered.map((r) => (
                <tr
                  key={r.partner.id}
                  onClick={() => { window.location.href = `/dashboard/cari/goruntule/${r.partner.id}`; }}
                  className="row-hover cursor-pointer border-b border-border-soft transition-colors"
                >
                  <td className="sticky left-0 z-[1] bg-white px-4 py-2 group-hover:bg-slate-50">
                    <div className="flex items-center gap-2.5">
                      <Avatar p={r.partner} />
                      <div className="min-w-0">
                        <div className="truncate font-medium text-[color:var(--ink)]">{partnerLabel(r.partner)}</div>
                        <div className="text-[11px] text-[color:var(--ink-3)]">{r.partner.code}</div>
                      </div>
                    </div>
                  </td>
                  {BUCKETS.map((b) => {
                    // İşaretli gösterilir: negatif dilim = o vadede cari lehine bakiye.
                    const v = r.buckets[b.key] || 0;
                    return (
                      <td
                        key={b.key}
                        className="px-2 py-2 text-right font-mono tabular-nums"
                        style={{
                          color: v === 0 ? 'var(--ink-4)' : v < 0 ? 'var(--success)' : b.color,
                          fontWeight: v !== 0 && b.side === 'past' ? 600 : 400,
                          background: activeBucket === b.key && v !== 0 ? `${b.color}0d` : undefined,
                        }}
                      >
                        {v !== 0 ? fmtCompact(v) : '—'}
                      </td>
                    );
                  })}
                  <td className="px-4 py-2 text-right">
                    <span className="font-mono text-[13px] font-bold tabular-nums text-[color:var(--ink)]">
                      {fmtMoney(r.net)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
            {filtered.length > 0 && (
              <tfoot className="border-t-2 border-[color:var(--border)] bg-[rgba(248,251,255,0.7)]">
                <tr>
                  <td className="sticky left-0 z-[1] bg-[rgba(248,251,255,0.95)] px-4 py-2.5 text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-2)]">
                    Toplam ({filtered.length} cari)
                  </td>
                  {BUCKETS.map((b) => {
                    const v = totals.buckets[b.key] || 0;
                    return (
                      <td key={b.key} className="px-2 py-2.5 text-right font-mono text-[12px] font-bold tabular-nums" style={{ color: v === 0 ? 'var(--ink-4)' : v < 0 ? 'var(--success)' : b.color }}>
                        {v !== 0 ? fmtCompact(v) : '—'}
                      </td>
                    );
                  })}
                  <td className="px-4 py-2.5 text-right font-mono text-[13px] font-bold tabular-nums text-[color:var(--ink)]">
                    {fmtMoney(totals.netTotal)}
                  </td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>

      {/* Legend */}
      <div className="surface-panel rounded-[12px] p-3">
        <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">Dilim açıklamaları</div>
        <div className="mt-2 flex flex-wrap gap-3 text-[11.5px] text-[color:var(--ink-2)]">
          <div className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded" style={{ background: 'linear-gradient(135deg,#fca5a5,#7f1d1d)' }} /> Vadesi geçmiş — hızlı tahsilat takibi gerekir</div>
          <div className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded" style={{ background: '#0f766e' }} /> Referans tarihinde vade — bugün ödenmesi/tahsil edilmesi planlanan</div>
          <div className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded" style={{ background: 'linear-gradient(135deg,#93c5fd,#1e3a8a)' }} /> Vadesi gelmemiş — nakit akış projeksiyonu için</div>
          <div className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded bg-slate-300" /> Vade tarihi girilmemiş hareketler için belge tarihi kullanılır</div>
        </div>
      </div>
    </div>
  );
}
