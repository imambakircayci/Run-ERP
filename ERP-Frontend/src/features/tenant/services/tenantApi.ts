import api from '@/services/api';
import type { APIResponse, TenantCurrentSummary } from '@/types';

export async function getCurrentTenantSummary(): Promise<TenantCurrentSummary> {
  const { data } = await api.get<APIResponse<TenantCurrentSummary>>('/api/v1/tenants/current-summary');
  return data.data!;
}
