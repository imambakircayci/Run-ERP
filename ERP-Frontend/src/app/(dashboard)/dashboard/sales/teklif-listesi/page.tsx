'use client';

import { SalesQuoteListScreen } from '@/features/sales/components/SalesQuoteListScreen';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';

export default function TeklifListesiPage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto px-0 py-2 sm:py-3">
        <SalesQuoteListScreen />
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
