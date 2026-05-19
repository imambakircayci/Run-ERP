import { MATERIAL_TYPE_ORDER } from '@/features/materials/materialLabels';

/** Tek veri sayfası adı. */
export const MATERIAL_SHEET_NAME = 'Malzemeler';

/** Satır 1: bilgi; satır 2: başlık; satır 3+: veri. */
export const IMPORT_HINT_ROW = 1;
export const IMPORT_HEADER_ROW = 2;
export const IMPORT_DATA_FIRST_ROW = 3;

export const DATA_VALIDATION_LAST_ROW = 2000;

/** Dahili alan anahtarı (parse / ekran mantığı). */
export type SimpleMaterialImportFieldKey =
  | 'legacy_material_number'
  | 'name'
  | 'base_unit_of_measure_code'
  | 'material_type_tr'
  | 'purchase_price'
  | 'sales_price'
  | 'vat_rate'
  | 'brand'
  | 'opening_quantity'
  | 'allow_negative_stock'
  | 'inherit_legacy_number';

export type SimpleMaterialColumnDef = {
  key: SimpleMaterialImportFieldKey;
  /** Excel 2. satır başlığı (Türkçe). */
  headerTr: string;
  /** Excel 1. satır kısa yardım. */
  hintTr: string;
  required: boolean;
};

export const SIMPLE_MATERIAL_IMPORT_COLUMNS: SimpleMaterialColumnDef[] = [
  {
    key: 'legacy_material_number',
    headerTr: 'Eski malzeme numarası',
    hintTr: 'Opsiyonel. Eski sistemdeki referans no. "Eski no devral" seçiliyse malzeme numarası bu olur (en fazla 40 karakter).',
    required: false,
  },
  {
    key: 'name',
    headerTr: 'Malzeme adı',
    hintTr: 'Zorunlu. Kartta görünen ad / açıklama.',
    required: true,
  },
  {
    key: 'base_unit_of_measure_code',
    headerTr: 'Birim (kod)',
    hintTr: 'Zorunlu. Sistemdeki birim kodu (ör. AD, KG).',
    required: true,
  },
  {
    key: 'material_type_tr',
    headerTr: 'Tür',
    hintTr: `Zorunlu. Listeden: ${MATERIAL_TYPE_ORDER.map((x) => x.labelTr).join(', ')}.`,
    required: true,
  },
  {
    key: 'purchase_price',
    headerTr: 'Alış fiyatı',
    hintTr: 'Opsiyonel. Boşsa 0.',
    required: false,
  },
  {
    key: 'sales_price',
    headerTr: 'Satış fiyatı',
    hintTr: 'Opsiyonel. Boşsa 0.',
    required: false,
  },
  {
    key: 'vat_rate',
    headerTr: 'KDV (%)',
    hintTr: 'Opsiyonel. 0, 1, 10 veya 20 (alış ve satış KDV aynı).',
    required: false,
  },
  {
    key: 'brand',
    headerTr: 'Marka',
    hintTr: 'Opsiyonel.',
    required: false,
  },
  {
    key: 'opening_quantity',
    headerTr: 'Açılış stoğu (miktar)',
    hintTr: 'Opsiyonel. Negatif değer girilebilir (varsayılan depoya 561/562 ile yazılır); negatif için "Negatif stoka izin" Evet olmalı. Hizmette kullanılmaz.',
    required: false,
  },
  {
    key: 'allow_negative_stock',
    headerTr: 'Negatif stoka izin',
    hintTr: 'Opsiyonel. Evet/Hayır veya true/false. Boş: Hayır.',
    required: false,
  },
  {
    key: 'inherit_legacy_number',
    headerTr: 'Eski no malzeme no olsun',
    hintTr: 'Opsiyonel. Evet: malzeme numarası = eski malzeme numarası. Boş/Hayır: sistem sıra numarası verir.',
    required: false,
  },
];

export function simpleImportColumnIndex(key: SimpleMaterialImportFieldKey): number {
  const i = SIMPLE_MATERIAL_IMPORT_COLUMNS.findIndex((c) => c.key === key);
  if (i < 0) throw new Error(`Unknown column key: ${key}`);
  return i;
}

export function excelColumnLetter(zeroBasedIndex: number): string {
  let n = zeroBasedIndex + 1;
  let s = '';
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

/** Excel veri doğrulama: Tür sütunu için Türkçe liste (virgülle). */
export function materialTypeExcelListFormula(): string {
  const joined = MATERIAL_TYPE_ORDER.map((x) => x.labelTr).join(',');
  return `"${joined}"`;
}
