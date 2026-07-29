import { isAxiosError, type AxiosError } from 'axios';

type ApiErrBody = {
  message?: string;
  detail?: string | Array<{ msg?: string } | string>;
  request_id?: string;
};

/** Interceptor'ın hataya iliştirdiği korelasyon kimliği (bkz. services/api.ts). */
export type ErrorWithRequestId = AxiosError & { requestId?: string };

/**
 * Sunucunun bu isteğe verdiği korelasyon kimliği ("destek kodu").
 *
 * Sıra: interceptor'ın iliştirdiği alan → `X-Request-Id` başlığı → hata gövdesindeki
 * `request_id`. Kullanıcı bu kodu destek talebinde verdiğinde admin portalda isteğin
 * tamamına (gövde, hata, stack trace) tek aramayla ulaşılır.
 */
export function getSupportCode(error: unknown): string | null {
  if (!isAxiosError(error)) return null;

  const attached = (error as ErrorWithRequestId).requestId;
  if (attached) return attached;

  const header = error.response?.headers?.['x-request-id'];
  if (typeof header === 'string' && header.trim()) return header.trim();

  const body = error.response?.data as ApiErrBody | undefined;
  if (body && typeof body.request_id === 'string' && body.request_id.trim()) {
    return body.request_id.trim();
  }
  return null;
}

/** Destek kodu yalnız SUNUCU kaynaklı hatalarda anlamlı; iş kuralı 4xx'lerinde gürültü olur. */
function shouldShowSupportCode(error: unknown): boolean {
  if (!isAxiosError(error)) return false;
  const status = error.response?.status;
  if (status === undefined) return false; // ağ/timeout hatası — sunucuya ulaşılamadı
  return status >= 500;
}

/**
 * Axios + ERP zarfı (`message`) veya FastAPI doğrulama (`detail`) gövdesinden kullanıcı mesajı çıkarır.
 * Sunucu hatalarında (5xx) mesajın sonuna destek kodu eklenir.
 */
export function getApiErrorMessage(error: unknown, fallback = 'İşlem başarısız.'): string {
  const base = extractMessage(error, fallback);
  if (!shouldShowSupportCode(error)) return base;

  const code = getSupportCode(error);
  return code ? `${base} (Destek kodu: ${code})` : base;
}

function extractMessage(error: unknown, fallback: string): string {
  if (isAxiosError(error) && error.response?.data && typeof error.response.data === 'object') {
    const d = error.response.data as ApiErrBody;
    if (typeof d.message === 'string' && d.message.trim()) return d.message.trim();
    if (typeof d.detail === 'string' && d.detail.trim()) return d.detail.trim();
    if (Array.isArray(d.detail) && d.detail.length > 0) {
      const first = d.detail[0];
      if (typeof first === 'string') return first;
      if (first && typeof first === 'object' && typeof first.msg === 'string') return first.msg;
    }
  }
  if (error instanceof Error) {
    const m = error.message ?? '';
    if (m && !/^Request failed with status code \d+$/i.test(m)) return m;
  }
  return fallback;
}

/** Eski ad; `getApiErrorMessage` ile aynı. */
export function getAxiosErrorMessage(error: unknown, fallback = 'İşlem başarısız.'): string {
  return getApiErrorMessage(error, fallback);
}
