'use client';

import { usePathname } from 'next/navigation';

export default function FinanceManagementLayout({ children }: { children: React.ReactNode }) {
  const path = (usePathname()?.replace(/\/$/, '') || '/').toLowerCase();
  const isKasaListe = path === '/dashboard/finance-management/kasa';
  const isKasaDefter = path === '/dashboard/finance-management/kasa/defter';
  const isKasaTanimlar = path === '/dashboard/finance-management/kasa/tanimlar';

  const isBankaListe = path === '/dashboard/finance-management/banka';
  const isBankaDefter = path === '/dashboard/finance-management/banka/defter';
  const isBankaTanimlar = path === '/dashboard/finance-management/banka/tanimlar';

  if (isKasaListe || isKasaDefter || isKasaTanimlar || isBankaListe || isBankaDefter || isBankaTanimlar) {
    return <div className="flex min-h-0 w-full flex-1 flex-col">{children}</div>;
  }

  return <div className="mx-auto max-w-6xl space-y-6">{children}</div>;
}
