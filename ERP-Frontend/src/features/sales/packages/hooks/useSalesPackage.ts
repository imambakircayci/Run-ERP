'use client';

import { useCallback, useEffect, useState } from 'react';
import { getSalesPackage } from '../services/packagesApi';
import type { SalesPackageRead } from '../types';

/** Tekil satış paketi detayı. `id` null ise (yeni kayıt) hiçbir şey yüklemez. */
export function useSalesPackage(id: string | null) {
  const [data, setData] = useState<SalesPackageRead | null>(null);
  const [loading, setLoading] = useState<boolean>(!!id);
  const [error, setError] = useState('');

  const reload = useCallback(async () => {
    if (!id) {
      setData(null);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      setData(await getSalesPackage(id));
    } catch {
      setData(null);
      setError('Paket bulunamadı veya yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [id]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { data, loading, error, reload };
}
