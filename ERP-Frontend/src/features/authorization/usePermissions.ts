import { useCallback, useMemo } from 'react';
import { useAuthStore } from '@/features/auth/store/authStore';

export function usePermissions() {
  const user = useAuthStore((s) => s.user);

  const granted = useMemo(() => {
    const raw = user?.permissions ?? [];
    return new Set(raw.map((k) => k.trim()).filter(Boolean));
  }, [user?.permissions]);

  const isSuper = Boolean(user?.is_superuser);

  const hasAllPermissions = useCallback(
    (keys: string[]) => {
      if (isSuper) return true;
      if (!keys.length) return true;
      return keys.every((k) => granted.has(k.trim()));
    },
    [granted, isSuper],
  );

  const hasAnyPermission = useCallback(
    (keys: string[]) => {
      if (isSuper) return true;
      if (!keys.length) return true;
      return keys.some((k) => granted.has(k.trim()));
    },
    [granted, isSuper],
  );

  return { hasAllPermissions, hasAnyPermission };
}
