'use client';

import { Suspense } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { SalesWorkspaceBody, SalesWorkspaceShell } from '@/features/sales/SalesWorkspaceShell';
import { PackageDetailForm } from '@/features/sales/packages/components/PackageDetailForm';

function SalesPackageDetailInner() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = typeof params.id === 'string' ? params.id : '';
  const initialMode = searchParams.get('mode') === 'edit' ? 'edit' : 'view';

  if (!id) {
    return <div className="rounded-lg border border-border bg-card p-6 text-text-body">Geçersiz paket.</div>;
  }

  return <PackageDetailForm packageId={id} initialMode={initialMode} />;
}

export default function SalesPackageDetailPage() {
  return (
    <SalesWorkspaceShell>
      <SalesWorkspaceBody className="overflow-y-auto py-2 sm:py-3">
        <Suspense
          fallback={
            <div className="rounded-lg border border-border bg-card p-6 text-text-body">Yükleniyor…</div>
          }
        >
          <SalesPackageDetailInner />
        </Suspense>
      </SalesWorkspaceBody>
    </SalesWorkspaceShell>
  );
}
