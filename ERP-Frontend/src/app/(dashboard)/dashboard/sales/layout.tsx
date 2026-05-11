'use client';

import type { ReactNode } from 'react';

export default function SalesLayout({ children }: { children: ReactNode }) {
  return <div className="mx-auto w-full max-w-7xl space-y-6 px-1 sm:px-0">{children}</div>;
}
