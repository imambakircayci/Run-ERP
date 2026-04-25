'use client';

import Link from 'next/link';
import { ArrowRight, FileText, ListOrdered, Plus } from 'lucide-react';
import {
  PROCUREMENT_FATURA_HREF,
  PROCUREMENT_FATURA_LISTE_HREF,
  PROCUREMENT_FATURA_YENI_HREF,
} from '@/features/procurement/procurementUi';
import { cn } from '@/utils/cn';

function QuickLinkCard({
  href,
  title,
  description,
  icon: Icon,
  variant,
}: {
  href: string;
  title: string;
  description: string;
  icon: typeof ListOrdered;
  variant: 'primary' | 'neutral';
}) {
  const styles =
    variant === 'primary'
      ? 'border-[var(--pr-blue)]/25 bg-gradient-to-br from-[var(--pr-blue)] to-[#1e4bb8] text-white shadow-lg shadow-[var(--pr-blue)]/20 hover:shadow-xl hover:shadow-[var(--pr-blue)]/25'
      : 'border-[var(--pr-line)] bg-[var(--pr-white)] hover:border-[var(--pr-blue)]/30 hover:bg-[var(--pr-paper)]/80';
  const iconWrap =
    variant === 'primary'
      ? 'bg-white/15 text-white ring-1 ring-white/20'
      : 'bg-[var(--pr-blue-bg)] text-[var(--pr-blue)]';
  const titleCls = variant === 'primary' ? 'text-white' : 'text-[var(--pr-ink)]';
  const descCls = variant === 'primary' ? 'text-white/75' : 'text-[var(--pr-ink-3)]';
  const arrowCls = variant === 'primary' ? 'text-white/90' : 'text-[var(--pr-blue)]';

  return (
    <Link
      href={href}
      className={cn(
        'group relative flex flex-col rounded-lg border p-3.5 transition-all duration-200',
        'hover:-translate-y-px',
        styles,
      )}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <div className={cn('flex h-8 w-8 shrink-0 items-center justify-center rounded-md', iconWrap)}>
          <Icon className="h-4 w-4" strokeWidth={2} aria-hidden />
        </div>
        <ArrowRight
          className={cn(
            'h-3.5 w-3.5 shrink-0 opacity-60 transition-transform duration-200 group-hover:translate-x-0.5',
            arrowCls,
          )}
          aria-hidden
        />
      </div>
      <p className={cn('text-sm font-semibold leading-snug', titleCls)}>{title}</p>
      <p className={cn('mt-1 text-xs font-normal leading-relaxed', descCls)}>{description}</p>
    </Link>
  );
}

export default function ProcurementFaturaHubView() {
  return (
    <div className="pr-page space-y-5 pb-4 sm:space-y-6">
      <section className="relative overflow-hidden rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] px-5 py-5 shadow-[0_4px_24px_-8px_rgba(12,15,26,0.12)] sm:px-6 sm:py-6">
        <div
          className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[var(--pr-purple)]/10 blur-3xl"
          aria-hidden
        />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--pr-line)] bg-[var(--pr-paper)] px-2.5 py-0.5 text-xs font-semibold text-[var(--pr-ink-2)]">
              <FileText className="h-3 w-3 text-[var(--pr-blue)]" aria-hidden />
              Satın alma · Tedarikçi faturası
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-[var(--pr-ink)] sm:text-2xl">Özet</h1>
            <p className="text-sm leading-relaxed text-[var(--pr-ink-3)]">
              Tedarikçi alış faturaları, işlenmiş mal kabul kayıtları ile eşleştirilerek yürütülür. Mevcut belgeleri
              listeden inceleyebilir veya yeni fatura girişi sürecini başlatabilirsiniz.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            <Link
              href={PROCUREMENT_FATURA_YENI_HREF}
              className="pr-btn pr-btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 shadow-md shadow-[var(--pr-blue)]/25"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
              Yeni fatura
            </Link>
            <Link href={PROCUREMENT_FATURA_LISTE_HREF} className="pr-btn pr-btn-outline justify-center px-5 py-2.5">
              Belge listesi
            </Link>
          </div>
        </div>
      </section>

      <section aria-label="İşlemler">
        <h2 className="mb-2.5 text-xs font-semibold uppercase tracking-wide text-[var(--pr-ink-2)]">İşlemler</h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <QuickLinkCard
            href={PROCUREMENT_FATURA_LISTE_HREF}
            title="Belge listesi"
            description="Mal kabul ile ilişkili belgelerin görüntülenmesi ve fatura eşlemesine yönlendirme."
            icon={ListOrdered}
            variant="neutral"
          />
          <QuickLinkCard
            href={PROCUREMENT_FATURA_YENI_HREF}
            title="Yeni fatura"
            description="Tedarikçi faturası taslak girişi; mal kabul referansı zorunludur."
            icon={Plus}
            variant="primary"
          />
        </div>
      </section>
    </div>
  );
}
