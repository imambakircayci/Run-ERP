'use client';

import { useEffect, useState } from 'react';
import {
  fetchTurkeyProvinces,
  type TurkeyProvince,
} from '@/features/partners/services/turkeyGeo';

export function useTurkeyProvinces(enabled: boolean) {
  const [provinces, setProvinces] = useState<TurkeyProvince[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError(null);
      fetchTurkeyProvinces()
        .then((data) => {
          if (!cancelled) setProvinces(data);
        })
        .catch((e: unknown) => {
          if (!cancelled) setError(e instanceof Error ? e.message : 'Yükleme hatası');
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [enabled]);

  return { provinces, loading, error };
}
