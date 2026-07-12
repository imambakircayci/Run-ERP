'use client';

import { SalesDeliveryListScreen } from '@/features/sales/components/SalesDeliveryListScreen';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';

export default function TeslimatListesiPage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto px-0 py-2 sm:py-3">
        <SalesDeliveryListScreen />
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
