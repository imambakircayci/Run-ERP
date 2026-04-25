'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  ListOrdered,
  PackageCheck,
  Plus,
  ShoppingBag,
  Sparkles,
} from 'lucide-react';
import {
  PROCUREMENT_SIPARIS_LISTE_HREF,
  PROCUREMENT_SIPARIS_YENI_HREF,
  PROCUREMENT_TALEP_YENI_HREF,
} from '@/features/procurement/procurementUi';
import {
  getProcurementWorkspaceSummary,
  type ProcurementWorkspaceSummary,
} from '@/features/procurement/services/procurementApi';
import { cn } from '@/utils/cn';

function StatCard({
  icon: Icon,
  label,
  value,
  hint,
  accentClass,
  loading,
}: {
  icon: typeof ShoppingBag;
  label: string;
  value: string;
  hint: string;
  accentClass: string;
  loading: boolean;
}) {
  return (
    <div
      className={cn(
        'group relative overflow-hidden rounded-lg border border-[var(--pr-line)] bg-[var(--pr-white)] p-3.5 shadow-[var(--pr-shadow-sm)] transition-all duration-200',
        'hover:-translate-y-px hover:shadow-[var(--pr-shadow)]',
      )}
    >
      <div
        className={cn(
          'mb-2 flex h-9 w-9 items-center justify-center rounded-lg transition-transform duration-200 group-hover:scale-[1.02]',
          accentClass,
        )}
      >
        <Icon className="h-4 w-4" strokeWidth={2} aria-hidden />
      </div>
      <p className="text-xs font-semibold text-[var(--pr-ink-2)]">{label}</p>
      <p className="mt-0.5 text-xl font-semibold tracking-tight text-[var(--pr-ink)] tabular-nums sm:text-2xl">
        {loading ? <span className="text-[var(--pr-ink-4)]">…</span> : value}
      </p>
      <p className="mt-1 text-xs leading-snug text-[var(--pr-ink-3)]">{hint}</p>
    </div>
  );
}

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
      <p className={cn('mt-1 text-xs leading-relaxed font-normal', descCls)}>{description}</p>
    </Link>
  );
}

export default function ProcurementSiparisHubPage() {
  const [summary, setSummary] = useState<ProcurementWorkspaceSummary | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    void getProcurementWorkspaceSummary()
      .then(setSummary)
      .catch(() => setSummary(null))
      .finally(() => setLoading(false));
  }, []);

  const openPoStr = useMemo(() => {
    if (loading) return '…';
    if (summary == null) return '—';
    return String(summary.purchase_orders_open_pipeline);
  }, [loading, summary]);

  return (
    <div className="pr-page space-y-5 pb-4 sm:space-y-6">
      <section className="relative overflow-hidden rounded-xl border border-[var(--pr-line)] bg-[var(--pr-white)] px-5 py-5 shadow-[0_4px_24px_-8px_rgba(12,15,26,0.12)] sm:px-6 sm:py-6">
        <div
          className="pointer-events-none absolute -right-20 -top-24 h-64 w-64 rounded-full bg-[var(--pr-blue)]/10 blur-3xl"
          aria-hidden
        />
        <div className="relative flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-xl space-y-2">
            <div className="inline-flex items-center gap-2 rounded-full border border-[var(--pr-line)] bg-[var(--pr-paper)] px-2.5 py-0.5 text-xs font-semibold text-[var(--pr-ink-2)]">
              <ShoppingBag className="h-3 w-3 text-[var(--pr-blue)]" aria-hidden />
              Satın alma siparişi
            </div>
            <h1 className="text-xl font-semibold tracking-tight text-[var(--pr-ink)] sm:text-2xl">Özet</h1>
            <p className="text-sm leading-relaxed text-[var(--pr-ink-3)]">
              Onaylı talebe dayalı veya doğrudan tedarikçi seçerek sipariş oluşturabilirsiniz. Teslimatları mal kabul
              ekranından tamamlarsınız. Talep bağlantısı, iş kurallarınıza göre{' '}
              <span className="font-medium text-[var(--pr-ink-2)]">isteğe bağlı</span> bırakılabilir.
            </p>
          </div>
          <div className="flex shrink-0 flex-col gap-2 sm:flex-row sm:items-center">
            <Link
              href={PROCUREMENT_SIPARIS_YENI_HREF}
              className="pr-btn pr-btn-primary inline-flex items-center justify-center gap-2 px-5 py-2.5 shadow-md shadow-[var(--pr-blue)]/25"
            >
              <Plus className="h-4 w-4" strokeWidth={2.5} />
              Yeni sipariş oluştur
            </Link>
            <Link href={PROCUREMENT_SIPARIS_LISTE_HREF} className="pr-btn pr-btn-outline justify-center px-5 py-2.5">
              Sipariş listesi
            </Link>
          </div>
        </div>
      </section>

      <section aria-label="Özet göstergeleri">
        <div className="mb-2.5 flex flex-wrap items-end justify-between gap-2">
          <h2 className="text-xs font-semibold text-[var(--pr-ink-2)]">Özet göstergeleri</h2>
          <Link
            href={PROCUREMENT_TALEP_YENI_HREF}
            className="text-xs font-medium text-[var(--pr-blue)] underline-offset-2 hover:underline"
          >
            Onaylı talepten sipariş oluştur
          </Link>
        </div>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            icon={ShoppingBag}
            label="Açık ve kısmi siparişler"
            value={openPoStr}
            hint="Açık veya kısmen teslim edilmiş sipariş adedi."
            accentClass="bg-[var(--pr-blue-bg)] text-[var(--pr-blue)]"
            loading={loading}
          />
          <StatCard
            icon={CheckCircle2}
            label="Onaylı satın alma talebi"
            value={loading ? '…' : summary != null ? String(summary.purchase_requisitions_approved) : '—'}
            hint="Onaylanan talepler sipariş kaydı ile ilişkilendirilebilir."
            accentClass="bg-[var(--pr-green-bg)] text-[var(--pr-green)]"
            loading={loading}
          />
          <StatCard
            icon={ClipboardList}
            label="Onay sürecindeki talepler"
            value={loading ? '…' : summary != null ? String(summary.purchase_requisitions_submitted) : '—'}
            hint="Henüz siparişe aktarılmamış talepler."
            accentClass="bg-[var(--pr-amber-bg)] text-[var(--pr-amber)]"
            loading={loading}
          />
          <StatCard
            icon={PackageCheck}
            label="Tamamlanan mal kabul"
            value={loading ? '…' : summary != null ? String(summary.purchase_receipts_posted) : '—'}
            hint="Stoğa işlenmiş mal kabul belge sayısı."
            accentClass="bg-[var(--pr-teal-bg)] text-[var(--pr-teal)]"
            loading={loading}
          />
        </div>
      </section>

      <section aria-label="İşlemler">
        <div className="mb-2.5 flex items-center gap-1.5">
          <Sparkles className="h-3.5 w-3.5 text-[var(--pr-blue)]" aria-hidden />
          <h2 className="text-xs font-semibold text-[var(--pr-ink-2)]">İşlemler</h2>
        </div>
        <div className="grid gap-3 md:grid-cols-2">
          <QuickLinkCard
            href={PROCUREMENT_SIPARIS_LISTE_HREF}
            title="Sipariş listesi"
            description="Tüm siparişleri görüntüleyin; talep ve mal kabul bağlantılarını buradan izleyin."
            icon={ListOrdered}
            variant="neutral"
          />
          <QuickLinkCard
            href={PROCUREMENT_SIPARIS_YENI_HREF}
            title="Yeni sipariş oluştur"
            description="Tedarikçi ve kalemler; isteğe bağlı onaylı talep seçimi."
            icon={Plus}
            variant="primary"
          />
        </div>
      </section>
    </div>
  );
}
