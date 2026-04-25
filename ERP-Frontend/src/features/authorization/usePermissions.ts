import { useCallback } from 'react';

/** Uygulamada rol/izin kontrolü yok; her zaman erişim verilir. */
export function usePermissions() {
  const hasAllPermissions = useCallback((_keys: string[]) => true, []);
  const hasAnyPermission = useCallback((_keys: string[]) => true, []);
  return { hasAllPermissions, hasAnyPermission };
}
