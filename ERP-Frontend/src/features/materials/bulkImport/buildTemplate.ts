import ExcelJS from 'exceljs';
import { saveAs } from 'file-saver';
import {
  DATA_VALIDATION_LAST_ROW,
  IMPORT_DATA_FIRST_ROW,
  IMPORT_HEADER_ROW,
  IMPORT_HINT_ROW,
  MATERIAL_SHEET_NAME,
  SIMPLE_MATERIAL_IMPORT_COLUMNS,
  type SimpleMaterialImportFieldKey,
  excelColumnLetter,
  materialTypeExcelListFormula,
} from './materialBulkColumns';

export type TemplateRefUnit = { code: string; name: string };

export type BuildTemplateRefs = {
  units: TemplateRefUnit[];
};

type WorksheetWithDataValidations = ExcelJS.Worksheet & {
  dataValidations: { add: (address: string, validation: ExcelJS.DataValidation) => void };
};

export async function buildMaterialImportTemplateBlob(
  refs: BuildTemplateRefs,
  withSample: boolean,
): Promise<Blob> {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'ERP';
  wb.created = new Date();

  const activeUnits = refs.units.filter((u) => u.code?.trim());

  const ws = wb.addWorksheet(MATERIAL_SHEET_NAME) as WorksheetWithDataValidations;

  SIMPLE_MATERIAL_IMPORT_COLUMNS.forEach((col, i) => {
    const c = i + 1;
    const hintCell = ws.getRow(IMPORT_HINT_ROW).getCell(c);
    hintCell.value = col.hintTr;
    hintCell.font = { size: 10, color: { argb: 'FF94A3B8' } };
    hintCell.alignment = { wrapText: true, vertical: 'top' };

    const headCell = ws.getRow(IMPORT_HEADER_ROW).getCell(c);
    headCell.value = col.headerTr;
    headCell.font = { bold: true };
    headCell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFF1F5F9' },
    };

    ws.getColumn(c).width = col.key === 'name' || col.key === 'legacy_material_number' ? 28 : 18;
  });

  const last = DATA_VALIDATION_LAST_ROW;
  const colLet = (zeroIdx: number) => excelColumnLetter(zeroIdx);
  const typeCol = colLet(SIMPLE_MATERIAL_IMPORT_COLUMNS.findIndex((c) => c.key === 'material_type_tr'));
  const unitCol = colLet(SIMPLE_MATERIAL_IMPORT_COLUMNS.findIndex((c) => c.key === 'base_unit_of_measure_code'));
  const vatCol = colLet(SIMPLE_MATERIAL_IMPORT_COLUMNS.findIndex((c) => c.key === 'vat_rate'));
  const negCol = colLet(SIMPLE_MATERIAL_IMPORT_COLUMNS.findIndex((c) => c.key === 'allow_negative_stock'));
  const inheritCol = colLet(SIMPLE_MATERIAL_IMPORT_COLUMNS.findIndex((c) => c.key === 'inherit_legacy_number'));
  const dataStart = IMPORT_DATA_FIRST_ROW;

  const unitListCol = 'L';
  const unitListStart = 2;
  activeUnits.forEach((u, idx) => {
    ws.getRow(unitListStart + idx).getCell(12).value = u.code;
  });
  const unitListEnd = Math.max(unitListStart, unitListStart + Math.max(0, activeUnits.length - 1));

  const dv = (address: string, validation: ExcelJS.DataValidation) => {
    ws.dataValidations.add(address, validation);
  };

  dv(`${typeCol}${dataStart}:${typeCol}${last}`, {
    type: 'list',
    allowBlank: false,
    formulae: [materialTypeExcelListFormula()],
    showErrorMessage: true,
    errorStyle: 'error',
    errorTitle: 'Geçersiz',
    error: 'Listeden tür seçin (ön yüzdeki etiketlerle aynı).',
  });

  dv(`${unitCol}${dataStart}:${unitCol}${last}`, {
    type: 'list',
    allowBlank: false,
    formulae: [`=${MATERIAL_SHEET_NAME}!$${unitListCol}$${unitListStart}:$${unitListCol}$${unitListEnd}`],
    showErrorMessage: true,
    errorStyle: 'error',
    errorTitle: 'Geçersiz',
    error: 'Birim kodu listesinden seçin.',
  });

  dv(`${vatCol}${dataStart}:${vatCol}${last}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['"0,1,10,20"'],
  });

  dv(`${negCol}${dataStart}:${negCol}${last}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['"Evet,Hayır,true,false"'],
  });

  dv(`${inheritCol}${dataStart}:${inheritCol}${last}`, {
    type: 'list',
    allowBlank: true,
    formulae: ['"Evet,Hayır,true,false"'],
  });

  ws.getColumn(12).hidden = true;

  if (withSample && activeUnits.length > 0) {
    const u0 = activeUnits[0]!.code;
    const sampleRows: Record<SimpleMaterialImportFieldKey, string | number>[] = [
      {
        legacy_material_number: 'ESK-1001',
        name: 'Örnek mamul (silinebilir)',
        base_unit_of_measure_code: u0,
        material_type_tr: 'Mamul',
        purchase_price: 0,
        sales_price: 0,
        vat_rate: 20,
        brand: '',
        opening_quantity: 0,
        allow_negative_stock: 'Hayır',
        inherit_legacy_number: 'Hayır',
      },
      {
        legacy_material_number: 'ESK-2002',
        name: 'Örnek ticari mal (silinebilir)',
        base_unit_of_measure_code: u0,
        material_type_tr: 'Ticari mal',
        purchase_price: 100,
        sales_price: 150,
        vat_rate: 20,
        brand: 'Örnek Marka',
        opening_quantity: 25,
        allow_negative_stock: 'Hayır',
        inherit_legacy_number: 'Evet',
      },
    ];
    sampleRows.forEach((sample, ri) => {
      const row = ws.getRow(IMPORT_DATA_FIRST_ROW + ri);
      SIMPLE_MATERIAL_IMPORT_COLUMNS.forEach((col, i) => {
        row.getCell(i + 1).value = sample[col.key];
      });
    });
  }

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
}

export async function downloadMaterialImportTemplate(
  refs: BuildTemplateRefs,
  withSample: boolean,
  filename: string,
): Promise<void> {
  const blob = await buildMaterialImportTemplateBlob(refs, withSample);
  saveAs(blob, filename);
}
