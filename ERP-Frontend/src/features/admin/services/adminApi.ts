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
  SystemJob,
  CreateSystemJobDto,
} from '@/types';

// ── C1 admin auth akışı (parola + TOTP) ────────────────────────────────────
export interface AdminLoginResult {
  status: 'mfa_required' | 'enrollment_required';
  challenge_token: string;
}
export interface AdminTokenResult {
  access_token: string;
  refresh_token: string;
  token_type: string;
  role: string;
  email: string;
}
export interface AdminEnrollStartResult {
  secret: string;
  otpauth_uri: string;
}
export interface AdminEnrollConfirmResult extends AdminTokenResult {
  backup_codes: string[];
}

/** 1. adım: e-posta + parola. Sonuç: mfa_required veya enrollment_required. */
export async function adminLoginPassword(
  email: string,
  password: string,
): Promise<AdminLoginResult> {
  const { data } = await api.post<APIResponse<AdminLoginResult>>(
    '/api/v1/admin/auth/login',
    { email, password },
  );
  return data.data!;
}

/** İlk kurulum: TOTP secret + otpauth URI (QR) döner. */
export async function adminEnrollStart(challengeToken: string): Promise<AdminEnrollStartResult> {
  const { data } = await api.post<APIResponse<AdminEnrollStartResult>>(
    '/api/v1/admin/auth/enroll/start',
    { challenge_token: challengeToken },
  );
  return data.data!;
}

/** İlk kurulum onayı: yeni parola + TOTP kodu → token + yedek kodlar. */
export async function adminEnrollConfirm(
  challengeToken: string,
  code: string,
  newPassword: string,
): Promise<AdminEnrollConfirmResult> {
  const { data } = await api.post<APIResponse<AdminEnrollConfirmResult>>(
    '/api/v1/admin/auth/enroll/confirm',
    { challenge_token: challengeToken, code, new_password: newPassword },
  );
  return data.data!;
}

/** MFA: TOTP veya yedek kod → token. */
export async function adminMfa(challengeToken: string, code: string): Promise<AdminTokenResult> {
  const { data } = await api.post<APIResponse<AdminTokenResult>>(
    '/api/v1/admin/auth/mfa',
    { challenge_token: challengeToken, code },
  );
  return data.data!;
}

/** Access token yenileme (rotation). */
export async function adminRefresh(refreshToken: string): Promise<AdminTokenResult> {
  const { data } = await api.post<APIResponse<AdminTokenResult>>(
    '/api/v1/admin/auth/refresh',
    { refresh_token: refreshToken },
  );
  return data.data!;
}

/** Hassas işlem öncesi step-up (yeniden TOTP). */
export async function adminStepUp(token: string, code: string): Promise<void> {
  await api.post(
    '/api/v1/admin/auth/step-up',
    { code },
    { headers: { 'X-System-API-Key': token } },
  );
}

/** Çıkış: sunucu tarafında token iptali. */
export async function adminLogoutServer(token: string, refreshToken: string | null): Promise<void> {
  await api.post(
    '/api/v1/admin/auth/logout',
    { refresh_token: refreshToken },
    { headers: { 'X-System-API-Key': token } },
  );
}

// ── Admin yönetimi (super_admin) ────────────────────────────────────────────
export type AdminRole = 'super_admin' | 'support_admin' | 'read_only';

export interface AdminUser {
  id: string;
  email: string;
  full_name: string | null;
  role: AdminRole;
  role_label: string;
  is_active: boolean;
  totp_enabled: boolean;
  pending: boolean;
  last_login_at: string | null;
  created_at: string | null;
}
export interface AdminInviteResult extends AdminUser {
  email_sent: boolean;
  temp_password?: string;
  email_error?: string;
}

const keyHeader = (token: string) => ({ headers: { 'X-System-API-Key': token } });

export async function listAdmins(token: string): Promise<AdminUser[]> {
  const { data } = await api.get<APIResponse<AdminUser[]>>('/api/v1/admin/admins', keyHeader(token));
  return data.data!;
}

export async function inviteAdmin(
  token: string,
  payload: { email: string; full_name: string | null; role: AdminRole },
): Promise<AdminInviteResult> {
  const { data } = await api.post<APIResponse<AdminInviteResult>>(
    '/api/v1/admin/admins',
    payload,
    keyHeader(token),
  );
  return data.data!;
}

export async function updateAdminRole(token: string, id: string, role: AdminRole): Promise<AdminUser> {
  const { data } = await api.patch<APIResponse<AdminUser>>(
    `/api/v1/admin/admins/${id}/role`,
    { role },
    keyHeader(token),
  );
  return data.data!;
}

export async function updateAdminActive(token: string, id: string, isActive: boolean): Promise<AdminUser> {
  const { data } = await api.patch<APIResponse<AdminUser>>(
    `/api/v1/admin/admins/${id}/active`,
    { is_active: isActive },
    keyHeader(token),
  );
  return data.data!;
}

export async function resetAdminMfa(token: string, id: string): Promise<AdminUser> {
  const { data } = await api.post<APIResponse<AdminUser>>(
    `/api/v1/admin/admins/${id}/reset-mfa`,
    {},
    keyHeader(token),
  );
  return data.data!;
}

export async function resendAdminInvite(token: string, id: string): Promise<AdminInviteResult> {
  const { data } = await api.post<APIResponse<AdminInviteResult>>(
    `/api/v1/admin/admins/${id}/resend-invite`,
    {},
    keyHeader(token),
  );
  return data.data!;
}

export async function deleteAdmin(token: string, id: string): Promise<void> {
  await api.delete(`/api/v1/admin/admins/${id}`, keyHeader(token));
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

/* ---- e-Belge: sağlayıcılar + entegratörler (public) + şirket atamaları (tenant) ---- */

export type EBelgeProvider = {
  code: string;
  label: string;
  ready: boolean;
  base_url_test: string | null;
  base_url_prod: string | null;
};

export type EBelgeConnTestResult = {
  ok: boolean;
  message: string;
  auth_status?: number | null;
  token_obtained?: boolean;
  probe_status?: number | null;
  detail?: string | null;
};

export type EBelgeIntegrator = {
  id: string;
  name: string;
  provider_code: string;
  provider_label: string | null;
  provider_ready: boolean;
  environment: 'test' | 'prod';
  base_url: string | null;
  default_vkn: string | null;
  default_username: string | null;
  default_sender_alias: string | null;
  default_mailbox_alias: string | null;
  is_active: boolean;
  has_default_password: boolean;
  has_default_api_key: boolean;
  default_api_key_masked: string | null;
  updated_at: string | null;
};

/** Gizli alanlar (default_password, default_api_key) gönderilmezse korunur. */
export type EBelgeIntegratorInput = Partial<{
  name: string;
  provider_code: string;
  environment: 'test' | 'prod';
  base_url: string | null;
  default_vkn: string | null;
  default_username: string | null;
  default_password: string;
  default_api_key: string;
  default_sender_alias: string | null;
  default_mailbox_alias: string | null;
  is_active: boolean;
}>;

export type EBelgeSettings = {
  integrator_id: string | null;
  environment: 'test' | 'prod';
  vkn: string | null;
  username: string | null;
  sender_alias: string | null;
  mailbox_alias: string | null;
  einvoice_prefix: string;
  earchive_prefix: string;
  edespatch_prefix: string;
  serial_year: number | null;
  auto_send: boolean;
  auto_accept_incoming: boolean;
  auto_save_incoming: boolean;
  has_api_key: boolean;
  has_password: boolean;
  api_key_masked: string | null;
  updated_at: string | null;
};

/** Güncelleme gövdesi: gizli alanlar (password, api_key) gönderilmezse korunur. */
export type EBelgeSettingsUpdate = Partial<{
  integrator_id: string | null;
  environment: 'test' | 'prod';
  vkn: string | null;
  username: string | null;
  password: string;
  api_key: string;
  sender_alias: string | null;
  mailbox_alias: string | null;
  einvoice_prefix: string;
  earchive_prefix: string;
  edespatch_prefix: string;
  serial_year: number | null;
  auto_send: boolean;
  auto_accept_incoming: boolean;
  auto_save_incoming: boolean;
}>;

export async function getEbelgeProviders(token: string): Promise<EBelgeProvider[]> {
  const { data } = await api.get<APIResponse<EBelgeProvider[]>>('/api/v1/admin/ebelge/providers', {
    headers: { 'X-System-API-Key': token },
  });
  return data.data ?? [];
}

export async function getEbelgeIntegrators(token: string): Promise<EBelgeIntegrator[]> {
  const { data } = await api.get<APIResponse<EBelgeIntegrator[]>>('/api/v1/admin/ebelge/integrators', {
    headers: { 'X-System-API-Key': token },
  });
  return data.data ?? [];
}

export async function createEbelgeIntegrator(token: string, payload: EBelgeIntegratorInput): Promise<EBelgeIntegrator> {
  const { data } = await api.post<APIResponse<EBelgeIntegrator>>('/api/v1/admin/ebelge/integrators', payload, {
    headers: { 'X-System-API-Key': token },
  });
  return data.data!;
}

export async function updateEbelgeIntegrator(
  token: string,
  id: string,
  payload: EBelgeIntegratorInput,
): Promise<EBelgeIntegrator> {
  const { data } = await api.put<APIResponse<EBelgeIntegrator>>(`/api/v1/admin/ebelge/integrators/${id}`, payload, {
    headers: { 'X-System-API-Key': token },
  });
  return data.data!;
}

export async function deleteEbelgeIntegrator(token: string, id: string): Promise<void> {
  await api.delete<APIResponse<unknown>>(`/api/v1/admin/ebelge/integrators/${id}`, {
    headers: { 'X-System-API-Key': token },
  });
}

export async function testEbelgeIntegrator(token: string, id: string): Promise<EBelgeConnTestResult> {
  const { data } = await api.post<APIResponse<EBelgeConnTestResult>>(
    `/api/v1/admin/ebelge/integrators/${id}/test-connection`,
    {},
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function testEbelgeAssignment(token: string, tenantId: string): Promise<EBelgeConnTestResult> {
  const { data } = await api.post<APIResponse<EBelgeConnTestResult>>(
    `/api/v1/admin/tenants/${tenantId}/ebelge-settings/test-connection`,
    {},
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function getEbelgeSettings(token: string, tenantId: string): Promise<EBelgeSettings> {
  const { data } = await api.get<APIResponse<EBelgeSettings>>(
    `/api/v1/admin/tenants/${tenantId}/ebelge-settings`,
    { headers: { 'X-System-API-Key': token } },
  );
  return data.data!;
}

export async function saveEbelgeSettings(
  token: string,
  tenantId: string,
  payload: EBelgeSettingsUpdate,
): Promise<EBelgeSettings> {
  const { data } = await api.put<APIResponse<EBelgeSettings>>(
    `/api/v1/admin/tenants/${tenantId}/ebelge-settings`,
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

// ── Yedeklemeler (System Jobs) ──────────────────────────────────────────

export interface ResticSnapshot {
  id: string;
  time: string;
  tree: string;
  paths: string[];
  hostname: string;
  username: string;
  tags?: string[];
}

export async function getSnapshots(token: string): Promise<ResticSnapshot[]> {
  const { data } = await api.get<ResticSnapshot[]>(`/api/v1/admin/backups/snapshots`, {
    headers: { 'X-System-API-Key': token },
  });
  return data;
}

export async function getSystemJobs(token: string): Promise<SystemJob[]> {
  const { data } = await api.get<SystemJob[]>(`/api/v1/admin/backups`, {
    headers: { 'X-System-API-Key': token },
  });
  return data;
}

export async function createSystemJob(token: string, payload: CreateSystemJobDto): Promise<SystemJob> {
  const { data } = await api.post<SystemJob>(`/api/v1/admin/backups`, payload, {
    headers: { 'X-System-API-Key': token },
  });
  return data;
}

export async function deleteSnapshot(token: string, snapshotId: string): Promise<{ success: boolean }> {
  const res = await api.delete(`/api/v1/admin/backups/snapshots/${snapshotId}`, {
    headers: { 'X-System-API-Key': token },
  });
  return res.data;
}
