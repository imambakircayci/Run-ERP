'use client';

import { Fragment, useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import {
  AlertTriangle,
  BarChart3,
  Calendar,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coins,
  Download,
  FileText,
  Layers,
  Package,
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
import { materialTypeLabel } from '@/features/materials/materialLabels';
import { getSuppliers } from '@/features/partners/services/partnerApi';
import { listMaterials } from '@/features/materials/services/materialApi';
import ProcurementReportOverview from '@/features/procurement/ProcurementReportOverview';
import type { MaterialResponse, PartnerResponse } from '@/types';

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

const DAY_MS = 86_400_000;

/** İki tarih arasındaki tam gün farkı (a - b); biri yoksa null. */
function dayDiff(a?: string | null, b?: string | null): number | null {
  if (!a || !b) return null;
  const da = new Date(a).getTime();
  const db = new Date(b).getTime();
  if (Number.isNaN(da) || Number.isNaN(db)) return null;
  return Math.round((da - db) / DAY_MS);
}

/** Mal kabulün bağlı siparişin termin tarihine göre gecikmesi (+ geç, ≤0 zamanında). */
function receiptDelayDays(
  r: PurchaseReceiptHeaderResponse,
  orderById: Map<string, PurchaseOrderHeaderResponse>,
): number | null {
  if (!r.purchase_order_id) return null;
  const o = orderById.get(r.purchase_order_id);
  if (!o?.delivery_date) return null;
  return dayDiff(r.receipt_date, o.delivery_date);
}

function fmtDays(n: number): string {
  return `${n.toLocaleString('tr-TR', { maximumFractionDigits: 1 })} gün`;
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
  const [materials, setMaterials] = useState<MaterialResponse[]>([]);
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
      listMaterials({ limit: 1000 }).catch(() => [] as MaterialResponse[]),
    ]).then(([rc, od, sp, ws, rq, mt]) => {
      if (cancelled) return;
      setReceipts(rc);
      setOrders(od);
      setSuppliers(sp);
      setWorkspace(ws);
      setRequisitions(rq);
      setMaterials(mt);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const start = useMemo(() => periodStart(period), [period]);
  const periodLabel = useMemo(() => PERIODS.find((p) => p.id === period)?.label ?? '', [period]);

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

  const materialLabel = useMemo(() => {
    const m = new Map<string, string>();
    for (const mt of materials) {
      const num = (mt.material_number || '').trim();
      const nm = (mt.name || '').trim();
      m.set(mt.id, num && nm ? `${num} — ${nm}` : nm || num || mt.id.slice(0, 8));
    }
    return m;
  }, [materials]);

  const materialType = useMemo(() => {
    const m = new Map<string, string>();
    for (const mt of materials) m.set(mt.id, mt.material_type || '');
    return m;
  }, [materials]);

  const orderById = useMemo(() => {
    const m = new Map<string, PurchaseOrderHeaderResponse>();
    for (const o of orders) m.set(o.id, o);
    return m;
  }, [orders]);

  const reqById = useMemo(() => {
    const m = new Map<string, PurchaseRequisitionHeaderResponse>();
    for (const r of requisitions) m.set(r.id, r);
    return m;
  }, [requisitions]);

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

      {/* Uçtan uca yaşam döngüsü — sunucu tarafı toplam (her şeyi takip) */}
      <ProcurementReportOverview period={period} />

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
        <TabGenel
          receipts={receipts}
          periodOrders={periodOrders}
          workspace={workspace}
          orders={orders}
          reqById={reqById}
          orderById={orderById}
        />
      )}
      {tab === 'talep' && (
        <TabTalepIzleme
          requisitions={requisitions}
          orders={orders}
          receipts={receipts}
          supplierName={supplierName}
          materialLabel={materialLabel}
          loading={loading}
        />
      )}
      {tab === 'tedarikci' && (
        <TabTedarikci
          periodReceipts={periodReceipts}
          receipts={receipts}
          supplierName={supplierName}
          materialLabel={materialLabel}
          orderById={orderById}
          periodLabel={periodLabel}
        />
      )}
      {tab === 'harcama' && (
        <TabHarcama
          periodOrders={periodOrders}
          periodReceipts={periodReceipts}
          receipts={receipts}
          totalSpend={totalSpend}
          materialLabel={materialLabel}
          materialType={materialType}
        />
      )}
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
  orders,
  reqById,
  orderById,
}: {
  receipts: PurchaseReceiptHeaderResponse[];
  periodOrders: PurchaseOrderHeaderResponse[];
  workspace: ProcurementWorkspaceSummary | null;
  orders: PurchaseOrderHeaderResponse[];
  reqById: Map<string, PurchaseRequisitionHeaderResponse>;
  orderById: Map<string, PurchaseOrderHeaderResponse>;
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

  /* Tedarik döngü süreleri + termin performansı — talep/sipariş/mal kabul tarihlerinden. */
  const cycle = useMemo(() => {
    const reqToOrder: number[] = [];
    const orderToReceipt: number[] = [];
    let onTime = 0;
    let evaluated = 0;
    let lateDaysSum = 0;

    for (const o of orders) {
      if (!o.purchase_requisition_id) continue;
      const req = reqById.get(o.purchase_requisition_id);
      const d = dayDiff(o.order_date, req?.request_date);
      if (d != null && d >= 0) reqToOrder.push(d);
    }
    for (const r of receipts) {
      if (!r.purchase_order_id) continue;
      const o = orderById.get(r.purchase_order_id);
      const d = dayDiff(r.receipt_date, o?.order_date);
      if (d != null && d >= 0) orderToReceipt.push(d);

      const delay = receiptDelayDays(r, orderById);
      if (delay != null) {
        evaluated += 1;
        if (delay <= 0) onTime += 1;
        else lateDaysSum += delay;
      }
    }
    const avg = (arr: number[]) => (arr.length ? arr.reduce((s, n) => s + n, 0) / arr.length : null);
    return {
      reqToOrder: avg(reqToOrder),
      orderToReceipt: avg(orderToReceipt),
      reqToOrderN: reqToOrder.length,
      orderToReceiptN: orderToReceipt.length,
      onTimePct: evaluated ? Math.round((onTime / evaluated) * 100) : null,
      evaluated,
      avgLate: evaluated - onTime > 0 ? lateDaysSum / (evaluated - onTime) : 0,
    };
  }, [orders, receipts, reqById, orderById]);

  const leadEnd2End =
    cycle.reqToOrder != null && cycle.orderToReceipt != null
      ? cycle.reqToOrder + cycle.orderToReceipt
      : null;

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

      <ReportCard
        title="Tedarik Döngüsü ve Termin Performansı"
        subtitle="Talep, sipariş ve mal kabul tarihlerinden hesaplanan süreçler"
        icon={<Clock className="h-[15px] w-[15px]" />}
      >
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <CycleStat
            label="Talep → Sipariş"
            value={cycle.reqToOrder == null ? '—' : fmtDays(cycle.reqToOrder)}
            note={cycle.reqToOrderN ? `${cycle.reqToOrderN} talep-sipariş eşleşmesi` : 'Eşleşme yok'}
            color={C.primary}
          />
          <CycleStat
            label="Sipariş → Mal Kabul"
            value={cycle.orderToReceipt == null ? '—' : fmtDays(cycle.orderToReceipt)}
            note={cycle.orderToReceiptN ? `${cycle.orderToReceiptN} sipariş-mal kabul eşleşmesi` : 'Eşleşme yok'}
            color={C.primaryGlow}
          />
          <CycleStat
            label="Uçtan Uca Tedarik"
            value={leadEnd2End == null ? '—' : fmtDays(leadEnd2End)}
            note="Talepten mal kabule toplam süre"
            color={C.success}
          />
          <CycleStat
            label="Termin Uyumu"
            value={cycle.onTimePct == null ? '—' : `%${cycle.onTimePct}`}
            note={
              cycle.evaluated
                ? `${cycle.evaluated} belge · ort. gecikme ${cycle.avgLate.toFixed(1)} gün`
                : 'Termin tarihli sipariş yok'
            }
            color={
              cycle.onTimePct == null
                ? C.ink4
                : cycle.onTimePct >= 80
                  ? C.success
                  : cycle.onTimePct >= 50
                    ? C.warning
                    : C.error
            }
          />
        </div>
        <p
          className="mt-3 pt-3 text-[12px] leading-relaxed"
          style={{ borderTop: `1px solid ${C.borderSoft}`, color: C.ink3 }}
        >
          Termin uyumu, beklenen teslim tarihi girilmiş siparişlere bağlı mal kabullerin zamanında
          (termin tarihinde veya öncesinde) gerçekleşme oranıdır. Döngü süreleri yalnızca belge
          zinciri eşleşen kayıtlardan hesaplanır.
        </p>
      </ReportCard>
    </div>
  );
}

function CycleStat({
  label,
  value,
  note,
  color,
}: {
  label: string;
  value: string;
  note: string;
  color: string;
}) {
  return (
    <div
      className="flex flex-col gap-1 rounded-[10px] px-3.5 py-3"
      style={{ background: 'rgba(248,251,255,.6)', borderLeft: `3px solid ${color}` }}
    >
      <span className="text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
        {label}
      </span>
      <span className="font-mono text-[19px] font-semibold" style={{ color: C.ink }}>
        {value}
      </span>
      <span className="text-[11px]" style={{ color: C.ink4 }}>
        {note}
      </span>
    </div>
  );
}

/* ---------- Sekme: Talep İzleme ---------- */

const TALEP_STAGES = [
  { key: 'talep', label: 'Talep', color: '#64748b' },
  { key: 'siparis', label: 'Sipariş', color: C.primary },
  { key: 'malkabul', label: 'Mal kabul', color: C.warning },
  { key: 'fatura', label: 'Fatura', color: C.success },
] as const;

const STAGE_INDEX: Record<string, number> = { talep: 0, siparis: 1, malkabul: 2, fatura: 3 };

const PRIO_META: Record<string, { label: string; color: string }> = {
  yuksek: { label: 'Yüksek', color: C.error },
  normal: { label: 'Normal', color: C.primary },
  dusuk: { label: 'Düşük', color: '#94a3b8' },
};

/** Talep satırı için her bir PO'nun katkısı — çoklu PO durumunda alt satırlar için. */
type PerOrderLineDetail = {
  poId: string;
  poNo: string;
  supplier: string;
  qty: number;
  price: number;
  malKabulQty: number;
  faturaQty: number;
  faturaPrice: number;
};

type LineDetail = {
  material: string;
  unit: string;
  talepQty: number;
  talepPrice: number;
  siparisQty: number;
  siparisPrice: number;
  malKabulQty: number;
  faturaQty: number;
  faturaPrice: number;
  farkPct: number | null;
  byOrder: PerOrderLineDetail[];
};

type ChainStep = { label: string; no: string; date: string; color: string; reached: boolean };

/** Talebe bağlı bir PO ve ondan giden mal kabul/fatura — çoklu PO zincirinde her dal bir branch. */
type PoBranch = {
  poId: string;
  poNo: string;
  poDate: string;
  poStatus: string;
  supplierId: string;
  supplierName: string;
  currency: string;
  total: number;
  invTotal: number;
  receipts: {
    id: string;
    no: string;
    date: string;
    invoiceNo: string;
    invoiceDate: string | null;
  }[];
};

type SupplierInfo = { id: string; name: string };

type TalepRow = {
  r: PurchaseRequisitionHeaderResponse;
  talepTutar: number;
  siparisTutar: number;
  faturaTutar: number;
  stage: 'talep' | 'siparis' | 'malkabul' | 'fatura';
  farkPct: number | null;
  orderCount: number;
  lineCount: number;
  supplier: string;
  suppliers: SupplierInfo[];
  poBranches: PoBranch[];
  lines: LineDetail[];
  chain: ChainStep[];
};

/* Satır içi süreç adımı göstergesi — talepten faturaya görsel zincir. */
function StageStepper({ stage }: { stage: string }) {
  const idx = STAGE_INDEX[stage] ?? 0;
  return (
    <div className="flex items-center" style={{ minWidth: 152 }}>
      {TALEP_STAGES.map((s, i) => {
        const reached = i <= idx;
        return (
          <div
            key={s.key}
            className={`flex items-center${i < TALEP_STAGES.length - 1 ? ' flex-1' : ''}`}
          >
            <div
              className="grid h-[18px] w-[18px] shrink-0 place-items-center rounded-full transition"
              style={{
                background: reached ? s.color : '#fff',
                border: `2px solid ${reached ? s.color : '#e2e8f0'}`,
                boxShadow: i === idx ? `0 0 0 3px ${s.color}26` : undefined,
              }}
              title={s.label}
            >
              {reached ? (
                <svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.6" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 6 9 17l-5-5" />
                </svg>
              ) : null}
            </div>
            {i < TALEP_STAGES.length - 1 ? (
              <div
                className="h-[3px] flex-1 rounded-full"
                style={{ background: i < idx ? TALEP_STAGES[i + 1].color : '#e2e8f0' }}
              />
            ) : null}
          </div>
        );
      })}
    </div>
  );
}

function fmtTalepDate(iso: string | null | undefined): string {
  const k = (iso || '').slice(0, 10);
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(k);
  return m ? `${m[3]}.${m[2]}.${m[1]}` : k || '—';
}

function fmtQty(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return n.toLocaleString('tr-TR', { maximumFractionDigits: 2 });
}

function TabTalepIzleme({
  requisitions,
  orders,
  receipts,
  supplierName,
  materialLabel,
  loading,
}: {
  requisitions: PurchaseRequisitionHeaderResponse[];
  orders: PurchaseOrderHeaderResponse[];
  receipts: PurchaseReceiptHeaderResponse[];
  supplierName: Map<string, string>;
  materialLabel: Map<string, string>;
  loading: boolean;
}) {
  /** Akordeon: aynı anda yalnız bir talep satırı açık kalır; yenisine tıklayınca önceki kapanır. */
  const [expanded, setExpanded] = useState<string | null>(null);
  const [page, setPage] = useState(0);
  const TALEP_PAGE_SIZE = 12;
  const toggle = (id: string) => setExpanded((prev) => (prev === id ? null : id));
  /** Sayfa değişince başka sayfadan kalan expanded id'yi temizle. */
  const changePage = useCallback((nextPage: number) => {
    setExpanded(null);
    setPage(nextPage);
  }, []);

  const rows = useMemo<TalepRow[]>(() => {
    /* Sipariş satırı id → mal kabul satırları (fatura bilgisi ve başlık id'siyle). */
    const recByOrderLine = new Map<
      string,
      { qty: number; invoiced: boolean; invUnitPrice: number; invAmt: number; headerId: string }[]
    >();
    const receiptById = new Map<string, PurchaseReceiptHeaderResponse>();
    for (const rc of receipts) {
      receiptById.set(rc.id, rc);
      for (const l of rc.lines ?? []) {
        const pol = l.purchase_order_line_id;
        if (!pol) continue;
        const invRaw = l.supplier_invoice_line_amount;
        const invoiced = invRaw != null && String(invRaw).trim() !== '';
        const arr = recByOrderLine.get(pol) ?? [];
        arr.push({
          qty: Number(l.quantity) || 0,
          invoiced,
          invUnitPrice: Number(l.supplier_invoice_unit_price) || 0,
          invAmt: invoiced ? Number(invRaw) : 0,
          headerId: rc.id,
        });
        recByOrderLine.set(pol, arr);
      }
    }
    /* Talep satırı id → sipariş satırları; sipariş başlıkları talebe göre. */
    const ordersByReq = new Map<string, PurchaseOrderHeaderResponse[]>();
    const orderLinesByReqLine = new Map<string, { id: string; qty: number; price: number }[]>();
    for (const o of orders) {
      const rid = o.purchase_requisition_id;
      if (rid) {
        const arr = ordersByReq.get(rid) ?? [];
        arr.push(o);
        ordersByReq.set(rid, arr);
      }
      for (const ol of o.lines ?? []) {
        const rl = ol.purchase_requisition_line_id;
        if (!rl) continue;
        const arr = orderLinesByReqLine.get(rl) ?? [];
        arr.push({ id: ol.id, qty: Number(ol.ordered_quantity) || 0, price: Number(ol.unit_price) || 0 });
        orderLinesByReqLine.set(rl, arr);
      }
    }
    return requisitions
      .map((r) => {
        let talepTutar = 0;
        let siparisTutar = 0;
        let faturaTutar = 0;
        let anySiparis = false;
        let anyMalKabul = false;
        let anyFatura = false;
        const linkedReceiptIds = new Set<string>();
        const lines: LineDetail[] = [];
        for (const rl of r.lines ?? []) {
          const tQty = Number(rl.quantity) || 0;
          const tPrice = Number(rl.unit_price) || 0;
          talepTutar += tQty * tPrice;
          const oLines = orderLinesByReqLine.get(rl.id) ?? [];
          let sQty = 0;
          let sAmt = 0;
          let mkQty = 0;
          let fQty = 0;
          let fAmt = 0;
          let fPriceW = 0;
          for (const ol of oLines) {
            sQty += ol.qty;
            sAmt += ol.qty * ol.price;
            for (const x of recByOrderLine.get(ol.id) ?? []) {
              mkQty += x.qty;
              linkedReceiptIds.add(x.headerId);
              if (x.invoiced) {
                fQty += x.qty;
                fAmt += x.invAmt;
                fPriceW += x.invUnitPrice * x.qty;
              }
            }
          }
          if (oLines.length) anySiparis = true;
          if (mkQty > 0) anyMalKabul = true;
          if (fQty > 0) anyFatura = true;
          siparisTutar += sAmt;
          faturaTutar += fAmt;
          const sPrice = sQty > 0 ? sAmt / sQty : 0;
          const fPrice = fQty > 0 ? fPriceW / fQty : 0;
          /* Bu talep satırına PO başına katkı — çoklu PO'da alt satırlarda gösterilir. */
          const byOrder: PerOrderLineDetail[] = [];
          for (const po of ordersByReq.get(r.id) ?? []) {
            for (const ol of po.lines ?? []) {
              if (ol.purchase_requisition_line_id !== rl.id) continue;
              const qty = Number(ol.ordered_quantity) || 0;
              const price = Number(ol.unit_price) || 0;
              let mk = 0;
              let fq = 0;
              let fpw = 0;
              for (const x of recByOrderLine.get(ol.id) ?? []) {
                mk += x.qty;
                if (x.invoiced) {
                  fq += x.qty;
                  fpw += x.invUnitPrice * x.qty;
                }
              }
              const supId = String(po.partner_id || '');
              byOrder.push({
                poId: po.id,
                poNo: po.document_no || po.id.slice(0, 8).toUpperCase(),
                supplier: supId ? supplierName.get(supId) || 'Tedarikçi' : '—',
                qty,
                price,
                malKabulQty: mk,
                faturaQty: fq,
                faturaPrice: fq > 0 ? fpw / fq : 0,
              });
            }
          }
          lines.push({
            material: materialLabel.get(rl.material_id) || rl.material_id.slice(0, 8).toUpperCase(),
            unit: '',
            talepQty: tQty,
            talepPrice: tPrice,
            siparisQty: sQty,
            siparisPrice: sPrice,
            malKabulQty: mkQty,
            faturaQty: fQty,
            faturaPrice: fPrice,
            farkPct: fPrice > 0 && tPrice > 0 ? ((fPrice - tPrice) / tPrice) * 100 : null,
            byOrder,
          });
        }
        const linked = ordersByReq.get(r.id) ?? [];
        const stage: TalepRow['stage'] = anyFatura
          ? 'fatura'
          : anyMalKabul
            ? 'malkabul'
            : anySiparis || linked.length
              ? 'siparis'
              : 'talep';
        const farkPct =
          anyFatura && talepTutar > 0 ? ((faturaTutar - talepTutar) / talepTutar) * 100 : null;
        const supplierId = linked.find((o) => o.partner_id)?.partner_id ?? '';
        /* PO başına dal — çoklu PO durumunda BELGE ZİNCİRİ artık her PO için ayrı bir satır gösterir. */
        const reqLineIdSet = new Set((r.lines ?? []).map((rl) => rl.id));
        const poBranches: PoBranch[] = linked.map((po) => {
          let total = 0;
          let invTotal = 0;
          const receiptIds = new Set<string>();
          for (const ol of po.lines ?? []) {
            if (!ol.purchase_requisition_line_id || !reqLineIdSet.has(ol.purchase_requisition_line_id)) continue;
            const qty = Number(ol.ordered_quantity) || 0;
            const price = Number(ol.unit_price) || 0;
            total += qty * price;
            for (const x of recByOrderLine.get(ol.id) ?? []) {
              receiptIds.add(x.headerId);
              if (x.invoiced) invTotal += x.invAmt;
            }
          }
          const supId = String(po.partner_id || '');
          const receipts = [...receiptIds]
            .map((id) => receiptById.get(id))
            .filter((rc): rc is PurchaseReceiptHeaderResponse => Boolean(rc))
            .map((rc) => ({
              id: rc.id,
              no: rc.document_no || rc.id.slice(0, 8).toUpperCase(),
              date: rc.receipt_date,
              invoiceNo: (rc.purchase_invoice_document_no || rc.supplier_purchase_invoice_no || '').trim(),
              invoiceDate: rc.supplier_invoice_date ?? null,
            }));
          return {
            poId: po.id,
            poNo: po.document_no || po.id.slice(0, 8).toUpperCase(),
            poDate: po.order_date,
            poStatus: po.status,
            supplierId: supId,
            supplierName: supId ? supplierName.get(supId) || 'Tedarikçi' : '',
            currency: po.currency_code || 'TRY',
            total,
            invTotal,
            receipts,
          };
        });
        /* Talebe bağlı PO'ların tedarikçileri (benzersiz, sıralı). */
        const suppliers: SupplierInfo[] = (() => {
          const seen = new Set<string>();
          const out: SupplierInfo[] = [];
          for (const b of poBranches) {
            if (!b.supplierId || seen.has(b.supplierId)) continue;
            seen.add(b.supplierId);
            out.push({ id: b.supplierId, name: b.supplierName });
          }
          return out;
        })();
        const linkedReceipts = [...linkedReceiptIds]
          .map((id) => receiptById.get(id))
          .filter((rc): rc is PurchaseReceiptHeaderResponse => Boolean(rc));
        const chain: ChainStep[] = [
          {
            label: 'Talep',
            no: r.document_no || r.id.slice(0, 8).toUpperCase(),
            date: r.request_date,
            color: TALEP_STAGES[0].color,
            reached: true,
          },
        ];
        for (const o of linked) {
          chain.push({
            label: 'Sipariş',
            no: o.document_no || o.id.slice(0, 8).toUpperCase(),
            date: o.order_date,
            color: TALEP_STAGES[1].color,
            reached: true,
          });
        }
        for (const rc of linkedReceipts) {
          chain.push({
            label: 'Mal kabul',
            no: rc.document_no || rc.id.slice(0, 8).toUpperCase(),
            date: rc.receipt_date,
            color: TALEP_STAGES[2].color,
            reached: true,
          });
        }
        for (const rc of linkedReceipts) {
          const invNo = (rc.purchase_invoice_document_no || rc.supplier_purchase_invoice_no || '').trim();
          if (invNo) {
            chain.push({
              label: 'Fatura',
              no: invNo,
              date: rc.supplier_invoice_date || rc.receipt_date,
              color: TALEP_STAGES[3].color,
              reached: true,
            });
          }
        }
        return {
          r,
          talepTutar,
          siparisTutar,
          faturaTutar,
          stage,
          farkPct,
          orderCount: linked.length,
          lineCount: r.lines?.length ?? 0,
          supplier: supplierId ? supplierName.get(supplierId) || 'Tedarikçi' : '',
          suppliers,
          poBranches,
          lines,
          chain,
        };
      })
      .sort((a, b) => {
        const da = a.r.document_no || a.r.id;
        const db = b.r.document_no || b.r.id;
        return db.localeCompare(da, undefined, { numeric: true });
      });
  }, [requisitions, orders, receipts, supplierName, materialLabel]);

  const total = rows.length;
  const withOrder = rows.filter((x) => x.orderCount > 0).length;
  const withInvoice = rows.filter((x) => x.stage === 'fatura').length;
  const varRows = rows.filter((x) => x.farkPct != null);
  const avgVar = varRows.length
    ? varRows.reduce((s, x) => s + (x.farkPct as number), 0) / varRows.length
    : null;
  const talepHacim = rows.reduce((s, x) => s + x.talepTutar, 0);

  /* Süreç dağılımı — her aşamada bekleyen talep sayısı. */
  const stageCounts = TALEP_STAGES.map((s) => ({
    ...s,
    count: rows.filter((x) => x.stage === s.key).length,
  }));
  const stageTotal = Math.max(1, total);

  const fmtDate = fmtTalepDate;

  const totalPages = Math.max(1, Math.ceil(total / TALEP_PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = rows.slice(safePage * TALEP_PAGE_SIZE, (safePage + 1) * TALEP_PAGE_SIZE);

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
          value={loading ? '…' : `${withInvoice}${total ? ` · %${Math.round((withInvoice / total) * 100)}` : ''}`}
          sub="Tedarikçi faturasına ulaşan"
        />
        <KpiCard
          tone={avgVar != null && avgVar > 0 ? 'accent' : 'info'}
          label="Ortalama fiyat sapması"
          value={loading ? '…' : avgVar == null ? '—' : `${avgVar > 0 ? '+' : ''}%${avgVar.toFixed(1)}`}
          sub={loading ? 'Talep → fatura' : `Talep hacmi ${fmtMoneyShort(talepHacim)}`}
        />
      </section>

      <ReportCard
        title="Talep İzleme — Talebe Ne Oldu?"
        subtitle="Her talebin sipariş → mal kabul → fatura zincirindeki yolculuğu ve talep ↔ fatura tutar farkı"
        icon={<FileText className="h-[15px] w-[15px]" />}
      >
        {loading ? (
          <EmptyNote text="Yükleniyor…" />
        ) : rows.length === 0 ? (
          <EmptyNote text="Henüz satınalma talebi bulunmuyor." />
        ) : (
          <>
            {/* Süreç dağılımı — segmentli çubuk */}
            <div className="mb-4">
              <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
                Süreç dağılımı
              </div>
              <div className="flex h-2.5 overflow-hidden rounded-full" style={{ background: C.neutralSoft }}>
                {stageCounts.map((s) =>
                  s.count > 0 ? (
                    <div
                      key={s.key}
                      style={{ width: `${(s.count / stageTotal) * 100}%`, background: s.color }}
                      title={`${s.label}: ${s.count}`}
                    />
                  ) : null,
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1">
                {stageCounts.map((s) => (
                  <div key={s.key} className="flex items-center gap-1.5 text-[12px]" style={{ color: C.ink2 }}>
                    <span style={{ width: 9, height: 9, borderRadius: 3, background: s.color }} />
                    {s.label}
                    <span className="font-mono font-semibold" style={{ color: C.ink }}>
                      {s.count}
                    </span>
                  </div>
                ))}
              </div>
            </div>

            <div style={{ overflowX: 'auto' }}>
              <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
                <thead>
                  <tr>
                    <th style={{ ...thSt, width: 34 }} aria-hidden />
                    {['Talep', 'Tedarikçi', 'Süreç', 'Kalem', 'Talep Tutarı', 'Sipariş Tutarı', 'Fatura Tutarı', 'Fark'].map(
                      (h, i) => (
                        <th key={h} style={{ ...thSt, textAlign: i >= 4 ? 'right' : 'left' }}>
                          {h}
                        </th>
                      ),
                    )}
                  </tr>
                </thead>
                <tbody>
                  {pageRows.map((x, i) => {
                    const pct = x.farkPct;
                    const prio = PRIO_META[String(x.r.priority || 'normal')] ?? PRIO_META.normal;
                    const stageLabel = TALEP_STAGES[STAGE_INDEX[x.stage] ?? 0].label;
                    const open = expanded === x.r.id;
                    const rowBg = i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff';
                    return (
                      <Fragment key={x.r.id}>
                        <tr
                          onClick={() => toggle(x.r.id)}
                          style={{ background: open ? C.primarySoft : rowBg, cursor: 'pointer' }}
                        >
                          <td style={{ ...cellSt, textAlign: 'center', color: C.ink3 }}>
                            {open ? (
                              <ChevronDown className="inline h-4 w-4" />
                            ) : (
                              <ChevronRight className="inline h-4 w-4" />
                            )}
                          </td>
                          <td style={cellSt}>
                            <div className="flex items-center gap-2">
                              <span
                                style={{ width: 7, height: 7, borderRadius: 999, background: prio.color, flexShrink: 0 }}
                                title={`Öncelik: ${prio.label}`}
                              />
                              <div className="min-w-0">
                                <div className="font-mono text-[12.5px] font-semibold" style={{ color: C.ink }}>
                                  {x.r.document_no || x.r.id.slice(0, 8).toUpperCase()}
                                </div>
                                <div className="font-mono text-[11px]" style={{ color: C.ink3 }}>
                                  {fmtDate(x.r.request_date)}
                                </div>
                              </div>
                            </div>
                          </td>
                          <td style={cellSt}>
                            {x.suppliers.length === 0 ? (
                              <span className="text-[12px]" style={{ color: C.ink4 }}>
                                Sipariş bekliyor
                              </span>
                            ) : x.suppliers.length === 1 ? (
                              <div className="flex items-center gap-2">
                                <Avatar title={x.suppliers[0].name} size={24} />
                                <span className="text-[12.5px]" style={{ color: C.ink2 }}>
                                  {x.suppliers[0].name}
                                </span>
                              </div>
                            ) : (
                              <div className="flex items-center gap-2" title={x.suppliers.map((s) => s.name).join(', ')}>
                                <Avatar title={x.suppliers[0].name} size={24} />
                                <div className="flex flex-col">
                                  <span className="text-[12.5px] font-medium" style={{ color: C.ink2 }}>
                                    {x.suppliers[0].name}
                                  </span>
                                  <span
                                    className="inline-flex w-fit items-center gap-1 rounded-full px-1.5 py-[1px] text-[10.5px] font-semibold"
                                    style={{ background: C.warningSoft, color: '#a16207' }}
                                  >
                                    +{x.suppliers.length - 1} tedarikçi
                                  </span>
                                </div>
                              </div>
                            )}
                          </td>
                          <td style={cellSt}>
                            <div className="flex flex-col gap-1">
                              <StageStepper stage={x.stage} />
                              <span className="text-[10.5px] font-medium" style={{ color: C.ink3 }}>
                                {stageLabel} aşamasında
                              </span>
                            </div>
                          </td>
                          <td style={cellSt}>
                            <span
                              className="inline-flex min-w-[1.6rem] justify-center rounded-md px-1.5 py-0.5 font-mono text-[12px] font-semibold"
                              style={{ background: C.neutralSoft, color: C.ink2 }}
                            >
                              {x.lineCount}
                            </span>
                          </td>
                          <td style={{ ...cellSt, textAlign: 'right' }}>
                            <span className="font-mono font-semibold" style={{ color: C.ink }}>
                              {fmtMoney(x.talepTutar)}
                            </span>
                          </td>
                          <td style={{ ...cellSt, textAlign: 'right' }}>
                            <span className="font-mono" style={{ color: x.siparisTutar > 0 ? C.ink2 : C.ink4 }}>
                              {x.siparisTutar > 0 ? fmtMoney(x.siparisTutar) : '—'}
                            </span>
                          </td>
                          <td style={{ ...cellSt, textAlign: 'right' }}>
                            <span className="font-mono" style={{ color: x.faturaTutar > 0 ? C.ink2 : C.ink4 }}>
                              {x.faturaTutar > 0 ? fmtMoney(x.faturaTutar) : '—'}
                            </span>
                          </td>
                          <td style={{ ...cellSt, textAlign: 'right' }}>
                            {pct == null ? (
                              <span style={{ color: C.ink4 }}>—</span>
                            ) : (
                              <span
                                className="inline-flex items-center gap-1 rounded-full px-2 py-[3px] font-mono text-[11.5px] font-bold"
                                style={{
                                  background:
                                    pct > 0.5 ? C.dangerSoft : pct < -0.5 ? C.successSoft : C.neutralSoft,
                                  color: pct > 0.5 ? '#b91c1c' : pct < -0.5 ? '#15803d' : C.ink3,
                                }}
                              >
                                {pct > 0.5 ? '▲' : pct < -0.5 ? '▼' : '='}
                                {pct > 0 ? '+' : ''}
                                {pct.toFixed(1)}%
                              </span>
                            )}
                          </td>
                        </tr>
                        {open ? (
                          <tr>
                            <td
                              colSpan={9}
                              style={{
                                padding: 0,
                                background: 'rgba(248,251,255,0.65)',
                                borderBottom: `1px solid ${C.borderSoft}`,
                              }}
                            >
                              <TalepDetayPanel row={x} />
                            </td>
                          </tr>
                        ) : null}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {totalPages > 1 ? (
              <div
                className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t pt-3 text-[12px]"
                style={{ borderColor: C.borderSoft, color: C.ink3 }}
              >
                <span>
                  {safePage * TALEP_PAGE_SIZE + 1}–{Math.min((safePage + 1) * TALEP_PAGE_SIZE, total)} / {total} talep
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border disabled:opacity-40"
                    style={{ borderColor: C.borderSoft, background: '#fff' }}
                    disabled={safePage <= 0}
                    onClick={() => changePage(Math.max(0, safePage - 1))}
                    aria-label="Önceki sayfa"
                  >
                    <ChevronLeft className="h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono">
                    {safePage + 1} / {totalPages}
                  </span>
                  <button
                    type="button"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md border disabled:opacity-40"
                    style={{ borderColor: C.borderSoft, background: '#fff' }}
                    disabled={safePage >= totalPages - 1}
                    onClick={() => changePage(Math.min(totalPages - 1, safePage + 1))}
                    aria-label="Sonraki sayfa"
                  >
                    <ChevronRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ) : null}
          </>
        )}
      </ReportCard>

      <p className="px-1 text-[11.5px] leading-relaxed" style={{ color: C.ink3 }}>
        <strong style={{ color: C.ink2 }}>Süreç</strong> sütunu talebin nereye kadar ilerlediğini gösterir (Talep →
        Sipariş → Mal kabul → Fatura). <strong style={{ color: C.ink2 }}>Fark</strong>, talepteki tahmini tutar ile
        tedarikçi faturasındaki gerçek tutarın yüzde değişimidir —{' '}
        <span style={{ color: C.error }}>▲ kırmızı</span> talepten pahalıya,{' '}
        <span style={{ color: C.success }}>▼ yeşil</span> talepten ucuza kapandığını belirtir. Soldaki nokta talep
        önceliğini renklendirir.
      </p>
    </div>
  );
}

/* Genişletilen talep satırı — belge zinciri + kalem kalem yaşam döngüsü.
 * Çoklu PO: talep birden fazla siparişe bölündüyse her PO için ayrı bir dal gösterilir
 * (PO + tedarikçi + tarih + tutar → ona bağlı MAK ve faturalar). */
function TalepDetayPanel({ row }: { row: TalepRow }) {
  const money2 = (n: number) =>
    `₺${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
  const isMultiPo = row.poBranches.length >= 2;
  const singleMaterial = row.lines.length === 1;
  /** PO başına o PO'nun kapsadığı malzeme satırları — tedarikçi kartında listelenir. */
  const linesByPo = new Map<string, Array<{ material: string; qty: number; price: number }>>();
  for (const ln of row.lines) {
    for (const bo of ln.byOrder) {
      const arr = linesByPo.get(bo.poId) ?? [];
      arr.push({ material: ln.material, qty: bo.qty, price: bo.price });
      linesByPo.set(bo.poId, arr);
    }
  }
  return (
    <div className="px-[18px] py-3.5">
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
        {isMultiPo
          ? `Siparişler — ${row.poBranches.length} ayrı sipariş${
              row.suppliers.length >= 2 ? ` · ${row.suppliers.length} tedarikçi` : ''
            }`
          : 'Belge zinciri'}
      </div>
      {!isMultiPo ? (
        <div className="mb-4 flex flex-wrap items-center gap-1.5">
          {row.chain.map((c, i) => (
            <Fragment key={`${c.label}-${c.no}-${i}`}>
              {i > 0 ? <ChevronRight className="h-3.5 w-3.5" style={{ color: C.ink4 }} aria-hidden /> : null}
              <div
                className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
                style={{ borderColor: C.borderSoft, background: '#fff' }}
              >
                <span style={{ width: 8, height: 8, borderRadius: 999, background: c.color }} />
                <div>
                  <div className="text-[9.5px] font-semibold uppercase tracking-wide" style={{ color: C.ink4 }}>
                    {c.label}
                  </div>
                  <div className="font-mono text-[12px] font-semibold" style={{ color: C.ink }}>
                    {c.no}
                  </div>
                </div>
                <span className="font-mono text-[11px]" style={{ color: C.ink3 }}>
                  {fmtTalepDate(c.date)}
                </span>
              </div>
            </Fragment>
          ))}
        </div>
      ) : (
        <div className="mb-4 grid grid-cols-1 gap-2.5 md:grid-cols-2">
          {row.poBranches.map((b) => {
            const poLines = linesByPo.get(b.poId) ?? [];
            const hasMak = b.receipts.length > 0;
            const invoiceReceipts = b.receipts.filter((rc) => rc.invoiceNo);
            return (
              <div
                key={b.poId}
                className="rounded-[12px] border bg-white p-3.5"
                style={{ borderColor: C.borderSoft }}
              >
                <div className="flex items-start gap-2.5">
                  <Avatar title={b.supplierName || '—'} size={32} />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-semibold leading-tight" style={{ color: C.ink }}>
                      {b.supplierName || '—'}
                    </div>
                    <div className="mt-0.5 font-mono text-[11px]" style={{ color: C.ink3 }}>
                      {b.poNo} · {fmtTalepDate(b.poDate)}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-[13.5px] font-semibold leading-tight" style={{ color: C.ink }}>
                      {b.total.toLocaleString('tr-TR', {
                        minimumFractionDigits: 2,
                        maximumFractionDigits: 2,
                      })}
                    </div>
                    <div
                      className="mt-0.5 font-mono text-[10.5px] uppercase tracking-wide"
                      style={{ color: C.ink4 }}
                    >
                      {b.currency}
                    </div>
                  </div>
                </div>
                {poLines.length > 0 ? (
                  <div className="mt-2.5 space-y-1 border-t pt-2" style={{ borderColor: C.borderSoft }}>
                    {poLines.map((pl, idx) => (
                      <div
                        key={idx}
                        className="flex items-baseline justify-between gap-2 text-[12px]"
                      >
                        <span className="truncate" style={{ color: C.ink2 }}>
                          {pl.material}
                        </span>
                        <span className="whitespace-nowrap font-mono" style={{ color: C.ink3 }}>
                          {fmtQty(pl.qty)} × ₺
                          {pl.price.toLocaleString('tr-TR', {
                            minimumFractionDigits: 2,
                            maximumFractionDigits: 2,
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : null}
                <div className="mt-2.5 flex flex-wrap gap-1.5">
                  {hasMak ? (
                    b.receipts.map((rc) => (
                      <span
                        key={`mk-${rc.id}`}
                        className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-medium"
                        style={{ background: C.successSoft, color: '#15803d' }}
                        title={`Mal kabul · ${fmtTalepDate(rc.date)}`}
                      >
                        ✓ {rc.no}
                      </span>
                    ))
                  ) : (
                    <span
                      className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                      style={{ background: C.warningSoft, color: '#a16207' }}
                    >
                      Mal kabul bekliyor
                    </span>
                  )}
                  {invoiceReceipts.length > 0
                    ? invoiceReceipts.map((rc) => (
                        <span
                          key={`inv-${rc.id}`}
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-[11px] font-medium"
                          style={{ background: C.primarySoft, color: '#1d4ed8' }}
                          title={`Fatura · ${fmtTalepDate(rc.invoiceDate || rc.date)}`}
                        >
                          ◆ {rc.invoiceNo}
                        </span>
                      ))
                    : hasMak ? (
                        <span
                          className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium"
                          style={{ background: C.warningSoft, color: '#a16207' }}
                        >
                          Fatura bekliyor
                        </span>
                      ) : null}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {!(isMultiPo && singleMaterial) ? (
        <>
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
            Kalem detayı — talepten faturaya
          </div>
          <div
            className="overflow-hidden rounded-[10px] border"
            style={{ borderColor: C.borderSoft, background: '#fff' }}
          >
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 12.5 }}>
          <thead>
            <tr>
              {['Malzeme', 'Talep', 'Sipariş', 'Mal kabul', 'Fatura', 'Fiyat farkı'].map((h, i) => (
                <th key={h} style={{ ...thSt, textAlign: i === 0 ? 'left' : i === 5 ? 'right' : 'center' }}>
                  {h}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {row.lines.map((ln, i) => {
              const bg = i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff';
              const subBg = 'rgba(241,245,255,0.55)';
              const split = ln.byOrder.length >= 2;
              const showSubRows = split && !singleMaterial;
              return (
                <Fragment key={i}>
                  <tr style={{ background: bg }}>
                    <td style={{ ...cellSt, fontWeight: 500, color: C.ink }}>{ln.material}</td>
                    <td style={{ ...cellSt, textAlign: 'center' }}>
                      <div className="font-mono" style={{ color: C.ink2 }}>
                        {fmtQty(ln.talepQty)}
                      </div>
                      <div className="font-mono text-[11px]" style={{ color: C.ink3 }}>
                        × {money2(ln.talepPrice)}
                      </div>
                    </td>
                    <td style={{ ...cellSt, textAlign: 'center' }}>
                      {ln.siparisQty > 0 ? (
                        <>
                          <div className="font-mono" style={{ color: C.ink2 }}>
                            {fmtQty(ln.siparisQty)}
                          </div>
                          <div className="font-mono text-[11px]" style={{ color: C.ink3 }}>
                            × {money2(ln.siparisPrice)}
                            {split ? ' · ağr. ort.' : ''}
                          </div>
                        </>
                      ) : (
                        <span style={{ color: C.ink4 }}>—</span>
                      )}
                    </td>
                    <td style={{ ...cellSt, textAlign: 'center' }}>
                      {ln.malKabulQty > 0 ? (
                        <span className="font-mono" style={{ color: C.ink2 }}>
                          {fmtQty(ln.malKabulQty)}
                        </span>
                      ) : (
                        <span style={{ color: C.ink4 }}>—</span>
                      )}
                    </td>
                    <td style={{ ...cellSt, textAlign: 'center' }}>
                      {ln.faturaQty > 0 ? (
                        <>
                          <div className="font-mono" style={{ color: C.ink2 }}>
                            {fmtQty(ln.faturaQty)}
                          </div>
                          <div className="font-mono text-[11px]" style={{ color: C.ink3 }}>
                            × {money2(ln.faturaPrice)}
                          </div>
                        </>
                      ) : (
                        <span style={{ color: C.ink4 }}>—</span>
                      )}
                    </td>
                    <td style={{ ...cellSt, textAlign: 'right' }}>
                      {ln.farkPct == null ? (
                        <span style={{ color: C.ink4 }}>—</span>
                      ) : (
                        <span
                          className="font-mono text-[12px] font-bold"
                          style={{
                            color: ln.farkPct > 0.5 ? C.error : ln.farkPct < -0.5 ? C.success : C.ink3,
                          }}
                        >
                          {ln.farkPct > 0 ? '+' : ''}
                          {ln.farkPct.toFixed(1)}%
                        </span>
                      )}
                    </td>
                  </tr>
                  {showSubRows
                    ? ln.byOrder.map((bo) => (
                        <tr key={`${i}-${bo.poId}`} style={{ background: subBg }}>
                          <td style={{ ...cellSt, paddingLeft: 26, color: C.ink3, fontSize: 11.5 }}>
                            <span style={{ color: C.ink4 }}>↳</span> {bo.supplier}
                          </td>
                          <td style={{ ...cellSt, textAlign: 'center', color: C.ink4 }}>—</td>
                          <td style={{ ...cellSt, textAlign: 'center' }}>
                            <div className="font-mono text-[11.5px]" style={{ color: C.ink2 }}>
                              {fmtQty(bo.qty)}
                            </div>
                            <div className="font-mono text-[10.5px]" style={{ color: C.ink3 }}>
                              × {money2(bo.price)} · <span className="font-mono">{bo.poNo}</span>
                            </div>
                          </td>
                          <td style={{ ...cellSt, textAlign: 'center' }}>
                            {bo.malKabulQty > 0 ? (
                              <span className="font-mono text-[11.5px]" style={{ color: C.ink2 }}>
                                {fmtQty(bo.malKabulQty)}
                              </span>
                            ) : (
                              <span style={{ color: C.ink4 }}>—</span>
                            )}
                          </td>
                          <td style={{ ...cellSt, textAlign: 'center' }}>
                            {bo.faturaQty > 0 ? (
                              <>
                                <div className="font-mono text-[11.5px]" style={{ color: C.ink2 }}>
                                  {fmtQty(bo.faturaQty)}
                                </div>
                                <div className="font-mono text-[10.5px]" style={{ color: C.ink3 }}>
                                  × {money2(bo.faturaPrice)}
                                </div>
                              </>
                            ) : (
                              <span style={{ color: C.ink4 }}>—</span>
                            )}
                          </td>
                          <td style={{ ...cellSt, textAlign: 'right', color: C.ink4 }}>—</td>
                        </tr>
                      ))
                    : null}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
        </>
      ) : null}
    </div>
  );
}

/* ---------- Sekme: Tedarikçi ---------- */

type SupplierMaterial = { id: string; label: string; amount: number; qty: number };

type SupplierAgg = {
  pid: string;
  name: string;
  hacim: number;
  belge: number;
  evaluated: number;
  onTimePct: number | null;
  avgDelay: number;
  avgBelge: number;
  lifetime: number;
  lifetimeBelge: number;
  firstDate: string | null;
  lastDate: string | null;
  months: { label: string; value: number }[];
  topMaterials: SupplierMaterial[];
};

function MiniStat({
  label,
  value,
  note,
  accent,
}: {
  label: string;
  value: string;
  note: string;
  accent?: boolean;
}) {
  return (
    <div
      className="rounded-[10px] px-3 py-2.5"
      style={{
        background: accent ? C.primarySoft : 'rgba(248,251,255,.7)',
        border: `1px solid ${C.borderSoft}`,
      }}
    >
      <div className="text-[10px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
        {label}
      </div>
      <div
        className="mt-0.5 font-mono text-[15px] font-semibold"
        style={{ color: accent ? C.primaryStrong : C.ink }}
      >
        {value}
      </div>
      <div className="text-[10.5px]" style={{ color: C.ink4 }}>
        {note}
      </div>
    </div>
  );
}

/* Tek tedarikçinin son 6 ay mal kabul harcaması — dikey çubuk grafik. */
function SupplierTrend({ months }: { months: { label: string; value: number }[] }) {
  const max = Math.max(1, ...months.map((m) => m.value));
  return (
    <div>
      <div className="flex items-end gap-2" style={{ height: 96 }}>
        {months.map((m, i) => (
          <div key={i} className="flex h-full flex-1 flex-col items-center justify-end gap-1">
            <span className="font-mono text-[9.5px] font-semibold" style={{ color: C.ink3 }}>
              {m.value > 0 ? fmtMoneyShort(m.value) : ''}
            </span>
            <div
              className="w-full rounded-t"
              style={{
                height: Math.max(3, (m.value / max) * 68),
                background: `linear-gradient(180deg, ${C.primaryGlow}, ${C.primary})`,
              }}
            />
          </div>
        ))}
      </div>
      <div className="mt-1.5 flex gap-2">
        {months.map((m, i) => (
          <span key={i} className="flex-1 text-center text-[10px]" style={{ color: C.ink4 }}>
            {m.label}
          </span>
        ))}
      </div>
    </div>
  );
}

/* Genişletilen tedarikçi satırı — profil: tüm zamanlar, trend, en çok alınan malzemeler. */
function SupplierDetailPanel({ row, periodLabel }: { row: SupplierAgg; periodLabel: string }) {
  const topMatMax = Math.max(1, ...row.topMaterials.map((m) => m.amount));
  const periodLow = periodLabel.toLocaleLowerCase('tr-TR');
  return (
    <div className="px-[18px] py-4">
      <div className="mb-3.5 grid grid-cols-2 gap-2.5 sm:grid-cols-4">
        <MiniStat
          label="Tüm zamanlar harcama"
          value={fmtMoneyShort(row.lifetime)}
          note={`${row.lifetimeBelge} mal kabul belgesi`}
          accent
        />
        <MiniStat label="İlk işlem" value={fmtTalepDate(row.firstDate)} note="ilk mal kabul" />
        <MiniStat label="Son işlem" value={fmtTalepDate(row.lastDate)} note="en güncel mal kabul" />
        <MiniStat label="Ort. belge tutarı" value={fmtMoneyShort(row.avgBelge)} note={periodLow} />
      </div>
      <div className="grid gap-3.5 lg:grid-cols-2">
        <div
          className="rounded-[10px] border p-3.5"
          style={{ borderColor: C.borderSoft, background: '#fff' }}
        >
          <div
            className="mb-2 text-[11px] font-semibold uppercase tracking-wide"
            style={{ color: C.ink3 }}
          >
            Son 6 ay harcama
          </div>
          <SupplierTrend months={row.months} />
        </div>
        <div
          className="rounded-[10px] border p-3.5"
          style={{ borderColor: C.borderSoft, background: '#fff' }}
        >
          <div
            className="mb-3 text-[11px] font-semibold uppercase tracking-wide"
            style={{ color: C.ink3 }}
          >
            En çok alınan malzemeler · {periodLow}
          </div>
          {row.topMaterials.length === 0 ? (
            <EmptyNote text="Seçili dönemde malzeme kalemi yok." />
          ) : (
            <div className="flex flex-col gap-2.5">
              {row.topMaterials.map((m, i) => (
                <BarRow
                  key={m.id}
                  label={`${i + 1}. ${m.label}`}
                  value={`${fmtMoneyShort(m.amount)} · ${m.qty.toLocaleString('tr-TR', {
                    maximumFractionDigits: 2,
                  })} adet`}
                  pct={(m.amount / topMatMax) * 100}
                  color={i === 0 ? C.primary : i < 3 ? C.primaryGlow : C.ink4}
                />
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function TabTedarikci({
  periodReceipts,
  receipts,
  supplierName,
  materialLabel,
  orderById,
  periodLabel,
}: {
  periodReceipts: PurchaseReceiptHeaderResponse[];
  receipts: PurchaseReceiptHeaderResponse[];
  supplierName: Map<string, string>;
  materialLabel: Map<string, string>;
  orderById: Map<string, PurchaseOrderHeaderResponse>;
  periodLabel: string;
}) {
  const [openId, setOpenId] = useState<string | null>(null);

  const allRows = useMemo<SupplierAgg[]>(() => {
    const now = new Date();
    const monthDefs = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      return { label: MONTHS_TR[d.getMonth()] };
    });
    const monthIdx = (y: number, m: number) =>
      (y - now.getFullYear()) * 12 + (m - now.getMonth()) + 5;

    type Acc = {
      hacim: number;
      belge: number;
      evaluated: number;
      onTime: number;
      lateDaysSum: number;
      lifetime: number;
      lifetimeBelge: number;
      firstDate: string | null;
      lastDate: string | null;
      months: number[];
      mats: Map<string, { amount: number; qty: number }>;
    };
    const acc = new Map<string, Acc>();
    const ensure = (pid: string): Acc => {
      let a = acc.get(pid);
      if (!a) {
        a = {
          hacim: 0, belge: 0, evaluated: 0, onTime: 0, lateDaysSum: 0,
          lifetime: 0, lifetimeBelge: 0, firstDate: null, lastDate: null,
          months: Array(6).fill(0), mats: new Map(),
        };
        acc.set(pid, a);
      }
      return a;
    };

    /* Tüm zamanlar: lifetime tutar, ilk/son işlem, son 6 ay trendi. */
    for (const r of receipts) {
      const pid = r.partner_id;
      if (!pid) continue;
      const a = ensure(pid);
      const g = receiptGross(r);
      a.lifetime += g;
      a.lifetimeBelge += 1;
      const dt = r.receipt_date ?? null;
      if (dt) {
        if (!a.firstDate || dt < a.firstDate) a.firstDate = dt;
        if (!a.lastDate || dt > a.lastDate) a.lastDate = dt;
        const d = new Date(dt);
        const idx = monthIdx(d.getFullYear(), d.getMonth());
        if (idx >= 0 && idx < 6) a.months[idx] += g;
      }
    }

    /* Seçili dönem: hacim, belge adedi, termin performansı, malzeme kırılımı. */
    for (const r of periodReceipts) {
      const pid = r.partner_id;
      if (!pid) continue;
      const a = ensure(pid);
      a.hacim += receiptGross(r);
      a.belge += 1;
      const delay = receiptDelayDays(r, orderById);
      if (delay != null) {
        a.evaluated += 1;
        if (delay <= 0) a.onTime += 1;
        else a.lateDaysSum += delay;
      }
      for (const ln of r.lines ?? []) {
        const q = Number(ln.quantity) || 0;
        const up = Number(ln.unit_price) || 0;
        const cur = a.mats.get(ln.material_id) ?? { amount: 0, qty: 0 };
        cur.amount += q * up;
        cur.qty += q;
        a.mats.set(ln.material_id, cur);
      }
    }

    return Array.from(acc.entries())
      .map(([pid, a]) => ({
        pid,
        name: supplierName.get(pid) || 'Tedarikçi',
        hacim: a.hacim,
        belge: a.belge,
        evaluated: a.evaluated,
        onTimePct: a.evaluated ? Math.round((a.onTime / a.evaluated) * 100) : null,
        avgDelay: a.evaluated - a.onTime > 0 ? a.lateDaysSum / (a.evaluated - a.onTime) : 0,
        avgBelge: a.belge ? a.hacim / a.belge : 0,
        lifetime: a.lifetime,
        lifetimeBelge: a.lifetimeBelge,
        firstDate: a.firstDate,
        lastDate: a.lastDate,
        months: monthDefs.map((m, i) => ({ label: m.label, value: a.months[i] })),
        topMaterials: Array.from(a.mats.entries())
          .map(([id, v]) => ({
            id,
            label: materialLabel.get(id) || id.slice(0, 8),
            amount: v.amount,
            qty: v.qty,
          }))
          .filter((m) => m.amount > 0)
          .sort((x, y) => y.amount - x.amount)
          .slice(0, 6),
      }))
      .filter((r) => r.belge > 0)
      .sort((a, b) => b.hacim - a.hacim);
  }, [periodReceipts, receipts, supplierName, materialLabel, orderById]);

  const totalVol = Math.max(1, allRows.reduce((s, r) => s + r.hacim, 0));
  const avgPer = allRows.length
    ? allRows.reduce((s, r) => s + r.hacim, 0) / allRows.length
    : 0;
  const bestPerf = allRows
    .filter((r) => r.onTimePct != null)
    .sort((a, b) => (b.onTimePct as number) - (a.onTimePct as number))[0];
  const donutColors = [C.primary, C.primaryGlow, C.success, '#fbbf24', C.ink4];
  const top5 = allRows.slice(0, 5);
  const donutSegs = top5.map((r, i) => ({
    value: Math.round((r.hacim / totalVol) * 100),
    color: donutColors[i] ?? C.ink4,
  }));
  const topShare = allRows.length ? Math.round((allRows[0].hacim / totalVol) * 100) : 0;

  return (
    <div className="flex flex-col gap-3.5">
      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <KpiCard
          tone="accent"
          label="Aktif tedarikçi"
          value={String(allRows.length)}
          sub="Dönemde mal kabul yapılan"
        />
        <KpiCard
          tone="info"
          label="Toplam mal kabul hacmi"
          value={allRows.length ? fmtMoneyShort(totalVol) : '₺0'}
          sub="Seçili dönem · brüt tutar"
        />
        <KpiCard
          tone="info"
          label="Tedarikçi başına ortalama"
          value={fmtMoneyShort(avgPer)}
          sub="Dönem hacmi / tedarikçi"
        />
        <KpiCard
          tone="info"
          label="En iyi termin uyumu"
          value={bestPerf?.onTimePct != null ? `%${bestPerf.onTimePct}` : '—'}
          sub={bestPerf ? `${bestPerf.name} · zamanında teslim` : 'Termin tarihli sipariş yok'}
        />
      </section>

      <ReportCard
        title="Tedarikçi Karneleri"
        subtitle="Satıra tıklayın — harcama trendi, en çok alınan malzemeler ve tüm zamanlar toplamı açılır"
        icon={<Users className="h-[15px] w-[15px]" />}
      >
        {allRows.length === 0 ? (
          <EmptyNote text="Seçili dönemde mal kabul kaydı bulunmuyor." />
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
              <thead>
                <tr>
                  <th style={{ ...thSt, width: 34 }} aria-hidden />
                  {['Tedarikçi', 'Mal Kabul Hacmi', 'Belge', 'Hacim Payı', 'Termin Uyumu', 'Ort. Gecikme'].map(
                    (h, i) => (
                      <th key={h} style={{ ...thSt, textAlign: i >= 1 ? 'right' : 'left' }}>
                        {h}
                      </th>
                    ),
                  )}
                </tr>
              </thead>
              <tbody>
                {allRows.map((s, i) => {
                  const share = Math.round((s.hacim / totalVol) * 100);
                  const perfTone =
                    s.onTimePct == null
                      ? 'warning'
                      : s.onTimePct >= 80
                        ? 'success'
                        : s.onTimePct >= 50
                          ? 'warning'
                          : 'danger';
                  const open = openId === s.pid;
                  const rowBg = i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff';
                  return (
                    <Fragment key={s.pid}>
                      <tr
                        onClick={() => setOpenId(open ? null : s.pid)}
                        style={{ background: open ? C.primarySoft : rowBg, cursor: 'pointer' }}
                      >
                        <td style={{ ...cellSt, textAlign: 'center', color: C.ink3 }}>
                          {open ? (
                            <ChevronDown className="inline h-4 w-4" />
                          ) : (
                            <ChevronRight className="inline h-4 w-4" />
                          )}
                        </td>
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
                          <span className="font-mono">{s.belge}</span>
                        </td>
                        <td style={{ ...cellSt, textAlign: 'right' }}>
                          <span className="font-mono font-semibold">%{share}</span>
                        </td>
                        <td style={{ ...cellSt, textAlign: 'right' }}>
                          {s.onTimePct == null ? (
                            <span className="text-[12px]" style={{ color: C.ink4 }}>
                              Termin yok
                            </span>
                          ) : (
                            <span className="inline-flex justify-end">
                              <Tag tone={perfTone}>%{s.onTimePct} zamanında</Tag>
                            </span>
                          )}
                        </td>
                        <td style={{ ...cellSt, textAlign: 'right' }}>
                          <span
                            className="font-mono font-semibold"
                            style={{ color: s.avgDelay > 0 ? C.error : C.success }}
                          >
                            {s.onTimePct == null ? '—' : s.avgDelay > 0 ? `+${s.avgDelay.toFixed(1)} gün` : '0 gün'}
                          </span>
                        </td>
                      </tr>
                      {open ? (
                        <tr>
                          <td
                            colSpan={7}
                            style={{
                              padding: 0,
                              background: 'rgba(248,251,255,0.65)',
                              borderBottom: `1px solid ${C.borderSoft}`,
                            }}
                          >
                            <SupplierDetailPanel row={s} periodLabel={periodLabel} />
                          </td>
                        </tr>
                      ) : null}
                    </Fragment>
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
        {allRows.length === 0 ? (
          <EmptyNote text="Konsantrasyon hesaplamak için mal kabul kaydı gerekir." />
        ) : (
          <div className="py-1.5">
            <div className="flex flex-wrap items-center justify-center gap-[26px]">
              <Donut segments={donutSegs} size={150} />
              <div className="flex flex-col gap-1.5 text-[12.5px]">
                {top5.map((r, i) => (
                  <div key={r.pid} className="flex items-center gap-2">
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
                {allRows[0].name} %{topShare} hacim payına sahip. Alternatif tedarikçi araştırması önerilir.
              </div>
            ) : null}
          </div>
        )}
      </ReportCard>
    </div>
  );
}

/* ---------- Sekme: Harcama ---------- */

const CATEGORY_COLORS = [C.primary, C.primaryGlow, C.success, '#fbbf24', C.warning, C.ink4];

function TabHarcama({
  periodOrders,
  periodReceipts,
  receipts,
  totalSpend,
  materialLabel,
  materialType,
}: {
  periodOrders: PurchaseOrderHeaderResponse[];
  periodReceipts: PurchaseReceiptHeaderResponse[];
  receipts: PurchaseReceiptHeaderResponse[];
  totalSpend: number;
  materialLabel: Map<string, string>;
  materialType: Map<string, string>;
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

  /* En çok alınan malzemeler — dönemdeki mal kabul satırlarından net tutar ve miktar. */
  const topMaterials = useMemo(() => {
    const byMat = new Map<string, { amount: number; qty: number }>();
    for (const r of periodReceipts) {
      for (const ln of r.lines ?? []) {
        const q = Number(ln.quantity) || 0;
        const up = Number(ln.unit_price) || 0;
        const cur = byMat.get(ln.material_id) ?? { amount: 0, qty: 0 };
        cur.amount += q * up;
        cur.qty += q;
        byMat.set(ln.material_id, cur);
      }
    }
    return Array.from(byMat.entries())
      .map(([id, v]) => ({ id, label: materialLabel.get(id) || id.slice(0, 8), ...v }))
      .filter((m) => m.amount > 0)
      .sort((a, b) => b.amount - a.amount)
      .slice(0, 10);
  }, [periodReceipts, materialLabel]);
  const topMatMax = Math.max(1, ...topMaterials.map((m) => m.amount));

  /* Aylık kategori kırılımı — son 6 ay · malzeme türüne göre net mal kabul tutarı. */
  const categoryMonths = useMemo(() => {
    const now = new Date();
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(now.getFullYear(), now.getMonth() - (5 - i), 1);
      return { label: MONTHS_TR[d.getMonth()], year: d.getFullYear(), month: d.getMonth() };
    });
    const idxOf = (y: number, m: number) =>
      (y - now.getFullYear()) * 12 + (m - now.getMonth()) + 5;
    const cats = new Map<string, number[]>();
    for (const r of receipts) {
      if (!r.receipt_date) continue;
      const d = new Date(r.receipt_date);
      const idx = idxOf(d.getFullYear(), d.getMonth());
      if (idx < 0 || idx > 5) continue;
      for (const ln of r.lines ?? []) {
        const q = Number(ln.quantity) || 0;
        const up = Number(ln.unit_price) || 0;
        const cat = materialType.get(ln.material_id) || 'other';
        if (!cats.has(cat)) cats.set(cat, Array(6).fill(0));
        cats.get(cat)![idx] += q * up;
      }
    }
    const catList = Array.from(cats.entries())
      .map(([key, vals]) => ({
        key,
        label: key === 'other' ? 'Diğer' : materialTypeLabel(key),
        vals,
        total: vals.reduce((s, n) => s + n, 0),
      }))
      .sort((a, b) => b.total - a.total);
    const catColor = new Map(catList.map((c, i) => [c.key, CATEGORY_COLORS[i % CATEGORY_COLORS.length]]));
    const monthTotals = months.map((_, i) => catList.reduce((s, c) => s + c.vals[i], 0));
    return { months, catList, catColor, monthTotals, max: Math.max(1, ...monthTotals) };
  }, [receipts, materialType]);

  return (
    <div className="flex flex-col gap-3.5">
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

      <ReportCard
        title="En Çok Alınan Malzemeler"
        subtitle="Seçili dönem · mal kabul net tutarına göre ilk 10 malzeme"
        icon={<Package className="h-[15px] w-[15px]" />}
      >
        {topMaterials.length === 0 ? (
          <EmptyNote text="Seçili dönemde mal kabul kalemi bulunmuyor." />
        ) : (
          <div className="flex flex-col gap-3">
            {topMaterials.map((m, i) => (
              <BarRow
                key={m.id}
                label={`${i + 1}. ${m.label}`}
                value={`${fmtMoneyShort(m.amount)} · ${m.qty.toLocaleString('tr-TR', {
                  maximumFractionDigits: 2,
                })} adet`}
                pct={(m.amount / topMatMax) * 100}
                color={i === 0 ? C.primary : i < 3 ? C.primaryGlow : C.ink4}
              />
            ))}
          </div>
        )}
      </ReportCard>

      <ReportCard
        title="Aylık Kategori Kırılımı"
        subtitle="Son 6 ay · malzeme türüne göre mal kabul net tutarı"
        icon={<Layers className="h-[15px] w-[15px]" />}
      >
        {categoryMonths.catList.length === 0 ? (
          <EmptyNote text="Son 6 ayda mal kabul kalemi bulunmuyor." />
        ) : (
          <>
            <div className="flex flex-col gap-2.5">
              {categoryMonths.months.map((mo, i) => {
                const monthTotal = categoryMonths.monthTotals[i];
                return (
                  <div key={`${mo.year}-${mo.month}`}>
                    <div className="mb-1 flex justify-between text-[12px]">
                      <span style={{ color: C.ink2 }}>
                        {mo.label} {mo.year}
                      </span>
                      <span className="font-mono font-semibold" style={{ color: C.ink }}>
                        {fmtMoneyShort(monthTotal)}
                      </span>
                    </div>
                    <div
                      className="flex h-3.5 overflow-hidden rounded"
                      style={{ background: C.neutralSoft, width: `${(monthTotal / categoryMonths.max) * 100}%`, minWidth: monthTotal > 0 ? 4 : 0 }}
                    >
                      {categoryMonths.catList.map((c) =>
                        c.vals[i] > 0 ? (
                          <div
                            key={c.key}
                            style={{
                              width: `${(c.vals[i] / Math.max(1, monthTotal)) * 100}%`,
                              background: categoryMonths.catColor.get(c.key),
                            }}
                            title={`${c.label}: ${fmtMoney(c.vals[i])}`}
                          />
                        ) : null,
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div
              className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 pt-3"
              style={{ borderTop: `1px solid ${C.borderSoft}` }}
            >
              {categoryMonths.catList.map((c) => (
                <div key={c.key} className="flex items-center gap-1.5 text-[12px]" style={{ color: C.ink2 }}>
                  <span
                    style={{ width: 10, height: 10, borderRadius: 3, background: categoryMonths.catColor.get(c.key) }}
                  />
                  {c.label}
                  <span className="font-mono font-semibold" style={{ color: C.ink }}>
                    {fmtMoneyShort(c.total)}
                  </span>
                </div>
              ))}
            </div>
          </>
        )}
      </ReportCard>
    </div>
  );
}
