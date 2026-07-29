/**
 * Cari (partner) form doğrulama yardımcıları.
 *
 * Buradaki kurallar backend ile **birebir** aynı olacak şekilde yazılmıştır:
 *  - VKN/TCKN algoritması → `app/schemas/partner.py::is_valid_vkn / is_valid_tckn`
 *  - IBAN mod-97          → `app/schemas/partner.py::_iban_mod97_valid`
 *  - Posta kodu           → `PartnerAddressCreate.validate_postal_code`
 *  - E-posta              → `_validate_email`
 *
 * Amaç: kullanıcı kaydet'e basmadan **önce** hatayı görsün; backend 422'si
 * sadece son savunma hattı olsun.
 */

/* ------------------------------------------------------------------ */
/* VKN / TCKN                                                          */
/* ------------------------------------------------------------------ */

/** 10 haneli Vergi Kimlik Numarası algoritma doğrulaması. */
export function isValidVkn(digits: string): boolean {
  if (!/^\d{10}$/.test(digits)) return false;
  const v = digits.split('').map(Number);
  let total = 0;
  for (let i = 0; i < 9; i += 1) {
    const tmp = (v[i] + (9 - i)) % 10;
    if (tmp !== 0) {
      const calc = (tmp * 2 ** (9 - i)) % 9;
      total += calc !== 0 ? calc : 9;
    }
  }
  const last = (10 - (total % 10)) % 10;
  return last === v[9];
}

/** 11 haneli T.C. Kimlik Numarası algoritma doğrulaması. */
export function isValidTckn(digits: string): boolean {
  if (!/^\d{11}$/.test(digits)) return false;
  if (digits[0] === '0') return false;
  const d = digits.split('').map(Number);
  const oddSum = d[0] + d[2] + d[4] + d[6] + d[8];
  const evenSum = d[1] + d[3] + d[5] + d[7];
  const digit10 = (((oddSum * 7 - evenSum) % 10) + 10) % 10;
  const digit11 = d.slice(0, 10).reduce((a, b) => a + b, 0) % 10;
  return digit10 === d[9] && digit11 === d[10];
}

/** Yalnızca rakam bırakır (yapıştırılan "1234.5678.90" gibi girdileri temizler). */
export function digitsOnly(value: string): string {
  return value.replace(/\D/g, '');
}

/**
 * VKN/TCKN alanı için hata metni. Boş değer hata değildir (alan opsiyonel).
 * Kısmi girişte ("henüz yazıyor") checksum hatası verilmez, sadece uzunluk uyarısı.
 */
export function validateTaxId(raw: string, requireTckn = false): string {
  const v = digitsOnly(raw);
  if (!v) return '';
  // Personel kartında kimlik alanı TCKN'dir; 10 haneli VKN kabul edilmemeli.
  // (Kural eskiden PartnerEditorForm içine gömülüydü; çağrı yerleri ayrışmasın
  // diye tek kaynağa taşındı.)
  if (requireTckn) {
    if (v.length !== 11) return 'TC kimlik no 11 hane olmalıdır.';
    if (!isValidTckn(v)) return 'Geçersiz TCKN — doğrulama basamağı tutmuyor.';
    return '';
  }
  if (v.length !== 10 && v.length !== 11) {
    return 'VKN 10 hane, TCKN 11 hane olmalıdır.';
  }
  if (v.length === 10 && !isValidVkn(v)) {
    return 'Geçersiz VKN — doğrulama basamağı tutmuyor.';
  }
  if (v.length === 11 && !isValidTckn(v)) {
    return 'Geçersiz TCKN — doğrulama basamağı tutmuyor.';
  }
  return '';
}

/* ------------------------------------------------------------------ */
/* E-posta                                                             */
/* ------------------------------------------------------------------ */

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/;

export function validateEmail(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  if (v.length > 120) return 'E-posta en fazla 120 karakter olabilir.';
  if (!EMAIL_RE.test(v)) return 'Geçerli bir e-posta adresi girin (ör. bilgi@firma.com).';
  return '';
}

/* ------------------------------------------------------------------ */
/* Telefon                                                             */
/* ------------------------------------------------------------------ */

/**
 * TR telefon maskesi: `0(5xx) xxx xx xx`.
 * Rakamları alır, en fazla 11 haneye kırpar ve girildiği kadarını biçimlendirir
 * (kullanıcı yazarken maske "büyür", geriye silme takılmaz).
 */
export function formatPhoneTr(raw: string): string {
  let d = digitsOnly(raw);
  // +90 / 90 önekini 0'a normalize et
  if (d.startsWith('90') && d.length > 10) d = `0${d.slice(2)}`;
  if (d.length > 0 && d[0] !== '0') d = `0${d}`;
  d = d.slice(0, 11);
  if (d.length <= 1) return d;
  if (d.length <= 4) return `${d[0]}(${d.slice(1)}`;
  if (d.length <= 7) return `${d[0]}(${d.slice(1, 4)}) ${d.slice(4)}`;
  if (d.length <= 9) return `${d[0]}(${d.slice(1, 4)}) ${d.slice(4, 7)} ${d.slice(7)}`;
  return `${d[0]}(${d.slice(1, 4)}) ${d.slice(4, 7)} ${d.slice(7, 9)} ${d.slice(9)}`;
}

export function validatePhoneTr(raw: string): string {
  const d = digitsOnly(raw);
  if (!d) return '';
  if (d.length !== 11) return 'Telefon 11 haneli olmalıdır (ör. 0(532) 123 45 67).';
  if (d[0] !== '0') return 'Telefon 0 ile başlamalıdır.';
  return '';
}

/* ------------------------------------------------------------------ */
/* IBAN                                                                */
/* ------------------------------------------------------------------ */

/** IBAN karakterlerini normalize eder: boşluksuz, büyük harf. */
export function normalizeIban(raw: string): string {
  return raw.replace(/\s+/g, '').toUpperCase();
}

/** Görüntüleme için 4'erli gruplar. */
export function formatIban(raw: string): string {
  const v = normalizeIban(raw).slice(0, 26);
  return v.replace(/(.{4})/g, '$1 ').trim();
}

/**
 * ISO 7064 mod-97 doğrulaması.
 *
 * 26 haneli IBAN, harfler rakama açıldığında 30+ basamaklı bir sayıya dönüşür
 * ve Number'ın güvenli tamsayı aralığına (2^53) sığmaz. BigInt kullanmak yerine
 * — tsconfig target ES2020'nin altında olduğu için literal'ler derlenmiyor —
 * standart "parçalı kalan" yöntemi uygulanır: kalan her adımda 9 basamaklık
 * dilimlerle taşınır, ara değer daima < 10^11 kalır.
 */
export function ibanMod97Valid(iban: string): boolean {
  const v = normalizeIban(iban);
  const rearranged = v.slice(4) + v.slice(0, 4);
  let numeric = '';
  for (const ch of rearranged) {
    if (!/[0-9A-Z]/.test(ch)) return false;
    const code = parseInt(ch, 36);
    if (Number.isNaN(code)) return false;
    numeric += String(code);
  }
  let remainder = 0;
  for (let i = 0; i < numeric.length; i += 7) {
    remainder = Number(String(remainder) + numeric.slice(i, i + 7)) % 97;
  }
  return remainder === 1;
}

export function validateIban(raw: string): string {
  const v = normalizeIban(raw);
  if (!v) return '';
  if (!/^TR\d{24}$/.test(v)) {
    return 'IBAN "TR" ile başlamalı ve 26 karakter olmalıdır.';
  }
  if (!ibanMod97Valid(v)) {
    return 'IBAN doğrulama basamağı hatalı (mod-97). Numarayı kontrol edin.';
  }
  return '';
}

/* ------------------------------------------------------------------ */
/* Posta kodu                                                          */
/* ------------------------------------------------------------------ */

export function validatePostalCode(raw: string, country: string): string {
  const v = raw.trim();
  if (!v) return '';
  if (country === 'TR') {
    if (!/^\d{5}$/.test(v)) return 'Posta kodu 5 haneli rakam olmalıdır.';
    return '';
  }
  if (v.length > 16) return 'Posta kodu en fazla 16 karakter olabilir.';
  return '';
}

/* ------------------------------------------------------------------ */
/* Web sitesi                                                          */
/* ------------------------------------------------------------------ */

export function validateWebsite(raw: string): string {
  const v = raw.trim();
  if (!v) return '';
  if (!/^([a-z]+:\/\/)?[^\s.]+\.[^\s]{2,}$/i.test(v)) {
    return 'Geçerli bir adres girin (ör. www.firma.com).';
  }
  return '';
}

/* ------------------------------------------------------------------ */
/* Mükerrer / benzer kayıt tespiti                                     */
/* ------------------------------------------------------------------ */

/**
 * Unvanı karşılaştırma için sadeleştirir.
 *
 * Test raporundaki (T1-17) "Personel 1" ile "personel1 personel 1" ya da
 * "Test Müşteri Ltd Şti" ile "Test Müşteri Limited Şirketi" gibi
 * near-duplicate kayıtları yakalayabilmek için; büyük/küçük harf, noktalama,
 * fazladan boşluk ve yaygın şirket türü ekleri atılır.
 */
const COMPANY_SUFFIXES = [
  'anonim sirketi', 'limited sirketi', 'kollektif sirketi',
  'ltd sti', 'ltd', 'sti', 'as', 'a s', 'sirketi', 'sirket',
  'sanayi', 'ticaret', 'san', 'tic', 've',
];

export function normalizeTitleForCompare(raw: string): string {
  let v = (raw ?? '')
    .toLocaleLowerCase('tr-TR')
    // Türkçe karakterleri ASCII'ye indir — "şti" ~ "sti", "İ" ~ "i"
    .replace(/[ıİ]/g, 'i').replace(/[şŞ]/g, 's').replace(/[ğĞ]/g, 'g')
    .replace(/[üÜ]/g, 'u').replace(/[öÖ]/g, 'o').replace(/[çÇ]/g, 'c')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  for (const suffix of COMPANY_SUFFIXES) {
    v = v.replace(new RegExp(`(^|\\s)${suffix}(\\s|$)`, 'g'), ' ');
  }
  // "personel1" ile "personel 1" aynı sayılsın diye harf/rakam sınırını ayır
  v = v.replace(/([a-z])(\d)/g, '$1 $2').replace(/(\d)([a-z])/g, '$1 $2');
  return v.replace(/\s+/g, ' ').trim();
}

/**
 * İki unvanın "benzer" sayılıp sayılmayacağı.
 * Kelime kümesi tamamen aynıysa (sıra farkı önemsiz) benzer kabul edilir.
 */
export function titlesAreSimilar(a: string, b: string): boolean {
  const na = normalizeTitleForCompare(a);
  const nb = normalizeTitleForCompare(b);
  if (!na || !nb) return false;
  if (na === nb) return true;
  const wa = new Set(na.split(' '));
  const wb = new Set(nb.split(' '));
  if (wa.size !== wb.size) return false;
  for (const w of wa) if (!wb.has(w)) return false;
  return true;
}
