import { Geist, Geist_Mono } from 'next/font/google';
import '@/features/e-belge/eBelgeScreens.css';

/** e-Belge ekranları — HTML mock'u ile birebir tipografi (Geist / Geist Mono). */
const ebGeist = Geist({
  subsets: ['latin'],
  variable: '--eb-font-geist',
  display: 'swap',
});

const ebGeistMono = Geist_Mono({
  subsets: ['latin'],
  variable: '--eb-font-geist-mono',
  display: 'swap',
});

export function EbVisualFontRoot({ children }: { children: React.ReactNode }) {
  return <div className={`${ebGeist.variable} ${ebGeistMono.variable} eb-visual-root flex h-full min-h-0 flex-col`}>{children}</div>;
}
