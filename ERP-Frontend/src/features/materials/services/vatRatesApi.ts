import api from '@/services/api';
import type { APIResponse, TurkeyVatRateOption } from '@/types';

export async function listTurkeyVatRates(): Promise<TurkeyVatRateOption[]> {
  const { data } = await api.get<APIResponse<TurkeyVatRateOption[]>>('/api/v1/vat-rates');
  return data.data ?? [];
}
