'use client';

/** Full-width: üst [dashboard] layout’da `materialsWorkspace` padding’i sınırlar. */
export default function MaterialsLayout({ children }: { children: React.ReactNode }) {
  return <div className="h-full min-h-0 w-full overflow-hidden">{children}</div>;
}
