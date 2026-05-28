'use client';

import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { PackageDetailForm } from '@/features/sales/packages/components/PackageDetailForm';

export default function NewSalesPackagePage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto py-2 sm:py-3">
        <PackageDetailForm packageId={null} initialMode="new" />
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
