'use client';

import { useCallback, useEffect, useState } from 'react';
import { listSalesPackages } from '../services/packagesApi';
import type { SalesPackageListFilters, SalesPackageListItem } from '../types';

/** Satış paketi listesi (filtreli). react-query yok — projedeki useState/useEffect kalıbı. */
export function useSalesPackages(filters: SalesPackageListFilters) {
  const [items, setItems] = useState<SalesPackageListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const { q, status, valid_on } = filters;

  const reload = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const rows = await listSalesPackages({ q, status, valid_on });
      setItems(rows);
    } catch {
      setItems([]);
      setError('Paket listesi yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, [q, status, valid_on]);

  useEffect(() => {
    void reload();
  }, [reload]);

  return { items, loading, error, reload };
}
