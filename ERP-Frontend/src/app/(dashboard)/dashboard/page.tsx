'use client';

/**
 * Genel Bakış — Cari & Finans dashboard
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" handoff bundle (screens-dashboard.jsx).
 *
 * Backend bağlantısı:
 *  - ✅ Alacaklar         → getPartnerVoucherBalanceSummary() (pozitif bakiyelerin toplamı)
 *  - ✅ Banka Toplam      → listBankAccounts + getBankAccountVoucherBalanceSummary
 *  - ✅ Kasa Toplam       → listCashJournals + getCashJournalVoucherBalanceSummary
 *  - ✅ Vadesi Yaklaşan   → listVoucherEntries (due_date ≤ 7 gün) — çek tablosu olmadığı için
 *                          fiş vadesi proxy olarak kullanılıyor
 *  - ⚠️  Karşılıksız Çek  → 0 (cek modeli/tablosu henüz backend'de yok)
 *  - ✅ Nakit Akış grafiği → listVoucherEntries son 8 hafta toplulaştırılıyor
 *  - ✅ Vadesi Yaklaşan liste → listVoucherEntries (due_date upcoming)
 *  - ✅ Likidite Donut    → bank + kasa bakiyeleri
 *  - ✅ Son Hareketler    → listVoucherEntries (en yeni 6)
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  Bell,
  Building2,
  Check,
  Clock,
  Download,
  Minus,
  Plus,
  Receipt,
  RefreshCw,
  Shuffle,
  Star,
  Users,
} from 'lucide-react';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { mapCatalogRoute } from '@/features/authorization/navigationCatalog';
import { getCurrentTenantSummary } from '@/features/tenant/services/tenantApi';
import { getPartnerVoucherBalanceSummary, getPartners } from '@/features/partners/services/partnerApi';
import {
  getBankAccountVoucherBalanceSummary,
  getCashJournalVoucherBalanceSummary,
  listBankAccounts,
  listCashJournals,
  type BankAccountRow,
  type CashJournalRow,
} from '@/features/finance/services/accountingSetupApi';
import { listVoucherEntries, type VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';
import {
  getCheckSummary,
  listChecks,
  type CheckRow,
  type CheckSummary,
} from '@/features/cek/services/checkApi';
import type { CatalogRouteItem, PartnerResponse, TenantCurrentSummary } from '@/types';

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

const TR_MONTHS = ['Oca', 'Şub', 'Mar', 'Nis', 'May', 'Haz', 'Tem', 'Ağu', 'Eyl', 'Eki', 'Kas', 'Ara'];
const TR_DAYS = ['Pazar', 'Pazartesi', 'Salı', 'Çarşamba', 'Perşembe', 'Cuma', 'Cumartesi'];
const TR_MONTHS_FULL = ['Ocak', 'Şubat', 'Mart', 'Nisan', 'Mayıs', 'Haziran', 'Temmuz', 'Ağustos', 'Eylül', 'Ekim', 'Kasım', 'Aralık'];

function num(v: string | null | undefined): number {
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function fmtMoney(value: number): string {
  const n = Math.abs(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `₺${n}`;
}

/** Bakiye gibi negatif olabilen değerler için işareti korur (ör. banka eksi bakiye). */
function fmtMoneySigned(value: number): string {
  return value < 0 ? `-${fmtMoney(value)}` : fmtMoney(value);
}

function fmtMoneyShort(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000) return `₺${(value / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `₺${(value / 1_000).toFixed(0)}K`;
  return `₺${value.toFixed(0)}`;
}

function fmtDateLong(d: Date): string {
  return `${TR_DAYS[d.getDay()]}, ${d.getDate()} ${TR_MONTHS_FULL[d.getMonth()]} ${d.getFullYear()}`;
}

function humanizeHeaderText(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const t = raw.trim();
  if (t.startsWith('AUTO_SUPPLIER_PURCHASE_INVOICE:')) return 'Satınalma faturası (otomatik)';
  if (t.startsWith('DIRECT_ACCEPT:')) return 'Doğrudan kabul (e-fatura)';
  if (t.startsWith('POS:')) return t.replace(/^POS:/, 'POS satış · ');
  return t;
}

function todayMidnight(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}

function daysFrom(iso: string | null | undefined, today: Date): number | null {
  if (!iso) return null;
  const target = new Date(iso);
  if (Number.isNaN(target.getTime())) return null;
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86400000);
}

function getGreeting(): string {
  const h = new Date().getHours();
  if (h < 6) return 'İyi geceler';
  if (h < 12) return 'Günaydın';
  if (h < 18) return 'İyi günler';
  return 'İyi akşamlar';
}

function startOfWeekUtc(d: Date): Date {
  /** Haftalık toplulaştırma için Pazartesi'ye yuvarla. */
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  const day = x.getDay(); // 0..6, Sun=0
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  return x;
}

function weekLabel(d: Date): string {
  return `${String(d.getDate()).padStart(2, '0')} ${TR_MONTHS[d.getMonth()]}`;
}

async function safe<T>(p: Promise<T>): Promise<T | null> {
  try { return await p; } catch { return null; }
}

function partnerLabel(p: PartnerResponse | null): string {
  if (!p) return '';
  if (p.legal_name?.trim()) return p.legal_name;
  const fn = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  if (fn) return fn;
  return p.search_name?.trim() || p.code;
}

/* ------------------------------------------------------------------ */
/* Voucher classification (cashflow sign)                             */
/* ------------------------------------------------------------------ */

type Flow = 'in' | 'out' | 'none';

function flowOf(v: VoucherEntryResponse): Flow {
  switch (v.voucher_type) {
    case 'CASH_RECEIPT':
    case 'PARTNER_CREDIT':
      return 'in';
    case 'BANK_PAYMENT':
    case 'PARTNER_DEBIT':
    case 'EXPENSE':
    case 'SUPPLIER_PURCHASE_INVOICE':
      return 'out';
    default:
      return 'none';
  }
}

function voucherKindMeta(v: VoucherEntryResponse): { Icon: typeof Check; bg: string; fg: string; label: string } {
  switch (v.voucher_type) {
    case 'CASH_RECEIPT':
    case 'PARTNER_CREDIT':
      return { Icon: Check, bg: '#dcfce7', fg: '#15803d', label: 'Tahsilat' };
    case 'BANK_PAYMENT':
    case 'PARTNER_DEBIT':
      return { Icon: Minus, bg: '#fee2e2', fg: '#b91c1c', label: 'Ödeme' };
    case 'VIRMAN_CASH_BANK':
    case 'PARTNER_VIRMAN':
      return { Icon: Shuffle, bg: '#dbeafe', fg: '#1d4ed8', label: 'Virman' };
    case 'EXPENSE':
      return { Icon: Receipt, bg: '#fef3c7', fg: '#a16207', label: 'Masraf' };
    default:
      return { Icon: Receipt, bg: '#f1f5f9', fg: '#475569', label: v.voucher_type };
  }
}

function relativeTime(iso: string): string {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return '—';
  const diffMs = Date.now() - t.getTime();
  const min = Math.floor(diffMs / 60_000);
  if (min < 1) return 'Az önce';
  if (min < 60) return `${min} dk önce`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr} sa önce`;
  const day = Math.floor(hr / 24);
  if (day === 1) return 'Dün';
  if (day < 7) return `${day} gün önce`;
  return t.toLocaleDateString('tr-TR');
}

/* ------------------------------------------------------------------ */
/* Hero banner CSS                                                    */
/* ------------------------------------------------------------------ */

const HERO_CSS = `
.dash-hero{position:relative;overflow:hidden;border-radius:22px;padding:28px 32px;color:#fff;
  background:radial-gradient(700px 400px at 88% -20%, rgba(0,168,232,0.50), transparent 50%),
             radial-gradient(800px 500px at 5% 120%, rgba(16,53,150,0.55), transparent 55%),
             linear-gradient(135deg,#001a44 0%,#002d62 40%,#0a3f8e 100%);
  box-shadow:0 24px 60px rgba(8,31,72,.20);}
.dash-hero::before{content:"";position:absolute;inset:0;pointer-events:none;
  background-image:radial-gradient(2px 2px at 18% 28%, rgba(255,255,255,.32), transparent 50%),
                   radial-gradient(1.5px 1.5px at 78% 22%, rgba(255,255,255,.26), transparent 50%),
                   radial-gradient(1px 1px at 45% 70%, rgba(255,255,255,.20), transparent 50%),
                   radial-gradient(2px 2px at 88% 60%, rgba(255,255,255,.18), transparent 50%);
  animation: dashDrift 20s ease-in-out infinite alternate;}
@keyframes dashDrift{from{transform:translateY(0)}to{transform:translateY(-10px)}}
.dash-hero::after{content:"";position:absolute;inset:0;pointer-events:none;
  background-image:linear-gradient(rgba(255,255,255,0.03) 1px, transparent 1px),
                   linear-gradient(90deg, rgba(255,255,255,0.03) 1px, transparent 1px);
  background-size:40px 40px;
  -webkit-mask-image:radial-gradient(circle at 70% 40%, black 0%, transparent 75%);
          mask-image:radial-gradient(circle at 70% 40%, black 0%, transparent 75%);}
.dash-pill{display:inline-flex;align-items:center;gap:8px;padding:5px 12px;background:rgba(255,255,255,0.10);border:1px solid rgba(255,255,255,0.18);border-radius:999px;font-size:11px;font-weight:600;color:#cce0ff;letter-spacing:.04em;backdrop-filter:blur(8px);}
.dash-pill .pip{width:6px;height:6px;border-radius:999px;background:#34d399;box-shadow:0 0 0 3px rgba(52,211,153,.30);}
.dash-h-title{margin:12px 0 8px;font-size:30px;line-height:1.15;font-weight:600;letter-spacing:-.4px;color:#fff;}
.dash-h-title .wave{display:inline-block;transform-origin:70% 70%;animation:dashWave 2.5s ease-in-out infinite;}
@keyframes dashWave{0%,60%,100%{transform:rotate(0)}15%{transform:rotate(20deg)}30%{transform:rotate(-10deg)}45%{transform:rotate(15deg)}}
.dash-h-title .accent{background:linear-gradient(120deg,#00a8e8 0%,#7ec5ff 50%,#00a8e8 100%);background-size:200% 200%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:dashShimmer 4s ease-in-out infinite;}
@keyframes dashShimmer{0%,100%{background-position:0% 50%}50%{background-position:100% 50%}}
.dash-h-btn{height:42px;padding:0 16px;border-radius:11px;cursor:pointer;font-family:inherit;font-weight:500;font-size:13.5px;display:inline-flex;align-items:center;gap:8px;border:1px solid rgba(255,255,255,0.20);background:rgba(255,255,255,0.10);color:#fff;transition:all .15s;backdrop-filter:blur(8px);text-decoration:none;}
.dash-h-btn:hover{background:rgba(255,255,255,0.16);transform:translateY(-1px);}
.dash-h-btn.solid{background:#fff;color:var(--primary-strong);border-color:#fff;font-weight:600;}
.dash-h-btn.solid:hover{box-shadow:0 12px 28px rgba(0,0,0,.20);}
`;

/* ------------------------------------------------------------------ */
/* Snapshot derivation                                                */
/* ------------------------------------------------------------------ */

type UpcomingCheckRow = { check: CheckRow; partner: PartnerResponse | null; days: number };

type Snapshot = {
  loading: boolean;
  alacak: number;
  alacakPartnerCount: number;
  bankaTotal: number;
  bankaCount: number;
  kasaTotal: number;
  vadesiYaklasan: number;
  vadesiYaklasanCount: number;
  overdueCount: number;
  upcomingChecks: UpcomingCheckRow[];
  recentVouchers: { voucher: VoucherEntryResponse; partner: PartnerResponse | null }[];
  cashflowWeeks: { week: string; inflow: number; outflow: number; balanceAfter: number }[];
  bankSegments: { color: string; label: string; value: number }[];
  liquidityTotal: number;
  thisWeekExpectedIncome: number;
  /** Çek modülü: backend summary endpoint'inden gelir; modül henüz veri içermiyorsa null. */
  checkSummary: CheckSummary | null;
};

function emptySnapshot(): Snapshot {
  return {
    loading: true,
    alacak: 0,
    alacakPartnerCount: 0,
    bankaTotal: 0,
    bankaCount: 0,
    kasaTotal: 0,
    vadesiYaklasan: 0,
    vadesiYaklasanCount: 0,
    overdueCount: 0,
    upcomingChecks: [],
    recentVouchers: [],
    cashflowWeeks: [],
    bankSegments: [],
    liquidityTotal: 0,
    thisWeekExpectedIncome: 0,
    checkSummary: null,
  };
}

/* ------------------------------------------------------------------ */
/* Sub-components                                                     */
/* ------------------------------------------------------------------ */

type KpiDef = {
  key: 'b' | 'g' | 'o' | 'r';
  label: string;
  value: string;
  trend: string;
  trendTone: 'up' | 'down' | 'neutral';
  Icon: typeof Users;
  iconBg: string;
  iconFg: string;
  sub: string;
  href?: string;
};

function KpiCard({ def, loading }: { def: KpiDef; loading: boolean }) {
  const stripeGrad =
    def.key === 'b' ? 'linear-gradient(180deg,#00a8e8,#0066cc)' :
    def.key === 'g' ? 'linear-gradient(180deg,#34d399,#16a34a)' :
    def.key === 'o' ? 'linear-gradient(180deg,#fbbf24,#d97706)' :
                      'linear-gradient(180deg,#fca5a5,#dc2626)';
  const trendBg =
    def.trendTone === 'up' ? '#dcfce7' :
    def.trendTone === 'down' ? '#fee2e2' : '#f1f5f9';
  const trendColor =
    def.trendTone === 'up' ? '#15803d' :
    def.trendTone === 'down' ? '#b91c1c' : '#475569';
  const Icon = def.Icon;

  const inner = (
    <div
      className="relative h-full overflow-hidden rounded-[14px] border border-border-soft px-4 py-3.5 pl-5 transition hover:-translate-y-0.5 hover:shadow-[0_24px_55px_rgba(8,31,72,0.10)]"
      style={{
        background: 'linear-gradient(180deg, rgba(255,255,255,.98), rgba(245,247,250,.96))',
        boxShadow: '0 18px 45px rgba(8,31,72,0.06)',
      }}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: stripeGrad }} />
      <div className="mb-1.5 flex items-center gap-2">
        <div className="flex h-[30px] w-[30px] items-center justify-center rounded-[9px]" style={{ background: def.iconBg, color: def.iconFg }}>
          <Icon className="h-[15px] w-[15px]" strokeWidth={1.85} aria-hidden />
        </div>
        <span className="flex-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">{def.label}</span>
        <span
          className="rounded-full px-1.5 py-0.5 text-[10.5px] font-semibold"
          style={{ background: trendBg, color: trendColor }}
        >
          {def.trend}
        </span>
      </div>
      <div className="font-mono text-[24px] font-semibold tracking-tight text-[color:var(--ink)]">
        {loading ? <span className="inline-block h-7 w-28 animate-pulse rounded bg-slate-200/70" /> : def.value}
      </div>
      <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">{def.sub}</div>
    </div>
  );

  return def.href ? (
    <Link href={def.href} className="block text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/35 focus-visible:ring-offset-2 rounded-[14px]">
      {inner}
    </Link>
  ) : (
    <div className="text-left">{inner}</div>
  );
}

function CashflowChart({ weeks, liquidity }: { weeks: Snapshot['cashflowWeeks']; liquidity: number }) {
  const [range, setRange] = useState<'8h' | '12h' | '6a'>('8h');

  const safeWeeks = weeks.length > 0 ? weeks : [{ week: '—', inflow: 0, outflow: 0, balanceAfter: liquidity }];
  const maxBar = Math.max(...safeWeeks.flatMap((w) => [w.inflow, w.outflow]), 1);
  const lineValues = [liquidity, ...safeWeeks.map((w) => w.balanceAfter)];
  const maxLine = Math.max(...lineValues, 1) * 1.05;
  const colSpacing = safeWeeks.length > 1 ? 820 / safeWeeks.length : 0;
  const linePoints = lineValues.map((v, i) => `${50 + i * colSpacing},${220 - (v / maxLine) * 200}`).join(' ');

  return (
    <div className="overflow-hidden rounded-[14px] border border-border-soft" style={{
      background: 'linear-gradient(180deg, rgba(255,255,255,.98), rgba(245,247,250,.96))',
      boxShadow: '0 18px 45px rgba(8,31,72,0.06)',
    }}>
      <div className="flex items-center border-b border-border-soft px-[18px] py-3.5" style={{ background: 'rgba(248,251,255,.55)' }}>
        <div className="flex-1">
          <div className="text-[14px] font-semibold text-[color:var(--ink)]">Nakit Akış · son 8 hafta</div>
          <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">Tahsilat, ödeme ve likidite trendi</div>
        </div>
        <div className="flex gap-1.5">
          {([
            { id: '8h', label: '8 hafta' },
            { id: '12h', label: '12 hafta' },
            { id: '6a', label: '6 ay' },
          ] as const).map((c) => {
            const active = range === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setRange(c.id)}
                className="rounded-full border px-2.5 py-[5px] text-xs transition"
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
      </div>
      <div className="px-5 pt-[18px] pb-[22px]">
        <div className="mb-2.5 flex gap-3.5 text-xs text-[color:var(--ink-3)]">
          <span><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-[3px] align-[-1px] bg-[#16a34a]" />Tahsilat</span>
          <span><span className="mr-1.5 inline-block h-2.5 w-2.5 rounded-[3px] align-[-1px] bg-[#dc2626]" />Ödeme</span>
          <span><span className="mr-1.5 inline-block h-0.5 w-3.5 align-[2px] bg-primary" />Likidite</span>
        </div>
        <svg viewBox="0 0 900 260" preserveAspectRatio="none" style={{ width: '100%', height: 260 }}>
          <line x1="50" x2="870" y1="220" y2="220" stroke="#eef2f7" />
          {[0.25, 0.5, 0.75, 1].map((p) => (
            <line key={p} x1="50" x2="870" y1={220 - p * 200} y2={220 - p * 200} stroke="#eef2f7" strokeDasharray="3 4" />
          ))}
          {[0, 0.25, 0.5, 0.75, 1].map((p) => (
            <text key={p} x="42" y={224 - p * 200} textAnchor="end" fontSize="10" fill="#94a3b8" fontFamily="var(--font-geist-mono)">
              {fmtMoneyShort(maxBar * p)}
            </text>
          ))}
          {safeWeeks.map((w, i) => {
            const cx = 50 + (i + 0.5) * colSpacing - 15;
            const inH = (w.inflow / maxBar) * 200;
            const outH = (w.outflow / maxBar) * 200;
            return (
              <g key={`${w.week}-${i}`}>
                <rect x={cx} y={220 - inH} width="14" height={inH} rx="3" fill="#16a34a" opacity="0.85" />
                <rect x={cx + 16} y={220 - outH} width="14" height={outH} rx="3" fill="#dc2626" opacity="0.85" />
                <text x={cx + 15} y="246" textAnchor="middle" fontSize="10.5" fill="#64748b">{w.week}</text>
              </g>
            );
          })}
          <polyline fill="none" stroke="#0066cc" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" points={linePoints} />
          {lineValues.map((v, i) => (
            <circle key={i} cx={50 + i * colSpacing} cy={220 - (v / maxLine) * 200} r="4" fill="#fff" stroke="#0066cc" strokeWidth="2" />
          ))}
        </svg>
        {weeks.length === 0 && (
          <p className="mt-2 text-center text-[11.5px] text-[color:var(--ink-4)]">Henüz onaylı fiş yok.</p>
        )}
      </div>
    </div>
  );
}

function UpcomingList({ items, loading }: { items: UpcomingCheckRow[]; loading: boolean }) {
  return (
    <div className="overflow-hidden rounded-[14px] border border-border-soft" style={{
      background: 'linear-gradient(180deg, rgba(255,255,255,.98), rgba(245,247,250,.96))',
      boxShadow: '0 18px 45px rgba(8,31,72,0.06)',
    }}>
      <div className="flex items-center border-b border-border-soft px-[18px] py-3.5" style={{ background: 'rgba(248,251,255,.55)' }}>
        <div className="flex-1">
          <div className="text-[14px] font-semibold text-[color:var(--ink)]">Vadesi Yaklaşan</div>
          <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">7 gün içinde · {items.length} çek</div>
        </div>
        <Link
          href="/dashboard/cek/liste"
          className="rounded-full border border-border bg-white px-2.5 py-[5px] text-xs text-[color:var(--ink-2)] transition hover:border-primary/30 hover:text-primary"
        >
          Tümü →
        </Link>
      </div>
      <div>
        {loading ? (
          <div className="px-[18px] py-6 text-center text-[12px] text-[color:var(--ink-4)]">Yükleniyor…</div>
        ) : items.length === 0 ? (
          <div className="px-[18px] py-6 text-center text-[12px] text-[color:var(--ink-4)]">Önümüzdeki 7 günde vadesi gelen çek yok.</div>
        ) : (
          items.map(({ check, partner, days }) => {
            const d = new Date(`${check.due_date}T00:00:00`);
            const tone = days < 0 ? 'danger' : days <= 3 ? 'warning' : 'info';
            const label = days < 0 ? `${Math.abs(days)} gün geçti` : days === 0 ? 'Bugün' : `${days} gün`;
            const toneBg = tone === 'danger' ? '#fee2e2' : tone === 'warning' ? '#fef3c7' : '#dbeafe';
            const toneColor = tone === 'danger' ? '#b91c1c' : tone === 'warning' ? '#a16207' : '#1d4ed8';
            const isOut = check.type === 'verilen';
            const title = check.drawer || partnerLabel(partner) || check.code;
            const subText = `${check.code} · ${check.bank}${check.status === 'ibrazda' && check.deposit_bank ? ` → ${check.deposit_bank}` : ''}`;
            return (
              <div key={check.id} className="flex items-center gap-3 border-b border-border-soft px-[18px] py-[11px] last:border-b-0">
                <div className="w-[46px] flex-shrink-0 rounded-lg border border-border-soft bg-white px-0 py-1.5 text-center">
                  <div className="font-mono text-[14px] font-bold leading-none text-[color:var(--ink)]">{String(d.getDate()).padStart(2, '0')}</div>
                  <div className="mt-0.5 text-[10px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">{TR_MONTHS[d.getMonth()]}</div>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-[color:var(--ink)]">{title}</div>
                  <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">{subText}</div>
                </div>
                <div className="flex-shrink-0 text-right">
                  <div
                    className="font-mono text-[13.5px] font-semibold tabular-nums"
                    style={{ color: isOut ? 'var(--error)' : 'var(--ink)' }}
                  >
                    {isOut ? '-' : ''}{fmtMoney(num(check.amount))}
                  </div>
                  <span
                    className="mt-1 inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10.5px] font-semibold"
                    style={{ background: toneBg, color: toneColor }}
                  >
                    {label}
                  </span>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

const EMPTY_FAVORITES: string[] = [];

/** Favori Uygulamalarım — kullanıcının sidebar'da yıldızladığı ekranlar. */
function FavoriteApps() {
  const favoriteIds = useAuthStore((s) => s.user?.ui_layout?.favorite_route_ids ?? EMPTY_FAVORITES);
  const catalog = useAuthorizationStore((s) => s.catalog);

  const apps = useMemo(() => {
    const routes = catalog?.routes ?? [];
    const byId = new Map(routes.map((r) => [r.id, r]));
    return favoriteIds
      .map((id) => byId.get(id))
      .filter((r): r is CatalogRouteItem => Boolean(r))
      .map(mapCatalogRoute);
  }, [catalog, favoriteIds]);

  return (
    <div className="overflow-hidden rounded-[14px] border border-border-soft" style={{
      background: 'linear-gradient(180deg, rgba(255,255,255,.98), rgba(245,247,250,.96))',
      boxShadow: '0 18px 45px rgba(8,31,72,0.06)',
    }}>
      <div className="flex items-center gap-2 border-b border-border-soft px-[18px] py-3.5" style={{ background: 'rgba(248,251,255,.55)' }}>
        <div className="grid h-7 w-7 place-items-center rounded-[8px]" style={{ background: 'rgba(245,158,11,0.14)' }}>
          <Star className="h-4 w-4" strokeWidth={2} fill="#f59e0b" style={{ color: '#f59e0b' }} aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[14px] font-semibold text-[color:var(--ink)]">Favori Uygulamalarım</div>
          <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">
            {apps.length > 0
              ? `${apps.length} favori uygulama · sol menüden yıldız ile yönetin`
              : 'Sık kullandığınız ekranları yıldızlayarak buraya ekleyin'}
          </div>
        </div>
      </div>
      {apps.length === 0 ? (
        <div className="flex flex-col items-center gap-2.5 px-5 py-10 text-center">
          <div className="grid h-12 w-12 place-items-center rounded-full" style={{ background: 'rgba(245,158,11,0.12)' }}>
            <Star className="h-5 w-5" strokeWidth={1.9} style={{ color: '#f59e0b' }} aria-hidden />
          </div>
          <div className="text-[12.5px] text-[color:var(--ink-3)]">
            Henüz favori uygulamanız yok. Sol menüde bir uygulamanın üzerine gelip
            <br className="hidden sm:block" /> yıldıza tıklayarak favorilerinize ekleyebilirsiniz.
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-2.5 px-5 pt-[18px] pb-[22px] sm:grid-cols-4">
          {apps.map((app) => {
            const Icon = app.icon;
            return (
              <Link
                key={app.id}
                href={app.href}
                className="group flex flex-col items-start gap-2 rounded-[11px] border border-border-soft bg-white p-3 text-left transition hover:-translate-y-0.5 hover:border-primary/30 hover:bg-[color:var(--primary-soft)] hover:shadow-[0_12px_28px_rgba(0,102,204,0.10)]"
              >
                <div
                  className="grid h-9 w-9 place-items-center rounded-[10px] text-white"
                  style={{ background: 'linear-gradient(135deg,#0066cc,#00a8e8)', boxShadow: '0 6px 14px rgba(0,102,204,0.20)' }}
                >
                  <Icon className="h-4 w-4" strokeWidth={2.1} aria-hidden />
                </div>
                <div
                  className="text-[13px] font-semibold text-[color:var(--ink)]"
                  style={{ display: '-webkit-box', WebkitLineClamp: 2, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}
                >
                  {app.label}
                </div>
              </Link>
            );
          })}
        </div>
      )}
    </div>
  );
}

function LiquidityDonut({ segments, total }: { segments: Snapshot['bankSegments']; total: number }) {
  const safeSegments = segments.length > 0 ? segments : [{ color: '#e2e8f0', label: 'Bakiye yok', value: 1 }];
  const drawTotal = safeSegments.reduce((s, x) => s + x.value, 0) || 1;
  const segOffsets = safeSegments.reduce<number[]>((acc, s) => {
    const pct = Math.max(0, Math.min(100, (s.value / drawTotal) * 100));
    const last = acc.length > 0 ? acc[acc.length - 1] : 25;
    acc.push(last - pct);
    return acc;
  }, []);
  const circles = safeSegments.map((s, i) => {
    const pct = Math.max(0, Math.min(100, (s.value / drawTotal) * 100));
    const off = i === 0 ? 25 : segOffsets[i - 1];
    return (
      <circle
        key={s.label}
        cx="21" cy="21" r="15.91"
        fill="none" stroke={s.color} strokeWidth="6"
        strokeDasharray={`${pct} ${100 - pct}`} strokeDashoffset={off}
      />
    );
  });

  return (
    <div className="overflow-hidden rounded-[14px] border border-border-soft" style={{
      background: 'linear-gradient(180deg, rgba(255,255,255,.98), rgba(245,247,250,.96))',
      boxShadow: '0 18px 45px rgba(8,31,72,0.06)',
    }}>
      <div className="border-b border-border-soft px-[18px] py-3.5" style={{ background: 'rgba(248,251,255,.55)' }}>
        <div className="text-[14px] font-semibold text-[color:var(--ink)]">Likidite Dağılımı</div>
        <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">TL karşılığı toplam {fmtMoney(total)}</div>
      </div>
      <div className="flex items-center gap-[18px] px-5 pt-[18px] pb-[22px]">
        <svg width="140" height="140" viewBox="0 0 42 42" className="flex-shrink-0">
          <circle cx="21" cy="21" r="15.91" fill="none" stroke="#f1f5f9" strokeWidth="6" />
          {circles}
          <text x="21" y="20" textAnchor="middle" fontSize="5.5" fontWeight="700" fill="#0a1628" fontFamily="var(--font-geist-mono)">
            {fmtMoneyShort(total)}
          </text>
          <text x="21" y="25" textAnchor="middle" fontSize="2.8" fill="#64748b">Toplam</text>
        </svg>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          {segments.length === 0 ? (
            <div className="text-[12px] text-[color:var(--ink-4)]">Banka / kasa kaydı bulunamadı.</div>
          ) : (
            segments.map((s) => (
              <div key={s.label} className="flex items-center gap-2.5 text-[12.5px]">
                <span className="h-[11px] w-[11px] flex-shrink-0 rounded-[3px]" style={{ background: s.color }} />
                <span className="flex-1 truncate text-[color:var(--ink-2)]">{s.label}</span>
                <span className="font-mono text-[12.5px] font-semibold tabular-nums text-[color:var(--ink)]">{fmtMoneyShort(s.value)}</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}

function RecentActivity({ items, loading }: { items: Snapshot['recentVouchers']; loading: boolean }) {
  const [filter, setFilter] = useState<'Tümü' | 'Tahsilat' | 'Ödeme' | 'Virman' | 'Masraf'>('Tümü');

  const filtered = items.filter(({ voucher }) => {
    if (filter === 'Tümü') return true;
    const meta = voucherKindMeta(voucher);
    return meta.label === filter;
  });

  return (
    <div className="overflow-hidden rounded-[14px] border border-border-soft" style={{
      background: 'linear-gradient(180deg, rgba(255,255,255,.98), rgba(245,247,250,.96))',
      boxShadow: '0 18px 45px rgba(8,31,72,0.06)',
    }}>
      <div className="flex items-center border-b border-border-soft px-[18px] py-3.5" style={{ background: 'rgba(248,251,255,.55)' }}>
        <div className="flex-1">
          <div className="text-[14px] font-semibold text-[color:var(--ink)]">Son Hareketler</div>
          <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">Onaylı son fişler</div>
        </div>
        <div className="flex gap-1.5">
          {(['Tümü', 'Tahsilat', 'Ödeme', 'Virman', 'Masraf'] as const).map((c) => {
            const active = filter === c;
            return (
              <button
                key={c}
                type="button"
                onClick={() => setFilter(c)}
                className="rounded-full border px-2.5 py-[5px] text-xs"
                style={{
                  borderColor: active ? 'var(--primary)' : 'var(--border)',
                  background: active ? 'var(--primary-soft)' : '#fff',
                  color: active ? 'var(--primary-strong)' : 'var(--ink-2)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                {c}
              </button>
            );
          })}
        </div>
      </div>
      <div>
        {loading ? (
          <div className="px-[18px] py-6 text-center text-[12px] text-[color:var(--ink-4)]">Yükleniyor…</div>
        ) : filtered.length === 0 ? (
          <div className="px-[18px] py-6 text-center text-[12px] text-[color:var(--ink-4)]">Bu filtrede hareket yok.</div>
        ) : (
          filtered.map(({ voucher, partner }) => {
            const flow = flowOf(voucher);
            const isIncome = flow === 'in';
            const meta = voucherKindMeta(voucher);
            const Icon = meta.Icon;
            const docNo = voucher.document_number_10 ? `${voucher.series_code}-${voucher.document_number_10}` : voucher.series_code;
            const desc = humanizeHeaderText(voucher.header_text) || partnerLabel(partner) || meta.label;
            const channel = voucher.bank_account_id ? 'Banka' : voucher.cash_journal_id ? 'Kasa' : '—';
            const ago = relativeTime(voucher.created_at);
            return (
              <div key={voucher.id} className="flex items-center gap-3 border-b border-border-soft px-[18px] py-3 last:border-b-0">
                <div className="grid h-[34px] w-[34px] flex-shrink-0 place-items-center rounded-[9px]" style={{ background: meta.bg, color: meta.fg }}>
                  <Icon className="h-4 w-4" strokeWidth={2.2} aria-hidden />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13px] font-medium text-[color:var(--ink)]">{desc}</div>
                  <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">{docNo} · {channel}{partner ? ` · ${partnerLabel(partner)}` : ''}</div>
                </div>
                <div className="text-right">
                  <div
                    className="font-mono text-[13.5px] font-semibold tabular-nums"
                    style={{ color: isIncome ? 'var(--success)' : flow === 'out' ? 'var(--error)' : 'var(--ink-2)' }}
                  >
                    {isIncome ? '+' : flow === 'out' ? '-' : ''}{fmtMoney(num(voucher.amount_local))}
                  </div>
                  <div className="mt-0.5 text-[11px] text-[color:var(--ink-4)]">{ago}</div>
                </div>
              </div>
            );
          })
        )}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main page                                                          */
/* ------------------------------------------------------------------ */

const DONUT_COLORS = ['#0066cc', '#00a8e8', '#16a34a', '#d97706', '#7c3aed', '#0ea5e9', '#94a3b8'];

export default function DashboardPage() {
  const user = useAuthStore((s) => s.user);
  const [tenantSummary, setTenantSummary] = useState<TenantCurrentSummary | null>(null);
  const [snap, setSnap] = useState<Snapshot>(emptySnapshot);
  const [refreshing, setRefreshing] = useState(false);

  const loadAll = useCallback(async () => {
    setSnap((s) => ({ ...s, loading: true }));

    const today = todayMidnight();
    const eightWeeksAgo = new Date(today);
    eightWeeksAgo.setDate(eightWeeksAgo.getDate() - 7 * 8);
    const isoFrom = eightWeeksAgo.toISOString().slice(0, 10);

    const [
      tenant,
      partners,
      partnerBalances,
      bankAccounts,
      bankBalances,
      cashJournals,
      cashBalances,
      recentVouchers,
      checkSummary,
      upcomingChecksAll,
    ] = await Promise.all([
      safe(getCurrentTenantSummary()),
      safe(getPartners()),
      safe(getPartnerVoucherBalanceSummary()),
      safe(listBankAccounts()),
      safe(getBankAccountVoucherBalanceSummary()),
      safe(listCashJournals()),
      safe(getCashJournalVoucherBalanceSummary()),
      safe(listVoucherEntries({ status: 'APPROVED', limit: 400, document_date_from: isoFrom })),
      safe(getCheckSummary()),
      /** Sadece açık (portföy / ibrazda) çekleri çek; tahsil/karşılıksız/ciro hariç. */
      safe(listChecks({ status: 'portfoy' })).then(async (a) => {
        const b = await safe(listChecks({ status: 'ibrazda' }));
        return [...(a ?? []), ...(b ?? [])];
      }),
    ]);

    if (tenant) setTenantSummary(tenant);

    /* --- Alacaklar (pozitif partner bakiyeleri toplamı) ----------- */
    const balances = partnerBalances ?? [];
    const positiveBalances = balances.filter((b) => num(b.bakiye) > 0);
    const alacak = positiveBalances.reduce((s, b) => s + num(b.bakiye), 0);
    const alacakPartnerCount = positiveBalances.length;

    /* --- Banka & Kasa toplam ------------------------------------- */
    const bankBalanceMap = new Map<string, number>(
      (bankBalances ?? []).map((b) => [b.bank_account_id, num(b.bakiye)]),
    );
    const cashBalanceMap = new Map<string, number>(
      (cashBalances ?? []).map((c) => [c.cash_journal_id, num(c.bakiye)]),
    );
    const bankaTotal = Array.from(bankBalanceMap.values()).reduce((s, v) => s + v, 0);
    const kasaTotal = Array.from(cashBalanceMap.values()).reduce((s, v) => s + v, 0);

    /* --- Vadesi yaklaşan: aç\u0131k çekler (portföy + ibrazda) - 7 gün içi & geçmiş - */
    const partnerMap = new Map<string, PartnerResponse>(
      (partners ?? []).map((p) => [p.id, p]),
    );
    const openChecks = upcomingChecksAll ?? [];
    let overdueCount = 0;
    const upcomingChecks: UpcomingCheckRow[] = [];
    for (const c of openChecks) {
      const days = daysFrom(c.due_date, today);
      if (days === null) continue;
      if (days < 0) overdueCount += 1;
      if (days >= -3 && days <= 7) {
        upcomingChecks.push({ check: c, partner: c.partner_id ? partnerMap.get(c.partner_id) ?? null : null, days });
      }
    }
    upcomingChecks.sort((a, b) => a.days - b.days);
    /** Vadesi yaklaşan tutar = 7 gün içindeki açık çek tutarları */
    const vadesiYaklasan = upcomingChecks
      .filter((u) => u.days >= 0 && u.days <= 7)
      .reduce((s, u) => s + num(u.check.amount), 0);

    /* --- Recent (en yeni 6 fiş) ---------------------------------- */
    const recent = (recentVouchers ?? [])
      .slice()
      .sort((a, b) => (b.document_date < a.document_date ? -1 : b.document_date > a.document_date ? 1 : 0))
      .slice(0, 6)
      .map((v) => ({
        voucher: v,
        partner: v.partner_id ? partnerMap.get(v.partner_id) ?? null : null,
      }));

    /* --- Cashflow weeks (son 8 hafta, gerçekleşen) --------------- */
    type WeekBucket = { weekDate: Date; inflow: number; outflow: number };
    const weekBuckets = new Map<string, WeekBucket>();
    /* Son 8 haftayı önceden hazırla (boş haftalar da görünsün) */
    for (let i = 7; i >= 0; i -= 1) {
      const ref = new Date(today);
      ref.setDate(ref.getDate() - i * 7);
      const w = startOfWeekUtc(ref);
      const k = w.toISOString().slice(0, 10);
      weekBuckets.set(k, { weekDate: w, inflow: 0, outflow: 0 });
    }
    for (const v of recentVouchers ?? []) {
      const dd = new Date(v.document_date);
      if (Number.isNaN(dd.getTime())) continue;
      const w = startOfWeekUtc(dd);
      const k = w.toISOString().slice(0, 10);
      const bucket = weekBuckets.get(k);
      if (!bucket) continue;
      const flow = flowOf(v);
      const amt = num(v.amount_local);
      if (flow === 'in') bucket.inflow += amt;
      else if (flow === 'out') bucket.outflow += amt;
    }
    const liquidityTotal = bankaTotal + kasaTotal;
    let running = liquidityTotal - Array.from(weekBuckets.values()).reduce((s, b) => s + b.inflow - b.outflow, 0);
    const cashflowWeeks = Array.from(weekBuckets.values()).map((b) => {
      running = running + b.inflow - b.outflow;
      return { week: weekLabel(b.weekDate), inflow: b.inflow, outflow: b.outflow, balanceAfter: running };
    });
    const thisWeekExpectedIncome = cashflowWeeks[cashflowWeeks.length - 1]?.inflow ?? 0;

    /* --- Liquidity donut segments (banka satırları + tek kasa) --- */
    const accounts: BankAccountRow[] = bankAccounts ?? [];
    const journals: CashJournalRow[] = cashJournals ?? [];
    const segmentsRaw: { color: string; label: string; value: number }[] = [];
    accounts.forEach((acc, i) => {
      const v = bankBalanceMap.get(acc.id) ?? 0;
      if (v === 0) return;
      const label = acc.bank_name ? `${acc.bank_name} · ${acc.name}` : acc.name;
      segmentsRaw.push({ color: DONUT_COLORS[i % DONUT_COLORS.length], label, value: v });
    });
    const kasaTotalSegment = journals.reduce((s, j) => s + (cashBalanceMap.get(j.id) ?? 0), 0);
    if (kasaTotalSegment > 0) {
      segmentsRaw.push({ color: '#94a3b8', label: 'Kasa toplam', value: kasaTotalSegment });
    }
    /* Sadece pozitif değerleri göster, büyükten küçüğe sırala */
    const bankSegments = segmentsRaw.filter((s) => s.value > 0).sort((a, b) => b.value - a.value);

    setSnap({
      loading: false,
      alacak,
      alacakPartnerCount,
      bankaTotal,
      bankaCount: accounts.length,
      kasaTotal,
      vadesiYaklasan,
      vadesiYaklasanCount: upcomingChecks.filter((u) => u.days >= 0 && u.days <= 7).length,
      overdueCount,
      upcomingChecks: upcomingChecks.slice(0, 5),
      recentVouchers: recent,
      cashflowWeeks,
      bankSegments,
      liquidityTotal,
      thisWeekExpectedIncome,
      checkSummary,
    });
  }, []);

  useEffect(() => {
    void loadAll();
  }, [loadAll]);

  async function handleRefresh() {
    setRefreshing(true);
    try { await loadAll(); } finally { setRefreshing(false); }
  }

  const firstName = useMemo(() => {
    const trimmed = user?.full_name?.trim() || '';
    if (!trimmed) return null;
    return trimmed.split(/\s+/)[0];
  }, [user?.full_name]);

  const dateLabel = useMemo(() => {
    const base = fmtDateLong(new Date());
    return tenantSummary?.name ? `${base} · ${tenantSummary.name}` : base;
  }, [tenantSummary?.name]);

  const greeting = getGreeting();
  const totalAttention = snap.vadesiYaklasanCount + snap.overdueCount;

  const kpis: KpiDef[] = [
    {
      key: 'b',
      label: 'Alacaklar',
      value: fmtMoney(snap.alacak),
      trend: snap.alacakPartnerCount > 0 ? `${snap.alacakPartnerCount} cari` : '—',
      trendTone: 'neutral',
      Icon: Users,
      iconBg: 'rgba(0,168,232,.12)',
      iconFg: 'var(--primary)',
      sub: snap.alacakPartnerCount > 0 ? `${snap.alacakPartnerCount} cari pozitif bakiyeli` : 'Pozitif bakiye yok',
      href: '/dashboard/cari',
    },
    {
      key: 'g',
      label: 'Banka Toplam',
      value: fmtMoneySigned(snap.bankaTotal),
      trend: snap.bankaCount > 0 ? `${snap.bankaCount} hesap` : '—',
      trendTone: 'neutral',
      Icon: Building2,
      iconBg: 'rgba(52,211,153,.14)',
      iconFg: '#15803d',
      sub: `Kasa: ${fmtMoneyShort(snap.kasaTotal)} · Likidite ${fmtMoneyShort(snap.liquidityTotal)}`,
      href: '/dashboard/finance-management',
    },
    {
      key: 'o',
      label: 'Vadesi Yaklaşan',
      value: fmtMoney(snap.vadesiYaklasan),
      trend: snap.overdueCount > 0 ? `${snap.overdueCount} gecikmiş` : '7 gün',
      trendTone: snap.overdueCount > 0 ? 'down' : 'neutral',
      Icon: Clock,
      iconBg: 'rgba(251,191,36,.16)',
      iconFg: '#a16207',
      sub: `${snap.vadesiYaklasanCount} fiş · vade ≤ 7 gün`,
      href: '/dashboard/finance-management',
    },
    (() => {
      const k = snap.checkSummary?.karsiliksiz;
      return {
        key: 'r' as const,
        label: 'Karşılıksız Çek',
        value: k ? fmtMoney(num(k.total)) : fmtMoney(0),
        trend: k && k.count > 0 ? `${k.count} takipte` : 'temiz',
        trendTone: (k && k.count > 0 ? 'down' : 'neutral') as 'up' | 'down' | 'neutral',
        Icon: Bell,
        iconBg: 'rgba(252,165,165,.20)',
        iconFg: '#b91c1c',
        sub: k && k.count > 0 ? 'Hukuki süreç başlatılabilir' : 'Karşılıksız çek yok',
        href: '/dashboard/cek/liste?status=karsiliksiz',
      };
    })(),
  ];

  return (
    <div className="page-enter flex flex-col gap-3.5 pb-7">
      <style dangerouslySetInnerHTML={{ __html: HERO_CSS }} />

      {/* HERO */}
      <div className="dash-hero">
        <div className="relative z-[1] flex flex-wrap items-center gap-6">
          <div className="min-w-0 flex-1">
            <span className="dash-pill"><span className="pip" />Sistem aktif · {dateLabel}</span>
            <h1 className="dash-h-title">
              {greeting}{firstName ? `, ${firstName}` : ''} <span className="wave" aria-hidden>👋</span>{' '}
              {totalAttention > 0 ? (
                <>bugün <span className="accent">{totalAttention} işlem</span> dikkatinizi bekliyor.</>
              ) : (
                <>bugün <span className="accent">acil işlem</span> yok.</>
              )}
            </h1>
            <p className="m-0 text-[14px] leading-[1.55] text-white/[0.78]">
              {snap.vadesiYaklasanCount} fiş vadesi yaklaşıyor · {snap.overdueCount} fiş vadesi geçmiş · Bu hafta tahsilat{' '}
              <span className="font-mono font-semibold tabular-nums text-[#cce0ff]">{fmtMoney(snap.thisWeekExpectedIncome)}</span>
            </p>
          </div>
          <div className="flex shrink-0 gap-2">
            <button type="button" className="dash-h-btn" onClick={() => undefined} title="Rapor indirme yakında" disabled>
              <Download size={14} /> Rapor İndir
            </button>
            <Link href="/dashboard/finance-management/fis-giris" className="dash-h-btn solid">
              <Plus size={14} /> Yeni Fiş
            </Link>
            <button
              type="button"
              onClick={() => void handleRefresh()}
              disabled={refreshing || snap.loading}
              className="dash-h-btn"
              aria-label="Yenile"
              title="Yenile"
            >
              <RefreshCw size={14} className={refreshing || snap.loading ? 'animate-spin' : ''} />
            </button>
          </div>
        </div>
      </div>

      {/* KPI ROW */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 xl:grid-cols-4">
        {kpis.map((k) => <KpiCard key={k.key} def={k} loading={snap.loading} />)}
      </div>

      {/* ROW 2: Chart + Upcoming */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[1.6fr_1fr]">
        <CashflowChart weeks={snap.cashflowWeeks} liquidity={snap.liquidityTotal} />
        <UpcomingList items={snap.upcomingChecks} loading={snap.loading} />
      </div>

      {/* ROW 3: Favori uygulamalar + Liquidity */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-[1.6fr_1fr]">
        <FavoriteApps />
        <LiquidityDonut segments={snap.bankSegments} total={snap.liquidityTotal} />
      </div>

      {/* ROW 4: Recent activity */}
      <RecentActivity items={snap.recentVouchers} loading={snap.loading} />
    </div>
  );
}
