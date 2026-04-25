'use client';

import { TeklifSiparisHubScreen } from '@/features/sales/components/TeklifSiparisHubScreen';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';

export default function TeklifListesiPage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
        <TeklifSiparisHubScreen />
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
