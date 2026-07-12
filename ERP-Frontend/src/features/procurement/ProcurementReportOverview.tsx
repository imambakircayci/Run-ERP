'use client';

import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  ClipboardList,
  FileText,
  Link2,
  Loader2,
  PackageCheck,
  RotateCcw,
  Scale,
  ShoppingCart,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import { fetchProcurementReport, type ProcurementReportData } from '@/features/procurement/services/procurementApi';

/* ───────────────────────── Biçimlendiriciler ───────────────────────── */
const n = (s: string | number | undefined) => {
  const v = typeof s === 'number' ? s : parseFloat((s || '0').replace(',', '.'));
  return Number.isFinite(v) ? v : 0;
};
const tl = (s: string | number | undefined, dec = 0) =>
  `${n(s).toLocaleString('tr-TR', { minimumFractionDigits: dec, maximumFractionDigits: dec })} ₺`;
const tlShort = (s: string | number | undefined) => {
  const v = n(s);
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })} Mn ₺`;
  if (Math.abs(v) >= 100_000) return `${(v / 1_000).toLocaleString('tr-TR', { maximumFractionDigits: 0 })} B ₺`;
  return tl(v);
};
const fmtDate = (iso: string | null | undefined) => {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : iso;
};

/* ───────────────────────── Yardımcı bileşenler ───────────────────────── */
function Section({
  title,
  hint,
  icon,
  right,
  children,
}: {
  title: string;
  hint?: string;
  icon?: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="rounded-2xl border border-slate-200/70 bg-white/90 p-4 shadow-[0_1px_2px_rgba(15,23,42,0.04),0_8px_24px_-16px_rgba(15,23,42,0.18)] sm:p-5">
      <div className="mb-3 flex items-start justify-between gap-3">
        <div className="flex items-start gap-2.5">
          {icon ? (
            <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-slate-600">
              {icon}
            </span>
          ) : null}
          <div>
            <h3 className="text-[13.5px] font-bold tracking-tight text-slate-800">{title}</h3>
            {hint ? <p className="mt-0.5 max-w-xl text-[11.5px] leading-relaxed text-slate-400">{hint}</p> : null}
          </div>
        </div>
        {right}
      </div>
      {children}
    </section>
  );
}

/** SVG donut — segments: [{value,color,label}] */
function Donut({
  segments,
  centerTop,
  centerSub,
  size = 132,
}: {
  segments: { value: number; color: string; label: string }[];
  centerTop: string;
  centerSub?: string;
  size?: number;
}) {
  const r = 52;
  const c = 2 * Math.PI * r;
  const total = segments.reduce((a, s) => a + s.value, 0) || 1;
  let offset = 0;
  return (
    <div className="flex items-center gap-4">
      <svg width={size} height={size} viewBox="0 0 140 140" className="shrink-0 -rotate-90">
        <circle cx="70" cy="70" r={r} fill="none" stroke="#eef2f7" strokeWidth="16" />
        {segments.map((s, i) => {
          const len = (s.value / total) * c;
          const el = (
            <circle
              key={i}
              cx="70"
              cy="70"
              r={r}
              fill="none"
              stroke={s.color}
              strokeWidth="16"
              strokeLinecap="round"
              strokeDasharray={`${Math.max(0, len - 2)} ${c}`}
              strokeDashoffset={-offset}
            />
          );
          offset += len;
          return el;
        })}
      </svg>
      <div className="min-w-0">
        <div className="font-mono text-2xl font-bold text-slate-900">{centerTop}</div>
        {centerSub ? <div className="text-[11.5px] text-slate-400">{centerSub}</div> : null}
        <div className="mt-2 space-y-1">
          {segments.map((s, i) => (
            <div key={i} className="flex items-center gap-2 text-[12px]">
              <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
              <span className="text-slate-600">{s.label}</span>
              <span className="ml-auto font-mono font-semibold text-slate-800">{s.value}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** SVG alan grafiği — son 6 ay alım trendi */
function AreaTrend({ points }: { points: { label: string; value: number }[] }) {
  const W = 620;
  const H = 150;
  const PAD = 8;
  const max = Math.max(...points.map((p) => p.value), 1);
  const stepX = points.length > 1 ? (W - PAD * 2) / (points.length - 1) : 0;
  const x = (i: number) => PAD + i * stepX;
  const y = (v: number) => H - 24 - (v / max) * (H - 44);
  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${x(i)},${y(p.value)}`).join(' ');
  const area = `${line} L ${x(points.length - 1)},${H - 24} L ${x(0)},${H - 24} Z`;
  return (
    <div className="w-full overflow-hidden">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" preserveAspectRatio="none" className="block">
        <defs>
          <linearGradient id="pr-area" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="var(--primary, #2563eb)" stopOpacity="0.28" />
            <stop offset="100%" stopColor="var(--primary, #2563eb)" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d={area} fill="url(#pr-area)" />
        <path d={line} fill="none" stroke="var(--primary, #2563eb)" strokeWidth="2.5" strokeLinejoin="round" strokeLinecap="round" />
        {points.map((p, i) => (
          <g key={i}>
            <circle cx={x(i)} cy={y(p.value)} r="3.5" fill="#fff" stroke="var(--primary, #2563eb)" strokeWidth="2" />
            {p.value > 0 ? (
              <text x={x(i)} y={y(p.value) - 9} textAnchor="middle" fontSize="11" fontWeight="600" fill="#475569">
                {tlShort(p.value)}
              </text>
            ) : null}
            <text x={x(i)} y={H - 6} textAnchor="middle" fontSize="11" fill="#94a3b8">
              {p.label}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

/** Yatay barlar (tedarikçi kırılımı vb.) */
function HBars({ rows, color }: { rows: { label: string; value: number; display: string; sub?: string }[]; color: string }) {
  const max = Math.max(...rows.map((r) => r.value), 1);
  return (
    <div className="space-y-2">
      {rows.map((r, i) => (
        <div key={i} className="flex items-center gap-3">
          <div className="w-40 shrink-0 truncate text-[12.5px] text-slate-700" title={r.label}>
            {r.label}
          </div>
          <div className="relative h-6 flex-1 overflow-hidden rounded-md bg-slate-100">
            <div
              className="absolute inset-y-0 left-0 rounded-md"
              style={{ width: `${Math.max(4, (r.value / max) * 100)}%`, background: color }}
            />
          </div>
          <div className="w-32 shrink-0 text-right">
            <span className="font-mono text-[12px] font-semibold text-slate-800">{r.display}</span>
            {r.sub ? <span className="ml-1 text-[11px] text-slate-400">{r.sub}</span> : null}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Genel amaçlı kompakt tablo */
function DataTable({
  cols,
  rows,
}: {
  cols: { key: string; label: string; right?: boolean; cls?: string }[];
  rows: Record<string, ReactNode>[];
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[12.5px]">
        <thead>
          <tr className="text-[10.5px] uppercase tracking-wide text-slate-400">
            {cols.map((c) => (
              <th key={c.key} className={`px-2 py-1.5 ${c.right ? 'text-right' : 'text-left'}`}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 ? (
            <tr>
              <td colSpan={cols.length} className="px-2 py-5 text-center text-[12px] text-slate-400">
                Kayıt yok
              </td>
            </tr>
          ) : (
            rows.map((r, i) => (
              <tr key={i} className="border-t border-slate-100 hover:bg-slate-50/60">
                {cols.map((c) => (
                  <td key={c.key} className={`px-2 py-1.5 ${c.right ? 'text-right font-mono' : ''} ${c.cls ?? ''}`}>
                    {r[c.key]}
                  </td>
                ))}
              </tr>
            ))
          )}
        </tbody>
      </table>
    </div>
  );
}

/* ───────────────────────── Ana rapor ───────────────────────── */
export default function ProcurementReportOverview({ period }: { period: string }) {
  const [data, setData] = useState<ProcurementReportData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    setLoading(true);
    fetchProcurementReport(period)
      .then((d) => active && setData(d))
      .catch(() => active && setData(null))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [period]);

  const funnel = useMemo(() => {
    if (!data) return [];
    const lc = data.lifecycle;
    return [
      { label: 'Talep', count: lc.requisitions.count, sub: '', Icon: ClipboardList, color: '#64748b' },
      { label: 'Sipariş', count: lc.orders.count, sub: tlShort(lc.orders.gross), Icon: ShoppingCart, color: '#6366f1' },
      { label: 'Mal Kabul', count: lc.receipts.count, sub: tlShort(lc.receipts.gross), Icon: PackageCheck, color: '#0ea5e9' },
      { label: 'Faturalanan', count: lc.invoiced.count, sub: tlShort(lc.invoiced.gross), Icon: FileText, color: '#10b981' },
    ];
  }, [data]);

  if (loading) {
    return (
      <div className="flex items-center justify-center gap-2 rounded-2xl border border-slate-200/70 bg-white/70 py-16 text-sm text-slate-500">
        <Loader2 className="h-4 w-4 animate-spin" /> Rapor hesaplanıyor…
      </div>
    );
  }
  if (!data) {
    return (
      <div className="rounded-2xl border border-rose-200 bg-rose-50/60 px-4 py-6 text-center text-sm text-rose-700">
        Rapor verisi alınamadı. Lütfen tekrar deneyin.
      </div>
    );
  }

  const lc = data.lifecycle;
  const pay = data.payables;
  const tw = data.three_way;
  const maxFunnel = Math.max(...funnel.map((f) => f.count), 1);

  // KPI hero
  const kpis = [
    {
      label: 'Faturalanan alım',
      value: tlShort(lc.invoiced.gross),
      sub: `${lc.invoiced.count} fatura`,
      Icon: FileText,
      ring: 'from-emerald-500/15 to-emerald-600/5 text-emerald-700',
    },
    {
      label: 'Açık tedarikçi borcu',
      value: pay ? tlShort(pay.open_total) : '—',
      sub: pay ? `${pay.supplier_count} tedarikçi` : '',
      Icon: Wallet,
      ring: 'from-violet-500/15 to-violet-600/5 text-violet-700',
    },
    {
      label: 'Vadesi geçen',
      value: pay ? tlShort(pay.overdue.amount) : '—',
      sub: pay ? `${pay.overdue.count} fatura` : '',
      Icon: AlertTriangle,
      ring: 'from-rose-500/15 to-rose-600/5 text-rose-700',
    },
    {
      label: 'Açık sipariş',
      value: String(data.open_items.open_orders),
      sub: `${data.open_items.uninvoiced_receipts.count} faturasız mal kabul`,
      Icon: ShoppingCart,
      ring: 'from-sky-500/15 to-sky-600/5 text-sky-700',
    },
  ];

  // e-Fatura eşleştirme donut
  const matchSegs = [
    { value: data.einvoice_match.matched, color: '#10b981', label: 'Mevcutla eşleşti' },
    { value: data.einvoice_match.created, color: '#0ea5e9', label: 'Yeni oluşturuldu' },
  ].filter((s) => s.value > 0);

  // 3-way donut
  const twSegs = tw
    ? [
        { value: tw.ok_lines, color: '#10b981', label: 'Fiyat uyumlu' },
        { value: tw.deviation_lines, color: '#f43f5e', label: 'Fiyat sapması' },
      ].filter((s) => s.value > 0)
    : [];

  // aging segment bar
  const agingTotal = pay ? n(pay.open_total) : 0;
  const overdue = pay ? n(pay.overdue.amount) : 0;
  const dueSoon = pay ? n(pay.due_soon.amount) : 0;
  const restOpen = Math.max(0, agingTotal - overdue - dueSoon);
  const agingSegs = [
    { v: overdue, color: '#f43f5e', label: 'Vadesi geçen' },
    { v: dueSoon, color: '#f59e0b', label: '30 gün içinde' },
    { v: restOpen, color: '#8b5cf6', label: 'Diğer açık' },
  ];
  const agingDenom = overdue + dueSoon + restOpen || 1;

  return (
    <div className="space-y-4">
      {/* ── KPI hero ── */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map((k) => (
          <div
            key={k.label}
            className="relative overflow-hidden rounded-2xl border border-slate-200/70 bg-white/90 p-4 shadow-[0_8px_24px_-18px_rgba(15,23,42,0.25)]"
          >
            <div className="flex items-center justify-between">
              <span className="text-[11.5px] font-semibold text-slate-500">{k.label}</span>
              <span className={`flex h-8 w-8 items-center justify-center rounded-xl bg-gradient-to-br ${k.ring}`}>
                <k.Icon className="h-4 w-4" strokeWidth={2.2} />
              </span>
            </div>
            <div className="mt-2 font-mono text-2xl font-bold tracking-tight text-slate-900">{k.value}</div>
            {k.sub ? <div className="mt-0.5 text-[11.5px] text-slate-400">{k.sub}</div> : null}
          </div>
        ))}
      </div>

      {/* ── Yaşam döngüsü hunisi ── */}
      <Section
        title="Uçtan uca satınalma akışı"
        hint="Talepten faturaya: her aşamada kaç belge var ve tutarı ne? Çubuk uzunluğu belge adediyle orantılıdır."
        icon={<TrendingUp className="h-4 w-4" strokeWidth={2} />}
      >
        <div className="space-y-2.5">
          {funnel.map((f, i) => (
            <div key={f.label} className="flex items-center gap-3">
              <div className="flex w-28 shrink-0 items-center gap-1.5">
                <f.Icon className="h-4 w-4 shrink-0" style={{ color: f.color }} strokeWidth={2} />
                <span className="text-[12.5px] font-semibold text-slate-600">{f.label}</span>
              </div>
              <div className="relative h-8 flex-1 overflow-hidden rounded-lg bg-slate-50">
                <div
                  className="absolute inset-y-0 left-0 flex items-center rounded-lg px-3"
                  style={{ width: `${Math.max(8, (f.count / maxFunnel) * 100)}%`, background: `${f.color}22` }}
                >
                  <span className="font-mono text-sm font-bold" style={{ color: f.color }}>
                    {f.count}
                  </span>
                </div>
              </div>
              <div className="w-28 shrink-0 text-right text-[12px] text-slate-500">{f.sub || '—'}</div>
            </div>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-slate-100 pt-3 text-[11.5px] text-slate-400">
          <span>Açık sipariş: <b className="text-slate-600">{lc.orders.open}</b></span>
          <span>Kapanan sipariş: <b className="text-slate-600">{lc.orders.closed}</b></span>
          <span className="flex items-center gap-1">
            <RotateCcw className="h-3 w-3 text-rose-500" /> İade: <b className="text-rose-600">{lc.returns.count}</b> · {tlShort(lc.returns.gross)}
          </span>
        </div>
      </Section>

      {/* ── Aylık trend ── */}
      {data.monthly_trend.some((t) => n(t.gross) > 0) ? (
        <Section
          title="Aylık alım trendi"
          hint="Son 6 ayda mal kabul (giren mal) tutarı. Yükseliş/düşüş eğilimini gösterir."
          icon={<TrendingUp className="h-4 w-4" strokeWidth={2} />}
        >
          <AreaTrend points={data.monthly_trend.map((t) => ({ label: t.label, value: n(t.gross) }))} />
        </Section>
      ) : null}

      {/* ── İki kolon: e-Fatura eşleştirme + 3'lü mutabakat ── */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Section
          title="Gelen e-Fatura eşleştirme"
          hint="Tedarikçiden gelen e-faturaların kaçı mevcut belgeyle eşleşti, kaçı yeni belge olarak oluşturuldu."
          icon={<Link2 className="h-4 w-4" strokeWidth={2} />}
        >
          {data.einvoice_match.total > 0 ? (
            <Donut
              segments={matchSegs.length ? matchSegs : [{ value: 1, color: '#e2e8f0', label: 'Veri yok' }]}
              centerTop={String(data.einvoice_match.total)}
              centerSub="işlenen e-fatura"
            />
          ) : (
            <div className="py-6 text-center text-[12.5px] text-slate-400">Henüz işlenmiş gelen e-fatura yok.</div>
          )}
        </Section>

        <Section
          title="3'lü mutabakat (sipariş ↔ fatura)"
          hint="Faturalanan kalemlerin birim fiyatı sipariş fiyatıyla uyumlu mu? %1’den fazla sapan satırlar işaretlenir."
          icon={<Scale className="h-4 w-4" strokeWidth={2} />}
        >
          {tw && tw.linked_lines > 0 ? (
            <div className="space-y-3">
              <Donut
                segments={twSegs.length ? twSegs : [{ value: 1, color: '#10b981', label: 'Tümü uyumlu' }]}
                centerTop={`${Math.round((tw.ok_lines / Math.max(1, tw.linked_lines)) * 100)}%`}
                centerSub="fiyat uyumu"
                size={120}
              />
              <div className="flex flex-wrap gap-x-4 gap-y-1 border-t border-slate-100 pt-2 text-[11.5px] text-slate-400">
                <span>Fark tutarı: <b className="text-rose-600">{tl(tw.variance_amount, 2)}</b></span>
                <span>Siparişsiz faturalı: <b className="text-amber-600">{tw.orderless_invoiced}</b></span>
              </div>
            </div>
          ) : (
            <div className="py-6 text-center text-[12.5px] text-slate-400">Siparişe bağlı faturalı kalem yok.</div>
          )}
        </Section>
      </div>

      {/* ── Ödeme & açık borç (aging) ── */}
      {pay ? (
        <Section
          title="Fatura sonrası · Ödeme & açık borç"
          hint="Tedarikçilere toplam ne kadar borçluyuz ve bu borcun vade durumu (vadesi geçen / yaklaşan)."
          icon={<Wallet className="h-4 w-4" strokeWidth={2} />}
        >
          <div className="mb-1 flex items-end justify-between">
            <div>
              <div className="text-[11.5px] font-semibold text-slate-500">Toplam açık borç</div>
              <div className="font-mono text-2xl font-bold text-slate-900">{tl(pay.open_total, 2)}</div>
            </div>
            <div className="text-right text-[11.5px] text-slate-400">{pay.supplier_count} tedarikçiye</div>
          </div>
          {/* segment bar */}
          <div className="mt-2 flex h-3.5 w-full overflow-hidden rounded-full bg-slate-100">
            {agingSegs.map((s, i) =>
              s.v > 0 ? (
                <div key={i} style={{ width: `${(s.v / agingDenom) * 100}%`, background: s.color }} title={`${s.label}: ${tl(s.v, 2)}`} />
              ) : null,
            )}
          </div>
          <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-[11.5px]">
            {agingSegs.map((s, i) => (
              <span key={i} className="flex items-center gap-1.5 text-slate-500">
                <span className="h-2.5 w-2.5 rounded-full" style={{ background: s.color }} />
                {s.label}: <b className="text-slate-700">{tlShort(s.v)}</b>
              </span>
            ))}
            <span className="flex items-center gap-1 text-amber-600">
              <CalendarClock className="h-3.5 w-3.5" /> 30 gün içinde {pay.due_soon.count} fatura
            </span>
          </div>
          {pay.top.length > 0 ? (
            <div className="mt-4 border-t border-slate-100 pt-3">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">En çok borçlu tedarikçiler</div>
              <HBars
                color="#8b5cf6"
                rows={pay.top.map((s) => ({ label: s.name, value: n(s.open), display: tl(s.open, 2) }))}
              />
            </div>
          ) : null}
        </Section>
      ) : null}

      {/* ── En çok alım yapılan tedarikçiler ── */}
      {data.top_suppliers.length > 0 ? (
        <Section
          title="En çok alım yapılan tedarikçiler"
          hint="Mal kabul brütüne göre ilk tedarikçiler (adet = belge sayısı)."
          icon={<PackageCheck className="h-4 w-4" strokeWidth={2} />}
        >
          <HBars
            color="var(--primary, #2563eb)"
            rows={data.top_suppliers.map((s) => ({
              label: s.name,
              value: n(s.gross),
              display: tl(s.gross, 2),
              sub: `${s.count}`,
            }))}
          />
        </Section>
      ) : null}

      {/* ── DETAY BÖLÜMÜ ── */}
      {data.detail ? (
        <>
          {/* Borç yaşlandırma */}
          <Section
            title="Borç yaşlandırma (aging)"
            hint="Tedarikçi faturalarının vade durumuna göre dağılımı (fatura vadesi bazlı, ödeme dağıtımı dikkate alınmaz)."
            icon={<CalendarClock className="h-4 w-4" strokeWidth={2} />}
          >
            <DataTable
              cols={[
                { key: 'label', label: 'Vade dilimi' },
                { key: 'count', label: 'Fatura', right: true },
                { key: 'amount', label: 'Tutar', right: true, cls: 'font-semibold text-slate-800' },
              ]}
              rows={(
                [
                  ['not_due', 'Vadesi gelmemiş', '#10b981'],
                  ['d0_30', '0–30 gün gecikmiş', '#f59e0b'],
                  ['d31_60', '31–60 gün', '#fb923c'],
                  ['d61_90', '61–90 gün', '#f43f5e'],
                  ['d90_plus', '90+ gün', '#be123c'],
                ] as const
              ).map(([k, lbl, color]) => {
                const b = data.detail!.aging_buckets[k];
                return {
                  label: (
                    <span className="inline-flex items-center gap-2 text-slate-700">
                      <span className="h-2.5 w-2.5 rounded-full" style={{ background: color }} />
                      {lbl}
                    </span>
                  ),
                  count: <span className="text-slate-600">{b.count}</span>,
                  amount: tl(b.amount, 2),
                };
              })}
            />
          </Section>

          {/* Tedarikçi detay tablosu */}
          {data.detail.supplier_detail.length ? (
            <Section
              title="Tedarikçi detay tablosu"
              hint="Her tedarikçi için belge sayısı, alım, faturalanan, iade tutarları ve açık borç (ilk 15)."
              icon={<PackageCheck className="h-4 w-4" strokeWidth={2} />}
            >
              <DataTable
                cols={[
                  { key: 'name', label: 'Tedarikçi' },
                  { key: 'count', label: 'Belge', right: true },
                  { key: 'gross', label: 'Alım', right: true },
                  { key: 'invoiced', label: 'Faturalanan', right: true, cls: 'text-emerald-700' },
                  { key: 'returns', label: 'İade', right: true, cls: 'text-rose-600' },
                  { key: 'payable', label: 'Açık borç', right: true, cls: 'font-semibold text-violet-700' },
                ]}
                rows={data.detail.supplier_detail.map((s) => ({
                  name: (
                    <span className="block max-w-[14rem] truncate text-slate-700" title={s.name}>
                      {s.name}
                    </span>
                  ),
                  count: <span className="text-slate-500">{s.count}</span>,
                  gross: tlShort(s.gross),
                  invoiced: tlShort(s.invoiced_gross),
                  returns: tlShort(s.returns_gross),
                  payable: tlShort(s.open_payable),
                }))}
              />
            </Section>
          ) : null}

          {/* Aylık detay tablosu */}
          <Section
            title="Aylık detay"
            hint="Son 6 ayda sipariş, mal kabul (giriş), faturalanan ve iade tutarları."
            icon={<TrendingUp className="h-4 w-4" strokeWidth={2} />}
          >
            <DataTable
              cols={[
                { key: 'label', label: 'Ay' },
                { key: 'orders', label: 'Sipariş', right: true, cls: 'text-indigo-700' },
                { key: 'receipts', label: 'Mal kabul', right: true, cls: 'text-sky-700' },
                { key: 'invoiced', label: 'Faturalanan', right: true, cls: 'text-emerald-700' },
                { key: 'returns', label: 'İade', right: true, cls: 'text-rose-600' },
              ]}
              rows={data.detail.monthly_detail.map((m) => ({
                label: <span className="font-semibold text-slate-700">{m.label}</span>,
                orders: tlShort(m.orders),
                receipts: tlShort(m.receipts),
                invoiced: tlShort(m.invoiced),
                returns: tlShort(m.returns),
              }))}
            />
          </Section>

          {/* Açık kalemler — iki kolon */}
          <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
            <Section
              title="Faturasız mal kabuller"
              hint="Mal girdi, tedarikçi faturası bekliyor (ilk 25)."
              icon={<AlertTriangle className="h-4 w-4 text-amber-600" strokeWidth={2} />}
            >
              <DataTable
                cols={[
                  { key: 'doc', label: 'Belge' },
                  { key: 'sup', label: 'Tedarikçi' },
                  { key: 'date', label: 'Tarih', right: true },
                  { key: 'gross', label: 'Tutar', right: true, cls: 'font-semibold text-slate-800' },
                ]}
                rows={data.detail.open_receipts.map((r) => ({
                  doc: <span className="font-mono text-[12px] text-slate-700">{r.document_no}</span>,
                  sup: (
                    <span className="block max-w-[10rem] truncate text-slate-600" title={r.supplier}>
                      {r.supplier}
                    </span>
                  ),
                  date: <span className="text-slate-500">{fmtDate(r.date)}</span>,
                  gross: tlShort(r.gross),
                }))}
              />
            </Section>
            <Section
              title="Açık siparişler"
              hint="Henüz tamamlanmamış satın alma siparişleri (ilk 25)."
              icon={<ShoppingCart className="h-4 w-4 text-indigo-600" strokeWidth={2} />}
            >
              <DataTable
                cols={[
                  { key: 'doc', label: 'Belge' },
                  { key: 'sup', label: 'Tedarikçi' },
                  { key: 'date', label: 'Tarih', right: true },
                  { key: 'gross', label: 'Tutar', right: true, cls: 'font-semibold text-slate-800' },
                ]}
                rows={data.detail.open_orders.map((r) => ({
                  doc: <span className="font-mono text-[12px] text-slate-700">{r.document_no}</span>,
                  sup: (
                    <span className="block max-w-[10rem] truncate text-slate-600" title={r.supplier}>
                      {r.supplier}
                    </span>
                  ),
                  date: <span className="text-slate-500">{fmtDate(r.date)}</span>,
                  gross: tlShort(r.gross),
                }))}
              />
            </Section>
          </div>

          {/* En çok alınan malzemeler */}
          {data.detail.top_materials.length ? (
            <Section
              title="En çok alınan malzemeler"
              hint="Mal kabul brütüne göre ilk 10 malzeme (miktar + tutar)."
              icon={<PackageCheck className="h-4 w-4" strokeWidth={2} />}
            >
              <DataTable
                cols={[
                  { key: 'name', label: 'Malzeme' },
                  { key: 'qty', label: 'Miktar', right: true, cls: 'text-slate-600' },
                  { key: 'gross', label: 'Tutar', right: true, cls: 'font-semibold text-slate-800' },
                ]}
                rows={data.detail.top_materials.map((m) => ({
                  name: (
                    <span className="block max-w-[24rem] truncate text-slate-700" title={m.name}>
                      {m.name}
                    </span>
                  ),
                  qty: m.qty,
                  gross: tl(m.gross, 2),
                }))}
              />
            </Section>
          ) : null}
        </>
      ) : null}

      <div className="flex items-center justify-center gap-1.5 pt-1 text-[11px] text-slate-300">
        <ArrowRight className="h-3 w-3" /> Sunucu tarafı hesaplanmış rapor — tüm satınalma kayıtları
      </div>
    </div>
  );
}
