import type { LucideIcon } from 'lucide-react';
import {
  AlertTriangle,
  Archive,
  ArrowLeftRight,
  Banknote,
  Building2,
  ClipboardList,
  Clock,
  ContactRound,
  CreditCard,
  Factory,
  FileInput,
  FilePlus,
  FileSpreadsheet,
  History,
  Inbox,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Layers,
  ListOrdered,
  Package,
  PackagePlus,
  Pencil,
  PanelsTopLeft,
  Plus,
  Receipt,
  RotateCcw,
  ScrollText,
  Search,
  Send,
  Settings,
  Settings2,
  ShoppingCart,
  Store,
  Table,
  TrendingUp,
  Truck,
  User,
  UserPlus,
  Users,
  Wallet,
  Warehouse,
  FileText,
} from 'lucide-react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import type { CatalogRouteItem } from '@/types';

export type AppRouteDefinition = Omit<
  CatalogRouteItem,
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

const EMPTY_ROUTES: CatalogRouteItem[] = [];

const iconRegistry: Record<string, LucideIcon> = {
  'layout-dashboard': LayoutDashboard,
  settings: Settings,
  'key-round': KeyRound,
  'contact-round': ContactRound,
  'credit-card': CreditCard,
  'list-ordered': ListOrdered,
  user: User,
  'user-plus': UserPlus,
  users: Users,
  plus: Plus,
  clock: Clock,
  pencil: Pencil,
  package: Package,
  'package-plus': PackagePlus,
  'settings-2': Settings2,
  layers: Layers,
  warehouse: Warehouse,
  'clipboard-list': ClipboardList,
  factory: Factory,
  history: History,
  'shopping-cart': ShoppingCart,
  store: Store,
  wallet: Wallet,
  banknote: Banknote,
  table: Table,
  landmark: Landmark,
  'building-2': Building2,
  'file-input': FileInput,
  'file-spreadsheet': FileSpreadsheet,
  'arrow-left-right': ArrowLeftRight,
  'rotate-ccw': RotateCcw,
  receipt: Receipt,
  truck: Truck,
  'trending-up': TrendingUp,
  'file-text': FileText,
  'file-plus': FilePlus,
  'scroll-text': ScrollText,
  send: Send,
  inbox: Inbox,
  archive: Archive,
  search: Search,
  'alert-triangle': AlertTriangle,
};

function getRoutesSnapshot(routes?: CatalogRouteItem[]) {
  return routes ?? useAuthorizationStore.getState().catalog?.routes ?? EMPTY_ROUTES;
}

export function sortRoutes(routes: CatalogRouteItem[]) {
  return [...routes].sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'tr'));
}

function mapRoute(route: CatalogRouteItem): AppRouteDefinition {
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

export function mapCatalogRoute(route: CatalogRouteItem): AppRouteDefinition {
  return mapRoute(route);
}

export function getSidebarRoutes(routes?: CatalogRouteItem[]) {
  return sortRoutes(getRoutesSnapshot(routes))
    .filter((route) => route.show_in_sidebar)
    .map(mapRoute);
}

export function getEffectiveRoutes(
  routes: CatalogRouteItem[] | undefined,
  screenOverrideRouteIds?: string[] | null,
): CatalogRouteItem[] {
  const sourceRoutes = getRoutesSnapshot(routes);
  const overrideIds = (screenOverrideRouteIds ?? []).map((item) => item.trim()).filter(Boolean);
  if (overrideIds.length === 0) {
    return sourceRoutes;
  }
  const allowed = new Set(overrideIds);
  return sourceRoutes.filter((route) => allowed.has(route.id));
}

export function getQuickActionRoutes(routes?: CatalogRouteItem[]) {
  return sortRoutes(getRoutesSnapshot(routes))
    .filter((route) => route.show_in_quick_actions)
    .map(mapRoute);
}

export function getSectionRoutes(sectionRootHref: string, routes?: CatalogRouteItem[]) {
  return sortRoutes(getRoutesSnapshot(routes))
    .filter((route) => {
      if (route.match_prefix) {
        return false;
      }
      return route.href === sectionRootHref || route.section_root === sectionRootHref;
    })
    .map(mapRoute);
}

export type SidebarSectionBranch = {
  route: AppRouteDefinition;
  children: AppRouteDefinition[];
};

export function getSectionNavBranches(
  sectionRootHref: string,
  routes: CatalogRouteItem[] | undefined,
): SidebarSectionBranch[] {
  const raw = sortRoutes(getRoutesSnapshot(routes)).filter((route) => {
    if (route.match_prefix) {
      return false;
    }
    return route.href === sectionRootHref || route.section_root === sectionRootHref;
  });
  const roots = raw.filter((r) => r.href !== sectionRootHref && !r.parent_href);
  const childrenByParent = new Map<string, CatalogRouteItem[]>();
  for (const r of raw) {
    if (!r.parent_href) {
      continue;
    }
    const arr = childrenByParent.get(r.parent_href) ?? [];
    arr.push(r);
    childrenByParent.set(r.parent_href, arr);
  }
  for (const [, arr] of childrenByParent) {
    arr.sort((a, b) => a.order - b.order || a.label.localeCompare(b.label, 'tr'));
  }
  const isProcurement = sectionRootHref === '/dashboard/procurement';
  return sortRoutes(roots).map((r) => ({
    route: mapRoute(r),
    children: isProcurement ? [] : (childrenByParent.get(r.href) ?? []).map(mapRoute),
  }));
}

/** Oturum açık kullanıcı: menü kataloğunda izin filtresi yok. */
export function isPathAllowed(
  pathname: string,
  routes: CatalogRouteItem[] | undefined,
): boolean {
  void pathname;
  void routes;
  return true;
}
