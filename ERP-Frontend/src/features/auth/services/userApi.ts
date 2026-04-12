import api from '@/services/api';
import type { APIResponse, UserResponse } from '@/types';

export async function getMe(): Promise<UserResponse> {
  const { data } = await api.get<APIResponse<UserResponse>>('/api/v1/users/me');
  return data.data!;
}

export async function changeMyPassword(payload: {
  current_password: string;
  new_password: string;
}): Promise<void> {
  await api.post<APIResponse<null>>('/api/v1/users/me/change-password', payload);
}
