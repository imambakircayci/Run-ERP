import type { LucideIcon } from 'lucide-react';
import {
  getSectionNavBranches,
  mapCatalogRoute,
  sortRoutes,
} from '@/features/authorization/navigationCatalog';
import type { CatalogRouteItem } from '@/types';

export const SETTINGS_HUB_SECTION_KEY = 'settings_hub';
export const DASHBOARD_HOME_SECTION_KEY = 'dashboard_home';

export type SectionShortcutCandidate = {
  id: string;
  href: string;
  label: string;
  description: string | null;
  Icon: LucideIcon;
  groupLabel?: string;
};

function routesSnapshot(routes: CatalogRouteItem[] | undefined) {
  return sortRoutes(routes ?? []);
}

export function buildSectionShortcutCandidates(
  sectionRootHref: string,
  routes: CatalogRouteItem[] | undefined,
): SectionShortcutCandidate[] {
  const snap = routesSnapshot(routes);
  const home = snap.find(
    (r) => !r.match_prefix && r.href === sectionRootHref,
  );
  const out: SectionShortcutCandidate[] = [];

  if (home) {
    const m = mapCatalogRoute(home);
    out.push({
      id: m.id,
      href: m.href,
      label: m.label,
      description: m.quickActionDescription,
      Icon: m.icon,
    });
  }

  const branches = getSectionNavBranches(sectionRootHref, routes);
  for (const b of branches) {
    out.push({
      id: b.route.id,
      href: b.route.href,
      label: b.route.label,
      description: b.route.quickActionDescription,
      Icon: b.route.icon,
    });
    for (const c of b.children) {
      out.push({
        id: c.id,
        href: c.href,
        label: c.label,
        description: c.quickActionDescription,
        Icon: c.icon,
      });
    }
  }

  return dedupeCandidatesById(out);
}

export function buildSettingsHubShortcutCandidates(
  routes: CatalogRouteItem[] | undefined,
): SectionShortcutCandidate[] {
  const snap = routesSnapshot(routes);
  const out: SectionShortcutCandidate[] = [];

  const settings = snap.find((r) => r.id === 'dashboard-settings');
  if (settings) {
    const m = mapCatalogRoute(settings);
    out.push({
      id: m.id,
      href: m.href,
      label: 'Genel ayarlar',
      description: m.quickActionDescription,
      Icon: m.icon,
    });
  }

  const security = snap.find((r) => r.id === 'dashboard-security');
  if (security) {
    const m = mapCatalogRoute(security);
    out.push({
      id: m.id,
      href: m.href,
      label: m.label,
      description: m.quickActionDescription,
      Icon: m.icon,
    });
  }

  const users = snap.find((r) => r.id === 'dashboard-settings-users');
  if (users) {
    const m = mapCatalogRoute(users);
    out.push({
      id: m.id,
      href: m.href,
      label: m.label,
      description: m.quickActionDescription,
      Icon: m.icon,
    });
  }

  return dedupeCandidatesById(out);
}

function dedupeCandidatesById(items: SectionShortcutCandidate[]): SectionShortcutCandidate[] {
  const seen = new Set<string>();
  const out: SectionShortcutCandidate[] = [];
  for (const it of items) {
    if (seen.has(it.id)) continue;
    seen.add(it.id);
    out.push(it);
  }
  return out;
}

export function buildDashboardHomeShortcutCandidates(
  routes: CatalogRouteItem[] | undefined,
): SectionShortcutCandidate[] {
  const snap = routesSnapshot(routes).filter((r) => r.show_in_quick_actions);
  return snap.map((r) => {
    const m = mapCatalogRoute(r);
    return {
      id: m.id,
      href: m.href,
      label: m.quickActionTitle ?? m.label,
      description: m.quickActionDescription ?? m.label,
      Icon: m.icon,
    };
  });
}
