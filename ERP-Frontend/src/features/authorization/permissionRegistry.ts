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

export const getEffectiveRoutes = ncGetEffectiveRoutes;
export const getSectionNavBranches = ncGetSectionNavBranches;
export const getSidebarRoutes = ncGetSidebarRoutes;

export function normalizePermissionKeys(keys: string[] | null | undefined): string[] {
  if (!keys?.length) return [];
  return [...new Set(keys.map((k) => k.trim()).filter(Boolean))].sort();
}

export function mapPermissionRoute(route: CatalogRouteItem): AppRouteDefinition {
  return mapCatalogRoute(route);
}
