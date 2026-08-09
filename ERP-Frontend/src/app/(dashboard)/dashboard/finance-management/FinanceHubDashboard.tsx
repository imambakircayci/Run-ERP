'use client';

/**
 * Finans Yönetimi Hub — HTML mock görsel diliyle özet pano.
 *
 *   - Page banner (eyebrow + başlık + inline stats: kasa adedi / banka adedi / TL karşılığı)
 *   - 4 KPI (Toplam Likidite TL / TL Bakiye / USD Bakiye / EUR Bakiye)
 *   - "Modüller" — büyük tıklanabilir modül kartları (Kasa listesi, Banka listesi, Çek yönetimi, Virman, Yeni fiş kısayolları, Tanımlar)
 *   - İpuçları kartı
 *
 * Backend:
 *   - GET /api/v1/accounting/cash-journals
 *   - GET /api/v1/accounting/cash-journals/voucher-balance-summary
 *   - GET /api/v1/accounting/bank-accounts
 *   - GET /api/v1/accounting/bank-accounts/voucher-balance-summary
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowLeftRight,
  ArrowRight,
  CreditCard,
  FileText,
  Landmark,
  LayoutDashboard,
  Plus,
  RotateCw,
  Settings2,
  Sparkles,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  getBankAccountVoucherBalanceSummary,
  getCashJournalVoucherBalanceSummary,
  listBankAccounts,
  listCashJournals,
} from '@/features/finance/services/accountingSetupApi';
import { getGeneralExchangeRatesByDate } from '@/features/sales/services/salesApi';
import type { ExchangeRateDatePayload } from '@/types';

/* ------------------------- helpers ------------------------- */

function fmtMoney(value: number, currency: string = 'TRY'): string {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value);
  } catch {
    return `${value.toFixed(2)} ${currency}`;
  }
}

/** `GET /exchange-rates` yanıtından birim başına TL kuru haritası. */
function buildRateMap(payload: ExchangeRateDatePayload | null): Record<string, number> {
  const map: Record<string, number> = { TRY: 1 };
  for (const row of payload?.rates ?? []) {
    const unit = Number(row.unit) > 0 ? Number(row.unit) : 1;
    const value = Number.parseFloat(row.value);
    if (!Number.isFinite(value) || value <= 0) continue;
    map[row.currency_code.toUpperCase()] = value / unit;
  }
  return map;
}

/* =========================== PAGE =========================== */

export default function FinanceHubDashboard() {
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [cashCount, setCashCount] = useState(0);
  const [bankCount, setBankCount] = useState(0);
  const [balances, setBalances] = useState<Record<string, number>>({}); // currency totals (TRY/USD/EUR) from kasa+banka
  /** Birim başına TL kuru; kur servisi boşsa yalnızca TRY bulunur. */
  const [rates, setRates] = useState<Record<string, number>>({ TRY: 1 });

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [cjs, bas, cBal, bBal, fx] = await Promise.all([
        listCashJournals().catch(() => []),
        listBankAccounts().catch(() => []),
        getCashJournalVoucherBalanceSummary().catch(() => []),
        getBankAccountVoucherBalanceSummary().catch(() => []),
        getGeneralExchangeRatesByDate({ date: new Date().toISOString().slice(0, 10) }).catch(
          () => null,
        ),
      ]);
      setRates(buildRateMap(fx));
      const activeCash = cjs.filter((c) => c.is_active);
      const activeBank = bas.filter((b) => b.is_active);
      setCashCount(activeCash.length);
      setBankCount(activeBank.length);

      const cMap: Record<string, number> = {};
      for (const b of cBal) cMap[b.cash_journal_id] = Number.parseFloat(b.bakiye) || 0;
      const bMap: Record<string, number> = {};
      for (const b of bBal) bMap[b.bank_account_id] = Number.parseFloat(b.bakiye) || 0;

      const sums: Record<string, number> = { TRY: 0, USD: 0, EUR: 0 };
      for (const c of activeCash) {
        const cur = c.currency_code.toUpperCase();
        sums[cur] = (sums[cur] ?? 0) + (cMap[c.id] ?? 0);
      }
      for (const b of activeBank) {
        const cur = (b.currency_code ?? 'TRY').toUpperCase();
        sums[cur] = (sums[cur] ?? 0) + (bMap[b.id] ?? 0);
      }
      setBalances(sums);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Finans verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  /** Kuru bilinmeyen para birimleri toplama katılmaz; `missing` ile bildirilir. */
  const { tlEq, missingRates } = useMemo(() => {
    let sum = 0;
    const missing: string[] = [];
    for (const [cur, val] of Object.entries(balances)) {
      const rate = rates[cur];
      if (rate == null) {
        if (val !== 0) missing.push(cur);
        continue;
      }
      sum += val * rate;
    }
    return { tlEq: sum, missingRates: missing };
  }, [balances, rates]);

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      {/* ============ Page banner ============ */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="inline-flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              <LayoutDashboard className="h-3.5 w-3.5" aria-hidden /> Finans işlemleri
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <Landmark className="h-7 w-7 opacity-80" /> Finans yönetimi
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Kasa defterleri, banka hesapları, virmanlar ve fiş girişlerini tek panelden yönetin. Aşağıdaki KPI'lar
              güncel bakiyeleri özetler.
            </p>
            <div className="mt-3 grid max-w-2xl grid-cols-3 gap-5">
              <Stat label="Toplam (TL karşılığı)" value={loading ? '…' : fmtMoney(tlEq)} mono />
              <Stat label="Kasa defteri" value={loading ? '…' : String(cashCount)} mono />
              <Stat label="Banka hesabı" value={loading ? '…' : String(bankCount)} mono />
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <RotateCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
            </button>
            <Link
              href="/dashboard/finance-management/virman"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] shadow-[0_8px_22px_rgba(0,0,0,0.18)] transition hover:-translate-y-px"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" /> Hızlı Virman
            </Link>
          </div>
        </div>
      </div>

      {/* ============ KPI cards ============ */}
      <section className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
        <KpiCard
          tone="accent"
          label="Toplam Likidite (TL)"
          value={loading ? '…' : fmtMoney(tlEq, 'TRY')}
          sub={
            missingRates.length > 0
              ? `Kasa + Banka · kur yok: ${missingRates.join(', ')}`
              : 'Kasa + Banka, güncel kur'
          }
        />
        <KpiCard
          tone="success"
          label="TL Bakiye"
          value={loading ? '…' : fmtMoney(balances.TRY ?? 0, 'TRY')}
          sub="Tüm TL hesaplar"
        />
        <KpiCard
          tone="info"
          label="USD Bakiye"
          value={loading ? '…' : fmtMoney(balances.USD ?? 0, 'USD')}
          sub="Tüm USD hesaplar"
        />
        <KpiCard
          tone="warning"
          label="EUR Bakiye"
          value={loading ? '…' : fmtMoney(balances.EUR ?? 0, 'EUR')}
          sub="Tüm EUR hesaplar"
        />
      </section>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* ============ Modules grid ============ */}
      <section className="space-y-2.5">
        <div className="flex items-end justify-between">
          <div>
            <h2 className="text-[15px] font-semibold text-[color:var(--ink)]">Modüller</h2>
            <p className="mt-0.5 text-[12.5px] text-[color:var(--ink-3)]">
              Finans yönetimi alt ekranlarına hızlı erişim.
            </p>
          </div>
        </div>

        <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
          <ModuleCard
            href="/dashboard/finance-management/kasa"
            icon={<Wallet className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#10b981,#059669)"
            title="Kasa listesi"
            desc="Tüm kasa defterlerinin kart görünümü ve güncel bakiyeleri."
          />
          <ModuleCard
            href="/dashboard/finance-management/kasa/defter"
            icon={<FileText className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#16a34a,#15803d)"
            title="Kasa defteri"
            desc="Seçili defter için gün akışı, tahsilat/ödeme/virman fiş listesi."
          />
          <ModuleCard
            href="/dashboard/finance-management/kasa/fis-giris"
            icon={<Plus className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#22c55e,#16a34a)"
            title="Yeni Kasa Fişi"
            desc="4 tipli (Tahsilat/Ödeme/Virman/Masraf) tek sayfa fiş giriş ekranı."
            highlight
          />
          <ModuleCard
            href="/dashboard/finance-management/banka"
            icon={<Landmark className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#0066cc,#00a8e8)"
            title="Banka listesi"
            desc="Banka hesaplarınız kart grid, hareketler için tıklayın."
          />
          <ModuleCard
            href="/dashboard/finance-management/banka/defter"
            icon={<FileText className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#2563eb,#1d4ed8)"
            title="Banka defteri"
            desc="Seçili hesabın tahsilat/ödeme/virman/masraf fişleri."
          />
          <ModuleCard
            href="/dashboard/finance-management/banka/fis-giris"
            icon={<Plus className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#3b82f6,#2563eb)"
            title="Yeni Banka Fişi"
            desc="Ödeme yöntemli (havale/EFT/kart/çek) 4 tipli fiş giriş ekranı."
            highlight
          />
          <ModuleCard
            href="/dashboard/finance-management/virman"
            icon={<ArrowLeftRight className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#7c3aed,#5b21b6)"
            title="Virman"
            desc="Kasa↔banka, kasa↔kasa, banka↔banka transfer fişi."
          />
          <ModuleCard
            href="/dashboard/finance-management/nakit-akis"
            icon={<TrendingUp className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#0ea5e9,#0284c7)"
            title="Nakit akış"
            desc="8 haftalık tahsilat/ödeme projeksiyonu, likidite dağılımı ve vade çekleri."
          />
          <ModuleCard
            href="/dashboard/finance-management/pos"
            icon={<CreditCard className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#8b5cf6,#6d28d9)"
            title="POS listesi"
            desc="POS terminalleri, komisyon ayarları ve mutabakat banka eşleştirmeleri."
          />
          <ModuleCard
            href="/dashboard/finance-management/pos/fis-giris"
            icon={<Plus className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#a855f7,#7c3aed)"
            title="Yeni POS Fişi"
            desc="POS tahsilatı: brüt tutar girersin, komisyon otomatik düşülür, net bankaya yatar."
            highlight
          />
          <ModuleCard
            href="/dashboard/cek/liste"
            icon={<FileText className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#f59e0b,#d97706)"
            title="Çek yönetimi"
            desc="Alınan/verilen çekler, portföy, ibrazda, tahsil ve karşılıksız."
          />
          <ModuleCard
            href="/dashboard/finance-management/kasa/tanimlar"
            icon={<Settings2 className="h-5 w-5" />}
            gradient="linear-gradient(135deg,#64748b,#475569)"
            title="Tanımlar"
            desc="Kasa ve banka tanımlarını yönetin (yeni defter/hesap oluşturma)."
          />
        </div>
      </section>

      {/* ============ Tips ============ */}
      <div className="surface-panel relative overflow-hidden rounded-[14px] border-amber-200/50 px-5 py-4 ring-1 ring-amber-100/80">
        <div className="flex items-start gap-3">
          <div className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-amber-100/80 text-amber-800">
            <Sparkles className="h-5 w-5" aria-hidden />
          </div>
          <div className="min-w-0">
            <div className="text-[13.5px] font-semibold text-[color:var(--ink)]">İpuçları</div>
            <ul className="mt-2.5 grid gap-2.5 text-[12.5px] leading-relaxed text-[color:var(--ink-3)] sm:grid-cols-2 sm:gap-x-8">
              {[
                'Fişler onaylandığında belge numarası otomatik atanır; defter kayıtlarına anında işlenir.',
                'Kasa/Banka listesinden bir kartı tıklayın, ilgili defter ekranı seçili olarak açılır.',
                'Yeni defter/hesap oluşturma "Tanımlar" alt menülerinden yapılır.',
                'Cari fiş girişi Cari yönetimi modülünden yönetilir.',
              ].map((t, i) => (
                <li key={t} className="flex gap-2">
                  <span className="mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-amber-100/90 text-[10px] font-bold text-amber-900">
                    {i + 1}
                  </span>
                  <span>{t}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      </div>
    </div>
  );
}

/* ============================ Sub-components ============================ */

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/55">{label}</div>
      <div
        className={`mt-0.5 text-[15px] font-semibold text-white ${mono ? 'font-mono tabular-nums' : ''}`}
      >
        {value}
      </div>
    </div>
  );
}

function KpiCard({
  tone,
  label,
  value,
  sub,
}: {
  tone: 'accent' | 'success' | 'info' | 'warning';
  label: string;
  value: string;
  sub: string;
}) {
  const stripe = {
    accent: 'linear-gradient(180deg,#60a5fa,#2563eb)',
    success: 'linear-gradient(180deg,#34d399,#16a34a)',
    info: 'linear-gradient(180deg,#7dd3fc,#0284c7)',
    warning: 'linear-gradient(180deg,#fbbf24,#d97706)',
  }[tone];
  return (
    <div className="surface-panel metric-card relative overflow-hidden rounded-[14px] p-4 pl-5">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: stripe }} />
      <p className="pl-1 text-[10.5px] font-semibold uppercase tracking-[0.16em] text-[color:var(--ink-3)]">
        {label}
      </p>
      <p className="pl-1 mt-1.5 font-mono text-[20px] font-semibold tabular-nums leading-tight text-[color:var(--ink)]">
        {value}
      </p>
      <p className="pl-1 mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">{sub}</p>
    </div>
  );
}

function ModuleCard({
  href,
  icon,
  gradient,
  title,
  desc,
  highlight,
}: {
  href: string;
  icon: React.ReactNode;
  gradient: string;
  title: string;
  desc: string;
  highlight?: boolean;
}) {
  return (
    <Link
      href={href}
      className={`surface-panel group relative overflow-hidden rounded-[14px] border px-5 py-4 transition hover:-translate-y-0.5 hover:shadow-[0_10px_24px_rgba(15,45,98,0.10)] ${
        highlight
          ? 'border-[color:var(--primary)]/30 ring-1 ring-[color:var(--primary)]/15'
          : 'border-[color:var(--border-soft)]'
      }`}
    >
      <div className="flex items-center gap-3">
        <div
          aria-hidden
          className="grid h-[42px] w-[42px] shrink-0 place-items-center rounded-[10px] text-white shadow-[0_6px_14px_rgba(15,45,98,0.18)]"
          style={{ background: gradient }}
        >
          {icon}
        </div>
        <div className="min-w-0 flex-1">
          <div className="text-[13.5px] font-semibold text-[color:var(--ink)]">{title}</div>
        </div>
        <ArrowRight className="h-4 w-4 text-[color:var(--ink-4)] transition group-hover:translate-x-0.5 group-hover:text-[color:var(--primary)]" />
      </div>
      <p className="mt-2 text-[12px] leading-[1.5] text-[color:var(--ink-3)]">{desc}</p>
    </Link>
  );
}
