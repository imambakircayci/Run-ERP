'use client';

import { SalesInvoiceListScreen } from '@/features/sales/components/SalesInvoiceListScreen';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';

export default function FaturaListesiPage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto px-0 py-2 sm:py-3">
        <SalesInvoiceListScreen />
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
