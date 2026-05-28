import api from '@/services/api';
import type { APIResponse } from '@/types';
import type {
  SalesPackageCreatePayload,
  SalesPackageLineInput,
  SalesPackageListFilters,
  SalesPackageListItem,
  SalesPackageRead,
  SalesPackageUpdatePayload,
} from '../types';

const BASE = '/api/v1/sales/packages';

export async function listSalesPackages(filters?: SalesPackageListFilters): Promise<SalesPackageListItem[]> {
  const params: Record<string, string> = {};
  if (filters?.q?.trim()) params.q = filters.q.trim();
  if (filters?.status) params.status = filters.status;
  if (filters?.valid_on) params.valid_on = filters.valid_on;
  const { data } = await api.get<APIResponse<SalesPackageListItem[]>>(BASE, { params });
  return data.data ?? [];
}

export async function getSalesPackage(id: string): Promise<SalesPackageRead> {
  const { data } = await api.get<APIResponse<SalesPackageRead>>(`${BASE}/${encodeURIComponent(id)}`);
  return data.data!;
}

export async function createSalesPackage(body: SalesPackageCreatePayload): Promise<SalesPackageRead> {
  const { data } = await api.post<APIResponse<SalesPackageRead>>(BASE, body);
  return data.data!;
}

export async function updateSalesPackage(
  id: string,
  body: SalesPackageUpdatePayload,
): Promise<SalesPackageRead> {
  const { data } = await api.put<APIResponse<SalesPackageRead>>(`${BASE}/${encodeURIComponent(id)}`, body);
  return data.data!;
}

export async function deleteSalesPackage(id: string): Promise<SalesPackageRead> {
  const { data } = await api.delete<APIResponse<SalesPackageRead>>(`${BASE}/${encodeURIComponent(id)}`);
  return data.data!;
}

export async function activateSalesPackage(id: string): Promise<SalesPackageRead> {
  const { data } = await api.post<APIResponse<SalesPackageRead>>(
    `${BASE}/${encodeURIComponent(id)}/activate`,
  );
  return data.data!;
}

export async function cloneSalesPackage(id: string): Promise<SalesPackageRead> {
  const { data } = await api.post<APIResponse<SalesPackageRead>>(
    `${BASE}/${encodeURIComponent(id)}/clone`,
  );
  return data.data!;
}

export async function previewPackageAutoName(lines: SalesPackageLineInput[]): Promise<string> {
  const { data } = await api.post<APIResponse<{ name: string }>>(`${BASE}/preview-auto-name`, { lines });
  return data.data?.name ?? '';
}
