import type { ButtonHTMLAttributes, ReactNode } from 'react';
import { Fragment } from 'react';
import Link from 'next/link';
import type { LucideIcon } from 'lucide-react';
import { Check, ChevronRight, Plus, ShoppingCart, Sparkles, Zap } from 'lucide-react';
import { cn } from '@/utils/cn';

/** Tüm `/dashboard/procurement/*` sayfalarında içerik bu genişlikte ortalanır (tam genişlikten bir kademe dar). */
/** Satın alma süreçleri; ihtiyaç planlaması tablosu için biraz daha geniş. */
export const PROCUREMENT_SECTION_MAX_CLASS = 'mx-auto w-full max-w-7xl';

/** Satınalma talepleri (SAT) hub ve alt rotalar. */
export const PROCUREMENT_TALEP_HUB_HREF = '/dashboard/procurement/talep';
/** Tüm süreç listeleri tek ekranda (üst çubukta SAT / SAS / MAK / fatura kırılımı). */
export const PROCUREMENT_LISTELER_HREF = '/dashboard/procurement/listeler';
export const PROCUREMENT_TALEP_LISTE_HREF = `${PROCUREMENT_LISTELER_HREF}?tur=sat`;
/** Eski rota uyumluluğu: doğrudan onay bekleyen süzümü. */
export const PROCUREMENT_TALEP_ONAY_BEKLEYENLER_HREF = `${PROCUREMENT_LISTELER_HREF}?tur=sat&durum=submitted`;
export const PROCUREMENT_TALEP_YENI_HREF = `${PROCUREMENT_TALEP_HUB_HREF}/yeni`;

/** Satın alma siparişi (SAS) — talep modülüyle aynı yapı: özet / liste / yeni. */
export const PROCUREMENT_SIPARIS_HUB_HREF = '/dashboard/procurement/siparis';
export const PROCUREMENT_SIPARIS_LISTE_HREF = `${PROCUREMENT_LISTELER_HREF}?tur=siparis`;
export const PROCUREMENT_SIPARIS_YENI_HREF = `${PROCUREMENT_SIPARIS_HUB_HREF}/yeni`;
/** Salt okunur sipariş görüntüleme: `/siparis/goruntule/{id}`. */
export function procurementSiparisGoruntuleHref(orderId: string): string {
  return `${PROCUREMENT_SIPARIS_HUB_HREF}/goruntule/${encodeURIComponent(orderId)}`;
}
/** Onaylı SAT’tan sipariş: yeni sipariş ekranı (?pr=…). */
export const PROCUREMENT_SAS_HREF = PROCUREMENT_SIPARIS_YENI_HREF;
/** Mal kabul (MAK) — sipariş modülüyle aynı yapı: özet / liste / yeni. */
export const PROCUREMENT_MAK_HREF = '/dashboard/procurement/mal-kabul';
export const PROCUREMENT_MAK_LISTE_HREF = `${PROCUREMENT_LISTELER_HREF}?tur=mak`;
export const PROCUREMENT_MAK_YENI_HREF = `${PROCUREMENT_MAK_HREF}/yeni`;

/** İşlenmiş mal kabul — yeni giriş ekranında `?mak=` ile forma doldurulur (liste göz ikonu). */
export function procurementMakGoruntuleHref(receiptId: string): string {
  return `${PROCUREMENT_MAK_YENI_HREF}?mak=${encodeURIComponent(receiptId)}`;
}
/** Tedarikçi alış faturası — oluşturma ve MAK referans belge listesi. */
export const PROCUREMENT_FATURA_HREF = '/dashboard/procurement/fatura';
export const PROCUREMENT_FATURA_LISTE_HREF = `${PROCUREMENT_LISTELER_HREF}?tur=fatura`;
export const PROCUREMENT_FATURA_YENI_HREF = `${PROCUREMENT_FATURA_HREF}/yeni`;
/** Eski yol; sunucu yönlendirmesi `fatura/yeni` adresine taşır. */
export const PROCUREMENT_FATURA_OLUSTUR_HREF = `${PROCUREMENT_FATURA_HREF}/olustur`;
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
          ? 'inline-flex w-auto shrink-0 gap-1.5 rounded-lg border border-slate-200/95 bg-white px-3 py-1.5 text-sm text-slate-800 shadow-sm ring-1 ring-slate-900/[0.04] hover:-translate-y-px hover:border-slate-300 hover:bg-slate-50/90 hover:shadow-md'
          : cn(
              'gap-2 rounded-xl',
              prominent
                ? 'w-full px-4 py-2.5 sm:min-w-[16rem] sm:px-5 sm:py-3'
                : 'w-full px-3.5 py-2 sm:min-w-[14rem]',
              'border border-slate-200/90 bg-gradient-to-b from-white via-white to-slate-50/35 text-slate-800',
              'shadow-[0_1px_2px_rgba(15,23,42,0.05),0_8px_22px_-12px_rgba(15,23,42,0.14)]',
              'ring-1 ring-inset ring-white/90',
              'hover:-translate-y-px hover:border-slate-300/90 hover:shadow-[0_10px_28px_-14px_rgba(15,23,42,0.18)]',
            ),
        !compact &&
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400/70',
        compact &&
          'focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-slate-400/50',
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
          'relative flex shrink-0 items-center justify-center rounded-md bg-white shadow-[inset_0_1px_0_rgba(255,255,255,1),0_1px_2px_rgba(15,23,42,0.06)]',
          compact
            ? 'h-6 w-6 text-slate-600 ring-1 ring-slate-200/90'
            : 'rounded-lg text-slate-700 ring-1 ring-slate-200/85',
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
          compact ? 'text-sm font-semibold text-slate-800' : 'flex-1 text-left text-slate-800',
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
      <div className="rounded-xl bg-gradient-to-br from-sky-300/50 via-sky-200/35 to-slate-200/40 p-px shadow-[0_6px_22px_-10px_rgba(14,165,233,0.2)] sm:rounded-2xl">
        <div className="rounded-[13px] bg-gradient-to-b from-white via-slate-50/90 to-sky-50/30 p-2.5 ring-1 ring-sky-100/80 sm:rounded-[18px] sm:p-3 md:p-3.5">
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

/** SAT talep durumu — kurumsal etiketler. */
export function purchaseRequisitionStatusLabel(status: string): string {
  const s = (status || '').toLowerCase();
  if (s === 'draft') return 'Hazırlanıyor';
  if (s === 'submitted') return 'Onay bekliyor';
  if (s === 'approved') return 'Onaylandı';
  return status || '—';
}

/** Form alanları — yumuşak radius, net odak halkası. */
export const procurementFieldClass =
  'h-8 w-full rounded-lg border border-slate-200 bg-white px-2.5 text-xs text-slate-800 shadow-sm shadow-slate-900/5 outline-none transition-all placeholder:text-slate-400 focus:border-indigo-400 focus:ring-2 focus:ring-indigo-500/15 disabled:opacity-60';

export const procurement = {
  /** Sayfa gövdesi dikey ritim */
  pageWrap: 'space-y-3 sm:space-y-4',
  /** Üst başlık bloğu */
  pageHeader:
    'flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200/90 bg-gradient-to-br from-white via-slate-50/95 to-sky-50/40 px-4 py-3 shadow-sm shadow-slate-900/6 ring-1 ring-slate-200/60 sm:px-4',
  page: 'min-h-full pb-8',
  inner: 'mx-auto max-w-7xl',
  header:
    'flex flex-wrap items-start justify-between gap-3 rounded-xl border border-slate-200/90 bg-gradient-to-br from-white via-slate-50/90 to-sky-50/35 px-4 py-3 shadow-sm shadow-slate-900/6 ring-1 ring-slate-200/60',
  titleRow: 'flex flex-wrap items-center gap-2',
  title: 'text-base font-semibold tracking-tight text-slate-900 sm:text-[1.05rem]',
  subtitle: 'mt-1 max-w-2xl text-xs leading-relaxed text-slate-500',
  kpiGrid: 'grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4',
  panel:
    'overflow-hidden rounded-xl border border-slate-200/90 bg-gradient-to-b from-white via-slate-50/90 to-white shadow-sm shadow-slate-900/6 ring-1 ring-slate-200/55',
  panelHeader:
    'flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/80 bg-gradient-to-r from-white via-slate-50/95 to-sky-50/25 px-3 py-2.5',
  panelTitle: 'text-xs font-semibold tracking-tight text-slate-800',
  panelBody: 'p-3 sm:p-4',
  fldLabel:
    'mb-1 block text-[10px] font-semibold uppercase tracking-[0.12em] text-slate-500',
  totalBar:
    'flex flex-wrap items-center justify-end gap-6 border-t border-slate-100 bg-slate-50/70 px-3 py-2.5 sm:gap-8',
  actionBar:
    'flex flex-wrap justify-end gap-2 border-t border-slate-100 bg-slate-50/50 px-3 py-2.5',
  tbl: 'w-full border-collapse text-xs leading-snug text-slate-700',
  tblHead: 'border-b border-slate-200 bg-slate-50/90',
  tblTh:
    'px-3 py-2 text-left text-[9px] font-semibold uppercase tracking-[0.1em] text-slate-500',
  tblTd: 'border-b border-slate-100 px-3 py-2 text-slate-700',
  tblTr: 'transition-colors hover:bg-slate-50/80',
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
        compact ? 'rounded-lg' : 'rounded-xl',
        plain
          ? 'border border-slate-200/90 bg-gradient-to-b from-white via-slate-50/95 to-white shadow-sm shadow-slate-900/[0.06] ring-1 ring-slate-200/70'
          : 'ring-1 ring-sky-200/60',
      )}
      style={
        plain
          ? undefined
          : {
              background: 'linear-gradient(155deg, #f0f9ff 0%, #dbeafe 28%, #7dd3fc 58%, #38bdf8 92%)',
              borderWidth: 1,
              borderStyle: 'solid',
              borderColor: 'rgba(56, 189, 248, 0.45)',
              boxShadow:
                '0 10px 32px -12px rgba(14, 165, 233, 0.3), inset 0 1px 0 rgba(255,255,255,0.9)',
            }
      }
    >
      {!plain ? (
        <>
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_80%_55%_at_100%_0%,rgba(255,255,255,0.55),transparent_55%)]"
            aria-hidden
          />
          <div
            className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_55%_45%_at_0%_100%,rgba(255,255,255,0.35),transparent_50%)]"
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
                ? 'border border-slate-200/90 bg-white/90 text-slate-700'
                : 'border border-sky-200/90 bg-white/75 text-sky-900',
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
                plain ? 'text-indigo-600' : 'text-sky-600',
                compact ? 'h-2 w-2 sm:h-2.5 sm:w-2.5' : relaxed ? 'h-3 w-3' : plain && !compact ? 'h-3 w-3' : 'h-2.5 w-2.5',
              )}
              aria-hidden
            />
            Satın alma
          </div>
          <h1
            className={cn(
              'text-balance font-semibold tracking-tight',
              plain
                ? 'text-slate-900'
                : 'bg-gradient-to-r from-slate-900 via-slate-800 to-sky-950 bg-clip-text text-transparent',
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
              plain ? 'text-slate-600' : 'text-slate-700/90',
              compact ? 'text-[10px] leading-snug' : relaxed ? 'text-xs sm:text-sm leading-relaxed' : plain && !compact ? 'text-sm sm:text-[0.9375rem] leading-relaxed' : 'text-[11px] leading-relaxed',
            )}
          >
            {description}
          </p>
          <div className={cn('flex flex-wrap', compact ? 'gap-0.5 pt-px' : 'gap-1 pt-0.5')}>
            <span
              className={cn(
                'inline-flex items-center rounded-full border border-emerald-200/90 bg-white/80 font-semibold text-emerald-900 shadow-sm',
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
                'inline-flex items-center rounded-full border border-white/90 bg-white/70 font-medium text-slate-700 shadow-sm backdrop-blur-sm',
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
                'mx-auto flex shrink-0 items-center justify-center rounded-lg border text-sky-600 shadow-md backdrop-blur-sm sm:mx-0',
                plain
                  ? 'border-slate-200/90 bg-white shadow-slate-900/8 ring-1 ring-slate-200/70'
                  : 'border-white/90 bg-white/85 shadow-sky-900/10 ring-1 ring-sky-100/80',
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
    'border-slate-200/60 bg-gradient-to-br from-white via-sky-50/25 to-white ring-slate-900/[0.025]',
  red: 'border-rose-100/90 bg-gradient-to-br from-rose-50/35 via-white to-white ring-rose-900/[0.04]',
  green: 'border-emerald-100/90 bg-gradient-to-br from-emerald-50/35 via-white to-white ring-emerald-900/[0.04]',
  amber: 'border-amber-100/90 bg-gradient-to-br from-amber-50/35 via-white to-white ring-amber-900/[0.04]',
};

const kpiToneValue: Record<'default' | 'red' | 'green' | 'amber', string> = {
  default: 'text-slate-900',
  red: 'text-rose-700',
  green: 'text-emerald-700',
  amber: 'text-amber-800',
};

const kpiIconWrap: Record<'default' | 'red' | 'green' | 'amber', string> = {
  default: 'bg-sky-50 text-sky-600 ring-sky-500/10',
  red: 'bg-rose-50 text-rose-600 ring-rose-500/10',
  green: 'bg-emerald-50 text-emerald-600 ring-emerald-500/10',
  amber: 'bg-amber-50 text-amber-600 ring-amber-500/10',
};

/** Gökyüzü rengi olmadan nötr yüzey + ikon (ör. talep listesi). */
const kpiMutedDefaultSurface =
  'border-slate-200/55 bg-gradient-to-br from-white via-slate-50/35 to-white ring-slate-900/[0.02]';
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
        'group relative overflow-hidden border shadow-sm shadow-slate-900/[0.03] ring-1 transition-shadow hover:shadow-[0_6px_20px_-8px_rgba(15,23,42,0.1)]',
        readable ? 'rounded-xl p-3 sm:p-3.5' : 'rounded-lg p-2.5',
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
              'min-w-0 flex-1 font-semibold uppercase tracking-[0.14em] text-slate-500',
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
              'font-medium leading-snug text-slate-500',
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
    'inline-flex items-center gap-1 rounded-lg px-3 py-2 text-xs font-semibold transition-all active:scale-[0.98] disabled:pointer-events-none disabled:opacity-50';
  const v =
    variant === 'primary'
      ? 'border border-indigo-600 bg-indigo-600 text-white shadow-md shadow-indigo-900/15 hover:bg-indigo-500 hover:shadow-lg hover:shadow-indigo-900/20'
      : variant === 'secondary'
        ? 'border border-indigo-200 bg-white text-indigo-700 shadow-sm hover:border-indigo-300 hover:bg-indigo-50/80'
        : variant === 'danger'
          ? 'border border-rose-200 bg-white text-rose-700 shadow-sm hover:bg-rose-50'
          : 'border border-slate-200 bg-white text-slate-600 shadow-sm hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900';
  const { type, ...btnRest } = rest;
  return (
    <button type={type ?? 'button'} className={cn(base, v, className)} {...btnRest}>
      {children}
    </button>
  );
}

/** Sipariş → mal kabul → fatura → ödeme adımları. */
export function ProcurementStepBar({ current }: { current: 1 | 2 | 3 | 4 }) {
  const items: { id: 1 | 2 | 3 | 4; label: string }[] = [
    { id: 1, label: 'Sipariş' },
    { id: 2, label: 'Mal kabul' },
    { id: 3, label: 'Fatura girişi' },
    { id: 4, label: 'Ödeme' },
  ];
  return (
    <div className="mb-4 rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-2.5 shadow-sm ring-1 ring-slate-900/[0.03] sm:px-4">
      <div className="flex flex-wrap items-center gap-y-2">
        {items.map((step, idx) => {
          const state = current > step.id ? 'done' : current === step.id ? 'active' : 'wait';
          return (
            <Fragment key={step.id}>
              <div className="flex min-w-0 items-center gap-2">
                <div
                  className={cn(
                    'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-bold transition-colors',
                    state === 'done' && 'bg-indigo-600 text-white shadow-md shadow-indigo-900/25',
                    state === 'active' &&
                      'border-2 border-indigo-600 bg-white text-indigo-600 shadow-sm',
                    state === 'wait' &&
                      'border border-slate-200 bg-white text-slate-400 shadow-sm',
                  )}
                >
                  {state === 'done' ? <Check className="h-3 w-3" strokeWidth={2.75} /> : step.id}
                </div>
                <span
                  className={cn(
                    'whitespace-nowrap text-xs font-semibold',
                    (state === 'done' || state === 'active') && 'text-slate-900',
                    state === 'wait' && 'text-slate-400',
                  )}
                >
                  {step.label}
                </span>
              </div>
              {idx < items.length - 1 ? (
                <div
                  className={cn(
                    'mx-1 h-px min-w-[1.5rem] flex-1 sm:mx-2',
                    current > step.id ? 'bg-indigo-400' : 'bg-slate-200',
                  )}
                />
              ) : null}
            </Fragment>
          );
        })}
      </div>
    </div>
  );
}
