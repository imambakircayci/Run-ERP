import api from '@/services/api';
import type { APIResponse, AuthorizationCatalogResponse } from '@/types';

export async function getAuthorizationCatalog(): Promise<AuthorizationCatalogResponse> {
  const { data } = await api.get<APIResponse<AuthorizationCatalogResponse>>('/api/v1/authorization/catalog');
  return data.data!;
}
