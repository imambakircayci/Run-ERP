'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ExternalLink, Factory, FileText, ReceiptText, RotateCcw, ShoppingCart, Truck, Waypoints, X, Zap } from 'lucide-react';

import type { FlowPostedDocumentRef, FlowReturnOrderRef, SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';
import { cn } from '@/utils/cn';

type StepTone = 'muted' | 'progress' | 'partial' | 'done' | 'danger' | 'skip';

function toneClasses(tone: StepTone): string {
  switch (tone) {
    case 'done':
      return 'border-emerald-300 bg-emerald-50 text-emerald-900';
    case 'partial':
      return 'border-yellow-400 bg-yellow-50 text-yellow-950';
    case 'progress':
      return 'border-amber-200 bg-amber-50 text-amber-900';
    case 'danger':
      return 'border-rose-200 bg-rose-50 text-rose-800';
    case 'skip':
      return 'border-slate-200/80 bg-slate-50 text-text-muted';
    default:
      return 'border-border bg-white text-text-muted';
  }
}

function connectorClass(left: StepTone, right: StepTone): string {
  if (left === 'done' && right === 'done') return 'bg-emerald-400';
  if (left === 'partial' || right === 'partial') return 'bg-yellow-400';
  if (left === 'progress' || right === 'progress') return 'bg-amber-300';
  if (left === 'done' || right === 'done') return 'bg-emerald-200';
  if (left === 'danger' || right === 'danger') return 'bg-rose-300';
  return 'bg-border';
}

function stopRowSelect(e: SyntheticEvent) {
  e.stopPropagation();
}

const ORDER_FLOW_STATUS_LABELS: Record<string, string> = {
  DRAFT: 'Taslak',
  CONFIRMED: 'Onaylı',
  PARTIALLY_DELIVERED: 'Kısmen teslim',
  DELIVERED: 'Teslim',
  PARTIALLY_INVOICED: 'Kısmen faturalı',
  INVOICED: 'Faturalı',
  CANCELLED: 'İptal',
};

function returnOrderStripStatusTone(status: string): StepTone {
  const s = status.toUpperCase();
  if (s === 'CANCELLED') return 'danger';
  if (s === 'DRAFT') return 'progress';
  if (s === 'CONFIRMED' || s.startsWith('PARTIALLY') || s.includes('INVOICED') || s === 'DELIVERED') return 'done';
  return 'muted';
}

function ReturnOrderListFlowStrip({
  row,
  returnTo,
  className,
}: {
  row: SalesOrderFlowSummaryItem;
  returnTo: string;
  className?: string;
}) {
  const ret = encodeURIComponent(returnTo);
  const orderId = row.id;
  const st = String(row.status ?? '');
  const stLabel = ORDER_FLOW_STATUS_LABELS[st] ?? st;
  const tone = returnOrderStripStatusTone(st);
  const src = (row.source_invoice_id ?? '').trim();
  const referansFaturaHref =
    src !== '' ? `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(src)}&returnTo=${ret}` : null;
  const iadeSiparisiHref = `/dashboard/sales/siparis?id=${encodeURIComponent(orderId)}&mode=view&returnTo=${ret}`;
  const iadeFaturaWorkspaceHref =
    src !== ''
      ? `/dashboard/sales/fatura?orderId=${encodeURIComponent(orderId)}&creditFlow=1&entry=credit&sourceInvoiceId=${encodeURIComponent(src)}&returnTo=${ret}`
      : `/dashboard/sales/fatura?orderId=${encodeURIComponent(orderId)}&creditFlow=1&entry=credit&returnTo=${ret}`;

  const delItems = row.posted_deliveries ?? [];
  const cnItems = row.posted_credit_notes ?? [];

  const hideDeliveryStep =
    row.teslimat_step === 'not_applicable' ||
    (row.posted_invoice_count > 0 && row.posted_delivery_count === 0);

  const teslimatToneStrip: StepTone =
    row.teslimat_step === 'not_applicable'
      ? 'skip'
      : row.teslimat_step === 'done'
        ? 'done'
        : row.teslimat_step === 'partial'
          ? 'partial'
          : 'muted';

  const teslimatNewHref = `/dashboard/sales/teslimat?orderId=${encodeURIComponent(orderId)}&returnTo=${ret}`;
  const [multiKind, setMultiKind] = useState<'delivery' | 'credit' | null>(null);

  const btnNeutral =
    'inline-flex items-center gap-1 rounded-lg border border-border bg-white px-2 py-1 text-[10px] font-semibold text-text-body shadow-sm hover:bg-slate-50';
  const btnTeal =
    'inline-flex items-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2 py-1 text-[10px] font-semibold text-teal-950 shadow-sm hover:bg-teal-100';
  const btnMuted =
    'inline-flex cursor-default items-center gap-1 rounded-lg border border-border/80 bg-slate-50/90 px-2 py-1 text-[10px] font-semibold text-text-muted';

  const latestInvId = row.latest_posted_invoice_id?.trim() ?? '';
  const efaturaHref =
    latestInvId !== ''
      ? `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(latestInvId)}&returnTo=${ret}`
      : iadeFaturaWorkspaceHref;
  const efNavigable = row.efatura_step !== 'not_applicable' && latestInvId !== '';

  const canNavTeslimat = teslimatToneStrip !== 'muted';

  let teslimatEl: ReactNode = null;
  if (!hideDeliveryStep) {
    const delLabel = delItems.length > 1 ? 'Teslimatlar' : 'Teslimat';
    if (delItems.length > 1) {
      teslimatEl = (
        <button
          type="button"
          className={btnNeutral}
          aria-haspopup="dialog"
          onClick={(e) => {
            stopRowSelect(e);
            setMultiKind('delivery');
          }}
        >
          {delLabel}
          <ExternalLink className="h-3 w-3" aria-hidden />
        </button>
      );
    } else if (delItems.length === 1) {
      const d0 = delItems[0]!;
      teslimatEl = (
        <Link
          href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(orderId)}&deliveryId=${encodeURIComponent(d0.id)}&mode=view&returnTo=${ret}`}
          className={btnNeutral}
          onClick={stopRowSelect}
        >
          {delLabel}
          <ExternalLink className="h-3 w-3" aria-hidden />
        </Link>
      );
    } else if (canNavTeslimat) {
      teslimatEl = (
        <Link href={teslimatNewHref} className={btnNeutral} onClick={stopRowSelect}>
          {delLabel}
          <ExternalLink className="h-3 w-3" aria-hidden />
        </Link>
      );
    } else {
      teslimatEl = (
        <span className={btnMuted} title="Teslimat — uygun belge ya da aksiyon yok">
          Teslimat
        </span>
      );
    }
  }

  let faturaEl: ReactNode;
  if (cnItems.length > 1) {
    faturaEl = (
      <button
        type="button"
        className={cn(btnNeutral, 'border-teal-200/80 bg-teal-50/50 text-teal-950 hover:bg-teal-50')}
        aria-haspopup="dialog"
        onClick={(e) => {
          stopRowSelect(e);
          setMultiKind('credit');
        }}
      >
        Faturalar
        <ExternalLink className="h-3 w-3" aria-hidden />
      </button>
    );
  } else if (cnItems.length === 1) {
    const cn0 = cnItems[0]!;
    faturaEl = (
      <Link
        href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(cn0.id)}&returnTo=${ret}`}
        className={cn(btnNeutral, 'border-teal-200/80 bg-teal-50/50 text-teal-950 hover:bg-teal-50')}
        onClick={stopRowSelect}
      >
        Fatura
        <ExternalLink className="h-3 w-3" aria-hidden />
      </Link>
    );
  } else {
    faturaEl = (
      <Link href={iadeFaturaWorkspaceHref} className={btnTeal} onClick={stopRowSelect}>
        Fatura
        <ExternalLink className="h-3 w-3" aria-hidden />
      </Link>
    );
  }

  const efaturaEl = efNavigable ? (
    <Link href={efaturaHref} className={btnNeutral} onClick={stopRowSelect}>
      E-fatura
      <ExternalLink className="h-3 w-3" aria-hidden />
    </Link>
  ) : (
    <span className={btnMuted} title="Kayıtlı iade faturasından sonra e-fatura adımı kullanılabilir">
      E-fatura
    </span>
  );

  return (
    <div
      className={cn('min-w-[220px] space-y-2', className)}
      aria-label="İade siparişi akışı"
      onClick={stopRowSelect}
      role="presentation"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className="rounded-md bg-teal-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-teal-950">
          İade siparişi
        </span>
        <span
          className={cn(
            'rounded-md border px-2 py-0.5 text-[10px] font-semibold',
            toneClasses(tone),
          )}
        >
          {stLabel}
        </span>
      </div>
      <div className="flex flex-wrap gap-1.5">
        {referansFaturaHref ? (
          <Link href={referansFaturaHref} className={cn(btnNeutral, 'border-sky-200/90 bg-sky-50/60 text-sky-950 hover:bg-sky-50')} onClick={stopRowSelect}>
            Referans fatura
            <ExternalLink className="h-3 w-3" aria-hidden />
          </Link>
        ) : (
          <span className={btnMuted} title="Kaynak (referans) fatura bağlantısı tanımlı değil">
            Referans fatura
          </span>
        )}
        <Link href={iadeSiparisiHref} className={btnTeal} onClick={stopRowSelect}>
          İade siparişi
          <ExternalLink className="h-3 w-3" aria-hidden />
        </Link>
        {teslimatEl}
        {faturaEl}
        {efaturaEl}
      </div>
      <FlowPostedDocsModal
        open={multiKind === 'delivery'}
        title="Teslimat belgeleri"
        variant="delivery"
        items={delItems}
        buildHref={(did) =>
          `/dashboard/sales/teslimat?orderId=${encodeURIComponent(orderId)}&deliveryId=${encodeURIComponent(did)}&mode=view&returnTo=${ret}`
        }
        onClose={() => setMultiKind(null)}
      />
      <FlowPostedDocsModal
        open={multiKind === 'credit'}
        title="İade faturaları"
        variant="credit_note"
        items={cnItems}
        buildHref={(iid) => `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(iid)}&returnTo=${ret}`}
        onClose={() => setMultiKind(null)}
      />
    </div>
  );
}

type FlowLinkStepProps = {
  label: string;
  short: string;
  Icon: LucideIcon;
  tone: StepTone;
  href: string;
};

function FlowLinkStep({ label, short, Icon, tone, href }: FlowLinkStepProps) {
  return (
    <Link
      href={href}
      className={cn(
        'flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl border px-1.5 py-2 transition-[filter] sm:flex-row sm:gap-2 sm:px-2.5',
        toneClasses(tone),
        'hover:brightness-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
      )}
      title={label}
      onClick={stopRowSelect}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden />
      <span className="truncate text-[9px] font-semibold uppercase tracking-wide sm:text-[10px]">{short}</span>
    </Link>
  );
}

type FlowStaticStepProps = {
  label: string;
  short: string;
  Icon: LucideIcon;
  tone: StepTone;
};

function FlowStaticStep({ label, short, Icon, tone }: FlowStaticStepProps) {
  return (
    <div
      className={cn(
        'flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl border px-1.5 py-2 sm:flex-row sm:gap-2 sm:px-2.5',
        toneClasses(tone),
      )}
      title={label}
    >
      <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden />
      <span className="truncate text-[9px] font-semibold uppercase tracking-wide sm:text-[10px]">{short}</span>
    </div>
  );
}

/** Belge yoksa tıklanamaz (navigate yok); varsa Link. */
function FlowStepLinkOrStatic({
  navigable,
  label,
  short,
  Icon,
  tone,
  href,
}: FlowLinkStepProps & { navigable: boolean }) {
  if (!navigable) {
    return <FlowStaticStep label={label} short={short} Icon={Icon} tone={tone} />;
  }
  return <FlowLinkStep label={label} short={short} Icon={Icon} tone={tone} href={href} />;
}

const DELIVERY_TRANSPORT_LABELS: Record<string, string> = {
  OWN_VEHICLE: 'Kendi Aracımız',
  CARGO_COMPANY: 'Kargo Firması',
  CUSTOMER_PICKUP: 'Müşteri Teslim Alır',
};

function formatFlowDocDate(raw: string | null | undefined): string {
  if (!raw?.trim()) return '—';
  const d = new Date(raw);
  if (Number.isNaN(d.getTime())) return raw;
  return d.toLocaleDateString('tr-TR');
}

function transportMethodLabel(code: string | null | undefined): string {
  if (!code?.trim()) return '—';
  return DELIVERY_TRANSPORT_LABELS[code] ?? code;
}

type FlowMultiDocTriggerProps = {
  label: string;
  short: string;
  Icon: LucideIcon;
  tone: StepTone;
  onOpen: () => void;
};

function FlowMultiDocTrigger({ label, short, Icon, tone, onOpen }: FlowMultiDocTriggerProps) {
  return (
    <div className="relative flex min-w-0 flex-1">
      <button
        type="button"
        aria-haspopup="dialog"
        className={cn(
          'flex min-w-0 flex-1 flex-col items-center gap-1 rounded-xl border px-1.5 py-2 text-left sm:flex-row sm:gap-2 sm:px-2.5',
          toneClasses(tone),
          'cursor-pointer hover:brightness-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40',
        )}
        title={label}
        onClick={(e) => {
          stopRowSelect(e);
          onOpen();
        }}
      >
        <Icon className="h-3.5 w-3.5 shrink-0 sm:h-4 sm:w-4" aria-hidden />
        <span className="truncate text-[9px] font-semibold uppercase tracking-wide sm:text-[10px]">{short}</span>
      </button>
    </div>
  );
}

type FlowPostedDocsModalProps = {
  open: boolean;
  title: string;
  variant: 'delivery' | 'invoice' | 'credit_note';
  items: FlowPostedDocumentRef[];
  buildHref: (id: string) => string;
  onClose: () => void;
  footer?: ReactNode;
};

function FlowPostedDocsModal({ open, title, variant, items, buildHref, onClose, footer }: FlowPostedDocsModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[280] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="flow-posted-docs-title"
        className="max-h-[min(520px,85vh)] w-full max-w-lg overflow-hidden rounded-2xl border border-border/80 bg-white shadow-xl"
        onClick={stopRowSelect}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/80 px-4 py-3">
          <h2 id="flow-posted-docs-title" className="text-sm font-semibold text-text-heading">
            {title}
          </h2>
          <button
            type="button"
            className="rounded-lg p-1 text-text-muted transition hover:bg-slate-100 hover:text-text-heading"
            aria-label="Kapat"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <ul className="max-h-[min(440px,70vh)] divide-y divide-border/60 overflow-y-auto">
          {items.map((it) => {
            const primary = it.document_no?.trim()
              ? it.document_no
              : `${variant === 'delivery' ? 'İrsaliye' : variant === 'credit_note' ? 'İade' : 'Fatura'} ${it.id.slice(0, 8)}…`;
            return (
              <li key={it.id} className="px-4 py-3">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <p className="text-sm font-semibold text-text-heading">{primary}</p>
                    <p className="text-xs text-text-body">
                      <span className="font-medium text-text-muted">Tarih:</span> {formatFlowDocDate(it.document_date)}
                    </p>
                    {variant === 'delivery' ? (
                      <>
                        {it.reference_no?.trim() ? (
                          <p className="text-xs text-text-body">
                            <span className="font-medium text-text-muted">Referans:</span> {it.reference_no}
                          </p>
                        ) : null}
                        <p className="text-xs text-text-body">
                          <span className="font-medium text-text-muted">Taşıma:</span>{' '}
                          {transportMethodLabel(it.transport_method)}
                        </p>
                      </>
                    ) : variant === 'credit_note' ? (
                      <p className="text-xs text-text-body">
                        <span className="rounded-md bg-amber-100 px-1.5 py-0.5 font-bold uppercase tracking-wide text-amber-900">
                          İade faturası
                        </span>
                      </p>
                    ) : it.e_invoice_status?.trim() ? (
                      <p className="text-xs text-text-body">
                        <span className="font-medium text-text-muted">E-belge:</span> {it.e_invoice_status}
                      </p>
                    ) : null}
                  </div>
                  <Link
                    href={buildHref(it.id)}
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--brand)] transition hover:bg-[var(--brand-lt)]"
                    onClick={onClose}
                  >
                    Aç
                    <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                  </Link>
                </div>
              </li>
            );
          })}
        </ul>
        {footer ? <div className="border-t border-border/60 bg-slate-50/80 px-4 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

type FlowIadeProcessModalProps = {
  open: boolean;
  onClose: () => void;
  returnOrders: FlowReturnOrderRef[];
  creditNotes: FlowPostedDocumentRef[];
  returnToEncoded: string;
  footer?: ReactNode;
};

function FlowIadeProcessModal({
  open,
  onClose,
  returnOrders,
  creditNotes,
  returnToEncoded,
  footer,
}: FlowIadeProcessModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  const ret = returnToEncoded;

  return (
    <div
      className="fixed inset-0 z-[280] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm"
      role="presentation"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="flow-iade-bundle-title"
        className="max-h-[min(520px,85vh)] w-full max-w-lg overflow-hidden rounded-2xl border border-border/80 bg-white shadow-xl"
        onClick={stopRowSelect}
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/80 px-4 py-3">
          <h2 id="flow-iade-bundle-title" className="text-sm font-semibold text-text-heading">
            İade süreci
            {returnOrders.length > 1 ? (
              <span className="ml-1 font-normal text-text-muted">({returnOrders.length} iade siparişi)</span>
            ) : null}
          </h2>
          <button
            type="button"
            className="rounded-lg p-1 text-text-muted transition hover:bg-slate-100 hover:text-text-heading"
            aria-label="Kapat"
            onClick={onClose}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="max-h-[min(440px,70vh)] overflow-y-auto">
          {returnOrders.length > 0 ? (
            <>
              <div className="border-b border-border/40 bg-slate-50/80 px-4 py-2">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-text-muted">İade siparişi</p>
              </div>
              <ul className="divide-y divide-border/60">
                {returnOrders.map((ro) => {
                  const primary = ro.document_no?.trim() ? ro.document_no : `Sipariş ${ro.id.slice(0, 8)}…`;
                  const href = `/dashboard/sales/siparis?id=${encodeURIComponent(ro.id)}&mode=view&returnTo=${ret}`;
                  const hrefIadeFat = `/dashboard/sales/fatura?orderId=${encodeURIComponent(ro.id)}&creditFlow=1&entry=credit&returnTo=${ret}`;
                  return (
                    <li key={`ro:${ro.id}`} className="px-4 py-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-semibold text-text-heading">{primary}</p>
                          <p className="text-xs text-text-body">
                            <span className="font-medium text-text-muted">Tarih:</span> {formatFlowDocDate(ro.order_date)}
                          </p>
                          <p className="text-xs text-text-body">
                            <span className="rounded-md bg-sky-100 px-1.5 py-0.5 font-bold uppercase tracking-wide text-sky-950">
                              İade siparişi
                            </span>
                            <span className="ml-2 font-medium text-text-muted">Durum:</span> {ro.status}
                          </p>
                        </div>
                        <div className="flex shrink-0 flex-col gap-1.5">
                          <Link
                            href={hrefIadeFat}
                            className="inline-flex shrink-0 items-center justify-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-2.5 py-1.5 text-xs font-semibold text-teal-950 transition hover:bg-teal-100"
                            onClick={onClose}
                          >
                            İade faturası
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                          </Link>
                          <Link
                            href={href}
                            className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--brand)] transition hover:bg-[var(--brand-lt)]"
                            onClick={onClose}
                          >
                            Sipariş
                            <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                          </Link>
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
          {creditNotes.length > 0 ? (
            <>
              <div className="border-b border-border/40 bg-slate-50/80 px-4 py-2">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-text-muted">İade faturası</p>
              </div>
              <ul className="divide-y divide-border/60">
                {creditNotes.map((it) => {
                  const primary = it.document_no?.trim() ? it.document_no : `İade ${it.id.slice(0, 8)}…`;
                  const href = `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(it.id)}&returnTo=${ret}`;
                  return (
                    <li key={`cn:${it.id}`} className="px-4 py-3">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div className="min-w-0 flex-1 space-y-1">
                          <p className="text-sm font-semibold text-text-heading">{primary}</p>
                          <p className="text-xs text-text-body">
                            <span className="font-medium text-text-muted">Tarih:</span> {formatFlowDocDate(it.document_date)}
                          </p>
                          <p className="text-xs text-text-body">
                            <span className="rounded-md bg-amber-100 px-1.5 py-0.5 font-bold uppercase tracking-wide text-amber-900">
                              İade faturası
                            </span>
                            {it.e_invoice_status?.trim() ? (
                              <>
                                <span className="ml-2 font-medium text-text-muted">E-belge:</span> {it.e_invoice_status}
                              </>
                            ) : null}
                          </p>
                        </div>
                        <Link
                          href={href}
                          className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-border bg-white px-2.5 py-1.5 text-xs font-semibold text-[var(--brand)] transition hover:bg-[var(--brand-lt)]"
                          onClick={onClose}
                        >
                          Aç
                          <ExternalLink className="h-3.5 w-3.5" aria-hidden />
                        </Link>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </>
          ) : null}
        </div>
        {footer ? <div className="border-t border-border/60 bg-slate-50/80 px-4 py-3">{footer}</div> : null}
      </div>
    </div>
  );
}

export function SalesFlowStepsRow({
  row,
  returnTo,
  className,
}: {
  row: SalesOrderFlowSummaryItem;
  /** Liste ekranına dönüş (sipariş / fatura / teslimat URL parametreleri). */
  returnTo: string;
  /** Liste tablosunda hücre genişliği için opsiyonel sınıf. */
  className?: string;
}) {
  const ret = encodeURIComponent(returnTo);
  const orderId = row.id;
  if ((row.order_kind ?? 'NORMAL').toUpperCase() === 'RETURN') {
    return <ReturnOrderListFlowStrip row={row} returnTo={returnTo} className={className} />;
  }
  const delItems = row.posted_deliveries ?? [];
  const invItems = row.posted_invoices ?? [];
  const cnItems = row.posted_credit_notes ?? [];
  const roItems = row.linked_return_orders ?? [];

  const teklifTone: StepTone = row.teklif_step === 'linked' ? 'done' : 'skip';
  const siparisTone: StepTone =
    row.siparis_step === 'cancelled' ? 'danger' : row.siparis_step === 'draft' ? 'progress' : 'done';
  const teslimatTone: StepTone =
    row.teslimat_step === 'not_applicable'
      ? 'skip'
      : row.teslimat_step === 'done'
        ? 'done'
        : row.teslimat_step === 'partial'
          ? 'partial'
          : 'muted';
  const statusUp = String(row.status ?? '').toUpperCase();
  const faturaFullyDone =
    row.fatura_step === 'done' || statusUp === 'INVOICED' || row.invoice_ratio >= 0.999;
  const faturaTone: StepTone =
    row.fatura_step === 'not_applicable'
      ? 'skip'
      : faturaFullyDone
        ? 'done'
        : row.fatura_step === 'partial'
          ? 'partial'
          : 'muted';
  const efaturaTone: StepTone =
    row.efatura_step === 'not_applicable'
      ? 'skip'
      : row.efatura_step === 'done'
        ? 'done'
        : row.efatura_step === 'partial'
          ? 'partial'
          : 'muted';

  const hideDeliveryStep =
    row.teslimat_step === 'not_applicable' || (row.posted_invoice_count > 0 && row.posted_delivery_count === 0);

  const teklifRef = (row.quote_reference ?? '').trim();
  const teklifListHref = `/dashboard/sales/teklif-listesi?tab=quote`;
  const siparisHref = `/dashboard/sales/siparis?id=${encodeURIComponent(orderId)}&mode=view&returnTo=${ret}`;
  const teslimatNewHref = `/dashboard/sales/teslimat?orderId=${encodeURIComponent(orderId)}&returnTo=${ret}`;
  const faturaNewHref = `/dashboard/sales/fatura?orderId=${encodeURIComponent(orderId)}&returnTo=${ret}`;

  const [multiDocKind, setMultiDocKind] = useState<'delivery' | 'invoice' | 'iade' | null>(null);

  const latestInv = row.latest_posted_invoice_id?.trim();
  const efaturaHref =
    latestInv != null && latestInv !== ''
      ? `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(latestInv)}&returnTo=${ret}`
      : faturaNewHref;

  type StepDef = {
    key: string;
    label: string;
    short: string;
    Icon: LucideIcon;
    tone: StepTone;
    node: ReactNode;
  };

  const steps: StepDef[] = [];

  if (row.teklif_step === 'linked') {
    steps.push({
      key: 'teklif',
      label: teklifRef ? `Teklif listesi — ref: ${teklifRef}` : 'Teklif listesi',
      short: 'Teklif',
      Icon: FileText,
      tone: teklifTone,
      node: (
        <FlowLinkStep
          label={teklifRef ? `Teklif: ${teklifRef} (listeden açın)` : 'Teklif listesi'}
          short="Teklif"
          Icon={FileText}
          tone={teklifTone}
          href={teklifListHref}
        />
      ),
    });
  }

  steps.push({
    key: 'siparis',
    label: 'Sipariş',
    short: 'Sipariş',
    Icon: ShoppingCart,
    tone: siparisTone,
    node:
      row.siparis_step === 'cancelled' ? (
        <FlowStaticStep label="Sipariş iptal" short="Sipariş" Icon={ShoppingCart} tone={siparisTone} />
      ) : (
        <FlowLinkStep label="Siparişi aç" short="Sipariş" Icon={ShoppingCart} tone={siparisTone} href={siparisHref} />
      ),
  });

  const ps = row.production_step ?? 'not_applicable';
  let productionTone: StepTone = 'skip';
  if (ps === 'pending') productionTone = 'progress';
  else if (ps === 'partial') productionTone = 'partial';
  else if (ps === 'done') productionTone = 'done';

  const productionHref = `/dashboard/production/planlama?salesOrderId=${encodeURIComponent(orderId)}&returnTo=${ret}`;

  steps.push({
    key: 'uretim',
    label: 'Üretim',
    short: 'Üretim',
    Icon: Factory,
    tone: productionTone,
    node:
      ps === 'not_applicable' ? (
        <FlowStaticStep label="Üretim — gerekli değil" short="Üretim" Icon={Factory} tone={productionTone} />
      ) : (
        <FlowLinkStep label="Üretim planını aç" short="Üretim" Icon={Factory} tone={productionTone} href={productionHref} />
      ),
  });

  if (!hideDeliveryStep) {
    const delShort = delItems.length > 1 ? 'Teslimat listesi' : 'Teslimat';
    let delNode: ReactNode;
    if (delItems.length > 1) {
      delNode = (
        <FlowMultiDocTrigger
          label="Teslimat belgelerini listele"
          short={delShort}
          Icon={Truck}
          tone={teslimatTone}
          onOpen={() => setMultiDocKind('delivery')}
        />
      );
    } else if (delItems.length === 1) {
      const d0 = delItems[0]!;
      delNode = (
        <FlowLinkStep
          label="Teslimatı aç"
          short={delShort}
          Icon={Truck}
          tone={teslimatTone}
          href={`/dashboard/sales/teslimat?orderId=${encodeURIComponent(orderId)}&deliveryId=${encodeURIComponent(d0.id)}&mode=view&returnTo=${ret}`}
        />
      );
    } else {
      const canNavTeslimat = teslimatTone !== 'muted';
      delNode = (
        <FlowStepLinkOrStatic
          navigable={canNavTeslimat}
          label={canNavTeslimat ? 'Teslimat oluştur' : 'Teslimat — belge yok'}
          short={delShort}
          Icon={Truck}
          tone={teslimatTone}
          href={teslimatNewHref}
        />
      );
    }
    steps.push({
      key: 'teslimat',
      label: 'Teslimat',
      short: delShort,
      Icon: Truck,
      tone: teslimatTone,
      node: delNode,
    });
  }

  const invShort = invItems.length > 1 ? 'Fatura listesi' : 'Fatura';
  let faturaNode: ReactNode;
  if (faturaTone === 'skip') {
    faturaNode = <FlowStaticStep label="Fatura" short={invShort} Icon={ReceiptText} tone={faturaTone} />;
  } else if (invItems.length > 1) {
    faturaNode = (
      <FlowMultiDocTrigger
        label="Fatura belgelerini listele"
        short={invShort}
        Icon={ReceiptText}
        tone={faturaTone}
        onOpen={() => setMultiDocKind('invoice')}
      />
    );
  } else if (invItems.length === 1) {
    const i0 = invItems[0]!;
    faturaNode = (
      <FlowLinkStep
        label="Faturayı aç"
        short={invShort}
        Icon={ReceiptText}
        tone={faturaTone}
        href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(i0.id)}&returnTo=${ret}`}
      />
    );
  } else {
    const canNavFatura = faturaTone !== 'muted';
    faturaNode = (
      <FlowStepLinkOrStatic
        navigable={canNavFatura}
        label={canNavFatura ? 'Fatura kes' : 'Fatura — belge yok'}
        short={invShort}
        Icon={ReceiptText}
        tone={faturaTone}
        href={faturaNewHref}
      />
    );
  }

  steps.push({
    key: 'fatura',
    label: 'Fatura',
    short: invShort,
    Icon: ReceiptText,
    tone: faturaTone,
    node: faturaNode,
  });

  const efNavigable = efaturaTone !== 'skip' && latestInv != null && latestInv !== '';
  const efNode =
    efaturaTone === 'skip' ? (
      <FlowStaticStep label="E-Fatura uygulanmaz" short="E-Fat" Icon={Zap} tone={efaturaTone} />
    ) : (
      <FlowStepLinkOrStatic
        navigable={efNavigable}
        label={efNavigable ? 'İlgili fatura / e-Fatura' : 'E-Fatura — kayıtlı fatura yok'}
        short="E-Fat"
        Icon={Zap}
        tone={efaturaTone}
        href={efaturaHref}
      />
    );

  steps.push({
    key: 'efatura',
    label: 'E-Fatura',
    short: 'E-Fat',
    Icon: Zap,
    tone: efaturaTone,
    node: efNode,
  });

  let standardPostedForIade: string | null = null;
  for (const inv of invItems) {
    if ((inv.invoice_kind ?? 'STANDARD').toUpperCase() !== 'CREDIT_NOTE') {
      standardPostedForIade = inv.id;
      break;
    }
  }
  const iadeEligible = standardPostedForIade != null && statusUp !== 'CANCELLED';
  const iadeDocCount = roItems.length + cnItems.length;
  const hasIadeActivity = iadeDocCount > 0;
  const firstRo = roItems[0];
  const iadeHref =
    firstRo != null
      ? standardPostedForIade != null
        ? `/dashboard/sales/fatura?orderId=${encodeURIComponent(firstRo.id)}&creditFlow=1&entry=credit&sourceInvoiceId=${encodeURIComponent(standardPostedForIade)}&returnTo=${ret}`
        : `/dashboard/sales/fatura?orderId=${encodeURIComponent(firstRo.id)}&creditFlow=1&entry=credit&returnTo=${ret}`
      : standardPostedForIade != null
        ? `/dashboard/sales/fatura?creditFlow=1&entry=credit&sourceInvoiceId=${encodeURIComponent(standardPostedForIade)}&returnTo=${ret}`
        : `/dashboard/sales/fatura?creditFlow=1&entry=credit&returnTo=${ret}`;

  const iadeStepTone: StepTone =
    statusUp === 'CANCELLED' ? 'muted' : hasIadeActivity ? 'done' : iadeEligible ? 'progress' : 'muted';

  const iadeShort =
    iadeDocCount > 1
      ? `İade (${iadeDocCount})`
      : roItems.length === 1
        ? 'İade sip.'
        : cnItems.length === 1
          ? 'İade faturası'
          : 'İade';

  let iadeNode: ReactNode;
  if (statusUp === 'CANCELLED') {
    iadeNode = <FlowStaticStep label="İade — sipariş iptal" short="İade" Icon={RotateCcw} tone="muted" />;
  } else if (row.posted_invoice_count <= 0 && !standardPostedForIade && !hasIadeActivity) {
    iadeNode = <FlowStaticStep label="İade — önce kayıtlı fatura gerekir" short="İade" Icon={RotateCcw} tone="muted" />;
  } else if (iadeDocCount > 1) {
    iadeNode = (
      <FlowMultiDocTrigger
        label="İade siparişi ve iade faturaları listesi"
        short={iadeShort}
        Icon={RotateCcw}
        tone={iadeStepTone}
        onOpen={() => setMultiDocKind('iade')}
      />
    );
  } else if (roItems.length === 1) {
    const r0 = roItems[0]!;
    const stRo = ORDER_FLOW_STATUS_LABELS[r0.status] ?? r0.status;
    iadeNode = (
      <FlowLinkStep
        label={`İade siparişi — ${stRo}`}
        short={iadeShort}
        Icon={RotateCcw}
        tone={iadeStepTone}
        href={`/dashboard/sales/siparis?id=${encodeURIComponent(r0.id)}&mode=view&returnTo=${ret}`}
      />
    );
  } else if (cnItems.length === 1) {
    const cn0 = cnItems[0]!;
    iadeNode = (
      <FlowLinkStep
        label="İade faturasını aç"
        short={iadeShort}
        Icon={RotateCcw}
        tone={iadeStepTone}
        href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(cn0.id)}&returnTo=${ret}`}
      />
    );
  } else {
    iadeNode = (
      <FlowLinkStep
        label="İade faturası oluştur"
        short="İade"
        Icon={RotateCcw}
        tone={iadeEligible ? 'progress' : 'muted'}
        href={iadeHref}
      />
    );
  }

  steps.push({
    key: 'iade',
    label: 'İade',
    short: iadeShort,
    Icon: RotateCcw,
    tone: iadeStepTone,
    node: iadeNode,
  });

  return (
    <div className={cn('min-w-[220px]', className)} aria-label="Satış süreç akışı" onClick={stopRowSelect} role="presentation">
      <div className="flex min-w-[340px] items-stretch gap-0 overflow-x-auto pb-0.5">
        {steps.map((step, index) => (
          <div key={step.key} className="contents">
            {step.node}
            {index < steps.length - 1 ? (
              <div
                className={cn(
                  'mx-0.5 mt-5 hidden h-0.5 w-3 shrink-0 sm:block',
                  connectorClass(step.tone, steps[index + 1]!.tone),
                )}
              />
            ) : null}
          </div>
        ))}
      </div>
      <FlowPostedDocsModal
        open={multiDocKind === 'delivery'}
        title="Teslimat belgeleri"
        variant="delivery"
        items={delItems}
        buildHref={(did) =>
          `/dashboard/sales/teslimat?orderId=${encodeURIComponent(orderId)}&deliveryId=${encodeURIComponent(did)}&mode=view&returnTo=${ret}`
        }
        onClose={() => setMultiDocKind(null)}
      />
      <FlowPostedDocsModal
        open={multiDocKind === 'invoice'}
        title="Fatura belgeleri"
        variant="invoice"
        items={invItems}
        buildHref={(iid) => `/dashboard/sales/fatura?invoiceId=${encodeURIComponent(iid)}&returnTo=${ret}`}
        onClose={() => setMultiDocKind(null)}
      />
      <FlowIadeProcessModal
        open={multiDocKind === 'iade'}
        returnOrders={roItems}
        creditNotes={cnItems}
        returnToEncoded={ret}
        onClose={() => setMultiDocKind(null)}
        footer={
          iadeEligible ? (
            <Link
              href={iadeHref}
              className="inline-flex w-full items-center justify-center gap-1 rounded-lg border border-teal-200 bg-teal-50 px-3 py-2 text-xs font-semibold text-teal-900 transition hover:bg-teal-100"
              onClick={() => setMultiDocKind(null)}
            >
              Yeni iade oluştur
            </Link>
          ) : undefined
        }
      />
    </div>
  );
}

/** Liste ve özet ekranlarında satır süreç akışını modalda gösterir. */
export function SalesFlowStepsRowModalTrigger({
  row,
  returnTo,
  className,
}: {
  row: SalesOrderFlowSummaryItem;
  returnTo: string;
  className?: string;
}) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const docNo = row.document_no?.trim();

  return (
    <>
      <button
        type="button"
        className={cn(
          'inline-flex h-8 items-center gap-1.5 rounded-lg border border-border bg-white px-2.5 text-xs font-semibold text-text-body shadow-sm transition hover:border-primary/30 hover:bg-primary-soft/50 hover:text-primary',
          className,
        )}
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={(e) => {
          stopRowSelect(e);
          setOpen(true);
        }}
      >
        <Waypoints className="h-3.5 w-3.5 shrink-0" aria-hidden />
        Akış
      </button>
      {open ? (
        <div
          className="fixed inset-0 z-[270] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setOpen(false);
          }}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="sales-flow-steps-row-modal-title"
            className="max-h-[min(720px,92vh)] w-full max-w-4xl overflow-hidden rounded-2xl border border-border/80 bg-white shadow-xl"
            onClick={stopRowSelect}
          >
            <div className="flex items-start justify-between gap-3 border-b border-border/80 px-4 py-3">
              <h2 id="sales-flow-steps-row-modal-title" className="text-sm font-semibold text-text-heading">
                Süreç akışı
                {docNo ? <span className="ml-2 font-mono text-xs font-normal text-text-muted">{docNo}</span> : null}
              </h2>
              <button
                type="button"
                className="rounded-lg p-1 text-text-muted transition hover:bg-slate-100 hover:text-text-heading"
                aria-label="Kapat"
                onClick={() => setOpen(false)}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="max-h-[min(640px,82vh)] overflow-auto p-4" onClick={stopRowSelect} role="presentation">
              <SalesFlowStepsRow row={row} returnTo={returnTo} className="min-w-0" />
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
