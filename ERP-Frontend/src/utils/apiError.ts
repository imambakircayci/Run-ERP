import type { AxiosError } from 'axios';

/** Backend APIResponse veya FastAPI validation hata gövdesinden okunabilir metin. */
export function getAxiosErrorMessage(err: unknown, fallback = 'İstek başarısız.'): string {
  const e = err as AxiosError<{ message?: string; detail?: unknown }>;
  const data = e.response?.data;
  if (data && typeof data.message === 'string' && data.message.trim()) {
    return data.message;
  }
  if (data?.detail != null) {
    const d = data.detail;
    if (typeof d === 'string') return d;
    if (Array.isArray(d) && d.length > 0) {
      const first = d[0] as { msg?: string } | undefined;
      if (first?.msg) return first.msg;
    }
  }
  if (e.message) return e.message;
  return fallback;
}
