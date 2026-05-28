'use client';

import { useCallback, useRef, useState } from 'react';
import { previewPackageAutoName } from '../services/packagesApi';
import type { SalesPackageLineInput } from '../types';

/** Otomatik paket adı önizleme (kaydetmeden). Satır değiştikçe çağrılır. */
export function usePackageAutoName() {
  const [previewing, setPreviewing] = useState(false);
  const seq = useRef(0);

  const preview = useCallback(async (lines: SalesPackageLineInput[]): Promise<string> => {
    const valid = lines.filter((l) => l.material_id);
    const myseq = ++seq.current;
    setPreviewing(true);
    try {
      const name = await previewPackageAutoName(valid);
      // Yalnızca en güncel istek sonucu geçerli (yarış koşulu koruması).
      if (myseq !== seq.current) return '';
      return name;
    } catch {
      return '';
    } finally {
      if (myseq === seq.current) setPreviewing(false);
    }
  }, []);

  return { preview, previewing };
}
