import type { CSSProperties } from 'react';

/**
 * Satış modülü yüzey renkleri — proje mavi paleti (`globals.css` --primary ailesi) ile hizalı.
 * Semantik aksanlar (--green, --amber, …) aynı kaldı.
 */
export const SALES_WORKSPACE_CSS_VARS = {
  ['--brand' as string]: '#0066cc',
  ['--brand-dk' as string]: '#002d62',
  ['--brand-lt' as string]: '#e8f4ff',
  ['--brand-mid' as string]: '#a8cce9',
  ['--brand-glow' as string]: '#00a8e8',
  ['--brand-text' as string]: '#002d62',
  ['--green' as string]: '#16a34a',
  ['--green-lt' as string]: '#dcfce7',
  ['--green-bd' as string]: '#86efac',
  ['--amber' as string]: '#d97706',
  ['--amber-lt' as string]: '#fef3c7',
  ['--red' as string]: '#dc2626',
  ['--red-lt' as string]: '#fee2e2',
  ['--blue' as string]: '#1d4ed8',
  ['--blue-lt' as string]: '#eff6ff',
  ['--teal' as string]: '#0d9488',
  ['--teal-lt' as string]: '#f0fdfa',
  ['--teal-bd' as string]: '#99f6e4',
  ['--gray' as string]: '#64748b',
  ['--bg' as string]: '#f3f4f8',
  ['--card' as string]: '#ffffff',
  ['--border' as string]: '#e4e8f0',
  ['--border-lt' as string]: '#f1f5f9',
  ['--text' as string]: '#111827',
  ['--text-sm' as string]: '#374151',
  ['--text-xs' as string]: '#6b7280',
  ['--text-xxs' as string]: '#94a3b8',
} as const satisfies CSSProperties;

/** Hub kökü: `--brand*` mavi, `globals.css` `--primary` ile aynı aile. */
export function salesHubSurfaceStyle(): CSSProperties {
  return {
    ...SALES_WORKSPACE_CSS_VARS,
    ['--text-heading' as string]: '#111827',
    ['--text-body' as string]: '#374151',
    ['--text-muted' as string]: '#6b7280',
  };
}
