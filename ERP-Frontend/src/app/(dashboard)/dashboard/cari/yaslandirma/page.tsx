'use client';

/**
 * Vade Yaşlandırma Raporu
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" (screens-cari.jsx YaslandirmaScreen).
 *
 * Backend:
 *  - ✅ getPartners() + getPartnerVoucherBalanceSummary()
 *  - ⚠️ vade dilimi (0-30 / 31-60 / 61-90 / 90+) backend'de yok; toplam bakiye 0-30
 *       diliminde varsayılıyor + uyarı notu
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Clock, Download, FileText, RefreshCw, Search } from 'lucide-react';
import Link from 'next/link';
import {
  getPartners,
  getPartnerVoucherBalanceSummary,
} from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';

function fmtMoney(value: number): string {
  const n = Math.abs(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? '-' : ''}₺${n}`;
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

function BarMini({ segments }: { segments: number[] }) {
  const total = segments.reduce((s, v) => s + v, 0);
  if (total <= 0) return null;
  const colors = ['var(--primary)', 'var(--warning)', '#fb923c', 'var(--error)'];
  return (
    <div className="flex h-1.5 w-[120px] overflow-hidden rounded-[3px] bg-[color:var(--neutral-soft,#f1f5f9)]">
      {segments.map((v, i) => v > 0 && (
        <div key={i} style={{ width: `${(v / total) * 100}%`, background: colors[i] }} />
      ))}
    </div>
  );
}

type TipKey = 'musteri' | 'tedarikci';

export default function YaslandirmaPage() {
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [balanceMap, setBalanceMap] = useState<Map<string, number>>(new Map());
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [query, setQuery] = useState('');
  const [tip, setTip] = useState<TipKey>('musteri');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [list, balRows] = await Promise.all([
        getPartners(),
        getPartnerVoucherBalanceSummary().catch(() => []),
      ]);
      setPartners(list);
      const m = new Map<string, number>();
      for (const b of balRows) m.set(b.partner_id, num(b.bakiye));
      setBalanceMap(m);
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { detail?: string; message?: string } } };
      setErr(ax.response?.data?.detail || ax.response?.data?.message || 'Veri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const rows = useMemo(() => {
    const filtered = partners.filter((p) => {
      const t = classifyPartner(p);
      const matchTip = tip === 'musteri' ? t === 'musteri' || t === 'mixed' : t === 'tedarikci' || t === 'mixed';
      const bal = balanceMap.get(p.id) ?? 0;
      if (Math.abs(bal) <= 0) return false;
      if (query.trim() && !partnerLabel(p).toLowerCase().includes(query.toLowerCase())) return false;
      return matchTip;
    });
    return filtered.map((p) => {
      const bal = Math.abs(balanceMap.get(p.id) ?? 0);
      /** Şu an backend'de overdue/dilim yok. Tümünü 0-30 dilimine düşürüyoruz. */
      return {
        ...p,
        b1: bal,
        b2: 0,
        b3: 0,
        b4: 0,
        total: bal,
      };
    });
  }, [partners, balanceMap, tip, query]);

  const totals = useMemo(() => rows.reduce((acc, r) => ({
    b1: acc.b1 + r.b1, b2: acc.b2 + r.b2, b3: acc.b3 + r.b3, b4: acc.b4 + r.b4, total: acc.total + r.total,
  }), { b1: 0, b2: 0, b3: 0, b4: 0, total: 0 }), [rows]);

  const buckets = [
    { key: 'b1', label: '0–30 gün',   value: totals.b1, sub: 'Vadesi gelmemiş',   stripe: 'linear-gradient(180deg,#60a5fa,#1d4ed8)', tone: 'var(--ink)' },
    { key: 'b2', label: '31–60 gün',  value: totals.b2, sub: 'Hatırlatma yapın',  stripe: 'linear-gradient(180deg,#fbbf24,#d97706)', tone: 'var(--warning)' },
    { key: 'b3', label: '61–90 gün',  value: totals.b3, sub: 'Yoğun takip',       stripe: 'linear-gradient(180deg,#fb923c,#ea580c)', tone: 'var(--warning)' },
    { key: 'b4', label: '90+ gün',    value: totals.b4, sub: 'Hukuki süreç',      stripe: 'linear-gradient(180deg,#fca5a5,#dc2626)', tone: 'var(--error)' },
  ];

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/cari"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Cari yönetimine dön
      </Link>

      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">Cari Yönetimi</div>
            <h1 className="mt-1.5 flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <Clock className="h-7 w-7 opacity-80" /> Vade yaşlandırma raporu
            </h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Cari hesaplarınızın vade dilimlerine göre dağılımını analiz edin. Tahsilat planlamanızı ve hukuki takip kararlarını bu rapor üzerinden yönetin.
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              disabled
              title="Excel dışa aktarım yakında"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/20 bg-white/10 px-3 text-[13px] font-medium text-white backdrop-blur disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" /> Excel İndir
            </button>
            <button
              type="button"
              disabled
              title="PDF çıktı yakında"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] disabled:opacity-60"
            >
              <FileText className="h-3.5 w-3.5" /> PDF Çıktı
            </button>
          </div>
        </div>
      </div>

      {/* Vade dilim KPI'ları */}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {buckets.map((b) => (
          <div key={b.key} className="surface-panel relative overflow-hidden rounded-[14px] px-4 py-3.5 pl-5">
            <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: b.stripe }} />
            <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">{b.label}</div>
            <div className="mt-1 font-mono text-[20px] font-semibold tabular-nums" style={{ color: b.tone }}>{fmtMoney(b.value)}</div>
            <div className="mt-1 text-[11.5px] text-[color:var(--ink-3)]">{b.sub}</div>
          </div>
        ))}
      </div>

      <p className="rounded-[10px] bg-amber-50 px-3 py-2 text-[12px] text-amber-900 ring-1 ring-amber-200">
        <strong>Not:</strong> Vade dilimi backend desteği henüz aktif değil — şu an toplam bakiyeler 0–30 gün dilimine düşürülüyor. `due_date` aggregation eklendiğinde gerçek dağılım gelecek.
      </p>

      {/* Toolbar */}
      <div className="surface-panel flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3">
        <div className="relative flex-1 min-w-[220px]">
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
            { id: 'musteri' as const, label: 'Müşteriler (Alacak)' },
            { id: 'tedarikci' as const, label: 'Tedarikçiler (Borç)' },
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

      <div className="surface-panel overflow-hidden rounded-[14px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-[13px]">
            <thead className="border-b border-border-soft bg-white/60">
              <tr>
                <th className="px-4 py-3 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">Cari</th>
                <th className="px-4 py-3 text-right text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">0–30 gün</th>
                <th className="px-4 py-3 text-right text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">31–60 gün</th>
                <th className="px-4 py-3 text-right text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">61–90 gün</th>
                <th className="px-4 py-3 text-right text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">90+ gün</th>
                <th className="px-4 py-3 text-right text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">Toplam</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-4)]">Yükleniyor…</td></tr>
              ) : rows.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-4)]">Bu filtreyle bakiyeli cari yok.</td></tr>
              ) : rows.map((r) => (
                <tr
                  key={r.id}
                  onClick={() => { window.location.href = `/dashboard/cari/goruntule/${r.id}`; }}
                  className="row-hover cursor-pointer border-b border-border-soft transition-colors"
                >
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-2.5">
                      <Avatar p={r} />
                      <div className="min-w-0">
                        <div className="font-medium text-[color:var(--ink)]">{partnerLabel(r)}</div>
                        <div className="text-[11.5px] text-[color:var(--ink-3)]">{r.code}{r.addresses?.[0]?.city ? ` · ${r.addresses[0].city}` : ''}</div>
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums" style={{ color: r.b1 > 0 ? 'var(--ink)' : 'var(--ink-4)' }}>
                    {r.b1 > 0 ? fmtMoney(r.b1) : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums" style={{ color: r.b2 > 0 ? 'var(--warning)' : 'var(--ink-4)' }}>
                    {r.b2 > 0 ? fmtMoney(r.b2) : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums" style={{ color: r.b3 > 0 ? 'var(--warning)' : 'var(--ink-4)', fontWeight: r.b3 > 0 ? 600 : 400 }}>
                    {r.b3 > 0 ? fmtMoney(r.b3) : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right font-mono tabular-nums" style={{ color: r.b4 > 0 ? 'var(--error)' : 'var(--ink-4)', fontWeight: r.b4 > 0 ? 700 : 400 }}>
                    {r.b4 > 0 ? fmtMoney(r.b4) : '—'}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="flex flex-col items-end gap-1">
                      <span className="font-mono text-[14px] font-bold tabular-nums text-[color:var(--ink)]">{fmtMoney(r.total)}</span>
                      <BarMini segments={[r.b1, r.b2, r.b3, r.b4]} />
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
