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

/** Türkiye — 81 il. */
const TR_CITIES = [
  'Adana', 'Adıyaman', 'Afyonkarahisar', 'Ağrı', 'Aksaray', 'Amasya', 'Ankara',
  'Antalya', 'Ardahan', 'Artvin', 'Aydın', 'Balıkesir', 'Bartın', 'Batman',
  'Bayburt', 'Bilecik', 'Bingöl', 'Bitlis', 'Bolu', 'Burdur', 'Bursa',
  'Çanakkale', 'Çankırı', 'Çorum', 'Denizli', 'Diyarbakır', 'Düzce', 'Edirne',
  'Elazığ', 'Erzincan', 'Erzurum', 'Eskişehir', 'Gaziantep', 'Giresun',
  'Gümüşhane', 'Hakkari', 'Hatay', 'Iğdır', 'Isparta', 'İstanbul', 'İzmir',
  'Kahramanmaraş', 'Karabük', 'Karaman', 'Kars', 'Kastamonu', 'Kayseri',
  'Kırıkkale', 'Kırklareli', 'Kırşehir', 'Kilis', 'Kocaeli', 'Konya', 'Kütahya',
  'Malatya', 'Manisa', 'Mardin', 'Mersin', 'Muğla', 'Muş', 'Nevşehir', 'Niğde',
  'Ordu', 'Osmaniye', 'Rize', 'Sakarya', 'Samsun', 'Siirt', 'Sinop', 'Sivas',
  'Şanlıurfa', 'Şırnak', 'Tekirdağ', 'Tokat', 'Trabzon', 'Tunceli', 'Uşak',
  'Van', 'Yalova', 'Yozgat', 'Zonguldak',
];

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
