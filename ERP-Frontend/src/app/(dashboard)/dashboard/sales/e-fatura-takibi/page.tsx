'use client';

import { SalesEInvoiceTrackingScreen } from '@/features/sales/components/SalesEInvoiceTrackingScreen';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';

export default function EFaturaTakibiPage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto px-0 py-2 sm:py-3">
        <SalesEInvoiceTrackingScreen />
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
