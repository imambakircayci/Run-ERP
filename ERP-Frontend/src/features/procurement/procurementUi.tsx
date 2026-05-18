import Link from 'next/link';
import type { ButtonHTMLAttributes, ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ChevronRight, Plus, ShoppingCart, Sparkles, Zap } from 'lucide-react';
import { cn } from '@/utils/cn';
import { randomUUID } from '@/utils/randomUUID';

/**
 * Satın alma süreçleri: çalışma alanı tam genişlik (sidebar sonrası), üst layout `p-0` olduğu için
 * yatay gutter burada; çok geniş ekranlarda okunabilirlik için üst sınır.
 */
export const PROCUREMENT_SECTION_MAX_CLASS =
  'mx-auto w-full max-w-[1920px] px-4 pb-6 pt-2 sm:px-5 sm:pb-8 sm:pt-3 lg:px-8';

/** Belge listesi «Kaydı oluşturan» hücresi: tam ad veya kullanıcı id kısaltması. */
export function procurementCreatorDisplayCell(r: {
  created_by_name?: string | null;
  created_by?: string | null;
}): string {
  const name = r.created_by_name?.trim();
  if (name) return name;
  const id = r.created_by?.trim();
  if (id) return `${id.replace(/-/g, '').slice(0, 8).toUpperCase()}…`;
  return '—';
}

/** Satınalma talepleri (SAT) hub ve alt rotalar. */
export const PROCUREMENT_TALEP_HUB_HREF = '/dashboard/procurement/talep';
/** Birleşik liste sayfasının yolu (sorgusuz); `buildListelerHref` ve benzeri birleştirmeler bunu kullanır. */
export const PROCUREMENT_LISTELER_PATH = '/dashboard/procurement/listeler';
/** Tüm süreç listeleri tek ekranda (üst çubukta SAT / SAS / MAK / fatura kırılımı); varsayılan sekme Talep. */
export const PROCUREMENT_LISTELER_HREF = `${PROCUREMENT_LISTELER_PATH}?tur=sat`;
export const PROCUREMENT_TALEP_LISTE_HREF = PROCUREMENT_LISTELER_HREF;
/** Eski rota uyumluluğu: önceki “onay bekleyenler” bağlantıları siparişe hazır listesine yönlenir. */
export const PROCUREMENT_TALEP_ONAY_BEKLEYENLER_HREF = `${PROCUREMENT_LISTELER_PATH}?tur=sat&durum=approved`;
export const PROCUREMENT_TALEP_YENI_HREF = `${PROCUREMENT_TALEP_HUB_HREF}/yeni`;

/** Satın alma siparişi (SAS) — talep modülüyle aynı yapı: özet / liste / yeni. */
export const PROCUREMENT_SIPARIS_HUB_HREF = '/dashboard/procurement/siparis';
export const PROCUREMENT_SIPARIS_LISTE_HREF = `${PROCUREMENT_LISTELER_PATH}?tur=siparis`;
export const PROCUREMENT_SIPARIS_YENI_HREF = `${PROCUREMENT_SIPARIS_HUB_HREF}/yeni`;
/**
 * Aynı rota içinde yeni sipariş formunun sıfırlanması için tek seferlik parametre.
 * `siparis/yeni/page` tarafından uygulandıktan sonra adres çubuğundan kaldırılır.
 */
export const PROCUREMENT_SIPARIS_YENI_RESET_QS = '_f';

/** Yeni siparişe giderken formu taze mount etmek için `?_f=` ekler; `pr` / `id` ile birleştirilebilir. */
export function procurementSiparisYeniHrefWithFreshQuery(extra?: Record<string, string>): string {
  const p = new URLSearchParams();
  p.set(PROCUREMENT_SIPARIS_YENI_RESET_QS, randomUUID());
  if (extra) {
    for (const [k, v] of Object.entries(extra)) {
      const t = v?.trim();
      if (t) p.set(k, t);
    }
  }
  return `${PROCUREMENT_SIPARIS_YENI_HREF}?${p.toString()}`;
}
/** Salt okunur sipariş görüntüleme: `/siparis/goruntule/{id}`. */
export function procurementSiparisGoruntuleHref(orderId: string): string {
  return `${PROCUREMENT_SIPARIS_HUB_HREF}/goruntule/${encodeURIComponent(orderId)}`;
}
/** Onaylı SAT’tan sipariş: yeni sipariş ekranı (?pr=…). */
export const PROCUREMENT_SAS_HREF = PROCUREMENT_SIPARIS_YENI_HREF;
/** Mal kabul (MAK) — sipariş modülüyle aynı yapı: özet / liste / yeni. */
export const PROCUREMENT_MAK_HREF = '/dashboard/procurement/mal-kabul';
export const PROCUREMENT_MAK_LISTE_HREF = `${PROCUREMENT_LISTELER_PATH}?tur=mak`;
export const PROCUREMENT_MAK_YENI_HREF = `${PROCUREMENT_MAK_HREF}/yeni`;

/** İşlenmiş mal kabul — yeni giriş ekranında `?mak=` ile forma doldurulur (liste göz ikonu). */
export function procurementMakGoruntuleHref(receiptId: string): string {
  return `${PROCUREMENT_MAK_YENI_HREF}?mak=${encodeURIComponent(receiptId)}`;
}
/** Tedarikçi alış faturası — oluşturma ve MAK referans belge listesi. */
export const PROCUREMENT_FATURA_HREF = '/dashboard/procurement/fatura';
export const PROCUREMENT_FATURA_LISTE_HREF = `${PROCUREMENT_LISTELER_PATH}?tur=fatura`;
export const PROCUREMENT_FATURA_YENI_HREF = `${PROCUREMENT_FATURA_HREF}/yeni`;
/**
 * Liste / satır: kesinleşmiş tedarikçi alış faturası kaydını MAK başlığı id ile salt okunur açmak.
 * (Fatura belge listesinde görüntüle ile aynı desen.)
 */
export function procurementSupplierInvoiceFormHref(standardReceiptHeaderId: string): string {
  const p = new URLSearchParams();
  p.set('mak', standardReceiptHeaderId);
  return `${PROCUREMENT_FATURA_YENI_HREF}?${p.toString()}`;
}
/** Eski yol; sunucu yönlendirmesi `fatura/yeni` adresine taşır. */
export const PROCUREMENT_FATURA_OLUSTUR_HREF = `${PROCUREMENT_FATURA_HREF}/olustur`;
/** Satınalma iade faturası (SAFI + stok iadesi) — fatura listesinde "İade" aksiyonu üzerinden açılır. */
export const PROCUREMENT_FATURA_IADE_HREF = `${PROCUREMENT_FATURA_HREF}/iade`;
/** Boş yeni iade faturası formu; kaynak SAF kullanıcı tarafından seçilir. */
export const PROCUREMENT_FATURA_IADE_YENI_HREF = `${PROCUREMENT_FATURA_IADE_HREF}?new=1`;
export const PROCUREMENT_LISTELER_IADE_HREF = `${PROCUREMENT_LISTELER_PATH}?tur=iade`;
/** Verilen kaynak SAF id ile iade ekranını açar. */
export function procurementFaturaIadeHref(sourceReceiptId: string): string {
  return `${PROCUREMENT_FATURA_IADE_HREF}?source=${encodeURIComponent(sourceReceiptId)}`;
}

/** Kesinleşmiş satınalma iade faturası (SAFI) başlık id — salt okunur iade ekranı. */
export function procurementReturnInvoiceGoruntuleHref(returnReceiptHeaderId: string): string {
  return `${PROCUREMENT_FATURA_IADE_HREF}?view=${encodeURIComponent(returnReceiptHeaderId)}`;
}
/** Satın alma süreçleri özeti (mavi hero + KPI + kısayollar). */
export const PROCUREMENT_HUB_HREF = '/dashboard/procurement';
/** Stok / SAS / talep projeksiyonu ile satın alma önerileri. */
export const PROCUREMENT_IHTIYAC_PLANLAMA_HREF = '/dashboard/procurement/ihtiyac-planlamasi';

/** Satınalma talebi oluştur — liste hero ve boş durumda aynı şık beyaz CTA. */
export const PROCUREMENT_TALEP_OLUSTUR_HREF = PROCUREMENT_TALEP_YENI_HREF;

export function ProcurementNewRequisitionCtaLink({
  className,
  variant = 'default',
}: {
  className?: string;
  /** `compact`: liste başlığı / boş durum — küçük, şık; `prominent`: geniş CTA */
  variant?: 'default' | 'compact' | 'prominent';
}) {
  const prominent = variant === 'prominent';
  const compact = variant === 'compact';

  return (
    <Link
      href={PROCUREMENT_TALEP_OLUSTUR_HREF}
      className={cn(
        'group relative flex items-center justify-center overflow-hidden font-semibold transition-all duration-200 active:scale-[0.99]',
        compact
          ? 'inline-flex w-auto shrink-0 gap-1.5 rounded-[var(--radius-md)] border border-border bg-white px-3 py-1.5 text-sm text-text-heading shadow-sm hover:-translate-y-px hover:border-primary/30 hover:bg-primary-soft hover:text-primary hover:shadow-md'
          : cn(
              'gap-2 rounded-[var(--radius-lg)]',
              prominent
                ? 'w-full px-4 py-2.5 sm:min-w-[16rem] sm:px-5 sm:py-3'
                : 'w-full px-3.5 py-2 sm:min-w-[14rem]',
              'border border-border bg-white text-text-heading shadow-sm',
              'hover:-translate-y-px hover:border-primary/30 hover:bg-primary-soft hover:text-primary hover:shadow-md',
            ),
        'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary',
        className,
      )}
    >
      {!compact ? (
        <span
          className="pointer-events-none absolute inset-0 opacity-0 transition duration-500 group-hover:opacity-100"
          aria-hidden
          style={{
            background:
              'linear-gradient(105deg, transparent 0%, rgba(248,250,252,0.9) 35%, rgba(241,245,249,0.5) 70%, transparent 100%)',
          }}
        />
      ) : null}
      <span
        className={cn(
          'relative flex shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary shadow-sm',
          compact
            ? 'h-6 w-6 ring-1 ring-indigo-200'
            : 'rounded-lg ring-1 ring-indigo-200',
          prominent ? 'h-8 w-8 sm:h-9 sm:w-9' : !compact && 'h-7 w-7',
        )}
      >
        <Plus
          className={cn(
            compact ? 'h-3.5 w-3.5' : prominent ? 'h-4 w-4 sm:h-[18px] sm:w-[18px]' : 'h-3.5 w-3.5',
          )}
          strokeWidth={2.35}
          aria-hidden
        />
      </span>
      <span
        className={cn(
          'relative min-w-0 leading-snug tracking-tight',
          compact ? 'text-sm font-semibold' : 'flex-1 text-left',
          !compact && (prominent ? 'text-sm sm:text-base' : 'text-xs'),
        )}
      >
        Yeni talep
      </span>
      <ChevronRight
        className={cn(
          'relative shrink-0 transition group-hover:translate-x-0.5',
          compact ? 'h-3.5 w-3.5 text-slate-400 group-hover:text-slate-600' : 'text-slate-400 group-hover:text-slate-600',
          !compact && (prominent ? 'h-4 w-4 sm:h-[18px] sm:w-[18px]' : 'h-3.5 w-3.5'),
        )}
        strokeWidth={2.25}
        aria-hidden
      />
    </Link>
  );
}

/** Yalnızca satınalma hub (/dashboard/procurement) — üst çerçeve / toolbar görünümü. Alt sayfalarda kullanılmaz. */
export function ProcurementDashboardShell({ children }: { children: ReactNode }) {
  return (
    <div className="w-full -mt-1 pb-4 pt-0 sm:-mt-2">
      <div className="rounded-[var(--radius-xl)] border border-border bg-white p-3 shadow-sm">
        <div className="rounded-[var(--radius-lg)] bg-slate-50/70 p-2 ring-1 ring-border sm:p-3">
          {children}
        </div>
      </div>
    </div>
  );
}

/** SAS başlık durumu — küçük harf API değerleri. */
export function sasStatusLabel(status: string): string {
  const s = (status || '').toLowerCase();
  if (s === 'open') return 'Açık';
  if (s === 'partial') return 'Kısmi';
  if (s === 'closed') return 'Kapalı';
  if (s === 'cancelled') return 'İptal';
  return status || '—';
}

/** Tablo satırı: `pr-pill` sınıfı; `sasStatusLabel` ile aynı API. */
export function sasStatusPillClass(status: string): string {
  const s = (status || '').toLowerCase();
  if (s === 'open') return 'pr-p-sas-open';
  if (s === 'partial') return 'pr-p-sas-partial';
  if (s === 'closed') return 'pr-p-sas-closed';
  if (s === 'cancelled') return 'pr-p-sas-cancelled';
  return 'pr-p-neu';
}

/** SAT talep durumu — kurumsal etiketler. */
export function purchaseRequisitionStatusLabel(status: string): string {
  const s = (status || '').toLowerCase();
  if (s === 'draft') return 'Hazırlanıyor';
  if (s === 'submitted') return 'Onay bekliyor';
  if (s === 'approved') return 'Siparişe hazır';
  return status || '—';
}

const shortId8 = (id: string | null | undefined) => (id?.trim() ? id.replace(/-/g, '').slice(0, 8).toUpperCase() : '');

/** MAK yanıtında bağlı SAS başlığı (liste / özet). */
export type ProcurementReceiptLinkedPoRef = { id: string; document_no?: string | null };

/**
 * MAK API / liste: bağlı tüm SAS başlıkları (`linked_purchase_orders` veya tek `purchase_order_*`).
 */
export function procurementLinkedPurchaseOrdersFromReceipt(r: {
  linked_purchase_orders?: ProcurementReceiptLinkedPoRef[] | null;
  purchase_order_id?: string | null;
  purchase_order_document_no?: string | null;
}): ProcurementReceiptLinkedPoRef[] {
  const raw = r.linked_purchase_orders;
  if (raw && raw.length > 0) {
    return raw.map((x) => ({ id: String(x.id).trim(), document_no: x.document_no }));
  }
  const pid = r.purchase_order_id?.trim();
  if (pid) {
    return [{ id: pid, document_no: r.purchase_order_document_no }];
  }
  return [];
}

export function procurementLinkedPoDocLabel(po: ProcurementReceiptLinkedPoRef): string {
  const d = po.document_no?.trim();
  return d || `SAS-${shortId8(po.id)}`;
}

export function procurementLinkedPoListSummary(orders: ProcurementReceiptLinkedPoRef[]): {
  display: string;
  title: string;
  singleId: string | null;
} {
  if (orders.length === 0) return { display: '—', title: '', singleId: null };
  const labels = orders.map(procurementLinkedPoDocLabel);
  const title = labels.join(', ');
  if (orders.length === 1) return { display: labels[0]!, title, singleId: orders[0]!.id };
  return { display: `${orders.length} SAS`, title, singleId: null };
}

/**
 * Belge listeleri (MAK / fatura): siparişe bağlı satırlar için gösterim metni; numara yoksa kısa SAS etiketi.
 * Çoklu SAS birleşiminde «N SAS» özeti.
 */
export function procurementLinkedPoLabelFromReceipt(r: {
  linked_purchase_orders?: ProcurementReceiptLinkedPoRef[] | null;
  purchase_order_id?: string | null;
  purchase_order_document_no?: string | null;
}): string {
  return procurementLinkedPoListSummary(procurementLinkedPurchaseOrdersFromReceipt(r)).display;
}

/** MAK / fatura: sipariş üzerinden gelen talep (SAT) belge no veya kısa etiket */
export function procurementLinkedTalepLabelFromReceipt(r: {
  purchase_requisition_id?: string | null;
  purchase_requisition_document_no?: string | null;
}): string {
  if (!r.purchase_requisition_id?.trim()) return '—';
  const d = r.purchase_requisition_document_no?.trim();
  return d || `SAT-${shortId8(r.purchase_requisition_id)}`;
}

/** Form alanları — yumuşak radius, net odak halkası. */
export const procurementFieldClass =
  'h-9 w-full rounded-[var(--radius-md)] border border-border bg-slate-100 px-2.5 text-xs text-text-heading shadow-inner outline-none transition-all placeholder:text-text-muted focus:border-primary focus:bg-white focus:ring-4 focus:ring-primary/12 disabled:opacity-60';

export const procurement = {
  /** Sayfa gövdesi dikey ritim */
  pageWrap: 'space-y-3 sm:space-y-4',
  /** Üst başlık bloğu */
  pageHeader:
    'flex flex-wrap items-start justify-between gap-3 rounded-[var(--radius-lg)] border border-border bg-white px-4 py-3 shadow-sm sm:px-4',
  page: 'min-h-full pb-8',
  inner: 'mx-auto max-w-7xl',
  header:
    'flex flex-wrap items-start justify-between gap-3 rounded-[var(--radius-lg)] border border-border bg-white px-4 py-3 shadow-sm',
  titleRow: 'flex flex-wrap items-center gap-2',
  title: 'font-display text-base font-semibold tracking-tight text-text-heading sm:text-[1.05rem]',
  subtitle: 'mt-1 max-w-2xl text-xs leading-relaxed text-text-muted',
  kpiGrid: 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4',
  panel:
    'overflow-hidden rounded-[var(--radius-lg)] border border-border bg-white shadow-sm',
  panelHeader:
    'flex flex-wrap items-center justify-between gap-2 border-b border-border bg-slate-50 px-3 py-2.5',
  panelTitle: 'text-xs font-semibold tracking-tight text-text-heading',
  panelBody: 'p-3 sm:p-4',
  fldLabel:
    'mb-1 block text-[10px] font-semibold uppercase tracking-[0.12em] text-text-muted',
  totalBar:
    'flex flex-wrap items-center justify-end gap-6 border-t border-slate-100 bg-slate-50/70 px-3 py-2.5 sm:gap-8',
  actionBar:
    'flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/50 px-3 py-2.5',
  tbl: 'w-full border-collapse text-xs leading-snug text-text-body',
  tblHead: 'border-b border-border bg-slate-50',
  tblTh:
    'px-3 py-2 text-left text-[9px] font-semibold uppercase tracking-[0.1em] text-text-muted',
  tblTd: 'border-b border-border/70 px-3 py-2 text-text-body',
  tblTr: 'transition-colors hover:bg-primary-soft/60',
  alertInfo:
    'mb-3 flex gap-2 rounded-xl border border-sky-200/80 bg-gradient-to-br from-sky-50 to-white px-3 py-2.5 text-xs leading-relaxed text-sky-900 shadow-sm shadow-sky-900/5',
  alertWarn:
    'mb-3 flex gap-2 rounded-xl border border-amber-200/90 bg-gradient-to-br from-amber-50/90 to-white px-3 py-2.5 text-xs leading-relaxed text-amber-950 shadow-sm shadow-amber-900/5',
} as const;

/** Satınalma hub / talep listesi / talep formu — üst özet şeridi. `plain`: mavi gradyan yok (liste vb.). */
export function ProcurementModuleHero({
  title,
  description,
  secondaryStatusText,
  size = 'default',
  trailing,
  tone = 'brand',
  leadVisual = 'cart',
}: {
  title: string;
  description: string;
  secondaryStatusText: string;
  /** `compact`: formlar. `relaxed`: satınalma hub — daha okunaklı tipografi */
  size?: 'default' | 'compact' | 'relaxed';
  /** Sağ sütunda sepet altında ek içerik (ör. “Yeni talep” CTA) */
  trailing?: ReactNode;
  /** `plain`: nötr arka plan; liste ekranında mavi “toolbar” hissi vermez */
  tone?: 'brand' | 'plain';
  /** `none`: sağda yalnızca `trailing` (ör. liste başlığında tek CTA) */
  leadVisual?: 'cart' | 'none';
}) {
  const compact = size === 'compact';
  const relaxed = size === 'relaxed';
  const plain = tone === 'plain';

  return (
    <section
      className={cn(
        'relative overflow-hidden',
        compact ? 'rounded-[var(--radius-md)]' : 'rounded-[var(--radius-lg)]',
        plain
          ? 'border border-border bg-white shadow-sm'
          : 'border border-border bg-white shadow-sm',
      )}
    >
      {!plain ? (
        <>
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_55%_at_100%_0%,rgba(99,102,241,0.12),transparent_55%)]"
            aria-hidden
          />
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_0%_100%,rgba(15,23,42,0.04),transparent_50%)]"
            aria-hidden
          />
        </>
      ) : null}
      <div
        className={cn(
          'relative flex flex-col sm:flex-row sm:items-center sm:justify-between',
          compact
            ? 'gap-1.5 px-2 py-2 sm:gap-2 sm:px-3 sm:py-2.5'
            : relaxed
              ? 'gap-2.5 px-3 py-3.5 sm:gap-4 sm:px-5 sm:py-4'
              : 'gap-2 px-2.5 py-3 sm:gap-3 sm:px-4 sm:py-3',
        )}
      >
        <div className={cn('min-w-0 max-w-2xl', compact ? 'space-y-0.5' : relaxed ? 'space-y-1.5' : 'space-y-1')}>
          <div
            className={cn(
              'inline-flex items-center rounded-full font-semibold uppercase tracking-[0.1em] shadow-sm backdrop-blur-sm',
              plain
                ? 'border border-border bg-slate-50 text-text-body'
                : 'border border-primary/20 bg-primary-soft text-primary',
              compact
                ? 'gap-0.5 px-1.5 py-px text-[8px] sm:text-[9px]'
                : relaxed
                  ? 'gap-1.5 px-2.5 py-0.5 text-[10px] sm:text-[11px]'
                  : plain && !compact
                    ? 'gap-1 px-2.5 py-0.5 text-[11px] sm:text-xs'
                    : 'gap-1 px-2 py-px text-[9px]',
            )}
          >
            <Sparkles
              className={cn(
                'text-primary',
                compact ? 'h-2 w-2 sm:h-2.5 sm:w-2.5' : relaxed ? 'h-3 w-3' : plain && !compact ? 'h-3 w-3' : 'h-2.5 w-2.5',
              )}
              aria-hidden
            />
            Satın alma
          </div>
          <h1
            className={cn(
              'text-balance font-semibold tracking-tight',
              'text-text-heading',
              compact
                ? 'text-base sm:text-[1.05rem]'
                : relaxed
                  ? 'text-xl sm:text-2xl'
                  : plain && !compact
                    ? 'text-xl sm:text-2xl'
                    : 'text-lg sm:text-xl',
            )}
          >
            {title}
          </h1>
          <p
            className={cn(
              'text-pretty sm:max-w-xl',
              'text-text-body',
              compact ? 'text-[10px] leading-snug' : relaxed ? 'text-xs sm:text-sm leading-relaxed' : plain && !compact ? 'text-sm sm:text-[0.9375rem] leading-relaxed' : 'text-[11px] leading-relaxed',
            )}
          >
            {description}
          </p>
          <div className={cn('flex flex-wrap', compact ? 'gap-0.5 pt-px' : 'gap-1 pt-0.5')}>
            <span
              className={cn(
                'inline-flex items-center rounded-full border border-emerald-200 bg-[var(--success-light)] font-semibold text-emerald-800 shadow-sm',
                compact
                  ? 'gap-0.5 px-1.5 py-px text-[8px] sm:text-[9px]'
                  : relaxed
                    ? 'gap-1 px-2 py-0.5 text-[10px] sm:text-[11px]'
                    : 'gap-0.5 px-1.5 py-px text-[9px]',
              )}
            >
              <Zap
                className={cn(
                  'text-emerald-600',
                  compact ? 'h-2 w-2 sm:h-2.5 sm:w-2.5' : relaxed ? 'h-3 w-3' : 'h-2.5 w-2.5',
                )}
                aria-hidden
              />
              Anlık özet
            </span>
            <span
              className={cn(
                'inline-flex items-center rounded-full border border-border bg-white font-medium text-text-body shadow-sm',
                compact
                  ? 'px-1.5 py-px text-[8px] sm:text-[9px]'
                  : relaxed
                    ? 'px-2 py-0.5 text-[10px] sm:text-[11px]'
                    : 'px-1.5 py-px text-[9px]',
              )}
            >
              {secondaryStatusText}
            </span>
          </div>
        </div>
        <div
          className={cn(
            trailing || leadVisual !== 'none'
              ? 'flex flex-col items-stretch gap-2 sm:items-end'
              : 'flex justify-center sm:justify-end',
          )}
        >
          {leadVisual === 'cart' ? (
            <div
              className={cn(
                'mx-auto flex shrink-0 items-center justify-center rounded-lg border text-primary shadow-sm backdrop-blur-sm sm:mx-0',
                plain
                  ? 'border-border bg-white ring-1 ring-border'
                  : 'border-primary/20 bg-primary-soft ring-1 ring-indigo-200',
                compact
                  ? 'h-8 w-8 sm:h-8 sm:w-8'
                  : relaxed
                    ? 'h-11 w-11 rounded-xl sm:h-12 sm:w-12'
                    : plain && !compact
                      ? 'h-11 w-11 rounded-xl sm:h-12 sm:w-12'
                      : 'h-10 w-10 sm:h-11 sm:w-11 rounded-xl',
              )}
            >
              <ShoppingCart
                className={cn(
                  compact ? 'h-4 w-4' : relaxed || (plain && !compact) ? 'h-6 w-6 sm:h-6 sm:w-6' : 'h-5 w-5 sm:h-5 sm:w-5',
                )}
                strokeWidth={1.4}
                aria-hidden
              />
            </div>
          ) : null}
          {trailing ? (
            <div className="w-full max-w-[min(100%,22rem)] sm:w-auto sm:min-w-[17rem] sm:max-w-sm">{trailing}</div>
          ) : null}
        </div>
      </div>
    </section>
  );
}

export function BadgeProcurement({
  children,
  tone = 'blue',
  className,
}: {
  children: ReactNode;
  tone?: 'blue' | 'gray' | 'green' | 'amber' | 'red';
  className?: string;
}) {
  const tones = {
    blue: 'bg-indigo-50 text-indigo-700 ring-indigo-600/12',
    gray: 'bg-slate-100 text-slate-600 ring-slate-500/10',
    green: 'bg-emerald-50 text-emerald-800 ring-emerald-600/12',
    amber: 'bg-amber-50 text-amber-900 ring-amber-600/12',
    red: 'bg-rose-50 text-rose-800 ring-rose-600/12',
  } as const;
  return (
    <span
      className={cn(
        'inline-flex items-center rounded-full px-2 py-px text-[10px] font-semibold ring-1',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

const kpiToneSurface: Record<'default' | 'red' | 'green' | 'amber', string> = {
  default:
    'border-border bg-white ring-slate-900/[0.025]',
  red: 'border-red-100 bg-red-50/45 ring-red-900/[0.04]',
  green: 'border-emerald-100 bg-emerald-50/45 ring-emerald-900/[0.04]',
  amber: 'border-amber-100 bg-amber-50/45 ring-amber-900/[0.04]',
};

const kpiToneValue: Record<'default' | 'red' | 'green' | 'amber', string> = {
  default: 'text-slate-900',
  red: 'text-rose-700',
  green: 'text-emerald-700',
  amber: 'text-amber-800',
};

const kpiIconWrap: Record<'default' | 'red' | 'green' | 'amber', string> = {
  default: 'bg-primary-soft text-primary ring-indigo-200',
  red: 'bg-rose-50 text-rose-600 ring-rose-500/10',
  green: 'bg-emerald-50 text-emerald-600 ring-emerald-500/10',
  amber: 'bg-amber-50 text-amber-600 ring-amber-500/10',
};

/** Gökyüzü rengi olmadan nötr yüzey + ikon (ör. talep listesi). */
const kpiMutedDefaultSurface =
  'border-border bg-white ring-slate-900/[0.02]';
const kpiMutedDefaultIcon = 'bg-slate-100 text-slate-600 ring-slate-200/80';

export function KpiCard({
  label,
  value,
  sub,
  tone = 'default',
  icon: Icon,
  readable = false,
  muted = false,
}: {
  label: string;
  value: ReactNode;
  sub?: string;
  tone?: 'default' | 'red' | 'green' | 'amber';
  /** Opsiyonel — dashboard kartlarında görsel ayırt */
  icon?: LucideIcon;
  /** Satınalma hub gibi ekranlarda daha büyük tipografi */
  readable?: boolean;
  /** `default` ton için slate tabanlı kart; mavi ikon/yüzey olmaz */
  muted?: boolean;
}) {
  const t = tone ?? 'default';
  const surface =
    muted && t === 'default' ? kpiMutedDefaultSurface : kpiToneSurface[t];
  const iconWrap = muted && t === 'default' ? kpiMutedDefaultIcon : kpiIconWrap[t];

  return (
    <div
      className={cn(
        'group relative overflow-hidden border shadow-sm ring-1 transition-shadow hover:shadow-md',
        readable ? 'rounded-[var(--radius-lg)] p-3 sm:p-3.5' : 'rounded-[var(--radius-md)] p-2.5',
        surface,
      )}
    >
      <div
        className="pointer-events-none absolute -right-4 -top-4 h-16 w-16 rounded-full bg-gradient-to-br from-white/80 to-transparent opacity-60"
        aria-hidden
      />
      <div className="relative">
        <div className="flex items-start justify-between gap-2">
          <div
            className={cn(
              'min-w-0 flex-1 font-semibold uppercase tracking-[0.14em] text-text-muted',
              readable ? 'text-[11px] sm:text-xs' : 'text-[0.625rem]',
            )}
          >
            {label}
          </div>
          {Icon ? (
            <div
              className={cn(
                'flex shrink-0 items-center justify-center ring-1',
                readable ? 'h-8 w-8 rounded-lg' : 'h-7 w-7 rounded-md',
                iconWrap,
              )}
              aria-hidden
            >
              <Icon className={readable ? 'h-4 w-4' : 'h-3.5 w-3.5'} strokeWidth={2} />
            </div>
          ) : null}
        </div>
        <div
          className={cn(
            'font-semibold tabular-nums tracking-tight',
            readable ? 'mt-1.5 text-lg sm:text-2xl' : 'mt-1 text-base sm:text-lg',
            kpiToneValue[t],
          )}
        >
          {value}
        </div>
        {sub ? (
          <div
            className={cn(
              'font-medium leading-snug text-text-muted',
              readable ? 'mt-1.5 text-xs' : 'mt-1 text-[10px]',
            )}
          >
            {sub}
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function BtnProcurement({
  children,
  variant = 'ghost',
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
}) {
  const base =
    'inline-flex items-center gap-1 rounded-[var(--radius-md)] px-3 py-2 text-xs font-semibold transition-all active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50';
  const v =
    variant === 'primary'
      ? 'border border-primary bg-primary text-white shadow-sm hover:bg-primary-hover hover:shadow-md'
      : variant === 'secondary'
        ? 'border border-border bg-white text-primary shadow-sm hover:border-primary/30 hover:bg-primary-soft'
        : variant === 'danger'
          ? 'border border-slate-200 bg-white text-slate-600 shadow-sm hover:border-rose-200 hover:bg-rose-50/80 hover:text-rose-800'
          : 'border border-slate-200 bg-white text-slate-600 shadow-sm hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900';
  const { type, ...btnRest } = rest;
  return (
    <button type={type ?? 'button'} className={cn(base, v, className)} {...btnRest}>
      {children}
    </button>
  );
}
