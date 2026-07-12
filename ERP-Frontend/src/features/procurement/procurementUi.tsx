import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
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
/** Eski birleşik liste sayfasının yolu (sorgusuz); `buildListelerHref` geriye dönük uyum için kullanır. */
export const PROCUREMENT_LISTELER_PATH = '/dashboard/procurement/listeler';
/** Ayrı liste ekranları — her belge türü kendi rotasında (tabsız). */
export const PROCUREMENT_TALEP_LISTE_HREF = '/dashboard/procurement/talepler';
/** Geriye dönük genel "belge listesi" bağlantısı; talepler ekranına yönlenir. */
export const PROCUREMENT_LISTELER_HREF = PROCUREMENT_TALEP_LISTE_HREF;
/** Eski rota uyumluluğu: önceki “onay bekleyenler” bağlantıları siparişe hazır listesine yönlenir. */
export const PROCUREMENT_TALEP_ONAY_BEKLEYENLER_HREF = `${PROCUREMENT_TALEP_LISTE_HREF}?durum=approved`;
export const PROCUREMENT_TALEP_YENI_HREF = `${PROCUREMENT_TALEP_HUB_HREF}/yeni`;

/** Satın alma siparişi (SAS) — talep modülüyle aynı yapı: özet / liste / yeni. */
export const PROCUREMENT_SIPARIS_HUB_HREF = '/dashboard/procurement/siparis';
export const PROCUREMENT_SIPARIS_LISTE_HREF = '/dashboard/procurement/siparisler';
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
/** Mal kabul (MAK) — sipariş modülüyle aynı yapı: özet / liste / yeni. */
export const PROCUREMENT_MAK_HREF = '/dashboard/procurement/mal-kabul';
export const PROCUREMENT_MAK_LISTE_HREF = '/dashboard/procurement/mal-kabuller';
export const PROCUREMENT_MAK_YENI_HREF = `${PROCUREMENT_MAK_HREF}/yeni`;

/** İşlenmiş mal kabul — yeni giriş ekranında `?mak=` ile forma doldurulur (liste göz ikonu). */
export function procurementMakGoruntuleHref(receiptId: string): string {
  return `${PROCUREMENT_MAK_YENI_HREF}?mak=${encodeURIComponent(receiptId)}`;
}
/** Tedarikçi alış faturası — oluşturma ve MAK referans belge listesi. */
export const PROCUREMENT_FATURA_HREF = '/dashboard/procurement/fatura';
export const PROCUREMENT_FATURA_LISTE_HREF = '/dashboard/procurement/faturalar';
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
export const PROCUREMENT_LISTELER_IADE_HREF = '/dashboard/procurement/iadeler';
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
