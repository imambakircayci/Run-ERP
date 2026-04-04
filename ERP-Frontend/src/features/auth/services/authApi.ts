import api from '@/services/api';
import type {
  APIResponse,
  LoginRequest,
  RefreshTokenRequest,
  TokenResponse,
  RegistrationCreate,
  RegistrationResponse,
} from '@/types';

export async function login(payload: LoginRequest): Promise<TokenResponse> {
  const { data } = await api.post<APIResponse<TokenResponse>>('/api/v1/auth/login', payload);
  return data.data!;
}

export async function refreshToken(payload: RefreshTokenRequest): Promise<TokenResponse> {
  const { data } = await api.post<APIResponse<TokenResponse>>('/api/v1/auth/refresh', payload);
  return data.data!;
}

export async function registerCompany(payload: RegistrationCreate): Promise<RegistrationResponse> {
  const { data } = await api.post<APIResponse<RegistrationResponse>>(
    '/api/v1/registrations',
    payload,
  );
  return data.data!;
}
