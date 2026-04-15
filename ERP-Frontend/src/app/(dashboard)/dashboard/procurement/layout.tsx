'use client';

import type { ReactNode } from 'react';

export default function ProcurementLayout({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-6xl bg-white">{children}</div>;
}
