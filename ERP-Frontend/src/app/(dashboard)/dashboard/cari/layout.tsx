'use client';

/**
 * Cari modülü layout — HTML mock'la birebir tam genişlik.
 *
 * Tüm cari ekranları (liste, detay, yeni, yeni fiş, fiş kayıtları, yaşlandırma vb.)
 * dashboard layout'undaki `fullWidthWorkspace` bayrağıyla zaten `p-0` ana alana
 * yerleştiriliyor; burada da herhangi bir `mx-auto max-w-*` wrapper'ı koymuyoruz.
 * Sayfalar kendi padding'ini (px-4 py-4 ... sm:px-6 lg:px-8) içeride veriyor.
 */
export default function CariLayout({ children }: { children: React.ReactNode }) {
  return <div className="min-h-0 w-full min-w-0 max-w-none">{children}</div>;
}
