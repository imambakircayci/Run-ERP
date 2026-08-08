import api from '@/services/api';
import type { APIResponse } from '@/types';

/**
 * Destek portalı API katmanı (`/api/v1/admin/support/*`).
 *
 * Admin uçlarının tamamı gibi, admin access JWT'si `X-System-API-Key` başlığıyla
 * gönderilir (bkz. features/admin/services/adminApi.ts).
 */

const keyHeader = (token: string) => ({ headers: { 'X-System-API-Key': token } });

// ── Tipler ──────────────────────────────────────────────────────────────────
export interface SupportTenantOverview {
  id: string;
  name: string;
  slug: string;
  schema_name: string;
  is_active: boolean;
  activity_count: number;
  failed_count: number;
  error_count: number;
  last_activity_at: string | null;
}

export interface SupportTenantUser {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_superuser: boolean;
  is_primary_admin: boolean;
  is_locked: boolean;
  must_change_password: boolean;
  email_verified: boolean;
}

export type SupportActorType = 'user' | 'support' | 'anonymous';

/** Tek bir alanın hangi kurala takıldığı (bkz. app/core/validation_errors.py). */
export interface SupportValidationIssue {
  field: string;
  location: string;
  rule: string;
  message: string;
  /** Türkçeleştirilmiş mesaj varken Pydantic'in özgün metni. */
  raw_message?: string;
  /** Kullanıcının gönderdiği değer — hassas alanlarda `***`. */
  input?: unknown;
}

/** Yapısal hata dökümü: doğrulama hatası veya giriş denemesi bağlamı. */
export interface SupportErrorDetail {
  kind: 'validation' | 'business' | 'login';
  errors?: SupportValidationIssue[];
  truncated?: number;
  attempted_email?: string;
}

export interface SupportActivityItem {
  id: number;
  occurred_at: string;
  request_id: string | null;
  tenant_id: string | null;
  actor_user_id: string | null;
  actor_email: string | null;
  actor_type: SupportActorType;
  impersonator_id: string | null;
  impersonator_email: string | null;
  support_session_id: string | null;
  method: string;
  path: string;
  route_template: string | null;
  status_code: number;
  duration_ms: number | null;
  ip: string | null;
  entity_type: string | null;
  entity_id: string | null;
  error_code: string | null;
  error_message: string | null;
  error_detail: SupportErrorDetail | null;
  /** Kullanıcının bulunduğu ekran yolu (`/dashboard/sales/siparis`). */
  screen_path: string | null;
  /** Menü kataloğundan okuma anında çözülür — kayda yazılmaz. */
  screen_name: string | null;
  process_name: string | null;
  user_agent?: string | null;
  request_body?: Record<string, unknown> | null;
}

export interface SupportErrorItem {
  id: number;
  occurred_at: string;
  request_id: string | null;
  tenant_id: string | null;
  user_id: string | null;
  user_email: string | null;
  source: 'backend' | 'frontend';
  level: string;
  http_status: number | null;
  error_code: string | null;
  exc_type: string | null;
  message: string;
  method: string | null;
  path: string | null;
  fingerprint: string | null;
  /** Hatanın alındığı ekran yolu + kataloğdan çözülmüş süreç/ekran adı. */
  screen_path: string | null;
  screen_name: string | null;
  process_name: string | null;
}

export interface SupportErrorDetail extends SupportErrorItem {
  stack_trace: string | null;
  request_body: Record<string, unknown> | null;
  user_agent: string | null;
  sentry_event_id: string | null;
  related_activity: SupportActivityItem[];
}

export interface SupportErrorGroup {
  fingerprint: string | null;
  occurrences: number;
  first_seen_at: string;
  last_seen_at: string;
  last_error_id: number;
  tenant_count: number;
  exc_type: string | null;
  source: string | null;
  sample_message: string | null;
  sample_path: string | null;
}

export interface SupportTimelineItem {
  kind: 'activity' | 'error';
  occurred_at: string;
  data: SupportActivityItem | SupportErrorItem;
}

export interface SupportSessionItem {
  id: string;
  admin_id: string;
  admin_email: string;
  tenant_id: string;
  target_user_id: string;
  target_email: string;
  reason: string;
  started_at: string;
  expires_at: string;
  ended_at: string | null;
  end_reason: string | null;
  ip: string | null;
  write_count: number;
  is_active: boolean;
}

export interface SupportSessionStartResult {
  session_id: string;
  access_token: string;
  expires_at: string;
  tenant_id: string;
  tenant_name: string;
  target_user_id: string;
  target_email: string;
  target_full_name: string;
}

export interface Paginated<T> {
  items: T[];
  total: number;
  page: number;
  per_page: number;
}

export interface AdminAuditItem {
  id: number;
  occurred_at: string;
  actor_id: string | null;
  actor_email: string | null;
  actor_ip: string | null;
  action: string;
  target_type: string | null;
  target_id: string | null;
  tenant_id: string | null;
  detail: Record<string, unknown> | null;
}

// ── Sorgu parametreleri ─────────────────────────────────────────────────────
export interface ActivityQuery {
  tenant_id?: string;
  user_id?: string;
  request_id?: string;
  support_session_id?: string;
  only_failed?: boolean;
  method?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  per_page?: number;
}

export interface ErrorQuery {
  tenant_id?: string;
  user_id?: string;
  request_id?: string;
  fingerprint?: string;
  source?: string;
  search?: string;
  date_from?: string;
  date_to?: string;
  page?: number;
  per_page?: number;
}

/** Boş/undefined filtreleri düşürür — sunucuya anlamsız parametre gitmesin. */
function clean(params: object): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === '' || value === false) continue;
    out[key] = value;
  }
  return out;
}

// ── Çağrılar ────────────────────────────────────────────────────────────────
export async function getSupportTenants(
  token: string,
  windowHours = 24,
): Promise<SupportTenantOverview[]> {
  const { data } = await api.get<APIResponse<SupportTenantOverview[]>>(
    '/api/v1/admin/support/tenants',
    { params: { window_hours: windowHours }, ...keyHeader(token) },
  );
  return data.data ?? [];
}

export async function getSupportTenantUsers(
  token: string,
  tenantId: string,
): Promise<SupportTenantUser[]> {
  const { data } = await api.get<APIResponse<SupportTenantUser[]>>(
    `/api/v1/admin/support/tenants/${tenantId}/users`,
    keyHeader(token),
  );
  return data.data ?? [];
}

export async function getSupportActivity(
  token: string,
  query: ActivityQuery,
): Promise<Paginated<SupportActivityItem>> {
  const { data } = await api.get<APIResponse<Paginated<SupportActivityItem>>>(
    '/api/v1/admin/support/activity',
    { params: clean(query), ...keyHeader(token) },
  );
  return data.data ?? { items: [], total: 0, page: 1, per_page: 50 };
}

export async function getSupportActivityDetail(
  token: string,
  activityId: number,
): Promise<SupportActivityItem> {
  const { data } = await api.get<APIResponse<SupportActivityItem>>(
    `/api/v1/admin/support/activity/${activityId}`,
    keyHeader(token),
  );
  return data.data!;
}

export async function getSupportErrors(
  token: string,
  query: ErrorQuery,
): Promise<Paginated<SupportErrorItem>> {
  const { data } = await api.get<APIResponse<Paginated<SupportErrorItem>>>(
    '/api/v1/admin/support/errors',
    { params: clean(query), ...keyHeader(token) },
  );
  return data.data ?? { items: [], total: 0, page: 1, per_page: 50 };
}

export async function getSupportErrorGroups(
  token: string,
  params: { tenant_id?: string; window_hours?: number; limit?: number } = {},
): Promise<SupportErrorGroup[]> {
  const { data } = await api.get<APIResponse<SupportErrorGroup[]>>(
    '/api/v1/admin/support/error-groups',
    { params: clean(params), ...keyHeader(token) },
  );
  return data.data ?? [];
}

export async function getSupportErrorDetail(
  token: string,
  errorId: number,
): Promise<SupportErrorDetail> {
  const { data } = await api.get<APIResponse<SupportErrorDetail>>(
    `/api/v1/admin/support/errors/${errorId}`,
    keyHeader(token),
  );
  return data.data!;
}

export async function getSupportTimeline(
  token: string,
  params: {
    tenant_id?: string;
    user_id?: string;
    request_id?: string;
    date_from?: string;
    date_to?: string;
    limit?: number;
  },
): Promise<SupportTimelineItem[]> {
  const { data } = await api.get<APIResponse<SupportTimelineItem[]>>(
    '/api/v1/admin/support/timeline',
    { params: clean(params), ...keyHeader(token) },
  );
  return data.data ?? [];
}

export async function getSupportSessions(
  token: string,
  params: { tenant_id?: string; admin_id?: string; active_only?: boolean; limit?: number } = {},
): Promise<SupportSessionItem[]> {
  const { data } = await api.get<APIResponse<SupportSessionItem[]>>(
    '/api/v1/admin/support/sessions',
    { params: clean(params), ...keyHeader(token) },
  );
  return data.data ?? [];
}

/** Destek oturumu açar. Step-up gerekirse `withStepUp` sarmalayıcısıyla çağrılmalı. */
export async function startSupportSession(
  token: string,
  payload: { tenant_id: string; target_user_id: string; reason: string },
): Promise<SupportSessionStartResult> {
  const { data } = await api.post<APIResponse<SupportSessionStartResult>>(
    '/api/v1/admin/support/sessions',
    payload,
    keyHeader(token),
  );
  return data.data!;
}

export async function endSupportSession(
  token: string,
  sessionId: string,
): Promise<SupportSessionItem> {
  const { data } = await api.delete<APIResponse<SupportSessionItem>>(
    `/api/v1/admin/support/sessions/${sessionId}`,
    keyHeader(token),
  );
  return data.data!;
}

export async function getAdminAudit(
  token: string,
  params: {
    actor_id?: string;
    tenant_id?: string;
    action?: string;
    date_from?: string;
    date_to?: string;
    page?: number;
    per_page?: number;
  } = {},
): Promise<Paginated<AdminAuditItem>> {
  const { data } = await api.get<APIResponse<Paginated<AdminAuditItem>>>(
    '/api/v1/admin/audit',
    { params: clean(params), ...keyHeader(token) },
  );
  return data.data ?? { items: [], total: 0, page: 1, per_page: 50 };
}
