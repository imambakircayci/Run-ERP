/** Satış paketi (set / kit) — frontend tipleri. Backend `schemas/sales_package.py` ile hizalı. */

export type SalesPackageStatus = 'draft' | 'active' | 'passive';

export interface SalesPackageLineInput {
  line_no: number;
  material_id: string;
  quantity: number;
  uom_id: string;
  unit_price?: number | null;
  discount_percent?: number;
  is_mandatory?: boolean;
}

export interface SalesPackageLineRead {
  id: string;
  package_id: string;
  line_no: number;
  material_id: string;
  quantity: string;
  uom_id: string;
  unit_price: string | null;
  discount_percent: string;
  is_mandatory: boolean;
  created_at: string;
  updated_at: string;
}

export interface SalesPackageCreatePayload {
  name: string;
  name_auto_generated?: boolean;
  name_template?: string | null;
  description?: string | null;
  status?: SalesPackageStatus;
  currency_code?: string;
  base_price?: number | null;
  valid_from?: string | null;
  valid_to?: string | null;
  lines: SalesPackageLineInput[];
}

export type SalesPackageUpdatePayload = Partial<SalesPackageCreatePayload>;

export interface SalesPackageRead {
  id: string;
  package_no: string;
  name: string;
  name_auto_generated: boolean;
  name_template: string | null;
  description: string | null;
  status: SalesPackageStatus;
  currency_code: string;
  base_price: string | null;
  valid_from: string | null;
  valid_to: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  lines: SalesPackageLineRead[];
}

export interface SalesPackageListItem {
  id: string;
  package_no: string;
  name: string;
  status: SalesPackageStatus;
  line_count: number;
  currency_code: string;
  base_price: string | null;
  valid_from: string | null;
  valid_to: string | null;
  updated_at: string;
}

export interface SalesPackageListFilters {
  q?: string;
  status?: SalesPackageStatus | '';
  valid_on?: string;
}

export const SALES_PACKAGE_STATUS_LABEL: Record<SalesPackageStatus, string> = {
  draft: 'Taslak',
  active: 'Aktif',
  passive: 'Pasif',
};
