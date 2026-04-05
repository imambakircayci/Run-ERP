import type { LucideIcon } from 'lucide-react';
import {
  ContactRound,
  LayoutDashboard,
  ListOrdered,
  Pencil,
  PanelsTopLeft,
  UserPlus,
  Users,
} from 'lucide-react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import type {
  PermissionCatalogItem,
  PermissionKind,
  PermissionRouteItem,
} from '@/types';

export const CARI_VIEW = 'dashboard.cari.view';
export const CARI_UPDATE = 'dashboard.cari.update';
export const CARI_STATUS = 'dashboard.cari.status';
export const USERS_VIEW = 'dashboard.users.view';
export const USERS_CREATE = 'dashboard.users.create';
export const USERS_UPDATE = 'dashboard.users.update';
export const USERS_STATUS = 'dashboard.users.status';
export const USERS_DELETE = 'dashboard.users.delete';

type AppRouteDefinition = Omit<
  PermissionRouteItem,
  | 'section_root'
  | 'show_in_sidebar'
  | 'show_in_quick_actions'
  | 'quick_action_title'
  | 'quick_action_description'
  | 'match_prefix'
  | 'icon'
> & {
  icon: LucideIcon;
  sectionRoot: string | null;
  showInSidebar: boolean;
  showInQuickActions: boolean;
  matchPrefix: string | null;
  quickActionTitle: string | null;
  quickActionDescription: string | null;
};

const EMPTY_PERMISSIONS: PermissionCatalogItem[] = [];
const EMPTY_ROUTES: PermissionRouteItem[] = [];

const iconRegistry: Record<string, LucideIcon> = {
  'layout-dashboard': LayoutDashboard,
  'contact-round': ContactRound,
  'list-ordered': ListOrdered,
  'user-plus': UserPlus,
  users: Users,
  pencil: Pencil,
};

function getPermissionsSnapshot(permissions?: PermissionCatalogItem[]) {
  return permissions ?? useAuthorizationStore.getState().catalog?.permissions ?? EMPTY_PERMISSIONS;
}

function getRoutesSnapshot(routes?: PermissionRouteItem[]) {
  return routes ?? useAuthorizationStore.getState().catalog?.routes ?? EMPTY_ROUTES;
}

function buildPermissionMap(permissions: PermissionCatalogItem[]) {
  return new Map(permissions.map((item) => [item.key, item] as const));
}

function sortRoutes(routes: PermissionRouteItem[]) {
  return [...routes].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, "tr"));
}

function mapRoute(route: PermissionRouteItem): AppRouteDefinition {
  return {
    ...route,
    icon: iconRegistry[route.icon] ?? PanelsTopLeft,
    sectionRoot: route.section_root ?? null,
    showInSidebar: route.show_in_sidebar,
    showInQuickActions: route.show_in_quick_actions,
    matchPrefix: route.match_prefix ?? null,
    quickActionTitle: route.quick_action_title ?? null,
    quickActionDescription: route.quick_action_description ?? null,
  };
}

export function normalizePermissionKeys(
  grantedPermissions: string[] | undefined | null,
  permissions?: PermissionCatalogItem[],
): string[] {
  const catalog = getPermissionsSnapshot(permissions);
  const definitions = buildPermissionMap(catalog);
  const result: string[] = [];
  const seen = new Set<string>();

  function append(permission: string) {
    const key = permission.trim();
    if (!key || seen.has(key)) return;
    seen.add(key);
    result.push(key);

    const definition = definitions.get(key);
    for (const dependency of definition?.requires ?? []) {
      append(dependency);
    }
  }

  for (const raw of grantedPermissions ?? []) {
    append(raw);
  }

  return result;
}

export function getAssignablePermissionsByKind(
  kind: PermissionKind,
  permissions?: PermissionCatalogItem[],
) {
  return getPermissionsSnapshot(permissions).filter(
    (entry) => entry.assignable && entry.kind === kind,
  );
}

export function getAssignablePermissionGroups(permissions?: PermissionCatalogItem[]) {
  const grouped = new Map<
    string,
    {
      group: string;
      screens: PermissionCatalogItem[];
      tabs: PermissionCatalogItem[];
      actions: PermissionCatalogItem[];
    }
  >();

  for (const permission of getPermissionsSnapshot(permissions).filter((entry) => entry.assignable)) {
    const bucket = grouped.get(permission.group) ?? {
      group: permission.group,
      screens: [],
      tabs: [],
      actions: [],
    };

    if (permission.kind === 'screen') {
      bucket.screens.push(permission);
    } else if (permission.kind === 'tab') {
      bucket.tabs.push(permission);
    } else {
      bucket.actions.push(permission);
    }

    grouped.set(permission.group, bucket);
  }

  return [...grouped.values()];
}

export function getSidebarRoutes(routes?: PermissionRouteItem[]) {
  return sortRoutes(getRoutesSnapshot(routes))
    .filter((route) => route.show_in_sidebar)
    .map(mapRoute);
}

export function getQuickActionRoutes(routes?: PermissionRouteItem[]) {
  return sortRoutes(getRoutesSnapshot(routes))
    .filter((route) => route.show_in_quick_actions)
    .map(mapRoute);
}

export function getSectionRoutes(sectionRootHref: string, routes?: PermissionRouteItem[]) {
  return sortRoutes(getRoutesSnapshot(routes))
    .filter((route) => {
      if (route.match_prefix) {
        return false;
      }
      return route.href === sectionRootHref || route.section_root === sectionRootHref;
    })
    .map(mapRoute);
}

function routeMatchesPath(route: PermissionRouteItem, pathname: string): boolean {
  if (route.match_prefix) {
    return pathname.startsWith(route.match_prefix);
  }
  if (route.end) {
    return pathname === route.href || pathname === `${route.href}/`;
  }
  return pathname === route.href || pathname.startsWith(`${route.href}/`);
}

export function getRequiredPermissionsForPath(pathname: string, routes?: PermissionRouteItem[]): string[] {
  const directRoute = [...getRoutesSnapshot(routes)]
    .sort(
      (a, b) =>
        (b.match_prefix?.length ?? b.href.length) - (a.match_prefix?.length ?? a.href.length),
    )
    .find((route) => routeMatchesPath(route, pathname));

  return directRoute?.required ?? [];
}
