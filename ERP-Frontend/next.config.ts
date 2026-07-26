import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextConfig } from 'next';

const configDir = path.dirname(fileURLToPath(import.meta.url));

/** Docker’da backend servis adı; yerel geliştirme için 127.0.0.1:8000. */
const apiProxyTarget = process.env.API_PROXY_TARGET ?? 'http://127.0.0.1:8000';

const isDev = process.env.NODE_ENV === 'development';

/**
 * Content-Security-Policy — nonce'suz (statik) yaklaşım.
 * Bu Next sürümünde nonce'lu CSP tüm sayfaları dinamik render'a zorlar (statik
 * optimizasyon/CDN önbelleği kapanır). ERP performansını bozmamak için nonce'suz,
 * kırıcı olmayan politika kullanıyoruz; yine de dış kaynak enjeksiyonu, clickjacking
 * ve MIME sniffing'i engeller. Daha katı nonce'lu CSP ileride proxy.ts ile eklenebilir.
 *
 * Dev: HMR için ws: ve React debug için 'unsafe-eval' gerekir; prod'da ikisi de yok.
 * NOT: Site HTTPS'e geçince `upgrade-insecure-requests` eklenmeli (şu an HTTP olduğundan hariç).
 */
const csp = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${isDev ? " 'unsafe-eval'" : ''}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  `connect-src 'self'${isDev ? ' ws: wss:' : ''}`,
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join('; ');

const securityHeaders = [
  { key: 'Content-Security-Policy', value: csp },
  // frame-ancestors ile örtüşür; eski tarayıcılar için de bırakıyoruz (clickjacking).
  { key: 'X-Frame-Options', value: 'DENY' },
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Permissions-Policy', value: 'camera=(), microphone=(), geolocation=(), browsing-topics=()' },
  // HTTP üzerinde tarayıcı yok sayar; HTTPS'e geçilince otomatik devreye girer (forward-ready).
  { key: 'Strict-Transport-Security', value: 'max-age=31536000; includeSubDomains' },
];

const nextConfig: NextConfig = {
  output: 'standalone',
  // Teknoloji sızıntısını azalt: `X-Powered-By: Next.js` başlığını kaldır.
  poweredByHeader: false,
  turbopack: {
    root: configDir,
  },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
  async rewrites() {
    // GÜVENLİK (Y1): Bu rewrite Next sunucusunu bir /api proxy'sine çevirir. Prod'da tüm
    // /api trafiği nginx (`location /api/`) üzerinden backend'e gider — Next hiç devreye
    // girmez; rewrite'ı prod'da AÇIK bırakmak nginx'i (rate-limit + güvenlik başlıkları +
    // güvenilir X-Real-IP) atlatan bir yan kapı oluşturur. Bu yüzden yalnız geliştirmede
    // (backend'e nginx'siz erişim gerekli) etkin; prod build'de kapalı.
    if (isDev) {
      return [{ source: '/api/:path*', destination: `${apiProxyTarget}/api/:path*` }];
    }
    return [];
  },
};

export default nextConfig;
