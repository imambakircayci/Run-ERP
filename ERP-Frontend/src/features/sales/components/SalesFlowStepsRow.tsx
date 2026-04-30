'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode, type SyntheticEvent } from 'react';
import type { LucideIcon } from 'lucide-react';
import { ExternalLink, FileText, ReceiptText, ShoppingCart, Truck, X, Zap } from 'lucide-react';

import type { FlowPostedDocumentRef, SalesOrderFlowSummaryItem } from '@/features/sales/services/salesApi';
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
  variant: 'delivery' | 'invoice';
  items: FlowPostedDocumentRef[];
  buildHref: (id: string) => string;
  onClose: () => void;
};

function FlowPostedDocsModal({ open, title, variant, items, buildHref, onClose }: FlowPostedDocsModalProps) {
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
      className="fixed inset-0 z-[240] flex items-center justify-center bg-slate-950/45 p-3 backdrop-blur-sm"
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
            const primary = it.document_no?.trim() ? it.document_no : `${variant === 'delivery' ? 'İrsaliye' : 'Fatura'} ${it.id.slice(0, 8)}…`;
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
      </div>
    </div>
  );
}

export function SalesFlowStepsRow({
  row,
  returnTo,
}: {
  row: SalesOrderFlowSummaryItem;
  /** Liste ekranına dönüş (sipariş / fatura / teslimat URL parametreleri). */
  returnTo: string;
}) {
  const ret = encodeURIComponent(returnTo);
  const orderId = row.id;
  const delItems = row.posted_deliveries ?? [];
  const invItems = row.posted_invoices ?? [];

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

  const [multiDocKind, setMultiDocKind] = useState<'delivery' | 'invoice' | null>(null);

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

  return (
    <div className="min-w-[220px]" aria-label="Satış süreç akışı" onClick={stopRowSelect} role="presentation">
      <div className="flex items-stretch gap-0">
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
    </div>
  );
}
