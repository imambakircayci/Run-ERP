import api from '@/services/api';
import type {
  APIResponse,
  NavigationCatalogResponse,
  ExchangeRateDatePayload,
  PartnerCodeSettingItem,
  TenantAdminListItem,
  TenantStatusUpdatePayload,
  TenantResponse,
  TenantScreenOverrideResponse,
  TenantUsersOverviewResponse,
} from '@/types';

export async function adminLogin(systemKey: string): Promise<string> {
  const { data } = await api.post<APIResponse<{ access_token: string }>>(
    '/api/v1/admin/login',
    { system_key: systemKey },
  );
  return data.data!.access_token;
}

export async function getSystemAuthorizationCatalog(
  token: string,
): Promise<NavigationCatalogResponse> {
  const { data } = await api.get<APIResponse<NavigationCatalogResponse>>(
    '/api/v1/authorization/system-catalog',
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getTenants(token: string): Promise<TenantAdminListItem[]> {
  const { data } = await api.get<APIResponse<TenantAdminListItem[]>>(
    '/api/v1/tenants',
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getTenantUsersOverview(
  token: string,
  tenantId: string,
): Promise<TenantUsersOverviewResponse> {
  const { data } = await api.get<APIResponse<TenantUsersOverviewResponse>>(
    `/api/v1/tenants/${tenantId}/users-overview`,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function updateTenantStatus(
  token: string,
  tenantId: string,
  payload: TenantStatusUpdatePayload,
): Promise<TenantResponse> {
  const { data } = await api.patch<APIResponse<TenantResponse>>(
    `/api/v1/tenants/${tenantId}`,
    payload,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getTenantScreenOverrides(
  token: string,
  tenantId: string,
): Promise<TenantScreenOverrideResponse> {
  const { data } = await api.get<APIResponse<TenantScreenOverrideResponse>>(
    `/api/v1/admin/tenants/${tenantId}/screen-overrides`,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function updateTenantScreenOverrides(
  token: string,
  tenantId: string,
  screenOverrideRouteIds: string[],
): Promise<TenantScreenOverrideResponse> {
  const { data } = await api.patch<APIResponse<TenantScreenOverrideResponse>>(
    `/api/v1/admin/tenants/${tenantId}/screen-overrides`,
    { screen_override_route_ids: screenOverrideRouteIds },
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getPartnerCodeSettings(token: string): Promise<PartnerCodeSettingItem[]> {
  const { data } = await api.get<APIResponse<PartnerCodeSettingItem[]>>(
    '/api/v1/admin/partner-code-settings',
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data ?? [];
}

export async function savePartnerCodeSettings(
  token: string,
  items: PartnerCodeSettingItem[],
): Promise<PartnerCodeSettingItem[]> {
  const { data } = await api.put<APIResponse<PartnerCodeSettingItem[]>>(
    '/api/v1/admin/partner-code-settings',
    { items },
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data ?? [];
}

export async function getAdminExchangeRates(
  token: string,
  params: { date: string; currency_code?: string; max_fallback_days?: number },
): Promise<ExchangeRateDatePayload> {
  const { data } = await api.get<APIResponse<ExchangeRateDatePayload>>('/api/v1/admin/exchange-rates', {
    params,
    headers: { 'X-System-API-Key': token },
  });
  return data.data!;
}

export async function pullAdminExchangeRates(
  token: string,
  payload: { date: string; max_fallback_days?: number },
): Promise<ExchangeRateDatePayload> {
  const { data } = await api.post<APIResponse<ExchangeRateDatePayload>>(
    '/api/v1/admin/exchange-rates/pull',
    payload,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

/* ---- Destek aracı: belge-merkezli tenant verisi ---- */

export type AdminProcessStep = {
  doc_key: string;
  label: string;
  module: string;
  role: string;
  kind_column: string | null;
  kind_value: string | null;
};

export type AdminProcess = {
  key: string;
  module: string;
  label: string;
  steps: AdminProcessStep[];
};

export type AdminLineTableRef = {
  key: string;
  label: string;
  link_column: string;
};

export type AdminDocumentRef = {
  key: string;
  label: string;
  module: string;
  is_master: boolean;
  line_tables: AdminLineTableRef[];
};

export type AdminKindVariant = { value: string; label: string };
export type AdminKindFilter = { column: string; variants: AdminKindVariant[] };

export type AdminOrphanTable = { key: string; label: string; module: string };

/** SE16N tarzı genel görüntüleyici: her görünür tablo (modül + etiket). */
export type AdminTableRef = { key: string; label: string; module: string };

export type AdminCatalog = {
  processes: AdminProcess[];
  documents: AdminDocumentRef[];
  orphan_tables: AdminOrphanTable[];
  all_tables: AdminTableRef[];
  modules: string[];
};

export type AdminTableColumn = {
  name: string;
  label: string;
  type: string;
  nullable: boolean;
  primary_key: boolean;
  editable: boolean;
  ref: string | null;
  priority: number;
  primary: boolean;
};

export type AdminLookups = Record<string, Record<string, string>>;

export type AdminDocumentList = {
  document: { key: string; label: string; module: string };
  primary_key: string;
  columns: AdminTableColumn[];
  rows: Record<string, unknown>[];
  lookups: AdminLookups;
  value_labels: AdminLookups;
  kind_filter: AdminKindFilter | null;
  total: number;
  limit: number;
  offset: number;
  line_table_count: number;
};

export type AdminTableBlock = {
  table_key: string;
  label: string;
  link_column?: string;
  primary_key: string;
  columns: AdminTableColumn[];
  rows: Record<string, unknown>[];
  lookups: AdminLookups;
  value_labels: AdminLookups;
  total?: number;
};

export type AdminDocumentDetail = {
  document: { key: string; label: string; module: string };
  header: {
    table_key: string;
    primary_key: string;
    columns: AdminTableColumn[];
    row: Record<string, unknown>;
    lookups: AdminLookups;
    value_labels: AdminLookups;
  };
  lines: AdminTableBlock[];
};

export type AdminLookupOption = { id: string; label: string };

const EMPTY_CATALOG: AdminCatalog = {
  processes: [],
  documents: [],
  orphan_tables: [],
  all_tables: [],
  modules: [],
};

export type AdminTableColumnsResponse = {
  table: { key: string; label: string; module: string };
  primary_key: string;
  columns: AdminTableColumn[];
};

export async function getAdminTableColumns(
  token: string,
  tableKey: string,
): Promise<AdminTableColumnsResponse> {
  const { data } = await api.get<APIResponse<AdminTableColumnsResponse>>(
    `/api/v1/admin/tables/${tableKey}/columns`,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getAdminCatalog(token: string): Promise<AdminCatalog> {
  const { data } = await api.get<APIResponse<AdminCatalog>>('/api/v1/admin/catalog', {
    headers: { 'X-System-API-Key': token },
  });
  return data.data ?? EMPTY_CATALOG;
}

export async function searchAdminLookup(
  token: string,
  tenantId: string,
  refTable: string,
  q: string,
): Promise<AdminLookupOption[]> {
  const { data } = await api.get<APIResponse<AdminLookupOption[]>>(
    `/api/v1/admin/tenants/${tenantId}/lookup/${refTable}`,
    { params: { q: q || undefined }, headers: { 'X-System-API-Key': token } },
  );
  return data.data ?? [];
}

export async function listAdminDocuments(
  token: string,
  tenantId: string,
  docKey: string,
  params: {
    q?: string;
    kind?: string;
    filters?: Record<string, string>;
    limit?: number;
    offset?: number;
  },
): Promise<AdminDocumentList> {
  const { filters, ...rest } = params;
  const cleanFilters: Record<string, string> = {};
  for (const [k, v] of Object.entries(filters ?? {})) {
    if (typeof v === 'string' && v.trim()) cleanFilters[k] = v.trim();
  }
  const query: Record<string, unknown> = { ...rest };
  if (Object.keys(cleanFilters).length > 0) {
    query.filters = JSON.stringify(cleanFilters);
  }
  const { data } = await api.get<APIResponse<AdminDocumentList>>(
    `/api/v1/admin/tenants/${tenantId}/documents/${docKey}`,
    { params: query, headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getAdminDocumentDetail(
  token: string,
  tenantId: string,
  docKey: string,
  rowId: string,
): Promise<AdminDocumentDetail> {
  const { data } = await api.get<APIResponse<AdminDocumentDetail>>(
    `/api/v1/admin/tenants/${tenantId}/documents/${docKey}/rows/${rowId}`,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function updateAdminTableRow(
  token: string,
  tenantId: string,
  tableKey: string,
  rowId: string,
  changes: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data } = await api.put<APIResponse<Record<string, unknown>>>(
    `/api/v1/admin/tenants/${tenantId}/tables/${tableKey}/rows/${rowId}`,
    changes,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data ?? {};
}

export async function insertAdminTableRow(
  token: string,
  tenantId: string,
  tableKey: string,
  values: Record<string, unknown>,
): Promise<Record<string, unknown>> {
  const { data } = await api.post<APIResponse<Record<string, unknown>>>(
    `/api/v1/admin/tenants/${tenantId}/tables/${tableKey}/rows`,
    values,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data ?? {};
}

export async function deleteAdminTableRow(
  token: string,
  tenantId: string,
  tableKey: string,
  rowId: string,
): Promise<void> {
  await api.delete<APIResponse<unknown>>(
    `/api/v1/admin/tenants/${tenantId}/tables/${tableKey}/rows/${rowId}`,
    { headers: { 'X-System-API-Key': token } },
  );
}
