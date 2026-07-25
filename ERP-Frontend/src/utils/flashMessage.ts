/**
 * Sayfalar arası tek seferlik bildirim ("flash") mesajı.
 *
 * Kayıt/güncelleme sonrası `router.push` ile başka bir sayfaya gidildiğinde
 * kaynak sayfada gösterilen bir toast anında kaybolur. Bunun yerine mesaj
 * sessionStorage'a yazılır, hedef sayfa mount olduğunda `<FlashToast />`
 * tarafından bir kez okunup silinir.
 */

const KEY = 'run-erp:flash';

export type FlashTone = 'success' | 'error' | 'info';

export type FlashMessage = {
  message: string;
  tone: FlashTone;
};

export function setFlash(message: string, tone: FlashTone = 'success'): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(KEY, JSON.stringify({ message, tone }));
  } catch {
    /* private mode / kota — bildirim kritik değil, sessizce yut */
  }
}

/** Mesajı okur ve **siler** (tek seferlik). */
export function takeFlash(): FlashMessage | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(KEY);
    if (!raw) return null;
    window.sessionStorage.removeItem(KEY);
    const parsed = JSON.parse(raw) as Partial<FlashMessage>;
    if (!parsed || typeof parsed.message !== 'string' || !parsed.message) return null;
    const tone: FlashTone = parsed.tone === 'error' || parsed.tone === 'info' ? parsed.tone : 'success';
    return { message: parsed.message, tone };
  } catch {
    return null;
  }
}
