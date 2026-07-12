'use client';

import { useState } from 'react';
import type { AxiosError } from 'axios';
import type { APIResponse } from '@/types';
import {
  activateSalesPackage,
  cloneSalesPackage,
  createSalesPackage,
  deleteSalesPackage,
  updateSalesPackage,
} from '../services/packagesApi';
import type { SalesPackageCreatePayload, SalesPackageUpdatePayload } from '../types';

function apiErrorMessage(err: unknown, fallback: string): string {
  const ax = err as AxiosError<APIResponse>;
  return ax?.response?.data?.message ?? fallback;
}

/** Paket create/update/clone/activate/delete mutasyonları + busy/error durumu. */
export function usePackageMutations() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function run<T>(fn: () => Promise<T>, fallback: string): Promise<T> {
    setBusy(true);
    setError('');
    try {
      return await fn();
    } catch (err) {
      const msg = apiErrorMessage(err, fallback);
      setError(msg);
      throw err;
    } finally {
      setBusy(false);
    }
  }

  return {
    busy,
    error,
    setError,
    create: (body: SalesPackageCreatePayload) => run(() => createSalesPackage(body), 'Paket oluşturulamadı.'),
    update: (id: string, body: SalesPackageUpdatePayload) =>
      run(() => updateSalesPackage(id, body), 'Paket güncellenemedi.'),
    clone: (id: string) => run(() => cloneSalesPackage(id), 'Paket kopyalanamadı.'),
    activate: (id: string) => run(() => activateSalesPackage(id), 'Paket aktifleştirilemedi.'),
    remove: (id: string) => run(() => deleteSalesPackage(id), 'Paket pasife alınamadı.'),
  };
}
