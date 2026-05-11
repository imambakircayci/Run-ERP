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
  /** Liste yüksekliği (CSS), örn. min(22rem, 50vh) */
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
  listMaxHeight = 'min(22rem, 50vh)',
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
  peekOptionCount,
}: ProcurementSearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [qDebounced, setQDebounced] = useState('');
  const [listPeekExpanded, setListPeekExpanded] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [panelPos, setPanelPos] = useState({ top: 0, left: 0, width: 280, listMaxPx: 320 });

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
      const t = window.setTimeout(() => setQDebounced(q.trim()), 0);
      return () => window.clearTimeout(t);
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

  const resultSummary = useMemo(() => {
    if (options.length === 0 && !qDebounced) return 'Listede kayıt yok';
    if (!qDebounced) return `${options.length} kayıt`;
    return `${filtered.length} eşleşme · ${options.length} kayıt içinde`;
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
      const t = window.setTimeout(() => {
        setQ('');
        setListPeekExpanded(false);
      }, 0);
      return () => window.clearTimeout(t);
    }
    return undefined;
  }, [open]);

  useEffect(() => {
    const t = window.setTimeout(() => setListPeekExpanded(false), 0);
    return () => window.clearTimeout(t);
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
      <div
        className={cn(
          'mt-2 flex flex-wrap items-center gap-x-3 gap-y-1',
          isModalUi ? 'px-0.5' : 'px-0.5',
        )}
      >
        <p className="text-[9px] font-semibold tabular-nums tracking-wide text-[var(--pr-ink-2)]">{resultSummary}</p>
        {searchHelp ? (
          <p className="max-w-full text-[9px] leading-snug text-[var(--pr-ink-3)]">{searchHelp}</p>
        ) : null}
        {isModalUi ? (
          <span className="ml-auto inline-flex items-center gap-1 text-[9px] text-[var(--pr-ink-4)]">
            <Keyboard className="h-3 w-3 shrink-0 opacity-80" aria-hidden />
            Esc kapatır
          </span>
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
                  'px-3 py-2.5',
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
            <span className={cn('block font-semibold text-[var(--pr-ink)]', isModalUi ? 'text-[13px]' : 'text-xs')}>
              {o.title}
            </span>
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
        disabled={disabled || loading}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        onClick={() => {
          if (disabled || loading) return;
          setOpen((o) => {
            const next = !o;
            if (next) queueMicrotask(() => updatePanelPosition());
            return next;
          });
        }}
        className={cn(
          'flex w-full min-h-[2.25rem] items-center justify-between gap-2 rounded-lg border border-[var(--pr-line)] bg-[var(--pr-white)] px-3 py-2 text-left text-xs shadow-sm transition',
          'hover:border-[var(--pr-line-2)] focus:outline-none focus-visible:ring-2 focus-visible:ring-[var(--pr-blue)]/25',
          (disabled || loading) && 'cursor-not-allowed opacity-60',
          open && 'border-[var(--pr-blue)]/40 ring-2 ring-[var(--pr-blue)]/15',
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
        <ChevronDown
          className={cn('h-4 w-4 shrink-0 text-[var(--pr-ink-3)] transition-transform', open && 'rotate-180')}
          aria-hidden
        />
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
                    'relative z-[1] flex max-h-[min(580px,90vh)] w-full max-w-xl flex-col overflow-hidden rounded-t-[1.25rem] border border-[var(--pr-line)] bg-[var(--pr-white)] text-[var(--pr-ink)] shadow-[0_32px_80px_-20px_rgba(12,15,26,0.42)] sm:max-h-[min(560px,86vh)] sm:rounded-2xl',
                  )}
                  onMouseDown={(e) => e.stopPropagation()}
                >
                  <div className="h-1 shrink-0 bg-gradient-to-r from-[var(--pr-blue)] via-[var(--pr-purple)] to-[var(--pr-teal)] opacity-90" aria-hidden />
                  <div className="flex shrink-0 items-start justify-between gap-3 border-b border-[var(--pr-line)] bg-gradient-to-b from-[var(--pr-white)] to-[var(--pr-paper)]/40 px-4 py-3.5">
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
                      onClick={() => setOpen(false)}
                    >
                      <X className="h-4 w-4" strokeWidth={2} />
                    </button>
                  </div>
                  {searchHeader}
                  <div
                    className="min-h-0 flex-1 overflow-y-auto overscroll-contain bg-[var(--pr-paper)]/35 [touch-action:pan-y] sm:px-1 sm:pb-2"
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
                  'fixed z-[10000] isolate flex max-h-[calc(100vh-12px)] flex-col overflow-hidden rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] text-[var(--pr-ink)] shadow-[0_20px_50px_-14px_rgba(12,15,26,0.32),0_0_0_1px_rgba(12,15,26,0.04)]',
                )}
                style={{
                  top: panelPos.top,
                  left: panelPos.left,
                  width: panelPos.width,
                }}
              >
                <div className="shrink-0">{searchHeader}</div>
                <div
                  className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain [touch-action:pan-y] [scrollbar-gutter:stable]"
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
