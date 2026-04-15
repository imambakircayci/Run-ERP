import { useEffect, useRef } from 'react';

/**
 * Admin onayı / ödeme sonrası müşteri ekranının yenilenmesini beklemeden güncellenmesi için
 * lisans özetini periyodik yeniler (WebSocket yokken hafif çözüm).
 */
export function useLicenseStatePoll(load: () => void | Promise<void>, enabled: boolean, intervalMs = 8000) {
  const loadRef = useRef(load);

  useEffect(() => {
    loadRef.current = load;
  }, [load]);

  useEffect(() => {
    if (!enabled) return;
    const id = window.setInterval(() => {
      void loadRef.current();
    }, intervalMs);
    return () => window.clearInterval(id);
  }, [enabled, intervalMs]);
}
