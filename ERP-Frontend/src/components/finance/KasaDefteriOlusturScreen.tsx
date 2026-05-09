'use client';

import Link from 'next/link';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Check,
  ChevronDown,
  CircleDollarSign,
  FileSpreadsheet,
  Info,
  Landmark,
  RotateCcw,
  Users,
} from 'lucide-react';
import {
  createCashJournal,
  listBranches,
  listCashJournals,
  type AccountingBranch,
  type CashJournalRow,
} from '@/features/finance/services/accountingSetupApi';
import { isAxiosError } from 'axios';
import { cn } from '@/utils/cn';

const B = '#1A5CB8';
const B_LT = '#EBF2FC';
const B_MD = '#C2D8F5';
const G = '#1B873A';
const G_LT = '#EBF7EE';
const R = '#C0392B';
const R_LT = '#FDF0EE';
const AMB = '#D97706';
const AMB_LT = '#FFFBEB';

function errMsg(e: unknown): string {
  if (isAxiosError(e)) {
    const d = e.response?.data as { detail?: string; message?: string } | undefined;
    if (typeof d?.detail === 'string') return d.detail;
    if (typeof d?.message === 'string') return d.message;
    return e.message;
  }
  return e instanceof Error ? e.message : 'Kayıt başarısız.';
}

const KASA_TIPLERI = [
  { id: 'nakit' as const, title: 'Nakit Kasa', desc: 'Fiziksel nakit para hareketleri için standart kasa.' },
  { id: 'doviz' as const, title: 'Döviz Kasası', desc: 'Yabancı para birimi hareketleri için özel kasa.' },
  { id: 'avans' as const, title: 'Avans Kasası', desc: 'Personel avans ve masraf ödemeleri için özel kasa.' },
];

const DOVIZ_OPTIONS = [
  { value: 'TRY', label: 'TRY — Türk Lirası' },
  { value: 'USD', label: 'USD — Amerikan Doları' },
  { value: 'EUR', label: 'EUR — Euro' },
  { value: 'GBP', label: 'GBP — İngiliz Sterlini' },
  { value: 'CHF', label: 'CHF — İsviçre Frangı' },
];

const DEPTS = ['— Tümü —', 'Muhasebe', 'Satış', 'Operasyon', 'İnsan Kaynakları'];

function maliYilSecenekleri(): number[] {
  const y = new Date().getFullYear();
  return Array.from({ length: 15 }, (_, i) => y - 7 + i);
}

const PERSONEL = [
  { value: '', label: '— Personel seçin —' },
  { value: 'ferhan.surmeli', label: 'Ferhan Sürmeli' },
  { value: 'mehmet.demir', label: 'Mehmet Demir' },
  { value: 'selin.celik', label: 'Selin Çelik' },
  { value: 'ali.kaya', label: 'Ali Kaya' },
  { value: 'ayse.yilmaz', label: 'Ayşe Yılmaz' },
];

const symFor = (code: string) =>
  ({ TRY: '₺', USD: '$', EUR: '€', GBP: '£', CHF: 'Fr' }[code.toUpperCase()] ?? '₺');

const DRAFT_KEY = 'erp-kasa-defteri-taslak-v1';

type SectionId = 'sec1' | 'sec2' | 'sec3' | 'sec4' | 'sec5';

function suggestJournalNumber(company: string, rows: CashJournalRow[]): string {
  const cc = company.trim();
  let max = 100;
  for (const r of rows) {
    if (r.company_code.trim() !== cc) continue;
    const n = parseInt(r.journal_number.replace(/\D/g, ''), 10);
    if (!Number.isNaN(n) && n >= max) max = n + 1;
    else if (/^\d+$/.test(r.journal_number.trim())) {
      const v = parseInt(r.journal_number, 10);
      if (!Number.isNaN(v) && v >= max) max = v + 1;
    }
  }
  return String(max).slice(0, 4);
}

export default function KasaDefteriOlusturScreen({
  onCreated,
}: {
  onCreated?: (row: CashJournalRow) => void;
}) {
  const [rows, setRows] = useState<CashJournalRow[]>([]);
  const [branches, setBranches] = useState<AccountingBranch[]>([]);
  const [loadingMeta, setLoadingMeta] = useState(true);

  const [kasaAdi, setKasaAdi] = useState('');
  const [kasaKodu, setKasaKodu] = useState('');
  const [branchId, setBranchId] = useState('');
  const [dept, setDept] = useState('');
  const [kasaTipi, setKasaTipi] = useState<'nakit' | 'doviz' | 'avans'>('nakit');

  const [companyCode, setCompanyCode] = useState('1000');
  const [currencyCode, setCurrencyCode] = useState('TRY');
  const [acilisTarihi, setAcilisTarihi] = useState(() => new Date().toISOString().slice(0, 10));
  const [maliYil, setMaliYil] = useState(() => new Date().getFullYear());
  const [acilisBakiye, setAcilisBakiye] = useState('');
  const [kur, setKur] = useState('');

  const [kasaSorumlu, setKasaSorumlu] = useState('');
  const [muhasebeSorumlu, setMuhasebeSorumlu] = useState('');
  const [yetkiliInput, setYetkiliInput] = useState('');
  const [yetkililer, setYetkililer] = useState<string[]>(['Ferhan Sürmeli', 'Mehmet Demir']);

  const [minBak, setMinBak] = useState('');
  const [maxBak, setMaxBak] = useState('');
  const [tekIslem, setTekIslem] = useState('');
  const [onayLimit, setOnayLimit] = useState('');

  const [otoFisNo, setOtoFisNo] = useState(true);
  const [ciftOnay, setCiftOnay] = useState(false);
  const [gunlukHatir, setGunlukHatir] = useState(true);
  const [negatifBakiye, setNegatifBakiye] = useState(false);
  const [kasaAktif, setKasaAktif] = useState(true);
  const [notlar, setNotlar] = useState('');

  const [collapsed, setCollapsed] = useState<Partial<Record<SectionId, boolean>>>({});
  const [fieldErr, setFieldErr] = useState<Record<string, boolean>>({});
  const [sbWarn, setSbWarn] = useState('');

  const [submitErr, setSubmitErr] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [justSaved, setJustSaved] = useState(false);

  const [successOpen, setSuccessOpen] = useState(false);
  const [createdRef, setCreatedRef] = useState<{ kod: string; id: string } | null>(null);

  const load = useCallback(async () => {
    setLoadingMeta(true);
    try {
      const [a, br] = await Promise.all([listCashJournals(), listBranches()]);
      setRows(a);
      setBranches(br);
    } catch {
      setRows([]);
      setBranches([]);
    } finally {
      setLoadingMeta(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (branches.length === 0) return;
    setBranchId((prev) => {
      if (prev && branches.some((b) => b.id === prev)) return prev;
      const pick =
        branches.find((b) => b.is_active && b.is_default) ??
        branches.find((b) => b.is_active) ??
        branches[0];
      return pick?.id ?? '';
    });
  }, [branches]);

  useEffect(() => {
    const b = branches.find((x) => x.id === branchId);
    if (!b) return;
    const alnum = b.code.toUpperCase().replace(/[^0-9A-Z]/g, '');
    if (alnum.length >= 4) setCompanyCode(alnum.slice(0, 4));
    else if (alnum.length > 0) setCompanyCode(alnum.padEnd(4, '0').slice(0, 4));
    else setCompanyCode('1000');
  }, [branches, branchId]);

  const currencyOptions = useMemo(() => DOVIZ_OPTIONS.map((o) => o.value), []);

  useEffect(() => {
    const cur = currencyCode.trim().toUpperCase();
    if (!currencyOptions.includes(cur)) {
      setCurrencyCode('TRY');
    }
  }, [currencyOptions, currencyCode]);

  const journalNumApi = kasaKodu.trim().toUpperCase().slice(0, 4);

  const duplicateRow = useMemo(() => {
    const cc = companyCode.trim();
    const jn = journalNumApi;
    const cur = currencyCode.trim().toUpperCase();
    if (!cc || jn.length < 1 || cur.length !== 3) return false;
    return rows.some(
      (r) =>
        r.company_code.trim() === cc &&
        r.journal_number.trim().toUpperCase() === jn &&
        r.currency_code.trim().toUpperCase() === cur,
    );
  }, [rows, companyCode, journalNumApi, currencyCode]);

  useEffect(() => {
    setJustSaved(false);
  }, [companyCode, journalNumApi, currencyCode]);

  const selectedBranch = useMemo(
    () => branches.find((b) => b.id === branchId),
    [branches, branchId],
  );

  const tryKarsilik = useMemo(() => {
    const t = parseFloat(acilisBakiye.replace(',', '.')) || 0;
    const k = parseFloat(kur.replace(',', '.')) || 0;
    return t * k;
  }, [acilisBakiye, kur]);

  const checks = useMemo(() => {
    const c1 = Boolean(kasaAdi.trim() && journalNumApi.length >= 1 && branchId);
    const c2 = Boolean(currencyCode && acilisTarihi);
    const c3 = true;
    const c4 = Boolean(minBak || maxBak || tekIslem || onayLimit);
    const c5 = Boolean(otoFisNo || ciftOnay || gunlukHatir || negatifBakiye || !kasaAktif || notlar.trim());
    return [c1, c2, c3, c4, c5];
  }, [
    kasaAdi,
    journalNumApi,
    branchId,
    currencyCode,
    acilisTarihi,
    minBak,
    maxBak,
    tekIslem,
    onayLimit,
    otoFisNo,
    ciftOnay,
    gunlukHatir,
    negatifBakiye,
    kasaAktif,
    notlar,
  ]);

  const progressPct = useMemo(() => Math.round((checks.filter(Boolean).length / 5) * 100), [checks]);

  const tipLabel = KASA_TIPLERI.find((x) => x.id === kasaTipi)?.title ?? '—';

  function toggleSec(id: SectionId) {
    setCollapsed((s) => ({ ...s, [id]: !s[id] }));
  }

  function otomatikKod() {
    setKasaKodu(suggestJournalNumber(companyCode, rows));
  }

  function yetkiliEkle() {
    const v = yetkiliInput.trim();
    if (!v || yetkililer.includes(v)) return;
    setYetkililer((x) => [...x, v]);
    setYetkiliInput('');
  }

  function dogrula(): boolean {
    const h: Record<string, boolean> = {};
    if (!kasaAdi.trim()) h.kasaAdi = true;
    if (journalNumApi.length < 1) h.kasaKodu = true;
    if (!branchId) h.branchId = true;
    if (!acilisTarihi) h.acilisTarihi = true;
    setFieldErr(h);
    if (Object.keys(h).length) {
      const labels = [];
      if (h.kasaAdi) labels.push('Kasa adı');
      if (h.kasaKodu) labels.push('Kasa kodu');
      if (h.branchId) labels.push('Şube');
      if (h.acilisTarihi) labels.push('Açılış tarihi');
      setSbWarn(labels.join(', ') + ' alanları zorunludur.');
      return false;
    }
    setSbWarn('');
    return true;
  }

  function formuTemizle() {
    setKasaAdi('');
    setKasaKodu('');
    setDept('');
    setKasaTipi('nakit');
    setAcilisBakiye('');
    setKur('');
    setKasaSorumlu('');
    setMuhasebeSorumlu('');
    setYetkiliInput('');
    setYetkililer(['Ferhan Sürmeli', 'Mehmet Demir']);
    setMinBak('');
    setMaxBak('');
    setTekIslem('');
    setOnayLimit('');
    setNotlar('');
    setOtoFisNo(true);
    setCiftOnay(false);
    setGunlukHatir(true);
    setNegatifBakiye(false);
    setKasaAktif(true);
    setFieldErr({});
    setSbWarn('');
    setSubmitErr('');
    setAcilisTarihi(new Date().toISOString().slice(0, 10));
    setMaliYil(new Date().getFullYear());
  }

  function taslakKaydet() {
    const draft = {
      kasaAdi,
      kasaKodu,
      branchId,
      maliYil,
      currencyCode,
      dept,
      kasaTipi,
      acilisTarihi,
      acilisBakiye,
      kur,
      kasaSorumlu,
      muhasebeSorumlu,
      yetkililer,
      minBak,
      maxBak,
      tekIslem,
      onayLimit,
      otoFisNo,
      ciftOnay,
      gunlukHatir,
      negatifBakiye,
      kasaAktif,
      notlar,
    };
    try {
      localStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
    } catch {
      /* ignore */
    }
    setSbWarn('');
    setSubmitErr('');
    alert('Taslak bu tarayıcıda kaydedildi. Daha sonra devam edebilirsiniz.');
  }

  useEffect(() => {
    try {
      const raw = localStorage.getItem(DRAFT_KEY);
      if (!raw) return;
      const d = JSON.parse(raw) as Record<string, unknown>;
      if (typeof d.kasaAdi === 'string') setKasaAdi(d.kasaAdi);
      if (typeof d.kasaKodu === 'string') setKasaKodu(d.kasaKodu);
      if (typeof d.branchId === 'string') setBranchId(d.branchId);
      if (typeof d.currencyCode === 'string') setCurrencyCode(d.currencyCode);
      if (typeof d.maliYil === 'number' && Number.isFinite(d.maliYil)) setMaliYil(Math.round(d.maliYil));
      if (typeof d.maliYil === 'string' && /^\d{4}$/.test(d.maliYil)) setMaliYil(parseInt(d.maliYil, 10));
    } catch {
      /* ignore */
    }
  }, []);

  async function olustur() {
    setSubmitErr('');
    if (!dogrula()) {
      setCollapsed((s) => ({ ...s, sec1: false, sec2: false }));
      return;
    }
    if (duplicateRow && !justSaved) {
      setSubmitErr('Bu kombinasyon için kasa defteri zaten tanımlı.');
      return;
    }
    setSubmitting(true);
    try {
      const row = await createCashJournal({
        company_code: companyCode.trim(),
        journal_number: journalNumApi,
        name: kasaAdi.trim().slice(0, 30),
        currency_code: currencyCode.trim().toUpperCase(),
        branch_id: branchId,
        is_active: kasaAktif,
      });
      setJustSaved(true);
      setCreatedRef({ kod: `${row.company_code}/${row.journal_number}`, id: row.id });
      setSuccessOpen(true);
      onCreated?.(row);
      try {
        localStorage.removeItem(DRAFT_KEY);
      } catch {
        /* ignore */
      }
      await load();
      setKasaAdi('');
      setKasaKodu('');
    } catch (ex: unknown) {
      setSubmitErr(errMsg(ex));
    } finally {
      setSubmitting(false);
    }
  }

  const isYabanci = currencyCode.toUpperCase() !== 'TRY';

  function SecHead({
    id,
    num,
    title,
    sub,
    badge,
    badgeReq,
  }: {
    id: SectionId;
    num: number;
    title: string;
    sub: string;
    badge: string;
    badgeReq?: boolean;
  }) {
    const coll = collapsed[id];
    return (
      <button
        type="button"
        onClick={() => toggleSec(id)}
        className="flex w-full cursor-pointer items-center gap-3 border-b border-slate-100 px-5 py-3.5 text-left transition hover:bg-slate-50"
      >
        <span
          className={cn(
            'flex h-[26px] w-[26px] shrink-0 items-center justify-center rounded-full text-[11px] font-bold text-white',
            checks[num - 1] ? 'bg-emerald-600' : 'bg-primary',
          )}
        >
          {checks[num - 1] ? <Check className="h-3.5 w-3.5" strokeWidth={3} /> : num}
        </span>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-semibold text-text-heading">{title}</div>
          <div className="mt-0.5 text-[11px] text-text-muted">{sub}</div>
        </div>
        <span
          className={cn(
            'shrink-0 rounded-full px-2 py-0.5 text-[10px] font-semibold',
            badgeReq ? 'text-red-700' : 'text-text-muted',
            badgeReq ? 'bg-red-50' : 'border border-slate-200 bg-slate-50',
          )}
        >
          {badge}
        </span>
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 text-text-muted transition', coll ? '-rotate-90' : '')}
        />
      </button>
    );
  }

  const ayLabel = new Date().toLocaleDateString('tr-TR', { month: 'long', year: 'numeric' });

  return (
    <div className="flex min-h-[calc(100dvh-4rem)] w-full min-w-0 max-w-none flex-col print:min-h-0">
      <div className="w-full min-w-0 max-w-none space-y-6 px-4 py-2 sm:min-h-[calc(100dvh-3.5rem)] sm:px-5 lg:px-6">
        <nav className="flex flex-wrap items-center gap-2 text-xs text-text-muted" aria-label="İçerik yolu">
          <Link href="/dashboard" className="hover:text-text-heading">
            Pano
          </Link>
          <span className="text-slate-300">›</span>
          <Link href="/dashboard/finance-management/kasa" className="hover:text-text-heading">
            Kasa listesi
          </Link>
          <span className="text-slate-300">›</span>
          <span className="font-medium text-text-heading">Yeni kasa defteri</span>
        </nav>

        <div className="page-banner relative overflow-hidden rounded-[1.4rem] p-5 text-white sm:p-6">
          <div className="relative z-10 flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 space-y-2">
              <div className="inline-flex items-center gap-2">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white/15 shadow-inner">
                  <Landmark className="h-4 w-4" aria-hidden />
                </span>
                <span className="rounded-full border border-white/22 bg-white/12 px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-white/90">
                  Tanım
                </span>
              </div>
              <h1 className="text-xl font-bold tracking-tight sm:text-2xl">Yeni kasa defteri</h1>
              <p className="max-w-2xl text-sm leading-relaxed text-white/85">
                Limit ve yetkilerle birlikte kasa tanımlayın; kayıtlı defterler sayfanın altında listelenir.
              </p>
            </div>
            <div className="flex flex-col items-stretch gap-2 sm:items-end">
              <span className="rounded-xl border border-white/25 bg-white/10 px-3 py-2 text-center font-mono text-[11px] leading-snug text-white/95 sm:text-right">
                {ayLabel}
              </span>
              <button
                type="button"
                onClick={formuTemizle}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-white/25 bg-white/10 px-4 py-2 text-xs font-semibold text-white transition hover:bg-white/15"
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Sıfırla
              </button>
            </div>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-hidden lg:flex-row lg:items-start">
          <main className="min-w-0 flex-1 space-y-4 overflow-y-auto">
          <div className="flex overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
            {[
              { k: 'Temel', n: 1 },
              { k: 'Para & bakiye', n: 2 },
              { k: 'Sorumlu', n: 3 },
              { k: 'Limitler', n: 4 },
              { k: 'Ayarlar', n: 5 },
            ].map((s, i) => (
              <div
                key={s.k}
                className={cn(
                  'flex flex-1 items-center gap-2.5 border-r border-slate-100 px-4 py-3 last:border-r-0',
                  checks[i] ? 'bg-emerald-50/80' : i === checks.filter(Boolean).length ? 'bg-primary-soft/80' : '',
                )}
              >
                <span
                  className={cn(
                    'flex h-6 w-6 shrink-0 items-center justify-center rounded-full border-2 text-[11px] font-bold',
                    checks[i]
                      ? 'border-emerald-600 bg-emerald-600 text-white'
                      : i === checks.filter(Boolean).length
                        ? 'border-primary bg-primary text-white'
                        : 'border-slate-200 text-text-muted',
                  )}
                >
                  {checks[i] ? <Check className="h-3 w-3" strokeWidth={3} /> : s.n}
                </span>
                <div>
                  <div className="text-[10px] font-bold uppercase tracking-wide text-text-muted">Adım {s.n}</div>
                  <div
                    className={cn(
                      'text-xs font-semibold',
                      checks[i] ? 'text-emerald-700' : i === checks.filter(Boolean).length ? 'text-primary' : 'text-text-heading',
                    )}
                  >
                    {s.k}
                  </div>
                </div>
              </div>
            ))}
          </div>

          {submitErr ? (
            <div className="rounded-xl border-l-4 border-red-500 bg-red-50 px-3 py-2 text-sm text-red-900">
              {submitErr}
            </div>
          ) : null}

          {/* 1 */}
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
            <SecHead id="sec1" num={1} title="Temel Bilgiler" sub="Kasa adı, kodu, tipi ve bağlı şube" badge="Zorunlu" badgeReq />
            {!collapsed.sec1 ? (
              <div className="space-y-4 p-5">
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">
                      Kasa adı <span className="text-[#C0392B]">*</span>
                    </label>
                    <input
                      value={kasaAdi}
                      onChange={(e) => setKasaAdi(e.target.value.slice(0, 50))}
                      maxLength={50}
                      placeholder="Örn. Ana Kasa, İstanbul Şube Kasası..."
                      className={cn(
                        'rounded-lg border-[1.5px] border-[#E5E7EB] px-3 py-2 text-[13px] outline-none transition focus:border-[#1A5CB8] focus:shadow-[0_0_0_3px_rgba(26,92,184,.1)]',
                        fieldErr.kasaAdi && 'border-[#C0392B] bg-[#FDF0EE]',
                      )}
                    />
                    <div className="text-right text-[10px] text-[#9CA3AF]">{kasaAdi.length} / 50</div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">
                      Kasa kodu <span className="text-[#C0392B]">*</span>{' '}
                      <span className="font-normal text-[#9CA3AF]">(muhasebe kasa no, max 4)</span>
                    </label>
                    <div className="relative">
                      <input
                        value={kasaKodu}
                        onChange={(e) => setKasaKodu(e.target.value.toUpperCase().replace(/[^0-9A-Z]/g, '').slice(0, 4))}
                        placeholder="0100"
                        className={cn(
                          'w-full rounded-lg border-[1.5px] border-[#E5E7EB] py-2 pl-3 pr-[88px] font-mono text-sm font-bold uppercase tracking-wide outline-none focus:border-[#1A5CB8] focus:shadow-[0_0_0_3px_rgba(26,92,184,.1)]',
                          fieldErr.kasaKodu && 'border-[#C0392B] bg-[#FDF0EE]',
                        )}
                      />
                      <button
                        type="button"
                        onClick={otomatikKod}
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded px-2 py-0.5 text-[10px] font-bold"
                        style={{ background: B_LT, color: B }}
                      >
                        Öner
                      </button>
                    </div>
                    <p className="text-[11px] leading-snug text-[#9CA3AF]">
                      Kasa numarası para birimi ile birlikte benzersiz tanımlanır; şirket kodu seçilen şubeden alınır.
                    </p>
                  </div>
                </div>
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">
                      Şube <span className="text-[#C0392B]">*</span>
                    </label>
                    <select
                      value={branchId}
                      onChange={(e) => setBranchId(e.target.value)}
                      className={cn(
                        'rounded-lg border-[1.5px] border-[#E5E7EB] px-3 py-2 text-[13px] outline-none focus:border-[#1A5CB8]',
                        fieldErr.branchId && 'border-[#C0392B] bg-[#FDF0EE]',
                      )}
                    >
                      <option value="">
                        {loadingMeta ? 'Şubeler yükleniyor…' : branches.length === 0 ? 'Şube tanımı yok' : '— Şube seçin —'}
                      </option>
                      {branches.map((b) => (
                        <option key={b.id} value={b.id} disabled={!b.is_active}>
                          {b.code} — {b.name}
                          {!b.is_active ? ' (pasif)' : ''}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">Departman</label>
                    <select
                      value={dept}
                      onChange={(e) => setDept(e.target.value)}
                      className="rounded-lg border-[1.5px] border-[#E5E7EB] px-3 py-2 text-[13px] outline-none focus:border-[#1A5CB8]"
                    >
                      {DEPTS.map((d) => (
                        <option key={d} value={d === '— Tümü —' ? '' : d}>
                          {d}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex flex-col gap-2">
                  <label className="text-[11px] font-bold text-[#4B5563]">
                    Kasa tipi <span className="text-[#C0392B]">*</span>
                  </label>
                  <div className="grid gap-2 sm:grid-cols-3">
                    {KASA_TIPLERI.map((kt) => {
                      const on = kasaTipi === kt.id;
                      return (
                        <button
                          key={kt.id}
                          type="button"
                          onClick={() => setKasaTipi(kt.id)}
                          className={cn(
                            'flex gap-2.5 rounded-lg border-[1.5px] p-3 text-left transition',
                            on ? 'border-[#1A5CB8] bg-[#EBF2FC]' : 'border-[#E5E7EB] bg-white hover:border-[#C2D8F5]',
                          )}
                        >
                          <span
                            className={cn(
                              'flex h-8 w-8 shrink-0 items-center justify-center rounded-md',
                              on ? 'bg-[#C2D8F5] text-[#1A5CB8]' : 'bg-[#F9FAFB] text-[#4B5563]',
                            )}
                          >
                            {kt.id === 'nakit' ? <Banknote className="h-4 w-4" /> : null}
                            {kt.id === 'doviz' ? <CircleDollarSign className="h-4 w-4" /> : null}
                            {kt.id === 'avans' ? <Users className="h-4 w-4" /> : null}
                          </span>
                          <span>
                            <span className={cn('block text-xs font-bold', on ? 'text-[#1A5CB8]' : 'text-[#1A1A2E]')}>
                              {kt.title}
                            </span>
                            <span className="mt-0.5 block text-[10px] leading-snug text-[#9CA3AF]">{kt.desc}</span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          {/* 2 */}
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
            <SecHead
              id="sec2"
              num={2}
              title="Para Birimi & Açılış Bakiyesi"
              sub="Döviz türü, açılış tarihi ve başlangıç bakiyesi (bilgi amaçlı)"
              badge="Zorunlu"
              badgeReq
            />
            {!collapsed.sec2 ? (
              <div className="space-y-4 p-5">
                <div className="grid gap-3.5 sm:grid-cols-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">
                      Para birimi <span className="text-[#C0392B]">*</span>
                    </label>
                    <select
                      value={currencyOptions.includes(currencyCode.toUpperCase()) ? currencyCode.toUpperCase() : 'TRY'}
                      onChange={(e) => setCurrencyCode(e.target.value)}
                      disabled={loadingMeta}
                      className="rounded-lg border-[1.5px] border-[#E5E7EB] px-3 py-2 text-[13px] uppercase outline-none focus:border-[#1A5CB8]"
                    >
                      {currencyOptions.map((c) => (
                        <option key={c} value={c}>
                          {DOVIZ_OPTIONS.find((d) => d.value === c)?.label ?? c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">
                      Açılış tarihi <span className="text-[#C0392B]">*</span>
                    </label>
                    <input
                      type="date"
                      value={acilisTarihi}
                      onChange={(e) => setAcilisTarihi(e.target.value)}
                      className={cn(
                        'rounded-lg border-[1.5px] border-[#E5E7EB] px-3 py-2 text-[13px] outline-none focus:border-[#1A5CB8]',
                        fieldErr.acilisTarihi && 'border-[#C0392B] bg-[#FDF0EE]',
                      )}
                    />
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">Mali yıl</label>
                    <select
                      value={maliYil}
                      onChange={(e) => setMaliYil(Number(e.target.value))}
                      className="rounded-lg border-[1.5px] border-[#E5E7EB] bg-white px-3 py-2 text-[13px] outline-none focus:border-[#1A5CB8]"
                    >
                      {maliYilSecenekleri().map((y) => (
                        <option key={y} value={y}>
                          {y}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">Açılış bakiyesi</label>
                    <div className="relative">
                      <input
                        type="text"
                        inputMode="decimal"
                        value={acilisBakiye}
                        onChange={(e) => setAcilisBakiye(e.target.value)}
                        placeholder="0,00"
                        className="w-full rounded-lg border-[1.5px] border-[#E5E7EB] py-2 pl-3 pr-9 text-right text-[15px] font-bold outline-none focus:border-[#1A5CB8]"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-bold text-[#9CA3AF]">
                        {symFor(currencyCode)}
                      </span>
                    </div>
                    <p className="text-[11px] text-[#9CA3AF]">
                      Operasyonel bilgi; kayıt sırasında ayrı muhasebe fişi gerekebilir.
                    </p>
                  </div>
                  <div className="flex flex-col gap-1">
                    {isYabanci ? (
                      <>
                        <label className="text-[11px] font-bold text-[#4B5563]">Başlangıç kuru (→ TRY)</label>
                        <input
                          type="text"
                          inputMode="decimal"
                          value={kur}
                          onChange={(e) => setKur(e.target.value)}
                          placeholder="Kur girin..."
                          className="rounded-lg border-[1.5px] border-[#E5E7EB] px-3 py-2 text-[13px] outline-none focus:border-[#1A5CB8]"
                        />
                        <p className="text-[11px] text-[#4B5563]">
                          TRY karşılığı:{' '}
                          <b>
                            ₺
                            {tryKarsilik.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </b>
                        </p>
                      </>
                    ) : (
                      <div className="rounded-lg border border-dashed border-[#E5E7EB] bg-[#F9FAFB] px-3 py-6 text-center text-[11px] text-[#9CA3AF]">
                        Kur alanı yalnızca TRY dışı para birimlerinde gösterilir.
                      </div>
                    )}
                  </div>
                </div>
                <div className="flex gap-2.5 rounded-lg border-l-[3px] bg-[#EBF2FC] p-3" style={{ borderColor: B }}>
                  <Info className="mt-0.5 h-4 w-4 shrink-0" style={{ color: B }} />
                  <div>
                    <div className="text-xs font-bold" style={{ color: B }}>
                      Açılış bakiyesi sayımı
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-[#4B5563]">
                      Kasa açılış bakiyesi fiziksel sayım tutanağı ile eşleşmelidir. Bu ekrandaki tutar yalnızca tanım
                      öncesi planlama içindir; kesin kayıt muhasebe fişleriyle yapılır.
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          {/* 3 */}
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
            <SecHead id="sec3" num={3} title="Sorumlu & Yetkili Kullanıcılar" sub="İsteğe bağlı; kasa sorumlusu ve yetkili kullanıcılar" badge="Opsiyonel" />
            {!collapsed.sec3 ? (
              <div className="space-y-4 p-5">
                <div className="grid gap-3.5 sm:grid-cols-2">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">Kasa sorumlusu</label>
                    <select
                      value={kasaSorumlu}
                      onChange={(e) => setKasaSorumlu(e.target.value)}
                      className="rounded-lg border-[1.5px] border-[#E5E7EB] px-3 py-2 text-[13px] outline-none focus:border-[#1A5CB8]"
                    >
                      {PERSONEL.map((p) => (
                        <option key={p.value || 'empty'} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">Muhasebe sorumlusu</label>
                    <select
                      value={muhasebeSorumlu}
                      onChange={(e) => setMuhasebeSorumlu(e.target.value)}
                      className="rounded-lg border-[1.5px] border-[#E5E7EB] px-3 py-2 text-[13px] outline-none focus:border-[#1A5CB8]"
                    >
                      <option value="">— Personel seçin —</option>
                      {PERSONEL.filter((p) => p.value).map((p) => (
                        <option key={p.value} value={p.value}>
                          {p.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#4B5563]">
                    Yetkili kullanıcılar <span className="font-normal text-[#9CA3AF]">(yakında sistem yetkileriyle bağlanacak)</span>
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      value={yetkiliInput}
                      onChange={(e) => setYetkiliInput(e.target.value)}
                      onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), yetkiliEkle())}
                      placeholder="Ad soyad veya kullanıcı adı..."
                      className="min-w-0 flex-1 rounded-lg border-[1.5px] border-[#E5E7EB] px-3 py-2 text-[13px] outline-none focus:border-[#1A5CB8]"
                    />
                    <button
                      type="button"
                      onClick={yetkiliEkle}
                      className="shrink-0 rounded-lg border-[1.5px] px-3.5 py-2 text-xs font-bold"
                      style={{ borderColor: B_MD, background: B_LT, color: B }}
                    >
                      + Ekle
                    </button>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1.5">
                    {yetkililer.map((y) => (
                      <span
                        key={y}
                        className="inline-flex items-center gap-1 rounded-full border border-[#E5E7EB] bg-[#F9FAFB] px-2.5 py-1 text-[11px] font-semibold text-[#1A1A2E]"
                      >
                        {y}
                        <button
                          type="button"
                          className="text-[#9CA3AF] hover:text-[#C0392B]"
                          onClick={() => setYetkililer((list) => list.filter((x) => x !== y))}
                          aria-label={`${y} kaldır`}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          {/* 4 */}
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
            <SecHead id="sec4" num={4} title="Limitler & Uyarılar" sub="Bakiye sınırları, işlem limitleri ve uyarı eşikleri" badge="Opsiyonel" />
            {!collapsed.sec4 ? (
              <div className="space-y-4 p-5">
                <div className="grid gap-3.5 sm:grid-cols-3">
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">Minimum bakiye uyarısı (₺)</label>
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        step={100}
                        value={minBak}
                        onChange={(e) => setMinBak(e.target.value)}
                        className="w-full rounded-lg border-[1.5px] border-[#E5E7EB] py-2 pl-3 pr-9 text-right text-[13px] font-semibold outline-none focus:border-[#1A5CB8]"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-bold text-[#9CA3AF]">
                        ₺
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">Maksimum bakiye uyarısı (₺)</label>
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={maxBak}
                        onChange={(e) => setMaxBak(e.target.value)}
                        className="w-full rounded-lg border-[1.5px] border-[#E5E7EB] py-2 pl-3 pr-9 text-right text-[13px] font-semibold outline-none focus:border-[#1A5CB8]"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-bold text-[#9CA3AF]">
                        ₺
                      </span>
                    </div>
                  </div>
                  <div className="flex flex-col gap-1">
                    <label className="text-[11px] font-bold text-[#4B5563]">Tek işlem limiti (₺)</label>
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        step={1000}
                        value={tekIslem}
                        onChange={(e) => setTekIslem(e.target.value)}
                        className="w-full rounded-lg border-[1.5px] border-[#E5E7EB] py-2 pl-3 pr-9 text-right text-[13px] font-semibold outline-none focus:border-[#1A5CB8]"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 text-sm font-bold text-[#9CA3AF]">
                        ₺
                      </span>
                    </div>
                  </div>
                </div>
                <div className="flex flex-col gap-1">
                  <label className="text-[11px] font-bold text-[#4B5563]">Onay gerektirecek işlem tutarı (₺)</label>
                  <div className="grid gap-3 sm:grid-cols-[1fr_2fr] sm:items-end">
                    <div className="relative">
                      <input
                        type="number"
                        min={0}
                        step={500}
                        value={onayLimit}
                        onChange={(e) => setOnayLimit(e.target.value)}
                        className="w-full rounded-lg border-[1.5px] border-[#E5E7EB] py-2 pl-3 pr-9 text-right outline-none focus:border-[#1A5CB8]"
                      />
                      <span className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 font-bold text-[#9CA3AF]">₺</span>
                    </div>
                    <p className="text-[11px] leading-snug text-[#D97706] sm:pb-2">
                      Bu tutarın üzerindeki işlemler muhasebe sorumlusunun onayını bekler (planlanan özellik).
                    </p>
                  </div>
                </div>
              </div>
            ) : null}
          </section>

          {/* 5 */}
          <section className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
            <SecHead id="sec5" num={5} title="Ayarlar & Onay Akışı" sub="KDV, fiş otomasyonu ve onay süreci tercihleri" badge="Opsiyonel" />
            {!collapsed.sec5 ? (
              <div className="space-y-2 p-5">
                {[
                  {
                    t: 'Otomatik fiş numaralandırma',
                    d: 'Her yeni işlemde belge numarası sistem tarafından otomatik verilir. Kapalıysa manuel girilir.',
                    v: otoFisNo,
                    set: setOtoFisNo,
                  },
                  {
                    t: 'Çift taraflı onay zorunluluğu',
                    d: 'Büyük işlemlerin hem kasa hem muhasebe sorumlusu tarafından onaylanmasını zorunlu kılar.',
                    v: ciftOnay,
                    set: setCiftOnay,
                  },
                  {
                    t: 'Günlük kapanış hatırlatıcısı',
                    d: 'İş günü sonunda kasa sayılmadıysa sorumluya bildirim (planlanan).',
                    v: gunlukHatir,
                    set: setGunlukHatir,
                  },
                  {
                    t: 'Negatif bakiyeye izin ver',
                    d: 'Kasa bakiyesi sıfırın altına düşebilir (planlanan).',
                    v: negatifBakiye,
                    set: setNegatifBakiye,
                  },
                  {
                    t: 'Kasa aktif',
                    d: 'Kapalıysa yeni işlem girilemez. API kaydında is_active alanına yansır.',
                    v: kasaAktif,
                    set: setKasaAktif,
                  },
                ].map((row) => (
                  <div
                    key={row.t}
                    className="flex items-center justify-between gap-3 rounded-lg border border-[#E5E7EB] bg-[#F9FAFB] px-3.5 py-3"
                  >
                    <div className="min-w-0">
                      <div className="text-[13px] font-semibold text-[#1A1A2E]">{row.t}</div>
                      <div className="mt-0.5 text-[11px] leading-snug text-[#9CA3AF]">{row.d}</div>
                    </div>
                    <label className="relative inline-block h-6 w-11 shrink-0 cursor-pointer">
                      <input
                        type="checkbox"
                        className="peer sr-only"
                        checked={row.v}
                        onChange={(e) => row.set(e.target.checked)}
                      />
                      <span className="absolute inset-0 rounded-full bg-[#D1D5DB] transition peer-checked:bg-[#1A5CB8]" />
                      <span className="absolute left-0.5 top-0.5 h-5 w-5 rounded-full bg-white shadow transition peer-checked:translate-x-[18px]" />
                    </label>
                  </div>
                ))}
                <div className="flex flex-col gap-1 pt-2">
                  <label className="text-[11px] font-bold text-[#4B5563]">Notlar</label>
                  <textarea
                    value={notlar}
                    onChange={(e) => setNotlar(e.target.value)}
                    placeholder="Kasa hakkında ek bilgi veya talimatlar..."
                    rows={3}
                    className="resize-y rounded-lg border-[1.5px] border-[#E5E7EB] px-3 py-2 text-[13px] leading-relaxed outline-none focus:border-[#1A5CB8]"
                  />
                </div>
              </div>
            ) : null}
          </section>
        </main>

        {/* sidebar */}
        <aside className="flex w-full shrink-0 flex-col overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55 lg:mt-0 lg:w-[280px] lg:border-l lg:border-slate-100">
          <div className="border-b border-[#E5E7EB] px-4 py-4">
            <h3 className="text-[13px] font-bold text-[#1A1A2E]">Önizleme</h3>
            <p className="mt-0.5 text-[11px] text-[#9CA3AF]">Form doldukça güncellenir</p>
          </div>
          <div className="border-b border-[#E5E7EB] px-4 py-3.5">
            <div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[#9CA3AF]">Kasa Bilgileri</div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Ad</span>
                <span className={cn('max-w-[140px] truncate text-right font-semibold', !kasaAdi && 'italic text-[#9CA3AF]')} style={kasaAdi ? { color: '#1A1A2E' } : undefined}>
                  {kasaAdi || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Kod</span>
                <span className="max-w-[140px] truncate text-right font-semibold" style={{ color: journalNumApi ? B : '#9CA3AF' }}>
                  {journalNumApi || '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Tür</span>
                <span className="max-w-[140px] truncate text-right font-semibold text-[#1A1A2E]">{tipLabel}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Şube</span>
                <span className={cn('max-w-[140px] truncate text-right font-semibold', !selectedBranch && 'italic text-[#9CA3AF]')}>
                  {selectedBranch ? `${selectedBranch.code} — ${selectedBranch.name}` : '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Sorumlu</span>
                <span className={cn('max-w-[140px] truncate text-right font-semibold', !kasaSorumlu && 'italic text-[#9CA3AF]')}>
                  {kasaSorumlu ? (PERSONEL.find((p) => p.value === kasaSorumlu)?.label ?? kasaSorumlu) : '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Durum</span>
                <span className="font-semibold" style={{ color: kasaAktif ? G : '#9CA3AF' }}>
                  {kasaAktif ? 'Aktif' : 'Kapalı'}
                </span>
              </div>
            </div>
          </div>
          <div className="border-b border-[#E5E7EB] px-4 py-3.5">
            <div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[#9CA3AF]">Para & Bakiye</div>
            <div className="space-y-1.5 text-[11px]">
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Döviz</span>
                <span className="font-semibold">{currencyCode.toUpperCase()}</span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Açılış tarihi</span>
                <span className={cn('font-semibold', !acilisTarihi && 'italic text-[#9CA3AF]')}>
                  {acilisTarihi ? acilisTarihi.split('-').reverse().join('.') : '—'}
                </span>
              </div>
              <div className="flex justify-between gap-2">
                <span className="text-[#9CA3AF]">Mali yıl</span>
                <span className="font-semibold">{maliYil}</span>
              </div>
              <div className="my-2 h-px bg-[#E5E7EB]" />
              <div className="rounded-lg px-3.5 py-3" style={{ background: B_LT }}>
                <div className="text-[10px] font-bold uppercase tracking-wide" style={{ color: B }}>
                  Açılış Bakiyesi
                </div>
                <div className="mt-1 text-xl font-extrabold tabular-nums" style={{ color: B }}>
                  {symFor(currencyCode)}
                  {(parseFloat(acilisBakiye.replace(',', '.')) || 0).toLocaleString('tr-TR', {
                    minimumFractionDigits: 2,
                    maximumFractionDigits: 2,
                  })}
                </div>
              </div>
            </div>
          </div>
          <div className="flex-1 border-b border-[#E5E7EB] px-4 py-3.5">
            <div className="mb-2 text-[10px] font-bold uppercase tracking-wide text-[#9CA3AF]">Tamamlama Durumu</div>
            <div className="flex flex-col gap-1.5">
              {['Temel bilgiler', 'Para birimi & bakiye', 'Sorumlu (opsiyonel)', 'Limitler belirlendi', 'Ayarlar yapıldı'].map(
                (label, i) => (
                  <div
                    key={label}
                    className={cn(
                      'flex items-center gap-2 text-[11px]',
                      checks[i] ? 'font-semibold text-[#1B873A]' : i === checks.filter(Boolean).length ? 'font-semibold text-[#1A5CB8]' : 'text-[#9CA3AF]',
                    )}
                  >
                    <span
                      className="h-1.5 w-1.5 shrink-0 rounded-full"
                      style={{
                        background: checks[i] ? G : i === checks.filter(Boolean).length ? B : '#D1D5DB',
                      }}
                    />
                    {label}
                  </div>
                ),
              )}
            </div>
          </div>
          {sbWarn ? (
            <div className="m-3 flex gap-2.5 rounded-lg border-l-[3px] p-3" style={{ background: AMB_LT, borderColor: AMB }}>
              <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D97706]" />
              <div>
                <div className="text-xs font-bold text-[#D97706]">Eksik alanlar var</div>
                <div className="text-[11px] text-[#4B5563]">{sbWarn}</div>
              </div>
            </div>
          ) : null}
        </aside>
      </div>

      {/* action bar */}
      <div className="flex shrink-0 flex-wrap items-center gap-2.5 rounded-2xl border border-slate-200/90 bg-white px-5 py-3 shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
        <div className="max-w-[200px] flex-1">
          <div className="text-[11px] text-text-muted">Doldurulma: %{progressPct}</div>
          <div className="mt-1 h-1 overflow-hidden rounded-full bg-slate-200">
            <div
              className="h-full rounded-full bg-primary transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={taslakKaydet}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-4 py-2 text-[13px] font-semibold text-text-heading shadow-sm hover:bg-slate-50"
          >
            <FileSpreadsheet className="h-3.5 w-3.5" />
            Taslak Kaydet
          </button>
          <button
            type="button"
            disabled={submitting || Boolean(duplicateRow && !justSaved)}
            onClick={() => void olustur()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-600 px-4 py-2 text-[13px] font-semibold text-white shadow-sm transition hover:opacity-95 disabled:opacity-50"
          >
            <Check className="h-3.5 w-3.5" />
            {submitting ? 'Kaydediliyor…' : 'Kasa Defterini Oluştur'}
          </button>
        </div>
      </div>

      {/* Kayıtlı defterler — aynı veri kaynağı */}
      <div className="rounded-2xl border border-slate-200/90 bg-slate-50/50 px-5 py-5 shadow-[0_4px_28px_rgba(15,23,42,0.05)] ring-1 ring-slate-200/55">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-text-heading">Kayıtlı kasa defterleri</h2>
          <button
            type="button"
            onClick={() => void load()}
            className="text-[11px] font-semibold text-primary hover:underline"
          >
            Listeyi yenile
          </button>
        </div>
        <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[600px] text-left text-[12px]">
              <thead className="border-b border-slate-200 bg-slate-50/90 text-[10px] font-bold uppercase tracking-wide text-text-muted">
                <tr>
                  <th className="px-4 py-2.5">Şirket</th>
                  <th className="px-4 py-2.5">Kasa no</th>
                  <th className="px-4 py-2.5">PB</th>
                  <th className="px-4 py-2.5">Tanım</th>
                  <th className="px-4 py-2.5">Aktif</th>
                </tr>
              </thead>
              <tbody>
                {loadingMeta ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[#9CA3AF]">
                      Yükleniyor…
                    </td>
                  </tr>
                ) : rows.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-8 text-center text-[#9CA3AF]">
                      Henüz kayıt yok.
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.id} className="border-b border-[#F3F4F6]">
                      <td className="px-4 py-2 font-mono text-[11px]">{r.company_code}</td>
                      <td className="px-4 py-2 font-mono text-[11px]">{r.journal_number}</td>
                      <td className="px-4 py-2 font-mono text-[11px]">{r.currency_code}</td>
                      <td className="px-4 py-2">{r.name}</td>
                      <td className="px-4 py-2">{r.is_active ? 'Evet' : 'Hayır'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      </div>

      {successOpen && createdRef ? (
        <div className="fixed inset-0 z-[200] flex items-center justify-center bg-[rgba(15,18,40,0.5)] p-4 backdrop-blur-[3px]">
          <div className="w-full max-w-[420px] rounded-2xl bg-white p-10 text-center shadow-xl">
            <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-full" style={{ background: G_LT }}>
              <Check className="h-8 w-8" style={{ color: G }} strokeWidth={2.5} />
            </div>
            <h2 className="text-xl font-extrabold text-[#1A1A2E]">Kasa Defteri Oluşturuldu!</h2>
            <p className="mt-1.5 text-[13px] leading-relaxed text-[#4B5563]">
              Kasa defteriniz başarıyla tanımlandı. İşlem girişine devam edebilirsiniz.
            </p>
            <div className="mx-auto mb-6 mt-4 inline-block rounded-md px-4 py-1.5 font-mono text-[15px] font-extrabold tracking-wide" style={{ background: B_LT, color: B }}>
              {createdRef.kod} · {maliYil}
            </div>
            <div className="flex flex-wrap justify-center gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setSuccessOpen(false);
                  formuTemizle();
                }}
                className="rounded-lg border-[1.5px] border-[#D1D5DB] px-4 py-2 text-[13px] font-semibold text-[#1A1A2E] hover:bg-[#F9FAFB]"
              >
                Yeni Kasa Ekle
              </button>
              <Link
                href={`/dashboard/finance-management/kasa/defter?cash_journal_id=${encodeURIComponent(createdRef.id)}`}
                className="rounded-lg px-4 py-2 text-[13px] font-semibold text-white hover:opacity-95"
                style={{ background: B }}
              >
                Kasa Defterini Aç
              </Link>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
