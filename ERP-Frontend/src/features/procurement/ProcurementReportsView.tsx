'use client';

import { useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  Coins,
  Download,
  FileText,
  Shuffle,
  TrendingUp,
  Truck,
  Users,
} from 'lucide-react';
import {
  getProcurementWorkspaceSummary,
  listPurchaseOrders,
  listPurchaseReceipts,
  listPurchaseRequisitions,
  type ProcurementWorkspaceSummary,
  type PurchaseOrderHeaderResponse,
  type PurchaseReceiptHeaderResponse,
  type PurchaseRequisitionHeaderResponse,
} from '@/features/procurement/services/procurementApi';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';

/* HTML mockup paleti — birebir görsel için sabit hex değerleri. */
const C = {
  primary: '#0066cc',
  primarySoft: '#e8f4ff',
  primaryStrong: '#002d62',
  primaryGlow: '#00a8e8',
  ink: '#0a1628',
  ink2: '#334155',
  ink3: '#64748b',
  ink4: '#94a3b8',
  success: '#16a34a',
  warning: '#d97706',
  error: '#dc2626',
  successSoft: '#dcfce7',
  warningSoft: '#fef3c7',
  dangerSoft: '#fee2e2',
  infoSoft: '#dbeafe',
  neutralSoft: '#f1f5f9',
  borderSoft: 'rgba(15,45,98,0.08)',
};

const SURFACE: CSSProperties = {
  background: 'linear-gradient(180deg, rgba(255,255,255,0.98), rgba(245,247,250,0.96))',
  border: `1px solid ${C.borderSoft}`,
  boxShadow: '0 18px 45px rgba(8,31,72,0.08)',
};

const MONTHS_TR = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];

function fmtMoney(n: number): string {
  return `₺${Math.round(n).toLocaleString('tr-TR')}`;
}
function fmtMoneyShort(n: number): string {
  const abs = Math.abs(n);
  if (abs >= 1_000_000) return `₺${(n / 1_000_000).toLocaleString('tr-TR', { maximumFractionDigits: 1 })}M`;
  if (abs >= 1_000) return `₺${(n / 1_000).toLocaleString('tr-TR', { maximumFractionDigits: 0 })}B`;
  return `₺${Math.round(n).toLocaleString('tr-TR')}`;
}

function receiptGross(r: PurchaseReceiptHeaderResponse): number {
  return (r.lines ?? []).reduce((sum, ln) => {
    const q = Number(ln.quantity) || 0;
    const up = Number(ln.unit_price) || 0;
    const vat = Number(ln.vat_rate_percent) || 0;
    const ext = Number(ln.additional_tax_rate_percent) || 0;
    const net = q * up;
    return sum + net + net * (vat / 100) + net * (ext / 100);
  }, 0);
}
function orderGross(o: PurchaseOrderHeaderResponse): number {
  return (o.lines ?? []).reduce((sum, ln) => {
    const q = Number(ln.ordered_quantity) || 0;
    const up = Number(ln.unit_price) || 0;
    return sum + q * up;
  }, 0);
}

type PeriodId = 'week' | 'month' | 'q' | 'ytd' | 'y';
type TabId = 'genel' | 'talep' | 'tedarikci' | 'harcama';

const PERIODS: { id: PeriodId; label: string }[] = [
  { id: 'week', label: 'Bu hafta' },
  { id: 'month', label: 'Bu ay' },
  { id: 'q', label: 'Bu çeyrek' },
  { id: 'ytd', label: 'Yıl başından' },
  { id: 'y', label: 'Son 12 ay' },
];

function periodStart(id: PeriodId): Date {
  const now = new Date();
  if (id === 'week') {
    const d = new Date(now);
    d.setDate(d.getDate() - 7);
    return d;
  }
  if (id === 'month') return new Date(now.getFullYear(), now.getMonth(), 1);
  if (id === 'q') return new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1);
  if (id === 'ytd') return new Date(now.getFullYear(), 0, 1);
  const d = new Date(now);
  d.setFullYear(d.getFullYear() - 1);
  return d;
}

export default function ProcurementReportsView() {
  const [period, setPeriod] = useState<PeriodId>('ytd');
  const [tab, setTab] = useState<TabId>('genel');
  const [loading, setLoading] = useState(true);
  const [receipts, setReceipts] = useState<PurchaseReceiptHeaderResponse[]>([]);
  const [orders, setOrders] = useState<PurchaseOrderHeaderResponse[]>([]);
  const [requisitions, setRequisitions] = useState<PurchaseRequisitionHeaderResponse[]>([]);
  const [suppliers, setSuppliers] = useState<PartnerResponse[]>([]);
  const [workspace, setWorkspace] = useState<ProcurementWorkspaceSummary | null>(null);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    void Promise.all([
      listPurchaseReceipts({ limit: 500, status: 'posted', kind: 'STANDARD' }).catch(() => []),
      listPurchaseOrders({ limit: 500 }).catch(() => []),
      getSuppliers().catch(() => [] as PartnerResponse[]),
      getProcurementWorkspaceSummary().catch(() => null),
      listPurchaseRequisitions({ limit: 500 })
        .then((r) => r.items)
        .catch(() => [] as PurchaseRequisitionHeaderResponse[]),
    ]).then(([rc, od, sp, ws, rq]) => {
      if (cancelled) return;
      setReceipts(rc);
      setOrders(od);
      setSuppliers(sp);
      setWorkspace(ws);
      setRequisitions(rq);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const start = useMemo(() => periodStart(period), [period]);

  const periodReceipts = useMemo(
    () => receipts.filter((r) => r.receipt_date && new Date(r.receipt_date) >= start),
    [receipts, start],
  );
  const periodOrders = useMemo(
    () => orders.filter((o) => o.order_date && new Date(o.order_date) >= start),
    [orders, start],
  );

  const totalSpend = useMemo(() => periodReceipts.reduce((s, r) => s + receiptGross(r), 0), [periodReceipts]);
  const activeSuppliers = useMemo(
    () => new Set(periodOrders.map((o) => o.partner_id).filter(Boolean)).size,
    [periodOrders],
  );

  const supplierName = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of suppliers) m.set(s.id, (s.legal_name || s.search_name || s.code || '').trim());
    return m;
  }, [suppliers]);

  return (
    <div className="pr-page pr-listeler-compact pr-listeler-modern max-w-full min-w-0 space-y-3 pb-6">
      {/* Hero — HTML mockup ProcBanner */}
      <section
        className="pr-listeler-hero relative overflow-hidden rounded-[18px] px-4 py-4 text-white shadow-[var(--shadow-card)] sm:px-6 sm:py-5"
        style={{
          background:
            'radial-gradient(circle at top right, rgba(0,168,232,0.26), transparent 32%), linear-gradient(135deg, rgba(0,45,98,0.98), rgba(0,102,204,0.92))',
        }}
      >
        <div
          className="pointer-events-none absolute -bottom-16 -right-16 h-48 w-48 rounded-full"
          style={{ background: 'rgba(255,255,255,0.08)' }}
          aria-hidden
        />
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 max-w-2xl">
            <div className="text-[11px] font-semibold uppercase tracking-[0.15em] text-white/70">
              Satınalma · Raporlar
            </div>
            <h1 className="mt-2 text-2xl font-semibold leading-tight tracking-tight text-white">
              Satınalma analitik merkezi
            </h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/85">
              Harcama dağılımı, tedarikçi hacmi ve sipariş analitiği — sipariş, mal kabul ve tedarikçi
              kayıtlarından canlı hesaplanır.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap items-center gap-2">
            <button
              type="button"
              className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-white/20 bg-white/[0.14] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-white/[0.22] sm:text-[13px]"
            >
              <Download className="h-3.5 w-3.5" aria-hidden />
              Excel
            </button>
            <button
              type="button"
              className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-white bg-white px-4 py-2.5 text-xs font-semibold shadow-sm transition hover:bg-white/90 sm:text-[13px]"
              style={{ color: C.primaryStrong }}
            >
              <FileText className="h-3.5 w-3.5" strokeWidth={2.2} aria-hidden />
              PDF Çıktı
            </button>
          </div>
        </div>
      </section>

      {/* Dönem seçici */}
      <div className="flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3" style={SURFACE}>
        <span className="text-[12px] font-semibold uppercase" style={{ color: C.ink3, letterSpacing: '.06em' }}>
          Dönem
        </span>
        <div className="flex flex-wrap gap-1.5">
          {PERIODS.map((p) => {
            const active = period === p.id;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setPeriod(p.id)}
                className="rounded-full px-3 py-1.5 text-[12.5px] transition"
                style={{
                  border: `1px solid ${active ? C.primary : 'rgba(15,45,98,0.14)'}`,
                  background: active ? C.primarySoft : '#fff',
                  color: active ? C.primaryStrong : C.ink2,
                  fontWeight: active ? 600 : 500,
                }}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        <div className="ml-auto flex items-center gap-1.5 text-[12px]" style={{ color: C.ink3 }}>
          <Calendar className="h-3.5 w-3.5" aria-hidden />
          {start.toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' })} →{' '}
          {new Date().toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', year: 'numeric' })}
        </div>
      </div>

      {/* KPI şeridi — yalnızca gerçek veriden hesaplananlar */}
      <section className="pr-kpi-grid grid grid-cols-2 gap-2.5" data-count={2} aria-label="Rapor özet kartları">
        <KpiCard
          tone="accent"
          label="Toplam harcama"
          value={loading ? '…' : fmtMoneyShort(totalSpend)}
          sub="Seçili dönem · mal kabul belgeleri"
        />
        <KpiCard
          tone="info"
          label="Aktif tedarikçi"
          value={loading ? '…' : String(activeSuppliers)}
          sub="Dönemde sipariş açılan tedarikçi"
        />
      </section>

      {/* Sekme çubuğu */}
      <div className="flex flex-wrap gap-1.5 rounded-[14px] p-1.5" style={SURFACE}>
        {(
          [
            { id: 'genel', icon: BarChart3, label: 'Genel Bakış' },
            { id: 'talep', icon: FileText, label: 'Talep İzleme' },
            { id: 'tedarikci', icon: Truck, label: 'Tedarikçi' },
            { id: 'harcama', icon: Coins, label: 'Harcama' },
          ] as { id: TabId; icon: typeof BarChart3; label: string }[]
        ).map((t) => {
          const active = tab === t.id;
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className="inline-flex items-center gap-2 whitespace-nowrap rounded-lg px-3.5 py-2 text-[13px] transition"
              style={{
                background: active ? C.primarySoft : 'transparent',
                color: active ? C.primary : C.ink2,
                fontWeight: active ? 600 : 500,
              }}
            >
              <Icon className="h-3.5 w-3.5" aria-hidden />
              {t.label}
            </button>
          );
        })}
      </div>

      {tab === 'genel' && (
        <TabGenel receipts={receipts} periodOrders={periodOrders} workspace={workspace} />
      )}
      {tab === 'talep' && (
        <TabTalepIzleme requisitions={requisitions} orders={orders} receipts={receipts} loading={loading} />
      )}
      {tab === 'tedarikci' && <TabTedarikci periodReceipts={periodReceipts} supplierName={supplierName} />}
      {tab === 'harcama' && <TabHarcama periodOrders={periodOrders} totalSpend={totalSpend} />}
    </div>
  );
}

/* ---------- Ortak parçalar ---------- */

function KpiCard({
  tone,
  label,
  value,
  sub,
}: {
  tone: 'accent' | 'info';
  label: string;
  value: string;
  sub: string;
}) {
  return (
    <div className={`pr-kpi-card pr-kpi-card--${tone}`}>
      <div className="pr-kpi-card-head">
        <span className="pr-kpi-dot" aria-hidden />
        <span className="pr-kpi-label">{label}</span>
      </div>
      <div className="pr-kpi-value">{value}</div>
      <div className="pr-kpi-sub">{sub}</div>
    </div>
  );
}

function ReportCard({
  title,
  subtitle,
  icon,
  children,
}: {
  title: string;
  subtitle?: string;
  icon?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="overflow-hidden rounded-[14px]" style={SURFACE}>
      <div
        className="flex items-center gap-3 px-[18px] py-[13px]"
        style={{ borderBottom: `1px solid ${C.borderSoft}`, background: 'rgba(248,251,255,.5)' }}
      >
        {icon ? (
          <div
            className="grid h-[30px] w-[30px] shrink-0 place-items-center rounded-lg text-white"
            style={{
              background: `linear-gradient(135deg, ${C.primary}, ${C.primaryGlow})`,
              boxShadow: '0 6px 14px rgba(0,102,204,.25)',
            }}
          >
            {icon}
          </div>
        ) : null}
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold" style={{ color: C.ink }}>
            {title}
          </div>
          {subtitle ? (
            <div className="mt-0.5 text-[11.5px]" style={{ color: C.ink3 }}>
              {subtitle}
            </div>
          ) : null}
        </div>
      </div>
      <div className="px-[18px] py-4">{children}</div>
    </div>
  );
}

function BarRow({
  label,
  value,
  pct,
  color,
  height = 8,
}: {
  label: string;
  value: string;
  pct: number;
  color: string;
  height?: number;
}) {
  return (
    <div>
      <div className="mb-1 flex justify-between text-[12.5px]">
        <span style={{ color: C.ink2 }}>{label}</span>
        <span className="font-mono font-semibold" style={{ color: C.ink }}>
          {value}
        </span>
      </div>
      <div className="overflow-hidden rounded" style={{ height, background: C.neutralSoft }}>
        <div
          style={{ width: `${Math.min(100, Math.max(0, pct))}%`, height: '100%', background: color, borderRadius: 4 }}
        />
      </div>
    </div>
  );
}

function Donut({ segments, size = 160 }: { segments: { value: number; color: string }[]; size?: number }) {
  let offset = 25;
  return (
    <svg width={size} height={size} viewBox="0 0 42 42">
      <circle cx="21" cy="21" r="15.91" fill="none" stroke={C.neutralSoft} strokeWidth="6" />
      {segments.map((s, i) => {
        const dash = `${s.value} ${100 - s.value}`;
        const node = (
          <circle
            key={i}
            cx="21"
            cy="21"
            r="15.91"
            fill="none"
            stroke={s.color}
            strokeWidth="6"
            strokeDasharray={dash}
            strokeDashoffset={offset}
          />
        );
        offset -= s.value;
        return node;
      })}
    </svg>
  );
}

const cellSt: CSSProperties = {
  padding: '11px 12px',
  borderBottom: `1px solid ${C.borderSoft}`,
  verticalAlign: 'middle',
};
const thSt: CSSProperties = {
  padding: '10px 12px',
  fontSize: 10.5,
  fontWeight: 600,
  color: C.ink3,
  textTransform: 'uppercase',
  letterSpacing: '.07em',
  borderBottom: `1px solid ${C.borderSoft}`,
  background: 'rgba(248,251,255,.5)',
};

function Avatar({ title, size = 28 }: { title: string; size?: number }) {
  const letters = (title || '')
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <div
      className="grid shrink-0 place-items-center font-bold"
      style={{
        width: size,
        height: size,
        borderRadius: 9,
        background: 'linear-gradient(135deg,#fef3c7,#fde68a)',
        color: '#a16207',
        fontSize: Math.round(size * 0.4),
      }}
    >
      {letters}
    </div>
  );
}

function Tag({ tone, children }: { tone: 'success' | 'warning' | 'danger'; children: ReactNode }) {
  const map = {
    success: { bg: C.successSoft, fg: '#15803d' },
    warning: { bg: C.warningSoft, fg: '#a16207' },
    danger: { bg: C.dangerSoft, fg: '#b91c1c' },
  }[tone];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[10.5px] font-semibold"
      style={{ background: map.bg, color: map.fg, letterSpacing: '.3px', whiteSpace: 'nowrap' }}
    >
      <span style={{ width: 6, height: 6, borderRadius: 999, background: map.fg }} />
      {children}
    </span>
  );
}

function EmptyNote({ text }: { text: string }) {
  return (
    <div className="py-8 text-center text-[12.5px]" style={{ color: C.ink4 }}>
      {text}
    </div>
  );
}

/* ---------- Sekme: Genel Bakış ---------- */

function TabGenel({
  receipts,
  periodOrders,
  workspace,
}: {
  receipts: PurchaseReceiptHeaderResponse[];
  periodOrders: PurchaseOrderHeaderResponse[];
  workspace: ProcurementWorkspaceSummary | null;
}) {
  /* Son 9 ay harcama trendi — mal kabul belgelerinden hesaplanır. */
  const monthly = useMemo(() => {
    const now = new Date();
    const buckets: { label: string; value: number }[] = [];
    for (let i = 8; i >= 0; i -= 1) {
      const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
      buckets.push({ label: MONTHS_TR[d.getMonth()], value: 0 });
    }
    const baseIdx = (y: number, m: number) => (y - now.getFullYear()) * 12 + (m - now.getMonth()) + 8;
    for (const r of receipts) {
      if (!r.receipt_date) continue;
      const d = new Date(r.receipt_date);
      const idx = baseIdx(d.getFullYear(), d.getMonth());
      if (idx >= 0 && idx < 9) buckets[idx].value += receiptGross(r);
    }
    return buckets;
  }, [receipts]);

  const maxMonthly = Math.max(1, ...monthly.map((m) => m.value));
  const avgMonthly = monthly.reduce((s, m) => s + m.value, 0) / 9;
  const peak = monthly.reduce((a, b) => (b.value > a.value ? b : a), monthly[0]);
  const points = monthly.map((m, i) => ({
    x: (i / 8) * 600,
    y: 170 - (m.value / maxMonthly) * 130,
  }));
  const polyline = points.map((p) => `${p.x.toFixed(0)},${p.y.toFixed(0)}`).join(' ');
  const areaPath = `M${polyline.split(' ').join(' L')} L600,200 L0,200 Z`;

  /* Sipariş durumu dağılımı */
  const statusDist = useMemo(() => {
    const map: Record<string, number> = { closed: 0, partial: 0, open: 0, cancelled: 0 };
    for (const o of periodOrders) {
      const s = String(o.status ?? '').toLowerCase();
      if (s in map) map[s] += 1;
    }
    return [
      { label: 'Tamamlandı', value: map.closed, color: C.success },
      { label: 'Açık (yolda)', value: map.open + map.partial, color: C.primary },
      { label: 'İptal', value: map.cancelled, color: C.error },
    ];
  }, [periodOrders]);
  const statusTotal = Math.max(1, statusDist.reduce((s, b) => s + b.value, 0));

  /* Talep → Sipariş dönüşüm hunisi */
  const funnel = useMemo(() => {
    const acilan = workspace?.purchase_requisitions_total ?? 0;
    const onay = workspace?.purchase_requisitions_approved ?? 0;
    const siparis = periodOrders.length;
    const teslim = periodOrders.filter((o) => String(o.status).toLowerCase() === 'closed').length;
    const base = Math.max(1, acilan);
    return [
      { label: 'Açılan talep', val: acilan, pct: 100, color: C.primary },
      { label: 'Onaylanan', val: onay, pct: Math.round((onay / base) * 100), color: C.primaryGlow },
      { label: 'Siparişe dönüşen', val: siparis, pct: Math.round((siparis / base) * 100), color: C.success },
      { label: 'Teslim alınan', val: teslim, pct: Math.round((teslim / base) * 100), color: '#fbbf24' },
    ];
  }, [workspace, periodOrders]);

  /* Belge zinciri — talepten faturaya: tüm güncel API'lerden sayımlar. */
  const journey = useMemo(() => {
    const talep = workspace?.purchase_requisitions_total ?? 0;
    const onay = workspace?.purchase_requisitions_approved ?? 0;
    const siparis = periodOrders.length;
    const malKabul = receipts.length;
    const fatura = receipts.filter((r) => String(r.supplier_purchase_invoice_no ?? '').trim()).length;
    return [
      { label: 'Talep', val: talep, color: C.primary },
      { label: 'Onaylı', val: onay, color: C.primaryGlow },
      { label: 'Sipariş', val: siparis, color: C.success },
      { label: 'Mal kabul', val: malKabul, color: '#fbbf24' },
      { label: 'Fatura', val: fatura, color: C.warning },
    ];
  }, [workspace, periodOrders, receipts]);

  return (
    <div className="flex flex-col gap-3.5">
      <div className="grid gap-3.5 lg:grid-cols-[1.4fr_1fr]">
        <ReportCard
          title="Aylık Harcama Trendi"
          subtitle="Son 9 ay · mal kabul brüt tutarı (₺)"
          icon={<TrendingUp className="h-[15px] w-[15px]" />}
        >
          <svg viewBox="0 0 600 200" style={{ width: '100%', height: 200 }}>
            <defs>
              <linearGradient id="rptArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={C.primary} stopOpacity="0.3" />
                <stop offset="100%" stopColor={C.primary} stopOpacity="0" />
              </linearGradient>
            </defs>
            <path d={areaPath} fill="url(#rptArea)" />
            <polyline
              points={polyline}
              fill="none"
              stroke={C.primary}
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            {points.map((p, i) => (
              <circle key={i} cx={p.x} cy={p.y} r="4" fill="#fff" stroke={C.primary} strokeWidth="2" />
            ))}
            <g fontSize="10" fill={C.ink4}>
              {monthly.map((m, i) => (
                <text key={i} x={(i / 8) * 600} y="195" textAnchor="middle">
                  {m.label}
                </text>
              ))}
            </g>
          </svg>
          <div
            className="mt-3 flex justify-between pt-3 text-[12px]"
            style={{ borderTop: `1px solid ${C.borderSoft}`, color: C.ink3 }}
          >
            <span>
              Ortalama aylık:{' '}
              <span className="font-mono font-semibold" style={{ color: C.ink }}>
                {fmtMoneyShort(avgMonthly)}
              </span>
            </span>
            <span>
              Tepe ({peak.label}):{' '}
              <span className="font-mono font-semibold" style={{ color: C.success }}>
                {fmtMoneyShort(peak.value)}
              </span>
            </span>
          </div>
        </ReportCard>

        <ReportCard
          title="Sipariş Durumu Dağılımı"
          subtitle="Dönemdeki siparişlerin durumuna göre"
          icon={<BarChart3 className="h-[15px] w-[15px]" />}
        >
          <div className="flex flex-col gap-2.5 py-1">
            {statusDist.map((b) => {
              const pct = (b.value / statusTotal) * 100;
              return (
                <BarRow
                  key={b.label}
                  label={b.label}
                  value={`${b.value} · %${Math.round(pct)}`}
                  pct={pct}
                  color={b.color}
                />
              );
            })}
          </div>
        </ReportCard>
      </div>

      <div className="grid gap-3.5 lg:grid-cols-2">
        <ReportCard
          title="Talep → Sipariş Dönüşümü"
          subtitle="Talep, onay, sipariş ve teslim adımları"
          icon={<Shuffle className="h-[15px] w-[15px]" />}
        >
          {funnel.map((s) => (
            <div key={s.label} className="my-2">
              <div className="mb-1 flex justify-between text-[12px]">
                <span style={{ color: C.ink2 }}>{s.label}</span>
                <span className="font-mono font-semibold" style={{ color: C.ink }}>
                  {s.val} · %{s.pct}
                </span>
              </div>
              <div className="overflow-hidden rounded-[7px]" style={{ height: 14, background: C.neutralSoft }}>
                <div
                  style={{
                    width: `${Math.min(100, s.pct)}%`,
                    height: '100%',
                    background: `linear-gradient(90deg, ${s.color}, ${s.color}cc)`,
                    borderRadius: 7,
                  }}
                />
              </div>
            </div>
          ))}
        </ReportCard>

        <ReportCard
          title="Süreç Akışı — Talebe Ne Oldu?"
          subtitle="Talepten faturaya belge zinciri"
          icon={<Shuffle className="h-[15px] w-[15px]" />}
        >
          <div className="flex items-start justify-between gap-1 py-1">
            {journey.map((s, i) => (
              <div key={s.label} className="flex flex-1 items-start gap-1">
                <div className="flex min-w-0 flex-1 flex-col items-center gap-1.5">
                  <div
                    className="grid h-12 w-12 place-items-center rounded-full font-mono text-[15px] font-bold text-white"
                    style={{ background: `linear-gradient(135deg, ${s.color}, ${s.color}cc)` }}
                  >
                    {s.val}
                  </div>
                  <div className="text-center text-[10.5px] font-medium leading-tight" style={{ color: C.ink2 }}>
                    {s.label}
                  </div>
                </div>
                {i < journey.length - 1 ? (
                  <div className="mt-[14px] shrink-0 text-[15px]" style={{ color: C.ink4 }}>
                    ›
                  </div>
                ) : null}
              </div>
            ))}
          </div>
          <p
            className="mt-3 pt-3 text-[12px] leading-relaxed"
            style={{ borderTop: `1px solid ${C.borderSoft}`, color: C.ink3 }}
          >
            Toplam <strong style={{ color: C.ink }}>{journey[0].val}</strong> talep açıldı;{' '}
            <strong style={{ color: C.ink }}>{journey[1].val}</strong> tanesi onaylandı ve{' '}
            <strong style={{ color: C.ink }}>{journey[2].val}</strong> satınalma siparişine dönüştü.{' '}
            <strong style={{ color: C.ink }}>{journey[3].val}</strong> mal kabul belgesi stoğa işlendi,{' '}
            <strong style={{ color: C.ink }}>{journey[4].val}</strong> tanesi tedarikçi faturasıyla eşleşti
            {journey[0].val > 0
              ? ` (talepten faturaya dönüşüm %${Math.round((journey[4].val / journey[0].val) * 100)}).`
              : '.'}
          </p>
        </ReportCard>
      </div>
    </div>
  );
}

/* ---------- Sekme: Talep İzleme ---------- */

const STAGE_META: Record<string, { label: string; bg: string; fg: string }> = {
  talep: { label: 'Talep', bg: C.neutralSoft, fg: '#475569' },
  siparis: { label: 'Sipariş açıldı', bg: C.infoSoft, fg: '#1d4ed8' },
  malkabul: { label: 'Mal kabul', bg: C.warningSoft, fg: '#a16207' },
  fatura: { label: 'Faturalandı', bg: C.successSoft, fg: '#15803d' },
};

type TalepRow = {
  r: PurchaseRequisitionHeaderResponse;
  talepTutar: number;
  siparisTutar: number;
  faturaTutar: number;
  stage: 'talep' | 'siparis' | 'malkabul' | 'fatura';
  farkPct: number | null;
  orderCount: number;
};

function TabTalepIzleme({
  requisitions,
  orders,
  receipts,
  loading,
}: {
  requisitions: PurchaseRequisitionHeaderResponse[];
  orders: PurchaseOrderHeaderResponse[];
  receipts: PurchaseReceiptHeaderResponse[];
  loading: boolean;
}) {
  const rows = useMemo<TalepRow[]>(() => {
    /* Mal kabul satırları → bağlı sipariş satırı id'sine göre indekslenir. */
    const recByOrderLine = new Map<string, { net: number; invAmt: number; invoiced: boolean }[]>();
    for (const rc of receipts) {
      for (const l of rc.lines ?? []) {
        const pol = l.purchase_order_line_id;
        if (!pol) continue;
        const qty = Number(l.quantity) || 0;
        const up = Number(l.unit_price) || 0;
        const invRaw = l.supplier_invoice_line_amount;
        const invoiced = invRaw != null && String(invRaw).trim() !== '';
        const arr = recByOrderLine.get(pol) ?? [];
        arr.push({ net: qty * up, invAmt: invoiced ? Number(invRaw) : 0, invoiced });
        recByOrderLine.set(pol, arr);
      }
    }
    const ordersByReq = new Map<string, PurchaseOrderHeaderResponse[]>();
    for (const o of orders) {
      const rid = o.purchase_requisition_id;
      if (!rid) continue;
      const arr = ordersByReq.get(rid) ?? [];
      arr.push(o);
      ordersByReq.set(rid, arr);
    }
    return requisitions
      .map((r) => {
        const talepTutar = (r.lines ?? []).reduce(
          (s, ln) => s + (Number(ln.quantity) || 0) * (Number(ln.unit_price) || 0),
          0,
        );
        const linked = ordersByReq.get(r.id) ?? [];
        const siparisTutar = linked.reduce((s, o) => s + orderGross(o), 0);
        let faturaTutar = 0;
        let hasReceipt = false;
        let hasInvoice = false;
        for (const o of linked) {
          for (const ol of o.lines ?? []) {
            const recs = recByOrderLine.get(ol.id);
            if (!recs) continue;
            for (const x of recs) {
              hasReceipt = true;
              if (x.invoiced) {
                hasInvoice = true;
                faturaTutar += x.invAmt;
              }
            }
          }
        }
        const stage: TalepRow['stage'] = hasInvoice
          ? 'fatura'
          : hasReceipt
            ? 'malkabul'
            : linked.length
              ? 'siparis'
              : 'talep';
        const farkPct =
          hasInvoice && talepTutar > 0 ? ((faturaTutar - talepTutar) / talepTutar) * 100 : null;
        return { r, talepTutar, siparisTutar, faturaTutar, stage, farkPct, orderCount: linked.length };
      })
      .sort((a, b) => (b.r.request_date > a.r.request_date ? 1 : b.r.request_date < a.r.request_date ? -1 : 0));
  }, [requisitions, orders, receipts]);

  const total = rows.length;
  const withOrder = rows.filter((x) => x.orderCount > 0).length;
  const withInvoice = rows.filter((x) => x.stage === 'fatura').length;
  const varRows = rows.filter((x) => x.farkPct != null);
  const avgVar = varRows.length
    ? varRows.reduce((s, x) => s + (x.farkPct as number), 0) / varRows.length
    : null;

  const fmtDate = (iso: string) => {
    const k = (iso || '').slice(0, 10);
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : k || '—';
  };

  return (
    <div className="flex flex-col gap-3.5">
      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <KpiCard tone="accent" label="Toplam talep" value={loading ? '…' : String(total)} sub="İzlenen satınalma talebi" />
        <KpiCard
          tone="info"
          label="Siparişe dönüşen"
          value={loading ? '…' : `${withOrder}${total ? ` · %${Math.round((withOrder / total) * 100)}` : ''}`}
          sub="Bağlı satınalma siparişi olan"
        />
        <KpiCard
          tone="info"
          label="Faturalanan"
          value={loading ? '…' : String(withInvoice)}
          sub="Tedarikçi faturasına ulaşan"
        />
        <KpiCard
          tone={avgVar != null && avgVar > 0 ? 'accent' : 'info'}
          label="Ortalama fiyat sapması"
          value={loading ? '…' : avgVar == null ? '—' : `${avgVar > 0 ? '+' : ''}%${avgVar.toFixed(1)}`}
          sub="Talep → fatura tutar farkı"
        />
      </section>

      <ReportCard
        title="Talep İzleme — Talebe Ne Oldu?"
        subtitle="Her talebin sipariş, mal kabul ve fatura zincirindeki durumu; talep ve fatura tutarı karşılaştırması"
        icon={<FileText className="h-[15px] w-[15px]" />}
      >
        {loading ? (
          <EmptyNote text="Yükleniyor…" />
        ) : rows.length === 0 ? (
          <EmptyNote text="Henüz satınalma talebi bulunmuyor." />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
              <thead>
                <tr>
                  {['Talep No', 'Tarih', 'Aşama', 'Talep Tutarı', 'Sipariş Tutarı', 'Fatura Tutarı', 'Fark'].map(
                    (h, i) => (
                      <th key={h} style={{ ...thSt, textAlign: i >= 3 ? 'right' : 'left' }}>
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {rows.map((x, i) => {
                  const sm = STAGE_META[x.stage];
                  const pct = x.farkPct;
                  return (
                    <tr key={x.r.id} style={{ background: i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff' }}>
                      <td style={cellSt}>
                        <span className="font-mono text-[12px]" style={{ color: C.ink2 }}>
                          {x.r.document_no || x.r.id.slice(0, 8).toUpperCase()}
                        </span>
                      </td>
                      <td style={{ ...cellSt, color: C.ink3 }}>
                        <span className="font-mono text-[12.5px]">{fmtDate(x.r.request_date)}</span>
                      </td>
                      <td style={cellSt}>
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2 py-[3px] text-[10.5px] font-semibold"
                          style={{ background: sm.bg, color: sm.fg, letterSpacing: '.3px', whiteSpace: 'nowrap' }}
                        >
                          <span style={{ width: 6, height: 6, borderRadius: 999, background: sm.fg }} />
                          {sm.label}
                        </span>
                      </td>
                      <td style={{ ...cellSt, textAlign: 'right' }}>
                        <span className="font-mono font-semibold">{fmtMoney(x.talepTutar)}</span>
                      </td>
                      <td style={{ ...cellSt, textAlign: 'right' }}>
                        <span className="font-mono" style={{ color: x.siparisTutar > 0 ? C.ink : C.ink4 }}>
                          {x.siparisTutar > 0 ? fmtMoney(x.siparisTutar) : '—'}
                        </span>
                      </td>
                      <td style={{ ...cellSt, textAlign: 'right' }}>
                        <span className="font-mono" style={{ color: x.faturaTutar > 0 ? C.ink : C.ink4 }}>
                          {x.faturaTutar > 0 ? fmtMoney(x.faturaTutar) : '—'}
                        </span>
                      </td>
                      <td style={{ ...cellSt, textAlign: 'right' }}>
                        {pct == null ? (
                          <span style={{ color: C.ink4 }}>—</span>
                        ) : (
                          <span
                            className="font-mono font-semibold text-[12.5px]"
                            style={{ color: pct > 0.5 ? C.error : pct < -0.5 ? C.success : C.ink3 }}
                          >
                            {pct > 0 ? '+' : ''}
                            {pct.toFixed(1)}%
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </ReportCard>

      <p className="px-1 text-[11.5px] leading-relaxed" style={{ color: C.ink3 }}>
        <strong style={{ color: C.ink2 }}>Fark</strong>, talepteki tahmini tutar ile tedarikçi faturasındaki gerçek
        tutar arasındaki yüzde değişimdir. <span style={{ color: C.error }}>Kırmızı</span> talepten pahalıya,{' '}
        <span style={{ color: C.success }}>yeşil</span> talepten ucuza kapandığını gösterir. Fatura aşamasına
        ulaşmamış talepler için fark hesaplanmaz.
      </p>
    </div>
  );
}

/* ---------- Sekme: Tedarikçi ---------- */

function TabTedarikci({
  periodReceipts,
  supplierName,
}: {
  periodReceipts: PurchaseReceiptHeaderResponse[];
  supplierName: Map<string, string>;
}) {
  const rows = useMemo(() => {
    const byPartner = new Map<string, { hacim: number; sip: number }>();
    for (const r of periodReceipts) {
      const pid = r.partner_id;
      if (!pid) continue;
      const cur = byPartner.get(pid) ?? { hacim: 0, sip: 0 };
      cur.hacim += receiptGross(r);
      cur.sip += 1;
      byPartner.set(pid, cur);
    }
    return Array.from(byPartner.entries())
      .map(([pid, v]) => ({ name: supplierName.get(pid) || 'Tedarikçi', hacim: v.hacim, sip: v.sip }))
      .sort((a, b) => b.hacim - a.hacim)
      .slice(0, 8);
  }, [periodReceipts, supplierName]);

  const totalVol = Math.max(1, rows.reduce((s, r) => s + r.hacim, 0));
  const donutColors = [C.primary, C.primaryGlow, C.success, '#fbbf24', C.ink4];
  const donutSegs = rows.slice(0, 5).map((r, i) => ({
    value: Math.round((r.hacim / totalVol) * 100),
    color: donutColors[i] ?? C.ink4,
  }));
  const topShare = rows.length ? Math.round((rows[0].hacim / totalVol) * 100) : 0;

  return (
    <div className="flex flex-col gap-3.5">
      <ReportCard
        title="Tedarikçi Karneleri"
        subtitle="Mal kabul hacmi ve belge adedi (dönem)"
        icon={<Users className="h-[15px] w-[15px]" />}
      >
        {rows.length === 0 ? (
          <EmptyNote text="Seçili dönemde mal kabul kaydı bulunmuyor." />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
              <thead>
                <tr>
                  {['Tedarikçi', 'Mal Kabul Hacmi', 'Belge', 'Hacim Payı', 'Durum'].map((h, i) => (
                    <th key={h} style={{ ...thSt, textAlign: i >= 1 && i <= 3 ? 'right' : 'left' }}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {rows.map((s, i) => {
                  const share = Math.round((s.hacim / totalVol) * 100);
                  return (
                    <tr key={s.name + i} style={{ background: i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff' }}>
                      <td style={cellSt}>
                        <div className="flex items-center gap-2.5">
                          <Avatar title={s.name} />
                          <span style={{ fontWeight: 500, color: C.ink }}>{s.name}</span>
                        </div>
                      </td>
                      <td style={{ ...cellSt, textAlign: 'right' }}>
                        <span className="font-mono font-semibold">{fmtMoney(s.hacim)}</span>
                      </td>
                      <td style={{ ...cellSt, textAlign: 'right' }}>
                        <span className="font-mono">{s.sip}</span>
                      </td>
                      <td style={{ ...cellSt, textAlign: 'right' }}>
                        <span className="font-mono font-semibold">%{share}</span>
                      </td>
                      <td style={cellSt}>
                        <Tag tone={share >= 40 ? 'danger' : share >= 20 ? 'warning' : 'success'}>
                          {share >= 40 ? 'Yüksek pay' : share >= 20 ? 'Orta pay' : 'Dengeli'}
                        </Tag>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </ReportCard>

      <ReportCard
        title="Konsantrasyon Riski"
        subtitle="Tedarikçi hacim payı dağılımı"
        icon={<AlertTriangle className="h-[15px] w-[15px]" />}
      >
        {rows.length === 0 ? (
          <EmptyNote text="Konsantrasyon hesaplamak için mal kabul kaydı gerekir." />
        ) : (
          <div className="py-1.5">
            <div className="flex flex-wrap items-center justify-center gap-[26px]">
              <Donut segments={donutSegs} size={150} />
              <div className="flex flex-col gap-1.5 text-[12.5px]">
                {rows.slice(0, 5).map((r, i) => (
                  <div key={r.name + i} className="flex items-center gap-2">
                    <span style={{ width: 10, height: 10, borderRadius: 3, background: donutColors[i] ?? C.ink4 }} />
                    {r.name} · %{Math.round((r.hacim / totalVol) * 100)}
                  </div>
                ))}
              </div>
            </div>
            {topShare >= 40 ? (
              <div
                className="mt-3 flex items-start gap-2 rounded-lg px-3 py-2.5 text-[12px]"
                style={{ background: C.warningSoft, color: '#92400e' }}
              >
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden />
                {rows[0].name} %{topShare} hacim payına sahip. Alternatif tedarikçi araştırması önerilir.
              </div>
            ) : null}
          </div>
        )}
      </ReportCard>
    </div>
  );
}

/* ---------- Sekme: Harcama ---------- */

function TabHarcama({
  periodOrders,
  totalSpend,
}: {
  periodOrders: PurchaseOrderHeaderResponse[];
  totalSpend: number;
}) {
  const currency = useMemo(() => {
    const byCur = new Map<string, number>();
    for (const o of periodOrders) {
      const c = (o.currency_code || 'TRY').toUpperCase();
      byCur.set(c, (byCur.get(c) ?? 0) + orderGross(o));
    }
    return Array.from(byCur.entries()).sort((a, b) => b[1] - a[1]);
  }, [periodOrders]);
  const curTotal = Math.max(1, currency.reduce((s, [, v]) => s + v, 0));
  const curColors: Record<string, string> = { TRY: C.primary, USD: C.success, EUR: C.warning };
  const curSegs = currency.map(([code, v]) => ({
    value: Math.round((v / curTotal) * 100),
    color: curColors[code] ?? C.ink4,
  }));

  return (
    <div className="grid gap-3.5 lg:grid-cols-2">
      <ReportCard
        title="Para Birimi Dağılımı"
        subtitle="Dönemdeki siparişler · belge para birimi"
        icon={<Coins className="h-[15px] w-[15px]" />}
      >
        {currency.length === 0 ? (
          <EmptyNote text="Seçili dönemde sipariş bulunmuyor." />
        ) : (
          <div className="py-2.5 text-center">
            <div className="flex justify-center">
              <Donut segments={curSegs} size={150} />
            </div>
            <div className="mt-3 flex flex-col gap-1.5 text-[12.5px]">
              {currency.map(([code, v]) => (
                <div key={code} className="flex justify-between">
                  <span>
                    <span
                      style={{
                        width: 10,
                        height: 10,
                        borderRadius: 3,
                        background: curColors[code] ?? C.ink4,
                        display: 'inline-block',
                        marginRight: 7,
                        verticalAlign: -1,
                      }}
                    />
                    {code}
                  </span>
                  <span className="font-mono font-semibold">
                    {fmtMoneyShort(v)} · %{Math.round((v / curTotal) * 100)}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}
      </ReportCard>

      <ReportCard title="Harcama Özeti" subtitle="Seçili dönem" icon={<Coins className="h-[15px] w-[15px]" />}>
        <div className="grid gap-3 sm:grid-cols-1">
          {[
            { k: 'Toplam harcama', v: fmtMoney(totalSpend) },
            { k: 'Sipariş adedi', v: String(periodOrders.length) },
            {
              k: 'Ortalama sipariş tutarı',
              v: fmtMoney(
                periodOrders.length ? periodOrders.reduce((s, o) => s + orderGross(o), 0) / periodOrders.length : 0,
              ),
            },
          ].map((x) => (
            <div
              key={x.k}
              className="flex items-center justify-between rounded-[10px] px-3.5 py-3"
              style={{ background: 'rgba(248,251,255,.6)' }}
            >
              <span className="text-[12px] font-medium" style={{ color: C.ink3 }}>
                {x.k}
              </span>
              <span className="font-mono text-[15px] font-semibold" style={{ color: C.ink }}>
                {x.v}
              </span>
            </div>
          ))}
        </div>
      </ReportCard>
    </div>
  );
}
