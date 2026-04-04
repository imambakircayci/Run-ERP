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
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface RegistrationApprovalResult {
  registration: RegistrationResponse;
  tenant: TenantInfoSummary | null;
  generated_password: string | null;
}

// Tenant
export interface TenantCreate {
  name: string;
  admin_email: string;
  admin_password: string;
  admin_full_name: string;
}

export interface TenantResponse {
  id: string;
  name: string;
  slug: string;
  schema_name: string;
  api_key: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

/** GET /tenants (admin) — başvuru ile açılan şirketlerde dolar. */
export interface TenantAdminListItem extends TenantResponse {
  registration_contact_email?: string | null;
  registration_contact_name?: string | null;
}

// User
export interface UserResponse {
  id: string;
  email: string;
  full_name: string;
  is_active: boolean;
  is_superuser: boolean;
  must_change_password?: boolean;
  created_at: string;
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
  roles: { is_customer: boolean; is_supplier: boolean };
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
  roles: { is_customer: boolean; is_supplier: boolean };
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
