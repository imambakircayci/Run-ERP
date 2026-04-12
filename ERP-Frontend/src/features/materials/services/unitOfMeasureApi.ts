import api from '@/services/api';
import type {
  APIResponse,
  UnitOfMeasureCreatePayload,
  UnitOfMeasurePatchPayload,
  UnitOfMeasureResponse,
} from '@/types';

export async function listUnitsOfMeasure(): Promise<UnitOfMeasureResponse[]> {
  const { data } = await api.get<APIResponse<UnitOfMeasureResponse[]>>('/api/v1/units-of-measure');
  return data.data ?? [];
}

export async function createUnitOfMeasure(
  payload: UnitOfMeasureCreatePayload,
): Promise<UnitOfMeasureResponse> {
  const { data } = await api.post<APIResponse<UnitOfMeasureResponse>>(
    '/api/v1/units-of-measure',
    payload,
  );
  return data.data!;
}

export async function patchUnitOfMeasure(
  unitId: string,
  payload: UnitOfMeasurePatchPayload,
): Promise<UnitOfMeasureResponse> {
  const { data } = await api.patch<APIResponse<UnitOfMeasureResponse>>(
    `/api/v1/units-of-measure/${unitId}`,
    payload,
  );
  return data.data!;
}
