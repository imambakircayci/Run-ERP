import ExcelJS from 'exceljs';
import { materialTypeFromTurkishLabel } from '@/features/materials/materialLabels';
import type { MaterialCreatePayload } from '@/types';
import {
  IMPORT_DATA_FIRST_ROW,
  IMPORT_HEADER_ROW,
  MATERIAL_SHEET_NAME,
  SIMPLE_MATERIAL_IMPORT_COLUMNS,
  type SimpleMaterialImportFieldKey,
} from './materialBulkColumns';

export type ImportRefMaps = {
  unitsByCode: Map<string, string>;
};

export type ParseImportRowError = { excelRow: number; messages: string[] };

export type ParsedSimpleMaterialRow = {
  create: MaterialCreatePayload;
  openingQuantity: number;
  /** Evet ise malzeme numarası = eski malzeme numarası; değilse sistem sıra numarası verir. */
  inheritLegacyNumber: boolean;
};

/** Malzeme numarası alanı backend'de en fazla 40 karakter. */
const MATERIAL_NUMBER_MAX = 40;

export type ParseMaterialImportResult = {
  rows: ParsedSimpleMaterialRow[];
  rowErrors: ParseImportRowError[];
};

function cellStr(v: unknown): string {
  if (v == null || v === undefined) return '';
  if (typeof v === 'boolean') return v ? 'true' : 'false';
  if (typeof v === 'number' && Number.isFinite(v)) return String(v);
  if (typeof v === 'object' && v !== null && 'richText' in (v as object)) {
    const rt = (v as { richText?: { text: string }[] }).richText;
    if (Array.isArray(rt)) return rt.map((x) => x.text).join('').trim();
  }
  if (typeof v === 'object' && v !== null && 'result' in (v as object)) {
    const r = (v as { result?: unknown }).result;
    return cellStr(r);
  }
  return String(v).trim();
}

function parseBool(s: string): boolean | undefined {
  const t = s.trim().toLowerCase();
  if (!t) return undefined;
  if (['true', '1', 'evet', 'yes', 'e'].includes(t)) return true;
  if (['false', '0', 'hayır', 'hayir', 'no', 'h'].includes(t)) return false;
  return undefined;
}

function parseNum(s: string): number | undefined {
  const t = s.replace(/\s/g, '').replace(',', '.');
  if (!t) return undefined;
  const n = Number(t);
  return Number.isFinite(n) ? n : undefined;
}

const ALLOWED_VAT = new Set([0, 1, 10, 20]);

function normalizeHeader(s: string): string {
  return s
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/\p{M}/gu, '');
}

/** Her alan anahtarı → 0 tabanlı sütun indeksi (satır hücresi = indeks + 1). */
function resolveColumnMap(headerRow: ExcelJS.Row): Map<SimpleMaterialImportFieldKey, number> {
  const byNormExpected = new Map<string, SimpleMaterialImportFieldKey>();
  for (const col of SIMPLE_MATERIAL_IMPORT_COLUMNS) {
    byNormExpected.set(normalizeHeader(col.headerTr), col.key);
  }

  const keyToIndex = new Map<SimpleMaterialImportFieldKey, number>();
  const maxCol = Math.max(headerRow.cellCount, SIMPLE_MATERIAL_IMPORT_COLUMNS.length);
  for (let c = 1; c <= maxCol; c++) {
    const h = normalizeHeader(cellStr(headerRow.getCell(c).value));
    if (!h) continue;
    const key = byNormExpected.get(h);
    if (key) keyToIndex.set(key, c - 1);
  }

  if (keyToIndex.size >= 3) return keyToIndex;

  return new Map(SIMPLE_MATERIAL_IMPORT_COLUMNS.map((col, i) => [col.key, i]));
}

function readRowCells(row: ExcelJS.Row, keyToIndex: Map<SimpleMaterialImportFieldKey, number>): Record<
  SimpleMaterialImportFieldKey,
  string
> {
  const out = {} as Record<SimpleMaterialImportFieldKey, string>;
  for (const col of SIMPLE_MATERIAL_IMPORT_COLUMNS) {
    const idx = keyToIndex.get(col.key) ?? SIMPLE_MATERIAL_IMPORT_COLUMNS.indexOf(col);
    out[col.key] = cellStr(row.getCell(idx + 1).value);
  }
  return out;
}

function emptyCells(cells: Record<SimpleMaterialImportFieldKey, string>): boolean {
  return SIMPLE_MATERIAL_IMPORT_COLUMNS.every((c) => !cells[c.key].trim());
}

export async function parseMaterialImportFile(
  file: File,
  maps: ImportRefMaps,
): Promise<ParseMaterialImportResult> {
  const buf = await file.arrayBuffer();
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);

  const sheet = wb.getWorksheet(MATERIAL_SHEET_NAME) ?? wb.worksheets[0] ?? null;

  if (!sheet) {
    return { rows: [], rowErrors: [{ excelRow: 0, messages: ['Çalışma sayfası bulunamadı.'] }] };
  }

  const keyToIndex = resolveColumnMap(sheet.getRow(IMPORT_HEADER_ROW));

  const rows: ParsedSimpleMaterialRow[] = [];
  const rowErrors: ParseImportRowError[] = [];

  const lastRow = sheet.rowCount || 1;
  for (let r = IMPORT_DATA_FIRST_ROW; r <= lastRow; r++) {
    const excelRow = r;
    const row = sheet.getRow(r);
    const cells = readRowCells(row, keyToIndex);
    if (emptyCells(cells)) continue;

    const msgs: string[] = [];

    const legacy = cells.legacy_material_number.trim();
    const name = cells.name.trim();
    const baseCode = cells.base_unit_of_measure_code.trim();
    const typeTr = cells.material_type_tr.trim();
    const purchaseStr = cells.purchase_price;
    const salesStr = cells.sales_price;
    const vatStr = cells.vat_rate;
    const brand = cells.brand.trim();
    const openStr = cells.opening_quantity;
    const negStr = cells.allow_negative_stock;
    const inheritLegacyNumber = parseBool(cells.inherit_legacy_number) ?? false;

    if (!name) msgs.push('Malzeme adı zorunlu');
    if (!baseCode) msgs.push('Birim (kod) zorunlu');
    const baseId = baseCode ? maps.unitsByCode.get(baseCode.toUpperCase()) ?? maps.unitsByCode.get(baseCode) : undefined;
    if (baseCode && !baseId) msgs.push(`Bilinmeyen birim kodu: ${baseCode}`);

    if (!typeTr) msgs.push('Tür zorunlu');
    const material_type = typeTr ? materialTypeFromTurkishLabel(typeTr) : undefined;
    if (typeTr && !material_type) msgs.push(`Tür geçersiz veya eşleşmedi: ${typeTr}`);

    const purchase_price = purchaseStr.trim() === '' ? 0 : parseNum(purchaseStr);
    if (purchase_price === undefined && purchaseStr.trim()) msgs.push('Alış fiyatı sayı değil');
    const sales_price = salesStr.trim() === '' ? 0 : parseNum(salesStr);
    if (sales_price === undefined && salesStr.trim()) msgs.push('Satış fiyatı sayı değil');

    let vat_rate: number | undefined;
    if (vatStr.trim()) {
      const v = parseNum(vatStr);
      if (v === undefined || !ALLOWED_VAT.has(v)) msgs.push('KDV (%) 0, 1, 10 veya 20 olmalı');
      else vat_rate = v;
    }

    let openingQuantity = 0;
    if (openStr.trim()) {
      const q = parseNum(openStr);
      if (q === undefined) msgs.push('Açılış stoğu sayı değil');
      else openingQuantity = q;
    }

    const allow_negative_stock = parseBool(negStr) ?? false;
    if (openingQuantity < 0 && !allow_negative_stock) {
      msgs.push('Negatif açılış stoğu için "Negatif stoka izin" Evet olmalı');
    }
    if (inheritLegacyNumber && !legacy) {
      msgs.push('"Eski no malzeme no olsun" Evet ama eski malzeme numarası boş');
    } else if (inheritLegacyNumber && legacy.length > MATERIAL_NUMBER_MAX) {
      msgs.push(`Eski malzeme numarası ${MATERIAL_NUMBER_MAX} karakteri aşamaz`);
    }

    if (msgs.length) {
      rowErrors.push({ excelRow, messages: msgs });
      continue;
    }

    const mt = material_type!;
    const stock_management_enabled = openingQuantity !== 0 && mt !== 'service';

    const create: MaterialCreatePayload = {
      material_number: '',
      name,
      material_type: mt,
      procurement_type: 'purchase',
      base_unit_of_measure_id: baseId!,
      all_branches: false,
      branch_ids: [],
      currency: 'TRY',
      is_active: true,
      stock_management_enabled,
      batch_tracking_enabled: false,
      serial_tracking_enabled: false,
      allow_negative_stock,
      purchase_price: purchase_price ?? 0,
      sales_price: sales_price ?? 0,
    };

    if (legacy) create.legacy_material_number = legacy;
    if (brand) create.brand = brand;
    if (vat_rate !== undefined) {
      create.vat_rate = vat_rate;
      create.purchase_vat_rate = vat_rate;
      create.sales_vat_rate = vat_rate;
    }

    rows.push({ create, openingQuantity, inheritLegacyNumber });
  }

  return { rows, rowErrors };
}
