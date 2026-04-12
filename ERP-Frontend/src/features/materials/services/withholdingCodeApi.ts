import api from '@/services/api';
import type { APIResponse, WithholdingCodeOption } from '@/types';

export async function listWithholdingCodes(): Promise<WithholdingCodeOption[]> {
  const { data } = await api.get<APIResponse<WithholdingCodeOption[]>>('/api/v1/withholding-codes');
  return data.data ?? [];
}

export async function patchWithholdingCode(
  code: string,
  is_enabled: boolean,
): Promise<WithholdingCodeOption> {
  const { data } = await api.patch<APIResponse<WithholdingCodeOption>>(
    `/api/v1/withholding-codes/${encodeURIComponent(code)}`,
    { is_enabled },
  );
  return data.data!;
}
