'use client';

/**
 * Cari Fişleri — liste ekranı (PARTNER_DEBIT / PARTNER_CREDIT / PARTNER_VIRMAN).
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" (screens-cari.jsx CariFisListesiScreen).
 *
 * Backend: listVoucherEntries — sadece PARTNER_* tipindeki fişler.
 */

import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import {
  ArrowRight,
  Ban,
  Download,
  Eye,
  FileText,
  Filter,
  Flag,
  Layers,
  MinusCircle,
  Pencil,
  Plus,
  PlusCircle,
  RefreshCw,
  Search,
  Shuffle,
  X,
} from 'lucide-react';
import {
  cancelVoucherEntry,
  listVoucherEntries,
  type VoucherEntryResponse,
} from '@/features/finance/services/voucherEntryApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';

/* ------------------------------------------------------------------ */
/* Types + Helpers                                                    */
/* ------------------------------------------------------------------ */

type CariVoucherType = 'PARTNER_DEBIT' | 'PARTNER_CREDIT' | 'PARTNER_VIRMAN';
/** 'FATURA' = satış/satınalma faturalarından doğan cari hareketler. */
type ChipKey = 'hepsi' | CariVoucherType | 'FATURA';
type KpiKey = CariVoucherType | null;
type SortKey = 'date' | 'docNo' | 'amount';
type SortDir = 'asc' | 'desc';

const TYPE_META: Record<CariVoucherType, {
  label: string; tone: 'danger' | 'success' | 'info'; icon: typeof PlusCircle; sub: string;
  stripe: string; bgChip: string; fgChip: string;
}> = {
  PARTNER_DEBIT: {
    label: 'Cari Borç',
    tone: 'danger',
    icon: PlusCircle,
    sub: 'Carinin borcunu artırır',
    stripe: 'linear-gradient(180deg,#fca5a5,#dc2626)',
    bgChip: '#fee2e2',
    fgChip: '#b91c1c',
  },
  PARTNER_CREDIT: {
    label: 'Cari Alacak',
    tone: 'success',
    icon: MinusCircle,
    sub: 'Carinin alacağını artırır',
    stripe: 'linear-gradient(180deg,#34d399,#16a34a)',
    bgChip: '#dcfce7',
    fgChip: '#15803d',
  },
  PARTNER_VIRMAN: {
    label: 'Cari Virman',
    tone: 'info',
    icon: Shuffle,
    sub: 'Cariden cariye aktarım',
    stripe: 'linear-gradient(180deg,#60a5fa,#1d4ed8)',
    bgChip: '#dbeafe',
    fgChip: '#1d4ed8',
  },
};

/** TYPE_META dışındaki (fatura kaynaklı) fişler için nötr başlık/renk. */
const NEUTRAL_META: (typeof TYPE_META)['PARTNER_DEBIT'] = {
  label: 'Cari Hareket',
  tone: 'info',
  icon: FileText,
  sub: 'Fatura kaynaklı cari hareket',
  stripe: 'linear-gradient(180deg,#a5b4fc,#4338ca)',
  bgChip: '#e0e7ff',
  fgChip: '#4338ca',
};

/** Yalnız cari modülünden düzenlenebilen (elle girilen) fiş türleri. */
function isEditableCariVoucher(voucherType: string): boolean {
  return (
    voucherType === 'PARTNER_DEBIT' ||
    voucherType === 'PARTNER_CREDIT' ||
    voucherType === 'PARTNER_VIRMAN'
  );
}

/** Cariyi alacaklandıran (bakiyeyi azaltan) fiş türleri. */
function isCreditVoucher(voucherType: string): boolean {
  return (
    voucherType === 'PARTNER_CREDIT' ||
    voucherType === 'SUPPLIER_PURCHASE_INVOICE' ||
    voucherType === 'CUSTOMER_SALES_RETURN_INVOICE'
  );
}

/** Fiş açıklaması — sistem içi marker / boş header_text yerine okunabilir metin. */
function voucherDisplayDesc(voucherType: string, headerText: string | null | undefined): string {
  const ht = (headerText || '').trim();
  if (ht.startsWith('AUTO_SUPPLIER_PURCHASE_INVOICE:')) return 'Satınalma faturası';
  if (ht.startsWith('AUTO_SUPPLIER_PURCHASE_RETURN_INVOICE:')) return 'Satınalma iade faturası';
  if (ht.startsWith('AUTO_SALES_INVOICE:')) return 'Satış faturası';
  if (ht.startsWith('AUTO_SALES_CREDIT_NOTE:')) return 'Satış iade faturası';
  if (ht) return ht;
  const map: Record<string, string> = {
    PARTNER_DEBIT: 'Cari borç fişi',
    PARTNER_CREDIT: 'Cari alacak fişi',
    PARTNER_VIRMAN: 'Cari virman',
    SUPPLIER_PURCHASE_INVOICE: 'Satınalma faturası',
    SUPPLIER_PURCHASE_RETURN_INVOICE: 'Satınalma iade faturası',
    CUSTOMER_SALES_INVOICE: 'Satış faturası',
    CUSTOMER_SALES_RETURN_INVOICE: 'Satış iade faturası',
  };
  return map[voucherType] || voucherType;
}

function num(v: string | null | undefined): number {
  if (!v) return 0;
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
}

function fmtMoney(value: number): string {
  const n = Math.abs(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${value < 0 ? '-' : ''}₺${n}`;
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.includes('T') ? iso : `${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('tr-TR');
}

function partnerLabel(p: PartnerResponse | null | undefined): string {
  if (!p) return '';
  if (p.legal_name?.trim()) return p.legal_name;
  const full = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return full || p.search_name || p.code;
}

function partnerInitials(p: PartnerResponse): string {
  const label = partnerLabel(p);
  const parts = label.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function partnerTone(p: PartnerResponse): { bg: string; fg: string } {
  const c = p.roles.is_customer;
  const s = p.roles.is_supplier;
  if (s && !c) return { bg: 'linear-gradient(135deg,#fef3c7,#fde68a)', fg: '#a16207' };
  if (c && s) return { bg: 'linear-gradient(135deg,#e0e7ff,#c7d2fe)', fg: '#4338ca' };
  return { bg: 'linear-gradient(135deg,#dbeafe,#bfdbfe)', fg: '#1d4ed8' };
}

/* ------------------------------------------------------------------ */
/* Sub-components                                                     */
/* ------------------------------------------------------------------ */

function MiniAvatar({ p, size = 20 }: { p: PartnerResponse; size?: number }) {
  const tone = partnerTone(p);
  return (
    <div
      className="grid shrink-0 place-items-center rounded-[6px] font-bold"
      style={{
        width: size,
        height: size,
        background: tone.bg,
        color: tone.fg,
        fontSize: Math.round(size * 0.45),
      }}
    >
      {partnerInitials(p)}
    </div>
  );
}

function KpiCard({
  active, onClick, label, value, count, sub, stripe,
}: {
  active: boolean;
  onClick: () => void;
  label: string;
  value: string;
  count: number;
  sub: string;
  stripe: string;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="surface-panel relative h-full overflow-hidden rounded-[14px] px-4 py-3.5 pl-5 text-left transition hover:-translate-y-0.5 hover:shadow-[0_24px_55px_rgba(8,31,72,0.10)]"
      style={{ outline: active ? '2px solid var(--primary)' : 'none', outlineOffset: '-1px' }}
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: stripe }} />
      <div className="mb-1.5 flex items-center gap-2">
        <span className="flex-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">{label}</span>
        <span className="font-mono text-[11px] text-[color:var(--ink-4)]">{count} adet</span>
      </div>
      <div className="font-mono text-[22px] font-semibold tabular-nums tracking-tight text-[color:var(--ink)]">{value}</div>
      <div className="mt-1 text-[11.5px] text-[color:var(--ink-3)]">{sub}</div>
    </button>
  );
}

function TypeBadge({ type }: { type: CariVoucherType | string }) {
  if (type === 'PARTNER_DEBIT' || type === 'PARTNER_CREDIT' || type === 'PARTNER_VIRMAN') {
    const meta = TYPE_META[type];
    const Ico = meta.icon;
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
        style={{ background: meta.bgChip, color: meta.fgChip }}
      >
        <Ico className="h-2.5 w-2.5" strokeWidth={2.4} />
        {meta.label}
      </span>
    );
  }
  // ACILIS / SUPPLIER_PURCHASE_INVOICE vb. — fallback
  const fallbackLabel =
    type === 'OPENING' || type === 'ACILIS'
      ? 'Açılış'
      : type === 'SUPPLIER_PURCHASE_INVOICE'
        ? 'Satınalma Faturası'
        : type === 'SUPPLIER_PURCHASE_RETURN_INVOICE'
          ? 'Satınalma İadesi'
          : type === 'CUSTOMER_SALES_INVOICE'
            ? 'Satış Faturası (SF)'
            : type === 'CUSTOMER_SALES_RETURN_INVOICE'
              ? 'Satış İade (SI)'
              : type;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-semibold"
      style={{ background: '#e0e7ff', color: '#4338ca' }}
    >
      <Flag className="h-2.5 w-2.5" strokeWidth={2.4} />
      {fallbackLabel}
    </span>
  );
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

function CariFisleriPageInner() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const initialChip = (searchParams.get('type') as ChipKey | null);

  const [vouchers, setVouchers] = useState<VoucherEntryResponse[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  /** Önizleme drawer'ında açık olan voucher (null → kapalı). */
  const [preview, setPreview] = useState<VoucherEntryResponse | null>(null);

  /** Fiş görüntüleme: PI fişi tedarikçi alış faturası belgesine, PIR fişi iade faturası belgesine yönlenir. */
  const openVoucher = useCallback((v: VoucherEntryResponse) => {
    /** İptal edilmiş otomatik fişlerde satınalma belgesi de silinmiş olabilir — yönlendirme yerine
     *  yerleşik önizleme drawer'ını açarak kullanıcıyı satınalmadaki "bulunmayan belge"den koru. */
    if (v.status === 'CANCELLED') {
      setPreview(v);
      return;
    }
    /** header_text marker'ından belge id'sini ayıklar (eski kayıtlarda FK yerine marker kullanılır). */
    const markerId = (prefix: string): string => {
      const ht = (v.header_text || '').trim();
      return ht.startsWith(prefix) ? ht.slice(prefix.length).trim() : '';
    };
    if (v.voucher_type === 'SUPPLIER_PURCHASE_INVOICE') {
      const receiptId = v.linked_purchase_receipt_id || markerId('AUTO_SUPPLIER_PURCHASE_INVOICE:');
      router.push(
        receiptId
          ? `/dashboard/procurement/fatura/yeni?mak=${encodeURIComponent(receiptId)}`
          : '/dashboard/procurement/listeler?tur=fatura',
      );
      return;
    }
    if (v.voucher_type === 'SUPPLIER_PURCHASE_RETURN_INVOICE') {
      const returnReceiptId =
        markerId('AUTO_SUPPLIER_PURCHASE_RETURN_INVOICE:') || v.linked_purchase_receipt_id || '';
      router.push(
        returnReceiptId
          ? `/dashboard/procurement/fatura/iade?view=${encodeURIComponent(returnReceiptId)}`
          : '/dashboard/procurement/listeler?tur=iade',
      );
      return;
    }
    setPreview(v);
  }, [router]);

  const [query, setQuery] = useState('');
  const [chip, setChip] = useState<ChipKey>(initialChip && ['PARTNER_DEBIT', 'PARTNER_CREDIT', 'PARTNER_VIRMAN'].includes(initialChip) ? initialChip : 'hepsi');
  const [kpi, setKpi] = useState<KpiKey>(null);
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'date', dir: 'desc' });

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [vlistAll, pls] = await Promise.all([
        Promise.all([
          listVoucherEntries({ status: 'APPROVED', limit: 500 }).catch(() => []),
          listVoucherEntries({ status: 'DRAFT', limit: 500 }).catch(() => []),
        ]).then(([a, b]) => [...a, ...b]),
        getPartners().catch(() => []),
      ]);
      const cariOnly = vlistAll.filter((v) =>
        v.voucher_type === 'PARTNER_DEBIT' ||
        v.voucher_type === 'PARTNER_CREDIT' ||
        v.voucher_type === 'PARTNER_VIRMAN' ||
        v.voucher_type === 'SUPPLIER_PURCHASE_INVOICE' ||
        v.voucher_type === 'SUPPLIER_PURCHASE_RETURN_INVOICE' ||
        v.voucher_type === 'CUSTOMER_SALES_INVOICE' ||
        v.voucher_type === 'CUSTOMER_SALES_RETURN_INVOICE',
      );
      setVouchers(cariOnly);
      setPartners(pls);
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { detail?: string; message?: string } } };
      setErr(ax.response?.data?.detail || ax.response?.data?.message || 'Veri yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  const partnerMap = useMemo(
    () => new Map<string, PartnerResponse>(partners.map((p) => [p.id, p])),
    [partners],
  );

  /* KPI totals */
  const totals = useMemo(() => {
    const sumByType = (t: CariVoucherType) =>
      vouchers.filter((v) => v.voucher_type === t).reduce((s, v) => s + num(v.amount_local), 0);
    const countByType = (t: CariVoucherType) =>
      vouchers.filter((v) => v.voucher_type === t).length;
    return {
      borc:        sumByType('PARTNER_DEBIT'),    borcCount:   countByType('PARTNER_DEBIT'),
      alacak:      sumByType('PARTNER_CREDIT'),   alacakCount: countByType('PARTNER_CREDIT'),
      virman:      sumByType('PARTNER_VIRMAN'),   virmanCount: countByType('PARTNER_VIRMAN'),
    };
  }, [vouchers]);

  /* Filter + sort */
  const visible = useMemo(() => {
    let list = vouchers;
    if (chip === 'FATURA') list = list.filter((v) => !isEditableCariVoucher(v.voucher_type));
    else if (chip !== 'hepsi') list = list.filter((v) => v.voucher_type === chip);
    if (kpi) list = list.filter((v) => v.voucher_type === kpi);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((v) => {
        const docNo = (v.document_number_10 ? `${v.series_code}-${v.document_number_10}` : v.series_code).toLowerCase();
        const desc = (v.header_text || '').toLowerCase();
        const p1 = v.partner_id ? partnerMap.get(v.partner_id) : null;
        const p2 = v.counterparty_partner_id ? partnerMap.get(v.counterparty_partner_id) : null;
        return docNo.includes(q) || desc.includes(q) ||
               partnerLabel(p1).toLowerCase().includes(q) ||
               partnerLabel(p2).toLowerCase().includes(q);
      });
    }
    const arr = [...list];
    arr.sort((a, b) => {
      let cmp = 0;
      if (sort.key === 'date') cmp = (a.document_date || '').localeCompare(b.document_date || '');
      else if (sort.key === 'amount') cmp = num(a.amount_local) - num(b.amount_local);
      else if (sort.key === 'docNo') {
        const an = a.document_number_10 || '';
        const bn = b.document_number_10 || '';
        cmp = an.localeCompare(bn);
      }
      return sort.dir === 'asc' ? cmp : -cmp;
    });
    return arr;
  }, [vouchers, chip, kpi, query, sort, partnerMap]);

  /* Chip counts */
  const chipCounts = useMemo(() => ({
    hepsi:           vouchers.length,
    PARTNER_DEBIT:   totals.borcCount,
    PARTNER_CREDIT:  totals.alacakCount,
    PARTNER_VIRMAN:  totals.virmanCount,
    FATURA:          vouchers.length - totals.borcCount - totals.alacakCount - totals.virmanCount,
  }), [vouchers.length, totals]);

  function toggleSort(key: SortKey) {
    setSort((s) => ({ key, dir: s.key === key && s.dir === 'asc' ? 'desc' : 'asc' }));
  }

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      {/* Page banner */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">Cari Yönetimi</div>
            <h1 className="mt-1.5 flex items-center gap-2.5 text-[26px] font-semibold leading-tight tracking-tight text-white">
              <Layers className="h-6 w-6 opacity-80" /> Cari fişleri
            </h1>
            <p className="mt-2 max-w-2xl text-[13px] leading-[1.55] text-white/80">
              Nakit akışı olmadan cari bakiyeyi düzenleyen fişler: borç tahakkuku, alacak iadesi, virman ve
              açılış kayıtları. Faiz, iskonto, mahsup ve düzeltme işlemleri buradan yönetilir.
            </p>
            <div className="mt-3 flex flex-wrap gap-5 text-white/80">
              <Stat label="Toplam kayıt" value={String(vouchers.length)} />
              <Stat label="Bu ay" value={String(
                vouchers.filter((v) => {
                  const d = new Date(v.document_date || '');
                  const now = new Date();
                  return d.getMonth() === now.getMonth() && d.getFullYear() === now.getFullYear();
                }).length,
              )} />
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <button
              type="button"
              disabled
              title="Excel dışa aktarım yakında"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/20 bg-white/10 px-3 text-[13px] font-medium text-white backdrop-blur disabled:opacity-50"
            >
              <Download className="h-3.5 w-3.5" /> Excel
            </button>
            <Link
              href="/dashboard/cari/fis-yarat"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] transition hover:-translate-y-px hover:shadow-[0_12px_28px_rgba(0,0,0,0.20)]"
            >
              <Plus className="h-3.5 w-3.5" /> Yeni Cari Fiş
            </Link>
          </div>
        </div>
      </div>

      {/* KPI cards */}
      <div className="grid gap-3 grid-cols-[repeat(auto-fill,minmax(280px,1fr))]">
        <KpiCard
          active={kpi === 'PARTNER_DEBIT'}
          onClick={() => setKpi(kpi === 'PARTNER_DEBIT' ? null : 'PARTNER_DEBIT')}
          label="Cari Borç Fişi"
          value={fmtMoney(totals.borc)}
          count={totals.borcCount}
          sub="Carinin borcunu artırır"
          stripe={TYPE_META.PARTNER_DEBIT.stripe}
        />
        <KpiCard
          active={kpi === 'PARTNER_CREDIT'}
          onClick={() => setKpi(kpi === 'PARTNER_CREDIT' ? null : 'PARTNER_CREDIT')}
          label="Cari Alacak Fişi"
          value={fmtMoney(totals.alacak)}
          count={totals.alacakCount}
          sub="Carinin alacağını artırır"
          stripe={TYPE_META.PARTNER_CREDIT.stripe}
        />
        <KpiCard
          active={kpi === 'PARTNER_VIRMAN'}
          onClick={() => setKpi(kpi === 'PARTNER_VIRMAN' ? null : 'PARTNER_VIRMAN')}
          label="Cari Virman"
          value={fmtMoney(totals.virman)}
          count={totals.virmanCount}
          sub="Cariden cariye aktarım"
          stripe={TYPE_META.PARTNER_VIRMAN.stripe}
        />
      </div>

      {/* Toolbar */}
      <div className="surface-panel flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-[color:var(--ink-4)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Belge no, cari veya açıklama ara…"
            className="block w-full rounded-[10px] border border-border bg-white px-3 py-2 pl-9 text-[13px] outline-none focus:border-primary focus:ring-2 focus:ring-primary/15"
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'hepsi' as const,          label: 'Hepsi' },
            { id: 'PARTNER_DEBIT' as const,  label: 'Borç' },
            { id: 'PARTNER_CREDIT' as const, label: 'Alacak' },
            { id: 'PARTNER_VIRMAN' as const, label: 'Virman' },
            { id: 'FATURA' as const,         label: 'Fatura' },
          ]).map((c) => {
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
                <span className="font-mono text-[10.5px] opacity-70">{chipCounts[c.id]}</span>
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
      </div>

      {err && <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">{err}</div>}

      {/* Table */}
      <div className="surface-panel overflow-hidden rounded-[14px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-[13px]">
            <thead className="border-b border-border-soft" style={{ background: 'rgba(248,251,255,0.7)' }}>
              <tr>
                <th
                  className="px-4 py-3 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)] cursor-pointer"
                  onClick={() => toggleSort('date')}
                >
                  Tarih {sort.key === 'date' && (sort.dir === 'asc' ? '↑' : '↓')}
                </th>
                <th
                  className="px-4 py-3 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)] cursor-pointer"
                  onClick={() => toggleSort('docNo')}
                >
                  Belge No {sort.key === 'docNo' && (sort.dir === 'asc' ? '↑' : '↓')}
                </th>
                <th className="px-4 py-3 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">Fiş Tipi</th>
                <th className="px-4 py-3 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]">Cari / Açıklama</th>
                <th
                  className="px-4 py-3 text-right text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)] cursor-pointer"
                  onClick={() => toggleSort('amount')}
                >
                  Tutar {sort.key === 'amount' && (sort.dir === 'asc' ? '↑' : '↓')}
                </th>
                <th className="w-12 px-4 py-3" />
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-4)]">Yükleniyor…</td></tr>
              ) : visible.length === 0 ? (
                <tr><td colSpan={6} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-4)]">Cari fişi bulunamadı.</td></tr>
              ) : (
                visible.map((v, i) => {
                  const docNo = v.document_number_10 ? `${v.series_code}-${v.document_number_10}` : v.series_code;
                  const p1 = v.partner_id ? partnerMap.get(v.partner_id) : null;
                  const p2 = v.counterparty_partner_id ? partnerMap.get(v.counterparty_partner_id) : null;
                  const desc = voucherDisplayDesc(v.voucher_type, v.header_text);
                  const isCredit = isCreditVoucher(v.voucher_type);
                  return (
                    <tr
                      key={v.id}
                      onClick={() => openVoucher(v)}
                      className="row-hover border-b border-border-soft last:border-b-0 cursor-pointer transition-colors"
                      style={{ background: i % 2 === 1 ? 'rgba(248,251,255,0.4)' : '#fff' }}
                    >
                      <td className="px-4 py-2.5 font-mono text-[12.5px] text-[color:var(--ink-2)]">{fmtDate(v.document_date)}</td>
                      <td className="px-4 py-2.5 font-mono text-[12px] text-[color:var(--ink-3)]">{docNo}</td>
                      <td className="px-4 py-2.5"><TypeBadge type={v.voucher_type} /></td>
                      <td className="px-4 py-2.5">
                        <div className="min-w-0">
                          <div className="mb-0.5 flex flex-wrap items-center gap-2">
                            {p1 && (
                              <>
                                <MiniAvatar p={p1} />
                                <span className="inline-flex shrink-0 items-center rounded-md bg-[color:var(--neutral-soft,#f1f5f9)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[color:var(--ink-2)]">
                                  {p1.code}
                                </span>
                                <span className="max-w-[170px] truncate text-[12.5px] font-medium text-[color:var(--ink)]">{partnerLabel(p1)}</span>
                              </>
                            )}
                            {p2 && (
                              <>
                                <ArrowRight className="h-3 w-3 shrink-0 text-[color:var(--ink-4)]" />
                                <MiniAvatar p={p2} />
                                <span className="inline-flex shrink-0 items-center rounded-md bg-[color:var(--neutral-soft,#f1f5f9)] px-1.5 py-px font-mono text-[10.5px] font-semibold text-[color:var(--ink-2)]">
                                  {p2.code}
                                </span>
                                <span className="max-w-[170px] truncate text-[12.5px] font-medium text-[color:var(--ink)]">{partnerLabel(p2)}</span>
                              </>
                            )}
                          </div>
                          <div className="truncate text-[12px] text-[color:var(--ink-3)]">{desc}</div>
                        </div>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span
                          className="font-mono text-[14px] font-semibold tabular-nums"
                          style={{ color: isCredit ? 'var(--success)' : 'var(--ink)' }}
                        >
                          {isCredit ? '+' : ''}{fmtMoney(num(v.amount_local))}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <button
                          type="button"
                          title="Belge önizleme"
                          onClick={(e) => {
                            e.stopPropagation();
                            openVoucher(v);
                          }}
                          className="grid h-7 w-7 place-items-center rounded-md border border-border-soft bg-white text-[color:var(--ink-3)] hover:border-primary/30 hover:text-primary"
                        >
                          <Eye className="h-3.5 w-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <div className="flex items-center justify-between border-t border-border-soft bg-white/40 px-4 py-2.5 text-[12px] text-[color:var(--ink-3)]">
          <span>Toplam {visible.length} kayıt</span>
        </div>
      </div>

      {preview ? (
        <VoucherPreviewDrawer
          voucher={preview}
          partnerMap={partnerMap}
          onClose={() => setPreview(null)}
          onEdit={() => {
            router.push(`/dashboard/cari/fis-yarat?entry_id=${preview.id}`);
          }}
          onCancelled={async () => {
            setPreview(null);
            await load();
          }}
          onError={(m) => setErr(m)}
        />
      ) : null}
    </div>
  );
}

/* ============================ Voucher Preview Drawer ============================ */

function VoucherPreviewDrawer({
  voucher,
  partnerMap,
  onClose,
  onEdit,
  onCancelled,
  onError,
}: {
  voucher: VoucherEntryResponse;
  partnerMap: Map<string, PartnerResponse>;
  onClose: () => void;
  onEdit: () => void;
  onCancelled: () => Promise<void> | void;
  onError: (msg: string) => void;
}) {
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [busy, setBusy] = useState(false);

  // ESC ile kapat
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const docNo = voucher.document_number_10
    ? `${voucher.series_code}-${voucher.document_number_10}`
    : voucher.series_code;
  const meta = (TYPE_META as Record<string, typeof TYPE_META.PARTNER_DEBIT>)[voucher.voucher_type] ?? NEUTRAL_META;
  const p1 = voucher.partner_id ? partnerMap.get(voucher.partner_id) : null;
  const p2 = voucher.counterparty_partner_id ? partnerMap.get(voucher.counterparty_partner_id) : null;
  const desc = voucherDisplayDesc(voucher.voucher_type, voucher.header_text);
  const amt = num(voucher.amount_local);
  const isCancelled = voucher.status === 'CANCELLED';
  const isDraft = voucher.status === 'DRAFT';

  async function handleCancel() {
    if (busy) return;
    setBusy(true);
    try {
      await cancelVoucherEntry(voucher.id);
      await onCancelled();
    } catch (e: unknown) {
      type AxLike = { response?: { data?: { detail?: string; message?: string } } };
      const ax = e as AxLike;
      onError(
        ax.response?.data?.detail ||
          ax.response?.data?.message ||
          (e instanceof Error ? e.message : 'Fiş iptal edilemedi.'),
      );
    } finally {
      setBusy(false);
    }
  }

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div
      className="fixed inset-0 z-[9999] flex"
      role="dialog"
      aria-labelledby="voucher-preview-title"
      aria-modal="true"
    >
      <div
        className="flex-1 bg-black/35 backdrop-blur-sm"
        onClick={onClose}
        aria-hidden
      />
      <div className="flex h-screen w-full max-w-[min(640px,95vw)] flex-col overflow-y-auto bg-white shadow-[0_24px_60px_rgba(8,31,72,0.14)]">
        {/* Header */}
        <div className="flex items-start gap-3 border-b border-border-soft px-5 py-4">
          <div
            aria-hidden
            className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px]"
            style={{ background: meta.bgChip, color: meta.fgChip }}
          >
            <meta.icon className="h-4 w-4" />
          </div>
          <div className="min-w-0 flex-1">
            <div className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              {docNo}
            </div>
            <h2
              id="voucher-preview-title"
              className="mt-0.5 break-words text-[16px] font-semibold leading-tight text-[color:var(--ink)]"
            >
              {meta === NEUTRAL_META ? voucherDisplayDesc(voucher.voucher_type, null) : meta.label}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg text-[color:var(--ink-3)] hover:bg-slate-100"
            aria-label="Kapat"
          >
            <X size={16} />
          </button>
        </div>

        {/* Status banner */}
        {isCancelled ? (
          <div className="border-b border-border-soft bg-red-50 px-5 py-2 text-[12px] text-red-800">
            Bu fiş <strong>iptal edilmiş</strong>. Görüntüleme amaçlıdır.
          </div>
        ) : isDraft ? (
          <div className="border-b border-border-soft bg-amber-50 px-5 py-2 text-[12px] text-amber-900">
            Bu fiş <strong>taslak</strong> — belge numarası henüz atanmadı.
          </div>
        ) : null}

        {/* Amount hero */}
        <div
          className="border-b border-border-soft px-5 py-5"
          style={{ background: 'linear-gradient(180deg, rgba(232,244,255,0.5), transparent)' }}
        >
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
            Tutar
          </div>
          <div
            className="mt-1 font-mono text-[30px] font-bold tracking-tight"
            style={{ color: isCreditVoucher(voucher.voucher_type) ? 'var(--success)' : 'var(--ink)' }}
          >
            {isCreditVoucher(voucher.voucher_type) ? '+' : ''}
            {fmtMoney(amt)}
          </div>
          <div className="mt-1 text-[12px] text-[color:var(--ink-3)]">
            {voucher.currency_code}
            {voucher.fx_rate && Number(voucher.fx_rate) !== 1
              ? ` · kur ${voucher.fx_rate}`
              : ''}
          </div>
        </div>

        {/* Key details */}
        <div className="border-b border-border-soft px-5 py-4">
          <div className="grid gap-x-5 gap-y-3 grid-cols-[repeat(auto-fit,minmax(140px,1fr))]">
            <KV label="Belge Tarihi" mono value={fmtDate(voucher.document_date)} />
            <KV
              label="Vade Tarihi"
              mono
              value={voucher.due_date ? fmtDate(voucher.due_date) : '—'}
            />
            <KV label="Belge No" mono value={docNo} />
            <KV label="Mali Yıl" mono value={String(voucher.fiscal_year)} />
            <KV
              label="Borç / Alacak"
              value={voucher.dc_indicator === 'A' ? 'A — Alacak' : voucher.dc_indicator === 'B' ? 'B — Borç' : '—'}
            />
            <KV
              label="Durum"
              value={
                voucher.status === 'APPROVED'
                  ? 'Onaylı'
                  : voucher.status === 'DRAFT'
                    ? 'Taslak'
                    : 'İptal'
              }
            />
          </div>
        </div>

        {/* Partner(s) */}
        <div className="border-b border-border-soft px-5 py-4">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
            {voucher.voucher_type === 'PARTNER_VIRMAN' ? 'Kaynak → Hedef' : 'Cari'}
          </div>
          <div className="flex flex-col gap-2">
            {p1 ? <PartnerRow p={p1} /> : <span className="text-[12px] text-[color:var(--ink-3)]">—</span>}
            {p2 ? (
              <>
                <div className="mx-auto my-1 text-[color:var(--ink-4)]">↓</div>
                <PartnerRow p={p2} />
              </>
            ) : null}
          </div>
        </div>

        {/* Description */}
        {desc ? (
          <div className="border-b border-border-soft px-5 py-4">
            <div className="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              Açıklama
            </div>
            <div className="rounded-[10px] bg-amber-50/60 px-3 py-2 text-[12.5px] text-[color:var(--ink)] ring-1 ring-amber-200/40">
              {desc}
            </div>
          </div>
        ) : null}

        {/* Actions */}
        {!isCancelled ? (
          <div className="px-5 py-4">
            <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              İşlemler
            </div>
            {!confirmCancel ? (
              <div className="flex flex-wrap gap-2">
                {/* Cari fiş formu yalnız PARTNER_* türlerini düzenleyebilir; fatura
                    kaynaklı fişler açıldığında tür sessizce cari borca dönüşürdü. */}
                {isEditableCariVoucher(voucher.voucher_type) ? (
                  <button
                    type="button"
                    onClick={onEdit}
                    className="inline-flex items-center gap-2 rounded-[10px] bg-gradient-to-r from-primary to-[#0a3f8e] px-3 py-2 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.30)]"
                  >
                    <Pencil size={13} /> Düzenle
                  </button>
                ) : null}
                <button
                  type="button"
                  onClick={() => setConfirmCancel(true)}
                  className="inline-flex items-center gap-2 rounded-[10px] border border-red-200 bg-white px-3 py-2 text-[13px] font-medium text-red-700 hover:bg-red-50"
                >
                  <Ban size={13} /> Fişi İptal Et
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="inline-flex items-center gap-2 rounded-[10px] border border-border bg-white px-3 py-2 text-[13px] font-medium text-[color:var(--ink-2)] hover:bg-slate-50"
                >
                  Kapat
                </button>
              </div>
            ) : (
              <div className="rounded-[12px] border border-red-200 bg-red-50 px-4 py-3">
                <div className="text-[12.5px] font-semibold text-red-800">
                  Fişi iptal etmek istediğinize emin misiniz?
                </div>
                <div className="mt-1 text-[11.5px] text-red-700">
                  İptal edilen fişler cari bakiyesine etki etmez ancak listede kalır.
                </div>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void handleCancel()}
                    className="inline-flex items-center gap-1.5 rounded-[10px] bg-red-600 px-3 py-2 text-[12.5px] font-semibold text-white shadow-[0_8px_18px_rgba(220,38,38,0.30)] disabled:opacity-50"
                  >
                    <Ban size={13} /> {busy ? 'İptal ediliyor…' : 'Evet, iptal et'}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setConfirmCancel(false)}
                    className="inline-flex items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 py-2 text-[12.5px] font-medium text-[color:var(--ink-2)] hover:bg-slate-50 disabled:opacity-50"
                  >
                    Vazgeç
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="px-5 py-4">
            <button
              type="button"
              onClick={onClose}
              className="w-full inline-flex justify-center items-center gap-2 rounded-[10px] border border-border bg-white px-3 py-2 text-[13px] font-medium text-[color:var(--ink-2)] hover:bg-slate-50"
            >
              Kapat
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function PartnerRow({ p }: { p: PartnerResponse }) {
  return (
    <div className="flex items-center gap-2.5 rounded-[10px] border border-border-soft bg-[rgba(248,251,255,0.6)] px-3 py-2">
      <MiniAvatar p={p} />
      <div className="min-w-0 flex-1">
        <div className="truncate text-[12.5px] font-semibold text-[color:var(--ink)]">
          {partnerLabel(p)}
        </div>
        <div className="text-[11px] text-[color:var(--ink-3)]">
          {p.code}
          {p.tax_id ? ` · VKN ${p.tax_id}` : ''}
        </div>
      </div>
      <Link
        href={`/dashboard/cari/goruntule/${p.id}`}
        className="inline-flex items-center gap-1 text-[11px] font-medium text-[color:var(--primary)] hover:underline"
      >
        Detay <ArrowRight className="h-3 w-3" />
      </Link>
    </div>
  );
}

function KV({
  label,
  value,
  mono,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="min-w-0">
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
        {label}
      </div>
      <div className={`mt-0.5 break-words text-[13px] font-semibold text-[color:var(--ink)] ${mono ? 'font-mono tabular-nums' : ''}`}>
        {value}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/55">{label}</div>
      <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-white">{value}</div>
    </div>
  );
}

export default function CariFisleriPage() {
  return (
    <Suspense fallback={<div className="p-6 text-[color:var(--ink-3)]">Yükleniyor…</div>}>
      <CariFisleriPageInner />
    </Suspense>
  );
}
