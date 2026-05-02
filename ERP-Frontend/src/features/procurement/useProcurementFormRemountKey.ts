'use client';

import { useLayoutEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

function normalizePath(p: string) {
  const x = (p || '/').replace(/\/$/, '') || '/';
  return x.toLowerCase();
}

/**
 * Rota bazlı ziyaret nesli: sayfa unmount olduğunda +1 (başka sayfaya gidildi).
 * Böylece aynı rota+boş `key` ile tekrar girildiğinde alt form yeni nesil anahtar alır.
 */
const perRouteGeneration: Record<string, number> = {};

/**
 * Satın alma formları: başka ekrandan bu rotaya her yeniden girişte artan sayı.
 * React `useState(0)` sayfa unmount’ta sıfırlandığından sayaç modül düzeyinde tutulur.
 */
export function useProcurementFormRemountKey(routePath: string) {
  const pathname = usePathname();
  const normPath = normalizePath(pathname);
  const normTarget = normalizePath(routePath);
  const targetRef = useRef(normTarget);
  targetRef.current = normTarget;

  const [generation, setGeneration] = useState(() => perRouteGeneration[normTarget] ?? 0);

  useLayoutEffect(() => {
    const t = targetRef.current;
    if (normPath !== t) return undefined;
    setGeneration(perRouteGeneration[t] ?? 0);
    return () => {
      perRouteGeneration[t] = (perRouteGeneration[t] ?? 0) + 1;
    };
  }, [normPath]);

  return generation;
}
