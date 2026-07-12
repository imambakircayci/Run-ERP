'use client';

import { SalesOrderListScreen } from '@/features/sales/components/SalesOrderListScreen';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';

export default function SiparisListesiPage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto px-0 py-2 sm:py-3">
        <SalesOrderListScreen />
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
