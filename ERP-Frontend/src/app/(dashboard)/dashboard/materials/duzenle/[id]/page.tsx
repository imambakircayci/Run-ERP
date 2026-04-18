'use client';

import { Suspense, useCallback, useEffect, useState } from 'react';
import { useParams, useSearchParams } from 'next/navigation';
import { MATERIAL_VIEW } from '@/features/authorization/permissionRegistry';
import { usePermissions } from '@/features/authorization/usePermissions';
import MaterialForm, { type MaterialFormTabId } from '@/features/materials/MaterialForm';
import { getMaterial } from '@/features/materials/services/materialApi';
import type { MaterialResponse } from '@/types';

function DuzenleMalzemeInner() {
  const params = useParams();
  const searchParams = useSearchParams();
  const id = typeof params.id === 'string' ? params.id : '';
  const viewOnly = searchParams.get('view') === 'true';
  const tabParam = searchParams.get('tab');
  const initialTab: MaterialFormTabId | undefined =
    tabParam === 'bom' ||
    tabParam === 'general' ||
    tabParam === 'stock' ||
    tabParam === 'tax' ||
    tabParam === 'suppliers' ||
    tabParam === 'accounting' ||
    tabParam === 'migration' ||
    tabParam === 'movements'
      ? (tabParam as MaterialFormTabId)
      : tabParam === 'units'
        ? 'general'
        : undefined;

  const { hasAllPermissions } = usePermissions();
  const canView = hasAllPermissions([MATERIAL_VIEW]);
  const [material, setMaterial] = useState<MaterialResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    if (!id) return;
    setLoading(true);
    setError('');
    try {
      const m = await getMaterial(id);
      setMaterial(m);
    } catch {
      setMaterial(null);
      setError('Malzeme yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    if (canView && id) void load();
  }, [canView, id, load]);

  if (!canView) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">
        Bu sayfayı görüntülemek için yetkiniz yok.
      </div>
    );
  }

  if (!id) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">Geçersiz malzeme.</div>
    );
  }

  if (loading) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-text-body">Yükleniyor…</div>
    );
  }

  if (error || !material) {
    return (
      <div className="rounded-lg border border-border bg-card p-6 text-error">{error || 'Kayıt bulunamadı.'}</div>
    );
  }

  return (
    <MaterialForm
      mode="edit"
      materialId={id}
      initialMaterial={material}
      readOnly={viewOnly}
      initialTab={initialTab}
      onSaved={() => void load()}
    />
  );
}

export default function DuzenleMalzemePage() {
  return (
    <Suspense
      fallback={
        <div className="rounded-lg border border-border bg-card p-6 text-text-body">Yükleniyor…</div>
      }
    >
      <DuzenleMalzemeInner />
    </Suspense>
  );
}
