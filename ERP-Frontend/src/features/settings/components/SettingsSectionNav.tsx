'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { cn } from '@/utils/cn';

const TABS = [
  { href: '/dashboard/settings', label: 'Genel', exact: true as const },
  { href: '/dashboard/settings/kullanicilar', label: 'Kullanıcılar', exact: false as const },
  { href: '/dashboard/settings/satis-paket', label: 'Satış paket', exact: false as const },
  { href: '/dashboard/security', label: 'Güvenlik', exact: false as const },
] as const;

function tabActive(pathname: string, href: string, exact: boolean): boolean {
  if (exact) return pathname === href;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export default function SettingsSectionNav({ className }: { className?: string }) {
  const pathname = usePathname() ?? '';

  return (
    <nav
      className={cn(
        'flex flex-wrap gap-1 rounded-2xl border border-border/80 bg-white/80 p-1 shadow-sm backdrop-blur-sm',
        className,
      )}
      aria-label="Ayarlar bölümleri"
    >
      {TABS.map(({ href, label, exact }) => {
        const active = tabActive(pathname, href, exact);
        return (
          <Link
            key={href}
            href={href}
            className={cn(
              'rounded-xl px-3 py-2 text-sm font-medium transition-colors',
              active
                ? 'bg-primary-soft text-primary shadow-sm'
                : 'text-text-body hover:bg-slate-50 hover:text-primary',
            )}
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
