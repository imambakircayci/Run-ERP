import type { Metadata } from 'next';
import { Geist, Geist_Mono, Inter, JetBrains_Mono, Plus_Jakarta_Sans } from 'next/font/google';
import QueryProvider from '@/components/providers/QueryProvider';
import './globals.css';

const geist = Geist({
  variable: '--font-geist-sans',
  subsets: ['latin'],
  weight: ['300', '400', '500', '600', '700'],
});

const geistMono = Geist_Mono({
  variable: '--font-geist-mono',
  subsets: ['latin'],
  weight: ['400', '500', '600'],
});

const plusJakarta = Plus_Jakarta_Sans({
  variable: '--font-plus-jakarta',
  subsets: ['latin'],
  weight: ['400', '500', '600', '700'],
});

const inter = Inter({
  variable: '--font-inter',
  subsets: ['latin'],
  weight: ['400', '500', '600'],
});

const jetBrainsMono = JetBrains_Mono({
  variable: '--font-jetbrains-mono',
  subsets: ['latin'],
  weight: ['400', '500'],
});

export const metadata: Metadata = {
  title: {
    default: 'RUN ERP',
    template: '%s | RUN ERP',
  },
  description: 'Kurumsal görünümlü, modern ve merkezi operasyon deneyimi sunan ERP platformu.',
};

import { headers } from 'next/headers';

export default async function RootLayout({ children }: Readonly<{ children: React.ReactNode }>) {
  const headersList = await headers();
  const nonce = headersList.get('x-nonce') || undefined;
  
  return (
    <html lang="tr" className={`${geist.variable} ${geistMono.variable} ${plusJakarta.variable} ${inter.variable} ${jetBrainsMono.variable} h-full antialiased`}>
      <body className="min-h-full flex flex-col text-text-heading">
        <QueryProvider>{children}</QueryProvider>
      </body>
    </html>
  );
}
