/**
 * Ülke kodu (ISO 3166-1 alpha-2) → şehir/eyalet listesi.
 *
 * Form'lardaki "Şehir" select'leri seçilen ülkeye göre dolar. Türkiye için
 * 81 il tam listesi; diğer ülkeler için başlıca şehirler/eyaletler.
 */

export type CountryDef = {
  code: string;
  name: string;
};

/** Yaygın ülkeler (üstte) + diğerleri (alfabetik). */
export const COUNTRIES: ReadonlyArray<CountryDef> = [
  { code: 'TR', name: 'Türkiye' },
  { code: 'DE', name: 'Almanya' },
  { code: 'GB', name: 'Birleşik Krallık' },
  { code: 'US', name: 'Amerika Birleşik Devletleri' },
  { code: 'AT', name: 'Avusturya' },
  { code: 'AZ', name: 'Azerbaycan' },
  { code: 'BE', name: 'Belçika' },
  { code: 'BG', name: 'Bulgaristan' },
  { code: 'CA', name: 'Kanada' },
  { code: 'CH', name: 'İsviçre' },
  { code: 'CN', name: 'Çin' },
  { code: 'CZ', name: 'Çekya' },
  { code: 'DK', name: 'Danimarka' },
  { code: 'EG', name: 'Mısır' },
  { code: 'ES', name: 'İspanya' },
  { code: 'FR', name: 'Fransa' },
  { code: 'GE', name: 'Gürcistan' },
  { code: 'GR', name: 'Yunanistan' },
  { code: 'HU', name: 'Macaristan' },
  { code: 'IN', name: 'Hindistan' },
  { code: 'IQ', name: 'Irak' },
  { code: 'IR', name: 'İran' },
  { code: 'IT', name: 'İtalya' },
  { code: 'JP', name: 'Japonya' },
  { code: 'KR', name: 'Güney Kore' },
  { code: 'KW', name: 'Kuveyt' },
  { code: 'KZ', name: 'Kazakistan' },
  { code: 'LB', name: 'Lübnan' },
  { code: 'NL', name: 'Hollanda' },
  { code: 'NO', name: 'Norveç' },
  { code: 'PL', name: 'Polonya' },
  { code: 'QA', name: 'Katar' },
  { code: 'RO', name: 'Romanya' },
  { code: 'RU', name: 'Rusya' },
  { code: 'SA', name: 'Suudi Arabistan' },
  { code: 'SE', name: 'İsveç' },
  { code: 'UA', name: 'Ukrayna' },
  { code: 'AE', name: 'Birleşik Arap Emirlikleri' },
];

/**
 * Türkiye — 81 il, resmî plaka kodu (01–81) ile ve plaka sırasında.
 * Şehir select'inde "34 - İstanbul" gibi gösterilir (bkz. cityLabel).
 */
export const TR_PROVINCES: ReadonlyArray<{ plate: string; name: string }> = [
  { plate: '01', name: 'Adana' }, { plate: '02', name: 'Adıyaman' },
  { plate: '03', name: 'Afyonkarahisar' }, { plate: '04', name: 'Ağrı' },
  { plate: '05', name: 'Amasya' }, { plate: '06', name: 'Ankara' },
  { plate: '07', name: 'Antalya' }, { plate: '08', name: 'Artvin' },
  { plate: '09', name: 'Aydın' }, { plate: '10', name: 'Balıkesir' },
  { plate: '11', name: 'Bilecik' }, { plate: '12', name: 'Bingöl' },
  { plate: '13', name: 'Bitlis' }, { plate: '14', name: 'Bolu' },
  { plate: '15', name: 'Burdur' }, { plate: '16', name: 'Bursa' },
  { plate: '17', name: 'Çanakkale' }, { plate: '18', name: 'Çankırı' },
  { plate: '19', name: 'Çorum' }, { plate: '20', name: 'Denizli' },
  { plate: '21', name: 'Diyarbakır' }, { plate: '22', name: 'Edirne' },
  { plate: '23', name: 'Elazığ' }, { plate: '24', name: 'Erzincan' },
  { plate: '25', name: 'Erzurum' }, { plate: '26', name: 'Eskişehir' },
  { plate: '27', name: 'Gaziantep' }, { plate: '28', name: 'Giresun' },
  { plate: '29', name: 'Gümüşhane' }, { plate: '30', name: 'Hakkari' },
  { plate: '31', name: 'Hatay' }, { plate: '32', name: 'Isparta' },
  { plate: '33', name: 'Mersin' }, { plate: '34', name: 'İstanbul' },
  { plate: '35', name: 'İzmir' }, { plate: '36', name: 'Kars' },
  { plate: '37', name: 'Kastamonu' }, { plate: '38', name: 'Kayseri' },
  { plate: '39', name: 'Kırklareli' }, { plate: '40', name: 'Kırşehir' },
  { plate: '41', name: 'Kocaeli' }, { plate: '42', name: 'Konya' },
  { plate: '43', name: 'Kütahya' }, { plate: '44', name: 'Malatya' },
  { plate: '45', name: 'Manisa' }, { plate: '46', name: 'Kahramanmaraş' },
  { plate: '47', name: 'Mardin' }, { plate: '48', name: 'Muğla' },
  { plate: '49', name: 'Muş' }, { plate: '50', name: 'Nevşehir' },
  { plate: '51', name: 'Niğde' }, { plate: '52', name: 'Ordu' },
  { plate: '53', name: 'Rize' }, { plate: '54', name: 'Sakarya' },
  { plate: '55', name: 'Samsun' }, { plate: '56', name: 'Siirt' },
  { plate: '57', name: 'Sinop' }, { plate: '58', name: 'Sivas' },
  { plate: '59', name: 'Tekirdağ' }, { plate: '60', name: 'Tokat' },
  { plate: '61', name: 'Trabzon' }, { plate: '62', name: 'Tunceli' },
  { plate: '63', name: 'Şanlıurfa' }, { plate: '64', name: 'Uşak' },
  { plate: '65', name: 'Van' }, { plate: '66', name: 'Yozgat' },
  { plate: '67', name: 'Zonguldak' }, { plate: '68', name: 'Aksaray' },
  { plate: '69', name: 'Bayburt' }, { plate: '70', name: 'Karaman' },
  { plate: '71', name: 'Kırıkkale' }, { plate: '72', name: 'Batman' },
  { plate: '73', name: 'Şırnak' }, { plate: '74', name: 'Bartın' },
  { plate: '75', name: 'Ardahan' }, { plate: '76', name: 'Iğdır' },
  { plate: '77', name: 'Yalova' }, { plate: '78', name: 'Karabük' },
  { plate: '79', name: 'Kilis' }, { plate: '80', name: 'Osmaniye' },
  { plate: '81', name: 'Düzce' },
];

/** İl adı → plaka kodu (TR). */
export const TR_PLATE_BY_CITY: Record<string, string> = Object.fromEntries(
  TR_PROVINCES.map((p) => [p.name, p.plate]),
);

/** Türkiye — 81 il (plaka sırasında, sadece isim). */
const TR_CITIES = TR_PROVINCES.map((p) => p.name);

/** Almanya — başlıca şehirler. */
const DE_CITIES = [
  'Berlin', 'Hamburg', 'Münih', 'Köln', 'Frankfurt am Main', 'Stuttgart',
  'Düsseldorf', 'Leipzig', 'Dortmund', 'Essen', 'Bremen', 'Dresden', 'Hannover',
  'Nürnberg', 'Duisburg', 'Bochum', 'Wuppertal', 'Bielefeld', 'Bonn', 'Münster',
];

/** İngiltere — başlıca şehirler. */
const GB_CITIES = [
  'Londra', 'Birmingham', 'Manchester', 'Glasgow', 'Liverpool', 'Edinburgh',
  'Leeds', 'Sheffield', 'Bristol', 'Cardiff', 'Belfast', 'Newcastle',
  'Nottingham', 'Leicester', 'Coventry', 'Bradford', 'Brighton', 'Cambridge',
  'Oxford', 'York',
];

/** ABD — başlıca şehirler/eyaletler. */
const US_CITIES = [
  'New York', 'Los Angeles', 'Chicago', 'Houston', 'Phoenix', 'Philadelphia',
  'San Antonio', 'San Diego', 'Dallas', 'San Jose', 'Austin', 'Jacksonville',
  'Fort Worth', 'Columbus', 'Charlotte', 'San Francisco', 'Indianapolis',
  'Seattle', 'Denver', 'Washington DC', 'Boston', 'Atlanta', 'Miami', 'Detroit',
];

/** Avusturya. */
const AT_CITIES = ['Viyana', 'Graz', 'Linz', 'Salzburg', 'Innsbruck', 'Klagenfurt'];
/** Azerbaycan. */
const AZ_CITIES = ['Bakü', 'Gence', 'Sumqayıt', 'Mingəçevir', 'Lənkəran', 'Şəki', 'Naxçıvan'];
/** Belçika. */
const BE_CITIES = ['Brüksel', 'Anvers', 'Gent', 'Charleroi', 'Liège', 'Brugge', 'Namur', 'Leuven'];
/** Bulgaristan. */
const BG_CITIES = ['Sofya', 'Plovdiv', 'Varna', 'Burgaz', 'Ruse', 'Stara Zagora', 'Pleven'];
/** Kanada. */
const CA_CITIES = ['Toronto', 'Montréal', 'Vancouver', 'Calgary', 'Ottawa', 'Edmonton', 'Winnipeg', 'Québec'];
/** İsviçre. */
const CH_CITIES = ['Zürih', 'Cenevre', 'Basel', 'Bern', 'Lozan', 'Lugano', 'Sankt Gallen'];
/** Çin. */
const CN_CITIES = ['Pekin', 'Şanghay', 'Guangzhou', 'Shenzhen', 'Chengdu', 'Chongqing', 'Tianjin', 'Wuhan', 'Hong Kong'];
/** Çekya. */
const CZ_CITIES = ['Prag', 'Brno', 'Ostrava', 'Plzeň', 'Liberec', 'Olomouc'];
/** Danimarka. */
const DK_CITIES = ['Kopenhag', 'Aarhus', 'Odense', 'Aalborg', 'Esbjerg', 'Frederiksberg'];
/** Mısır. */
const EG_CITIES = ['Kahire', 'İskenderiye', 'Giza', 'Şubra El Kahira', 'Port Said', 'Süveyş', 'Luxor'];
/** İspanya. */
const ES_CITIES = ['Madrid', 'Barselona', 'Valencia', 'Sevilla', 'Zaragoza', 'Malaga', 'Murcia', 'Bilbao'];
/** Fransa. */
const FR_CITIES = ['Paris', 'Marsilya', 'Lyon', 'Toulouse', 'Nis', 'Nantes', 'Strasbourg', 'Montpellier', 'Bordeaux', 'Lille'];
/** Gürcistan. */
const GE_CITIES = ['Tiflis', 'Batum', 'Kutaisi', 'Rustavi', 'Sukhumi', 'Zugdidi'];
/** Yunanistan. */
const GR_CITIES = ['Atina', 'Selanik', 'Patras', 'Heraklion', 'Larissa', 'Volos', 'Rhodes'];
/** Macaristan. */
const HU_CITIES = ['Budapeşte', 'Debrecen', 'Szeged', 'Miskolc', 'Pécs', 'Győr'];
/** Hindistan. */
const IN_CITIES = ['Mumbai', 'Delhi', 'Bangalore', 'Hyderabad', 'Chennai', 'Kolkata', 'Pune', 'Ahmedabad'];
/** Irak. */
const IQ_CITIES = ['Bağdat', 'Basra', 'Musul', 'Erbil', 'Süleymaniye', 'Necef', 'Kerkük'];
/** İran. */
const IR_CITIES = ['Tahran', 'Meşhed', 'İsfahan', 'Şiraz', 'Tebriz', 'Kerec', 'Kum'];
/** İtalya. */
const IT_CITIES = ['Roma', 'Milano', 'Napoli', 'Torino', 'Palermo', 'Cenova', 'Bologna', 'Floransa', 'Venedik'];
/** Japonya. */
const JP_CITIES = ['Tokyo', 'Osaka', 'Yokohama', 'Nagoya', 'Sapporo', 'Kyoto', 'Kobe', 'Fukuoka'];
/** Güney Kore. */
const KR_CITIES = ['Seul', 'Busan', 'Incheon', 'Daegu', 'Daejeon', 'Gwangju', 'Suwon', 'Ulsan'];
/** Kuveyt. */
const KW_CITIES = ['Kuveyt City', 'Hawally', 'Salmiya', 'Jahra', 'Farwaniya', 'Mubarak Al-Kabeer'];
/** Kazakistan. */
const KZ_CITIES = ['Almatı', 'Astana', 'Şımkent', 'Aktöbe', 'Karaganda', 'Taraz', 'Pavlodar'];
/** Lübnan. */
const LB_CITIES = ['Beyrut', 'Tripoli', 'Sidon', 'Tyre', 'Zahle', 'Jounieh'];
/** Hollanda. */
const NL_CITIES = ['Amsterdam', 'Rotterdam', 'Lahey', 'Utrecht', 'Eindhoven', 'Groningen', 'Tilburg'];
/** Norveç. */
const NO_CITIES = ['Oslo', 'Bergen', 'Trondheim', 'Stavanger', 'Drammen', 'Fredrikstad', 'Tromsø'];
/** Polonya. */
const PL_CITIES = ['Varşova', 'Krakov', 'Łódź', 'Wrocław', 'Poznań', 'Gdańsk', 'Szczecin', 'Lublin'];
/** Katar. */
const QA_CITIES = ['Doha', 'Al Rayyan', 'Al Wakrah', 'Al Khor', 'Lusail'];
/** Romanya. */
const RO_CITIES = ['Bükreş', 'Cluj-Napoca', 'Timişoara', 'Iaşi', 'Constanța', 'Craiova', 'Braşov'];
/** Rusya. */
const RU_CITIES = ['Moskova', 'St. Petersburg', 'Novosibirsk', 'Yekaterinburg', 'Nijniy Novgorod', 'Kazan', 'Samara', 'Çelyabinsk', 'Rostov-na-Donu', 'Soçi'];
/** Suudi Arabistan. */
const SA_CITIES = ['Riyad', 'Cidde', 'Mekke', 'Medine', 'Dammam', 'Tabuk', 'Hail'];
/** İsveç. */
const SE_CITIES = ['Stockholm', 'Göteborg', 'Malmö', 'Uppsala', 'Västerås', 'Örebro', 'Linköping'];
/** Ukrayna. */
const UA_CITIES = ['Kiev', 'Harkov', 'Odessa', 'Dinyeper', 'Donetsk', 'Lviv', 'Zaporijya'];
/** BAE. */
const AE_CITIES = ['Dubai', 'Abu Dabi', 'Şarja', 'Acman', 'Ras Al Khaimah', 'Fujairah', 'Umm Al Quwain', 'Al Ain'];

/** ülke kodu → şehir listesi map'i. */
export const CITIES_BY_COUNTRY: Record<string, ReadonlyArray<string>> = {
  TR: TR_CITIES,
  DE: DE_CITIES,
  GB: GB_CITIES,
  US: US_CITIES,
  AT: AT_CITIES,
  AZ: AZ_CITIES,
  BE: BE_CITIES,
  BG: BG_CITIES,
  CA: CA_CITIES,
  CH: CH_CITIES,
  CN: CN_CITIES,
  CZ: CZ_CITIES,
  DK: DK_CITIES,
  EG: EG_CITIES,
  ES: ES_CITIES,
  FR: FR_CITIES,
  GE: GE_CITIES,
  GR: GR_CITIES,
  HU: HU_CITIES,
  IN: IN_CITIES,
  IQ: IQ_CITIES,
  IR: IR_CITIES,
  IT: IT_CITIES,
  JP: JP_CITIES,
  KR: KR_CITIES,
  KW: KW_CITIES,
  KZ: KZ_CITIES,
  LB: LB_CITIES,
  NL: NL_CITIES,
  NO: NO_CITIES,
  PL: PL_CITIES,
  QA: QA_CITIES,
  RO: RO_CITIES,
  RU: RU_CITIES,
  SA: SA_CITIES,
  SE: SE_CITIES,
  UA: UA_CITIES,
  AE: AE_CITIES,
};

/** Seçili ülke için şehir listesini döner; boşsa boş dizi. */
export function citiesOf(countryCode: string | null | undefined): ReadonlyArray<string> {
  if (!countryCode) return [];
  return CITIES_BY_COUNTRY[countryCode] ?? [];
}

/**
 * Şehir select'inde gösterilecek etiket. Türkiye için "34 - İstanbul" gibi
 * plaka kodu ekler; diğer ülkelerde sade şehir adını döner. Saklanan değer
 * her zaman şehir adının kendisidir (etiket sadece görünüm).
 */
export function cityLabel(countryCode: string | null | undefined, city: string): string {
  if (countryCode === 'TR') {
    const plate = TR_PLATE_BY_CITY[city];
    if (plate) return `${plate} - ${city}`;
  }
  return city;
}
