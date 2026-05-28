'use client';

import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { PackageList } from '@/features/sales/packages/components/PackageList';

export default function SalesPackagesPage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto py-2 sm:py-3">
        <PackageList />
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
