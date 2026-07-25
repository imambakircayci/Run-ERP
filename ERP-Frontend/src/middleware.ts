import { NextResponse } from 'next/server'
import type { NextRequest } from 'next/server'

export function middleware(request: NextRequest) {
  // Rastgele bir nonce oluştur
  const nonce = Buffer.from(crypto.randomUUID()).toString('base64')
  
  // CSP Kuralı (Strict CSP)
  // script-src için 'unsafe-inline' KULLANILMIYOR, yerine nonce kullanılıyor.
  // style-src için 'unsafe-inline' ZORUNLU (Next.js & Tailwind css-in-js yapısı gereği).
  const cspHeader = `
    default-src 'self';
    script-src 'self' 'nonce-${nonce}' 'strict-dynamic' https://cdn.jsdelivr.net;
    style-src 'self' 'unsafe-inline' https://cdn.jsdelivr.net https://fonts.googleapis.com;
    img-src 'self' data: blob:;
    font-src 'self' data: https://fonts.gstatic.com;
    connect-src 'self' http://localhost http://127.0.0.1 http://localhost:3000 http://127.0.0.1:3000;
    object-src 'none';
    base-uri 'self';
    form-action 'self';
    frame-ancestors 'none';
    block-all-mixed-content;
    upgrade-insecure-requests;
  `
  
  // Boşlukları ve satır atlamalarını temizle
  const contentSecurityPolicyHeaderValue = cspHeader
    .replace(/\s{2,}/g, ' ')
    .trim()

  // 1. İstek başlıklarına ekle (Next.js'in okuyabilmesi için)
  const requestHeaders = new Headers(request.headers)
  requestHeaders.set('x-nonce', nonce)
  requestHeaders.set('Content-Security-Policy', contentSecurityPolicyHeaderValue)

  // 2. Yanıt başlıklarına ekle (Tarayıcının okuyabilmesi için)
  const response = NextResponse.next({
    request: {
      headers: requestHeaders,
    },
  })
  response.headers.set('Content-Security-Policy', contentSecurityPolicyHeaderValue)

  return response
}

export const config = {
  matcher: [
    /*
     * Aşağıdaki yollar haricindeki tüm isteklere CSP uygula:
     * - api (API route'ları)
     * - _next/static (Statik dosyalar)
     * - _next/image (Resim optimizasyonu API'si)
     * - favicon.ico (Favicon)
     */
    '/((?!api|_next/static|_next/image|favicon.ico).*)',
  ],
}
