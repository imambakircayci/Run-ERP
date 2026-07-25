'use client';

/**
 * Nakit Akış — Claude Design mockup'ından (NakitAkisScreen) uyarlanmıştır.
 *
 * Yapı:
 *   - Page banner (bugünkü likidite / en düşük nokta / ufuk sonu + Excel/Tahsilat Ekle
 *     placeholder butonları + Yenile)
 *   - Hesap bazında nakit kartları (TL banka + kasa hesapları, bakiye + likidite %)
 *   - 4 KPI (giriş / çıkış / net / eşik altı hafta) + senaryo seçici (İyi/Baz/Kötü)
 *   - Diverging bar+line grafik (ForwardCashChart): giriş/çıkış barları + likidite
 *     çizgisi + güvenli eşik + BUGÜN ayırıcı
 *   - Eşik altı uyarı banner'ı (varsa)
 *   - Kategori kırılım kartları (Nakit girişleri / çıkışları)
 *   - Haftalık detay tablosu (8/12 hafta ufuk seçici)
 *
 * Backend:
 *   - GET /api/v1/accounting/bank-accounts (+ voucher-balance-summary)
 *   - GET /api/v1/accounting/cash-journals (+ voucher-balance-summary)
 *   - GET /api/v1/checks?status=portfoy / ibrazda
 *   - GET /api/v1/voucher-entries (geçmiş 3 hafta gerçekleşen banka/kasa hareketi)
 *   - GET /api/v1/partners/voucher-aging-lines (vade bazlı müşteri alacağı / tedarikçi
 *     borcu — gelecek haftalara vade tarihine göre dağıtılır)
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Download,
  Landmark,
  PlusCircle,
  RotateCw,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import {
  getBankAccountVoucherBalanceSummary,
  getCashJournalVoucherBalanceSummary,
  listBankAccounts,
  listCashJournals,
  type BankAccountRow,
  type CashJournalRow,
} from '@/features/finance/services/accountingSetupApi';
import { listChecks, type CheckRow } from '@/features/cek/services/checkApi';
import { listVoucherEntries, type VoucherEntryResponse } from '@/features/finance/services/voucherEntryApi';
import { getAllPartnerVoucherAgingLines, type PartnerAgingLine } from '@/features/partners/services/partnerApi';

/* ------------------------- helpers ------------------------- */

function fmtMoney(value: number, currency: string = 'TRY'): string {
  try {
    return new Intl.NumberFormat('tr-TR', {
      style: 'currency',
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `${value.toFixed(0)} ${currency}`;
  }
}

function fmtMoneyShort(v: number): string {
  const sign = v < 0 ? '-' : '';
  const abs = Math.abs(v);
  if (abs >= 1_000_000) return `${sign}${(abs / 1_000_000).toFixed(1)}M`;
  if (abs >= 1_000) return `${sign}${(abs / 1_000).toFixed(0)}k`;
  return `${sign}${abs.toFixed(0)}`;
}

function addWeeks(d: Date, n: number): Date {
  const out = new Date(d);
  out.setDate(out.getDate() + n * 7);
  return out;
}

const PAST = 3; // geçmiş gerçekleşen hafta sayısı
type Scenario = 'iyimser' | 'baz' | 'kotumser';
type Horizon = 8 | 12;

type WeekRow = {
  idx: number;
  label: string;
  kind: 'actual' | 'forecast';
  bankaIn: number;
  kasaIn: number;
  cekIn: number;
  alacakIn: number;
  bankaOut: number;
  kasaOut: number;
  cekOut: number;
  borcOut: number;
  inflow: number;
  outflow: number;
  net: number;
  open: number;
  close: number;
};

type TryAccount = { id: string; name: string; label: string; balance: number; kind: 'banka' | 'kasa' };

type CatItem = { label: string; val: number; color: string };

/* =========================== PAGE =========================== */

export default function NakitAkisPage() {
  const [banks, setBanks] = useState<BankAccountRow[]>([]);
  const [cashes, setCashes] = useState<CashJournalRow[]>([]);
  const [bankBal, setBankBal] = useState<Record<string, number>>({});
  const [cashBal, setCashBal] = useState<Record<string, number>>({});
  const [checks, setChecks] = useState<CheckRow[]>([]);
  const [vouchers, setVouchers] = useState<VoucherEntryResponse[]>([]);
  const [agingLines, setAgingLines] = useState<PartnerAgingLine[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const [scenario, setScenario] = useState<Scenario>('baz');
  const [horizon, setHorizon] = useState<Horizon>(8);

  const TODAY = useMemo(() => {
    const d = new Date();
    d.setHours(0, 0, 0, 0);
    return d;
  }, []);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const pastStart = addWeeks(TODAY, -PAST);
      const [bas, cjs, bBal, cBal, portfoy, ibrazda, vEnt, aging] = await Promise.all([
        listBankAccounts().catch(() => []),
        listCashJournals().catch(() => []),
        getBankAccountVoucherBalanceSummary().catch(() => []),
        getCashJournalVoucherBalanceSummary().catch(() => []),
        listChecks({ status: 'portfoy' }).catch(() => []),
        listChecks({ status: 'ibrazda' }).catch(() => []),
        listVoucherEntries({
          document_date_from: pastStart.toISOString().slice(0, 10),
          status: 'APPROVED',
          limit: 1000,
        }).catch(() => []),
        getAllPartnerVoucherAgingLines().catch(() => []),
      ]);
      setBanks(bas.filter((b) => b.is_active));
      setCashes(cjs.filter((c) => c.is_active));
      const bMap: Record<string, number> = {};
      for (const r of bBal) bMap[r.bank_account_id] = Number.parseFloat(r.bakiye) || 0;
      const cMap: Record<string, number> = {};
      for (const r of cBal) cMap[r.cash_journal_id] = Number.parseFloat(r.bakiye) || 0;
      setBankBal(bMap);
      setCashBal(cMap);
      setChecks([...portfoy, ...ibrazda]);
      // Sadece banka/kasa kanallı fişler (cari fişleri nakit akışına dahil etme).
      setVouchers(vEnt.filter((v) => v.bank_account_id || v.cash_journal_id));
      setAgingLines(aging);
    } catch (e: unknown) {
      setErr(e instanceof Error ? e.message : 'Nakit akış verileri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [TODAY]);

  useEffect(() => {
    void load();
  }, [load]);

  /* ------------ hesap bazında likidite ------------ */

  const tryAccounts = useMemo<TryAccount[]>(() => {
    const list: TryAccount[] = [];
    for (const b of banks) {
      if ((b.currency_code ?? 'TRY').toUpperCase() !== 'TRY') continue;
      list.push({
        id: b.id,
        name: b.name,
        label: [b.bank_name, b.account_number].filter(Boolean).join(' · ') || 'Banka hesabı',
        balance: bankBal[b.id] ?? 0,
        kind: 'banka',
      });
    }
    for (const c of cashes) {
      if (c.currency_code.toUpperCase() !== 'TRY') continue;
      list.push({
        id: c.id,
        name: c.name,
        label: c.journal_number ? `Kasa no ${c.journal_number}` : 'Kasa',
        balance: cashBal[c.id] ?? 0,
        kind: 'kasa',
      });
    }
    return list.sort((a, b) => b.balance - a.balance);
  }, [banks, cashes, bankBal, cashBal]);

  const liquidity0 = useMemo(() => tryAccounts.reduce((s, a) => s + a.balance, 0), [tryAccounts]);

  /* ------------ senaryo faktörleri ------------ */
  const inFactor = scenario === 'iyimser' ? 1.1 : scenario === 'kotumser' ? 0.8 : 1;
  const outFactor = scenario === 'kotumser' ? 1.05 : 1;

  /* ------------ haftalık projeksiyon ------------ */

  const weeks = useMemo<WeekRow[]>(() => {
    const N = horizon;
    const wkIndex = (ds: string) => Math.floor((new Date(ds).getTime() - TODAY.getTime()) / (7 * 86_400_000));
    const wkLabel = (i: number) =>
      new Date(TODAY.getTime() + i * 7 * 86_400_000).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short' });

    type Bucket = {
      bankaIn: number;
      kasaIn: number;
      cekIn: number;
      alacakIn: number;
      bankaOut: number;
      kasaOut: number;
      cekOut: number;
      borcOut: number;
    };
    const make = (): Bucket => ({
      bankaIn: 0,
      kasaIn: 0,
      cekIn: 0,
      alacakIn: 0,
      bankaOut: 0,
      kasaOut: 0,
      cekOut: 0,
      borcOut: 0,
    });
    const map: Record<number, Bucket> = {};
    for (let i = -PAST; i < N; i++) map[i] = make();

    // 1) GEÇMİŞ — gerçek banka/kasa fiş hareketleri.
    for (const v of vouchers) {
      const i = wkIndex(v.document_date);
      if (i < -PAST || i >= 0) continue;
      const amt = Number.parseFloat(v.amount_local) || 0;
      const bucket = map[i];
      if (v.cash_journal_id) {
        if (v.dc_indicator === 'B') bucket.kasaIn += amt;
        else if (v.dc_indicator === 'A') bucket.kasaOut += amt;
      } else {
        if (v.dc_indicator === 'B') bucket.bankaIn += amt;
        else if (v.dc_indicator === 'A') bucket.bankaOut += amt;
      }
    }

    // 2) GELECEK — çekler gerçek vade tarihlerine göre; vadesi geçmiş çekler hafta 0'a düşer.
    for (const c of checks) {
      const raw = wkIndex(c.due_date);
      const i = Math.max(0, raw);
      if (i >= N) continue;
      const amt = Number.parseFloat(c.amount) || 0;
      if (c.type === 'alinan') map[i].cekIn += amt;
      else map[i].cekOut += amt;
    }

    // 3) GELECEK — cari hareketler (vade bazlı; vadesi geçmiş hafta 0'a düşer).
    //    net = borç - alacak; net>0 → müşteri alacağı (tahsilat), net<0 → tedarikçi borcu (ödeme).
    for (const ln of agingLines) {
      if (ln.currency_code.toUpperCase() !== 'TRY') continue;
      const due = ln.due_date?.trim() || ln.document_date;
      const raw = wkIndex(due);
      const i = Math.max(0, raw);
      if (i >= N) continue;
      const net = (Number.parseFloat(ln.borc_local) || 0) - (Number.parseFloat(ln.alacak_local) || 0);
      if (net > 0) map[i].alacakIn += net * inFactor;
      else if (net < 0) map[i].borcOut += Math.abs(net) * outFactor;
    }

    const idxs: number[] = [];
    for (let i = -PAST; i < N; i++) idxs.push(i);
    const rows: WeekRow[] = idxs.map((i) => {
      const w = map[i];
      const inflow = Math.round(w.bankaIn + w.kasaIn + w.cekIn + w.alacakIn);
      const outflow = Math.round(w.bankaOut + w.kasaOut + w.cekOut + w.borcOut);
      return {
        idx: i,
        label: wkLabel(i),
        kind: i < 0 ? 'actual' : 'forecast',
        bankaIn: Math.round(w.bankaIn),
        kasaIn: Math.round(w.kasaIn),
        cekIn: Math.round(w.cekIn),
        alacakIn: Math.round(w.alacakIn),
        bankaOut: Math.round(w.bankaOut),
        kasaOut: Math.round(w.kasaOut),
        cekOut: Math.round(w.cekOut),
        borcOut: Math.round(w.borcOut),
        inflow,
        outflow,
        net: inflow - outflow,
        open: 0,
        close: 0,
      };
    });

    // Açılış: BUGÜN'de (idx 0) açılış = liquidity0 olacak şekilde geriye doğru hesapla.
    let openAtStart = liquidity0;
    for (const r of rows) if (r.idx < 0) openAtStart -= r.net;
    let running = openAtStart;
    for (const r of rows) {
      r.open = running;
      running = r.open + r.net;
      r.close = running;
    }
    return rows;
  }, [vouchers, checks, agingLines, horizon, inFactor, outFactor, liquidity0, TODAY]);

  const actualWeeks = useMemo(() => weeks.filter((w) => w.kind === 'actual'), [weeks]);
  const futureWeeks = useMemo(() => weeks.filter((w) => w.kind === 'forecast'), [weeks]);

  const totIn = useMemo(() => futureWeeks.reduce((s, w) => s + w.inflow, 0), [futureWeeks]);
  const totOut = useMemo(() => futureWeeks.reduce((s, w) => s + w.outflow, 0), [futureWeeks]);
  const net = totIn - totOut;

  const minPoint = useMemo<WeekRow | undefined>(() => {
    if (futureWeeks.length === 0) return undefined;
    return futureWeeks.reduce((m, w) => (w.close < m.close ? w : m), futureWeeks[0]);
  }, [futureWeeks]);

  const THRESHOLD = useMemo(() => {
    const avgPastOutflow = actualWeeks.length
      ? actualWeeks.reduce((s, w) => s + w.outflow, 0) / actualWeeks.length
      : 0;
    return avgPastOutflow > 0 ? avgPastOutflow * 2 : liquidity0 * 0.25;
  }, [actualWeeks, liquidity0]);

  const breachWeeks = useMemo(
    () => futureWeeks.filter((w) => w.close < THRESHOLD).length,
    [futureWeeks, THRESHOLD],
  );

  const inCats = useMemo<CatItem[]>(
    () => [
      { label: 'Banka tahsilatı (gerçekleşen)', val: actualWeeks.reduce((s, w) => s + w.bankaIn, 0), color: '#0066cc' },
      { label: 'Kasa tahsilatı (gerçekleşen)', val: actualWeeks.reduce((s, w) => s + w.kasaIn, 0), color: '#0891b2' },
      { label: 'Müşteri alacak tahsilatı', val: futureWeeks.reduce((s, w) => s + w.alacakIn, 0), color: '#16a34a' },
      { label: 'Alınan çek tahsilatı', val: futureWeeks.reduce((s, w) => s + w.cekIn, 0), color: '#22c55e' },
    ],
    [actualWeeks, futureWeeks],
  );
  const outCats = useMemo<CatItem[]>(
    () => [
      { label: 'Banka ödemesi (gerçekleşen)', val: actualWeeks.reduce((s, w) => s + w.bankaOut, 0), color: '#7c3aed' },
      { label: 'Kasa ödemesi (gerçekleşen)', val: actualWeeks.reduce((s, w) => s + w.kasaOut, 0), color: '#a855f7' },
      { label: 'Tedarikçi ödemesi', val: futureWeeks.reduce((s, w) => s + w.borcOut, 0), color: '#dc2626' },
      { label: 'Verilen çek ödemesi', val: futureWeeks.reduce((s, w) => s + w.cekOut, 0), color: '#f97316' },
    ],
    [actualWeeks, futureWeeks],
  );
  const inCatsTotal = inCats.reduce((s, c) => s + c.val, 0);
  const outCatsTotal = outCats.reduce((s, c) => s + c.val, 0);

  /* ============================ UI ============================ */
  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      <Link
        href="/dashboard/finance-management"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Finans yönetimine dön
      </Link>

      {/* ============ Page banner ============ */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="min-w-0 space-y-2.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">
              Finans Yönetimi · Likidite Planlama
            </div>
            <h1 className="flex items-center gap-2.5 text-[28px] font-semibold leading-tight tracking-tight text-white">
              <TrendingUp className="h-7 w-7 opacity-80" /> Nakit akış projeksiyonu
            </h1>
            <p className="max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Çek vadeleri ve cari bakiyelerden türetilen ileriye dönük tahsilat/ödeme planı. Kategori kırılımı ve
              senaryo analizi ile likiditenizi proaktif yönetin.
            </p>
            <div className="mt-3 grid max-w-2xl grid-cols-3 gap-5">
              <Stat label="Bugünkü likidite" value={loading ? '…' : fmtMoney(liquidity0)} mono />
              <Stat label="En düşük nokta" value={loading ? '…' : fmtMoney(minPoint?.close ?? liquidity0)} mono />
              <Stat
                label={`${horizon} hafta sonu`}
                value={loading ? '…' : fmtMoney(weeks[weeks.length - 1]?.close ?? liquidity0)}
                mono
              />
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              disabled
              title="Excel dışa aktarım yakında"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
            <button
              type="button"
              disabled
              title="Tahsilat ekleme yakında"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur disabled:opacity-50"
            >
              <PlusCircle className="h-3.5 w-3.5" /> Tahsilat Ekle
            </button>
            <button
              type="button"
              onClick={() => void load()}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/22 bg-white/12 px-3.5 text-[13px] font-medium text-white/95 backdrop-blur transition hover:bg-white/18"
            >
              <RotateCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} /> Yenile
            </button>
          </div>
        </div>
      </div>

      {err ? (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {err}
        </div>
      ) : null}

      {/* ============ Hesap bazında nakit ============ */}
      <div className="surface-panel rounded-[14px] px-5 py-4">
        <div className="mb-3.5 flex items-baseline justify-between">
          <div>
            <div className="text-[14px] font-semibold text-[color:var(--ink)]">Hesap bazında nakit · bugün</div>
            <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">
              Banka ve kasa hesapları (TL) · likidite dağılımı
            </div>
          </div>
          <div className="font-mono text-[18px] font-bold text-[color:var(--primary-strong)]">
            {loading ? '…' : fmtMoney(liquidity0)}
          </div>
        </div>
        {loading ? (
          <div className="py-8 text-center text-[12.5px] text-[color:var(--ink-3)]">Yükleniyor…</div>
        ) : tryAccounts.length === 0 ? (
          <div className="py-8 text-center text-[12.5px] text-[color:var(--ink-3)]">TL hesap bulunamadı.</div>
        ) : (
          <div className="grid grid-cols-[repeat(auto-fit,minmax(180px,1fr))] gap-2.5">
            {tryAccounts.map((a) => {
              const pct = liquidity0 > 0 ? Math.round((a.balance / liquidity0) * 100) : 0;
              return (
                <div key={a.id} className="rounded-[11px] border border-[color:var(--border-soft)] bg-white px-3.5 py-3">
                  <div className="mb-2 flex items-center gap-2">
                    <span
                      aria-hidden
                      className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px]"
                      style={{
                        background: a.kind === 'banka' ? 'rgba(0,102,204,.10)' : 'rgba(217,119,6,.12)',
                        color: a.kind === 'banka' ? 'var(--primary)' : '#b45309',
                      }}
                    >
                      {a.kind === 'banka' ? <Landmark className="h-3.5 w-3.5" /> : <Wallet className="h-3.5 w-3.5" />}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[12.5px] font-semibold text-[color:var(--ink)]">{a.name}</div>
                      <div className="truncate text-[10.5px] text-[color:var(--ink-3)]">{a.label}</div>
                    </div>
                  </div>
                  <div className="font-mono text-[16px] font-bold text-[color:var(--ink)]">{fmtMoney(a.balance)}</div>
                  <div className="mt-1.5 h-[5px] overflow-hidden rounded-[3px] bg-[color:var(--neutral-soft,#f1f5f9)]">
                    <div
                      className="h-full rounded-[3px]"
                      style={{
                        width: `${Math.max(5, pct)}%`,
                        background:
                          a.kind === 'banka'
                            ? 'linear-gradient(90deg,#0066cc,#00a8e8)'
                            : 'linear-gradient(90deg,#d97706,#fbbf24)',
                      }}
                    />
                  </div>
                  <div className="mt-1 text-[10px] text-[color:var(--ink-4)]">likiditenin %{pct}</div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* ============ KPI + senaryo ============ */}
      <section className="grid grid-cols-[repeat(auto-fit,minmax(190px,1fr))] gap-3">
        <KpiCard
          tone="success"
          label={`${horizon} haftalık giriş`}
          value={loading ? '…' : fmtMoney(totIn)}
          sub="Müşteri tahsilatı + çek"
        />
        <KpiCard
          tone="danger"
          label={`${horizon} haftalık çıkış`}
          value={loading ? '…' : fmtMoney(totOut)}
          sub="Tedarikçi + verilen çek"
        />
        <KpiCard
          tone={net >= 0 ? 'info' : 'danger'}
          label="Net pozisyon"
          value={loading ? '…' : `${net >= 0 ? '+' : ''}${fmtMoney(net)}`}
          sub={net >= 0 ? 'Pozitif nakit üretimi' : 'Negatif — dikkat'}
        />
        <KpiCard
          tone={breachWeeks > 0 ? 'warning' : 'info'}
          label="Eşik altı hafta"
          value={loading ? '…' : `${breachWeeks} hafta`}
          sub={`Güvenli eşik ${fmtMoneyShort(THRESHOLD)}`}
        />
        <div className="surface-panel flex flex-col justify-center gap-2 rounded-[14px] px-4 py-3.5">
          <span className="text-[10.5px] font-semibold uppercase tracking-[0.05em] text-[color:var(--ink-3)]">
            Senaryo
          </span>
          <div className="flex gap-1 rounded-[9px] bg-[color:var(--neutral-soft,#f1f5f9)] p-[3px]">
            {(
              [
                ['iyimser', 'İyi'],
                ['baz', 'Baz'],
                ['kotumser', 'Kötü'],
              ] as const
            ).map(([k, l]) => (
              <button
                key={k}
                type="button"
                onClick={() => setScenario(k)}
                className={`rounded-[7px] px-2.5 py-1.5 text-[11.5px] font-semibold transition ${
                  scenario === k
                    ? 'bg-white text-[color:var(--primary)] shadow-[0_2px_5px_rgba(8,31,72,.10)]'
                    : 'text-[color:var(--ink-3)]'
                }`}
              >
                {l}
              </button>
            ))}
          </div>
        </div>
      </section>

      {/* ============ Ana grafik ============ */}
      <div className="surface-panel rounded-[14px] px-5 py-4">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-[14px] font-semibold text-[color:var(--ink)]">
              Nakit akışı · geçmiş {PAST} hafta + gelecek {horizon} hafta
            </div>
            <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">
              Solda gerçekleşen (banka/kasa), sağda tahmin · BUGÜN çizgisiyle ayrılır
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-3 text-[11.5px] text-[color:var(--ink-3)]">
            <LegendDot color="#16a34a" label="Giriş" />
            <LegendDot color="#dc2626" label="Çıkış" />
            <LegendLine color="#0066cc" label="Likidite" />
            <LegendLine color="#d97706" label="Güvenli eşik" dashed />
          </div>
        </div>
        <div className="mt-2">
          {loading ? (
            <div className="py-16 text-center text-[12.5px] text-[color:var(--ink-3)]">Yükleniyor…</div>
          ) : (
            <ForwardCashChart weeks={weeks} threshold={THRESHOLD} minPoint={minPoint} />
          )}
        </div>
      </div>

      {/* ============ Eşik altı uyarı ============ */}
      {!loading && breachWeeks > 0 && minPoint ? (
        <div className="flex flex-wrap items-center gap-3 rounded-[14px] border border-[rgba(217,119,6,0.25)] bg-[rgba(217,119,6,0.07)] px-4 py-3">
          <span aria-hidden className="grid h-[34px] w-[34px] shrink-0 place-items-center rounded-[9px] bg-[rgba(217,119,6,0.14)]">
            <AlertTriangle className="h-4 w-4" style={{ color: '#b45309' }} />
          </span>
          <div className="min-w-[240px] flex-1 text-[12.5px] text-[color:var(--ink-2)]">
            <b className="text-[color:var(--ink)]">{minPoint.label}</b> haftasında likidite{' '}
            <b className="font-mono" style={{ color: '#b45309' }}>
              {fmtMoney(minPoint.close)}
            </b>{' '}
            ile güvenli eşiğin altına iniyor. {breachWeeks} hafta riskli. Çek tahsilatlarını öne çekmeyi veya kredi
            limitini değerlendirin.
          </div>
          <Link
            href="/dashboard/cek/liste"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-[10px] border border-[rgba(217,119,6,0.35)] bg-white px-3 py-2 text-[12px] font-semibold text-[#b45309] hover:bg-amber-50"
          >
            Çekleri öne çek <ArrowRight className="h-3 w-3" />
          </Link>
        </div>
      ) : null}

      {/* ============ Kategori kırılımı ============ */}
      <div className="grid gap-3.5 lg:grid-cols-2">
        <CategoryCard title="Nakit girişleri" total={inCatsTotal} cats={inCats} tone="g" loading={loading} />
        <CategoryCard title="Nakit çıkışları" total={outCatsTotal} cats={outCats} tone="r" loading={loading} />
      </div>

      {/* ============ Haftalık detay ============ */}
      <div className="surface-panel overflow-hidden rounded-[14px]">
        <div className="flex flex-wrap items-center gap-3 border-b border-[color:var(--border-soft)] bg-[rgba(248,251,255,.55)] px-4.5 py-3.5">
          <div className="flex-1">
            <div className="text-[14px] font-semibold text-[color:var(--ink)]">Haftalık detay</div>
            <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">
              Açılış → giriş → çıkış → kapanış · eşik altı haftalar vurgulu
            </div>
          </div>
          <div className="flex gap-1 rounded-[9px] bg-[color:var(--neutral-soft,#f1f5f9)] p-[3px]">
            {([8, 12] as const).map((h) => (
              <button
                key={h}
                type="button"
                onClick={() => setHorizon(h)}
                className={`rounded-[7px] px-2.5 py-1.5 text-[11.5px] font-semibold transition ${
                  horizon === h
                    ? 'bg-white text-[color:var(--primary)] shadow-[0_2px_5px_rgba(8,31,72,.10)]'
                    : 'text-[color:var(--ink-3)]'
                }`}
              >
                {h} hafta
              </button>
            ))}
          </div>
        </div>
        <div className="overflow-auto">
          <table className="w-full border-separate border-spacing-0 text-[12.5px]">
            <thead>
              <tr>
                {['Hafta', 'Açılış', 'Giriş', 'Çıkış', 'Net', 'Kapanış', 'Trend'].map((h, i) => (
                  <th
                    key={h}
                    className={`whitespace-nowrap border-b border-[color:var(--border-soft)] bg-[rgba(248,251,255,.82)] px-4 py-2.5 text-[10.5px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)] ${
                      i === 0 ? 'text-left' : i === 6 ? 'text-center' : 'text-right'
                    }`}
                  >
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-3)]">
                    Yükleniyor…
                  </td>
                </tr>
              ) : (
                weeks.map((w, i) => {
                  const breach = w.kind === 'forecast' && w.close < THRESHOLD;
                  const act = w.kind === 'actual';
                  const firstForecast = w.kind === 'forecast' && (i === 0 || weeks[i - 1].kind === 'actual');
                  const maxClose = Math.max(1, ...weeks.map((x) => x.close));
                  return (
                    <tr
                      key={`${w.label}-${i}`}
                      style={{
                        background: breach
                          ? 'rgba(217,119,6,0.05)'
                          : act
                            ? 'rgba(241,245,249,.5)'
                            : i % 2
                              ? 'rgba(248,251,255,.55)'
                              : '#fff',
                        borderTop: firstForecast ? '2px solid rgba(22,163,74,.45)' : undefined,
                      }}
                    >
                      <td
                        className={`whitespace-nowrap border-b border-[color:var(--border-soft)] px-4 py-2.5 font-medium ${
                          act ? 'text-[color:var(--ink-3)]' : 'text-[color:var(--ink)]'
                        }`}
                      >
                        {breach ? (
                          <span
                            aria-hidden
                            className="mr-1.5 inline-block h-1.5 w-1.5 rounded-full"
                            style={{ background: '#d97706' }}
                          />
                        ) : null}
                        {w.label}
                        <span
                          className={`ml-2 rounded-[4px] px-1.5 py-px text-[9px] font-bold uppercase tracking-[0.04em] ${
                            act ? 'bg-[#eef2f7] text-[#64748b]' : 'bg-[#dcfce7] text-[#15803d]'
                          }`}
                        >
                          {act ? 'Gerçekleşen' : 'Tahmin'}
                        </span>
                      </td>
                      <td className="border-b border-[color:var(--border-soft)] px-4 py-2.5 text-right font-mono">
                        {fmtMoneyShort(w.open)}
                      </td>
                      <td className="border-b border-[color:var(--border-soft)] px-4 py-2.5 text-right font-mono font-medium text-[color:var(--success)]">
                        +{fmtMoneyShort(w.inflow)}
                      </td>
                      <td className="border-b border-[color:var(--border-soft)] px-4 py-2.5 text-right font-mono font-medium text-[color:var(--error)]">
                        −{fmtMoneyShort(w.outflow)}
                      </td>
                      <td
                        className={`border-b border-[color:var(--border-soft)] px-4 py-2.5 text-right font-mono font-semibold ${
                          w.net >= 0 ? 'text-[color:var(--success)]' : 'text-[color:var(--error)]'
                        }`}
                      >
                        {w.net >= 0 ? '+' : '−'}
                        {fmtMoneyShort(Math.abs(w.net))}
                      </td>
                      <td
                        className="border-b border-[color:var(--border-soft)] px-4 py-2.5 text-right font-mono font-bold"
                        style={{ color: breach ? '#b45309' : 'var(--ink)' }}
                      >
                        {fmtMoney(w.close)}
                      </td>
                      <td className="border-b border-[color:var(--border-soft)] px-4 py-2.5">
                        <div className="flex justify-center">
                          <div className="relative h-[6px] w-12 overflow-hidden rounded-[3px] bg-[color:var(--neutral-soft,#f1f5f9)]">
                            <div
                              className="absolute inset-y-0 left-0 rounded-[3px]"
                              style={{
                                width: `${Math.max(4, Math.min(100, (w.close / maxClose) * 100))}%`,
                                background: breach
                                  ? 'linear-gradient(90deg,#fbbf24,#d97706)'
                                  : 'linear-gradient(90deg,var(--primary),var(--primary-glow))',
                              }}
                            />
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
            {!loading && weeks.length > 0 ? (
              <tfoot>
                <tr>
                  <td className="border-t-2 border-[color:var(--border)] bg-[rgba(232,244,255,.4)] px-4 py-3 font-bold text-[color:var(--ink)]">
                    TOPLAM
                  </td>
                  <td className="border-t-2 border-[color:var(--border)] bg-[rgba(232,244,255,.4)] px-4 py-3 text-right font-mono">
                    {fmtMoneyShort(liquidity0)}
                  </td>
                  <td className="border-t-2 border-[color:var(--border)] bg-[rgba(232,244,255,.4)] px-4 py-3 text-right font-mono font-bold text-[color:var(--success)]">
                    +{fmtMoneyShort(totIn)}
                  </td>
                  <td className="border-t-2 border-[color:var(--border)] bg-[rgba(232,244,255,.4)] px-4 py-3 text-right font-mono font-bold text-[color:var(--error)]">
                    −{fmtMoneyShort(totOut)}
                  </td>
                  <td
                    className={`border-t-2 border-[color:var(--border)] bg-[rgba(232,244,255,.4)] px-4 py-3 text-right font-mono font-bold ${
                      net >= 0 ? 'text-[color:var(--success)]' : 'text-[color:var(--error)]'
                    }`}
                  >
                    {net >= 0 ? '+' : '−'}
                    {fmtMoneyShort(Math.abs(net))}
                  </td>
                  <td className="border-t-2 border-[color:var(--border)] bg-[rgba(232,244,255,.4)] px-4 py-3 text-right font-mono font-extrabold text-[color:var(--primary-strong)]">
                    {fmtMoney(weeks[weeks.length - 1]?.close ?? liquidity0)}
                  </td>
                  <td className="border-t-2 border-[color:var(--border)] bg-[rgba(232,244,255,.4)]" />
                </tr>
              </tfoot>
            ) : null}
          </table>
        </div>
      </div>
    </div>
  );
}

/* ============================ Chart ============================ */

function ForwardCashChart({
  weeks,
  threshold,
  minPoint,
}: {
  weeks: WeekRow[];
  threshold: number;
  minPoint: WeekRow | undefined;
}) {
  if (weeks.length === 0) return null;

  const W = 900;
  const H = 300;
  const padL = 56;
  const padR = 56;
  const padT = 16;
  const padB = 34;
  const innerW = W - padL - padR;
  const gw = innerW / weeks.length;
  const maxFlow = Math.max(1, ...weeks.flatMap((w) => [w.inflow, w.outflow])) * 1.1;
  const midY = padT + (H - padT - padB) * 0.42;
  const barAreaUp = midY - padT;
  const barAreaDn = H - padB - midY;

  const balVals = [weeks[0].open, ...weeks.map((w) => w.close)];
  const balMax = Math.max(...balVals, threshold) * 1.08;
  const balMin = Math.min(...balVals, threshold) * 0.92;
  const balRange = Math.max(1, balMax - balMin);
  const yBal = (v: number) => padT + (H - padT - padB) - ((v - balMin) / balRange) * (H - padT - padB);

  const firstForecastIdx = weeks.findIndex((w) => w.kind === 'forecast');
  const minIdx = minPoint ? weeks.indexOf(minPoint) : -1;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[300px] w-full">
      <defs>
        <linearGradient id="cfBal" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#0066cc" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#0066cc" stopOpacity="0" />
        </linearGradient>
      </defs>

      <line x1={padL} x2={W - padR} y1={midY} y2={midY} stroke="#cbd5e1" />
      <line
        x1={padL}
        x2={W - padR}
        y1={yBal(threshold)}
        y2={yBal(threshold)}
        stroke="#d97706"
        strokeWidth="1.5"
        strokeDasharray="5 4"
      />
      <text x={W - padR + 4} y={yBal(threshold) + 3} fontSize="9" fill="#b45309">
        {fmtMoneyShort(threshold)}
      </text>
      <text x={padL - 8} y={padT + 10} textAnchor="end" fontSize="9" fill="#94a3b8">
        +{fmtMoneyShort(maxFlow)}
      </text>
      <text x={padL - 8} y={H - padB - 2} textAnchor="end" fontSize="9" fill="#94a3b8">
        −{fmtMoneyShort(maxFlow)}
      </text>

      {firstForecastIdx > 0 ? (
        <g>
          <line
            x1={padL + firstForecastIdx * gw}
            x2={padL + firstForecastIdx * gw}
            y1={padT}
            y2={H - padB}
            stroke="#16a34a"
            strokeWidth="1.5"
            strokeDasharray="2 3"
          />
          <text
            x={padL + firstForecastIdx * gw}
            y={padT + 8}
            textAnchor="middle"
            fontSize="8.5"
            fontWeight="700"
            fill="#16a34a"
          >
            BUGÜN
          </text>
        </g>
      ) : null}

      {weeks.map((w, i) => {
        const cx = padL + i * gw + gw / 2;
        const bw = Math.min(14, gw * 0.26);
        const inH = (w.inflow / maxFlow) * barAreaUp;
        const outH = (w.outflow / maxFlow) * barAreaDn;
        const breach = w.kind === 'forecast' && w.close < threshold;
        const act = w.kind === 'actual';
        return (
          <g key={`${w.label}-${i}`}>
            <rect x={cx - bw - 1} y={midY - inH} width={bw} height={inH} rx="2.5" fill="#16a34a" opacity={act ? 0.45 : 0.88} />
            <rect x={cx + 1} y={midY} width={bw} height={outH} rx="2.5" fill="#dc2626" opacity={act ? 0.45 : 0.85} />
            <text
              x={cx}
              y={H - 6}
              textAnchor="middle"
              fontSize="9"
              fontWeight={breach ? 700 : 400}
              fill={breach ? '#b45309' : act ? '#94a3b8' : '#64748b'}
            >
              {w.label}
            </text>
          </g>
        );
      })}

      <polygon
        fill="url(#cfBal)"
        points={`${padL},${H - padB} ${balVals.map((v, i) => `${padL + i * gw},${yBal(v)}`).join(' ')} ${
          padL + (balVals.length - 1) * gw
        },${H - padB}`}
      />
      <polyline
        fill="none"
        stroke="#0066cc"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
        points={balVals.map((v, i) => `${padL + i * gw},${yBal(v)}`).join(' ')}
      />
      {balVals.map((v, i) => {
        const breach = i > 0 && weeks[i - 1].kind === 'forecast' && weeks[i - 1].close < threshold;
        return (
          <circle
            key={`pt-${i}`}
            cx={padL + i * gw}
            cy={yBal(v)}
            r="3.4"
            fill="#fff"
            stroke={breach ? '#d97706' : '#0066cc'}
            strokeWidth="2"
          />
        );
      })}

      {minIdx >= 0 && minPoint ? (
        <g>
          <circle cx={padL + (minIdx + 1) * gw} cy={yBal(minPoint.close)} r="5" fill="#d97706" />
          <text
            x={padL + (minIdx + 1) * gw}
            y={yBal(minPoint.close) - 10}
            textAnchor="middle"
            fontSize="9.5"
            fontWeight="700"
            fill="#b45309"
          >
            {fmtMoneyShort(minPoint.close)}
          </text>
        </g>
      ) : null}
    </svg>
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
  tone: 'accent' | 'success' | 'info' | 'warning' | 'danger';
  label: string;
  value: string;
  sub: string;
}) {
  const stripe = {
    accent: 'linear-gradient(180deg,#60a5fa,#2563eb)',
    success: 'linear-gradient(180deg,#34d399,#16a34a)',
    info: 'linear-gradient(180deg,#7dd3fc,#0284c7)',
    warning: 'linear-gradient(180deg,#fbbf24,#d97706)',
    danger: 'linear-gradient(180deg,#f87171,#dc2626)',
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

function CategoryCard({
  title,
  total,
  cats,
  tone,
  loading,
}: {
  title: string;
  total: number;
  cats: CatItem[];
  tone: 'g' | 'r';
  loading: boolean;
}) {
  const max = Math.max(1, ...cats.map((c) => c.val));
  const visible = cats.filter((c) => c.val > 0);
  return (
    <div className="surface-panel rounded-[14px] px-5 py-4">
      <div className="mb-3.5 flex items-baseline justify-between">
        <div className="text-[14px] font-semibold text-[color:var(--ink)]">{title}</div>
        <div
          className={`font-mono text-[16px] font-bold ${
            tone === 'g' ? 'text-[color:var(--success)]' : 'text-[color:var(--error)]'
          }`}
        >
          {loading ? '…' : `${tone === 'g' ? '+' : '−'}${fmtMoney(total)}`}
        </div>
      </div>
      {loading ? (
        <div className="py-6 text-center text-[12px] text-[color:var(--ink-3)]">Yükleniyor…</div>
      ) : visible.length === 0 ? (
        <div className="py-6 text-center text-[12px] text-[color:var(--ink-3)]">Veri yok.</div>
      ) : (
        <div className="flex flex-col gap-2.5">
          {visible.map((c) => (
            <div key={c.label}>
              <div className="mb-1 flex items-center justify-between text-[12px]">
                <span className="inline-flex items-center gap-1.5 text-[color:var(--ink-2)]">
                  <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: c.color }} />
                  {c.label}
                </span>
                <span className="font-mono font-semibold text-[color:var(--ink)]">
                  {fmtMoney(c.val)}{' '}
                  <span className="font-normal text-[color:var(--ink-4)]">
                    · %{total > 0 ? Math.round((c.val / total) * 100) : 0}
                  </span>
                </span>
              </div>
              <div className="h-[7px] overflow-hidden rounded-[4px] bg-[color:var(--neutral-soft,#f1f5f9)]">
                <div className="h-full rounded-[4px]" style={{ width: `${(c.val / max) * 100}%`, background: c.color }} />
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function LegendDot({ color, label }: { color: string; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span aria-hidden className="h-2.5 w-2.5 rounded-sm" style={{ background: color }} />
      {label}
    </span>
  );
}

function LegendLine({ color, label, dashed }: { color: string; label: string; dashed?: boolean }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span
        aria-hidden
        className="h-0.5 w-3.5"
        style={dashed ? { borderTop: `2px dashed ${color}` } : { background: color }}
      />
      {label}
    </span>
  );
}
