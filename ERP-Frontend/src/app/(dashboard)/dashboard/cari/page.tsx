'use client';

/**
 * Cari Yönetimi — liste ekranı
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" (sap/project/app/screens-cari.jsx).
 *
 * Backend:
 *  - ✅ getPartners()                       → partner listesi
 *  - ✅ getPartnerVoucherBalanceSummary()   → borç/alacak/bakiye (onaylı fişlerden)
 *  - ✅ getAllPartnerVoucherAgingLines()    → vadesi geçen tutar (Yaşlandırma Raporu ile aynı kaynak)
 *  - ⚠️ segment/risk/lastTxn               → şu an backend'de yok; UI placeholder gösteriyor
 *
 * Not: KPI kartları cari **rolüne** göre hesaplanır (bakiye işaretine göre değil);
 * böylece pozitif bakiyeli bir tedarikçi "Alacak (müşteriden)" içinde sayılmaz.
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ChevronDown,
  ChevronUp,
  Contact,
  Download,
  Filter,
  Plus,
  RefreshCw,
  Search,
  Upload,
} from 'lucide-react';
import {
  getPartners,
  getPartnerVoucherBalanceSummary,
  getAllPartnerVoucherAgingLines,
} from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

function fmtMoney(value: number): string {
  const n = Math.abs(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? '-' : ''}₺${n}`;
}

function num(s: string | null | undefined): number {
  if (!s) return 0;
  const n = Number(s);
  return Number.isFinite(n) ? n : 0;
}

function partnerLabel(p: PartnerResponse): string {
  if (p.legal_name?.trim()) return p.legal_name;
  const full = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return full || p.search_name || p.code;
}

/** Address[0].city varsa onu kullan. */
function partnerCity(p: PartnerResponse): string {
  return p.addresses?.[0]?.city || '';
}

function partnerInitials(p: PartnerResponse): string {
  const label = partnerLabel(p);
  const parts = label.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

type PartnerType = 'musteri' | 'tedarikci' | 'mixed';

function classifyPartner(p: PartnerResponse): PartnerType {
  const c = p.roles.is_customer;
  const s = p.roles.is_supplier;
  if (c && s) return 'mixed';
  if (s) return 'tedarikci';
  return 'musteri';
}

/** Bugün (yerel) → YYYY-MM-DD. Yaşlandırma Raporu ile aynı anchor mantığı. */
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** anchor − vade (gün). Pozitif ⇒ vadesi geçmiş. yaslandirma/page.tsx ile birebir aynı. */
function daysDiff(anchor: string, dueOrDoc: string): number {
  const a = new Date(`${anchor}T00:00:00Z`).getTime();
  const d = new Date(`${dueOrDoc}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(d)) return 0;
  return Math.round((a - d) / 86_400_000);
}

/* ------------------------------------------------------------------ */
/* Sub-components                                                     */
/* ------------------------------------------------------------------ */

function Avatar({ p, size = 32 }: { p: PartnerResponse; size?: number }) {
  const type = classifyPartner(p);
  const colors =
    type === 'musteri'
      ? { bg: 'linear-gradient(135deg,#dbeafe,#bfdbfe)', fg: '#1d4ed8' }
      : type === 'tedarikci'
        ? { bg: 'linear-gradient(135deg,#fef3c7,#fde68a)', fg: '#a16207' }
        : { bg: 'linear-gradient(135deg,#e0e7ff,#c7d2fe)', fg: '#4338ca' };
  return (
    <div
      className="grid shrink-0 place-items-center rounded-[9px] font-bold"
      style={{
        width: size,
        height: size,
        background: colors.bg,
        color: colors.fg,
        fontSize: Math.round(size * 0.4),
      }}
    >
      {partnerInitials(p)}
    </div>
  );
}

function KpiCard({
  active, onClick, label, value, count, valueTone, sub,
}: {
  active: boolean;
  /** Verilmezse kart tıklanamaz (filtre karşılığı olmayan özet KPI'lar için). */
  onClick?: () => void;
  label: string;
  value: string;
  count?: number;
  valueTone?: 'good' | 'bad';
  sub: string;
}) {
  const stripe =
    valueTone === 'bad'
      ? 'linear-gradient(180deg,#fca5a5,#dc2626)'
      : valueTone === 'good'
        ? 'linear-gradient(180deg,#34d399,#16a34a)'
        : 'linear-gradient(180deg,#00a8e8,#0066cc)';
  const body = (
    <>
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: stripe }} />
      <div className="mb-1.5 flex items-center gap-2">
        <span className="flex-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">{label}</span>
        {count != null && <span className="font-mono text-[11px] text-[color:var(--ink-4)]">{count} adet</span>}
      </div>
      <div
        className="font-mono text-[22px] font-semibold tabular-nums tracking-tight"
        style={{ color: valueTone === 'bad' ? 'var(--error)' : valueTone === 'good' ? 'var(--success)' : 'var(--ink)' }}
      >
        {value}
      </div>
      <div className="mt-1 text-[11.5px] text-[color:var(--ink-3)]">{sub}</div>
    </>
  );
  const base = 'surface-panel relative h-full overflow-hidden rounded-[14px] px-4 pl-5 py-3.5 text-left';
  if (!onClick) {
    return <div className={base}>{body}</div>;
  }
  return (
    <button
      type="button"
      onClick={onClick}
      className={`${base} transition hover:-translate-y-0.5 hover:shadow-[0_24px_55px_rgba(8,31,72,0.10)]`}
      style={{ outline: active ? '2px solid var(--primary)' : 'none', outlineOffset: '-1px' }}
    >
      {body}
    </button>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

type ChipKey = 'hepsi' | 'musteri' | 'tedarikci' | 'karma' | 'gecikmis';
type KpiKey = 'alacak' | 'borc' | 'gecikmis' | null;

type SortKey = 'code' | 'name' | 'type' | 'balance';
type SortDir = 'asc' | 'desc';

export default function CariListPage() {
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [balanceMap, setBalanceMap] = useState<Map<string, number>>(new Map());
  const [overdueMap, setOverdueMap] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<ChipKey>('hepsi');
  const [kpi, setKpi] = useState<KpiKey>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'balance', dir: 'desc' });

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [list, balRows, agingLines] = await Promise.all([
        getPartners(),
        getPartnerVoucherBalanceSummary().catch(() => []),
        getAllPartnerVoucherAgingLines().catch(() => []),
      ]);
      setPartners(list);
      const m = new Map<string, number>();
      for (const b of balRows) m.set(b.partner_id, num(b.bakiye));
      setBalanceMap(m);

      /* Vadesi geçen: Yaşlandırma Raporu ile aynı hesap (due_date yoksa document_date). */
      const anchor = todayIso();
      const ov = new Map<string, number>();
      for (const ln of agingLines) {
        const effectiveDue = ln.due_date?.trim() || ln.document_date;
        if (daysDiff(anchor, effectiveDue) <= 0) continue;
        const signed = num(ln.borc_local) - num(ln.alacak_local);
        if (signed === 0) continue;
        ov.set(ln.partner_id, (ov.get(ln.partner_id) ?? 0) + signed);
      }
      setOverdueMap(ov);
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { detail?: string; message?: string } } };
      setErr(ax.response?.data?.detail || ax.response?.data?.message || 'Cari listesi yüklenemedi.');
      setPartners([]);
      setBalanceMap(new Map());
      setOverdueMap(new Map());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  /**
   * Aggregates — sınıflandırma cari **rolüne** göre yapılır.
   * (Önceki sürüm bakiye işaretine bakıyordu; pozitif bakiyeli tedarikçi
   *  "Alacak (müşteriden)" kartında sayılıyordu.)
   */
  const totals = useMemo(() => {
    let alacak = 0;
    let alacakCount = 0;
    let borc = 0;
    let borcCount = 0;
    let net = 0;
    let overdue = 0;
    let overdueCount = 0;
    for (const p of partners) {
      const bal = balanceMap.get(p.id) ?? 0;
      net += bal;
      if (p.roles.is_customer && bal > 0) {
        alacak += bal;
        alacakCount += 1;
      }
      if (p.roles.is_supplier && bal < 0) {
        borc += Math.abs(bal);
        borcCount += 1;
      }
      const ov = overdueMap.get(p.id) ?? 0;
      if (ov > 0) {
        overdue += ov;
        overdueCount += 1;
      }
    }
    return {
      alacak,
      alacakCount,
      borc,
      borcCount,
      overdue,
      overdueCount,
      net,
      total: partners.length,
    };
  }, [partners, balanceMap, overdueMap]);

  const filteredSorted = useMemo(() => {
    let list = partners;

    if (chip === 'musteri') list = list.filter((p) => classifyPartner(p) === 'musteri');
    else if (chip === 'tedarikci') list = list.filter((p) => classifyPartner(p) === 'tedarikci');
    else if (chip === 'karma') list = list.filter((p) => classifyPartner(p) === 'mixed');
    else if (chip === 'gecikmis') list = list.filter((p) => (overdueMap.get(p.id) ?? 0) > 0);

    if (kpi === 'alacak') list = list.filter((p) => p.roles.is_customer && (balanceMap.get(p.id) ?? 0) > 0);
    if (kpi === 'borc') list = list.filter((p) => p.roles.is_supplier && (balanceMap.get(p.id) ?? 0) < 0);
    if (kpi === 'gecikmis') list = list.filter((p) => (overdueMap.get(p.id) ?? 0) > 0);

    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((p) => {
        return (
          partnerLabel(p).toLowerCase().includes(q) ||
          p.code.toLowerCase().includes(q) ||
          (p.tax_id || '').includes(q) ||
          partnerCity(p).toLowerCase().includes(q)
        );
      });
    }

    const arr = [...list];
    arr.sort((a, b) => {
      let cmp = 0;
      if (sort.key === 'code') cmp = a.code.localeCompare(b.code, 'tr');
      else if (sort.key === 'name') cmp = partnerLabel(a).localeCompare(partnerLabel(b), 'tr');
      else if (sort.key === 'type') cmp = classifyPartner(a).localeCompare(classifyPartner(b));
      else if (sort.key === 'balance') cmp = (balanceMap.get(a.id) ?? 0) - (balanceMap.get(b.id) ?? 0);
      return sort.dir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [partners, balanceMap, overdueMap, chip, kpi, query, sort]);

  function toggleSort(key: SortKey) {
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }));
  }

  function SortHeader({ k, label, align = 'left' }: { k: SortKey; label: string; align?: 'left' | 'right' }) {
    const active = sort.key === k;
    const Ico = sort.dir === 'asc' ? ChevronUp : ChevronDown;
    return (
      <button
        type="button"
        onClick={() => toggleSort(k)}
        className="flex w-full items-center gap-1 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)] hover:text-[color:var(--ink)]"
        style={{ justifyContent: align === 'right' ? 'flex-end' : 'flex-start' }}
      >
        <span>{label}</span>
        {active && <Ico className="h-3 w-3" />}
      </button>
    );
  }

  /* counts for chips */
  const counts = useMemo(() => ({
    hepsi:     partners.length,
    musteri:   partners.filter((p) => classifyPartner(p) === 'musteri').length,
    tedarikci: partners.filter((p) => classifyPartner(p) === 'tedarikci').length,
    karma:     partners.filter((p) => classifyPartner(p) === 'mixed').length,
    gecikmis:  partners.filter((p) => (overdueMap.get(p.id) ?? 0) > 0).length,
  }), [partners, overdueMap]);

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      {/* Page banner */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">Cari Yönetimi</div>
            <h1 className="mt-1.5 flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <Contact className="h-7 w-7 shrink-0 opacity-80" />
              Müşteri ve tedarikçi kartları
            </h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Cari hesaplarınızın bakiyelerini ve hareketlerini tek ekrandan yönetin. Tahsilat, ödeme ve çek
              işlemlerini cari kartı üstünden başlatın.
            </p>
            <div className="mt-3 flex flex-wrap gap-5 text-white/80">
              <Stat label="Toplam cari" value={String(totals.total)} mono />
              <Stat label="Net bakiye" value={fmtMoney(totals.net)} mono />
              <Stat label="Borç (tedarikçi)" value={fmtMoney(totals.borc)} mono />
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              disabled
              title="Toplu içe aktarım yakında"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/20 bg-white/10 px-3 text-[13px] font-medium text-white backdrop-blur transition disabled:opacity-50"
            >
              <Upload className="h-3.5 w-3.5" /> Toplu İçe Aktar
            </button>
            <Link
              href="/dashboard/cari/yeni"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] transition hover:-translate-y-px hover:shadow-[0_12px_28px_rgba(0,0,0,0.20)]"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni Cari
            </Link>
          </div>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        <KpiCard
          active={kpi === 'alacak'}
          onClick={() => setKpi(kpi === 'alacak' ? null : 'alacak')}
          label="Alacak (müşteriden)"
          value={fmtMoney(totals.alacak)}
          count={totals.alacakCount}
          sub={`${totals.alacakCount} müşteri rolündeki cari`}
        />
        <KpiCard
          active={kpi === 'borc'}
          onClick={() => setKpi(kpi === 'borc' ? null : 'borc')}
          label="Borç (tedarikçiye)"
          value={fmtMoney(totals.borc)}
          count={totals.borcCount}
          sub={`${totals.borcCount} tedarikçi rolündeki cari`}
        />
        <KpiCard
          active={kpi === 'gecikmis'}
          onClick={() => setKpi(kpi === 'gecikmis' ? null : 'gecikmis')}
          label="Vadesi geçen"
          value={fmtMoney(totals.overdue)}
          count={totals.overdueCount}
          valueTone={totals.overdue > 0 ? 'bad' : undefined}
          sub={`${totals.overdueCount} cari · Yaşlandırma Raporu ile aynı kaynak`}
        />
        {/* Özet KPI — karşılığı olan bir liste filtresi yok, bu yüzden tıklanamaz. */}
        <KpiCard
          active={false}
          label="Net bakiye"
          value={fmtMoney(totals.net)}
          valueTone={totals.net < 0 ? 'bad' : 'good'}
          sub="Müşteri − Tedarikçi"
        />
      </div>

      {/* Toolbar */}
      <div className="surface-panel flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari adı, kodu, vergi no veya şehir ara…"
            className="block w-full rounded-[10px] border border-border bg-white px-3 py-2 pl-9 text-[13px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'hepsi',     label: 'Hepsi',         count: counts.hepsi },
            { id: 'musteri',   label: 'Müşteri',       count: counts.musteri },
            { id: 'tedarikci', label: 'Tedarikçi',     count: counts.tedarikci },
            { id: 'karma',     label: 'Karma',         count: counts.karma },
            { id: 'gecikmis',  label: 'Vadesi geçen',  count: counts.gecikmis },
          ] as const).map((c) => {
            const active = chip === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setChip(c.id)}
                className="inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[12.5px] transition"
                style={{
                  borderColor: active ? 'var(--primary)' : 'var(--border)',
                  background: active ? 'var(--primary-soft)' : '#fff',
                  color: active ? 'var(--primary-strong)' : 'var(--ink-2)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                {c.label}
                <span className="font-mono text-[10.5px] opacity-70">{c.count}</span>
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
        <button
          type="button"
          disabled
          title="Gelişmiş filtre yakında"
          className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 text-[12.5px] text-[color:var(--ink-2)] opacity-60"
        >
          <Filter className="h-3.5 w-3.5" /> Filtrele
        </button>
        <button
          type="button"
          disabled
          title="Excel dışa aktarım yakında"
          className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 text-[12.5px] text-[color:var(--ink-2)] opacity-60"
        >
          <Download className="h-3.5 w-3.5" /> Excel
        </button>
      </div>

      {err && <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">{err}</div>}

      {/* Table */}
      <div className="surface-panel overflow-hidden rounded-[14px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[920px] text-left text-[13px]">
            <thead className="border-b border-border-soft bg-white/60">
              <tr>
                <th className="px-4 py-3"><SortHeader k="code"    label="Kod" /></th>
                <th className="px-4 py-3"><SortHeader k="name"    label="Cari Adı" /></th>
                <th className="px-4 py-3"><SortHeader k="type"    label="Tip" /></th>
                <th className="px-4 py-3 text-right text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">Vadesi Geçen</th>
                <th className="px-4 py-3 text-right"><SortHeader k="balance" label="Bakiye" align="right" /></th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-4)]">Yükleniyor…</td></tr>
              ) : filteredSorted.length === 0 ? (
                <tr><td colSpan={5} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-4)]">Kayıt bulunamadı.</td></tr>
              ) : (
                filteredSorted.map((p) => {
                  const type = classifyPartner(p);
                  const bal = balanceMap.get(p.id) ?? 0;
                  const overdue = overdueMap.get(p.id) ?? 0;
                  const city = partnerCity(p);
                  return (
                    <tr
                      key={p.id}
                      className="row-hover border-b border-border-soft transition-colors cursor-pointer"
                      onClick={() => { window.location.href = `/dashboard/cari/goruntule/${p.id}`; }}
                    >
                      <td className="px-4 py-2.5 font-mono text-[12px] text-[color:var(--ink-3)]">{p.code}</td>
                      <td className="px-4 py-2.5">
                        <div className="flex items-center gap-2.5">
                          <Avatar p={p} />
                          <div className="min-w-0">
                            <div className="font-medium text-[color:var(--ink)]">{partnerLabel(p)}</div>
                            <div className="mt-0.5 flex items-center gap-1.5 text-[11.5px] text-[color:var(--ink-3)]">
                              {city && (<><span>{city}</span><span className="text-[color:var(--ink-4)]">·</span></>)}
                              <span className="font-mono">{p.tax_id || '—'}</span>
                            </div>
                          </div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
                          style={
                            type === 'musteri' ? { background: '#dbeafe', color: '#1d4ed8' } :
                            type === 'tedarikci' ? { background: 'var(--primary-soft)', color: 'var(--primary-strong)' } :
                            { background: '#e0e7ff', color: '#4338ca' }
                          }
                        >
                          {type === 'musteri' ? 'Müşteri' : type === 'tedarikci' ? 'Tedarikçi' : 'Karma'}
                        </span>
                      </td>
                      <td
                        className="px-4 py-2.5 text-right font-mono text-[12.5px] tabular-nums"
                        style={{ color: overdue > 0 ? 'var(--error)' : 'var(--ink-4)' }}
                      >
                        {overdue > 0 ? fmtMoney(overdue) : '—'}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <div
                          className="font-mono text-[14.5px] font-semibold tabular-nums"
                          style={{ color: bal < 0 ? 'var(--error)' : 'var(--ink)' }}
                        >
                          {fmtMoney(bal)}
                        </div>
                        <div className="mt-0.5 text-[11px] text-[color:var(--ink-3)]">{bal >= 0 ? 'Alacak' : 'Borç'}</div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border-soft bg-white/40 px-4 py-2.5 text-[12px] text-[color:var(--ink-3)]">
          <span>Toplam {filteredSorted.length} kayıt</span>
        </div>
      </div>
    </div>
  );
}

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/55">{label}</div>
      <div className={`mt-0.5 text-[15px] font-semibold ${mono ? 'font-mono tabular-nums' : ''} text-white`}>{value}</div>
    </div>
  );
}
