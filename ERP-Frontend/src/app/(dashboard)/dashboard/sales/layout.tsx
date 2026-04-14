'use client';

import type { ReactNode } from 'react';

export default function SalesLayout({ children }: { children: ReactNode }) {
  return <div className="mx-auto max-w-7xl px-1 sm:px-0">{children}</div>;
}
