'use client';

export default function CariLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-6xl">{children}</div>
  );
}
