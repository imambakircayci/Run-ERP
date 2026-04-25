'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, LayoutGrid, Loader2, Sparkles } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { patchMyUiLayout } from '@/features/auth/services/userApi';
import { useAuthStore } from '@/features/auth/store/authStore';
import { applyPinnedOrder, getPinnedIdsForSection } from '@/features/ui-layout/applyPinnedOrder';
import SectionShortcutEditorModal from '@/features/ui-layout/components/SectionShortcutEditorModal';
import type { SectionShortcutCandidate } from '@/features/ui-layout/shortcutCandidates';
import { cn } from '@/utils/cn';

const SHOWCASE_ACCENTS = [
  {
    tile: 'hover:border-sky-300/55 hover:shadow-sky-900/[0.06] hover:ring-sky-200/40',
    icon: 'from-sky-500/20 via-sky-400/10 to-cyan-500/5 text-sky-600 ring-sky-300/35',
  },
  {
    tile: 'hover:border-indigo-300/50 hover:shadow-indigo-900/[0.05] hover:ring-indigo-200/40',
    icon: 'from-indigo-500/18 via-violet-500/10 to-sky-500/5 text-indigo-600 ring-indigo-300/35',
  },
  {
    tile: 'hover:border-emerald-300/50 hover:shadow-emerald-900/[0.05] hover:ring-emerald-200/40',
    icon: 'from-emerald-500/18 via-teal-500/10 to-cyan-500/5 text-emerald-600 ring-emerald-300/35',
  },
  {
    tile: 'hover:border-amber-300/55 hover:shadow-amber-900/[0.06] hover:ring-amber-200/45',
    icon: 'from-amber-500/20 via-orange-500/10 to-amber-500/5 text-amber-700 ring-amber-300/40',
  },
] as const;

type SectionShortcutGridProps = {
  sectionKey: string;
  heading?: string;
  description?: string;
  candidates: SectionShortcutCandidate[];
  className?: string;
  /** Satınalma hub gibi ekranlarda daha belirgin kart ve ızgara stili */
  variant?: 'default' | 'showcase';
};

export default function SectionShortcutGrid({
  sectionKey,
  heading = 'Uygulama kısayolları',
  description = 'Menüdeki uygulamalara hızlı erişim. Düzenlemek için tıklayın.',
  candidates,
  className,
  variant = 'default',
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

  const isShowcase = variant === 'showcase';

  return (
    <>
      <Card
        className={cn(
          isShowcase
            ? 'rounded-xl border-slate-200/70 bg-gradient-to-b from-white via-white to-sky-50/25 p-0 shadow-[0_8px_28px_-18px_rgba(15,23,42,0.2)] ring-1 ring-slate-900/[0.06] dark:ring-slate-700/50'
            : 'rounded-[1.6rem] ring-1 ring-slate-200/80 dark:ring-slate-700/50',
          className,
        )}
        noPadding={isShowcase}
        data-widget-shortcuts
      >
        <div
          className={cn(
            isShowcase ? 'p-3 sm:p-4' : undefined,
            !isShowcase && 'contents',
          )}
        >
        {isShowcase ? (
          <div className="relative mb-4 overflow-hidden rounded-xl border border-slate-200/60 bg-gradient-to-r from-slate-50/95 via-white to-sky-50/35 px-3 py-3.5 shadow-sm ring-1 ring-slate-100/90 sm:px-4 sm:py-3.5">
            <div
              className="pointer-events-none absolute -right-8 -top-10 h-24 w-36 rounded-full bg-sky-400/15 blur-2xl"
              aria-hidden
            />
            <div className="relative flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-start gap-2.5">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-sky-500/20 to-indigo-500/10 text-sky-600 shadow-sm ring-1 ring-sky-200/50">
                  <LayoutGrid className="h-5 w-5" strokeWidth={1.75} aria-hidden />
                </div>
                <div className="min-w-0">
                  <p className="inline-flex items-center gap-1 text-[10px] font-semibold uppercase tracking-[0.12em] text-sky-800/90">
                    <Sparkles className="h-3 w-3 text-amber-500" aria-hidden />
                    Süreç uygulamaları
                  </p>
                  <h2 className="mt-0.5 text-lg font-semibold tracking-tight text-slate-900">{heading}</h2>
                  <p className="mt-0.5 text-sm leading-relaxed text-slate-600">{description}</p>
                </div>
              </div>
              <Button
                type="button"
                variant="secondary"
                className="shrink-0 gap-1.5 rounded-lg border-slate-200/90 bg-white/90 px-3.5 py-2.5 text-sm text-slate-800 shadow-sm ring-1 ring-slate-200/60 hover:bg-slate-50"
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
                  <LayoutGrid className="h-4 w-4 text-sky-600" aria-hidden />
                )}
                Düzeni özelleştir
              </Button>
            </div>
          </div>
        ) : (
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
        )}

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
        ) : isShowcase ? (
          <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
            {ordered.map((c, index) => {
              const accent = SHOWCASE_ACCENTS[index % SHOWCASE_ACCENTS.length];
              return (
                <Link
                  key={c.id}
                  href={c.href}
                  className={cn(
                    'group relative flex gap-3.5 overflow-hidden rounded-xl border border-slate-200/75 bg-white/95 p-3.5 shadow-sm shadow-slate-900/[0.04] ring-1 ring-slate-900/[0.03] transition-all duration-200 hover:-translate-y-px hover:bg-white',
                    accent.tile,
                  )}
                >
                  <div
                    className="pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-200 group-hover:opacity-100"
                    aria-hidden
                    style={{
                      background:
                        'radial-gradient(ellipse 80% 70% at 100% 0%, rgba(56,189,248,0.08), transparent 55%)',
                    }}
                  />
                  <div
                    className={cn(
                      'relative flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br shadow-sm ring-1',
                      accent.icon,
                    )}
                  >
                    <c.Icon className="h-[18px] w-[18px]" strokeWidth={1.65} aria-hidden />
                  </div>
                  <div className="relative min-w-0 flex-1">
                    {c.groupLabel ? (
                      <p className="text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-500">
                        {c.groupLabel}
                      </p>
                    ) : null}
                    <p className="text-base font-semibold leading-snug text-slate-900">{c.label}</p>
                    {c.description ? (
                      <p className="mt-0.5 text-sm leading-relaxed text-slate-600 line-clamp-2">{c.description}</p>
                    ) : null}
                  </div>
                  <div className="relative flex h-9 w-9 shrink-0 items-center justify-center self-center rounded-full border border-slate-200/90 bg-slate-50/90 text-slate-400 shadow-sm transition group-hover:border-sky-200 group-hover:bg-sky-50/90 group-hover:text-sky-600">
                    <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </div>
                </Link>
              );
            })}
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
        </div>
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
