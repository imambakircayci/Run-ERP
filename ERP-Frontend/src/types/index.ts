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

/** Şirket kaydı: tenant oluşturulur; şifre bu istekte verilir (e-posta gönderilmez). */
export interface SignupRequest {
  company_name: string;
  contact_name: string;
  contact_email: string;
  contact_phone?: string;
  password: string;
  /** Üyelik Sözleşmesi ve Gizlilik Politikası onayı (zorunlu). */
  accepted_terms: boolean;
  /** KVKK Aydınlatma Metni'nin okunduğu onayı (zorunlu). */
  accepted_kvkk_notice: boolean;
  /** Ticari elektronik ileti izni (isteğe bağlı). */
  accepted_marketing: boolean;
}

export interface SignupTenantInfo {
  id: string;
  name: string;
  slug: string;
  schema_name: string;
  api_key: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface SignupResponse {
  tenant: SignupTenantInfo;
}

export interface PartnerCodeSettingItem {
  group_code: string;
  partner_code: string;
}

/** Admin — genel banka kodları (GENERAL_BANKCODE). */
export interface GeneralBankCodeRow {
  bankcode: string;
  bank: string;
  bankdesc: string;
  bankacc: string | null;
  currency: string;
  checkacc: string | null;
  swift: string | null;
}

export interface ExchangeRateRow {
  rate_date: string;
  currency_code: string;
  rate_type: string;
  unit: number;
  value: string;
  source_url: string;
  fetched_at: string | null;
  updated_at: string | null;
}

export interface ExchangeRateDatePayload {
  requested_date: string;
  resolved_date: string;
  used_fallback: boolean;
  rates: ExchangeRateRow[];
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
  is_active: boolean;
  screen_override_route_ids?: string[];
  created_at: string;
  updated_at: string;
}

/** GET /tenants (admin) — başvuru ile açılan şirketlerde dolar. */
export interface TenantAdminListItem extends TenantResponse {
  registration_contact_email?: string | null;
  registration_contact_name?: string | null;
  registration_package_name?: string | null;
  requested_user_count: number;
  total_user_count: number;
  active_user_count: number;
  passive_user_count: number;
  primary_user?: TenantPrimaryUserSummary | null;
}

/** GET /tenants/:id/users-overview (admin, sistem anahtari) */
export interface TenantUserOverviewItem {
  user_id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_primary_admin: boolean;
  packages_text: string;
  modules_text: string;
  license_status_text: string;
}

export interface TenantUsersOverviewResponse {
  total_users: number;
  active_users: number;
  passive_users: number;
  users: TenantUserOverviewItem[];
}

export interface TenantStatusUpdatePayload {
  is_active?: boolean;
  primary_user_is_superuser?: boolean;
}

export interface TenantPrimaryUserSummary {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_superuser: boolean;
  created_at: string;
}

export interface TenantCurrentSummary {
  id: string;
  name: string;
  slug: string;
  is_active: boolean;
  total_user_count: number;
  active_user_count: number;
  passive_user_count: number;
}

// User
export interface UiLayoutSectionState {
  pinned_route_ids: string[];
}

export interface UiLayoutState {
  version?: number;
  sections?: Record<string, UiLayoutSectionState>;
  /** Kullanıcının favori uygulamaları — menü kataloğu rota id'leri, sıra korunur. */
  favorite_route_ids?: string[];
}

/** Aktif destek oturumu (impersonation) — yalnız destek token'ıyla gelen yanıtta dolu olur. */
export interface ActiveSupportSession {
  id: string;
  admin_email: string;
  reason: string;
  started_at: string;
  expires_at: string;
}

export interface UserResponse {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_superuser: boolean;
  is_primary_admin?: boolean;
  must_change_password?: boolean;
  email_verified?: boolean;
  is_locked?: boolean;
  locked_at?: string | null;
  lock_reason?: string | null;
  created_at: string;
  ui_layout?: UiLayoutState | null;
  support_session?: ActiveSupportSession | null;
}

export interface TenantUserCreatePayload {
  email: string;
  full_name: string;
  password: string;
  is_active?: boolean;
}

export interface TenantUserCreateResponse {
  user: UserResponse;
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

export type NavRouteKind = 'screen' | 'tab';

/** Backend menü kataloğu satırı (`required` / `required_any` boş meta). */
export interface CatalogRouteItem {
  id: string;
  href: string;
  label: string;
  kind: NavRouteKind;
  required: string[];
  icon: string;
  order: number;
  section_root?: string | null;
  show_in_sidebar: boolean;
  hidden_in_sidebar?: boolean;
  show_in_quick_actions: boolean;
  end: boolean;
  match_prefix?: string | null;
  quick_action_title?: string | null;
  quick_action_description?: string | null;
  parent_href?: string | null;
  required_any?: string[] | null;
}

export interface NavigationCatalogResponse {
  routes: CatalogRouteItem[];
  screen_override_route_ids: string[];
}

export interface TenantScreenOverrideResponse {
  tenant_id: string;
  screen_override_route_ids: string[];
  default_route_ids: string[];
  effective_route_ids: string[];
  uses_package_defaults: boolean;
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
  /** İlk sınıf kolonlar; yoksa müşteri rolündeki JSON kullanılabilir. */
  credit_limit?: string | null;
  credit_limit_currency?: string;
  credit_blocked?: boolean;
  addresses: PartnerAddressDto[];
  contacts: PartnerContactDto[];
  roles: { is_customer: boolean; is_supplier: boolean; is_personnel: boolean };
  customer: PartnerCustomerRoleDto | null;
  supplier: PartnerSupplierRoleDto | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  all_branches?: boolean;
  branch_ids?: string[];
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
  credit_limit?: number | null;
  credit_limit_currency?: string;
  credit_blocked?: boolean;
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
  all_branches?: boolean;
  branch_ids?: string[];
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

/** GET /api/v1/materials/:id — hareket istatistikleri (salt okunur) */
export interface MaterialMovementAnalytics {
  last_purchase_quantity: string | null;
  average_purchase_quantity: string | null;
  purchase_receipt_movement_count: number;
  last_sales_quantity: string | null;
  average_sales_quantity: string | null;
  sales_delivery_movement_count: number;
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
  /** Mal kabul sonrası hesaplanan özetler */
  last_purchase_unit_price?: string | null;
  last_purchase_at?: string | null;
  average_purchase_unit_price?: string | null;
  currency: string;
  brand: string | null;
  vat_rate: string;
  purchase_vat_rate: string | null;
  sales_vat_rate: string | null;
  special_consumption_tax_rate: string;
  special_consumption_tax_code: string | null;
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
  /** Kart bazlı satış iskonto % */
  sales_discount_rate?: string;
  assembly_duration?: string | null;
  /** HOUR | MINUTE | DAY */
  assembly_duration_unit?: string | null;
  internal_note?: string | null;
  legacy_material_number: string | null;
  source_system: string | null;
  migration_notes: string | null;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  movement_analytics?: MaterialMovementAnalytics | null;
  all_branches?: boolean;
  branch_ids?: string[];
  /** Varsayılan depo (mal kabul / stok önerisi) */
  default_warehouse_id?: string | null;
  /** Malzemenin tutulabileceği depolar (çoklu) */
  warehouse_ids?: string[];

  weight_net?: string | null;
  weight_gross?: string | null;
  volume?: string | null;
  length?: string | null;
  width?: string | null;
  height?: string | null;
  package_type?: string | null;
  units_per_package?: number | null;
  customs_tariff_number?: string | null;
  country_of_origin?: string | null;
  import_duty_rate?: string | null;
  shelf_life_days?: number | null;
  expiry_tracking_enabled?: boolean;
  min_remaining_shelf_life_pct?: string | null;
  storage_temperature_min?: string | null;
  storage_temperature_max?: string | null;
  humidity_min?: string | null;
  humidity_max?: string | null;
  storage_conditions?: string | null;
  hazardous_material?: boolean;
  hazardous_class?: string | null;
  quality_inspection_required?: boolean;
  inspection_type?: string | null;
  certificate_required?: boolean;
  tolerance_plus?: string | null;
  tolerance_minus?: string | null;
  purchase_blocked?: boolean;
  sales_blocked?: boolean;
  production_blocked?: boolean;
  discontinuation_date?: string | null;
  abc_class?: string | null;
  xyz_class?: string | null;
  image_url?: string | null;
  thumbnail_url?: string | null;
  document_urls?: Record<string, unknown> | null;
  gl_accounts?: Record<string, unknown> | null;
}

export interface MaterialAlternativeResponse {
  id: string;
  material_id: string;
  alternative_material_id: string;
  priority: number;
  substitution_mode: string;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface MaterialCustomerResponse {
  id: string;
  material_id: string;
  partner_id: string;
  customer_material_code: string;
  customer_material_name: string | null;
  notes: string | null;
  created_at: string;
  updated_at: string;
}

export interface MaterialPriceHistoryResponse {
  id: string;
  material_id: string;
  effective_date: string;
  unit_price: string;
  currency: string;
  source: string;
  reference_id: string | null;
  notes: string | null;
  /** manual_form | material_card_* | purchase_receipt_line | sales_* */
  entry_kind: string;
  partner_id: string | null;
  quantity: string | null;
  moving_average_unit_price: string | null;
  created_by: string | null;
  created_at: string;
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
  brand?: string | null;
  vat_rate?: number;
  purchase_vat_rate?: number | null;
  sales_vat_rate?: number | null;
  special_consumption_tax_rate?: number;
  special_consumption_tax_code?: string | null;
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
  sales_discount_rate?: number | null;
  assembly_duration?: number | null;
  assembly_duration_unit?: 'HOUR' | 'MINUTE' | 'DAY' | null;
  internal_note?: string | null;
  legacy_material_number?: string | null;
  source_system?: string | null;
  migration_notes?: string | null;
  all_branches?: boolean;
  branch_ids?: string[];
  default_warehouse_id?: string | null;
  warehouse_ids?: string[];

  weight_net?: number | string | null;
  weight_gross?: number | string | null;
  volume?: number | string | null;
  length?: number | string | null;
  width?: number | string | null;
  height?: number | string | null;
  package_type?: string | null;
  units_per_package?: number | null;
  customs_tariff_number?: string | null;
  country_of_origin?: string | null;
  import_duty_rate?: number | string | null;
  shelf_life_days?: number | null;
  expiry_tracking_enabled?: boolean | null;
  min_remaining_shelf_life_pct?: number | string | null;
  storage_temperature_min?: number | string | null;
  storage_temperature_max?: number | string | null;
  humidity_min?: number | string | null;
  humidity_max?: number | string | null;
  storage_conditions?: string | null;
  hazardous_material?: boolean | null;
  hazardous_class?: string | null;
  quality_inspection_required?: boolean | null;
  inspection_type?: string | null;
  certificate_required?: boolean | null;
  tolerance_plus?: number | string | null;
  tolerance_minus?: number | string | null;
  purchase_blocked?: boolean | null;
  sales_blocked?: boolean | null;
  production_blocked?: boolean | null;
  discontinuation_date?: string | null;
  abc_class?: string | null;
  xyz_class?: string | null;
  image_url?: string | null;
  thumbnail_url?: string | null;
  document_urls?: Record<string, unknown> | null;
  gl_accounts?: Record<string, unknown> | null;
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
  brand?: string | null;
  vat_rate?: number;
  purchase_vat_rate?: number | null;
  sales_vat_rate?: number | null;
  special_consumption_tax_rate?: number;
  special_consumption_tax_code?: string | null;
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
  sales_discount_rate?: number;
  assembly_duration?: number | null;
  assembly_duration_unit?: 'HOUR' | 'MINUTE' | 'DAY' | null;
  internal_note?: string | null;
  legacy_material_number?: string | null;
  source_system?: string | null;
  migration_notes?: string | null;
  all_branches?: boolean;
  branch_ids?: string[];
  default_warehouse_id?: string | null;
  warehouse_ids?: string[];

  weight_net?: number | string | null;
  weight_gross?: number | string | null;
  volume?: number | string | null;
  length?: number | string | null;
  width?: number | string | null;
  height?: number | string | null;
  package_type?: string | null;
  units_per_package?: number | null;
  customs_tariff_number?: string | null;
  country_of_origin?: string | null;
  import_duty_rate?: number | string | null;
  shelf_life_days?: number | null;
  expiry_tracking_enabled?: boolean;
  min_remaining_shelf_life_pct?: number | string | null;
  storage_temperature_min?: number | string | null;
  storage_temperature_max?: number | string | null;
  humidity_min?: number | string | null;
  humidity_max?: number | string | null;
  storage_conditions?: string | null;
  hazardous_material?: boolean;
  hazardous_class?: string | null;
  quality_inspection_required?: boolean;
  inspection_type?: string | null;
  certificate_required?: boolean;
  tolerance_plus?: number | string | null;
  tolerance_minus?: number | string | null;
  purchase_blocked?: boolean;
  sales_blocked?: boolean;
  production_blocked?: boolean;
  discontinuation_date?: string | null;
  abc_class?: string | null;
  xyz_class?: string | null;
  image_url?: string | null;
  thumbnail_url?: string | null;
  document_urls?: Record<string, unknown> | null;
  gl_accounts?: Record<string, unknown> | null;
}

export type MaterialBulkImportMode = 'all_or_nothing' | 'skip_errors';

export interface MaterialBulkImportPayload {
  items: MaterialCreatePayload[];
  mode?: MaterialBulkImportMode;
}

export interface MaterialBulkImportResultItem {
  row_index: number;
  ok: boolean;
  material_id?: string | null;
  material_number?: string | null;
  error?: string | null;
  field?: string | null;
}

export interface MaterialBulkImportResult {
  total: number;
  success: number;
  failed: number;
  items: MaterialBulkImportResultItem[];
}

/** POST /materials/bulk/jobs yanıtı */
export interface MaterialBulkImportJobCreateResponse {
  job_id: string;
  status: string;
}

/** GET /materials/bulk/jobs/{id} — arka plan iş durumu */
export interface MaterialBulkImportJobStatus {
  id: string;
  status: string;
  mode: string;
  progress_current: number;
  progress_total: number;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  error_message: string | null;
  result: MaterialBulkImportResult | null;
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
  /** Bileşen net birim fiyat snapshot (malzeme para birimi) */
  unit_price_snapshot?: string | null;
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
  unit_price_snapshot?: string | null;
  created_at: string;
  updated_at: string;
}

export interface BomHeaderCreatePayload {
  material_id: string;
  bom_code: string;
  name: string;
  description?: string | null;
  revision_note?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
  version?: number;
  status?: string;
  base_quantity?: string;
  base_unit_id: string;
  lines: BomLineInput[];
}

export interface BomHeaderPatchPayload {
  material_id?: string | null;
  name?: string | null;
  description?: string | null;
  revision_note?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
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
  revision_note?: string | null;
  valid_from?: string | null;
  valid_to?: string | null;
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
  is_critical?: boolean;
  unit_price_snapshot?: string | null;
  children: BomTreeNode[];
}

export interface BomRevisionEntry {
  id: string;
  bom_header_id: string;
  version: number;
  note: string | null;
  created_by: string | null;
  created_at: string;
}

export interface BomStockCheckLine {
  material_id: string;
  material_number: string | null;
  material_name: string | null;
  quantity_needed: string;
  available_quantity: string;
  sufficient: boolean;
  unit_of_measure_id: string;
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
  warehouse_id: string;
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
  warehouse_id?: string | null;
  reference_type?: string | null;
  reference_id?: string | null;
  bom_header_id?: string | null;
  reversed_movement_id?: string | null;
  note?: string | null;
}

export interface StockMovementResponse {
  id: string;
  material_id: string;
  warehouse_id: string;
  movement_type: string;
  movement_type_label_tr?: string | null;
  /** Giriş/artış pozitif, çıkış/azalış negatif (API imzalı miktar) */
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

export interface TenantStockSettingsResponse {
  stock_multi_warehouse_enabled: boolean;
}

export interface WarehouseResponse {
  id: string;
  code: string;
  name: string;
  is_active: boolean;
  is_default: boolean;
  branch_id: string;
  address: string | null;
  sort_order: number;
  created_at: string;
  updated_at: string;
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

export interface SystemJob {
  id: string;
  job_type: 'backup_full' | 'backup_tenant' | 'restore_full' | 'restore_tenant';
  target_tenant_schema?: string;
  target_tenant_name?: string;
  target_snapshot_id?: string;
  status: 'pending' | 'processing' | 'completed' | 'failed';
  logs?: string;
  created_by?: string;
  created_at: string;
  started_at?: string;
  completed_at?: string;
}

export interface CreateSystemJobDto {
  job_type: 'backup_full' | 'backup_tenant' | 'restore_full' | 'restore_tenant';
  target_tenant_schema?: string;
  target_snapshot_id?: string;
}
