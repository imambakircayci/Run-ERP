import api from '@/services/api';
import type { APIResponse, NavigationCatalogResponse } from '@/types';

export async function getNavigationCatalog(): Promise<NavigationCatalogResponse> {
  const { data } = await api.get<APIResponse<NavigationCatalogResponse>>('/api/v1/authorization/catalog');
  return data.data!;
}
