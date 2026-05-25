/**
 * Eski siparişlerde teslimat adresi / başlık / özel durum, `notes` alanına birleştirilmiş
 * saklanıyordu (ör. "{not}\n\nTeslimat adresi:\n{adres}\n\nBaşlık: {b}\nÖzel durum: {k}\nÖzel durum notu: {n}").
 * Yeni kayıtlarda bu alanlar ayrı kolonlarda tutulur; bu yardımcı YALNIZ eski (dedicated alanı boş)
 * kayıtları geriye dönük ayrıştırmak için kullanılır — re-save sonrası kayıt yeni biçime geçer.
 */
export type LegacyOrderNotes = {
  description: string;
  shipTo: string;
  title: string;
  specialCode: string;
  specialNote: string;
};

const ADDR_MARK = 'Teslimat adresi:';
const TITLE_MARK = 'Başlık:';
const SPEC_CODE_MARK = 'Özel durum:';
const SPEC_NOTE_MARK = 'Özel durum notu:';

export function parseLegacyOrderNotes(notes: string | null | undefined): LegacyOrderNotes {
  const raw = (notes ?? '').replace(/\r\n/g, '\n');
  const blank: LegacyOrderNotes = { description: '', shipTo: '', title: '', specialCode: '', specialNote: '' };
  if (!raw.trim()) return blank;

  // İlk markör (satır başında) = açıklamanın bittiği yer. Yoksa tümü açıklamadır.
  const firstMarker = raw.search(/(?:^|\n)(?:Teslimat adresi:|Başlık:|Özel durum:)/);
  if (firstMarker < 0) return { ...blank, description: raw.trim() };

  const description = raw.slice(0, firstMarker).trim();

  // Sondan başa doğru ayrıştır (her adım kuyruğu kırpar).
  let specialNote = '';
  let rest = raw;
  const noteIdx = rest.indexOf('\n' + SPEC_NOTE_MARK);
  if (noteIdx >= 0) {
    specialNote = rest.slice(noteIdx + 1 + SPEC_NOTE_MARK.length).trim();
    rest = rest.slice(0, noteIdx);
  }

  let specialCode = '';
  const codeIdx = rest.indexOf('\n' + SPEC_CODE_MARK);
  if (codeIdx >= 0) {
    specialCode = rest.slice(codeIdx + 1 + SPEC_CODE_MARK.length).split('\n')[0].trim();
    rest = rest.slice(0, codeIdx);
  }

  let title = '';
  const titleIdx = rest.indexOf('\n' + TITLE_MARK);
  if (titleIdx >= 0) {
    title = rest.slice(titleIdx + 1 + TITLE_MARK.length).split('\n')[0].trim();
    rest = rest.slice(0, titleIdx);
  }

  let shipTo = '';
  const addrIdx = rest.indexOf(ADDR_MARK);
  if (addrIdx >= 0) {
    shipTo = rest.slice(addrIdx + ADDR_MARK.length).replace(/^\n/, '').trim();
  }

  return { description, shipTo, title, specialCode, specialNote };
}
