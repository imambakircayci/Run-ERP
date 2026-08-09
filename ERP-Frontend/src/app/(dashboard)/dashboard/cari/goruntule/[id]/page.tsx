'use client';

/**
 * Cari Detay — header card + 5 tab (ekstre / çekler / faturalar / yaşlandırma / bilgi)
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" (sap/project/app/screens-cari.jsx, CariDetayScreen).
 *
 * Backend:
 *  - ✅ getPartner(id)                       → cari detayı
 *  - ✅ getPartnerVoucherBalanceSummary(id)  → borç/alacak/bakiye
 *  - ✅ getPartnerVoucherBalanceLines(id)    → ekstre satırları (borç/alacak/net)
 *  - ✅ listChecks({ partner_id: id })       → cariye ait çekler
 *  - ⚠️ Faturalar, vade yaşlandırma         → backend henüz yok; tab boş-durum gösteriyor
 */

import { useCallback, useEffect, useMemo, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import {
  ArrowLeft,
  Building2,
  Clock,
  FileSpreadsheet,
  FileText,
  Mail,
  MapPin,
  MinusCircle,
  Pencil,
  Phone,
  PlusCircle,
  Receipt,
  RefreshCw,
  User,
} from 'lucide-react';
import {
  getPartner,
  getPartnerVoucherBalanceLines,
  getPartnerVoucherBalanceSummary,
  patchPartner,
  type PartnerVoucherBalanceLine,
} from '@/features/partners/services/partnerApi';
import { listChecks, type CheckRow, type CheckStatus } from '@/features/cek/services/checkApi';
import ConfirmDialog from '@/components/ui/ConfirmDialog';
import { FlashToast } from '@/components/ui/FlashToast';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

function fmtMoney(value: number | string): string {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return '—';
  const sign = n < 0 ? '-' : '';
  return `${sign}₺${Math.abs(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso.includes('T') ? iso : `${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('tr-TR');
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

function partnerInitials(p: PartnerResponse): string {
  const label = partnerLabel(p);
  const parts = label.split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

type PType = 'musteri' | 'tedarikci' | 'mixed';
function classifyPartner(p: PartnerResponse): PType {
  const c = p.roles.is_customer;
  const s = p.roles.is_supplier;
  if (c && s) return 'mixed';
  if (s) return 'tedarikci';
  return 'musteri';
}

/* ------------------------------------------------------------------ */
/* Yaşlandırma — Yaşlandırma Raporu ile birebir aynı mantık            */
/* (bkz. cari/yaslandirma/page.tsx: daysDiff + BUCKETS)                */
/* ------------------------------------------------------------------ */

/** Bugünün tarihi ISO (yyyy-mm-dd), lokal takvim gününe göre. */
function todayIso(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** İki gün arasındaki tam gün farkı (timezone-free). +N → due geçmiş, −N → gelecekte. */
function daysDiff(anchor: string, dueOrDoc: string): number {
  const a = new Date(`${anchor}T00:00:00Z`).getTime();
  const d = new Date(`${dueOrDoc}T00:00:00Z`).getTime();
  if (!Number.isFinite(a) || !Number.isFinite(d)) return 0;
  return Math.round((a - d) / 86_400_000);
}

type AgingBucketMeta = {
  key: string;
  label: string;
  side: 'past' | 'current' | 'future';
  match: (diff: number) => boolean;
  color: string;
};

const AGING_BUCKETS: AgingBucketMeta[] = [
  { key: 'past_90p',     label: '90+ gün geçmiş',  side: 'past',    match: (d) => d > 90,              color: '#7f1d1d' },
  { key: 'past_61_90',   label: '61-90 gün geçmiş', side: 'past',    match: (d) => d > 60 && d <= 90,   color: '#b91c1c' },
  { key: 'past_31_60',   label: '31-60 gün geçmiş', side: 'past',    match: (d) => d > 30 && d <= 60,   color: '#dc2626' },
  { key: 'past_1_30',    label: '1-30 gün geçmiş',  side: 'past',    match: (d) => d > 0 && d <= 30,    color: '#ea580c' },
  { key: 'current',      label: 'Bugün vadeli',     side: 'current', match: (d) => d === 0,             color: '#0f766e' },
  { key: 'future_1_30',  label: '1-30 gün sonra',   side: 'future',  match: (d) => d < 0 && d >= -30,   color: '#1d4ed8' },
  { key: 'future_31_60', label: '31-60 gün sonra',  side: 'future',  match: (d) => d < -30 && d >= -60, color: '#1e40af' },
  { key: 'future_61_90', label: '61-90 gün sonra',  side: 'future',  match: (d) => d < -60 && d >= -90, color: '#1e3a8a' },
  { key: 'future_90p',   label: '90+ gün sonra',    side: 'future',  match: (d) => d < -90,             color: '#312e81' },
];

const STATUS_META: Record<CheckStatus, { label: string; bg: string; fg: string; dot: string }> = {
  portfoy:     { label: 'Portföyde',     bg: '#dbeafe', fg: '#1d4ed8', dot: '#3b82f6' },
  ibrazda:     { label: 'Bankada',       bg: '#fef3c7', fg: '#a16207', dot: '#f59e0b' },
  tahsil:      { label: 'Tahsil edildi', bg: '#dcfce7', fg: '#15803d', dot: '#22c55e' },
  karsiliksiz: { label: 'Karşılıksız',   bg: '#fee2e2', fg: '#b91c1c', dot: '#ef4444' },
  ciro:        { label: 'Ciro edildi',   bg: '#f1f5f9', fg: '#475569', dot: '#64748b' },
};

const BANK_NAMES: Record<string, string> = {
  TGBAT: 'Garanti BBVA',
  AKBKT: 'Akbank',
  ISBKT: 'İş Bankası',
  YAPIT: 'Yapı Kredi',
  TEBUT: 'TEB',
  DENIT: 'DenizBank',
  TCZBT: 'Ziraat Bankası',
  TRHBT: 'Halkbank',
};

/* ------------------------------------------------------------------ */
/* Voucher type → kind dot meta                                       */
/* ------------------------------------------------------------------ */

/** Ekstre açıklaması — sistem içi marker / boş header_text yerine okunabilir metin. */
function voucherDisplayDesc(voucherType: string, headerText?: string | null): string {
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

const TAH_META = { bg: '#dcfce7', fg: '#15803d', label: 'TAH' };
const ODM_META = { bg: 'var(--primary-soft)', fg: 'var(--primary-strong)', label: 'ÖDM' };

/**
 * `isDebit` = satırın cari kenarı borç mu (borc_local > 0). CASH_RECEIPT /
 * BANK_PAYMENT her iki yönde de kullanıldığı için tür tek başına yeterli değil;
 * yön satırın borç/alacak kenarından okunur.
 */
function voucherKindMeta(
  voucherType: string,
  headerText?: string | null,
  isDebit?: boolean,
): { bg: string; fg: string; label: string } {
  /** HTML mock: AÇL / FAT / ÇEK / TAH / ÖDM / K.S. / VRM / MAS */
  const ht = (headerText || '').toLowerCase();
  if (ht.includes('açılış') || ht.includes('acilis')) return { bg: '#f1f5f9', fg: '#64748b', label: 'AÇL' };
  if (ht.includes('karşılıksız') || ht.includes('karsiliksiz')) return { bg: '#fee2e2', fg: '#b91c1c', label: 'K.S.' };
  if (ht.includes('çek') || ht.includes('cek')) return { bg: '#fef3c7', fg: '#a16207', label: 'ÇEK' };
  switch (voucherType) {
    case 'CASH_RECEIPT':
    case 'BANK_PAYMENT':
      return isDebit ? ODM_META : TAH_META;
    case 'PARTNER_CREDIT':
      return TAH_META;
    case 'PARTNER_DEBIT':
      return ODM_META;
    case 'PARTNER_VIRMAN':
    case 'VIRMAN_CASH_BANK':
      return { bg: '#dbeafe', fg: '#1d4ed8', label: 'VRM' };
    case 'EXPENSE':
      return { bg: '#fef3c7', fg: '#a16207', label: 'MAS' };
    case 'SUPPLIER_PURCHASE_INVOICE':
      return { bg: '#dbeafe', fg: '#1d4ed8', label: 'FAT' };
    case 'CUSTOMER_SALES_INVOICE':
      return { bg: 'var(--primary-soft)', fg: 'var(--primary-strong)', label: 'SF' };
    case 'CUSTOMER_SALES_RETURN_INVOICE':
      return { bg: '#dcfce7', fg: '#15803d', label: 'SI' };
    default:
      return { bg: '#f1f5f9', fg: '#64748b', label: '—' };
  }
}

/* ------------------------------------------------------------------ */
/* Page                                                               */
/* ------------------------------------------------------------------ */

type TabKey = 'ekstre' | 'cekler' | 'faturalar' | 'yaslandirma' | 'bilgi';

export default function CariDetailPage() {
  const params = useParams();
  const router = useRouter();
  const id = typeof params.id === 'string' ? params.id : '';

  const [partner, setPartner] = useState<PartnerResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [actionError, setActionError] = useState('');

  const [balance, setBalance] = useState<{ borc: string; alacak: string; bakiye: string } | null>(null);
  const [ledger, setLedger] = useState<PartnerVoucherBalanceLine[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [checks, setChecks] = useState<CheckRow[]>([]);
  const [checksLoading, setChecksLoading] = useState(false);

  const [tab, setTab] = useState<TabKey>('ekstre');
  const [confirmState, setConfirmState] = useState<{
    title: string; description: string; confirmLabel: string; tone: 'primary' | 'danger';
    nextStatus: 'ACTIVE' | 'PASSIVE';
  } | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const reload = useCallback(async () => {
    if (!id) { setLoading(false); setLoadError('Geçersiz adres.'); return; }
    setLoading(true);
    setLoadError('');
    try {
      const p = await getPartner(id);
      setPartner(p);
    } catch {
      setPartner(null);
      setLoadError('Cari kaydı yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => { void reload(); }, [reload]);

  /** Balance summary */
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    getPartnerVoucherBalanceSummary(id)
      .then((rows) => {
        if (cancelled) return;
        const hit = rows[0];
        setBalance(hit
          ? { borc: hit.borc_total, alacak: hit.alacak_total, bakiye: hit.bakiye }
          : { borc: '0', alacak: '0', bakiye: '0' });
      })
      .catch(() => { if (!cancelled) setBalance(null); });
    return () => { cancelled = true; };
  }, [id]);

  /** Ekstre — hem ekstre sekmesi hem başlık istatistikleri ve yaşlandırma sekmesi bunu kullanır. */
  useEffect(() => {
    if (!id) return;
    let cancelled = false;
    setLedgerLoading(true);
    getPartnerVoucherBalanceLines(id)
      .then((rows) => { if (!cancelled) setLedger(rows); })
      .catch(() => { if (!cancelled) setLedger([]); })
      .finally(() => { if (!cancelled) setLedgerLoading(false); });
    return () => { cancelled = true; };
  }, [id]);

  /** Çekler */
  useEffect(() => {
    if (!id || tab !== 'cekler') return;
    let cancelled = false;
    setChecksLoading(true);
    listChecks({ partner_id: id })
      .then((rows) => { if (!cancelled) setChecks(rows); })
      .catch(() => { if (!cancelled) setChecks([]); })
      .finally(() => { if (!cancelled) setChecksLoading(false); });
    return () => { cancelled = true; };
  }, [id, tab]);

  async function handleConfirmAction() {
    if (!partner || !confirmState) return;
    setConfirmLoading(true);
    setActionError('');
    try {
      const updated = await patchPartner(partner.id, { status: confirmState.nextStatus });
      setPartner(updated);
      setConfirmState(null);
    } catch (error) {
      setActionError(getAxiosErrorMessage(error, 'Durum güncellenemedi.'));
    } finally {
      setConfirmLoading(false);
    }
  }

  /**
   * Ekstre satırlarına kümülatif bakiye ekle. API newest-first sıralı geliyor
   * (`document_date.desc()`); kümülatif bakiye en eski hareketten başlayıp en
   * yeniye doğru birikmeli (en yeni satır = güncel toplam). Bu yüzden diziyi
   * sondan başa tarayıp running değerini hesaplar, görüntü sırasını korur.
   */
  const ledgerView = useMemo(() => {
    const runnings = new Array<number>(ledger.length);
    let running = 0;
    for (let i = ledger.length - 1; i >= 0; i--) {
      running += num(ledger[i].borc_local) - num(ledger[i].alacak_local);
      runnings[i] = running;
    }
    return ledger.map((r, i) => ({ ...r, running: runnings[i] }));
  }, [ledger]);

  /**
   * Ortalama vade (gün) — vade tarihi olan hareketlerde (vade − belge tarihi) ortalaması.
   * Vadeli hareket yoksa null döner; UI "—" gösterir (eskiden sabit "42" yazıyordu).
   */
  const { avgTermDays, termSampleCount } = useMemo(() => {
    const spans: number[] = [];
    for (const r of ledger) {
      if (!r.due_date) continue;
      const d = daysDiff(r.due_date, r.document_date);
      if (Number.isFinite(d)) spans.push(d);
    }
    if (spans.length === 0) return { avgTermDays: null as number | null, termSampleCount: 0 };
    const avg = Math.round(spans.reduce((a, b) => a + b, 0) / spans.length);
    return { avgTermDays: avg, termSampleCount: spans.length };
  }, [ledger]);

  /**
   * Vade yaşlandırma — Yaşlandırma Raporu ile **birebir aynı** dilim mantığı
   * (due_date yoksa document_date; anchor = bugün). Aynı cari iki ekranda
   * farklı dilimde görünmemeli.
   */
  const agingBuckets = useMemo(() => {
    const anchor = todayIso();
    const out = AGING_BUCKETS.map((b) => ({ ...b, value: 0 }));
    for (const r of ledger) {
      const signed = num(r.borc_local) - num(r.alacak_local);
      if (signed === 0) continue;
      const diff = daysDiff(anchor, r.due_date?.trim() || r.document_date);
      const hit = out.find((b) => b.match(diff)) ?? out[out.length - 1];
      hit.value += signed;
    }
    return out;
  }, [ledger]);

  const { agingTotal, agingOverdue, agingFuture, agingMax } = useMemo(() => {
    let total = 0;
    let overdue = 0;
    let future = 0;
    let max = 0;
    for (const b of agingBuckets) {
      total += b.value;
      if (b.side === 'past') overdue += b.value;
      else future += b.value;
      max = Math.max(max, Math.abs(b.value));
    }
    return { agingTotal: total, agingOverdue: overdue, agingFuture: future, agingMax: max };
  }, [agingBuckets]);

  if (loading) {
    return (
      <div className="page-enter rounded-[14px] border border-border-soft bg-white p-8 text-center text-[color:var(--ink-3)]">
        Yükleniyor…
      </div>
    );
  }

  if (loadError || !partner) {
    return (
      <div className="page-enter space-y-4">
        <Link
          href="/dashboard/cari"
          className="inline-flex items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
        >
          <ArrowLeft size={14} /> Cari listesine dön
        </Link>
        <p className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {loadError || 'Kayıt bulunamadı.'}
        </p>
      </div>
    );
  }

  const pType = classifyPartner(partner);
  const balVal = balance ? num(balance.bakiye) : 0;
  const isAlacak = balVal >= 0;

  /**
   * Bakiye etiketi hem işareti hem cari tipini yansıtır.
   * (Önceden yalnız işarete bakıyordu; tedarikçide "Alacak Bakiyesi" bağlamsız kalıyordu.)
   */
  const balanceLabel = (() => {
    const side = isAlacak ? 'Alacak' : 'Borç';
    if (pType === 'musteri') return `${side} Bakiyesi (Müşteri)`;
    if (pType === 'tedarikci') return `${side} Bakiyesi (Tedarikçi)`;
    return `${side} Bakiyesi (Karma)`;
  })();

  const avatarTone =
    pType === 'musteri'
      ? { bg: 'linear-gradient(135deg,#dbeafe,#bfdbfe)', fg: '#1d4ed8' }
      : pType === 'tedarikci'
        ? { bg: 'linear-gradient(135deg,#fef3c7,#fde68a)', fg: '#a16207' }
        : { bg: 'linear-gradient(135deg,#e0e7ff,#c7d2fe)', fg: '#4338ca' };

  /**
   * Açık çek = portföydeki + ibrazdaki çekler. Alınan ve verilen çekler ters yönlü
   * olduğundan toplanamaz; net gösterilir, kırılım alt satırda verilir.
   */
  const openChecks = checks.filter((c) => c.status === 'portfoy' || c.status === 'ibrazda');
  const openCheckIn = openChecks
    .filter((c) => c.type === 'alinan')
    .reduce((s, c) => s + num(c.amount), 0);
  const openCheckOut = openChecks
    .filter((c) => c.type === 'verilen')
    .reduce((s, c) => s + num(c.amount), 0);

  const tabDefs = [
    { id: 'ekstre' as const,      label: 'Ekstre',           Icon: FileSpreadsheet, count: ledger.length },
    { id: 'cekler' as const,      label: 'Çekler',           Icon: FileText,         count: checks.length },
    { id: 'faturalar' as const,   label: 'Faturalar',        Icon: Receipt,          count: null },
    { id: 'yaslandirma' as const, label: 'Yaşlandırma',      Icon: Clock,            count: null },
    { id: 'bilgi' as const,       label: 'Cari Bilgileri',   Icon: User,             count: null },
  ];

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      {/* Kayıt/güncelleme sonrası formdan gelen tek seferlik başarı bildirimi */}
      <FlashToast />

      {/* Back nav */}
      <Link
        href="/dashboard/cari"
        className="inline-flex w-fit items-center gap-2 text-[13px] text-[color:var(--ink-2)] hover:text-[color:var(--primary)]"
      >
        <ArrowLeft size={14} /> Cari listesine dön
      </Link>

      {/* Header card */}
      <div className="surface-panel relative overflow-hidden rounded-[18px] px-6 py-5">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-8 -top-8 h-[200px] w-[200px] rounded-full"
          style={{ background: 'radial-gradient(circle, rgba(0,168,232,0.12), transparent 70%)' }}
        />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div className="flex items-start gap-4 min-w-0">
            <div
              className="grid h-14 w-14 shrink-0 place-items-center rounded-[14px] text-[18px] font-bold"
              style={{ background: avatarTone.bg, color: avatarTone.fg }}
            >
              {partnerInitials(partner)}
            </div>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2.5">
                <h1 className="text-[22px] font-semibold tracking-tight text-[color:var(--ink)]">{partnerLabel(partner)}</h1>
                <span
                  className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ring-1 ring-inset"
                  style={
                    pType === 'musteri' ? { background: '#dbeafe', color: '#1d4ed8', boxShadow: 'inset 0 0 0 1px rgba(59,130,246,0.30)' } :
                    pType === 'tedarikci' ? { background: '#fef3c7', color: '#a16207', boxShadow: 'inset 0 0 0 1px rgba(245,158,11,0.30)' } :
                    { background: '#e0e7ff', color: '#4338ca', boxShadow: 'inset 0 0 0 1px rgba(99,102,241,0.30)' }
                  }
                >
                  {pType === 'musteri' ? 'Müşteri' : pType === 'tedarikci' ? 'Tedarikçi' : 'Karma'}
                </span>
                {/* Risk badge — kredi limiti kullanım oranına göre türetilmiş */}
                {(() => {
                  const limit = Number(partner.credit_limit || 0);
                  const usage = limit > 0 ? Math.abs(balVal) / limit : 0;
                  let tone: 'low' | 'mid' | 'high' = 'low';
                  if (usage > 0.7) tone = 'high';
                  else if (usage > 0.4) tone = 'mid';
                  const meta = tone === 'high'
                    ? { bg: '#fee2e2', fg: '#b91c1c', dot: '#ef4444', label: 'Yüksek risk' }
                    : tone === 'mid'
                      ? { bg: '#fef3c7', fg: '#a16207', dot: '#f59e0b', label: 'Orta risk' }
                      : { bg: '#dcfce7', fg: '#15803d', dot: '#22c55e', label: 'Düşük risk' };
                  return (
                    <span
                      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                      style={{ background: meta.bg, color: meta.fg, boxShadow: `inset 0 0 0 1px ${meta.dot}30` }}
                    >
                      <span className="h-1.5 w-1.5 rounded-full" style={{ background: meta.dot }} />
                      {meta.label}
                    </span>
                  );
                })()}
                {partner.status !== 'ACTIVE' && (
                  <span
                    className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                    style={{ background: '#f1f5f9', color: '#475569' }}
                  >
                    Pasif
                  </span>
                )}
              </div>
              <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1.5 text-[12.5px] text-[color:var(--ink-3)]">
                <span className="font-mono">{partner.code}</span>
                {partner.addresses?.[0]?.city && (
                  <span className="inline-flex items-center gap-1.5"><MapPin size={12} /> {partner.addresses[0].city}</span>
                )}
                {partner.tax_id && <span className="font-mono">VKN: {partner.tax_id}</span>}
                {partner.phone1 && (
                  <span className="inline-flex items-center gap-1.5"><Phone size={12} /> {partner.phone1}</span>
                )}
                {partner.email1 && (
                  <span className="inline-flex items-center gap-1.5"><Mail size={12} /> {partner.email1}</span>
                )}
              </div>
            </div>
          </div>
          <div className="flex flex-col items-end gap-1.5">
            <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">
              {balanceLabel}
            </div>
            <div
              className="font-mono text-[32px] font-bold tracking-tight leading-none"
              style={{ color: isAlacak ? 'var(--ink)' : 'var(--error)' }}
            >
              {fmtMoney(Math.abs(balVal))}
            </div>
            {balance && Number(balance.borc) > 0 && Number(balance.alacak) > 0 && (
              <div className="text-[11.5px] text-[color:var(--ink-3)]">
                Borç {fmtMoney(balance.borc)} · Alacak {fmtMoney(balance.alacak)}
              </div>
            )}
          </div>
        </div>

        {/* Mini stats + actions — HTML mock: Kredi limiti / Vade ort / Açık çek / İlk işlem + 3 aksiyon */}
        <div className="mt-4 flex flex-col gap-4 border-t border-border-soft pt-4 lg:flex-row lg:items-end">
          <div className="grid flex-1 gap-4 grid-cols-[repeat(auto-fit,minmax(180px,1fr))]">
            <KV
              label="Kredi Limiti"
              mono
              value={partner.credit_limit ? fmtMoney(partner.credit_limit) : '—'}
              sub={(() => {
                const limit = Number(partner.credit_limit || 0);
                if (limit <= 0) return 'Limitsiz';
                const usage = Math.round((Math.abs(balVal) / limit) * 100);
                return `Kullanım %${usage}`;
              })()}
            />
            <KV
              label="Vade Ort. (gün)"
              mono
              value={avgTermDays === null ? '—' : String(avgTermDays)}
              sub={avgTermDays === null ? 'Vadeli hareket yok' : `${termSampleCount} vadeli hareket`}
            />
            <KV
              label="Açık Çek Tutarı (net)"
              mono
              value={fmtMoney(openCheckIn - openCheckOut)}
              sub={
                openChecks.length === 0
                  ? 'Açık çek yok'
                  : `Alınan ${fmtMoney(openCheckIn)} · Verilen ${fmtMoney(openCheckOut)}`
              }
            />
            {/* ledger yeniden eskiye sıralıdır → ilk işlem son elemandır */}
            <KV
              label="İlk İşlem"
              value={ledger.length > 0 ? fmtDate(ledger[ledger.length - 1].document_date) : '—'}
            />
          </div>
          <div className="flex flex-wrap gap-2 shrink-0">
            <Link
              href={`/dashboard/cari/fis-yarat?partner_id=${encodeURIComponent(partner.id)}&voucher_type=PARTNER_CREDIT`}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-[13px] font-medium text-[color:var(--ink-2)] hover:border-primary/30 hover:bg-[color:var(--primary-soft)] hover:text-primary"
            >
              <PlusCircle size={14} /> Tahsilat Al
            </Link>
            <Link
              href={`/dashboard/cari/fis-yarat?partner_id=${encodeURIComponent(partner.id)}&voucher_type=PARTNER_DEBIT`}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3.5 text-[13px] font-medium text-[color:var(--ink-2)] hover:border-primary/30 hover:bg-[color:var(--primary-soft)] hover:text-primary"
            >
              <MinusCircle size={14} /> Ödeme Yap
            </Link>
            <button
              type="button"
              onClick={() =>
                router.push(
                  pType === 'tedarikci'
                    ? '/dashboard/procurement/fatura/yeni'
                    : '/dashboard/sales/fatura',
                )
              }
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] bg-gradient-to-r from-primary to-[#0a3f8e] px-3.5 text-[13px] font-semibold text-white shadow-[0_10px_22px_rgba(0,102,204,0.25)] transition"
            >
              <Receipt size={14} /> Yeni Fatura
            </button>
            <button
              type="button"
              onClick={() => router.push(`/dashboard/cari/duzenle/${partner.id}`)}
              className="inline-flex h-10 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 text-[12.5px] font-medium text-[color:var(--ink-2)] hover:border-primary/30 hover:bg-[color:var(--primary-soft)] hover:text-primary"
              title="Cari kartını düzenle"
            >
              <Pencil size={14} /> Düzenle
            </button>
            <button
              type="button"
              onClick={() => void reload()}
              className="inline-flex h-10 w-10 items-center justify-center rounded-[10px] border border-border bg-white text-[color:var(--ink-2)] hover:border-primary/30 hover:text-primary"
              title="Yenile"
              aria-label="Yenile"
            >
              <RefreshCw size={14} />
            </button>
            <button
              type="button"
              onClick={() =>
                setConfirmState(
                  partner.status === 'ACTIVE'
                    ? {
                        title: 'Cari pasife alınsın mı?',
                        description: 'Kayıt silinmez, sadece pasif duruma geçer. İşlemi onaylıyor musunuz?',
                        confirmLabel: 'Pasife al',
                        tone: 'danger',
                        nextStatus: 'PASSIVE',
                      }
                    : {
                        title: 'Cari aktife alınsın mı?',
                        description: 'Bu kayıt yeniden aktif duruma geçecek. İşlemi onaylıyor musunuz?',
                        confirmLabel: 'Aktife al',
                        tone: 'primary',
                        nextStatus: 'ACTIVE',
                      },
                )
              }
              className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 text-[12.5px] font-medium text-[color:var(--ink-2)] hover:border-primary/30 hover:text-primary"
            >
              {partner.status === 'ACTIVE' ? 'Pasife al' : 'Aktife al'}
            </button>
          </div>
        </div>
      </div>

      {actionError && (
        <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">
          {actionError}
        </div>
      )}

      {/* Tabs container */}
      <div className="surface-panel overflow-hidden rounded-[14px]">
        {/* Tab header */}
        <div className="flex flex-wrap border-b border-border-soft px-2 py-1" style={{ background: 'rgba(248,251,255,0.6)' }}>
          {tabDefs.map((t) => {
            const active = tab === t.id;
            const Ico = t.Icon;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-[13px] transition"
                style={{
                  border: 'none',
                  background: 'transparent',
                  color: active ? 'var(--primary)' : 'var(--ink-2)',
                  fontWeight: active ? 600 : 500,
                  borderBottom: active ? '2px solid var(--primary)' : '2px solid transparent',
                  marginBottom: '-1px',
                  cursor: 'pointer',
                }}
              >
                <Ico size={14} /> {t.label}
                {t.count != null && (
                  <span
                    className="font-mono text-[10.5px]"
                    style={{
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: active ? 'var(--primary-soft)' : 'var(--neutral-soft, #f1f5f9)',
                      color: active ? 'var(--primary)' : 'var(--ink-3)',
                    }}
                  >
                    {t.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Tab body */}
        {tab === 'ekstre' && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead className="border-b border-border-soft bg-white/60">
                <tr>
                  {['Tarih', 'Belge', 'Açıklama', 'Borç', 'Alacak', 'Bakiye'].map((h, i) => (
                    <th
                      key={h}
                      className="px-4 py-3 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]"
                      style={{ textAlign: i >= 3 ? 'right' : 'left' }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ledgerLoading ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-[12px] text-[color:var(--ink-4)]">Yükleniyor…</td></tr>
                ) : ledgerView.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-[12px] text-[color:var(--ink-4)]">Bu cari için henüz hareket yok.</td></tr>
                ) : (
                  ledgerView.map((r, i) => {
                    const debit = num(r.borc_local);
                    const meta = voucherKindMeta(r.voucher_type, r.header_text, debit > 0);
                    const docNo = r.document_number_10 ? `${r.series_code}-${r.document_number_10}` : r.series_code;
                    const desc = voucherDisplayDesc(r.voucher_type, r.header_text);
                    const credit = num(r.alacak_local);
                    return (
                      <tr key={r.voucher_id} style={{ background: i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff' }}>
                        <td className="px-4 py-2.5 font-mono text-[12.5px] text-[color:var(--ink-2)]">{fmtDate(r.document_date)}</td>
                        <td className="px-4 py-2.5 font-mono text-[11.5px] text-[color:var(--ink-3)]">{docNo}</td>
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2">
                            <span
                              className="grid h-[18px] place-items-center rounded px-1.5 text-[10px] font-bold tracking-wider"
                              style={{ background: meta.bg, color: meta.fg }}
                            >
                              {meta.label}
                            </span>
                            <span className="text-[color:var(--ink-2)]">{desc}</span>
                          </div>
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums" style={{ color: debit > 0 ? 'var(--ink)' : 'var(--ink-4)', fontWeight: debit > 0 ? 500 : 400 }}>
                          {debit > 0 ? fmtMoney(debit) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono tabular-nums" style={{ color: credit > 0 ? 'var(--success)' : 'var(--ink-4)', fontWeight: credit > 0 ? 500 : 400 }}>
                          {credit > 0 ? fmtMoney(credit) : '—'}
                        </td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums" style={{ color: r.running < 0 ? 'var(--error)' : 'var(--ink)' }}>
                          {fmtMoney(r.running)}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {tab === 'cekler' && (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-[13px]">
              <thead className="border-b border-border-soft bg-white/60">
                <tr>
                  {['Çek No', 'Banka', 'Düzenleme', 'Vade', 'Tutar', 'Durum'].map((h, i) => (
                    <th
                      key={h}
                      className="px-4 py-3 text-[10.5px] font-semibold uppercase tracking-[0.07em] text-[color:var(--ink-3)]"
                      style={{ textAlign: i === 4 ? 'right' : 'left' }}
                    >
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {checksLoading ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-[12px] text-[color:var(--ink-4)]">Yükleniyor…</td></tr>
                ) : checks.length === 0 ? (
                  <tr><td colSpan={6} className="px-4 py-8 text-center text-[12px] text-[color:var(--ink-4)]">Bu cariye ait çek yok.</td></tr>
                ) : (
                  checks.map((c, i) => {
                    const status = STATUS_META[c.status];
                    return (
                      <tr key={c.id} style={{ background: i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff' }}>
                        <td className="px-4 py-2.5 font-mono text-[12.5px]">{c.no}</td>
                        <td className="px-4 py-2.5">
                          <span className="text-[color:var(--ink)]">{BANK_NAMES[c.bank] || c.bank}</span>
                          {c.branch && <span className="text-[11px] text-[color:var(--ink-3)]"> · {c.branch}</span>}
                        </td>
                        <td className="px-4 py-2.5 font-mono text-[12.5px]">{fmtDate(c.issue_date)}</td>
                        <td className="px-4 py-2.5 font-mono text-[12.5px]">{fmtDate(c.due_date)}</td>
                        <td className="px-4 py-2.5 text-right font-mono font-semibold tabular-nums" style={{ color: c.status === 'karsiliksiz' ? 'var(--error)' : 'var(--ink)' }}>
                          {fmtMoney(c.amount)}
                        </td>
                        <td className="px-4 py-2.5">
                          <span
                            className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                            style={{ background: status.bg, color: status.fg }}
                          >
                            <span className="h-1.5 w-1.5 rounded-full" style={{ background: status.dot }} />
                            {status.label}
                          </span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
            <div className="flex items-center justify-between border-t border-border-soft bg-white/40 px-4 py-2.5 text-[12px] text-[color:var(--ink-3)]">
              <span>{checks.length} çek</span>
              <Link
                href={`/dashboard/cek/liste`}
                className="text-[color:var(--primary)] hover:underline"
              >
                Çek yönetimine git →
              </Link>
            </div>
          </div>
        )}

        {tab === 'faturalar' && (
          <EmptyState
            Icon={Receipt}
            title="Fatura modülü hazırlanıyor"
            desc="Satış ve alış faturaları cariye otomatik bağlanacak. Backend desteği geldiğinde bu sekme dolacak."
          />
        )}

        {tab === 'yaslandirma' && (
          <div className="p-5">
            {ledgerLoading ? (
              <div className="py-12 text-center text-[13px] text-[color:var(--ink-3)]">Yaşlandırma hesaplanıyor…</div>
            ) : agingTotal === 0 ? (
              <div className="py-12 text-center text-[13px] text-[color:var(--ink-3)]">
                Bu cari için vade dağılımı oluşturacak açık hareket bulunmuyor.
              </div>
            ) : (
              <>
                <div className="grid gap-3 grid-cols-[repeat(auto-fit,minmax(170px,1fr))]">
                  {agingBuckets
                    .filter((b) => b.value !== 0)
                    .map((b) => (
                      <div
                        key={b.key}
                        className="surface-panel relative overflow-hidden rounded-[14px] px-4 py-3.5 pl-5"
                      >
                        <span
                          aria-hidden
                          className="absolute inset-y-0 left-0 w-1"
                          style={{ background: b.color }}
                        />
                        <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">
                          {b.label}
                        </div>
                        <div
                          className="mt-1 font-mono text-[20px] font-semibold tabular-nums"
                          style={{ color: b.side === 'past' ? b.color : 'var(--ink)' }}
                        >
                          {fmtMoney(b.value)}
                        </div>
                        <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-slate-100">
                          <span
                            className="block h-full rounded-full"
                            style={{
                              width: `${agingMax > 0 ? Math.min(100, (Math.abs(b.value) / agingMax) * 100) : 0}%`,
                              background: b.color,
                            }}
                          />
                        </div>
                      </div>
                    ))}
                </div>

                <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 rounded-[12px] bg-slate-50 px-4 py-3 ring-1 ring-border-soft">
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">Vadesi Geçen</div>
                    <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums" style={{ color: agingOverdue !== 0 ? 'var(--error)' : 'var(--ink)' }}>
                      {fmtMoney(agingOverdue)}
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">Vadesi Gelmemiş</div>
                    <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{fmtMoney(agingFuture)}</div>
                  </div>
                  <div>
                    <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">Toplam</div>
                    <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums">{fmtMoney(agingTotal)}</div>
                  </div>
                </div>

                <p className="mt-3 text-[12px] text-[color:var(--ink-3)]">
                  Vade dilimleri, vadesi olmayan hareketler için belge tarihi esas alınarak {fmtDate(todayIso())} tarihine göre hesaplanmıştır.
                  Yaşlandırma Raporu ile aynı mantık kullanılır.
                </p>
              </>
            )}
          </div>
        )}

        {tab === 'bilgi' && (
          <div className="grid gap-x-6 gap-y-4 p-5 grid-cols-[repeat(auto-fit,minmax(220px,1fr))]">
            <KV label="Cari Kodu" mono value={partner.code} />
            <KV label="Vergi Numarası" mono value={partner.tax_id || ''} />
            <KV label="Vergi Dairesi" value={partner.tax_office || ''} />
            <KV label="Telefon" value={partner.phone1 || ''} />
            <KV label="Telefon (2)" value={partner.phone2 || ''} />
            <KV label="E-posta" value={partner.email1 || ''} />
            <KV label="Web sitesi" value={partner.website || ''} />
            <KV label="Şehir" value={partner.addresses?.[0]?.city || ''} />
            <KV label="Ülke" value={partner.country} />
            <KV label="Adres" value={partner.addresses?.[0]?.line1 || ''} />
            <KV label="Posta Kodu" value={partner.addresses?.[0]?.postal_code || ''} />
            <KV label="Kredi Limiti" mono value={partner.credit_limit ? fmtMoney(partner.credit_limit) : ''} />
            <KV label="MERSİS No" mono value={partner.mersis_no || ''} />
            <KV label="Ticaret Sicil No" mono value={partner.trade_registry_no || ''} />
            <KV label="Grup Kodu" mono value={partner.group_code || ''} />
            {partner.note && (
              <div className="col-span-full mt-2">
                <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">Not</div>
                <p className="mt-1.5 rounded-[10px] bg-slate-50 px-3 py-2.5 text-[13px] text-[color:var(--ink-2)] ring-1 ring-border-soft">
                  {partner.note}
                </p>
              </div>
            )}
          </div>
        )}
      </div>

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title ?? ''}
        description={confirmState?.description ?? ''}
        confirmLabel={confirmState?.confirmLabel ?? 'Onayla'}
        tone={confirmState?.tone ?? 'primary'}
        loading={confirmLoading}
        onConfirm={handleConfirmAction}
        onClose={() => { if (!confirmLoading) setConfirmState(null); }}
      />
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Small components                                                   */
/* ------------------------------------------------------------------ */

function KV({ label, value, mono, sub }: { label: string; value: string; mono?: boolean; sub?: string }) {
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">{label}</div>
      <div className={`mt-1 truncate text-[13.5px] text-[color:var(--ink)] ${mono ? 'font-mono tabular-nums' : ''}`}>
        {value || '—'}
      </div>
      {sub && <div className="mt-0.5 text-[11.5px] text-[color:var(--ink-3)]">{sub}</div>}
    </div>
  );
}

function EmptyState({ Icon, title, desc }: { Icon: typeof Receipt; title: string; desc: string }) {
  return (
    <div className="px-6 py-12 text-center">
      <div
        className="mx-auto mb-3 grid h-14 w-14 place-items-center rounded-[14px] text-[color:var(--ink-4)]"
        style={{ background: 'var(--neutral-soft, #f1f5f9)' }}
      >
        <Icon size={24} />
      </div>
      <div className="text-[15px] font-semibold text-[color:var(--ink)]">{title}</div>
      <div className="mx-auto mt-1.5 max-w-md text-[13px] text-[color:var(--ink-3)]">{desc}</div>
    </div>
  );
}

/** Suppress unused imports — şu an kullanılmayan ama gelecekte detay kartına eklenecek ikonlar/türler */
void Building2;
