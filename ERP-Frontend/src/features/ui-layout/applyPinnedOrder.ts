import type { SectionShortcutCandidate } from '@/features/ui-layout/shortcutCandidates';

/** Boş pinned: tüm adaylar. Dolu pinned: yalnızca seçilen sıra (katalogda hâlâ olanlar). */
export function applyPinnedOrder(
  candidates: SectionShortcutCandidate[],
  pinnedRouteIds: string[] | undefined | null,
): SectionShortcutCandidate[] {
  const pinned = (pinnedRouteIds ?? []).filter(Boolean);
  const byId = new Map(candidates.map((c) => [c.id, c] as const));

  if (pinned.length === 0) {
    return [...candidates];
  }

  const seen = new Set<string>();
  const ordered: SectionShortcutCandidate[] = [];
  for (const id of pinned) {
    const c = byId.get(id);
    if (c && !seen.has(id)) {
      seen.add(id);
      ordered.push(c);
    }
  }

  return ordered;
}

export function getPinnedIdsForSection(
  uiLayout: { sections?: Record<string, { pinned_route_ids?: string[] }> } | null | undefined,
  sectionKey: string,
): string[] {
  return uiLayout?.sections?.[sectionKey]?.pinned_route_ids ?? [];
}
