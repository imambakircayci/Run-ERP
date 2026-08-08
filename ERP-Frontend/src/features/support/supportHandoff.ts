import { useAuthStore } from '@/features/auth/store/authStore';

/**
 * Admin portalından tenant arayüzüne destek oturumu devri.
 *
 * Admin "Kullanıcı olarak bağlan" dediğinde backend bir `support_access` token'ı üretir;
 * bu token yeni sekmede açılan tenant arayüzüne taşınmalıdır. Taşıma **sessionStorage**
 * ile yapılır, URL ile DEĞİL: URL'ler tarayıcı geçmişine, sunucu ve proxy loglarına
 * düşer — kısa ömürlü de olsa bir oturum anahtarı oraya yazılmamalı.
 *
 * Devir tek kullanımlıktır: okunduğu anda silinir.
 */

const HANDOFF_KEY = 'supportHandoff';

export interface SupportHandoff {
  token: string;
  sessionId: string;
  tenantId: string;
  tenantName: string;
  targetEmail: string;
  expiresAt: string;
  /**
   * Bağlanınca doğrudan açılacak ekran. Hata kaydından gelindiğinde kullanıcının
   * hatayı aldığı ekrandır — destek personeli sorunu bulunduğu yerde görür.
   * Verilmezse `/dashboard` açılır.
   */
  targetPath?: string;
}

/** Devirle açılacak ekranı güvenli bir uygulama-içi yola indirger. */
export function safeTargetPath(path: string | null | undefined): string {
  const value = (path ?? '').trim();
  // Yalnız tek eğik çizgiyle başlayan göreli yollar: `//host` ve `http://…` açık
  // yönlendirme (open redirect) olurdu.
  if (!value.startsWith('/') || value.startsWith('//')) return '/dashboard';

  const [pathname, query] = value.split('?');
  if (!query) return pathname;

  /**
   * Maskelenmiş parametreler (`token=***`) kayıtta gizlilik için tutulur ama
   * gezinirken taşınmaz: gerçek değeri olmayan bir parametre hedef ekranı
   * yanıltmaktan başka işe yaramaz.
   */
  const kept = query
    .split('&')
    .filter((pair) => pair && !pair.endsWith('=***'));

  return kept.length > 0 ? `${pathname}?${kept.join('&')}` : pathname;
}

export function stageSupportHandoff(payload: SupportHandoff): void {
  if (typeof window === 'undefined') return;
  sessionStorage.setItem(HANDOFF_KEY, JSON.stringify(payload));
}

/**
 * Tenant arayüzü açılışında çağrılır: bekleyen bir devir varsa oturumu kurar.
 * Dönen değer: devir tüketildi mi (tüketildiyse sessiz token yenilemeye gerek yok).
 */
export function consumeSupportHandoff(): SupportHandoff | null {
  if (typeof window === 'undefined') return null;

  const raw = sessionStorage.getItem(HANDOFF_KEY);
  if (!raw) return null;
  sessionStorage.removeItem(HANDOFF_KEY);

  try {
    const handoff = JSON.parse(raw) as SupportHandoff;
    if (!handoff?.token) return null;

    // Destek token'ının refresh'i YOKTUR; boş refresh ile bellekte oturum kurulur.
    // e-posta doğrulama bayrağı true verilir ki destek, kullanıcının doğrulama
    // ekranında takılmasın (backend zaten bu kapıyı destek için atlar).
    useAuthStore.getState().setAuth(handoff.token, '', false, true);
    return handoff;
  } catch {
    return null;
  }
}
