import Link from 'next/link';
import { Layers, Package } from 'lucide-react';
import { MaterialsWorkspaceBody, MaterialsWorkspaceShell } from '@/features/materials/MaterialsWorkspaceShell';

export default function PaketVeReceteHubPage() {
  return (
    <MaterialsWorkspaceShell>
      <MaterialsWorkspaceBody className="overflow-y-auto py-3 sm:py-4">
        <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight text-text-heading">Reçete ve Paket</h1>
        <p className="mt-1 text-sm text-text-muted">
          Reçete (BOM) ve paket listelerine kısayol; ayrıca menüden &quot;Paket oluştur&quot; ve
          &quot;Reçete Oluştur&quot; adımlarını kullanabilirsiniz.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-2">
        <Link
          href="/dashboard/bom/liste"
          className="flex items-start gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm transition-colors hover:border-primary/30 hover:bg-primary-soft/20"
        >
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-primary text-white">
            <Layers className="h-6 w-6" aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-text-heading">Reçeteler (BOM listesi)</p>
            <p className="mt-1 text-sm text-text-muted">Kayıtlı ürün ağaçlarını listele ve aç.</p>
            <p className="mt-2 text-sm font-medium text-primary">Aç →</p>
          </div>
        </Link>

        <Link
          href="/dashboard/materials/paketler"
          className="flex items-start gap-4 rounded-2xl border border-border bg-card p-5 shadow-sm transition-colors hover:border-primary/30 hover:bg-primary-soft/20"
        >
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-slate-800 text-white">
            <Package className="h-6 w-6" aria-hidden />
          </div>
          <div className="min-w-0">
            <p className="font-semibold text-text-heading">Paket / set malzemeler</p>
            <p className="mt-1 text-sm text-text-muted">Dinamik ve statik paket malzemeleri yönetin.</p>
            <p className="mt-2 text-sm font-medium text-primary">Aç →</p>
          </div>
        </Link>
      </div>
        </div>
      </MaterialsWorkspaceBody>
    </MaterialsWorkspaceShell>
  );
}
