// Backend API yanıt zarfı
export interface APIResponse<T = unknown> {
  success: boolean;
  message: string | null;
  data: T | null;
}

// Auth
export interface LoginRequest {
  email: string;
  password: string;
}

export interface RefreshTokenRequest {
  refresh_token: string;
}

export interface TokenResponse {
  access_token: string;
  refresh_token: string;
  token_type: string;
  must_change_password?: boolean;
  email_verified?: boolean;
}

// Registration (şirket başvurusu)
export interface RegistrationCreate {
  company_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone?: string;
}

export interface RegistrationResponse {
  id: string;
  company_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone: string | null;
  status: string;
  admin_notes: string | null;
  tenant_id?: string | null;
  created_at: string;
}

/** PATCH /registrations/:id onay/red yanıtı (onayda geçici şifre tek seferlik döner). */
export interface TenantInfoSummary {
  id: string;
  name: string;
  slug: string;
  schema_name: string;
  api_key: string;
  seat_limit: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface RegistrationApprovalResult {
  registration: RegistrationResponse;
  tenant: TenantInfoSummary | null;
  generated_password: string | null;
}

export interface PartnerCodeSettingItem {
  group_code: string;
  partner_code: string;
}

export interface PartnerCodePreviewResponse {
  group_code: string;
  configured_partner_code: string;
  next_partner_code: string;
}

// Tenant
export interface TenantResponse {
  id: string;
  name: string;
  slug: string;
  schema_name: string;
  api_key: string;
  seat_limit: number;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** GET /tenants (admin) — başvuru ile açılan şirketlerde dolar. */
export interface TenantAdminListItem extends TenantResponse {
  registration_contact_email?: string | null;
  registration_contact_name?: string | null;
  total_user_count: number;
  active_user_count: number;
  passive_user_count: number;
  remaining_seats: number;
  primary_user?: TenantPrimaryUserSummary | null;
}

export interface TenantStatusUpdatePayload {
  is_active?: boolean;
  seat_limit?: number;
  primary_user_is_superuser?: boolean;
  primary_user_permissions?: string[];
}

export interface TenantPrimaryUserSummary {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_superuser: boolean;
  permissions: string[];
  created_at: string;
}

export interface TenantCurrentSummary {
  id: string;
  name: string;
  slug: string;
  seat_limit: number;
  is_active: boolean;
  total_user_count: number;
  active_user_count: number;
  passive_user_count: number;
  remaining_seats: number;
}

// User
export interface UserResponse {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_superuser: boolean;
  permissions: string[];
  must_change_password?: boolean;
  email_verified?: boolean;
  created_at: string;
}

export interface ForgotPasswordRequest {
  email: string;
}

export interface ValidatePasswordResetTokenRequest {
  email: string;
  token: string;
}

export interface ResetPasswordRequest {
  email: string;
  token: string;
  new_password: string;
}

export interface VerifyEmailRequest {
  token: string;
}

export interface SendEmailChangeVerificationRequest {
  new_email: string;
}

export interface ConfirmEmailChangeRequest {
  new_email: string;
  token: string;
}

export type PermissionKind = 'screen' | 'tab' | 'action';

export interface PermissionCatalogItem {
  key: string;
  label: string;
  description: string;
  group: string;
  kind: PermissionKind;
  assignable: boolean;
  requires: string[];
}

export interface PermissionRouteItem {
  id: string;
  href: string;
  label: string;
  kind: Extract<PermissionKind, 'screen' | 'tab'>;
  required: string[];
  icon: string;
  order: number;
  section_root?: string | null;
  show_in_sidebar: boolean;
  show_in_quick_actions: boolean;
  end: boolean;
  match_prefix?: string | null;
  quick_action_title?: string | null;
  quick_action_description?: string | null;
  /** Alt menü üst satırının `href` değeri (örn. `/dashboard/bom`) */
  parent_href?: string | null;
}

export interface AuthorizationCatalogResponse {
  permissions: PermissionCatalogItem[];
  routes: PermissionRouteItem[];
}

/** Partner (iş ortağı / cari) — tenant bazlı; API ``X-Tenant-ID`` ile izole. */
export type PartnerType = 'ORGANIZATION' | 'PERSON';
export type PartnerStatus = 'ACTIVE' | 'PASSIVE';
export type PartnerAddressType = 'INVOICE' | 'DELIVERY' | 'HQ' | 'OTHER';
export type PartnerEInvoiceStatus = 'UNKNOWN' | 'YES' | 'NO';
export type PartnerEDocSendMethod = 'NONE' | 'EMAIL' | 'PORTAL';

export interface PartnerAddressDto {
  id?: string;
  label: string;
  type: PartnerAddressType;
  country: string;
  city: string;
  district: string;
  neighborhood?: string | null;
  postal_code?: string | null;
  line1: string;
  line2?: string | null;
  is_default_invoice?: boolean | null;
  is_default_delivery?: boolean | null;
}

export interface PartnerContactDto {
  id?: string;
  full_name: string;
  department?: string | null;
  position?: string | null;
  phone?: string | null;
  email?: string | null;
  note?: string | null;
  is_default?: boolean | null;
}

export interface PartnerBankAccountDto {
  id?: string;
  account_name?: string | null;
  iban?: string | null;
  bank_name?: string | null;
  branch_name?: string | null;
  swift?: string | null;
  currency?: string | null;
  is_default?: boolean | null;
}

export interface PartnerCustomerRoleDto {
  sales_term_days?: number | null;
  default_discount_rate?: number | null;
  credit_limit?: number | null;
  min_order_amount?: number | null;
  sales_blocked?: boolean;
  sales_block_reason?: string | null;
  e_invoice_status?: PartnerEInvoiceStatus;
  e_doc_send_method?: PartnerEDocSendMethod;
  e_doc_email?: string | null;
}

export interface PartnerSupplierRoleDto {
  purchase_term_days?: number | null;
  lead_time_days?: number | null;
  min_order_amount?: number | null;
  purchasing_blocked?: boolean;
  purchasing_block_reason?: string | null;
  bank_accounts?: PartnerBankAccountDto[];
}

export interface PartnerResponse {
  id: string;
  code: string;
  partner_type: PartnerType;
  status: PartnerStatus;
  legal_name: string | null;
  first_name: string | null;
  last_name: string | null;
  search_name: string | null;
  group_code: string | null;
  tags: string[];
  note: string | null;
  country: string;
  tax_id: string | null;
  tax_office: string | null;
  mersis_no: string | null;
  trade_registry_no: string | null;
  phone1: string | null;
  phone2: string | null;
  email1: string | null;
  email2: string | null;
  website: string | null;
  addresses: PartnerAddressDto[];
  contacts: PartnerContactDto[];
  roles: { is_customer: boolean; is_supplier: boolean; is_personnel: boolean };
  customer: PartnerCustomerRoleDto | null;
  supplier: PartnerSupplierRoleDto | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

export interface PartnerCreatePayload {
  code: string;
  partner_type: PartnerType;
  country: string;
  legal_name?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  search_name?: string | null;
  group_code?: string | null;
  tags?: string[] | null;
  note?: string | null;
  tax_id?: string | null;
  tax_office?: string | null;
  mersis_no?: string | null;
  trade_registry_no?: string | null;
  phone1?: string | null;
  phone2?: string | null;
  email1?: string | null;
  email2?: string | null;
  website?: string | null;
  addresses: Array<{
    id?: string | null;
    label: string;
    type: PartnerAddressType;
    country: string;
    city: string;
    district: string;
    neighborhood?: string | null;
    postal_code?: string | null;
    line1: string;
    line2?: string | null;
    is_default_invoice?: boolean | null;
    is_default_delivery?: boolean | null;
  }>;
  contacts?: Array<{
    id?: string | null;
    full_name: string;
    department?: string | null;
    position?: string | null;
    phone?: string | null;
    email?: string | null;
    note?: string | null;
    is_default?: boolean | null;
  }> | null;
  roles: { is_customer: boolean; is_supplier: boolean; is_personnel: boolean };
  customer?: {
    sales_term_days?: number | null;
    default_discount_rate?: number | null;
    credit_limit?: number | null;
    min_order_amount?: number | null;
    sales_blocked?: boolean;
    sales_block_reason?: string | null;
    e_invoice_status?: PartnerEInvoiceStatus;
    e_doc_send_method?: PartnerEDocSendMethod;
    e_doc_email?: string | null;
  } | null;
  supplier?: {
    purchase_term_days?: number | null;
    lead_time_days?: number | null;
    min_order_amount?: number | null;
    purchasing_blocked?: boolean;
    purchasing_block_reason?: string | null;
    bank_accounts?: Array<{
      id?: string | null;
      account_name?: string | null;
      iban?: string | null;
      bank_name?: string | null;
      branch_name?: string | null;
      swift?: string | null;
      currency?: string | null;
      is_default?: boolean | null;
    }>;
  } | null;
}

/** PUT /partners/:id — oluşturma ile aynı gövde. */
export type PartnerReplacePayload = PartnerCreatePayload;

export interface PartnerPatchPayload {
  status?: PartnerStatus;
  note?: string | null;
  search_name?: string | null;
  phone1?: string | null;
  email1?: string | null;
}

// Malzeme / envanter (tenant)
export interface MaterialGroupResponse {
  id: string;
  code: string;
  name: string;
  parent_id: string | null;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** GET /api/v1/vat-rates — Türkiye standart KDV dilimleri */
export interface TurkeyVatRateOption {
  rate_percent: string;
  label: string;
}

export interface UnitOfMeasureResponse {
  id: string;
  code: string;
  name: string;
  international_code: string | null;
  is_active: boolean;
  /** Sunucunun otomatik eklediği sabit birim; düzenlenemez. */
  is_system: boolean;
  created_at: string;
  updated_at: string;
}

export interface MaterialResponse {
  id: string;
  material_number: string;
  name: string;
  short_name: string | null;
  description: string | null;
  material_type: string;
  material_group_id: string | null;
  procurement_type: string;
  base_unit_of_measure_id: string;
  purchase_unit_of_measure_id: string | null;
  sales_unit_of_measure_id: string | null;
  stock_unit_of_measure_id: string | null;
  purchase_price: string;
  sales_price: string;
  currency: string;
  vat_rate: string;
  purchase_vat_rate: string | null;
  sales_vat_rate: string | null;
  special_consumption_tax_rate: string;
  withholding_tax_code: string | null;
  stock_management_enabled: boolean;
  batch_tracking_enabled: boolean;
  serial_tracking_enabled: boolean;
  allow_negative_stock: boolean;
  min_stock_level: string;
  max_stock_level: string;
  critical_stock_level: string;
  reorder_quantity: string | null;
  lead_time_days: number | null;
  gtin: string | null;
  gl_account_code: string | null;
  is_active: boolean;
  bundle_type: string | null;
  legacy_material_number: string | null;
  source_system: string | null;
  migration_notes: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
}

/** PATCH /api/v1/materials/:id — alanların çoğu opsiyonel */
export interface MaterialPatchPayload {
  name?: string | null;
  short_name?: string | null;
  description?: string | null;
  material_group_id?: string | null;
  procurement_type?: string;
  purchase_unit_of_measure_id?: string | null;
  sales_unit_of_measure_id?: string | null;
  stock_unit_of_measure_id?: string | null;
  purchase_price?: number;
  sales_price?: number;
  currency?: string;
  vat_rate?: number;
  purchase_vat_rate?: number | null;
  sales_vat_rate?: number | null;
  special_consumption_tax_rate?: number;
  withholding_tax_code?: string | null;
  stock_management_enabled?: boolean;
  batch_tracking_enabled?: boolean;
  serial_tracking_enabled?: boolean;
  allow_negative_stock?: boolean;
  min_stock_level?: number;
  max_stock_level?: number;
  critical_stock_level?: number;
  reorder_quantity?: number | null;
  lead_time_days?: number | null;
  gtin?: string | null;
  gl_account_code?: string | null;
  is_active?: boolean;
  bundle_type?: string | null;
  legacy_material_number?: string | null;
  source_system?: string | null;
  migration_notes?: string | null;
}

export interface NextMaterialNumberResponse {
  next_number: string;
}

export interface MaterialGroupCreatePayload {
  code: string;
  name: string;
  parent_id?: string | null;
  is_active?: boolean;
}

export interface MaterialGroupPatchPayload {
  name?: string | null;
  parent_id?: string | null;
  is_active?: boolean;
}

export interface UnitOfMeasurePatchPayload {
  name?: string | null;
  international_code?: string | null;
  is_active?: boolean;
}

export interface MaterialCreatePayload {
  material_number: string;
  name: string;
  short_name?: string | null;
  description?: string | null;
  material_type: string;
  material_group_id?: string | null;
  procurement_type: string;
  base_unit_of_measure_id: string;
  purchase_unit_of_measure_id?: string | null;
  sales_unit_of_measure_id?: string | null;
  stock_unit_of_measure_id?: string | null;
  purchase_price?: number;
  sales_price?: number;
  currency?: string;
  vat_rate?: number;
  purchase_vat_rate?: number | null;
  sales_vat_rate?: number | null;
  special_consumption_tax_rate?: number;
  withholding_tax_code?: string | null;
  stock_management_enabled?: boolean;
  batch_tracking_enabled?: boolean;
  serial_tracking_enabled?: boolean;
  allow_negative_stock?: boolean;
  min_stock_level?: number;
  max_stock_level?: number;
  critical_stock_level?: number;
  reorder_quantity?: number | null;
  lead_time_days?: number | null;
  gtin?: string | null;
  gl_account_code?: string | null;
  is_active?: boolean;
  bundle_type?: string | null;
  legacy_material_number?: string | null;
  source_system?: string | null;
  migration_notes?: string | null;
}

export interface UnitOfMeasureCreatePayload {
  code: string;
  name: string;
  international_code?: string | null;
  is_active?: boolean;
}

// BOM / ürün ağacı
export interface BomLineInput {
  line_number: number;
  component_material_id: string;
  quantity: string;
  unit_of_measure_id: string;
  scrap_rate?: string;
  is_critical?: boolean;
  note?: string | null;
}

export interface BomLineResponse {
  id: string;
  bom_header_id: string;
  line_number: number;
  component_material_id: string;
  quantity: string;
  unit_of_measure_id: string;
  scrap_rate: string;
  is_critical: boolean;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface BomHeaderCreatePayload {
  material_id: string;
  bom_code: string;
  name: string;
  description?: string | null;
  version?: number;
  status?: string;
  base_quantity?: string;
  base_unit_id: string;
  lines: BomLineInput[];
}

export interface BomHeaderPatchPayload {
  name?: string | null;
  description?: string | null;
  version?: number | null;
  status?: string | null;
  base_quantity?: string | null;
  base_unit_id?: string | null;
  is_active?: boolean | null;
  lines?: BomLineInput[] | null;
}

export interface BomHeaderResponse {
  id: string;
  material_id: string;
  bom_code: string;
  name: string;
  description: string | null;
  version: number;
  status: string;
  base_quantity: string;
  base_unit_id: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  lines: BomLineResponse[];
}

export interface BomTreeNode {
  material_id: string;
  material_number: string | null;
  material_name: string | null;
  quantity: string;
  unit_of_measure_id: string;
  scrap_rate: string;
  line_number: number;
  children: BomTreeNode[];
}

export interface BomProduceRequestPayload {
  quantity: string;
}

// Stok
export interface MovementTypeInfo {
  code: string;
  label_tr: string;
  stock_effect: number;
  reversal_code: string | null;
  is_manual: boolean;
}

export interface StockBalanceResponse {
  id: string;
  material_id: string;
  on_hand_quantity: string;
  reserved_quantity: string;
  available_quantity: string;
  unit_of_measure_id: string;
  last_movement_at: string | null;
  updated_at: string;
}

export interface StockMovementCreatePayload {
  movement_type: string;
  material_id: string;
  quantity: string;
  unit_of_measure_id: string;
  reference_type?: string | null;
  reference_id?: string | null;
  bom_header_id?: string | null;
  reversed_movement_id?: string | null;
  note?: string | null;
}

export interface StockMovementResponse {
  id: string;
  material_id: string;
  movement_type: string;
  movement_type_label_tr?: string | null;
  quantity: string;
  unit_of_measure_id: string;
  reference_type: string | null;
  reference_id: string | null;
  bom_header_id: string | null;
  reversed_movement_id: string | null;
  note: string | null;
  movement_date: string;
  created_at: string;
  created_by: string | null;
  created_by_display?: string | null;
}

// Malzeme – tedarikçi
export interface MaterialSupplierCreatePayload {
  partner_id: string;
  is_preferred?: boolean;
  supplier_material_code?: string | null;
  supplier_lead_time_days?: number | null;
  min_order_quantity?: string | null;
  supplier_price?: string | null;
  currency?: string;
  note?: string | null;
}

export interface MaterialSupplierPatchPayload {
  is_preferred?: boolean | null;
  supplier_material_code?: string | null;
  supplier_lead_time_days?: number | null;
  min_order_quantity?: string | null;
  supplier_price?: string | null;
  currency?: string | null;
  note?: string | null;
}

export interface MaterialSupplierResponse {
  id: string;
  material_id: string;
  partner_id: string;
  is_preferred: boolean;
  supplier_material_code: string | null;
  supplier_lead_time_days: number | null;
  min_order_quantity: string | null;
  supplier_price: string | null;
  currency: string;
  note: string | null;
  created_at: string;
  updated_at: string;
}

export interface WithholdingCodeOption {
  code: string;
  name: string;
  rate_numerator: number;
  rate_label: string;
  is_enabled: boolean;
}
