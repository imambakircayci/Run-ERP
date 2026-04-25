import type { CatalogRouteItem } from '@/types';
import {
  getEffectiveRoutes as ncGetEffectiveRoutes,
  getSectionNavBranches as ncGetSectionNavBranches,
  getSidebarRoutes as ncGetSidebarRoutes,
  mapCatalogRoute,
  type AppRouteDefinition,
  type SidebarSectionBranch,
} from '@/features/authorization/navigationCatalog';

export type { SidebarSectionBranch };

/** Backend `app/core/navigation_catalog.py` ile aynı anahtarlar. */
export const MATERIAL_VIEW = 'dashboard.material.view';
export const MATERIAL_CREATE = 'dashboard.material.create';
export const MATERIAL_UPDATE = 'dashboard.material.update';

/** `app/core/navigation_catalog.py` ile aynı anahtarlar (fiş girişi). */
export const VOUCHER_ENTRY_VIEW = 'dashboard.finance.voucher.view';
export const VOUCHER_ENTRY_MANAGE = 'dashboard.finance.voucher.manage';

export function normalizePermissionKeys(keys: string[] | null | undefined): string[] {
  if (!keys?.length) return [];
  return [...new Set(keys.map((k) => k.trim()).filter(Boolean))].sort();
}

export function mapPermissionRoute(route: CatalogRouteItem): AppRouteDefinition {
  return mapCatalogRoute(route);
}

export const getEffectiveRoutes = ncGetEffectiveRoutes;
export const getSidebarRoutes = ncGetSidebarRoutes;

function allowRoute(
  r: AppRouteDefinition,
  hasAllPermissions: (keys: string[]) => boolean,
  hasAnyPermission: (keys: string[]) => boolean,
): boolean {
  const any = r.required_any?.filter(Boolean) ?? [];
  if (any.length > 0) return hasAnyPermission(any);
  return hasAllPermissions(r.required ?? []);
}

/**
 * İki argüman: ham katalog dalları.
 * Dört argüman: `license` gibi hub’larda alt rotaları izin setine göre süzer.
 */
export function getSectionNavBranches(
  sectionRootHref: string,
  routes: CatalogRouteItem[] | undefined,
  hasAllPermissions?: (keys: string[]) => boolean,
  hasAnyPermission?: (keys: string[]) => boolean,
): SidebarSectionBranch[] {
  const base = ncGetSectionNavBranches(sectionRootHref, routes);
  if (!hasAllPermissions || !hasAnyPermission) {
    return base;
  }
  return base
    .map((b) => {
      const children = b.children.filter((c) =>
        allowRoute(c, hasAllPermissions, hasAnyPermission),
      );
      const routeOk = allowRoute(b.route, hasAllPermissions, hasAnyPermission);
      if (!routeOk && children.length === 0) return null;
      return { ...b, children };
    })
    .filter((b): b is SidebarSectionBranch => b !== null);
}

/** Şimdilik tam açık; ileride rota–izin eşlemesi burada sıkılaştırılabilir. */
export function isPathAllowed(pathname: string, routes: CatalogRouteItem[] | undefined): boolean {
  void pathname;
  void routes;
  return true;
}
