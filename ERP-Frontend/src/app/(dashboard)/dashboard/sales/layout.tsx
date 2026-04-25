'use client';

import type { ReactNode } from 'react';

/** Full-width: üst [dashboard] layout’da `fullWidthWorkspace` (sales) padding’i sınırlar. */
export default function SalesLayout({ children }: { children: ReactNode }) {
  return <div className="h-full min-h-0 w-full overflow-hidden">{children}</div>;
}
