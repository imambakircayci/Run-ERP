import api from '@/services/api';
import type { APIResponse, TokenResponse, UserResponse } from '@/types';

export async function getMe(): Promise<UserResponse> {
  const { data } = await api.get<APIResponse<UserResponse>>('/api/v1/users/me');
  return data.data!;
}

/** Şifre değiştirir; sunucu DİĞER oturumları düşürür ve mevcut istemci için taze token döner. */
export async function changeMyPassword(payload: {
  current_password: string;
  new_password: string;
}): Promise<TokenResponse> {
  const { data } = await api.post<APIResponse<TokenResponse>>(
    '/api/v1/users/me/change-password',
    payload,
  );
  return data.data!;
}

/** Diğer tüm cihaz/oturumları kapatır; mevcut istemci için taze token döner. */
export async function logoutAllSessions(): Promise<TokenResponse> {
  const { data } = await api.post<APIResponse<TokenResponse>>(
    '/api/v1/users/me/logout-all-sessions',
    {},
  );
  return data.data!;
}

export async function patchMyUiLayout(payload: {
  sections: Record<string, { pinned_route_ids: string[] }>;
}): Promise<UserResponse> {
  const { data } = await api.patch<APIResponse<UserResponse>>('/api/v1/users/me/ui-layout', payload);
  if (!data.data) {
    throw new Error(data.message || 'Arayüz düzeni güncellenemedi.');
  }
  return data.data;
}

// ── Favori uygulamalar ─────────────────────────────────────────────

export async function updateMyFavorites(routeIds: string[]): Promise<UserResponse> {
  const { data } = await api.put<APIResponse<UserResponse>>('/api/v1/users/me/favorites', {
    favorite_route_ids: routeIds,
  });
  if (!data.data) {
    throw new Error(data.message || 'Favori uygulamalar güncellenemedi.');
  }
  return data.data;
}

// ── Notes ──────────────────────────────────────────────────────────

export type NotePage = { id: string; title: string; content: string };
export type NotesPayload = { pages: NotePage[] };

export async function getMyNotes(): Promise<NotesPayload> {
  const { data } = await api.get<APIResponse<NotesPayload>>('/api/v1/users/me/notes');
  return data.data ?? { pages: [] };
}

export async function saveMyNotes(payload: NotesPayload): Promise<NotesPayload> {
  const { data } = await api.put<APIResponse<NotesPayload>>('/api/v1/users/me/notes', payload);
  return data.data ?? payload;
}

// ── Tasks ──────────────────────────────────────────────────────────

export type TaskLane = 'assigned' | 'in_progress' | 'delayed' | 'completed';
export type TaskPriority = 'high' | 'medium' | 'low';

export type TaskItem = {
  id: string;
  text: string;
  done: boolean;
  date: string;
  lane?: TaskLane | null;
  priority?: TaskPriority | null;
};
export type TasksPayload = { tasks: TaskItem[] };

export async function getMyTasks(): Promise<TasksPayload> {
  const { data } = await api.get<APIResponse<TasksPayload>>('/api/v1/users/me/tasks');
  return data.data ?? { tasks: [] };
}

export async function saveMyTasks(payload: TasksPayload): Promise<TasksPayload> {
  const { data } = await api.put<APIResponse<TasksPayload>>('/api/v1/users/me/tasks', payload);
  return data.data ?? payload;
}
