/**
 * Tarayıcıda `crypto.randomUUID()` yalnızca güvenli bağlamda (HTTPS / localhost) tanımlıdır.
 * Düz `http://IP` üzerinden açıldığında undefined olur ve “crypto.randomUUID is not a function”
 * hatası verir. Bu sarmalayıcı her ortamda çalışır:
 *   1. Mümkünse native `crypto.randomUUID()`.
 *   2. Yoksa `crypto.getRandomValues` ile RFC4122 v4 UUID üretir.
 *   3. Hiçbiri yoksa `Math.random` tabanlı zayıf yedek (yalnız React `key` / istemci id için).
 */
export function randomUUID(): string {
  const c = (globalThis as { crypto?: Crypto }).crypto;
  if (c && typeof c.randomUUID === 'function') {
    try {
      return c.randomUUID();
    } catch {
      /* bazı tarayıcılar güvenli olmayan bağlamda throw eder; aşağıya düş */
    }
  }
  if (c && typeof c.getRandomValues === 'function') {
    const bytes = new Uint8Array(16);
    c.getRandomValues(bytes);
    bytes[6] = (bytes[6] & 0x0f) | 0x40;
    bytes[8] = (bytes[8] & 0x3f) | 0x80;
    const hex: string[] = [];
    for (const b of bytes) hex.push(b.toString(16).padStart(2, '0'));
    const h = hex.join('');
    return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
  }
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 11)}`;
}
