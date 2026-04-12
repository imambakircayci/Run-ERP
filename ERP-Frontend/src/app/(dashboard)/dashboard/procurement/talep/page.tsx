'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import Card from '@/components/ui/Card';
import { PROCUREMENT_REQUEST_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';

export default function ProcurementTalepPage() {
  const { hasAllPermissions } = usePermissions();
  const can = hasAllPermissions([PROCUREMENT_REQUEST_VIEW]);

  if (!can) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfa için satınalma talebi yetkisi gerekir.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        <Link
          href="/dashboard/procurement"
          className="flex h-9 w-9 items-center justify-center rounded-lg border border-border text-text-body hover:bg-primary-soft hover:text-primary transition-colors"
          aria-label="Geri"
        >
          <ArrowLeft className="h-4 w-4" />
        </Link>
        <h1 className="text-2xl font-bold text-text-heading">Satınalma talebi</h1>
      </div>
      <Card className="rounded-2xl border-slate-200/90 p-6 text-sm text-text-body leading-relaxed">
        Bu modül henüz geliştirilmedi. Talep oluşturma, onay ve SAS’ye dönüşüm akışı eklenecektir.
      </Card>
    </div>
  );
}
