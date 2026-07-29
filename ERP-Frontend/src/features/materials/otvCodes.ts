/**
 * GİB ÖTV (Özel Tüketim Vergisi) vergi türü kodları — e-Fatura/e-Arşiv UBL'inde
 * ÖTV `TaxSubtotal` altında `cbc:TaxTypeCode` olarak kullanılır.
 *
 * Backend kataloğuyla (app/core/otv_codes.py) BİREBİR aynı olmalıdır. ÖTV oranı > 0 olan
 * bir malzemede bu kod zorunludur; aksi halde e-Fatura üretimi backend'de 400 verir.
 */
export type OtvCodeOption = { code: string; name: string; list_label: string };

export const OTV_CODE_OPTIONS: OtvCodeOption[] = [
  { code: '0071', name: 'Petrol ve doğalgaz ürünlerine ilişkin ÖTV', list_label: 'ÖTV 1. Liste' },
  { code: '9077', name: 'Motorlu taşıt araçlarına ilişkin ÖTV (tescile tabi)', list_label: 'ÖTV 2. Liste' },
  { code: '0073', name: 'Kolalı gazoz, alkollü içecek ve tütün mamülleri ÖTV', list_label: 'ÖTV 3. Liste' },
  { code: '0075', name: 'Alkollü içeceklere ilişkin ÖTV', list_label: 'ÖTV 3A Liste' },
  { code: '0076', name: 'Tütün mamüllerine ilişkin ÖTV', list_label: 'ÖTV 3B Liste' },
  { code: '0077', name: 'Kolalı gazozlara ilişkin ÖTV', list_label: 'ÖTV 3C Liste' },
  { code: '0074', name: 'Dayanıklı tüketim ve diğer mallara ilişkin ÖTV', list_label: 'ÖTV 4. Liste' },
];
