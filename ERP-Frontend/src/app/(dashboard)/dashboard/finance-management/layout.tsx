'use client';

import { usePathname } from 'next/navigation';

/**
 * Finans yönetimi alt layout — HTML mock'a göre tam genişlik sayfalar dış padding'siz akar.
 * Hub sayfası (/finance-management) eski max-w-6xl centered görünümünü korur.
 */
export default function FinanceManagementLayout({ children }: { children: React.ReactNode }) {
  const path = (usePathname()?.replace(/\/$/, '') || '/').toLowerCase();
  const fullWidth =
    path === '/dashboard/finance-management' ||
    path === '/dashboard/finance-management/kasa' ||
    path === '/dashboard/finance-management/kasa/defter' ||
    path === '/dashboard/finance-management/kasa/tanimlar' ||
    path === '/dashboard/finance-management/kasa/fis-giris' ||
    path === '/dashboard/finance-management/banka' ||
    path === '/dashboard/finance-management/banka/defter' ||
    path === '/dashboard/finance-management/banka/tanimlar' ||
    path === '/dashboard/finance-management/banka/fis-giris' ||
    path === '/dashboard/finance-management/virman' ||
    path === '/dashboard/finance-management/nakit-akis' ||
    path === '/dashboard/finance-management/pos' ||
    path === '/dashboard/finance-management/pos/hareketler' ||
    path === '/dashboard/finance-management/pos/fis-giris' ||
    path === '/dashboard/finance-management/pos/tanimlar';

  if (fullWidth) {
    return <div className="flex min-h-0 w-full flex-1 flex-col">{children}</div>;
  }

  return <div className="mx-auto max-w-6xl space-y-6">{children}</div>;
}
