'use client';

import { TeklifSiparisHubScreen } from '@/features/sales/components/TeklifSiparisHubScreen';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';

export default function SalesHubPage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto px-0 py-2 sm:py-3">
        <TeklifSiparisHubScreen />
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
