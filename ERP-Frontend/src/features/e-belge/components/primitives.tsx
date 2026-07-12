import type { PillVariant, PipelineStep, StatusPill } from '../types';

export function Pill({
  variant,
  children,
  dot = false,
  className,
}: {
  variant: PillVariant | 'despatch' | 'ghost';
  children: React.ReactNode;
  dot?: boolean;
  className?: string;
}) {
  return (
    <span className={['pill', variant === 'ghost' ? 'badge-ghost' : variant, className].filter(Boolean).join(' ')}>
      {dot ? <span className="dot" /> : null}
      {children}
    </span>
  );
}

export function StatusBadge({ status }: { status: StatusPill | null }) {
  if (!status) {
    return <span className="pill default">—</span>;
  }
  return (
    <Pill variant={status.variant} dot>
      {status.label}
    </Pill>
  );
}

export function Pipeline({
  steps,
  label,
  error = false,
}: {
  steps: PipelineStep[];
  label: string;
  error?: boolean;
}) {
  return (
    <div className="pipeline">
      {steps.map((s, i) => (
        <span key={i} className={['step', s].filter(Boolean).join(' ')} />
      ))}
      <span className={['lbl', error ? 'err' : ''].filter(Boolean).join(' ')}>{label}</span>
    </div>
  );
}
