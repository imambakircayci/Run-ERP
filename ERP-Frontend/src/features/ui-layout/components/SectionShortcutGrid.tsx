'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, LayoutGrid, Loader2 } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { patchMyUiLayout } from '@/features/auth/services/userApi';
import { useAuthStore } from '@/features/auth/store/authStore';
import { applyPinnedOrder, getPinnedIdsForSection } from '@/features/ui-layout/applyPinnedOrder';
import SectionShortcutEditorModal from '@/features/ui-layout/components/SectionShortcutEditorModal';
import type { SectionShortcutCandidate } from '@/features/ui-layout/shortcutCandidates';
import { cn } from '@/utils/cn';

type SectionShortcutGridProps = {
  sectionKey: string;
  heading?: string;
  description?: string;
  candidates: SectionShortcutCandidate[];
  className?: string;
};

export default function SectionShortcutGrid({
  sectionKey,
  heading = 'Uygulama kısayolları',
  description = 'Menüdeki uygulamalara hızlı erişim. Düzenlemek için tıklayın.',
  candidates,
  className,
}: SectionShortcutGridProps) {
  const user = useAuthStore((s) => s.user);
  const setUser = useAuthStore((s) => s.setUser);
  const catalogLoaded = useAuthorizationStore((s) => s.loaded);
  const catalogLoading = useAuthorizationStore((s) => s.loading);
  const catalogError = useAuthorizationStore((s) => s.error);
  const loadCatalog = useAuthorizationStore((s) => s.loadCatalog);
  const [editorOpen, setEditorOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  /**
   * Hata sonrası `loaded` false kaldığı için `!catalogLoaded` tek başına sürekli "yükleniyor" yapıyordu.
   * Yalnız gerçekten beklerken veya henüz denenmemiş ilk yüklemede pending sayılır.
   */
  const catalogPending =
    catalogLoading || (!catalogLoaded && !catalogError);

  useEffect(() => {
    if (catalogLoaded || catalogLoading || catalogError) return;
    void loadCatalog().catch(() => undefined);
  }, [catalogLoaded, catalogLoading, catalogError, loadCatalog]);

  const pinnedIds = useMemo(
    () => getPinnedIdsForSection(user?.ui_layout ?? null, sectionKey),
    [user?.ui_layout, sectionKey],
  );

  const ordered = useMemo(
    () => applyPinnedOrder(candidates, pinnedIds),
    [candidates, pinnedIds],
  );

  const persist = useCallback(
    async (nextPinned: string[]) => {
      setSaving(true);
      try {
        const updated = await patchMyUiLayout({
          sections: { [sectionKey]: { pinned_route_ids: nextPinned } },
        });
        setUser(updated);
      } finally {
        setSaving(false);
      }
    },
    [sectionKey, setUser],
  );

  const handleSave = useCallback(
    async (ids: string[]) => {
      await persist(ids);
      setEditorOpen(false);
    },
    [persist],
  );

  const handleReset = useCallback(async () => {
    await persist([]);
    setEditorOpen(false);
  }, [persist]);

  const canEdit = candidates.length > 0 && !catalogPending;

  return (
    <>
      <Card
        className={cn(
          'rounded-[1.6rem] ring-1 ring-slate-200/80 dark:ring-slate-700/50',
          className,
        )}
        data-widget-shortcuts
      >
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h2 className="text-lg font-semibold text-text-heading">{heading}</h2>
            <p className="mt-1 text-sm text-text-body">{description}</p>
          </div>
          <Button
            type="button"
            variant="secondary"
            className="shrink-0 gap-2"
            disabled={!canEdit || saving}
            title={
              !canEdit && catalogPending
                ? 'Önce yetki kataloğu yüklenmeli'
                : !canEdit
                  ? 'Bu bölüm için menüde görünen uygulama yok'
                  : undefined
            }
            onClick={() => setEditorOpen(true)}
          >
            {catalogPending ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <LayoutGrid className="h-4 w-4" aria-hidden />
            )}
            Widget / kısayolları düzenle
          </Button>
        </div>

        {catalogError ? (
          <div className="rounded-[1.3rem] border border-dashed border-amber-200 bg-amber-50/80 px-4 py-3 text-sm text-text-body">
            <p>Yetki kataloğu yüklenemedi; widget listesi çıkmaz.</p>
            <span className="mt-1 block text-xs text-text-muted">{catalogError}</span>
            <Button
              type="button"
              variant="secondary"
              className="mt-3"
              disabled={catalogLoading}
              onClick={() => void loadCatalog(true).catch(() => undefined)}
            >
              {catalogLoading ? (
                <>
                  <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden />
                  Yeniden deneniyor…
                </>
              ) : (
                'Kataloğu tekrar yükle'
              )}
            </Button>
          </div>
        ) : null}

        {catalogPending ? (
          <div className="flex items-center gap-3 rounded-[1.3rem] border border-dashed border-border bg-slate-50/80 px-4 py-6 text-sm text-text-body">
            <Loader2 className="h-5 w-5 shrink-0 animate-spin text-primary" aria-hidden />
            Yetki kataloğu yükleniyor; kısayollar birkaç saniye içinde görünür.
          </div>
        ) : candidates.length === 0 ? (
          <div className="rounded-[1.3rem] border border-dashed border-border bg-slate-50/80 px-4 py-4 text-sm text-text-body">
            Bu bölüm için katalogda görüntülenecek uygulama yok (lisans veya kullanıcı yetkileri). Sol menüden
            erişebileceğiniz modüller burada listelenir.
          </div>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {ordered.map((c) => (
              <Link
                key={c.id}
                href={c.href}
                className="group flex items-center justify-between rounded-[1.3rem] border border-border bg-white px-4 py-4 transition hover:border-primary/20 hover:bg-primary-soft/20"
              >
                <div className="min-w-0 flex-1">
                  {c.groupLabel ? (
                    <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
                      {c.groupLabel}
                    </p>
                  ) : null}
                  <div className="flex items-center gap-2">
                    <c.Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                    <p className="font-semibold text-text-heading">{c.label}</p>
                  </div>
                  {c.description ? (
                    <p className="mt-1 text-sm text-text-body line-clamp-2">{c.description}</p>
                  ) : null}
                </div>
                <ArrowRight className="h-4 w-4 shrink-0 text-primary" aria-hidden />
              </Link>
            ))}
          </div>
        )}
      </Card>

      <SectionShortcutEditorModal
        open={editorOpen}
        title="Kısayolları düzenle"
        candidates={candidates}
        initialPinnedIds={pinnedIds}
        saving={saving}
        onClose={() => setEditorOpen(false)}
        onSave={(ids) => void handleSave(ids)}
        onReset={() => void handleReset()}
      />
    </>
  );
}
