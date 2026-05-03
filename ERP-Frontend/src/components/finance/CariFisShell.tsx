'use client';

import Link from 'next/link';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Ban,
  Check,
  CheckCircle2,
  ChevronRight,
  Copy,
  Eye,
  FileText,
  FolderOpen,
  Plus,
  Receipt,
  Save,
  Search,
  ShoppingBag,
  Trash2,
  ArrowLeftRight,
} from 'lucide-react';
import { useEffect, useMemo, useState, type ReactNode } from 'react';

function normPartnerId(s: string): string {
  return s.trim().toLowerCase();
}

function findPartnerVoucherBalanceRow(
  rows: PartnerVoucherBalanceRow[],
  partnerId: string,
): PartnerVoucherBalanceRow | null {
  const want = normPartnerId(partnerId);
  const hit = rows.find((r) => normPartnerId(r.partner_id) === want);
  if (hit) return hit;
  if (rows.length === 1) return rows[0] ?? null;
  return null;
}

function emptyPartnerVoucherBalance(partnerId: string): PartnerVoucherBalanceRow {
  return {
    partner_id: partnerId.trim(),
    borc_total: '0',
    alacak_total: '0',
    bakiye: '0',
  };
}

import PartnerPickModal from '@/components/finance/PartnerPickModal';
import Button from '@/components/ui/Button';
import FormattedAmountInput from '@/components/ui/FormattedAmountInput';
import MessageDialog from '@/components/ui/MessageDialog';
import { cn } from '@/utils/cn';
import { parseDecimalFlexible } from '@/utils/amountInput';
import type { AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import type { ExchangeRateDatePayload, PartnerResponse, TurkeyVatRateOption, UserResponse } from '@/types';
import type { VoucherType } from '@/features/finance/services/voucherEntryApi';
import { listTurkeyVatRates } from '@/features/materials/services/vatRatesApi';
import {
  getPartnerVoucherBalanceLines,
  getPartnerVoucherBalanceSummary,
  type PartnerVoucherBalanceLine,
  type PartnerVoucherBalanceRow,
} from '@/features/partners/services/partnerApi';

/** Mal kabul ekranındaki KDV/ÖTV oran setiyle birebir uyumlu. API çekimi başarısız olursa bu set kullanılır. */
const FALLBACK_TURKEY_VAT_OPTIONS: TurkeyVatRateOption[] = [
  { rate_percent: '0', label: '%0 — İstisna / sıfır oran' },
  { rate_percent: '1', label: '%1 — Temel gıda, kitap, bazı mal ve hizmetler' },
  { rate_percent: '10', label: '%10 — İndirimli oran' },
  { rate_percent: '20', label: '%20 — Genel oran' },
];

function piVatCanonicalKey(raw: string): string {
  const n = Number((raw ?? '').trim());
  return Number.isFinite(n) ? String(n) : (raw ?? '').trim();
}

function piVatBuildSelectOptions(
  catalog: TurkeyVatRateOption[],
  currentPercent: string,
): TurkeyVatRateOption[] {
  const base = catalog.length ? catalog : FALLBACK_TURKEY_VAT_OPTIONS;
  const keys = new Set(base.map((o) => piVatCanonicalKey(o.rate_percent)));
  const k = piVatCanonicalKey(currentPercent);
  if (!k || keys.has(k)) return base;
  return [...base, { rate_percent: k, label: `%${k} — Özel / elle` }];
}

function piParseDecimalLoose(s: string): number {
  const n = parseDecimalFlexible(s);
  return Number.isFinite(n) ? n : 0;
}

function piFormatTRY(n: number): string {
  if (!Number.isFinite(n)) return '0,00';
  return n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** YYYY-MM-DD → DD.MM.YYYY (timezone yok). */
function piFormatTrDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso);
  if (!m) return iso;
  return `${m[3]}.${m[2]}.${m[1]}`;
}

export type CariPresetCurrency = 'TRY' | 'USD' | 'EUR' | 'GBP';

export const CARI_PRESET_CURRENCIES: readonly CariPresetCurrency[] = ['TRY', 'USD', 'EUR', 'GBP'];

const BALANCE_LINE_VTYPE_LABEL: Record<string, string> = {
  PARTNER_DEBIT: 'Cari borç',
  PARTNER_CREDIT: 'Cari alacak',
  PARTNER_VIRMAN: 'Cari virman',
  SUPPLIER_PURCHASE_INVOICE: 'Satınalma faturası',
  CASH_RECEIPT: 'Kasa',
  BANK_PAYMENT: 'Banka',
  EXPENSE: 'Gider',
  VIRMAN_CASH_BANK: 'Virman',
};

/** Fiş başlığı 2. satır (md+): etiket bandı sabit yükseklikte; input kutuları hizalı. Mobilde yüksek boşluk olmaması için yalnız md+. */
const FIS_HEADER_ROW2_LABEL =
  'flex items-end text-sm font-normal leading-snug text-text-muted md:min-h-[3.25rem]';

export type CariFisShellProps = {
  router: { back: () => void };
  authUser: UserResponse | null;
  loading: boolean;
  docLocked: boolean;
  submitting: boolean;
  canManage: boolean;
  err: string;
  successDialogOpen: boolean;
  successDialogTitle: string;
  successDialogDescription: string;
  onCloseSuccess: () => void;
  voucherType: VoucherType;
  setVoucherType: (v: VoucherType) => void;
  voucherTypeOptions: { value: VoucherType; label: string }[];
  voucherTypeTitle: (v: VoucherType) => string;
  branchId: string;
  setBranchId: (v: string) => void;
  branches: AccountingBranch[];
  fiscalYear: number;
  seriesCode: string;
  setSeriesCode: (v: string) => void;
  /** Fiş tipine göre varsayılan seri (CB/CA); fiş seri alanından bağımsız gösterim. */
  suggestedSeriesCode: string;
  fisDocumentNoDraft: string;
  setFisDocumentNoDraft: (v: string) => void;
  belgeNoTop: string;
  documentDate: string;
  setDocumentDate: (v: string) => void;
  loadedDocumentNo: boolean;
  partnerQuery: string;
  setPartnerQuery: (v: string) => void;
  partnerId: string;
  setPartnerId: (v: string) => void;
  /** Cari virman — alacak cari */
  counterpartyPartnerId: string;
  setCounterpartyPartnerId: (v: string) => void;
  counterpartyPartnerQuery: string;
  setCounterpartyPartnerQuery: (v: string) => void;
  /** Gelişmiş arama popup'ı için tam cari listesi (API'den yüklenen havuz). */
  cariPartnerSearchPool: PartnerResponse[];
  selectedPartner: PartnerResponse | null;
  selectedCounterpartyPartner: PartnerResponse | null;
  partnerRoles: string[];
  counterpartyPartnerRoles: string[];
  formatTrAmount: (amount: string, currency: string) => string;
  personnelPartners: PartnerResponse[];
  responsiblePersonnelId: string;
  setResponsiblePersonnelId: (v: string) => void;
  personnelQuery: string;
  setPersonnelQuery: (v: string) => void;
  headerText: string;
  setHeaderText: (v: string) => void;
  cariCustomCode: string;
  setCariCustomCode: (v: string) => void;
  cariGroup: string;
  setCariGroup: (v: string) => void;
  cariCurrencyPreset: CariPresetCurrency | 'OTHER';
  setCariCurrencyPreset: (v: CariPresetCurrency | 'OTHER') => void;
  cariCurrencyOther: string;
  setCariCurrencyOther: (v: string) => void;
  currencyCode: string;
  setCurrencyCode: (v: string) => void;
  fxRate: string;
  setFxRate: (v: string) => void;
  setFxRateUserTouched: (v: boolean) => void;
  amountLocal: string;
  setAmountLocal: (v: string) => void;
  amountForeign: string;
  setAmountForeign: (v: string) => void;
  amountTryManual: boolean;
  setAmountTryManual: (v: boolean) => void;
  generalRatesData: ExchangeRateDatePayload | null;
  generalRatesLoading: boolean;
  generalRatesError: string;
  tryEquivFormula: string;
  refPill: string;
  statusLabel: string;
  cariOnayStep: boolean;
  handleTaslakKaydet: () => void | Promise<void>;
  onTaslakCagir: () => void;
  handleCariYeni: () => void;
  handleBelgeOlustur: () => Promise<void> | void;
  handleCopyNew: () => void;
  /** Son «Belge oluştur» ile saklanan kopya kaynağı var mı */
  canCopyLastPostedBelge: boolean;
  /** Onaylı belge iptali (UI sadece uygun durumda gösterir). */
  showBelgeIptal?: boolean;
  onBelgeIptalClick?: () => void;
  /** Taslak / iptal / onaylı belge sil (onaylıda önce iptal, sonra sil — üst tarafta). */
  showBelgeSil?: boolean;
  onBelgeSilClick?: () => void;
  /** Kayıtlı/iptal belgede seri, tarih, açıklama (ve isteğe bağlı fiş no) düzenlemesi. */
  editingHeaderFields?: boolean;
  canSavePostedHeader?: boolean;
  onSavePostedHeader?: () => void | Promise<void>;
  /** Satınalma faturası alacak kaydı (PI / SUPPLIER_PURCHASE_INVOICE) için ek başlık alanları. */
  piSupplierInvoiceNo: string;
  setPiSupplierInvoiceNo: (v: string) => void;
  piSupplierInvoiceDate: string;
  setPiSupplierInvoiceDate: (v: string) => void;
  piSupplierInvoiceDocKind: '' | 'E_INVOICE' | 'E_ARCHIVE' | 'PAPER' | 'DELIVERY_NOTE';
  setPiSupplierInvoiceDocKind: (v: '' | 'E_INVOICE' | 'E_ARCHIVE' | 'PAPER' | 'DELIVERY_NOTE') => void;
  piPaymentTermDays: string;
  setPiPaymentTermDays: (v: string) => void;
  piDueDate: string;
  setPiDueDate: (v: string) => void;
  piTaxableAmount: string;
  setPiTaxableAmount: (v: string) => void;
  /** KDV oranı (%) — matrah ile çarpılıp KDV tutarı hesaplanır. */
  piVatRate: string;
  setPiVatRate: (v: string) => void;
  /** ÖTV oranı (%) — matrah ile çarpılıp ÖTV tutarı hesaplanır. */
  piOtvRate: string;
  setPiOtvRate: (v: string) => void;
  /** Kayıt tarihi (read-only): yeni belgede bugün, mevcut belgede `voucher.created_at` (Europe/Istanbul YYYY-MM-DD). */
  piRecordCreatedAt: string;
  /** Doluysa fiş satınalma (mal kabul) akışından oluşmuştur — PI özgü alanlar düzenlenemez. */
  linkedPurchaseReceiptId?: string | null;
  FIS_FIELD: string;
};

export function normQuickQuery(s: string): string {
  return s.trim().toLowerCase().replace(/\s+/g, ' ');
}

/** KOD · ÜNVAN (legal) · ARAMA ADI (search_name) · VKN · ŞUBE */
const PARTNER_QUICK_PICK_COLS =
  'grid w-full min-w-[34rem] grid-cols-[4rem_minmax(0,6.25rem)_minmax(0,6.25rem)_4.25rem_minmax(0,6.25rem)] gap-x-1.5 sm:min-w-[42rem] sm:grid-cols-[4.75rem_minmax(0,8.5rem)_minmax(0,8.5rem)_5.25rem_minmax(0,7.5rem)]';

function partnerQuickPickLegalCell(row: PartnerResponse): string {
  return row.legal_name?.trim() || '—';
}

function partnerQuickPickSearchNameCell(row: PartnerResponse): string {
  return row.search_name?.trim() || '—';
}

function partnerQuickPickBranchCell(row: PartnerResponse, branches: AccountingBranch[]): string {
  if (row.all_branches) return 'Tüm şubeler';
  const ids = row.branch_ids;
  if (!ids?.length) return 'Tüm şubeler';
  const labels = ids
    .map((id) => branches.find((b) => b.id === id))
    .filter((b): b is AccountingBranch => Boolean(b))
    .map((b) => b.name || b.code);
  return labels.length ? labels.join(', ') : '—';
}

export function PartnerQuickPickTable({
  rows,
  branches,
  activeId,
  emptyMessage,
  showCapHint,
  onPick,
}: {
  rows: PartnerResponse[];
  branches: AccountingBranch[];
  activeId: string;
  emptyMessage: string;
  showCapHint: boolean;
  onPick: (row: PartnerResponse) => void;
}) {
  return (
    <>
      <div
        className={cn(
          PARTNER_QUICK_PICK_COLS,
          'sticky top-0 z-[1] border-b border-slate-200 bg-slate-100/95 px-2 py-2 text-[10px] font-semibold uppercase tracking-wide text-text-muted backdrop-blur-sm sm:px-3',
        )}
      >
        <span>Kod</span>
        <span>Ünvan</span>
        <span>Arama adı</span>
        <span>VKN</span>
        <span>Şube</span>
      </div>
      {rows.length === 0 ? (
        <p className="px-3 py-6 text-center text-xs text-text-muted">{emptyMessage}</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((x) => {
            const legal = partnerQuickPickLegalCell(x);
            const arama = partnerQuickPickSearchNameCell(x);
            const sube = partnerQuickPickBranchCell(x, branches);
            const active = x.id === activeId;
            return (
              <li key={x.id}>
                <button
                  type="button"
                  className={cn(
                    PARTNER_QUICK_PICK_COLS,
                    'w-full items-center gap-x-1.5 px-2 py-2 text-left text-xs transition hover:bg-white sm:px-3',
                    active && 'bg-primary/10',
                  )}
                  onClick={() => onPick(x)}
                >
                  <span className="min-w-0 truncate font-mono font-semibold text-text-heading">{x.code}</span>
                  <span className="min-w-0 truncate text-text-body" title={legal}>
                    {legal}
                  </span>
                  <span className="min-w-0 truncate text-text-body" title={arama}>
                    {arama}
                  </span>
                  <span className="min-w-0 truncate tabular-nums text-text-body">{x.tax_id?.trim() || '—'}</span>
                  <span className="min-w-0 truncate text-[11px] text-text-muted" title={sube}>
                    {sube}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {showCapHint ? (
        <p className="border-t border-slate-100 px-3 py-2 text-[10px] text-text-muted">
          İlk 60 kayıt. Daha fazlası için gelişmiş aramayı kullanın.
        </p>
      ) : null}
    </>
  );
}

/** C/H alanında kodun yanına yazılacak metin: önce ticari ünvan (legal_name). */
export function cariPartnerQuerySuffix(row: PartnerResponse): string {
  const legal = row.legal_name?.trim();
  if (legal) return legal;
  const search = row.search_name?.trim();
  if (search) return search;
  if (row.partner_type === 'PERSON') {
    const n = [row.first_name, row.last_name].filter(Boolean).join(' ').trim();
    if (n) return n;
  }
  return '—';
}

/** Fiş satırında gösterilen cari metni (liste tıklanınca yazılanla aynı). */
export function cariPartnerInputLine(row: PartnerResponse): string {
  return normQuickQuery(`${row.code} ${cariPartnerQuerySuffix(row)}`);
}

function personnelPartnerInputLine(row: PartnerResponse): string {
  const u =
    row.search_name?.trim() ||
    row.legal_name?.trim() ||
    [row.first_name, row.last_name].filter(Boolean).join(' ').trim() ||
    '';
  return normQuickQuery(`${row.code} ${u}`);
}

/** Kod + ünvan birlikte yazıldığında da süz: her boşlukla ayrılmış parça kod/ünvan/VKN'de eşleşmeli. */
export function partnerQuickFilterRows(rows: PartnerResponse[], query: string, limit = 60): PartnerResponse[] {
  const raw = query.trim();
  if (!raw) return [];
  const tokens = raw.split(/\s+/).filter(Boolean).map((t) => t.toLowerCase());
  const fullDigits = raw.replace(/\D/g, '');

  const filtered = rows.filter((row) => {
    const code = row.code.toLowerCase();
    const searchN = (row.search_name ?? '').toLowerCase();
    const legal = (row.legal_name ?? '').toLowerCase();
    const personName = [row.first_name, row.last_name].filter(Boolean).join(' ').toLowerCase();
    const tid = (row.tax_id ?? '').replace(/\D/g, '');

    const matchesToken = (t: string): boolean => {
      if (!t) return true;
      if (/^\d+$/.test(t) && t.length >= 3) {
        if (tid.includes(t)) return true;
        return (
          code.includes(t) || searchN.includes(t) || legal.includes(t) || personName.includes(t)
        );
      }
      return code.includes(t) || searchN.includes(t) || legal.includes(t) || personName.includes(t);
    };

    if (tokens.every(matchesToken)) return true;
    if (fullDigits.length >= 3 && tid.includes(fullDigits)) return true;
    return false;
  });
  return filtered.slice(0, limit);
}

function cariSectionShell(n: number, title: string, hint: string | undefined, children: ReactNode) {
  return (
    <div className="overflow-hidden rounded-xl border border-slate-200/90 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <div className="flex items-center gap-2">
          <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-primary/20 bg-primary/10 text-xs font-bold text-primary">
            {n}
          </span>
          <h3 className="text-sm font-semibold text-text-heading">{title}</h3>
        </div>
        {hint ? <span className="text-[11px] text-text-muted">{hint}</span> : null}
      </div>
      <div className="p-4">{children}</div>
    </div>
  );
}

export function CariFisShell(p: CariFisShellProps) {
  const [voucherBal, setVoucherBal] = useState<PartnerVoucherBalanceRow | null>(null);
  const [voucherBalLoading, setVoucherBalLoading] = useState(false);
  const [voucherBalError, setVoucherBalError] = useState(false);
  const [voucherBalCp, setVoucherBalCp] = useState<PartnerVoucherBalanceRow | null>(null);
  const [voucherBalCpLoading, setVoucherBalCpLoading] = useState(false);
  const [voucherBalCpError, setVoucherBalCpError] = useState(false);
  const [balLinesMode, setBalLinesMode] = useState<'net' | 'borc' | 'alacak' | null>(null);
  const [balModalPartnerId, setBalModalPartnerId] = useState<string | null>(null);
  const [balLines, setBalLines] = useState<PartnerVoucherBalanceLine[]>([]);
  const [balLinesLoading, setBalLinesLoading] = useState(false);
  const [balLinesError, setBalLinesError] = useState(false);
  const [cariPickOpen, setCariPickOpen] = useState(false);
  const [cariPickMode, setCariPickMode] = useState<'borc' | 'alacak'>('borc');
  const [personnelPickOpen, setPersonnelPickOpen] = useState(false);
  // PI bölümü için Türkiye KDV/ÖTV oran kataloğu (mal kabul ekranıyla aynı kaynak).
  const [piVatRateCatalog, setPiVatRateCatalog] = useState<TurkeyVatRateOption[]>([]);

  const headerMetaDisabled =
    !p.canManage || (p.docLocked && !(p.editingHeaderFields ?? false));

  /** Mal kabulden oluşan PI: satınalma faturası alanları salt okunur (başlık düzenleme açık olsa bile). */
  const piSatinalmaAlanlariDisabled =
    headerMetaDisabled || Boolean(p.linkedPurchaseReceiptId?.trim());

  /** PI seçildiğinde KDV/ÖTV listbox'ı için katalog yükle (yalnız bir kez). */
  useEffect(() => {
    if (p.voucherType !== 'SUPPLIER_PURCHASE_INVOICE') return;
    if (piVatRateCatalog.length > 0) return;
    let alive = true;
    listTurkeyVatRates()
      .then((list) => {
        if (!alive) return;
        setPiVatRateCatalog(list.length ? list : FALLBACK_TURKEY_VAT_OPTIONS);
      })
      .catch(() => {
        if (!alive) return;
        setPiVatRateCatalog(FALLBACK_TURKEY_VAT_OPTIONS);
      });
    return () => {
      alive = false;
    };
  }, [p.voucherType, piVatRateCatalog.length]);

  /** PI vergi kırılımı: matrah, oranlar ve hesaplanan tutarlar (özet kart için). */
  const piMoney = useMemo(() => {
    const matrah = piParseDecimalLoose(p.piTaxableAmount);
    const vatPct = piParseDecimalLoose(p.piVatRate);
    const otvPct = piParseDecimalLoose(p.piOtvRate);
    const vatAmt = matrah * (vatPct / 100);
    const otvAmt = matrah * (otvPct / 100);
    const gross = matrah + vatAmt + otvAmt;
    return { matrah, vatPct, otvPct, vatAmt, otvAmt, gross };
  }, [p.piTaxableAmount, p.piVatRate, p.piOtvRate]);

  const piVatSelectOptions = useMemo(
    () => piVatBuildSelectOptions(piVatRateCatalog, p.piVatRate),
    [piVatRateCatalog, p.piVatRate],
  );
  const piOtvSelectOptions = useMemo(
    () => piVatBuildSelectOptions(piVatRateCatalog, p.piOtvRate),
    [piVatRateCatalog, p.piOtvRate],
  );

  /** F4: odak cari veya personel bölümündeyken ilgili gelişmiş arama modalını açar. */
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'F4') return;
      if (p.docLocked || p.loading || p.submitting || p.successDialogOpen) return;
      if (cariPickOpen || personnelPickOpen || balLinesMode) return;
      const raw = document.activeElement;
      if (!raw || !(raw instanceof Element)) return;
      if (raw.closest('[data-f4-scope="personnel"]')) {
        e.preventDefault();
        setPersonnelPickOpen(true);
      } else if (raw.closest('[data-f4-scope="cari-borc"]')) {
        e.preventDefault();
        setCariPickMode('borc');
        setCariPickOpen(true);
      } else if (raw.closest('[data-f4-scope="cari-alacak"]')) {
        e.preventDefault();
        setCariPickMode('alacak');
        setCariPickOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [
    p.docLocked,
    p.loading,
    p.submitting,
    p.successDialogOpen,
    cariPickOpen,
    personnelPickOpen,
    balLinesMode,
  ]);

  useEffect(() => {
    const id = p.selectedPartner?.id?.trim();
    if (!id) {
      setVoucherBal(null);
      setVoucherBalError(false);
      setVoucherBalLoading(false);
      return;
    }
    let cancelled = false;
    setVoucherBal(null);
    setVoucherBalLoading(true);
    setVoucherBalError(false);
    void getPartnerVoucherBalanceSummary(id)
      .then((rows) => {
        if (cancelled) return;
        const hit = findPartnerVoucherBalanceRow(rows, id);
        setVoucherBal(hit ?? emptyPartnerVoucherBalance(id));
      })
      .catch(() => {
        if (!cancelled) {
          setVoucherBal(null);
          setVoucherBalError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setVoucherBalLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [p.selectedPartner?.id]);

  useEffect(() => {
    const id = p.selectedCounterpartyPartner?.id?.trim();
    if (!id) {
      setVoucherBalCp(null);
      setVoucherBalCpError(false);
      setVoucherBalCpLoading(false);
      return;
    }
    let cancelled = false;
    setVoucherBalCp(null);
    setVoucherBalCpLoading(true);
    setVoucherBalCpError(false);
    void getPartnerVoucherBalanceSummary(id)
      .then((rows) => {
        if (cancelled) return;
        const hit = findPartnerVoucherBalanceRow(rows, id);
        setVoucherBalCp(hit ?? emptyPartnerVoucherBalance(id));
      })
      .catch(() => {
        if (!cancelled) {
          setVoucherBalCp(null);
          setVoucherBalCpError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setVoucherBalCpLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [p.selectedCounterpartyPartner?.id]);

  useEffect(() => {
    setBalLinesMode(null);
    setBalModalPartnerId(null);
  }, [p.selectedPartner?.id]);

  useEffect(() => {
    setBalLinesMode(null);
    setBalModalPartnerId(null);
  }, [p.selectedCounterpartyPartner?.id]);

  useEffect(() => {
    if (!balLinesMode) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setBalLinesMode(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [balLinesMode]);

  useEffect(() => {
    const id = balModalPartnerId?.trim();
    if (!balLinesMode || !id) return;
    let cancelled = false;
    setBalLinesLoading(true);
    setBalLinesError(false);
    void getPartnerVoucherBalanceLines(id)
      .then((rows) => {
        if (!cancelled) setBalLines(rows);
      })
      .catch(() => {
        if (!cancelled) {
          setBalLines([]);
          setBalLinesError(true);
        }
      })
      .finally(() => {
        if (!cancelled) setBalLinesLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [balLinesMode, balModalPartnerId]);

  const fmtVoucherAmt = (field: 'borc_total' | 'alacak_total' | 'bakiye') => {
    if (voucherBalLoading) return '…';
    if (voucherBalError) return '—';
    const v = voucherBal?.[field] ?? '0';
    return p.formatTrAmount(v, 'TRY');
  };

  const fmtVoucherAmtCp = (field: 'borc_total' | 'alacak_total' | 'bakiye') => {
    if (voucherBalCpLoading) return '…';
    if (voucherBalCpError) return '—';
    const v = voucherBalCp?.[field] ?? '0';
    return p.formatTrAmount(v, 'TRY');
  };

  const balanceCardDisabled = !p.selectedPartner?.id?.trim();
  const balanceCardDisabledCp = !p.selectedCounterpartyPartner?.id?.trim();

  const balModalPartner = useMemo(
    () =>
      [p.selectedPartner, p.selectedCounterpartyPartner].find((x) => x?.id === balModalPartnerId) ?? null,
    [p.selectedPartner, p.selectedCounterpartyPartner, balModalPartnerId],
  );

  const openBalModal = (mode: 'net' | 'borc' | 'alacak', partnerId: string | null | undefined) => {
    const id = partnerId?.trim();
    if (!id) return;
    setBalModalPartnerId(id);
    setBalLinesMode(mode);
  };

  const closeBalModal = () => {
    setBalLinesMode(null);
    setBalModalPartnerId(null);
  };

  const balLinesDisplayed = useMemo(() => {
    if (balLinesMode === 'borc') return balLines.filter((r) => Number(r.borc_local) !== 0);
    if (balLinesMode === 'alacak') return balLines.filter((r) => Number(r.alacak_local) !== 0);
    return balLines;
  }, [balLines, balLinesMode]);

  const balLinesModalTitle =
    balLinesMode === 'net'
      ? 'Güncel bakiye — onaylı fiş dökümü'
      : balLinesMode === 'borc'
        ? 'Cari borç — ilgili fişler'
        : balLinesMode === 'alacak'
          ? 'Cari alacak — ilgili fişler'
          : '';

  const cariQuickPickRows = useMemo(
    () => partnerQuickFilterRows(p.cariPartnerSearchPool, p.partnerQuery),
    [p.cariPartnerSearchPool, p.partnerQuery],
  );
  const cariAlacakSearchPool = useMemo(() => {
    if (p.voucherType !== 'PARTNER_VIRMAN' || !p.partnerId?.trim()) return p.cariPartnerSearchPool;
    return p.cariPartnerSearchPool.filter((x) => x.id !== p.partnerId.trim());
  }, [p.cariPartnerSearchPool, p.voucherType, p.partnerId]);
  const cariAlacakQuickPickRows = useMemo(
    () => partnerQuickFilterRows(cariAlacakSearchPool, p.counterpartyPartnerQuery),
    [cariAlacakSearchPool, p.counterpartyPartnerQuery],
  );
  const personnelQuickPickRows = useMemo(
    () => partnerQuickFilterRows(p.personnelPartners, p.personnelQuery),
    [p.personnelPartners, p.personnelQuery],
  );

  /** Seçili cari satırla birebir aynıysa alttaki öneri kutusunu gösterme (yanlış «eşleşen yok» / çift liste). */
  const cariQuickPickSuppressed = useMemo(
    () =>
      Boolean(
        p.selectedPartner &&
          p.partnerId === p.selectedPartner.id &&
          normQuickQuery(p.partnerQuery) === cariPartnerInputLine(p.selectedPartner),
      ),
    [p.selectedPartner, p.partnerId, p.partnerQuery],
  );
  const cariAlacakQuickPickSuppressed = useMemo(
    () =>
      Boolean(
        p.selectedCounterpartyPartner &&
          p.counterpartyPartnerId === p.selectedCounterpartyPartner.id &&
          normQuickQuery(p.counterpartyPartnerQuery) === cariPartnerInputLine(p.selectedCounterpartyPartner),
      ),
    [p.selectedCounterpartyPartner, p.counterpartyPartnerId, p.counterpartyPartnerQuery],
  );
  const personnelQuickPickSuppressed = useMemo(() => {
    const row = p.personnelPartners.find((x) => x.id === p.responsiblePersonnelId);
    if (!row) return false;
    return normQuickQuery(p.personnelQuery) === personnelPartnerInputLine(row);
  }, [p.personnelPartners, p.responsiblePersonnelId, p.personnelQuery]);

  return (
    <div className="w-full min-w-0 max-w-none space-y-6 px-4 pb-10 sm:px-5 lg:px-6">
      <nav
        className="flex w-full min-w-0 flex-wrap items-center gap-2 text-xs text-text-muted"
        aria-label="İçerik yolu"
      >
        <Link href="/dashboard" className="hover:text-text-heading">
          Pano
        </Link>
        <ChevronRight className="h-3 w-3 shrink-0 opacity-50" aria-hidden />
        <Link href="/dashboard/cari/liste" className="hover:text-text-heading">
          Cari
        </Link>
        <ChevronRight className="h-3 w-3 shrink-0 opacity-50" aria-hidden />
        <span className="font-medium text-text-heading">Fiş Oluştur</span>
      </nav>

      <div className="flex w-full min-w-0 flex-col gap-4 sm:flex-row sm:items-end sm:justify-between sm:gap-6">
        <div className="min-w-0 max-w-3xl flex-1">
          <h1 className="text-2xl font-bold leading-tight tracking-tight text-text-heading">Fiş Oluştur</h1>
          <p className="mt-1.5 text-sm text-text-muted">
            Belge türünü seçin; alanlar otomatik açılır. Kurlar belge tarihine göre TCMB tablosundan gelir.
          </p>
        </div>
        <div className="flex w-full min-w-0 shrink-0 flex-wrap items-center gap-2 sm:w-auto sm:justify-end text-xs text-text-muted">
          <div className={cn('flex items-center gap-2', p.voucherType ? 'font-medium text-emerald-600' : '')}>
            <span className="flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 text-[11px]">
              <Check className="h-3 w-3" />
            </span>
            Tür seçimi
          </div>
          <span className="text-slate-200">—</span>
          <div className="flex items-center gap-2 font-medium text-primary">
            <span className="flex h-5 w-5 items-center justify-center rounded-full bg-primary text-[11px] text-white">
              2
            </span>
            Bilgiler
          </div>
          <span className="text-slate-200">—</span>
          <div className={cn('flex items-center gap-2', p.cariOnayStep ? 'font-medium text-primary' : '')}>
            <span
              className={cn(
                'flex h-5 w-5 items-center justify-center rounded-full border border-slate-200 text-[11px]',
                p.cariOnayStep && 'bg-primary text-white',
              )}
            >
              3
            </span>
            Onay
          </div>
        </div>
      </div>

      <div className="mb-8 grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-2 2xl:grid-cols-4">
        <button
          type="button"
          disabled={p.docLocked}
          onClick={() => p.setVoucherType('PARTNER_DEBIT')}
          className={cn(
            'group rounded-2xl border bg-white p-5 text-left shadow-[0_4px_28px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5',
            p.voucherType === 'PARTNER_DEBIT'
              ? 'border-primary/60 ring-2 ring-primary/20'
              : 'border-slate-200 hover:border-primary/30',
          )}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-primary/10 text-primary">
              <ArrowDown className="h-5 w-5" aria-hidden />
            </span>
            {p.voucherType === 'PARTNER_DEBIT' ? (
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                Seçili
              </span>
            ) : null}
          </div>
          <h3 className="font-semibold text-text-heading">Cari Borç Fişi</h3>
          <p className="mt-1 text-xs leading-relaxed text-text-muted">
            Cari hesaba borç kaydı. Seri: <strong>CB</strong>
          </p>
        </button>
        <button
          type="button"
          disabled={p.docLocked}
          onClick={() => p.setVoucherType('PARTNER_CREDIT')}
          className={cn(
            'group rounded-2xl border bg-white p-5 text-left shadow-[0_4px_28px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5',
            p.voucherType === 'PARTNER_CREDIT'
              ? 'border-primary/60 ring-2 ring-primary/20'
              : 'border-slate-200 hover:border-primary/30',
          )}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600">
              <ArrowUp className="h-5 w-5" aria-hidden />
            </span>
            {p.voucherType === 'PARTNER_CREDIT' ? (
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                Seçili
              </span>
            ) : null}
          </div>
          <h3 className="font-semibold text-text-heading">Cari Alacak Fişi</h3>
          <p className="mt-1 text-xs leading-relaxed text-text-muted">
            Cari hesaba alacak kaydı. Seri: <strong>CA</strong>
          </p>
        </button>
        <button
          type="button"
          disabled={p.docLocked}
          onClick={() => p.setVoucherType('PARTNER_VIRMAN')}
          className={cn(
            'group rounded-2xl border bg-white p-5 text-left shadow-[0_4px_28px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5',
            p.voucherType === 'PARTNER_VIRMAN'
              ? 'border-primary/60 ring-2 ring-primary/20'
              : 'border-slate-200 hover:border-primary/30',
          )}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-sky-50 text-sky-700">
              <ArrowLeftRight className="h-5 w-5" />
            </span>
            {p.voucherType === 'PARTNER_VIRMAN' ? (
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                Seçili
              </span>
            ) : null}
          </div>
          <h3 className="font-semibold text-text-heading">Cari virman fişi</h3>
          <p className="mt-1 text-xs leading-relaxed text-text-muted">
            İki cari arası virman: borç cari, alacak cari. Seri: <strong>CV</strong>
          </p>
        </button>
        <button
          type="button"
          disabled={p.docLocked}
          onClick={() => p.setVoucherType('SUPPLIER_PURCHASE_INVOICE')}
          className={cn(
            'group rounded-2xl border bg-white p-5 text-left shadow-[0_4px_28px_rgba(15,23,42,0.05)] transition hover:-translate-y-0.5',
            p.voucherType === 'SUPPLIER_PURCHASE_INVOICE'
              ? 'border-primary/60 ring-2 ring-primary/20'
              : 'border-slate-200 hover:border-primary/30',
          )}
        >
          <div className="mb-3 flex items-center justify-between">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-700">
              <ShoppingBag className="h-5 w-5" aria-hidden />
            </span>
            {p.voucherType === 'SUPPLIER_PURCHASE_INVOICE' ? (
              <span className="rounded-full bg-primary/10 px-2.5 py-0.5 text-[11px] font-semibold text-primary">
                Seçili
              </span>
            ) : null}
          </div>
          <h3 className="font-semibold text-text-heading">Satınalma Faturası Alacak Kaydı</h3>
          <p className="mt-1 text-xs leading-relaxed text-text-muted">
            Tedarikçi satınalma faturası: cariye alacak. Seri: <strong>PI</strong>
          </p>
        </button>
      </div>

      {p.loading ? (
        <div className="rounded-2xl border border-slate-200/80 bg-slate-50/80 px-5 py-12 text-center text-sm text-text-muted">
          Yükleniyor…
        </div>
      ) : (
        <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_8px_28px_rgba(15,23,42,0.06)]">
          <div className="flex flex-wrap items-center justify-between gap-3 bg-gradient-to-r from-primary to-blue-600 px-5 py-3 text-white">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/15 ring-1 ring-white/25">
                <FileText className="h-4 w-4" aria-hidden />
              </span>
              <h2 className="text-sm font-semibold tracking-wide">{p.voucherTypeTitle(p.voucherType)}</h2>
              <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-medium ring-1 ring-white/20">
                {p.seriesCode} · {p.fiscalYear}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2 text-xs">
              <span className="rounded-full bg-white/15 px-2 py-0.5 font-medium ring-1 ring-white/20">
                {p.statusLabel}
              </span>
              <span className="font-mono text-[11px] opacity-95">{p.refPill}</span>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 bg-slate-50/60 px-4 py-2.5">
            <div className="flex flex-wrap items-center gap-1">
              <button
                type="button"
                onClick={() => p.router.back()}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-text-heading hover:bg-white"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Geri
              </button>
              <span className="mx-1 h-4 w-px bg-slate-200" />
              <button
                type="button"
                onClick={p.handleCariYeni}
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-text-heading hover:bg-white"
                title="Formu sıfırlar; yeni kayıt girişi için alanları temizler."
              >
                <Plus className="h-3.5 w-3.5" />
                Yeni
              </button>
              <button
                type="button"
                disabled={p.submitting || !p.canCopyLastPostedBelge}
                onClick={p.handleCopyNew}
                title={
                  p.canCopyLastPostedBelge
                    ? 'Son oluşturduğunuz belgenin bilgilerini forma yükler'
                    : 'Önce en az bir belge oluşturun'
                }
                className="inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium text-text-heading hover:bg-white disabled:opacity-50"
              >
                <Copy className="h-3.5 w-3.5" />
                Kopyala
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                className="!px-3 !py-1.5 !text-xs"
                disabled={p.submitting || p.docLocked}
                onClick={() => void p.handleTaslakKaydet()}
              >
                <Save className="h-3.5 w-3.5" />
                Taslağa kaydet
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="!px-3 !py-1.5 !text-xs"
                disabled={p.submitting}
                onClick={p.onTaslakCagir}
                title="Kayıtlı taslak listesinden seçin"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                Taslak çağır
              </Button>
              {p.showBelgeIptal || p.showBelgeSil ? (
                <div className="inline-flex flex-wrap items-center gap-1.5">
                  {p.showBelgeIptal ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="!border-amber-300/80 !px-3 !py-1.5 !text-xs !text-amber-900 hover:!bg-amber-50"
                      disabled={p.submitting || !p.canManage}
                      onClick={p.onBelgeIptalClick}
                      title="Onaylı belgeyi iptal eder"
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Belgeyi iptal et
                    </Button>
                  ) : null}
                  {p.showBelgeSil ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="!border-red-200 !px-3 !py-1.5 !text-xs !text-red-700 hover:!bg-red-50"
                      disabled={p.submitting || !p.canManage}
                      onClick={p.onBelgeSilClick}
                      title="Belgeyi veritabanından siler; kayıtlı belgede önce iptal uygulanır"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Belgeyi sil
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <Button
                type="button"
                loading={p.submitting}
                disabled={!p.canManage || p.docLocked || p.submitting}
                className="!px-3.5 !py-1.5 !text-xs"
                onClick={() => void p.handleBelgeOlustur()}
              >
                <CheckCircle2 className="h-3.5 w-3.5" />
                Belge oluştur
              </Button>
            </div>
          </div>

          <div className="grid grid-cols-12 gap-5 p-5 md:p-6">
            <div className="col-span-12 space-y-5 lg:col-span-8">
              {cariSectionShell(
                1,
                'Fiş başlığı',
                'Önce fiş tipini seçin · alt alanlar buna göre açılır',
                <div>
                <div className="grid grid-cols-1 gap-x-4 gap-y-5 md:grid-cols-12 md:gap-y-4">
                  <label className="min-w-0 space-y-1 text-sm md:col-span-6">
                    <span className="text-text-muted">
                      Fiş tipi <span className="text-red-500">*</span>
                    </span>
                    <select
                      className={cn('w-full', p.FIS_FIELD)}
                      value={p.voucherType}
                      disabled={p.docLocked}
                      onChange={(e) => p.setVoucherType(e.target.value as VoucherType)}
                    >
                      {p.voucherTypeOptions.map((o) => (
                        <option key={o.value} value={o.value}>
                          {p.voucherTypeTitle(o.value)}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="min-w-0 space-y-1 text-sm md:col-span-6">
                    <span className="text-text-muted">
                      Şube <span className="text-red-500">*</span>
                    </span>
                    <select
                      className={cn('w-full', p.FIS_FIELD)}
                      value={p.branchId}
                      disabled={p.docLocked}
                      onChange={(e) => p.setBranchId(e.target.value)}
                    >
                      {p.branches.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.code} — {b.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-sm md:col-span-3">
                    <span className={FIS_HEADER_ROW2_LABEL}>
                      Fiş tarihi <span className="text-red-500">*</span>
                    </span>
                    <input
                      type="date"
                      className={cn('w-full', p.FIS_FIELD)}
                      value={p.documentDate}
                      disabled={headerMetaDisabled}
                      onChange={(e) => p.setDocumentDate(e.target.value)}
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-sm md:col-span-2">
                    <span className={FIS_HEADER_ROW2_LABEL}>Mali yıl</span>
                    <input
                      type="number"
                      className={cn('w-full tabular-nums', p.FIS_FIELD)}
                      value={p.fiscalYear}
                      readOnly
                      disabled
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-sm md:col-span-3">
                    <span className={FIS_HEADER_ROW2_LABEL}>Fiş tipine göre önerilen seri</span>
                    <input
                      className={cn('w-full font-semibold uppercase tabular-nums', p.FIS_FIELD)}
                      value={p.suggestedSeriesCode}
                      readOnly
                      disabled
                      title="Fiş serisini aşağıda elle girebilirsiniz; bu alan yalnızca seçilen fiş tipinin varsayılanıdır."
                    />
                  </label>
                  <label className="flex min-w-0 flex-col gap-1 text-sm md:col-span-4">
                    <span className={FIS_HEADER_ROW2_LABEL}>Fiş seri / no</span>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        className={cn('min-w-0 uppercase', p.FIS_FIELD)}
                        value={p.seriesCode}
                        maxLength={4}
                        disabled={headerMetaDisabled}
                        onChange={(e) => p.setSeriesCode(e.target.value.toUpperCase().slice(0, 4))}
                        aria-label="Fiş serisi"
                      />
                      <input
                        className={cn('min-w-0 tabular-nums', p.FIS_FIELD)}
                        value={p.fisDocumentNoDraft}
                        maxLength={10}
                        disabled={headerMetaDisabled || p.loadedDocumentNo}
                        onChange={(e) => p.setFisDocumentNoDraft(e.target.value.replace(/\s/g, '').slice(0, 10))}
                        aria-label="Fiş numarası (elle)"
                      />
                    </div>
                    <p className="mt-0.5 text-[11px] leading-snug text-text-muted">
                      Özet &quot;Belge no&quot; yalnızca kayıt sonrası sistem numarasıdır; fiş no alanı ondan bağımsızdır.
                    </p>
                  </label>
                </div>
                {p.canSavePostedHeader && p.onSavePostedHeader ? (
                  <div className="mt-3 flex flex-wrap items-center justify-end gap-2 border-t border-slate-100 pt-3">
                    <span className="text-[11px] text-text-muted sm:mr-auto">
                      Kayıtlı / iptal belgede seri, tarih ve açıklama alanlarını değiştirdikten sonra kaydedin.
                    </span>
                    <Button
                      type="button"
                      variant="secondary"
                      className="!px-3 !py-1.5 !text-xs"
                      loading={p.submitting}
                      disabled={p.submitting}
                      onClick={() => void p.onSavePostedHeader?.()}
                    >
                      <Save className="h-3.5 w-3.5" />
                      Başlığı kaydet
                    </Button>
                  </div>
                ) : null}
                </div>,
              )}

              {cariSectionShell(2, 'Cari seçimi', 'F4: gelişmiş cari arama', (
                <div className="space-y-4">
                  <div data-f4-scope="cari-borc">
                    <span className="mb-1 block text-sm text-text-muted">
                      {p.voucherType === 'PARTNER_VIRMAN' ? (
                        <>
                          Borç cari (C/H) <span className="text-red-500">*</span>
                        </>
                      ) : (
                        <>
                          C/H ünvanı <span className="text-red-500">*</span>
                        </>
                      )}
                    </span>
                    <div className="flex gap-2">
                      <input
                        className={cn('min-w-0 flex-1 py-2 pl-3 pr-3', p.FIS_FIELD)}
                        placeholder="Cari ara (kod, arama adı, ünvan, VKN)…"
                        value={p.partnerQuery}
                        disabled={p.docLocked}
                        onChange={(e) => p.setPartnerQuery(e.target.value)}
                        aria-label="Borç cari ara"
                      />
                      <button
                        type="button"
                        disabled={p.docLocked}
                        onClick={() => {
                          setCariPickMode('borc');
                          setCariPickOpen(true);
                        }}
                        className={cn(
                          'inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50',
                        )}
                        aria-label="Gelişmiş cari arama"
                        title="Gelişmiş arama (F4): VKN, ünvan, arama adı, şube, sıralama"
                      >
                        <Search className="h-4 w-4" aria-hidden />
                      </button>
                    </div>
                    {!p.docLocked &&
                    p.partnerQuery.trim().length > 0 &&
                    !cariQuickPickSuppressed ? (
                      <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-slate-200/90 bg-slate-50/50 text-sm shadow-inner">
                        <PartnerQuickPickTable
                          rows={cariQuickPickRows}
                          branches={p.branches}
                          activeId={p.partnerId}
                          emptyMessage="Kriterlere uygun kayıt yok."
                          showCapHint={cariQuickPickRows.length >= 60}
                          onPick={(x) => {
                            p.setPartnerId(x.id);
                            p.setPartnerQuery(`${x.code} ${cariPartnerQuerySuffix(x)}`.trim());
                          }}
                        />
                      </div>
                    ) : null}
                  </div>
                  {p.selectedPartner ? (
                    <div className="rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/5 to-white p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-3">
                          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">
                            {(p.selectedPartner.search_name ?? p.selectedPartner.code)
                              .slice(0, 2)
                              .toUpperCase()}
                          </span>
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-text-heading">
                              {p.selectedPartner.search_name ?? p.selectedPartner.legal_name ?? '—'}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
                              <span className="font-mono">{p.selectedPartner.code}</span>
                              {p.partnerRoles.map((role) => (
                                <span
                                  key={role}
                                  className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium"
                                >
                                  {role}
                                </span>
                              ))}
                              <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px]">
                                {p.currencyCode.toUpperCase()}
                              </span>
                              {p.selectedPartner.tax_id ? (
                                <span className="text-text-muted">· VKN {p.selectedPartner.tax_id}</span>
                              ) : null}
                            </div>
                          </div>
                        </div>
                        <Link
                          href={`/dashboard/cari/goruntule/${p.selectedPartner.id}`}
                          className="text-xs font-medium text-primary hover:underline"
                        >
                          Kartı aç →
                        </Link>
                      </div>
                      <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
                        <button
                          type="button"
                          disabled={balanceCardDisabled}
                          onClick={() => openBalModal('net', p.selectedPartner?.id)}
                          className={cn(
                            'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition',
                            'hover:border-primary/40 hover:shadow-sm',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                            'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-200 disabled:hover:shadow-none',
                          )}
                          aria-label="Güncel bakiyeyi oluşturan fişleri göster"
                        >
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                            Güncel bakiye
                          </p>
                          <p className="mt-0.5 text-sm font-bold tabular-nums text-text-heading">
                            {fmtVoucherAmt('bakiye')}
                          </p>
                          <p className="text-[10px] text-text-muted">Onaylı fişler (net) · Tıkla</p>
                        </button>
                        <button
                          type="button"
                          disabled={balanceCardDisabled}
                          onClick={() => openBalModal('borc', p.selectedPartner?.id)}
                          className={cn(
                            'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition',
                            'hover:border-primary/40 hover:shadow-sm',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                            'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-200 disabled:hover:shadow-none',
                          )}
                          aria-label="Cari borç bakiyesine giren fişleri göster"
                        >
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                            Cari borç bakiye
                          </p>
                          <p className="mt-0.5 text-sm font-semibold tabular-nums text-text-heading">
                            {fmtVoucherAmt('borc_total')}
                          </p>
                          <p className="text-[10px] text-text-muted">Borç fişleri · Tıkla</p>
                        </button>
                        <button
                          type="button"
                          disabled={balanceCardDisabled}
                          onClick={() => openBalModal('alacak', p.selectedPartner?.id)}
                          className={cn(
                            'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition',
                            'hover:border-primary/40 hover:shadow-sm',
                            'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                            'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-200 disabled:hover:shadow-none',
                          )}
                          aria-label="Cari alacak bakiyesine giren fişleri göster"
                        >
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                            Cari alacak bakiye
                          </p>
                          <p className="mt-0.5 text-sm font-semibold tabular-nums text-text-heading">
                            {fmtVoucherAmt('alacak_total')}
                          </p>
                          <p className="text-[10px] text-text-muted">Alacak fişleri · Tıkla</p>
                        </button>
                        <div
                          className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                          title="Onaylı fişlerde net cari: borç toplamı − alacak toplamı (TRY)."
                        >
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                            Cari toplam (net)
                          </p>
                          <p className="mt-0.5 text-sm font-bold tabular-nums text-text-heading">
                            {fmtVoucherAmt('bakiye')}
                          </p>
                          <p className="text-[10px] text-text-muted">Borç − alacak, onaylı</p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                          <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                            Ödeme / vade günü
                          </p>
                          <p className="mt-0.5 text-sm font-semibold text-text-heading">
                            {p.selectedPartner.customer?.sales_term_days ??
                              p.selectedPartner.supplier?.purchase_term_days ??
                              '—'}
                          </p>
                        </div>
                      </div>
                    </div>
                  ) : null}
                  {p.voucherType === 'PARTNER_VIRMAN' ? (
                    <div className="border-t border-slate-100 pt-4" data-f4-scope="cari-alacak">
                      <span className="mb-1 block text-sm text-text-muted">
                        Alacak cari (C/H) <span className="text-red-500">*</span>
                      </span>
                      <div className="flex gap-2">
                        <input
                          className={cn('min-w-0 flex-1 py-2 pl-3 pr-3', p.FIS_FIELD)}
                          placeholder="Alacak cari ara (kod, arama adı, ünvan, VKN)…"
                          value={p.counterpartyPartnerQuery}
                          disabled={p.docLocked}
                          onChange={(e) => p.setCounterpartyPartnerQuery(e.target.value)}
                          aria-label="Alacak cari ara"
                        />
                        <button
                          type="button"
                          disabled={p.docLocked}
                          onClick={() => {
                            setCariPickMode('alacak');
                            setCariPickOpen(true);
                          }}
                          className={cn(
                            'inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50',
                          )}
                          aria-label="Gelişmiş alacak cari arama"
                          title="Gelişmiş arama (F4): VKN, ünvan, arama adı, şube, sıralama"
                        >
                          <Search className="h-4 w-4" aria-hidden />
                        </button>
                      </div>
                      {!p.docLocked &&
                      p.counterpartyPartnerQuery.trim().length > 0 &&
                      !cariAlacakQuickPickSuppressed ? (
                        <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-slate-200/90 bg-slate-50/50 text-sm shadow-inner">
                          <PartnerQuickPickTable
                            rows={cariAlacakQuickPickRows}
                            branches={p.branches}
                            activeId={p.counterpartyPartnerId}
                            emptyMessage="Kriterlere uygun kayıt yok."
                            showCapHint={cariAlacakQuickPickRows.length >= 60}
                            onPick={(x) => {
                              p.setCounterpartyPartnerId(x.id);
                              p.setCounterpartyPartnerQuery(
                                `${x.code} ${cariPartnerQuerySuffix(x)}`.trim(),
                              );
                            }}
                          />
                        </div>
                      ) : null}
                      {p.selectedCounterpartyPartner ? (
                        <div className="mt-3 rounded-2xl border border-primary/20 bg-gradient-to-br from-primary/5 to-white p-4">
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="flex min-w-0 items-start gap-3">
                              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-primary text-sm font-semibold text-white">
                                {(p.selectedCounterpartyPartner.search_name ?? p.selectedCounterpartyPartner.code)
                                  .slice(0, 2)
                                  .toUpperCase()}
                              </span>
                              <div className="min-w-0">
                                <p className="truncate text-sm font-semibold text-text-heading">
                                  {p.selectedCounterpartyPartner.search_name ??
                                    p.selectedCounterpartyPartner.legal_name ??
                                    '—'}
                                </p>
                                <div className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[11px] text-text-muted">
                                  <span className="font-mono">{p.selectedCounterpartyPartner.code}</span>
                                  {p.counterpartyPartnerRoles.map((role) => (
                                    <span
                                      key={role}
                                      className="rounded-full border border-slate-200 bg-white px-2 py-0.5 text-[11px] font-medium"
                                    >
                                      {role}
                                    </span>
                                  ))}
                                  <span className="rounded-full border border-slate-200 bg-white px-2 py-0.5 font-mono text-[11px]">
                                    {p.currencyCode.toUpperCase()}
                                  </span>
                                  {p.selectedCounterpartyPartner.tax_id ? (
                                    <span className="text-text-muted">· VKN {p.selectedCounterpartyPartner.tax_id}</span>
                                  ) : null}
                                </div>
                              </div>
                            </div>
                            <Link
                              href={`/dashboard/cari/goruntule/${p.selectedCounterpartyPartner.id}`}
                              className="text-xs font-medium text-primary hover:underline"
                            >
                              Kartı aç →
                            </Link>
                          </div>
                          <div className="mt-4 grid grid-cols-2 gap-2 md:grid-cols-4">
                            <button
                              type="button"
                              disabled={balanceCardDisabledCp}
                              onClick={() => openBalModal('net', p.selectedCounterpartyPartner?.id)}
                              className={cn(
                                'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition',
                                'hover:border-primary/40 hover:shadow-sm',
                                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                                'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-200 disabled:hover:shadow-none',
                              )}
                              aria-label="Güncel bakiyeyi oluşturan fişleri göster (alacak cari)"
                            >
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                                Güncel bakiye
                              </p>
                              <p className="mt-0.5 text-sm font-bold tabular-nums text-text-heading">
                                {fmtVoucherAmtCp('bakiye')}
                              </p>
                              <p className="text-[10px] text-text-muted">Onaylı fişler (net) · Tıkla</p>
                            </button>
                            <button
                              type="button"
                              disabled={balanceCardDisabledCp}
                              onClick={() => openBalModal('borc', p.selectedCounterpartyPartner?.id)}
                              className={cn(
                                'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition',
                                'hover:border-primary/40 hover:shadow-sm',
                                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                                'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-200 disabled:hover:shadow-none',
                              )}
                              aria-label="Cari borç bakiyesine giren fişleri göster (alacak cari)"
                            >
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                                Cari borç bakiye
                              </p>
                              <p className="mt-0.5 text-sm font-semibold tabular-nums text-text-heading">
                                {fmtVoucherAmtCp('borc_total')}
                              </p>
                              <p className="text-[10px] text-text-muted">Borç fişleri · Tıkla</p>
                            </button>
                            <button
                              type="button"
                              disabled={balanceCardDisabledCp}
                              onClick={() => openBalModal('alacak', p.selectedCounterpartyPartner?.id)}
                              className={cn(
                                'rounded-xl border border-slate-200 bg-white px-3 py-2.5 text-left transition',
                                'hover:border-primary/40 hover:shadow-sm',
                                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/30',
                                'disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:border-slate-200 disabled:hover:shadow-none',
                              )}
                              aria-label="Cari alacak bakiyesine giren fişleri göster (alacak cari)"
                            >
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                                Cari alacak bakiye
                              </p>
                              <p className="mt-0.5 text-sm font-semibold tabular-nums text-text-heading">
                                {fmtVoucherAmtCp('alacak_total')}
                              </p>
                              <p className="text-[10px] text-text-muted">Alacak fişleri · Tıkla</p>
                            </button>
                            <div
                              className="rounded-xl border border-slate-200 bg-white px-3 py-2.5"
                              title="Onaylı fişlerde net cari: borç toplamı − alacak toplamı (TRY)."
                            >
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                                Cari toplam (net)
                              </p>
                              <p className="mt-0.5 text-sm font-bold tabular-nums text-text-heading">
                                {fmtVoucherAmtCp('bakiye')}
                              </p>
                              <p className="text-[10px] text-text-muted">Borç − alacak, onaylı</p>
                            </div>
                            <div className="rounded-xl border border-slate-200 bg-white px-3 py-2.5">
                              <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                                Ödeme / vade günü
                              </p>
                              <p className="mt-0.5 text-sm font-semibold text-text-heading">
                                {p.selectedCounterpartyPartner.customer?.sales_term_days ??
                                  p.selectedCounterpartyPartner.supplier?.purchase_term_days ??
                                  '—'}
                              </p>
                            </div>
                          </div>
                        </div>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              ))}

              {cariSectionShell(3, 'Sorumlu personel', 'F4: gelişmiş personel arama', (
                <div data-f4-scope="personnel">
                  <span className="mb-1 block text-sm text-text-muted">Personel</span>
                  <div className="flex gap-2">
                    <input
                      className={cn('min-w-0 flex-1 py-2 pl-3 pr-3', p.FIS_FIELD)}
                      placeholder="Personel ara (kod, arama adı, ünvan, VKN)…"
                      value={p.personnelQuery}
                      disabled={p.docLocked}
                      onChange={(e) => p.setPersonnelQuery(e.target.value)}
                      aria-label="Personel ara"
                    />
                    <button
                      type="button"
                      disabled={p.docLocked}
                      onClick={() => setPersonnelPickOpen(true)}
                      className={cn(
                        'inline-flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-white px-3 py-2 text-slate-600 shadow-sm transition hover:bg-slate-50 disabled:opacity-50',
                      )}
                      aria-label="Gelişmiş personel arama"
                      title="Gelişmiş arama (F4): VKN, ünvan, arama adı, şube, sıralama"
                    >
                      <Search className="h-4 w-4" aria-hidden />
                    </button>
                  </div>
                  {!p.docLocked &&
                  p.personnelQuery.trim().length > 0 &&
                  !personnelQuickPickSuppressed ? (
                    <div className="mt-2 max-h-64 overflow-auto rounded-xl border border-slate-200/90 bg-slate-50/50 text-sm shadow-inner">
                      <PartnerQuickPickTable
                        rows={personnelQuickPickRows}
                        branches={p.branches}
                        activeId={p.responsiblePersonnelId}
                        emptyMessage="Kriterlere uygun kayıt yok."
                        showCapHint={personnelQuickPickRows.length >= 60}
                        onPick={(x) => {
                          p.setResponsiblePersonnelId(x.id);
                          const u =
                            x.search_name?.trim() ||
                            x.legal_name?.trim() ||
                            [x.first_name, x.last_name].filter(Boolean).join(' ').trim() ||
                            '';
                          p.setPersonnelQuery(`${x.code} ${u}`.trim());
                        }}
                      />
                    </div>
                  ) : null}
                </div>
              ))}

              {p.voucherType === 'SUPPLIER_PURCHASE_INVOICE'
                ? cariSectionShell(
                    4,
                    'Satınalma faturası bilgileri',
                    p.linkedPurchaseReceiptId?.trim()
                      ? 'Satınalma süreçlerinden aktarıldı; fatura bilgileri salt okunur.'
                      : 'Tedarikçi faturasına özgü alanlar (PI serisi). Tarih ve oranlar girildikçe brüt otomatik hesaplanır ve aşağıdaki «Tutar» alanına yansır.',
                    (
                      <div className="space-y-5">
                        {/* — Belge başlığı: fatura no + belge türü — */}
                        <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-12">
                          <label className="min-w-0 space-y-1 text-sm md:col-span-7">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                              Tedarikçi fatura no <span className="text-red-500">*</span>
                            </span>
                            <input
                              className={cn('w-full', p.FIS_FIELD)}
                              value={p.piSupplierInvoiceNo}
                              disabled={piSatinalmaAlanlariDisabled}
                              maxLength={64}
                              placeholder="Örn. ABC2026000001234"
                              onChange={(e) => p.setPiSupplierInvoiceNo(e.target.value)}
                            />
                            <span className="block text-[11px] text-text-muted">
                              Tedarikçinin faturasındaki resmi seri/sıra numarası.
                            </span>
                          </label>
                          <label className="min-w-0 space-y-1 text-sm md:col-span-5">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                              Belge türü
                            </span>
                            <select
                              className={cn('w-full', p.FIS_FIELD)}
                              value={p.piSupplierInvoiceDocKind}
                              disabled={piSatinalmaAlanlariDisabled}
                              onChange={(e) =>
                                p.setPiSupplierInvoiceDocKind(
                                  e.target.value as
                                    | ''
                                    | 'E_INVOICE'
                                    | 'E_ARCHIVE'
                                    | 'PAPER'
                                    | 'DELIVERY_NOTE',
                                )
                              }
                            >
                              <option value="">— Seçiniz —</option>
                              <option value="E_INVOICE">e-Fatura</option>
                              <option value="E_ARCHIVE">e-Arşiv fatura</option>
                              <option value="PAPER">Kağıt fatura</option>
                              <option value="DELIVERY_NOTE">İrsaliyeli fatura</option>
                            </select>
                          </label>
                        </div>

                        {/* — Tarihler: Belge tarihi (eski Fatura tarihi) + Kayıt tarihi (read-only) — */}
                        <div className="grid grid-cols-1 gap-x-4 gap-y-3 md:grid-cols-12">
                          <label className="min-w-0 space-y-1 text-sm md:col-span-4">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                              Belge tarihi
                            </span>
                            <input
                              type="date"
                              className={cn('w-full', p.FIS_FIELD)}
                              value={p.piSupplierInvoiceDate}
                              disabled={piSatinalmaAlanlariDisabled}
                              onChange={(e) => p.setPiSupplierInvoiceDate(e.target.value)}
                            />
                            <span className="block text-[11px] text-text-muted">
                              Belgenin efektif tarihi (eskiden «Fatura tarihi»). Boş bırakılırsa fiş tarihi kullanılır.
                            </span>
                          </label>
                          <label className="min-w-0 space-y-1 text-sm md:col-span-4">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                              Kayıt tarihi
                            </span>
                            <input
                              type="text"
                              readOnly
                              className={cn('w-full cursor-not-allowed bg-muted/40', p.FIS_FIELD)}
                              value={piFormatTrDate(p.piRecordCreatedAt)}
                              tabIndex={-1}
                              aria-label="Kayıt tarihi (kapalı)"
                            />
                            <span className="block text-[11px] text-text-muted">
                              Kaydın oluşturulduğu tarih (otomatik, değiştirilemez).
                            </span>
                          </label>
                          <label className="min-w-0 space-y-1 text-sm md:col-span-2">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                              Ödeme koşulu (gün)
                            </span>
                            {piSatinalmaAlanlariDisabled ? (
                              <input
                                type="text"
                                readOnly
                                tabIndex={-1}
                                className={cn(
                                  'w-full cursor-not-allowed bg-muted/40 tabular-nums',
                                  p.FIS_FIELD,
                                )}
                                value={
                                  p.piPaymentTermDays.trim()
                                    ? `${p.piPaymentTermDays.replace(/\D/g, '')} gün`
                                    : '—'
                                }
                                aria-label="Ödeme koşulu (gün, salt okunur)"
                              />
                            ) : (
                              <input
                                type="number"
                                min={0}
                                max={3650}
                                className={cn('w-full tabular-nums', p.FIS_FIELD)}
                                value={p.piPaymentTermDays}
                                placeholder="Örn. 30"
                                onChange={(e) =>
                                  p.setPiPaymentTermDays(e.target.value.replace(/[^\d]/g, ''))
                                }
                              />
                            )}
                          </label>
                          <label className="min-w-0 space-y-1 text-sm md:col-span-2">
                            <span className="block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                              Vade tarihi
                            </span>
                            <input
                              type="date"
                              className={cn('w-full', p.FIS_FIELD)}
                              value={p.piDueDate}
                              disabled={piSatinalmaAlanlariDisabled}
                              onChange={(e) => p.setPiDueDate(e.target.value)}
                            />
                          </label>
                        </div>

                        {/* — Vergi kırılımı kart: solda giriş, sağda otomatik hesap özeti — */}
                        <div className="overflow-hidden rounded-xl border border-border/70 bg-gradient-to-br from-white to-slate-50/60">
                          <div className="flex items-center gap-2 border-b border-border/70 bg-white/70 px-4 py-2.5">
                            <span
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md bg-primary-soft text-[11px] font-bold text-primary"
                              aria-hidden
                            >
                              ₺
                            </span>
                            <h4 className="text-[12px] font-semibold uppercase tracking-wide text-text-muted">
                              Vergi kırılımı &amp; otomatik hesap
                            </h4>
                          </div>
                          <div className="grid grid-cols-1 gap-0 lg:grid-cols-5">
                            {/* Sol: girişler */}
                            <div className="grid grid-cols-1 gap-3 px-4 py-4 sm:grid-cols-3 lg:col-span-3 lg:border-r lg:border-border/70">
                              <label className="min-w-0 space-y-1 text-sm">
                                <span className="block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                                  Matrah (KDV hariç)
                                </span>
                                <input
                                  className={cn('w-full tabular-nums text-right', p.FIS_FIELD)}
                                  value={p.piTaxableAmount}
                                  disabled={piSatinalmaAlanlariDisabled}
                                  inputMode="decimal"
                                  placeholder="0,00"
                                  onChange={(e) => p.setPiTaxableAmount(e.target.value)}
                                />
                              </label>
                              <label className="min-w-0 space-y-1 text-sm">
                                <span className="block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                                  KDV oranı (%)
                                </span>
                                <select
                                  className={cn('w-full tabular-nums', p.FIS_FIELD)}
                                  value={piVatCanonicalKey(p.piVatRate)}
                                  disabled={piSatinalmaAlanlariDisabled}
                                  onChange={(e) => p.setPiVatRate(e.target.value)}
                                  aria-label="KDV oranı"
                                >
                                  {piVatSelectOptions.map((o) => (
                                    <option
                                      key={`pi-vat-${piVatCanonicalKey(o.rate_percent)}`}
                                      value={piVatCanonicalKey(o.rate_percent)}
                                      title={o.label}
                                    >
                                      {o.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <label className="min-w-0 space-y-1 text-sm">
                                <span className="block text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                                  ÖTV oranı (%)
                                </span>
                                <select
                                  className={cn('w-full tabular-nums', p.FIS_FIELD)}
                                  value={piVatCanonicalKey(p.piOtvRate)}
                                  disabled={piSatinalmaAlanlariDisabled}
                                  onChange={(e) => p.setPiOtvRate(e.target.value)}
                                  aria-label="ÖTV oranı"
                                >
                                  {piOtvSelectOptions.map((o) => (
                                    <option
                                      key={`pi-otv-${piVatCanonicalKey(o.rate_percent)}`}
                                      value={piVatCanonicalKey(o.rate_percent)}
                                      title={o.label}
                                    >
                                      {o.label}
                                    </option>
                                  ))}
                                </select>
                              </label>
                              <p className="col-span-full text-[11px] leading-relaxed text-text-muted">
                                Mal kabul ekranıyla aynı KDV/ÖTV katalogu kullanılır. Oran seçildiğinde tutarlar
                                anlık hesaplanır; brüt aşağıdaki «Tutar» alanına otomatik yazılır.
                              </p>
                            </div>

                            {/* Sağ: otomatik hesap özeti */}
                            <dl className="grid grid-cols-2 gap-x-4 gap-y-2 bg-slate-50/70 px-4 py-4 lg:col-span-2 lg:grid-cols-1 lg:gap-y-2">
                              <div className="flex items-baseline justify-between gap-3">
                                <dt className="text-[11px] font-medium uppercase tracking-wide text-text-muted">
                                  Net (matrah)
                                </dt>
                                <dd className="text-sm font-semibold tabular-nums text-text-heading">
                                  {piFormatTRY(piMoney.matrah)}
                                </dd>
                              </div>
                              <div className="flex items-baseline justify-between gap-3">
                                <dt className="text-[11px] font-medium uppercase tracking-wide text-text-muted">
                                  KDV ({piMoney.vatPct ? `%${piMoney.vatPct}` : '%0'})
                                </dt>
                                <dd className="text-sm font-semibold tabular-nums text-text-body">
                                  {piFormatTRY(piMoney.vatAmt)}
                                </dd>
                              </div>
                              <div className="flex items-baseline justify-between gap-3">
                                <dt className="text-[11px] font-medium uppercase tracking-wide text-text-muted">
                                  ÖTV ({piMoney.otvPct ? `%${piMoney.otvPct}` : '%0'})
                                </dt>
                                <dd className="text-sm font-semibold tabular-nums text-text-body">
                                  {piFormatTRY(piMoney.otvAmt)}
                                </dd>
                              </div>
                              <div className="col-span-2 mt-1 flex items-baseline justify-between gap-3 border-t border-border/60 pt-2 lg:col-span-1">
                                <dt className="text-[11px] font-bold uppercase tracking-wide text-primary">
                                  Brüt (KDV + ÖTV dahil)
                                </dt>
                                <dd className="text-base font-bold tabular-nums text-primary">
                                  {piFormatTRY(piMoney.gross)}
                                </dd>
                              </div>
                            </dl>
                          </div>
                        </div>
                      </div>
                    ),
                  )
                : null}

              {cariSectionShell(p.voucherType === 'SUPPLIER_PURCHASE_INVOICE' ? 5 : 4, 'Açıklama', undefined, (
                <div className="grid grid-cols-12 gap-4">
                  <label className="col-span-12 space-y-1 text-sm">
                    <span className="text-text-muted">Açıklama</span>
                    <textarea
                      className={cn('min-h-[84px] w-full resize-y', p.FIS_FIELD)}
                      value={p.headerText}
                      disabled={headerMetaDisabled}
                      onChange={(e) => p.setHeaderText(e.target.value)}
                      placeholder="Fiş açıklaması, referans belge no…"
                    />
                  </label>
                  <label className="col-span-12 space-y-1 text-sm md:col-span-6">
                    <span className="text-text-muted">Özel kod</span>
                    <input
                      className={cn('w-full', p.FIS_FIELD)}
                      value={p.cariCustomCode}
                      disabled={headerMetaDisabled}
                      onChange={(e) => p.setCariCustomCode(e.target.value)}
                      placeholder="Örn. PRJ-2026-01"
                    />
                  </label>
                  <label className="col-span-12 space-y-1 text-sm md:col-span-6">
                    <span className="text-text-muted">Genel grup</span>
                    <input
                      className={cn('w-full', p.FIS_FIELD)}
                      value={p.cariGroup}
                      disabled={headerMetaDisabled}
                      onChange={(e) => p.setCariGroup(e.target.value)}
                      placeholder="Proje / grup"
                    />
                  </label>
                </div>
              ))}

              {cariSectionShell(
                p.voucherType === 'SUPPLIER_PURCHASE_INVOICE' ? 6 : 5,
                'Tutar',
                p.generalRatesData
                  ? `Kur tarihi: ${p.generalRatesData.resolved_date}${p.generalRatesData.used_fallback ? ' (fallback)' : ''}`
                  : p.generalRatesLoading
                    ? 'Kurlar yükleniyor…'
                    : undefined,
                <div className="space-y-4">
                  {p.generalRatesError ? (
                    <p className="text-xs text-amber-700">{p.generalRatesError}</p>
                  ) : null}
                  <div className="grid grid-cols-12 gap-3">
                    <label className="col-span-6 space-y-1 text-sm md:col-span-3">
                      <span className="text-text-muted">Döviz türü</span>
                      <select
                        className={cn('w-full uppercase', p.FIS_FIELD)}
                        value={p.cariCurrencyPreset}
                        disabled={p.docLocked}
                        onChange={(e) => {
                          const v = e.target.value as CariPresetCurrency | 'OTHER';
                          p.setCariCurrencyPreset(v);
                          p.setFxRateUserTouched(false);
                          if (v === 'OTHER') {
                            const o = p.cariCurrencyOther.trim().toUpperCase().slice(0, 3) || 'USD';
                            p.setCariCurrencyOther(o);
                            p.setCurrencyCode(o);
                          } else {
                            p.setCurrencyCode(v);
                            p.setCariCurrencyOther('');
                          }
                        }}
                      >
                        {CARI_PRESET_CURRENCIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                        <option value="OTHER">Diğer (ISO)</option>
                      </select>
                    </label>
                    {p.cariCurrencyPreset === 'OTHER' ? (
                      <label className="col-span-6 space-y-1 text-sm md:col-span-3">
                        <span className="text-text-muted">ISO kod</span>
                        <input
                          className={cn('w-full uppercase', p.FIS_FIELD)}
                          value={p.cariCurrencyOther}
                          disabled={p.docLocked}
                          maxLength={3}
                          onChange={(e) => {
                            const t = e.target.value.toUpperCase().replace(/[^A-Z]/g, '').slice(0, 3);
                            p.setCariCurrencyOther(t);
                            if (t.length === 3) {
                              p.setCurrencyCode(t);
                              p.setFxRateUserTouched(false);
                            }
                          }}
                        />
                      </label>
                    ) : null}
                    <label className="col-span-6 space-y-1 text-sm md:col-span-3">
                      <span className="text-text-muted">Kur (→ TRY)</span>
                      <input
                        className={cn('w-full tabular-nums', p.FIS_FIELD)}
                        value={p.fxRate}
                        disabled={p.docLocked || p.currencyCode.toUpperCase() === 'TRY'}
                        onChange={(e) => {
                          p.setFxRateUserTouched(true);
                          p.setFxRate(e.target.value);
                        }}
                      />
                    </label>
                    <label className="col-span-12 space-y-1 text-sm md:col-span-6">
                      <span className="text-text-muted">
                        Tutar ({p.currencyCode.toUpperCase()}) <span className="text-red-500">*</span>
                      </span>
                      <FormattedAmountInput
                        className="w-full"
                        size="large"
                        currencyCode={p.currencyCode}
                        value={
                          p.currencyCode.toUpperCase() === 'TRY' ? p.amountLocal : p.amountForeign
                        }
                        disabled={p.docLocked}
                        readOnly={p.voucherType === 'SUPPLIER_PURCHASE_INVOICE'}
                        onChange={(v) => {
                          if (p.currencyCode.toUpperCase() === 'TRY') {
                            p.setAmountLocal(v);
                          } else {
                            p.setAmountForeign(v);
                          }
                        }}
                      />
                      {p.voucherType === 'SUPPLIER_PURCHASE_INVOICE' ? (
                        <p className="mt-1 text-[11px] text-text-muted">
                          PI fişinde tutar; matrah ve KDV/ÖTV oranlarından otomatik hesaplanır.
                        </p>
                      ) : null}
                    </label>
                  </div>
                  {p.currencyCode.toUpperCase() !== 'TRY' ? (
                    <div className="space-y-3 rounded-2xl border border-emerald-100 bg-emerald-50/50 p-4">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-semibold uppercase tracking-wide text-emerald-800">
                            TRY karşılığı
                          </p>
                          <p className="mt-1 text-[11px] text-text-muted">
                            Döviz × kur; &quot;Elle düzenle&quot; ile TRY tutarını doğrudan yazabilirsiniz.
                          </p>
                        </div>
                        <label className="flex cursor-pointer items-center gap-2 text-[11px] text-text-heading">
                          <input
                            type="checkbox"
                            className="rounded border-slate-300"
                            checked={p.amountTryManual}
                            disabled={p.docLocked}
                            onChange={(e) => p.setAmountTryManual(e.target.checked)}
                          />
                          Elle düzenle (TRY)
                        </label>
                      </div>
                      <div>
                        <span className="mb-1 block text-sm text-text-muted">Tutar (TRY)</span>
                        <FormattedAmountInput
                          className="w-full"
                          size="large"
                          currencyCode="TRY"
                          value={p.amountLocal}
                          readOnly={!p.amountTryManual || p.docLocked}
                          disabled={p.docLocked && !p.amountTryManual}
                          onChange={(v) => p.setAmountLocal(v)}
                        />
                        <p className="mt-1 text-[11px] text-text-muted">{p.tryEquivFormula}</p>
                      </div>
                    </div>
                  ) : null}
                </div>,
              )}
            </div>

            <aside className="col-span-12 space-y-5 lg:col-span-4">
              <div className="overflow-hidden rounded-2xl border border-slate-200/90 bg-white shadow-[0_4px_28px_rgba(15,23,42,0.05)]">
                <div className="flex items-center gap-2 border-b border-slate-100 px-4 py-3">
                  <span className="text-primary">
                    <Receipt className="h-4 w-4" aria-hidden />
                  </span>
                  <h3 className="text-sm font-semibold text-text-heading">Özet</h3>
                </div>
                <dl className="divide-y divide-slate-100 text-sm">
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <dt className="text-text-muted">Belge no</dt>
                    <dd className="font-mono text-text-heading">{p.belgeNoTop}</dd>
                  </div>
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <dt className="text-text-muted">Durum</dt>
                    <dd>
                      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
                        {p.statusLabel}
                      </span>
                    </dd>
                  </div>
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <dt className="text-text-muted">Cari</dt>
                    <dd className="max-w-[10rem] truncate text-right text-text-heading">
                      {p.selectedPartner?.search_name ?? p.selectedPartner?.legal_name ?? '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <dt className="text-text-muted">Ekleyen</dt>
                    <dd className="truncate text-right text-text-heading">
                      {p.authUser?.full_name?.trim() || '—'}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between px-4 py-2.5">
                    <dt className="text-text-muted">Döviz</dt>
                    <dd className="font-mono text-text-heading">{p.currencyCode.toUpperCase()}</dd>
                  </div>
                  <div className="flex items-center justify-between bg-slate-50/60 px-4 py-3">
                    <dt className="font-medium text-text-heading">Toplam (TRY)</dt>
                    <dd className="text-base font-bold tabular-nums text-text-heading">
                      {p.formatTrAmount(p.amountLocal, 'TRY')}
                    </dd>
                  </div>
                </dl>
              </div>
              <div className="rounded-2xl border border-slate-200/90 bg-white p-3">
                <p className="mb-2 px-1 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                  Kısayollar
                </p>
                <div className="flex flex-col gap-2 text-[11px] text-text-muted">
                  <span>
                    <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px]">
                      Ctrl
                    </kbd>{' '}
                    +{' '}
                    <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px]">
                      S
                    </kbd>{' '}
                    Taslağa kaydet
                  </span>
                  <span>
                    <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px]">
                      Ctrl
                    </kbd>{' '}
                    +{' '}
                    <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px]">
                      Enter
                    </kbd>{' '}
                    Belge oluştur
                  </span>
                  <span>
                    <kbd className="rounded border border-slate-200 bg-slate-50 px-1.5 py-0.5 font-mono text-[10px]">
                      Esc
                    </kbd>{' '}
                    Vazgeç (giriş alanı dışındayken)
                  </span>
                </div>
              </div>
            </aside>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 bg-slate-50/50 px-5 py-3">
            <p className="text-[11px] text-text-muted">
              Son değişiklik: <strong>—</strong> · Otomatik kayıt kapalı
            </p>
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" variant="ghost" className="!text-xs" onClick={() => p.router.back()}>
                Vazgeç
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="!text-xs"
                disabled={p.submitting || p.docLocked}
                onClick={() => void p.handleTaslakKaydet()}
              >
                Taslağa kaydet
              </Button>
              <Button
                type="button"
                variant="secondary"
                className="!text-xs"
                disabled={p.submitting}
                onClick={p.onTaslakCagir}
              >
                Taslak çağır
              </Button>
              {p.showBelgeIptal || p.showBelgeSil ? (
                <div className="inline-flex flex-wrap items-center gap-1.5">
                  {p.showBelgeIptal ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="!border-amber-300/80 !text-xs !text-amber-900 hover:!bg-amber-50"
                      disabled={p.submitting || !p.canManage}
                      onClick={p.onBelgeIptalClick}
                    >
                      <Ban className="h-3.5 w-3.5" />
                      Belgeyi iptal et
                    </Button>
                  ) : null}
                  {p.showBelgeSil ? (
                    <Button
                      type="button"
                      variant="secondary"
                      className="!border-red-200 !text-xs !text-red-700 hover:!bg-red-50"
                      disabled={p.submitting || !p.canManage}
                      onClick={p.onBelgeSilClick}
                      title="Belgeyi veritabanından siler; kayıtlı belgede önce iptal uygulanır"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Belgeyi sil
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <Button
                type="button"
                loading={p.submitting}
                className="!text-xs"
                disabled={!p.canManage || p.docLocked || p.submitting}
                onClick={() => void p.handleBelgeOlustur()}
              >
                Belge oluştur
              </Button>
            </div>
          </div>
        </div>
      )}

      {p.err ? <p className="text-sm text-error">{p.err}</p> : null}

      <PartnerPickModal
        open={cariPickOpen}
        onClose={() => setCariPickOpen(false)}
        title={cariPickMode === 'alacak' ? 'Alacak cari ara' : 'Cari ara'}
        partners={cariPickMode === 'alacak' ? cariAlacakSearchPool : p.cariPartnerSearchPool}
        branches={p.branches}
        currentBranchId={p.branchId}
        fieldClass={p.FIS_FIELD}
        disabled={p.docLocked}
        initialSearchSeed={cariPickMode === 'alacak' ? p.counterpartyPartnerQuery : p.partnerQuery}
        onSelect={(row) => {
          if (cariPickMode === 'alacak') {
            p.setCounterpartyPartnerId(row.id);
            p.setCounterpartyPartnerQuery(`${row.code} ${cariPartnerQuerySuffix(row)}`.trim());
          } else {
            p.setPartnerId(row.id);
            p.setPartnerQuery(`${row.code} ${cariPartnerQuerySuffix(row)}`.trim());
          }
        }}
      />
      <PartnerPickModal
        open={personnelPickOpen}
        onClose={() => setPersonnelPickOpen(false)}
        title="Personel ara"
        partners={p.personnelPartners}
        branches={p.branches}
        currentBranchId={p.branchId}
        fieldClass={p.FIS_FIELD}
        disabled={p.docLocked}
        initialSearchSeed={p.personnelQuery}
        onSelect={(row) => {
          p.setResponsiblePersonnelId(row.id);
          const unvan =
            row.search_name?.trim() ||
            row.legal_name?.trim() ||
            [row.first_name, row.last_name].filter(Boolean).join(' ').trim() ||
            '';
          p.setPersonnelQuery(`${row.code} ${unvan}`.trim());
        }}
      />

      {balLinesMode && balModalPartnerId ? (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm"
          role="presentation"
          onClick={closeBalModal}
        >
          <div
            className="flex max-h-[min(90vh,720px)] w-full max-w-4xl flex-col overflow-hidden rounded-[1.25rem] border border-border/80 bg-white shadow-xl"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cari-bal-lines-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex shrink-0 items-start justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div className="min-w-0">
                <h2 id="cari-bal-lines-title" className="text-base font-semibold text-text-heading">
                  {balLinesModalTitle}
                </h2>
                <p className="mt-1 truncate text-xs text-text-muted">
                  {balModalPartner
                    ? `${balModalPartner.code} — ${balModalPartner.search_name ?? balModalPartner.legal_name ?? '—'}`
                    : balModalPartnerId}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-2">
                <Link
                  href={`/dashboard/cari/fis-kayitlari?partner_id=${encodeURIComponent(balModalPartnerId)}`}
                  className="text-xs font-medium text-primary hover:underline"
                  onClick={closeBalModal}
                >
                  Tüm fiş kayıtları →
                </Link>
                <Button type="button" variant="secondary" className="!text-xs" onClick={closeBalModal}>
                  Kapat
                </Button>
              </div>
            </div>
            <div className="min-h-0 flex-1 overflow-auto px-3 py-3 sm:px-5">
              {balLinesLoading ? (
                <p className="py-12 text-center text-sm text-text-muted">Yükleniyor…</p>
              ) : balLinesError ? (
                <p className="py-12 text-center text-sm text-error">Liste yüklenemedi.</p>
              ) : balLinesDisplayed.length === 0 ? (
                <p className="py-12 text-center text-sm text-text-muted">Bu görünüm için kayıt yok.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[880px] text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50/80 text-[11px] font-semibold uppercase tracking-wide text-text-muted">
                      <tr>
                        <th className="px-2 py-2.5">Tarih</th>
                        <th className="px-2 py-2.5">Belge no</th>
                        <th className="px-2 py-2.5">Tür</th>
                        <th className="px-2 py-2.5 text-right">Fiş tutarı</th>
                        <th className="px-2 py-2.5 text-right">Borç (cari)</th>
                        <th className="px-2 py-2.5 text-right">Alacak (cari)</th>
                        <th className="px-2 py-2.5 text-right">Net</th>
                        <th className="px-2 py-2.5 whitespace-nowrap">İşlem</th>
                      </tr>
                    </thead>
                    <tbody>
                      {balLinesDisplayed.map((r) => (
                        <tr key={r.voucher_id} className="border-b border-slate-100/90">
                          <td className="px-2 py-2 tabular-nums text-text-body">{r.document_date}</td>
                          <td className="px-2 py-2 font-mono text-xs">
                            {r.fiscal_year} / {r.document_number_10 ?? '—'}
                          </td>
                          <td className="px-2 py-2">
                            {BALANCE_LINE_VTYPE_LABEL[r.voucher_type] ?? r.voucher_type}
                          </td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums text-text-body">
                            {p.formatTrAmount(r.amount_local, r.currency_code)}
                          </td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums text-text-body">
                            {Number(r.borc_local) === 0 ? '—' : p.formatTrAmount(r.borc_local, 'TRY')}
                          </td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums text-text-body">
                            {Number(r.alacak_local) === 0 ? '—' : p.formatTrAmount(r.alacak_local, 'TRY')}
                          </td>
                          <td className="px-2 py-2 text-right font-mono tabular-nums font-medium text-text-heading">
                            {p.formatTrAmount(r.net_local, 'TRY')}
                          </td>
                          <td className="px-2 py-2">
                            <Link
                              href={`/dashboard/fis-giris?entry_id=${encodeURIComponent(r.voucher_id)}`}
                              className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2 py-1 text-[11px] font-medium text-primary hover:bg-slate-50"
                              onClick={closeBalModal}
                            >
                              <Eye className="h-3 w-3 shrink-0" aria-hidden />
                              Aç
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          </div>
        </div>
      ) : null}

      <MessageDialog
        open={p.successDialogOpen}
        title={p.successDialogTitle}
        description={p.successDialogDescription}
        onClose={p.onCloseSuccess}
      />
    </div>
  );
}
