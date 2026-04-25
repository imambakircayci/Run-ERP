import { Instrument_Sans, Instrument_Serif, JetBrains_Mono } from 'next/font/google';
import '@/features/procurement/purchaseRequisitionScreens.css';

const prSans = Instrument_Sans({
  subsets: ['latin'],
  variable: '--pr-font-sans',
  display: 'swap',
});

const prSerif = Instrument_Serif({
  weight: '400',
  style: ['normal', 'italic'],
  subsets: ['latin'],
  variable: '--pr-font-serif',
  display: 'swap',
});

const prMono = JetBrains_Mono({
  subsets: ['latin'],
  variable: '--pr-font-mono',
  display: 'swap',
});

export function PrVisualFontRoot({ children }: { children: React.ReactNode }) {
  return (
    <div className={`${prSans.variable} ${prSerif.variable} ${prMono.variable} pr-visual-root`}>{children}</div>
  );
}
