import type { LucideIcon } from 'lucide-react';
import {
  ArrowLeftRight,
  Banknote,
  Building2,
  ClipboardList,
  ContactRound,
  FileInput,
  FileSpreadsheet,
  History,
  KeyRound,
  Landmark,
  LayoutDashboard,
  Layers,
  ListOrdered,
  Package,
  PackagePlus,
  Pencil,
  PanelsTopLeft,
  RotateCcw,
  Settings,
  Settings2,
  ShoppingCart,
  Store,
  Table,
  Truck,
  UserPlus,
  Users,
  Wallet,
  Warehouse,
  FileText,
} from 'lucide-react';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import type {
  PermissionCatalogItem,
  PermissionKind,
  PermissionRouteItem,
} from '@/types';

export const CARI_VIEW = 'dashboard.cari.view';
export const CARI_CREATE = 'dashboard.cari.create';
export const CARI_UPDATE = 'dashboard.cari.update';
export const CARI_STATUS = 'dashboard.cari.status';
export const CARI_FIS_LIST = 'dashboard.cari.fis_list';
export const USERS_VIEW = 'dashboard.users.view';
export const USERS_CREATE = 'dashboard.users.create';
export const USERS_UPDATE = 'dashboard.users.update';
export const USERS_STATUS = 'dashboard.users.status';
export const USERS_DELETE = 'dashboard.users.delete';
export const MATERIAL_VIEW = 'dashboard.material.view';
export const MATERIAL_CREATE = 'dashboard.material.create';
export const MATERIAL_UPDATE = 'dashboard.material.update';

export const BOM_VIEW = 'dashboard.bom.view';
export const BOM_CREATE = 'dashboard.bom.create';
export const BOM_UPDATE = 'dashboard.bom.update';
export const BOM_PRODUCE = 'dashboard.bom.produce';

export const STOCK_VIEW = 'dashboard.stock.view';
export const STOCK_POST = 'dashboard.stock.post';
export const STOCK_SETTINGS_MANAGE = 'dashboard.stock.settings.manage';
export const WAREHOUSE_VIEW = 'dashboard.warehouse.view';
export const WAREHOUSE_MANAGE = 'dashboard.warehouse.manage';

export const PROCUREMENT_RECEIPT_VIEW = 'dashboard.procurement.receipt.view';
export const PROCUREMENT_RECEIPT_CREATE = 'dashboard.procurement.receipt.create';
export const PROCUREMENT_RECEIPT_POST = 'dashboard.procurement.receipt.post';
export const PROCUREMENT_ORDER_VIEW = 'dashboard.procurement.order.view';
export const PROCUREMENT_ORDER_CREATE = 'dashboard.procurement.order.create';
export const PROCUREMENT_SUITE_VIEW = 'dashboard.procurement.suite.view';
export const PROCUREMENT_REQUEST_VIEW = 'dashboard.procurement.request.view';
export const PROCUREMENT_INVOICE_VIEW = 'dashboard.procurement.invoice.view';
export const PROCUREMENT_REQUIREMENTS_VIEW = 'dashboard.procurement.requirements.view';

export const SALES_SUITE_VIEW = 'dashboard.sales.suite.view';
export const SALES_QUOTE_VIEW = 'dashboard.sales.quote.view';
export const SALES_ORDER_VIEW = 'dashboard.sales.order.view';
export const SALES_ORDER_WRITE = 'dashboard.sales.order.write';
export const SALES_DELIVERY_POST = 'dashboard.sales.delivery.post';
export const SALES_INVOICE_POST = 'dashboard.sales.invoice.post';
export const SALES_SETTINGS_MANAGE = 'dashboard.sales.settings.manage';

export const ACCOUNTING_GL_VIEW = 'dashboard.accounting.gl.view';
export const ACCOUNTING_GL_MANAGE = 'dashboard.accounting.gl.manage';
export const ACCOUNTING_FI_VIEW = 'dashboard.accounting.fi.view';
export const ACCOUNTING_FI_POST = 'dashboard.accounting.fi.post';
export const ACCOUNTING_SETUP_MANAGE = 'dashboard.accounting.setup.manage';
export const VOUCHER_ENTRY_VIEW = 'dashboard.finance.voucher.view';
export const VOUCHER_ENTRY_TAB_FIS = 'dashboard.finance.voucher.tab.fis';
export const VOUCHER_ENTRY_TAB_ADAPTATIONS = 'dashboard.finance.voucher.tab.adaptations';
export const VOUCHER_ENTRY_TAB_KASA_MASTER = 'dashboard.finance.voucher.tab.kasa_master';
export const VOUCHER_ENTRY_TAB_BANK = 'dashboard.finance.voucher.tab.bank';
export const VOUCHER_ENTRY_TAB_VIRMAN = 'dashboard.finance.voucher.tab.virman';
export const VOUCHER_ENTRY_MANAGE = 'dashboard.finance.voucher.manage';
export const VOUCHER_ENTRY_APPROVE = 'dashboard.finance.voucher.approve';
export const VOUCHER_ENTRY_CANCEL = 'dashboard.finance.voucher.cancel';

/** @deprecated Prefer ACCOUNTING_GL_VIEW */
export const LEDGER_VIEW = ACCOUNTING_GL_VIEW;
/** @deprecated Prefer ACCOUNTING_GL_MANAGE */
export const LEDGER_MANAGE = ACCOUNTING_GL_MANAGE;

export type AppRouteDefinition = Omit<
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
  settings: Settings,
  'key-round': KeyRound,
  'contact-round': ContactRound,
  'list-ordered': ListOrdered,
  'user-plus': UserPlus,
  users: Users,
  pencil: Pencil,
  package: Package,
  'package-plus': PackagePlus,
  'settings-2': Settings2,
  layers: Layers,
  warehouse: Warehouse,
  'clipboard-list': ClipboardList,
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
  truck: Truck,
  'file-text': FileText,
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

export function sortRoutes(routes: PermissionRouteItem[]) {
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

/** Sidebar dışı rotalar (ör. `show_in_sidebar: false`) için ikon + etiket eşlemesi. */
export function mapPermissionRoute(route: PermissionRouteItem): AppRouteDefinition {
  return mapRoute(route);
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

  // Backend `normalize_permissions` ile uyum: sipariş görüntüleme varsa teklif sekmesi de açılır.
  if (!seen.has(SALES_QUOTE_VIEW) && seen.has(SALES_ORDER_VIEW)) {
    append(SALES_QUOTE_VIEW);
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

export function getEffectiveRoutes(
  routes: PermissionRouteItem[] | undefined,
  screenOverrideRouteIds?: string[] | null,
): PermissionRouteItem[] {
  const sourceRoutes = getRoutesSnapshot(routes);
  const overrideIds = (screenOverrideRouteIds ?? []).map((item) => item.trim()).filter(Boolean);
  if (overrideIds.length === 0) {
    return sourceRoutes;
  }
  const allowed = new Set(overrideIds);
  return sourceRoutes.filter((route) => allowed.has(route.id));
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

/** Bir bölüm altında düz + `parent_href` ile iç içe (ağaç) menü. */
export type SidebarSectionBranch = {
  route: AppRouteDefinition;
  children: AppRouteDefinition[];
};

export function isRouteVisibleForUser(
  route: PermissionRouteItem,
  hasAllPermissions: (required: string[]) => boolean,
  hasAnyPermission: (required: string[]) => boolean,
): boolean {
  if (route.required_any && route.required_any.length > 0) {
    return hasAnyPermission(route.required_any);
  }
  return hasAllPermissions(route.required);
}

export function getSectionNavBranches(
  sectionRootHref: string,
  routes: PermissionRouteItem[] | undefined,
  hasAllPermissions: (required: string[]) => boolean,
  hasAnyPermission: (required: string[]) => boolean,
): SidebarSectionBranch[] {
  const raw = sortRoutes(getRoutesSnapshot(routes)).filter((route) => {
    if (route.match_prefix) {
      return false;
    }
    return route.href === sectionRootHref || route.section_root === sectionRootHref;
  });
  const visible = raw.filter((r) => isRouteVisibleForUser(r, hasAllPermissions, hasAnyPermission));
  const roots = visible.filter((r) => r.href !== sectionRootHref && !r.parent_href);
  const childrenByParent = new Map<string, PermissionRouteItem[]>();
  for (const r of visible) {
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
  return sortRoutes(roots).map((r) => ({
    route: mapRoute(r),
    children: (childrenByParent.get(r.href) ?? []).map(mapRoute),
  }));
}

/** İzin eşlemesi yalnız pathname ile; `href` içinde `?context=` varsa yok sayılır. */
function routeHrefPath(href: string): string {
  const i = href.indexOf('?');
  return i === -1 ? href : href.slice(0, i);
}

function routeMatchesPath(route: PermissionRouteItem, pathname: string): boolean {
  const path = routeHrefPath(route.href);
  if (route.match_prefix) {
    return pathname.startsWith(route.match_prefix);
  }
  if (route.end) {
    return pathname === path || pathname === `${path}/`;
  }
  return pathname === path || pathname.startsWith(`${path}/`);
}

export function getRequiredPermissionsForPath(pathname: string, routes?: PermissionRouteItem[]): string[] {
  const directRoute = [...getRoutesSnapshot(routes)]
    .sort(
      (a, b) =>
        (b.match_prefix?.length ?? routeHrefPath(b.href).length) -
        (a.match_prefix?.length ?? routeHrefPath(a.href).length),
    )
    .find((route) => routeMatchesPath(route, pathname));

  return directRoute?.required ?? [];
}

/** Sayfa erişim kontrolü: `required_any` varsa en az biri, yoksa `required` hepsi. */
export function isPathAllowed(
  pathname: string,
  routes: PermissionRouteItem[] | undefined,
  hasAllPermissions: (required: string[]) => boolean,
  hasAnyPermission: (required: string[]) => boolean,
): boolean {
  const directRoute = [...getRoutesSnapshot(routes)]
    .sort(
      (a, b) =>
        (b.match_prefix?.length ?? b.href.length) - (a.match_prefix?.length ?? a.href.length),
    )
    .find((route) => routeMatchesPath(route, pathname));

  if (!directRoute) {
    return true;
  }
  return isRouteVisibleForUser(directRoute, hasAllPermissions, hasAnyPermission);
}
