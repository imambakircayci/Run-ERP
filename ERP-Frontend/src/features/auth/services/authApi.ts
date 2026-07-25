import api from '@/services/api';
import type {
  APIResponse,
  LoginRequest,
  RefreshTokenRequest,
  SignupRequest,
  SignupResponse,
  TokenResponse,
} from '@/types';

export async function login(payload: LoginRequest): Promise<TokenResponse> {
  const { data } = await api.post<APIResponse<TokenResponse>>('/api/v1/auth/login', payload);
  return data.data!;
}

export async function refreshToken(payload: RefreshTokenRequest): Promise<TokenResponse> {
  const { data } = await api.post<APIResponse<TokenResponse>>('/api/v1/auth/refresh', payload);
  return data.data!;
}

export async function signup(payload: SignupRequest): Promise<SignupResponse> {
  const { data } = await api.post<APIResponse<SignupResponse>>('/api/v1/registrations', payload);
  return data.data!;
}

export async function logoutRemote(): Promise<void> {
  try {
    /** Refresh token'ı da gönder → sunucu access + refresh jti'sini denylist'e yazar. */
    const refreshToken =
      typeof window !== 'undefined' ? localStorage.getItem('refreshToken') : null;
    await api.post<APIResponse<null>>(
      '/api/v1/auth/logout',
      refreshToken ? { refresh_token: refreshToken } : {},
    );
  } catch {
    /* Sunucu yanıt vermese bile istemci oturumu kapanır */
  }
}
