'use client';

/** Full-width: üst [dashboard] layout’da `materialsWorkspace` padding’i sınırlar. */
export default function MaterialsLayout({ children }: { children: React.ReactNode }) {
  /** `min-h-0` + kolon: alt sayfaların `flex-1 overflow-y-auto` ile kayması için şart. `overflow-hidden` ana scroll’u öldürüyordu. */
  return <div className="flex h-full min-h-0 w-full flex-col">{children}</div>;
}
