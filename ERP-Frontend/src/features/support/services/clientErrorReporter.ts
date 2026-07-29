import api from '@/services/api';
import { useAuthStore } from '@/features/auth/store/authStore';

/**
 * Ön yüz hatalarını `POST /api/v1/client-errors` ile sunucuya bildirir.
 *
 * Tarayıcıda patlayan bir React hatası bugüne kadar yalnız kullanıcının konsolunda
 * kalıyordu; artık destek portalında sunucu hatalarıyla aynı zaman çizelgesinde görünür.
 *
 * Kurallar:
 *  - Oturum yoksa bildirilmez (uç kimlik doğrulaması ister),
 *  - aynı hata kısa aralıkta tekrar tekrar gönderilmez,
 *  - sayfa ömrü boyunca gönderim sayısı sınırlıdır (döngüye giren bileşen koruması),
 *  - bildirim başarısız olursa SESSİZCE yutulur — hata raporlaması yeni hata üretmemeli.
 */

const DEDUPE_WINDOW_MS = 30_000;
const MAX_REPORTS_PER_PAGE_LOAD = 10;

const recentlyReported = new Map<string, number>();
let reportCount = 0;

export interface ClientErrorReport {
  error: unknown;
  /** Hatanın çıktığı ekran/bileşen — destek konsolunda gruplama anahtarı. */
  component?: string;
  /** İlgili sunucu isteğinin destek kodu (varsa) — iki kayıt aynı satırda görünür. */
  requestId?: string;
  extra?: Record<string, unknown>;
}

function messageOf(error: unknown): string {
  if (error instanceof Error) return error.message || error.name;
  if (typeof error === 'string') return error;
  try {
    return JSON.stringify(error).slice(0, 500);
  } catch {
    return 'Bilinmeyen ön yüz hatası';
  }
}

function stackOf(error: unknown): string | undefined {
  if (error instanceof Error && error.stack) return error.stack.slice(0, 20_000);
  return undefined;
}

/** Aynı hatayı tekrar tekrar göndermemek için kaba bir imza. */
function signatureOf(message: string, component?: string): string {
  return `${component ?? ''}|${message.slice(0, 200)}`;
}

function shouldReport(signature: string): boolean {
  if (reportCount >= MAX_REPORTS_PER_PAGE_LOAD) return false;

  const now = Date.now();
  const last = recentlyReported.get(signature);
  if (last !== undefined && now - last < DEDUPE_WINDOW_MS) return false;

  recentlyReported.set(signature, now);
  return true;
}

export function reportClientError({
  error,
  component,
  requestId,
  extra,
}: ClientErrorReport): void {
  if (typeof window === 'undefined') return;
  // Uç kimlik doğrulaması ister; oturumsuz kullanıcının hatası bildirilemez.
  if (!useAuthStore.getState().token) return;

  const message = messageOf(error);
  if (!message) return;
  if (!shouldReport(signatureOf(message, component))) return;

  reportCount += 1;

  void api
    .post('/api/v1/client-errors', {
      message,
      stack: stackOf(error),
      path: window.location.pathname,
      request_id: requestId,
      component,
      extra,
    })
    .catch(() => {
      /* Hata raporlaması sessizdir: yeni bir hata zinciri başlatmamalı. */
    });
}

/** Testler için sayaç/dedupe durumunu sıfırlar. */
export function resetClientErrorReporter(): void {
  recentlyReported.clear();
  reportCount = 0;
}
