'use client';

import { usePathname } from 'next/navigation';

export default function CariLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isFisList = pathname.replace(/\/$/, '').includes('/cari/fis-kayitlari');

  if (isFisList) {
    return <div className="min-h-0 w-full min-w-0 max-w-none">{children}</div>;
  }

  return <div className="mx-auto max-w-6xl space-y-6">{children}</div>;
}
