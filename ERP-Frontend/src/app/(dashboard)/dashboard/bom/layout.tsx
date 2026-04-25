'use client';

export default function BomLayout({ children }: { children: React.ReactNode }) {
  return <div className="w-full min-w-0 max-w-full">{children}</div>;
}
