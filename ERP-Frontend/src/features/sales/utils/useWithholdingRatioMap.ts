import { useEffect, useState } from 'react';
import { listWithholdingCodes } from '@/features/materials/services/withholdingCodeApi';

/**
 * KDV tevkifat kodu → oran (kesir) haritası. Oran = `rate_numerator / 10` (backend
 * `app.core.withholding_codes` ile birebir). Satış ekranlarında satırın malzemesindeki
 * `withholding_tax_code`'u ödenecek-tutar hesabı için orana çevirmekte kullanılır.
 *
 * Katalog yüklenemezse boş harita döner (tevkifat gösterilmez, mevcut davranış korunur).
 */
export function useWithholdingRatioMap(): Record<string, number> {
  const [map, setMap] = useState<Record<string, number>>({});
  useEffect(() => {
    let cancelled = false;
    listWithholdingCodes()
      .then((codes) => {
        if (cancelled) return;
        const next: Record<string, number> = {};
        for (const c of codes) {
          if (c.code && Number.isFinite(c.rate_numerator)) next[c.code] = c.rate_numerator / 10;
        }
        setMap(next);
      })
      .catch(() => {
        /* katalog yüklenemedi — tevkifat gösterilmez (sessiz düşüş) */
      });
    return () => {
      cancelled = true;
    };
  }, []);
  return map;
}
