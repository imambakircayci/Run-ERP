import api from '@/services/api';
import type { APIResponse, UserResponse } from '@/types';

interface UserCreatePayload {
  email: string;
  password: string;
  full_name: string;
  is_superuser?: boolean;
}

export async function getUsers(): Promise<UserResponse[]> {
  const { data } = await api.get<APIResponse<UserResponse[]>>('/api/v1/users');
  return data.data!;
}

export async function createUser(payload: UserCreatePayload): Promise<UserResponse> {
  const { data } = await api.post<APIResponse<UserResponse>>('/api/v1/users', payload);
  return data.data!;
}

export async function deleteUser(userId: string): Promise<void> {
  await api.delete(`/api/v1/users/${userId}`);
}
