import type { LucideIcon } from 'lucide-react';
import {
  getSectionNavBranches,
  isRouteVisibleForUser,
  mapPermissionRoute,
  sortRoutes,
} from '@/features/authorization/permissionRegistry';
import type { PermissionRouteItem } from '@/types';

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

function routesSnapshot(routes: PermissionRouteItem[] | undefined) {
  return sortRoutes(routes ?? []);
}

/** Ana menü kökü (örn. /dashboard/cari): bölüm ana ekranı + alt menüdeki tüm uygulamalar. */
export function buildSectionShortcutCandidates(
  sectionRootHref: string,
  routes: PermissionRouteItem[] | undefined,
  hasAllPermissions: (required: string[]) => boolean,
  hasAnyPermission: (required: string[]) => boolean,
): SectionShortcutCandidate[] {
  const snap = routesSnapshot(routes);
  const home = snap.find(
    (r) => !r.match_prefix && r.href === sectionRootHref,
  );
  const out: SectionShortcutCandidate[] = [];

  if (home && isRouteVisibleForUser(home, hasAllPermissions, hasAnyPermission)) {
    const m = mapPermissionRoute(home);
    out.push({
      id: m.id,
      href: m.href,
      label: m.label,
      description: m.quickActionDescription,
      Icon: m.icon,
    });
  }

  const branches = getSectionNavBranches(
    sectionRootHref,
    routes,
    hasAllPermissions,
    hasAnyPermission,
  );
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

/** Ayarlar alt menüsü ile aynı kapsam: genel ayarlar, lisans ağacı, güvenlik. (Kullanıcı yönetimi Lisans altında.) */
export function buildSettingsHubShortcutCandidates(
  routes: PermissionRouteItem[] | undefined,
  hasAllPermissions: (required: string[]) => boolean,
  hasAnyPermission: (required: string[]) => boolean,
): SectionShortcutCandidate[] {
  const snap = routesSnapshot(routes);
  const out: SectionShortcutCandidate[] = [];

  const settings = snap.find((r) => r.id === 'dashboard-settings');
  if (settings && isRouteVisibleForUser(settings, hasAllPermissions, hasAnyPermission)) {
    const m = mapPermissionRoute(settings);
    out.push({
      id: m.id,
      href: m.href,
      label: 'Genel ayarlar',
      description: m.quickActionDescription,
      Icon: m.icon,
    });
  }

  const licenseHome = snap.find((r) => r.id === 'dashboard-license-home');
  if (licenseHome && isRouteVisibleForUser(licenseHome, hasAllPermissions, hasAnyPermission)) {
    const m = mapPermissionRoute(licenseHome);
    out.push({
      id: m.id,
      href: m.href,
      label: m.label,
      description: m.quickActionDescription,
      Icon: m.icon,
      groupLabel: 'Lisans',
    });
  }

  const licBranches = getSectionNavBranches(
    '/dashboard/license',
    routes,
    hasAllPermissions,
    hasAnyPermission,
  );
  for (const b of licBranches) {
    out.push({
      id: b.route.id,
      href: b.route.href,
      label: b.route.label,
      description: b.route.quickActionDescription,
      Icon: b.route.icon,
      groupLabel: 'Lisans',
    });
    for (const c of b.children) {
      out.push({
        id: c.id,
        href: c.href,
        label: c.label,
        description: c.quickActionDescription,
        Icon: c.icon,
        groupLabel: 'Lisans',
      });
    }
  }

  const tenantUsers = snap.find((r) => r.id === 'dashboard-users');
  if (tenantUsers && isRouteVisibleForUser(tenantUsers, hasAllPermissions, hasAnyPermission)) {
    const m = mapPermissionRoute(tenantUsers);
    out.push({
      id: m.id,
      href: m.href,
      label: m.label,
      description: m.quickActionDescription,
      Icon: m.icon,
      groupLabel: 'Kullanıcılar',
    });
  }

  const security = snap.find((r) => r.id === 'dashboard-security');
  if (security && isRouteVisibleForUser(security, hasAllPermissions, hasAnyPermission)) {
    const m = mapPermissionRoute(security);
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
  routes: PermissionRouteItem[] | undefined,
  hasAllPermissions: (required: string[]) => boolean,
  hasAnyPermission: (required: string[]) => boolean,
): SectionShortcutCandidate[] {
  const snap = routesSnapshot(routes).filter(
    (r) => r.show_in_quick_actions && isRouteVisibleForUser(r, hasAllPermissions, hasAnyPermission),
  );
  return snap.map((r) => {
    const m = mapPermissionRoute(r);
    return {
      id: m.id,
      href: m.href,
      label: m.quickActionTitle ?? m.label,
      description: m.quickActionDescription ?? m.label,
      Icon: m.icon,
    };
  });
}
