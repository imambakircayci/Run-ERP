import { isAxiosError } from 'axios';

type ApiErrBody = {
  message?: string;
  detail?: string | Array<{ msg?: string } | string>;
};

/**
 * Axios + ERP zarfı (`message`) veya FastAPI doğrulama (`detail`) gövdesinden kullanıcı mesajı çıkarır.
 */
export function getApiErrorMessage(error: unknown, fallback = 'İşlem başarısız.'): string {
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
