'use client';

import '@/features/procurement/purchaseRequisitionScreens.css';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, ChevronUp, Keyboard, Layers2, Loader2, Search, X } from 'lucide-react';
import { cn } from '@/utils/cn';

export type ProcurementSelectOption = {
  value: string;
  /** Küçük rozet (ör. SAT-XXXX) */
  prefix?: string;
  title: string;
  subtitle?: string;
};

type ProcurementSearchableSelectProps = {
  value: string;
  onChange: (value: string) => void;
  options: ProcurementSelectOption[];
  /** Tetikleyicide boşken */
  placeholder?: string;
  searchPlaceholder?: string;
  disabled?: boolean;
  loading?: boolean;
  className?: string;
  /**
   * Sadece seçenek listesine uygulanır (üst arama hariç). Varsayılan yaklaşık **5** satırlık
   * görünür yükseklik; kalanı panel içinde dikey kaydırma ile. Uzun (100+) listeler aynı kutu
   * içinde kalır.
   */
  listMaxHeight?: string;
  id?: string;
  'aria-label'?: string;
  /** Boş değer satırı (üstte sabit) */
  allowEmpty?: boolean;
  emptyLabel?: string;
  emptyDescription?: string;
  /** Büyük listelerde yerel arama gecikmesi (ms) */
  debounceMs?: number;
  emptyContent?: ReactNode;
  /**
   * `modal`: ortalanmış iletişim kutusu — çok kayıtlı listelerde (malzeme vb.) sayfa kayması / taşma riskini azaltır.
   * `popover`: tetikleyicinin altında sabit konumlu panel (varsayılan).
   */
  presentation?: 'popover' | 'modal';
  /** presentation="modal" iken üst başlık (modalTitle yoksa aria-label / placeholder kullanılır) */
  modalTitle?: string;
  /** Modal başlığının altında kısa açıklama */
  modalSubtitle?: string;
  /** Arama alanının altında ipucu (modal ve popover) */
  searchHelp?: string;
  /** Tetikleyicide `title` — kesilen metnin tamamını ipucu olarak göstermek için */
  triggerTitle?: string;
  /** Dar tablo hücreleri için daha küçük tetikleyici. */
  compact?: boolean;
  /**
   * `presentation="modal"` iken tetikleyici sağ ikon: `search` (varsayılan) veya dar alanlar için `chevron`.
   */
  modalTriggerIcon?: 'search' | 'chevron';
  /**
   * Tetikleyici görünümü: `field` (form alanı / varsayılan), `picker` (liste seçimi; yazı kutusu hissi yok, arama yalnızca panelde).
   */
  triggerAppearance?: 'field' | 'picker';
  /**
   * Popover’da isteğe bağlı özet: yalnızca pozitif sayı verilirse ilk N satır + “Tüm listeyi göster”.
   * Varsayılan: kapalı — tüm satırlar sabit yükseklikte kaydırılabilir listede.
   */
  peekOptionCount?: number | false;
};

export function ProcurementSearchableSelect({
  value,
  onChange,
  options,
  placeholder = 'Seçiniz',
  searchPlaceholder = 'Liste içinde ara…',
  disabled,
  loading,
  className,
  listMaxHeight = 'min(14rem, 50vh)',
  id,
  'aria-label': ariaLabel,
  allowEmpty,
  emptyLabel = 'Seçimi temizle',
  emptyDescription,
  debounceMs = 0,
  emptyContent,
  presentation = 'popover',
  modalTitle,
  modalSubtitle,
  searchHelp,
  triggerTitle,
  compact = false,
  modalTriggerIcon = 'search',
  peekOptionCount,
  triggerAppearance = 'field',
}: ProcurementSearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [qDebounced, setQDebounced] = useState('');
  const [listPeekExpanded, setListPeekExpanded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelPos, setPanelPos] = useState({ top: 0, left: 0, width: 280, listMaxPx: 320 });
  const [modalOffset, setModalOffset] = useState({ x: 0, y: 0 });
  const modalDragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startOffsetX: number;
    startOffsetY: number;
    panelLeft: number;
    panelTop: number;
    panelWidth: number;
    panelHeight: number;
  } | null>(null);

  const updatePanelPosition = useCallback(() => {
    const el = rootRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const margin = 8;
    const width = Math.max(r.width, 280);
    let left = r.left;
    if (left + width > window.innerWidth - margin) left = Math.max(margin, window.innerWidth - width - margin);
    const top = r.bottom + 4;
    const headerApprox = 118;
    const listMaxPx = Math.max(200, Math.min(380, window.innerHeight - top - margin - headerApprox));
    setPanelPos({ top, left, width, listMaxPx });
  }, []);

  useEffect(() => {
    if (debounceMs <= 0) {
      setQDebounced(q.trim());
      return;
    }
    const t = window.setTimeout(() => setQDebounced(q.trim()), debounceMs);
    return () => window.clearTimeout(t);
  }, [q, debounceMs]);

  const filtered = useMemo(() => {
    const s = qDebounced.toLowerCase();
    if (!s) return options;
    return options.filter(
      (o) =>
        o.title.toLowerCase().includes(s) ||
        (o.subtitle && o.subtitle.toLowerCase().includes(s)) ||
        (o.prefix && o.prefix.toLowerCase().includes(s)) ||
        o.value.toLowerCase().includes(s),
    );
  }, [options, qDebounced]);

  /** Portal body dışında; .pr-visual-root ile --pr-* değişkenleri burada da geçerli olur. */
  const panelShellClass = 'pr-visual-root';

  /** Büyük listelerde tek satırda kalması için arama modunda toplamı gizler; tam sayı `title` ile kalır. */
  const resultSummary = useMemo(() => {
    const nf = (n: number) => n.toLocaleString('tr-TR');
    if (options.length === 0 && !qDebounced) return 'Listede kayıt yok';
    if (!qDebounced) return `${nf(options.length)} kayıt`;
    const many = options.length > 200;
    return many ? `${nf(filtered.length)} eşleşme` : `${nf(filtered.length)} eşleşme · ${nf(options.length)} kayıt`;
  }, [filtered.length, options.length, qDebounced]);

  const resultSummaryTitle = useMemo(() => {
    if (!qDebounced || options.length <= 200) return undefined;
    return `${filtered.length.toLocaleString('tr-TR')} eşleşme (toplam ${options.length.toLocaleString('tr-TR')} kayıt)`;
  }, [filtered.length, options.length, qDebounced]);

  const showFilteredEmptyMessage = useMemo(() => {
    if (filtered.length > 0) return false;
    if (allowEmpty && options.length === 0 && !qDebounced) return false;
    return true;
  }, [allowEmpty, filtered.length, options.length, qDebounced]);

  const filteredEmptyMessage = useMemo(() => {
    if (emptyContent != null) return emptyContent;
    if (options.length === 0) return 'Listede seçilecek kayıt bulunmuyor.';
    return 'Aramanızla eşleşen kayıt yok. Farklı bir metin deneyin.';
  }, [emptyContent, options.length]);

  const selected = useMemo(() => options.find((o) => o.value === value), [options, value]);

  useLayoutEffect(() => {
    if (!open || loading || presentation === 'modal') return;
    updatePanelPosition();
    const onScroll = () => updatePanelPosition();
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open, loading, presentation, updatePanelPosition]);

  useEffect(() => {
    if (!open || presentation !== 'modal') return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, [open, presentation]);

  useEffect(() => {
    if (open && presentation === 'modal') setModalOffset({ x: 0, y: 0 });
  }, [open, presentation]);

  const startModalDrag = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (presentation !== 'modal') return;
      if (window.innerWidth < 640) return;
      const panel = panelRef.current;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      modalDragRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startOffsetX: modalOffset.x,
        startOffsetY: modalOffset.y,
        panelLeft: rect.left,
        panelTop: rect.top,
        panelWidth: rect.width,
        panelHeight: rect.height,
      };
      e.currentTarget.setPointerCapture(e.pointerId);
      e.preventDefault();
    },
    [modalOffset.x, modalOffset.y, presentation],
  );

  const moveModalDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = modalDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const margin = 8;
    const rawLeft = drag.panelLeft + (e.clientX - drag.startX);
    const rawTop = drag.panelTop + (e.clientY - drag.startY);
    const clampedLeft = Math.min(Math.max(rawLeft, margin), window.innerWidth - drag.panelWidth - margin);
    const clampedTop = Math.min(Math.max(rawTop, margin), window.innerHeight - drag.panelHeight - margin);
    setModalOffset({
      x: drag.startOffsetX + (clampedLeft - drag.panelLeft),
      y: drag.startOffsetY + (clampedTop - drag.panelTop),
    });
  }, []);

  const stopModalDrag = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = modalDragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    modalDragRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      /* Pointer capture may already be released by the browser. */
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (rootRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onDoc);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDoc);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  useEffect(() => {
    if (!open) {
      setQ('');
      setListPeekExpanded(false);
    }
  }, [open]);

  useEffect(() => {
    setListPeekExpanded(false);
  }, [qDebounced]);

  const triggerText = (() => {
    if (loading) return null;
    if (!value && allowEmpty) return placeholder;
    if (selected) {
      const main = selected.prefix ? `${selected.prefix} · ${selected.title}` : selected.title;
      return main;
    }
    /* Değer API’den geldi ama seçenek listesinde yok (pasif şube, silinmiş malzeme vb.) — boş placeholder gösterme. */
    if (value) {
      const compact = value.replace(/-/g, '').slice(0, 8).toUpperCase();
      return `Kayıtlı değer (${compact}…)`;
    }
    return placeholder;
  })();

  const dialogLabel = modalTitle ?? ariaLabel ?? placeholder ?? 'Seçim';
  const isModalUi = presentation === 'modal';
  const isPickerTrigger = triggerAppearance === 'picker';
  /** Yazı kutusu olmayan seçicide tetikleyicide arama rozeti göstermeyiz; yalnızca liste modalında arama. */
  const triggerModalIcon = isPickerTrigger ? 'chevron' : modalTriggerIcon;
  const peek =
    isModalUi || peekOptionCount === false || peekOptionCount === undefined
      ? 0
      : Math.max(0, peekOptionCount);

  const searchHeader = (
    <div
      className={cn(
        'shrink-0 border-b border-[var(--pr-line)]',
        isModalUi
          ? 'bg-[var(--pr-white)] px-4 pb-3 pt-2'
          : 'bg-gradient-to-b from-[var(--pr-paper)] to-[var(--pr-white)] p-2.5',
      )}
    >
      <div
        className={cn(
          'relative',
          isModalUi &&
            'rounded-xl bg-[var(--pr-paper)]/90 p-1 shadow-[inset_0_0_0_1px_var(--pr-line)] transition-shadow focus-within:shadow-[inset_0_0_0_2px_var(--pr-blue),0_0_0_3px_var(--pr-blue-bg)]',
        )}
      >
        <Search
          className={cn(
            'pointer-events-none absolute top-1/2 -translate-y-1/2 text-[var(--pr-ink-4)]',
            isModalUi ? 'left-3.5 h-4 w-4' : 'left-2.5 h-3.5 w-3.5',
          )}
          aria-hidden
        />
        <input
          type="search"
          autoComplete="off"
          className={cn(
            'w-full text-[var(--pr-ink)] outline-none transition placeholder:text-[var(--pr-ink-4)]',
            isModalUi
              ? 'rounded-lg border-0 bg-[var(--pr-white)] py-2.5 pl-10 pr-3 text-[13px] shadow-sm'
              : 'rounded-lg border border-[var(--pr-line)] bg-[var(--pr-white)] py-2 pl-8 pr-2 text-xs focus:border-[var(--pr-blue)]/45 focus:ring-1 focus:ring-[var(--pr-blue)]/20',
          )}
          placeholder={searchPlaceholder}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          autoFocus
          aria-label="Liste içi arama"
        />
      </div>
      <div className="mt-2 max-h-[min(40vh,12rem)] space-y-1.5 overflow-y-auto overscroll-contain px-0.5 [scrollbar-gutter:stable]">
        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5">
          <p
            className="min-w-0 text-[10px] font-semibold tabular-nums tracking-wide text-[var(--pr-ink-2)]"
            title={resultSummaryTitle}
          >
            {resultSummary}
          </p>
          {isModalUi ? (
            <span className="inline-flex shrink-0 items-center gap-1 text-[9px] text-[var(--pr-ink-4)]">
              <Keyboard className="h-3 w-3 shrink-0 opacity-80" aria-hidden />
              Esc kapatır · başlığı sürükleyin
            </span>
          ) : null}
        </div>
        {searchHelp ? (
          <p className="text-[11px] leading-snug text-[var(--pr-ink-3)]">{searchHelp}</p>
        ) : null}
      </div>
    </div>
  );

  const optionRows = useMemo(() => {
    const emptyRow = allowEmpty ? (
      <button
        type="button"
        role="option"
        aria-selected={value === ''}
        className={cn(
          'flex w-full flex-col gap-0.5 text-left transition',
          isModalUi
            ? cn(
                'mx-1 mb-1 rounded-xl border px-3 py-3',
                value === ''
                  ? 'border-[var(--pr-blue)]/25 bg-[var(--pr-blue-bg)] shadow-[0_0_0_1px_var(--pr-blue)]/12'
                  : 'border-[var(--pr-line)]/80 bg-[var(--pr-white)] hover:border-[var(--pr-line-2)] hover:bg-[var(--pr-paper)]',
              )
            : cn(
                'border-b border-[var(--pr-line)] px-3 py-2.5',
                value === '' ? 'bg-[var(--pr-blue-bg)]' : 'hover:bg-[var(--pr-paper)]',
              ),
        )}
        onClick={() => {
          onChange('');
          setOpen(false);
        }}
      >
        <span className="text-xs font-semibold text-[var(--pr-ink)]">{emptyLabel}</span>
        {emptyDescription ? (
          <span className="text-[11px] leading-snug text-[var(--pr-ink-3)]">{emptyDescription}</span>
        ) : null}
      </button>
    ) : null;

    if (showFilteredEmptyMessage) {
      return (
        <>
          {emptyRow}
          <div
            className={cn(
              'py-10 text-center text-xs leading-relaxed text-[var(--pr-ink-3)]',
              isModalUi && 'mx-3 rounded-xl bg-[var(--pr-paper)]/60 px-4 py-8',
            )}
          >
            {filteredEmptyMessage}
          </div>
        </>
      );
    }

    const truncated = peek > 0 && !listPeekExpanded && filtered.length > peek;
    const visibleOptions = truncated ? filtered.slice(0, peek) : filtered;

    const rows = visibleOptions.map((o, idx) => {
      const active = o.value === value;
      return (
        <button
          key={o.value ? o.value : `opt-${idx}`}
          type="button"
          role="option"
          aria-selected={active}
          className={cn(
            'flex w-full items-start gap-2 text-left transition',
            isModalUi
              ? cn(
                  'mx-1 mb-1 rounded-xl border px-3 py-2.5 shadow-sm',
                  active
                    ? 'border-[var(--pr-blue)]/30 bg-[var(--pr-blue-bg)] ring-2 ring-[var(--pr-blue)]/15'
                    : 'border-[var(--pr-line)]/70 bg-[var(--pr-white)] hover:border-[var(--pr-line-2)] hover:bg-[var(--pr-paper)]',
                )
            : cn(
                'px-3 py-2',
                active
                    ? 'bg-[var(--pr-blue-bg)] ring-1 ring-inset ring-[var(--pr-blue)]/12'
                    : 'hover:bg-[var(--pr-paper)]',
                ),
          )}
          onClick={() => {
            onChange(o.value);
            setOpen(false);
          }}
        >
          <span className="min-w-0 flex-1">
            {o.prefix ? (
              <span
                className={cn(
                  'mb-0.5 block font-semibold tracking-wide text-[var(--pr-blue)]',
                  isModalUi ? 'text-[11px]' : 'text-[11px]',
                )}
              >
                {o.prefix}
              </span>
            ) : null}
            <span className="block text-[13px] font-semibold leading-snug text-[var(--pr-ink)]">{o.title}</span>
            {o.subtitle ? (
              <span className="mt-0.5 block line-clamp-2 text-[11px] leading-snug text-[var(--pr-ink-3)]">
                {o.subtitle}
              </span>
            ) : null}
          </span>
        </button>
      );
    });

    const peekExpandFooter =
      !isModalUi && truncated ? (
        <div className="sticky bottom-0 z-[1] border-t border-[var(--pr-line)] bg-gradient-to-b from-[var(--pr-white)] via-[var(--pr-white)] to-[var(--pr-paper)] px-2 pb-2 pt-1.5 shadow-[0_-8px_16px_-8px_rgba(12,15,26,0.08)]">
          <button
            type="button"
            className="flex w-full items-center justify-center gap-2 rounded-lg border border-[var(--pr-blue)]/22 bg-[var(--pr-blue-bg)]/90 px-3 py-2.5 text-xs font-semibold text-[var(--pr-blue)] shadow-sm transition hover:border-[var(--pr-blue)]/40 hover:bg-[var(--pr-blue-bg)]"
            onClick={() => setListPeekExpanded(true)}
          >
            <Layers2 className="h-3.5 w-3.5 shrink-0 opacity-90" aria-hidden />
            Tüm listeyi göster
            <span className="rounded-md bg-[var(--pr-white)] px-2 py-0.5 text-[10px] font-bold tabular-nums tracking-wide text-[var(--pr-blue)] shadow-[inset_0_0_0_1px_var(--pr-blue)]/12">
              {filtered.length}
            </span>
          </button>
        </div>
      ) : null;

    const peekCollapseFooter =
      !isModalUi && peek > 0 && listPeekExpanded && filtered.length > peek ? (
        <div className="sticky bottom-0 z-[1] border-t border-[var(--pr-line)] bg-gradient-to-b from-[var(--pr-paper)]/95 to-[var(--pr-white)] px-2 pb-2 pt-1.5 shadow-[0_-6px_14px_-8px_rgba(12,15,26,0.07)]">
          <button
            type="button"
            className="flex w-full items-center justify-center gap-1.5 rounded-lg border border-[var(--pr-line)]/80 bg-[var(--pr-white)]/95 py-2 text-[11px] font-semibold text-[var(--pr-ink-2)] shadow-sm transition hover:border-[var(--pr-line-2)] hover:bg-[var(--pr-white)] hover:text-[var(--pr-ink)]"
            onClick={() => setListPeekExpanded(false)}
          >
            <ChevronUp className="h-3.5 w-3.5 shrink-0 opacity-80" aria-hidden />
            Özet görünüm (ilk {peek})
          </button>
        </div>
      ) : null;

    return (
      <>
        {emptyRow}
        {isModalUi ? rows : <div className="divide-y divide-[var(--pr-line)]/70">{rows}</div>}
        {peekExpandFooter}
        {peekCollapseFooter}
      </>
    );
  }, [
    allowEmpty,
    emptyDescription,
    emptyLabel,
    filtered,
    filteredEmptyMessage,
    isModalUi,
    listPeekExpanded,
    onChange,
    peek,
    showFilteredEmptyMessage,
    value,
  ]);

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      <button
        type="button"
        id={id}
        data-appearance={triggerAppearance}
        disabled={disabled || loading}
        aria-expanded={open}
        aria-haspopup={isModalUi ? 'dialog' : 'listbox'}
        aria-label={ariaLabel}
        title={triggerTitle ?? (typeof triggerText === 'string' ? triggerText : undefined)}
        onClick={() => {
          if (disabled || loading) return;
          setOpen((o) => {
            const next = !o;
            if (next) queueMicrotask(() => updatePanelPosition());
            return next;
          });
        }}
        className={cn(
          'pr-select-trigger',
          isPickerTrigger
            ? cn(
                'flex w-full items-center justify-between gap-2 text-left shadow-none transition-colors',
                'border border-dashed border-border bg-muted/45 text-text-heading',
                'hover:border-primary/40 hover:bg-muted/70',
                'focus:outline-none focus-visible:ring-2 focus-visible:ring-primary/25',
                compact
                  ? 'min-h-8 rounded-md px-2 py-1 text-[11px]'
                  : 'min-h-9 rounded-lg px-2.5 py-1.5 text-[12px]',
                open &&
                  'border-solid border-primary/45 bg-primary-soft/30 ring-1 ring-primary/18 shadow-none',
                (disabled || loading) && 'cursor-not-allowed opacity-60',
              )
            : cn(
                'flex w-full items-center justify-between border border-[var(--pr-line-2)]/80 bg-gradient-to-b from-white to-[var(--pr-paper)]/20 text-left text-[var(--pr-ink)]',
                compact
                  ? 'min-h-8 gap-1 rounded-lg px-2 py-1 text-[12px]'
                  : 'min-h-9 gap-2 rounded-xl px-3 py-1.5 text-[13px]',
                'shadow-[var(--pr-shadow-sm)] transition',
                'hover:border-[var(--pr-blue)]/20 hover:shadow-sm',
                'focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pr-blue)]/28',
                isModalUi &&
                  (modalTriggerIcon === 'chevron' && compact
                    ? 'border-[var(--pr-line)]/90 bg-gradient-to-b from-white to-[var(--pr-paper)]/35 pr-1 shadow-[var(--pr-shadow-sm)]'
                    : 'border-[var(--pr-blue)]/20 bg-gradient-to-b from-white to-sky-50/35 pr-2 shadow-[0_8px_24px_-18px_rgba(2,132,199,0.45)]'),
                (disabled || loading) && 'cursor-not-allowed opacity-60',
                open && 'border-[var(--pr-blue)]/50 bg-white shadow-md ring-2 ring-[var(--pr-blue)]/12',
              ),
        )}
      >
        <span
          className={cn(
            'min-w-0 flex-1 truncate font-medium',
            !selected && !value && allowEmpty && 'font-normal text-[var(--pr-ink-3)]',
            !selected && value === '' && !allowEmpty && 'text-[var(--pr-ink-4)]',
          )}
        >
          {loading ? (
            <span className="inline-flex items-center gap-1.5 text-[var(--pr-ink-3)]">
              <Loader2 className="h-3.5 w-3.5 animate-spin shrink-0" aria-hidden />
              Yükleniyor…
            </span>
          ) : (
            triggerText
          )}
        </span>
        {isModalUi ? (
          triggerModalIcon === 'chevron' ? (
            <ChevronDown
              className={cn(
                'shrink-0 text-[var(--pr-ink-3)] transition-transform',
                compact ? 'h-3.5 w-3.5' : 'h-4 w-4',
                open && 'rotate-180',
              )}
              aria-hidden
            />
          ) : (
            <span
              className={cn(
                'inline-flex shrink-0 items-center justify-center rounded-lg bg-[var(--pr-blue)]/10 text-[var(--pr-blue)] ring-1 ring-[var(--pr-blue)]/15',
                compact ? 'h-6 w-6' : 'h-7 w-7',
              )}
            >
              <Search className={cn(compact ? 'h-3 w-3' : 'h-3.5 w-3.5')} strokeWidth={2.2} aria-hidden />
            </span>
          )
        ) : (
          <ChevronDown
            className={cn('h-4 w-4 shrink-0 text-[var(--pr-ink-3)] transition-transform', open && 'rotate-180')}
            aria-hidden
          />
        )}
      </button>

      {open && !loading && typeof document !== 'undefined'
        ? createPortal(
            presentation === 'modal' ? (
              <div className="fixed inset-0 z-[10000] flex items-end justify-center p-0 sm:items-center sm:p-4">
                <button
                  type="button"
                  className="absolute inset-0 border-0 bg-[var(--pr-ink)]/40 backdrop-blur-[1px]"
                  aria-label="Kapat"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setOpen(false);
                  }}
                />
                <div
                  ref={panelRef}
                  role="dialog"
                  aria-modal="true"
                  aria-label={dialogLabel}
                  className={cn(
                    panelShellClass,
                    'relative z-[1] flex max-h-[min(580px,90vh)] min-h-0 w-full max-w-xl flex-col overflow-hidden rounded-t-[1.25rem] border border-[var(--pr-line)] bg-[var(--pr-white)] text-[var(--pr-ink)] shadow-[0_32px_80px_-20px_rgba(12,15,26,0.42)] sm:max-h-[min(560px,86vh)] sm:rounded-2xl',
                  )}
                  style={{
                    transform: `translate3d(${modalOffset.x}px, ${modalOffset.y}px, 0)`,
                  }}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <div className="h-1 shrink-0 bg-gradient-to-r from-[var(--pr-blue)] via-[var(--pr-purple)] to-[var(--pr-teal)] opacity-90" aria-hidden />
                  <div
                    className="flex shrink-0 cursor-grab touch-none select-none items-start justify-between gap-3 border-b border-[var(--pr-line)] bg-gradient-to-b from-[var(--pr-white)] to-[var(--pr-paper)]/40 px-4 py-3.5 active:cursor-grabbing"
                    onPointerDown={startModalDrag}
                    onPointerMove={moveModalDrag}
                    onPointerUp={stopModalDrag}
                    onPointerCancel={stopModalDrag}
                  >
                    <div className="min-w-0 flex-1">
                      <h2 className="text-[15px] font-semibold leading-snug tracking-tight text-[var(--pr-ink)]">
                        {dialogLabel}
                      </h2>
                      {modalSubtitle ? (
                        <p className="mt-1 text-[11px] leading-relaxed text-[var(--pr-ink-3)]">{modalSubtitle}</p>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--pr-line)] bg-[var(--pr-white)] text-[var(--pr-ink-3)] shadow-sm transition hover:border-[var(--pr-line-2)] hover:bg-[var(--pr-paper)] hover:text-[var(--pr-ink)]"
                      aria-label="Kapat"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => setOpen(false)}
                    >
                      <X className="h-4 w-4" strokeWidth={2} />
                    </button>
                  </div>
                  {searchHeader}
                  <div
                    className="pr-select-list-scroll min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[var(--pr-paper)]/35 [touch-action:pan-y] sm:px-1 sm:pb-2"
                    role="listbox"
                  >
                    <div className="py-1.5 sm:py-2">{optionRows}</div>
                  </div>
                </div>
              </div>
            ) : (
              <div
                ref={panelRef}
                className={cn(
                  panelShellClass,
                  'pr-select-panel',
                  'fixed z-[10000] isolate flex max-h-[calc(100vh-12px)] min-h-0 flex-col overflow-hidden rounded-2xl border border-[var(--pr-line)] bg-[var(--pr-white)] text-[var(--pr-ink)]',
                  'shadow-[0_22px_56px_-16px_rgba(12,15,26,0.36),0_0_0_1px_rgba(12,15,26,0.05)]',
                )}
                style={{
                  top: panelPos.top,
                  left: panelPos.left,
                  width: panelPos.width,
                }}
              >
                <div className="shrink-0">{searchHeader}</div>
                <div
                  className="pr-select-list-scroll min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain [touch-action:pan-y] [scrollbar-gutter:stable]"
                  style={{
                    maxHeight: `min(${listMaxHeight}, ${panelPos.listMaxPx}px)`,
                  }}
                  role="listbox"
                >
                  {optionRows}
                </div>
              </div>
            ),
            document.body,
          )
        : null}
    </div>
  );
}
