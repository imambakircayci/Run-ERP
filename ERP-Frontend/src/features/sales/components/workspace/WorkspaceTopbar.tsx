import type { ReactNode } from 'react';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/utils/cn';

type WorkspaceTopbarProps = {
  title: string;
  subtitle?: string;
  /** Başlığın üstünde mono/uppercase kod şeridi (örn. "SATIŞ TEKLİFİ") */
  eyebrow?: ReactNode;
  backHref?: string;
  backLabel?: string;
  /** Başlık satırının yanında gösterilen durum pill'leri */
  statusPills?: ReactNode;
  /** Başlığın altında ek rozet/etiket satırı */
  badges?: ReactNode;
  /** Sağ üst: Yenile, e-Fatura vb. — öncelikli */
  utilityActions?: ReactNode;
  /** @deprecated `utilityActions` kullanın */
  actions?: ReactNode;
  /** Alt satır: Teklif → Sipariş → … akış şeridi */
  flowLinks?: ReactNode;
  className?: string;
};

export function WorkspaceTopbar({
  title,
  subtitle,
  eyebrow,
  backHref,
  backLabel = 'Listeye dön',
  statusPills,
  badges,
  utilityActions,
  actions,
  flowLinks,
  className,
}: WorkspaceTopbarProps) {
  const rightSlot = utilityActions ?? actions;

  return (
    <div
      className={cn(
        'sticky top-0 z-20 overflow-hidden rounded-[var(--radius-lg)] border border-border-soft shadow-sm backdrop-blur-md',
        className,
      )}
      style={{
        background:
          'linear-gradient(180deg, rgba(232,244,255,0.55), rgba(255,255,255,0.98) 60%)',
      }}
    >
      {/* Üst aksan şeridi */}
      <div
        aria-hidden
        className="h-[3px] w-full"
        style={{
          background:
            'linear-gradient(90deg, var(--primary-strong) 0%, var(--primary) 45%, var(--primary-glow) 100%)',
        }}
      />

      <div className="flex flex-wrap items-start gap-4 px-4 pb-3.5 pt-3">
        <div className="min-w-0 flex-1">
          {/* Eyebrow satırı: geri chip + kod */}
          {(backHref || eyebrow) && (
            <div className="mb-1.5 flex items-center gap-2.5">
              {backHref ? (
                <Link
                  href={backHref}
                  className="inline-flex items-center gap-1 rounded-md border border-primary/15 bg-primary/[0.07] py-1 pl-1.5 pr-2.5 text-[10.5px] font-semibold tracking-[0.01em] text-primary transition hover:bg-primary/10"
                >
                  <ChevronLeft className="h-3 w-3" />
                  {backLabel}
                </Link>
              ) : null}
              {eyebrow ? (
                <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-primary-strong">
                  <span
                    aria-hidden
                    className="h-1 w-1 rounded-full"
                    style={{ background: 'var(--primary-glow)' }}
                  />
                  {eyebrow}
                </span>
              ) : null}
            </div>
          )}

          {/* Başlık satırı */}
          <div className="flex flex-wrap items-center gap-3">
            <h1 className="m-0 text-[21px] font-bold leading-tight tracking-[-0.015em] text-text-heading">
              {title}
            </h1>
            {statusPills ? (
              <div className="flex flex-wrap items-center gap-1.5">{statusPills}</div>
            ) : null}
          </div>

          {subtitle ? (
            <p className="mt-1 max-w-[720px] text-xs text-text-muted">{subtitle}</p>
          ) : null}
          {badges ? <div className="mt-2.5 flex flex-wrap items-center gap-2">{badges}</div> : null}
        </div>

        {rightSlot ? (
          <div className="flex flex-wrap items-center justify-end gap-1.5 pt-0.5">{rightSlot}</div>
        ) : null}
      </div>

      {/* Belge akışı şeridi */}
      {flowLinks ? (
        <div
          className="flex items-center gap-2.5 border-t border-[rgba(15,45,98,0.07)] px-4 py-2.5"
          style={{
            background:
              'linear-gradient(90deg, rgba(232,244,255,0.4), rgba(245,247,250,0.7))',
          }}
        >
          <span className="shrink-0 font-mono text-[9.5px] font-bold uppercase tracking-[0.10em] text-text-muted">
            Belge akışı
          </span>
          <span aria-hidden className="h-3 w-px shrink-0 bg-border-soft" />
          <div className="min-w-0 flex-1">{flowLinks}</div>
        </div>
      ) : null}
    </div>
  );
}
