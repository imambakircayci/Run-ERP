/**
 * Cari doğrulama kurallarının testleri.
 *
 * Buradaki beklenen değerler, backend'deki referans uygulama
 * (`ERP-Backend/backend/app/schemas/partner.py`) aynı girdilerle
 * çalıştırılarak üretilmiştir. Frontend ile backend'in ayrışması
 * "formda geçti ama kaydederken 422 aldım" hatalarına yol açtığı için
 * bu testler iki tarafın aynı kalmasını garanti eder.
 */

import { describe, expect, it } from 'vitest';
import {
  formatPhoneTr,
  ibanMod97Valid,
  isValidTckn,
  isValidVkn,
  normalizeTitleForCompare,
  titlesAreSimilar,
  validateIban,
  validatePostalCode,
  validateTaxId,
} from './partnerValidation';

describe('isValidVkn', () => {
  // [girdi, backend sonucu]
  const cases: [string, boolean][] = [
    ['1234567890', true],
    ['4540536920', true],
    ['1122334455', true],
    ['1111111111', false],
    ['0000000000', false],
    ['9999999999', false],
    ['1234567891', false],
    ['8888888888', false],
  ];
  it.each(cases)('VKN %s → %s', (input, expected) => {
    expect(isValidVkn(input)).toBe(expected);
  });

  it('rakam olmayan girdi reddedilir', () => {
    // Test raporu T1-2: "ABCDEFGHIJ" forma girilebiliyordu.
    expect(isValidVkn('ABCDEFGHIJ')).toBe(false);
    expect(isValidVkn('123456789')).toBe(false); // 9 hane
  });
});

describe('isValidTckn', () => {
  const cases: [string, boolean][] = [
    ['10000000146', true],
    ['11111111111', false],
    ['12345678901', false],
    ['98765432100', false],
    ['00000000000', false],
  ];
  it.each(cases)('TCKN %s → %s', (input, expected) => {
    expect(isValidTckn(input)).toBe(expected);
  });

  it('ilk hane 0 olamaz', () => {
    expect(isValidTckn('01234567890')).toBe(false);
  });
});

describe('validateTaxId', () => {
  it('personel için 11 hane TCKN ister', () => {
    expect(validateTaxId('10000000146', true)).toBe('');
    expect(validateTaxId('4540536920', true)).not.toBe('');
  });

  it('şirket için 10 hane VKN kabul eder', () => {
    expect(validateTaxId('4540536920', false)).toBe('');
  });

  it('boş değer hata üretmez (zorunluluk ayrı kontrol edilir)', () => {
    expect(validateTaxId('', false)).toBe('');
  });
});

describe('ibanMod97Valid', () => {
  it('geçerli TR IBAN kabul edilir', () => {
    expect(ibanMod97Valid('TR330006100519786457841326')).toBe(true);
    expect(ibanMod97Valid('TR32 0010 0099 9990 1234 5678 90')).toBe(true);
  });

  it('test raporundaki bozuk IBAN reddedilir (T2-6)', () => {
    expect(ibanMod97Valid('TR123123123123123123123123')).toBe(false);
  });

  it('tek hane değişince checksum tutmaz', () => {
    expect(ibanMod97Valid('TR330006100519786457841327')).toBe(false);
  });

  it('parçalı mod-97, BigInt ile aynı sonucu verir', () => {
    // 26 haneli IBAN Number'a sığmaz; parçalı kalan yöntemi doğrulanıyor.
    const ibans = [
      'TR330006100519786457841326',
      'TR320010009999901234567890',
      'TR980006400000011234567890',
    ];
    for (const iban of ibans) {
      const rearranged = iban.slice(4) + iban.slice(0, 4);
      let numeric = '';
      for (const ch of rearranged) numeric += String(parseInt(ch, 36));
      expect(ibanMod97Valid(iban)).toBe(BigInt(numeric) % BigInt(97) === BigInt(1));
    }
  });
});

describe('validateIban', () => {
  it('TR + 24 hane formatı zorunlu', () => {
    expect(validateIban('TR33000610051978645784132')).not.toBe(''); // 25 karakter
    expect(validateIban('DE89370400440532013000')).not.toBe('');
  });

  it('boş IBAN opsiyonel', () => {
    expect(validateIban('')).toBe('');
  });
});

describe('validatePostalCode', () => {
  it('TR için 5 haneli rakam zorunlu (T2-5)', () => {
    expect(validatePostalCode('36760', 'TR')).toBe('');
    expect(validatePostalCode('36760 dsadasdasdasdasdasd', 'TR')).not.toBe('');
    expect(validatePostalCode('3676', 'TR')).not.toBe('');
  });
});

describe('formatPhoneTr', () => {
  it('ham numarayı maskeler (T1-9)', () => {
    expect(formatPhoneTr('5321234567')).toBe('0(532) 123 45 67');
    expect(formatPhoneTr('05321234567')).toBe('0(532) 123 45 67');
    expect(formatPhoneTr('905321234567')).toBe('0(532) 123 45 67');
  });

  it('kısmi girişte de bozulmaz', () => {
    expect(formatPhoneTr('532')).toBe('0(532');
    expect(formatPhoneTr('')).toBe('');
  });
});

describe('titlesAreSimilar (T1-17 mükerrer uyarısı)', () => {
  it('şirket türü ekleri ve noktalama farkını yok sayar', () => {
    expect(titlesAreSimilar('Test Müşteri Ltd Şti', 'TEST MÜŞTERİ LTD. ŞTİ.')).toBe(true);
    expect(titlesAreSimilar('ABC A.Ş.', 'ABC Anonim Şirketi')).toBe(true);
  });

  it('harf/rakam bitişikliğini normalize eder', () => {
    // Rapordaki örnek: "Personel 1" vs "personel1 personel 1"
    expect(normalizeTitleForCompare('personel1')).toBe('personel 1');
    expect(titlesAreSimilar('Personel 1', 'personel1')).toBe(true);
  });

  it('gerçekten farklı unvanları eşleştirmez', () => {
    expect(titlesAreSimilar('Test Müşteri Ltd Şti', 'Test Tedarikçi A.Ş.')).toBe(false);
    expect(titlesAreSimilar('ABC Mühendislik', 'XYZ Mühendislik')).toBe(false);
  });

  it('boş unvan eşleşme üretmez', () => {
    expect(titlesAreSimilar('', 'ABC')).toBe(false);
  });
});
