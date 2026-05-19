/**
 * ISO 4217 para birimleri — ERP geneli için ortak kaynak.
 * `POPULAR` grup en üstte (TR fiş akışlarında en sık kullanılan), gerisi alfabetik.
 *
 * Türkçe label = "KOD — Türkçe ad"; sembol seçeneği fiş ekranlarında özel kullanılır.
 */

export type CurrencyInfo = {
  code: string;
  name: string;
  symbol: string;
};

export const POPULAR_CURRENCIES: CurrencyInfo[] = [
  { code: 'TRY', name: 'Türk Lirası',     symbol: '₺' },
  { code: 'USD', name: 'ABD Doları',      symbol: '$' },
  { code: 'EUR', name: 'Euro',            symbol: '€' },
  { code: 'GBP', name: 'İngiliz Sterlini', symbol: '£' },
];

/** Alfabetik sıraya göre diğer yaygın ISO 4217 para birimleri (TCMB tablosunda görülen + dünya genel). */
export const OTHER_CURRENCIES: CurrencyInfo[] = [
  { code: 'AED', name: 'BAE Dirhemi',          symbol: 'د.إ' },
  { code: 'ALL', name: 'Arnavutluk Leki',      symbol: 'L'   },
  { code: 'AUD', name: 'Avustralya Doları',    symbol: 'A$'  },
  { code: 'AZN', name: 'Azerbaycan Manatı',    symbol: '₼'   },
  { code: 'BAM', name: 'Bosna Hersek Markı',   symbol: 'KM'  },
  { code: 'BGN', name: 'Bulgar Levası',        symbol: 'лв'  },
  { code: 'BRL', name: 'Brezilya Reali',       symbol: 'R$'  },
  { code: 'CAD', name: 'Kanada Doları',        symbol: 'C$'  },
  { code: 'CHF', name: 'İsviçre Frangı',       symbol: 'Fr.' },
  { code: 'CNY', name: 'Çin Yuanı',            symbol: '¥'   },
  { code: 'CZK', name: 'Çek Korunası',         symbol: 'Kč'  },
  { code: 'DKK', name: 'Danimarka Kronu',      symbol: 'kr'  },
  { code: 'EGP', name: 'Mısır Lirası',         symbol: 'E£'  },
  { code: 'GEL', name: 'Gürcistan Larisi',     symbol: '₾'   },
  { code: 'HKD', name: 'Hong Kong Doları',     symbol: 'HK$' },
  { code: 'HRK', name: 'Hırvat Kunası',        symbol: 'kn'  },
  { code: 'HUF', name: 'Macar Forinti',        symbol: 'Ft'  },
  { code: 'IDR', name: 'Endonezya Rupisi',     symbol: 'Rp'  },
  { code: 'ILS', name: 'İsrail Şekeli',        symbol: '₪'   },
  { code: 'INR', name: 'Hindistan Rupisi',     symbol: '₹'   },
  { code: 'IRR', name: 'İran Riyali',          symbol: '﷼'   },
  { code: 'IQD', name: 'Irak Dinarı',          symbol: 'ع.د' },
  { code: 'ISK', name: 'İzlanda Kronu',        symbol: 'kr'  },
  { code: 'JOD', name: 'Ürdün Dinarı',         symbol: 'د.ا' },
  { code: 'JPY', name: 'Japon Yeni',           symbol: '¥'   },
  { code: 'KGS', name: 'Kırgızistan Somu',     symbol: 'с'   },
  { code: 'KRW', name: 'Güney Kore Wonu',      symbol: '₩'   },
  { code: 'KWD', name: 'Kuveyt Dinarı',        symbol: 'د.ك' },
  { code: 'KZT', name: 'Kazak Tengesi',        symbol: '₸'   },
  { code: 'LBP', name: 'Lübnan Lirası',        symbol: 'ل.ل' },
  { code: 'LYD', name: 'Libya Dinarı',         symbol: 'ل.د' },
  { code: 'MDL', name: 'Moldova Leyi',         symbol: 'L'   },
  { code: 'MKD', name: 'Makedon Denarı',       symbol: 'ден' },
  { code: 'MXN', name: 'Meksika Pesosu',       symbol: '$'   },
  { code: 'MYR', name: 'Malezya Ringiti',      symbol: 'RM'  },
  { code: 'NOK', name: 'Norveç Kronu',         symbol: 'kr'  },
  { code: 'NZD', name: 'Yeni Zelanda Doları',  symbol: 'NZ$' },
  { code: 'OMR', name: 'Umman Riyali',         symbol: 'ر.ع.' },
  { code: 'PHP', name: 'Filipin Pesosu',       symbol: '₱'   },
  { code: 'PKR', name: 'Pakistan Rupisi',      symbol: '₨'   },
  { code: 'PLN', name: 'Polonya Zlotisi',      symbol: 'zł'  },
  { code: 'QAR', name: 'Katar Riyali',         symbol: 'ر.ق' },
  { code: 'RON', name: 'Romanya Leyi',         symbol: 'lei' },
  { code: 'RSD', name: 'Sırbistan Dinarı',     symbol: 'дин' },
  { code: 'RUB', name: 'Rus Rublesi',          symbol: '₽'   },
  { code: 'SAR', name: 'Suudi Arabistan Riyali', symbol: 'ر.س' },
  { code: 'SEK', name: 'İsveç Kronu',          symbol: 'kr'  },
  { code: 'SGD', name: 'Singapur Doları',      symbol: 'S$'  },
  { code: 'SYP', name: 'Suriye Lirası',        symbol: '£S'  },
  { code: 'THB', name: 'Tayland Bahtı',        symbol: '฿'   },
  { code: 'TJS', name: 'Tacikistan Somonisi',  symbol: 'ЅМ'  },
  { code: 'TMT', name: 'Türkmenistan Manatı',  symbol: 'm'   },
  { code: 'TND', name: 'Tunus Dinarı',         symbol: 'د.ت' },
  { code: 'TWD', name: 'Yeni Tayvan Doları',   symbol: 'NT$' },
  { code: 'UAH', name: 'Ukrayna Grivnası',     symbol: '₴'   },
  { code: 'UZS', name: 'Özbekistan Somu',      symbol: 'so’m' },
  { code: 'VND', name: 'Vietnam Dongu',        symbol: '₫'   },
  { code: 'YER', name: 'Yemen Riyali',         symbol: '﷼'   },
  { code: 'ZAR', name: 'Güney Afrika Randı',   symbol: 'R'   },
];

export const ALL_CURRENCIES: CurrencyInfo[] = [...POPULAR_CURRENCIES, ...OTHER_CURRENCIES];

/** ISO koddan info; bulamazsa minimal fallback. */
export function getCurrencyInfo(code: string | null | undefined): CurrencyInfo {
  const c = (code || 'TRY').toUpperCase();
  return ALL_CURRENCIES.find((x) => x.code === c) ?? { code: c, name: c, symbol: c };
}

/** Sembol bul (₺ / $ / € / £ vs.). */
export function currencySymbol(code: string | null | undefined): string {
  return getCurrencyInfo(code).symbol;
}
