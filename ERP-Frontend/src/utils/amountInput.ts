/** Sayıyı fiş/liste hesaplarında güvenli metin olarak (nokta ondalık, formatTrAmount uyumlu). */
export function formatAmountComputed(n: number): string {
  if (!Number.isFinite(n)) return '0';
  return n.toFixed(2);
}
