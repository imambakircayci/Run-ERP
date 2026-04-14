const QUOTE_SEQ_KEY = 'erp-sales-seq-quote';
const ORDER_SEQ_KEY = 'erp-sales-seq-order';

type SequenceType = 'quote' | 'order';

function keyFor(type: SequenceType): string {
  return type === 'quote' ? QUOTE_SEQ_KEY : ORDER_SEQ_KEY;
}

function prefixFor(type: SequenceType): string {
  return type === 'quote' ? '1' : '2';
}

function readSeq(type: SequenceType): number {
  try {
    const raw = localStorage.getItem(keyFor(type));
    const parsed = Number(raw ?? '');
    if (Number.isFinite(parsed) && parsed >= 0) {
      return Math.floor(parsed);
    }
    return 0;
  } catch {
    return 0;
  }
}

function writeSeq(type: SequenceType, seq: number) {
  localStorage.setItem(keyFor(type), String(Math.max(0, Math.floor(seq))));
}

function nextDocumentNumber(type: SequenceType): string {
  const prefix = prefixFor(type);
  const nextSeq = readSeq(type) + 1;
  writeSeq(type, nextSeq);
  return `${prefix}${String(nextSeq).padStart(7, '0')}`;
}

export function reserveNextQuoteNumber(): string {
  return nextDocumentNumber('quote');
}

export function reserveNextOrderNumber(): string {
  return nextDocumentNumber('order');
}

export function bumpDocumentSequenceFromExisting(type: SequenceType, documentNo?: string | null) {
  const raw = (documentNo ?? '').trim();
  const prefix = prefixFor(type);
  if (!raw.startsWith(prefix)) return;
  const tail = raw.slice(prefix.length);
  if (!/^\d+$/.test(tail)) return;
  const seq = Number(tail);
  if (!Number.isFinite(seq) || seq <= 0) return;
  const current = readSeq(type);
  if (seq > current) {
    writeSeq(type, seq);
  }
}
