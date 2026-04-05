'use client';

import { useCallback, useMemo } from 'react';
import { useAuthStore } from '@/features/auth/store/authStore';
import { useAuthorizationStore } from '@/features/authorization/store/authorizationStore';
import { normalizePermissionKeys } from '@/features/authorization/permissionRegistry';

export function usePermissions() {
  const user = useAuthStore((state) => state.user);
  const catalogPermissions = useAuthorizationStore((state) => state.catalog?.permissions);

  const grantedPermissions = useMemo(
    () => normalizePermissionKeys(user?.permissions, catalogPermissions),
    [user?.permissions, catalogPermissions],
  );

  const isSuperuser = Boolean(user?.is_superuser);

  const hasPermission = useCallback(
    (permission: string) => isSuperuser || grantedPermissions.includes(permission),
    [grantedPermissions, isSuperuser],
  );

  const hasAllPermissions = useCallback(
    (permissions: readonly string[]) => permissions.every((permission) => hasPermission(permission)),
    [hasPermission],
  );

  const hasAnyPermission = useCallback(
    (permissions: readonly string[]) => permissions.some((permission) => hasPermission(permission)),
    [hasPermission],
  );

  return {
    user,
    grantedPermissions,
    isSuperuser,
    hasPermission,
    hasAllPermissions,
    hasAnyPermission,
  };
}
