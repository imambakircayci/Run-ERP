import type { CSSProperties, ReactNode } from 'react';

/* Müşteri (satınalma) ekranlarıyla aynı görsel dil — admin paneli için ortak parçalar. */
export const C = {
  primary: '#0066cc',
  primarySoft: '#e8f4ff',
  primaryStrong: '#002d62',
  primaryGlow: '#00a8e8',
  ink: '#0a1628',
  ink2: '#334155',
  ink3: '#64748b',
  ink4: '#94a3b8',
  success: '#16a34a',
  warning: '#d97706',
  error: '#dc2626',
  successSoft: '#dcfce7',
  warningSoft: '#fef3c7',
  dangerSoft: '#fee2e2',
  neutralSoft: '#f1f5f9',
  borderSoft: 'rgba(15,45,98,0.08)',
};

export const ADMIN_SURFACE: CSSProperties = {
  background: 'linear-gradient(180deg, rgba(255,255,255,0.98), rgba(245,247,250,0.96))',
  border: `1px solid ${C.borderSoft}`,
  boxShadow: '0 18px 45px rgba(8,31,72,0.08)',
};

export const adminTh: CSSProperties = {
  padding: '10px 14px',
  fontSize: 10.5,
  fontWeight: 600,
  color: C.ink3,
  textAlign: 'left',
  textTransform: 'uppercase',
  letterSpacing: '.07em',
  borderBottom: `1px solid ${C.borderSoft}`,
  background: 'rgba(248,251,255,.6)',
  whiteSpace: 'nowrap',
};

export const adminTd: CSSProperties = {
  padding: '12px 14px',
  borderBottom: `1px solid ${C.borderSoft}`,
  verticalAlign: 'middle',
};

/** Gradient kurumsal hero — satınalma ekranlarıyla birebir aynı banner. */
export function AdminHero({
  eyebrow,
  title,
  description,
  trailing,
}: {
  eyebrow: string;
  title: string;
  description: string;
  trailing?: ReactNode;
}) {
  return (
    <section
      className="relative overflow-hidden rounded-[18px] px-4 py-4 text-white shadow-[var(--shadow-card)] sm:px-6 sm:py-5"
      style={{
        background:
          'radial-gradient(circle at top right, rgba(0,168,232,0.26), transparent 32%), linear-gradient(135deg, rgba(0,45,98,0.98), rgba(0,102,204,0.92))',
      }}
    >
      <div
        className="pointer-events-none absolute -bottom-16 -right-16 h-48 w-48 rounded-full"
        style={{ background: 'rgba(255,255,255,0.08)' }}
        aria-hidden
      />
      <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="min-w-0 max-w-2xl">
          <div className="text-[11px] font-semibold uppercase tracking-[0.15em] text-white/70">{eyebrow}</div>
          <h1 className="mt-2 text-2xl font-semibold leading-tight tracking-tight text-white">{title}</h1>
          <p className="mt-2 max-w-2xl text-[13.5px] leading-relaxed text-white/85">{description}</p>
        </div>
        {trailing ? <div className="flex shrink-0 flex-wrap items-center gap-2">{trailing}</div> : null}
      </div>
    </section>
  );
}

/** Hero içindeki ikincil (cam) buton. */
export function AdminHeroButton({
  children,
  onClick,
  disabled,
}: {
  children: ReactNode;
  onClick?: () => void;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled}
      className="inline-flex items-center justify-center gap-1.5 rounded-[10px] border border-white/20 bg-white/[0.14] px-3.5 py-2.5 text-xs font-semibold text-white transition hover:bg-white/[0.22] disabled:opacity-60 sm:text-[13px]"
    >
      {children}
    </button>
  );
}

const KPI_TONES = {
  info: { fg: C.primary, bg: C.primarySoft, val: C.primaryStrong },
  danger: { fg: C.error, bg: C.dangerSoft, val: '#b91c1c' },
  warning: { fg: C.warning, bg: C.warningSoft, val: '#a16207' },
  success: { fg: C.success, bg: C.successSoft, val: '#15803d' },
} as const;

export function AdminKpiCard({
  tone,
  icon,
  label,
  value,
  sub,
}: {
  tone: keyof typeof KPI_TONES;
  icon: ReactNode;
  label: string;
  value: ReactNode;
  sub: string;
}) {
  const map = KPI_TONES[tone];
  return (
    <div className="flex items-start gap-3 rounded-[14px] px-3.5 py-3" style={ADMIN_SURFACE}>
      <div
        className="grid h-9 w-9 shrink-0 place-items-center rounded-[10px]"
        style={{ background: map.bg, color: map.fg }}
      >
        {icon}
      </div>
      <div className="min-w-0">
        <div className="text-[10.5px] font-semibold uppercase tracking-wide" style={{ color: C.ink3 }}>
          {label}
        </div>
        <div className="mt-0.5 font-mono text-[20px] font-semibold leading-none" style={{ color: map.val }}>
          {value}
        </div>
        <div className="mt-1 truncate text-[11px]" style={{ color: C.ink4 }}>
          {sub}
        </div>
      </div>
    </div>
  );
}

/** Baş harf rozet avatarı. */
export function AdminAvatar({ name, size = 34 }: { name: string; size?: number }) {
  const letters = (name || '')
    .split(' ')
    .slice(0, 2)
    .map((w) => w[0])
    .join('')
    .toUpperCase();
  return (
    <div
      className="grid shrink-0 place-items-center font-bold text-white"
      style={{
        width: size,
        height: size,
        borderRadius: 10,
        background: `linear-gradient(135deg, ${C.primary}, ${C.primaryGlow})`,
        fontSize: Math.round(size * 0.38),
        boxShadow: '0 6px 14px rgba(0,102,204,.25)',
      }}
    >
      {letters || '—'}
    </div>
  );
}

/** Aktif / pasif vb. durum etiketi. */
export function AdminStatusPill({ tone, children }: { tone: 'success' | 'danger' | 'neutral'; children: ReactNode }) {
  const map = {
    success: { bg: C.successSoft, fg: '#15803d' },
    danger: { bg: C.dangerSoft, fg: '#b91c1c' },
    neutral: { bg: C.neutralSoft, fg: C.ink3 },
  }[tone];
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-[3px] text-[11px] font-semibold"
      style={{ background: map.bg, color: map.fg, whiteSpace: 'nowrap' }}
    >
      <span style={{ width: 6, height: 6, borderRadius: 999, background: map.fg }} />
      {children}
    </span>
  );
}
