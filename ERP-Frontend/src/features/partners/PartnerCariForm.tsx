'use client';

import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { ArrowRight, ChevronDown, Plus, Trash2 } from 'lucide-react';
import type { AxiosError } from 'axios';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import Input from '@/components/ui/Input';
import Badge from '@/components/ui/Badge';
import { cn } from '@/utils/cn';
import { BranchScopeFields } from '@/components/branch/BranchScopeFields';
import { listBranches, type AccountingBranch } from '@/features/finance/services/accountingSetupApi';
import {
  createPartner,
  getNextPartnerCode,
  replacePartner,
} from '@/features/partners/services/partnerApi';
import { useTurkeyProvinces } from '@/features/partners/hooks/useTurkeyProvinces';
import { findDistrictNameInList, findProvinceByName } from '@/features/partners/services/turkeyGeo';
import { PARTNER_CONTACT_GROUPS, getPartnerGroupLabel } from '@/features/partners/partnerCodeGroups';
import { addressTypeLabel } from '@/features/partners/partnerLabels';
import type {
  APIResponse,
  PartnerAddressType,
  PartnerCreatePayload,
  PartnerEDocSendMethod,
  PartnerEInvoiceStatus,
  PartnerResponse,
  PartnerType,
} from '@/types';

const ADDRESS_TYPES: PartnerAddressType[] = ['INVOICE', 'DELIVERY', 'HQ', 'OTHER'];
const E_INVOICE_OPTIONS: PartnerEInvoiceStatus[] = ['UNKNOWN', 'YES', 'NO'];
const E_DOC_SEND_METHODS: PartnerEDocSendMethod[] = ['NONE', 'EMAIL', 'PORTAL'];

type TabId =
  | 'identity'
  | 'roles'
  | 'branches'
  | 'communication'
  | 'tax'
  | 'addresses'
  | 'contacts'
  | 'customer'
  | 'supplier'
  | 'banking';

type AddressForm = {
  id?: string;
  label: string;
  type: PartnerAddressType;
  country: string;
  city: string;
  district: string;
  neighborhood: string;
  postal_code: string;
  line1: string;
  line2: string;
  is_default_invoice: boolean;
  is_default_delivery: boolean;
};

type ContactForm = {
  id?: string;
  full_name: string;
  department: string;
  position: string;
  phone: string;
  email: string;
  note: string;
  is_default: boolean;
};

type CustomerForm = {
  sales_term_days: string;
  default_discount_rate: string;
  min_order_amount: string;
  sales_blocked: boolean;
  sales_block_reason: string;
  e_invoice_status: PartnerEInvoiceStatus;
  e_doc_send_method: PartnerEDocSendMethod;
  e_doc_email: string;
};

type BankAccountForm = {
  id?: string;
  account_name: string;
  iban: string;
  bank_name: string;
  branch_name: string;
  swift: string;
  currency: string;
  is_default: boolean;
};

type SupplierForm = {
  purchase_term_days: string;
  lead_time_days: string;
  min_order_amount: string;
  purchasing_blocked: boolean;
  purchasing_block_reason: string;
  bank_accounts: BankAccountForm[];
};

type FormState = {
  partner_type: PartnerType;
  code: string;
  country: string;
  legal_name: string;
  first_name: string;
  last_name: string;
  search_name: string;
  group_code: string;
  tags: string;
  note: string;
  tax_id: string;
  tax_office: string;
  mersis_no: string;
  trade_registry_no: string;
  phone1: string;
  phone2: string;
  email1: string;
  email2: string;
  website: string;
  credit_limit: string;
  credit_limit_currency: string;
  credit_blocked: boolean;
  roles: { is_customer: boolean; is_supplier: boolean; is_personnel: boolean };
  addresses: AddressForm[];
  contacts: ContactForm[];
  customer: CustomerForm;
  supplier: SupplierForm;
  all_branches: boolean;
  branch_ids: string[];
};

const TAB_LABELS: Record<TabId, string> = {
  identity: 'Kimlik',
  roles: 'Roller',
  branches: 'Şube kapsamı',
  communication: 'İletişim',
  tax: 'Vergi',
  addresses: 'Adresler',
  contacts: 'İlgili kişiler',
  customer: 'Müşteri',
  supplier: 'Satıcı',
  banking: 'Banka bilgileri',
};

function emptyAddress(): AddressForm {
  return {
    label: 'Merkez',
    type: 'HQ',
    country: 'TR',
    city: '',
    district: '',
    neighborhood: '',
    postal_code: '',
    line1: '',
    line2: '',
    is_default_invoice: false,
    is_default_delivery: false,
  };
}

function emptyContact(): ContactForm {
  return {
    full_name: '',
    department: '',
    position: '',
    phone: '',
    email: '',
    note: '',
    is_default: false,
  };
}

function emptyBankAccount(): BankAccountForm {
  return {
    account_name: '',
    iban: '',
    bank_name: '',
    branch_name: '',
    swift: '',
    currency: 'TRY',
    is_default: false,
  };
}

function emptyForm(): FormState {
  return {
    partner_type: 'ORGANIZATION',
    code: '',
    country: 'TR',
    legal_name: '',
    first_name: '',
    last_name: '',
    search_name: '',
    group_code: 'YIGI',
    tags: '',
    note: '',
    tax_id: '',
    tax_office: '',
    mersis_no: '',
    trade_registry_no: '',
    phone1: '',
    phone2: '',
    email1: '',
    email2: '',
    website: '',
    credit_limit: '',
    credit_limit_currency: 'TRY',
    credit_blocked: false,
    roles: { is_customer: true, is_supplier: false, is_personnel: false },
    addresses: [emptyAddress()],
    contacts: [emptyContact()],
    customer: {
      sales_term_days: '',
      default_discount_rate: '',
      min_order_amount: '',
      sales_blocked: false,
      sales_block_reason: '',
      e_invoice_status: 'UNKNOWN',
      e_doc_send_method: 'NONE',
      e_doc_email: '',
    },
    supplier: {
      purchase_term_days: '',
      lead_time_days: '',
      min_order_amount: '',
      purchasing_blocked: false,
      purchasing_block_reason: '',
      bank_accounts: [emptyBankAccount()],
    },
    all_branches: false,
    branch_ids: [],
  };
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function isWebsite(value: string): boolean {
  return /^https?:\/\//i.test(value);
}

function isGeneratedPartnerCode(value: string): boolean {
  return /^[A-Z0-9]{10}$/.test(value) && /\d$/.test(value);
}

function isBlankContact(contact: ContactForm): boolean {
  return !Object.entries(contact).some(
    ([key, value]) => key !== 'is_default' && key !== 'id' && String(value).trim(),
  );
}

function isBlankBankAccount(account: BankAccountForm): boolean {
  return !Object.entries(account).some(
    ([key, value]) => key !== 'is_default' && key !== 'id' && String(value).trim(),
  );
}

function mapPartnerToFormState(p: PartnerResponse): FormState {
  const cust = p.customer;
  const sup = p.supplier;
  const num = (v: number | null | undefined) => (v != null && !Number.isNaN(v) ? String(v) : '');

  return {
    partner_type: p.partner_type,
    code: p.code,
    country: p.country,
    legal_name: p.legal_name ?? '',
    first_name: p.first_name ?? '',
    last_name: p.last_name ?? '',
    search_name: p.search_name ?? '',
    group_code: p.group_code ?? '',
    tags: Array.isArray(p.tags) ? p.tags.join(', ') : '',
    note: p.note ?? '',
    tax_id: p.tax_id ?? '',
    tax_office: p.tax_office ?? '',
    mersis_no: p.mersis_no ?? '',
    trade_registry_no: p.trade_registry_no ?? '',
    phone1: p.phone1 ?? '',
    phone2: p.phone2 ?? '',
    email1: p.email1 ?? '',
    email2: p.email2 ?? '',
    website: p.website ?? '',
    credit_limit:
      p.credit_limit != null && String(p.credit_limit).trim() !== '' ? String(p.credit_limit) : num(cust?.credit_limit),
    credit_limit_currency: (p.credit_limit_currency ?? 'TRY').toUpperCase(),
    credit_blocked: Boolean(p.credit_blocked),
    roles: {
      is_customer: Boolean(p.roles?.is_customer),
      is_supplier: Boolean(p.roles?.is_supplier),
      is_personnel: Boolean(p.roles?.is_personnel),
    },
    addresses:
      p.addresses?.length > 0
        ? p.addresses.map((a) => ({
            id: a.id,
            label: a.label,
            type: a.type,
            country: a.country,
            city: a.city,
            district: a.district,
            neighborhood: a.neighborhood ?? '',
            postal_code: a.postal_code ?? '',
            line1: a.line1,
            line2: a.line2 ?? '',
            is_default_invoice: Boolean(a.is_default_invoice),
            is_default_delivery: Boolean(a.is_default_delivery),
          }))
        : [emptyAddress()],
    contacts:
      p.contacts?.length > 0
        ? p.contacts.map((c) => ({
            id: c.id,
            full_name: c.full_name,
            department: c.department ?? '',
            position: c.position ?? '',
            phone: c.phone ?? '',
            email: c.email ?? '',
            note: c.note ?? '',
            is_default: Boolean(c.is_default),
          }))
        : [emptyContact()],
    customer: {
      sales_term_days: num(cust?.sales_term_days),
      default_discount_rate: num(cust?.default_discount_rate),
      min_order_amount: num(cust?.min_order_amount),
      sales_blocked: Boolean(cust?.sales_blocked),
      sales_block_reason: cust?.sales_block_reason ?? '',
      e_invoice_status: cust?.e_invoice_status ?? 'UNKNOWN',
      e_doc_send_method: cust?.e_doc_send_method ?? 'NONE',
      e_doc_email: cust?.e_doc_email ?? '',
    },
    supplier: {
      purchase_term_days: num(sup?.purchase_term_days),
      lead_time_days: num(sup?.lead_time_days),
      min_order_amount: num(sup?.min_order_amount),
      purchasing_blocked: Boolean(sup?.purchasing_blocked),
      purchasing_block_reason: sup?.purchasing_block_reason ?? '',
      bank_accounts:
        sup?.bank_accounts && sup.bank_accounts.length > 0
          ? sup.bank_accounts.map((b) => ({
              id: b.id,
              account_name: b.account_name ?? '',
              iban: b.iban ?? '',
              bank_name: b.bank_name ?? '',
              branch_name: b.branch_name ?? '',
              swift: b.swift ?? '',
              currency: b.currency ?? 'TRY',
              is_default: Boolean(b.is_default),
            }))
          : [emptyBankAccount()],
    },
    all_branches: Boolean(p.all_branches),
    branch_ids: Array.isArray(p.branch_ids) ? [...p.branch_ids] : [],
  };
}

export type PartnerCariFormProps = {
  mode: 'create' | 'edit' | 'view';
  partnerId?: string;
  initialPartner?: PartnerResponse | null;
};

function selectClass(hasError: boolean, disabled = false): string {
  return cn(
    'w-full rounded-xl border bg-white px-4 py-2.5 text-sm text-text-heading shadow-sm transition-all focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary',
    hasError ? 'border-error focus:ring-error/30 focus:border-error' : 'border-border',
    disabled && 'cursor-not-allowed bg-slate-100 text-slate-500 shadow-none',
  );
}

function textareaClass(hasError: boolean, disabled = false): string {
  return cn(
    'w-full rounded-xl border bg-white px-4 py-2.5 text-sm text-text-heading shadow-sm transition-all focus:outline-none focus:ring-4 focus:ring-primary/12 focus:border-primary',
    hasError ? 'border-error focus:ring-error/30 focus:border-error' : 'border-border',
    disabled && 'cursor-not-allowed bg-slate-100 text-slate-500 shadow-none',
  );
}

function accordionSummary(values: Array<string | null | undefined>, fallback: string): string {
  return values
    .map((value) => value?.trim())
    .filter(Boolean)
    .join(' • ') || fallback;
}

export function PartnerCariForm({ mode, partnerId, initialPartner }: PartnerCariFormProps) {
  const router = useRouter();
  const isReadOnly = mode === 'view';
  const [form, setForm] = useState<FormState>(() =>
    mode !== 'create' && initialPartner ? mapPartnerToFormState(initialPartner) : emptyForm(),
  );
  const [activeTab, setActiveTab] = useState<TabId>('identity');
  const { provinces: trProvinces, loading: trGeoLoading, error: trGeoError } = useTurkeyProvinces(
    activeTab === 'addresses',
  );
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [formLoading, setFormLoading] = useState(false);
  const [openAddressIndex, setOpenAddressIndex] = useState<number>(mode === 'view' ? -1 : 0);
  const [openContactIndex, setOpenContactIndex] = useState<number>(mode === 'view' ? -1 : 0);
  const [openBankIndex, setOpenBankIndex] = useState<number>(mode === 'view' ? -1 : 0);
  const [branchCatalog, setBranchCatalog] = useState<AccountingBranch[]>([]);
  const [branchesLoading, setBranchesLoading] = useState(true);

  useEffect(() => {
    void (async () => {
      try {
        const b = await listBranches();
        setBranchCatalog(b.filter((x) => x.is_active));
      } catch {
        setBranchCatalog([]);
      } finally {
        setBranchesLoading(false);
      }
    })();
  }, []);

  useEffect(() => {
    if (mode !== 'create' || branchesLoading || branchCatalog.length === 0) return;
    setForm((prev) => {
      if (prev.all_branches || prev.branch_ids.length > 0) return prev;
      const def = branchCatalog.find((x) => x.is_default) || branchCatalog[0];
      return { ...prev, branch_ids: def ? [def.id] : [] };
    });
  }, [mode, branchesLoading, branchCatalog]);

  useEffect(() => {
    if (mode !== 'create' && initialPartner) {
      setForm(mapPartnerToFormState(initialPartner));
      setErrors({});
      setFormError('');
      setOpenAddressIndex(mode === 'view' ? -1 : 0);
      setOpenContactIndex(mode === 'view' ? -1 : 0);
      setOpenBankIndex(mode === 'view' ? -1 : 0);
    }
  }, [mode, initialPartner]);

  useEffect(() => {
    if (mode !== 'create') return;

    let cancelled = false;
    const currentGroupCode = (form.group_code || 'YIGI').trim().toUpperCase();

    (async () => {
      try {
        const preview = await getNextPartnerCode(currentGroupCode);
        if (!cancelled) {
          setForm((prev) => ({
            ...prev,
            code: preview.next_partner_code,
          }));
        }
      } catch {
        if (!cancelled) {
          setForm((prev) => ({ ...prev, code: '' }));
        }
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [mode, form.group_code]);

  const visibleTabs = useMemo<TabId[]>(() => {
    const tabs: TabId[] = ['identity', 'roles', 'branches', 'communication', 'tax', 'addresses', 'contacts'];
    if (form.roles.is_customer) tabs.push('customer');
    if (form.roles.is_supplier) tabs.push('supplier');
    if (form.roles.is_supplier) tabs.push('banking');
    return tabs;
  }, [form.roles.is_customer, form.roles.is_supplier]);

  useEffect(() => {
    if (!visibleTabs.includes(activeTab)) {
      setActiveTab(visibleTabs[0] ?? 'identity');
    }
  }, [activeTab, visibleTabs]);

  function setField<K extends keyof FormState>(key: K, value: FormState[K]) {
    setForm((prev) => ({ ...prev, [key]: value }));
  }

  function updateAddress(index: number, patch: Partial<AddressForm>) {
    setForm((prev) => ({
      ...prev,
      addresses: prev.addresses.map((address, currentIndex) =>
        currentIndex === index ? { ...address, ...patch } : address,
      ),
    }));
  }

  function setAddressDefault(index: number, key: 'is_default_invoice' | 'is_default_delivery', checked: boolean) {
    setForm((prev) => ({
      ...prev,
      addresses: prev.addresses.map((address, currentIndex) => ({
        ...address,
        [key]: checked ? currentIndex === index : currentIndex === index ? false : address[key],
      })),
    }));
  }

  function addAddress() {
    setForm((prev) => ({ ...prev, addresses: [...prev.addresses, emptyAddress()] }));
    setOpenAddressIndex(form.addresses.length);
  }

  function removeAddress(index: number) {
    setForm((prev) => ({
      ...prev,
      addresses: prev.addresses.length <= 1 ? prev.addresses : prev.addresses.filter((_, i) => i !== index),
    }));
    setOpenAddressIndex((prev) => {
      if (form.addresses.length <= 1) return prev;
      if (prev === index) return Math.max(0, index - 1);
      if (prev > index) return prev - 1;
      return prev;
    });
  }

  function updateContact(index: number, patch: Partial<ContactForm>) {
    setForm((prev) => ({
      ...prev,
      contacts: prev.contacts.map((contact, currentIndex) =>
        currentIndex === index ? { ...contact, ...patch } : contact,
      ),
    }));
  }

  function setDefaultContact(index: number, checked: boolean) {
    setForm((prev) => ({
      ...prev,
      contacts: prev.contacts.map((contact, currentIndex) => ({
        ...contact,
        is_default: checked ? currentIndex === index : currentIndex === index ? false : contact.is_default,
      })),
    }));
  }

  function addContact() {
    setForm((prev) => ({ ...prev, contacts: [...prev.contacts, emptyContact()] }));
    setOpenContactIndex(form.contacts.length);
  }

  function removeContact(index: number) {
    setForm((prev) => ({
      ...prev,
      contacts: prev.contacts.length <= 1 ? prev.contacts : prev.contacts.filter((_, i) => i !== index),
    }));
    setOpenContactIndex((prev) => {
      if (form.contacts.length <= 1) return prev;
      if (prev === index) return Math.max(0, index - 1);
      if (prev > index) return prev - 1;
      return prev;
    });
  }

  function updateCustomer<K extends keyof CustomerForm>(key: K, value: CustomerForm[K]) {
    setForm((prev) => ({ ...prev, customer: { ...prev.customer, [key]: value } }));
  }

  function updateSupplier<K extends keyof SupplierForm>(key: K, value: SupplierForm[K]) {
    setForm((prev) => ({ ...prev, supplier: { ...prev.supplier, [key]: value } }));
  }

  function updateBankAccount(index: number, patch: Partial<BankAccountForm>) {
    setForm((prev) => ({
      ...prev,
      supplier: {
        ...prev.supplier,
        bank_accounts: prev.supplier.bank_accounts.map((account, currentIndex) =>
          currentIndex === index ? { ...account, ...patch } : account,
        ),
      },
    }));
  }

  function setDefaultBankAccount(index: number, checked: boolean) {
    setForm((prev) => ({
      ...prev,
      supplier: {
        ...prev.supplier,
        bank_accounts: prev.supplier.bank_accounts.map((account, currentIndex) => ({
          ...account,
          is_default: checked ? currentIndex === index : currentIndex === index ? false : account.is_default,
        })),
      },
    }));
  }

  function addBankAccount() {
    setForm((prev) => ({
      ...prev,
      supplier: {
        ...prev.supplier,
        bank_accounts: [...prev.supplier.bank_accounts, emptyBankAccount()],
      },
    }));
    setOpenBankIndex(form.supplier.bank_accounts.length);
  }

  function removeBankAccount(index: number) {
    setForm((prev) => ({
      ...prev,
      supplier: {
        ...prev.supplier,
        bank_accounts:
          prev.supplier.bank_accounts.length <= 1
            ? prev.supplier.bank_accounts
            : prev.supplier.bank_accounts.filter((_, i) => i !== index),
      },
    }));
    setOpenBankIndex((prev) => {
      if (form.supplier.bank_accounts.length <= 1) return prev;
      if (prev === index) return Math.max(0, index - 1);
      if (prev > index) return prev - 1;
      return prev;
    });
  }

  function validateForm(): { payload: PartnerCreatePayload | null; focusTab?: TabId } {
    const nextErrors: Record<string, string> = {};
    let firstTab: TabId | undefined;

    function addError(path: string, message: string, tab: TabId) {
      if (!nextErrors[path]) nextErrors[path] = message;
      if (!firstTab) firstTab = tab;
    }

    function parseNumber(
      raw: string,
      path: string,
      label: string,
      tab: TabId,
      options?: { min?: number; max?: number },
    ): number | null {
      const value = raw.trim();
      if (!value) return null;
      const parsed = Number(value.replace(',', '.'));
      if (Number.isNaN(parsed)) {
        addError(path, `${label} sayısal olmalıdır.`, tab);
        return null;
      }
      if (options?.min !== undefined && parsed < options.min) {
        addError(path, `${label} en az ${options.min} olmalıdır.`, tab);
      }
      if (options?.max !== undefined && parsed > options.max) {
        addError(path, `${label} en fazla ${options.max} olabilir.`, tab);
      }
      return parsed;
    }

    const code = form.code.trim().toUpperCase();
    const country = form.country.trim().toUpperCase();
    const email1 = form.email1.trim().toLowerCase();
    const email2 = form.email2.trim().toLowerCase();
    const website = form.website.trim();
    const taxId = form.tax_id.replace(/\D/g, '');
    const mersisNo = form.mersis_no.replace(/\s+/g, '');

    if (!code) {
      addError('code', 'Partner kodu oluşturulamadı.', 'identity');
    } else if ((mode === 'create' || code !== (initialPartner?.code ?? '')) && !isGeneratedPartnerCode(code)) {
      addError('code', 'Partner kodu 10 karakter olmalı ve son karakteri rakam olmalıdır.', 'identity');
    }
    if (!/^[A-Z]{2}$/.test(country)) {
      addError('country', 'Ülke kodu 2 harfli ISO-2 formatında olmalıdır.', 'identity');
    }
    if (form.partner_type === 'ORGANIZATION' && !form.legal_name.trim()) {
      addError('legal_name', 'Kurum tipinde ünvan zorunludur.', 'identity');
    }
    if (form.partner_type === 'PERSON' && !form.first_name.trim()) {
      addError('first_name', 'Şahıs tipinde ad zorunludur.', 'identity');
    }
    if (form.partner_type === 'PERSON' && !form.last_name.trim()) {
      addError('last_name', 'Şahıs tipinde soyad zorunludur.', 'identity');
    }
    if (!PARTNER_CONTACT_GROUPS.includes(form.group_code.trim().toUpperCase() as (typeof PARTNER_CONTACT_GROUPS)[number])) {
      addError('group_code', 'Geçerli bir muhattap gruplaması seçin.', 'identity');
    }

    if (!form.roles.is_customer && !form.roles.is_supplier && !form.roles.is_personnel) {
      addError('roles', 'En az bir rol seçilmelidir.', 'roles');
    }

    if (!form.all_branches && form.branch_ids.length === 0) {
      addError('branch_ids', 'En az bir şube seçin veya “Tüm şubeler”i işaretleyin.', 'branches');
    }

    if (email1 && !isEmail(email1)) addError('email1', 'Geçerli bir e-posta girin.', 'communication');
    if (email2 && !isEmail(email2)) addError('email2', 'Geçerli bir e-posta girin.', 'communication');
    if (website && !isWebsite(website)) {
      addError('website', 'Web sitesi http:// veya https:// ile başlamalıdır.', 'communication');
    }

    if (taxId && form.partner_type === 'ORGANIZATION' && !/^\d{10}$/.test(taxId)) {
      addError('tax_id', 'Kurum tipinde VKN 10 hane olmalıdır.', 'tax');
    }
    if (taxId && form.partner_type === 'PERSON' && !/^\d{11}$/.test(taxId)) {
      addError('tax_id', 'Şahıs tipinde TCKN 11 hane olmalıdır.', 'tax');
    }
    if (mersisNo && !/^\d{16}$/.test(mersisNo)) {
      addError('mersis_no', 'MERSIS numarası 16 hane olmalıdır.', 'tax');
    }

    const invoiceDefaultCount = form.addresses.filter((address) => address.is_default_invoice).length;
    const deliveryDefaultCount = form.addresses.filter((address) => address.is_default_delivery).length;
    if (invoiceDefaultCount > 1) {
      addError('addresses.default_invoice', 'En fazla bir varsayılan fatura adresi seçebilirsiniz.', 'addresses');
    }
    if (deliveryDefaultCount > 1) {
      addError('addresses.default_delivery', 'En fazla bir varsayılan sevk adresi seçebilirsiniz.', 'addresses');
    }

    const addresses = form.addresses.map((address, index) => {
      const normalizedCountry = address.country.trim().toUpperCase();
      if (!address.label.trim()) addError(`addresses.${index}.label`, 'Etiket zorunludur.', 'addresses');
      if (!/^[A-Z]{2}$/.test(normalizedCountry)) {
        addError(`addresses.${index}.country`, 'Ülke ISO-2 formatında olmalıdır.', 'addresses');
      }
      if (!address.city.trim()) addError(`addresses.${index}.city`, 'İl zorunludur.', 'addresses');
      if (!address.district.trim()) addError(`addresses.${index}.district`, 'İlçe zorunludur.', 'addresses');
      if (!address.line1.trim()) addError(`addresses.${index}.line1`, 'Açık adres zorunludur.', 'addresses');
      return {
        ...(address.id ? { id: address.id } : {}),
        label: address.label.trim(),
        type: address.type,
        country: normalizedCountry,
        city: address.city.trim(),
        district: address.district.trim(),
        neighborhood: address.neighborhood.trim() || null,
        postal_code: address.postal_code.trim() || null,
        line1: address.line1.trim(),
        line2: address.line2.trim() || null,
        is_default_invoice: address.is_default_invoice || null,
        is_default_delivery: address.is_default_delivery || null,
      };
    });

    const contacts = form.contacts.reduce<NonNullable<PartnerCreatePayload['contacts']>>((acc, contact, index) => {
      if (isBlankContact(contact)) {
        return acc;
      }

        if (!contact.full_name.trim()) {
          addError(`contacts.${index}.full_name`, 'İlgili kişi adı zorunludur.', 'contacts');
        }
        const email = contact.email.trim().toLowerCase();
        if (email && !isEmail(email)) {
          addError(`contacts.${index}.email`, 'Geçerli bir e-posta girin.', 'contacts');
        }
        acc.push({
          ...(contact.id ? { id: contact.id } : {}),
          full_name: contact.full_name.trim(),
          department: contact.department.trim() || null,
          position: contact.position.trim() || null,
          phone: contact.phone.trim() || null,
          email: email || null,
          note: contact.note.trim() || null,
          is_default: contact.is_default || null,
        });
        return acc;
      }, []);

    if (contacts.filter((contact) => contact.is_default).length > 1) {
      addError('contacts.default', 'En fazla bir varsayılan ilgili kişi seçebilirsiniz.', 'contacts');
    }

    let customer: PartnerCreatePayload['customer'] = null;
    let creditLimitForPayload: number | null = null;
    if (form.roles.is_customer) {
      const eDocEmail = form.customer.e_doc_email.trim().toLowerCase();
      const salesTermDays = parseNumber(
        form.customer.sales_term_days,
        'customer.sales_term_days',
        'Müşteri vade günü',
        'customer',
        { min: 0, max: 365 },
      );
      const defaultDiscountRate = parseNumber(
        form.customer.default_discount_rate,
        'customer.default_discount_rate',
        'İskonto oranı',
        'customer',
        { min: 0, max: 100 },
      );
      creditLimitForPayload = parseNumber(
        form.credit_limit,
        'credit_limit',
        'Kredi limiti',
        'customer',
        { min: 0 },
      );
      const minOrderAmount = parseNumber(
        form.customer.min_order_amount,
        'customer.min_order_amount',
        'Minimum sipariş tutarı',
        'customer',
        { min: 0 },
      );

      if (form.customer.sales_blocked && !form.customer.sales_block_reason.trim()) {
        addError('customer.sales_block_reason', 'Satış blokajı gerekçesi zorunludur.', 'customer');
      }
      if (form.customer.e_doc_send_method === 'EMAIL' && !eDocEmail) {
        addError('customer.e_doc_email', 'E-posta yöntemi seçildiyse e-Belge e-postası zorunludur.', 'customer');
      }
      if (eDocEmail && !isEmail(eDocEmail)) {
        addError('customer.e_doc_email', 'Geçerli bir e-posta girin.', 'customer');
      }

      customer = {
        sales_term_days: salesTermDays,
        default_discount_rate: defaultDiscountRate,
        min_order_amount: minOrderAmount,
        sales_blocked: form.customer.sales_blocked,
        sales_block_reason: form.customer.sales_block_reason.trim() || null,
        e_invoice_status: form.customer.e_invoice_status,
        e_doc_send_method: form.customer.e_doc_send_method,
        e_doc_email: eDocEmail || null,
      };
    }

    let supplier: PartnerCreatePayload['supplier'] = null;
    if (form.roles.is_supplier) {
      const purchaseTermDays = parseNumber(
        form.supplier.purchase_term_days,
        'supplier.purchase_term_days',
        'Tedarik vade günü',
        'supplier',
        { min: 0, max: 365 },
      );
      const leadTimeDays = parseNumber(
        form.supplier.lead_time_days,
        'supplier.lead_time_days',
        'Termin günü',
        'supplier',
        { min: 0, max: 365 },
      );
      const minOrderAmount = parseNumber(
        form.supplier.min_order_amount,
        'supplier.min_order_amount',
        'Minimum sipariş tutarı',
        'supplier',
        { min: 0 },
      );

      if (form.supplier.purchasing_blocked && !form.supplier.purchasing_block_reason.trim()) {
        addError('supplier.purchasing_block_reason', 'Satınalma blokajı gerekçesi zorunludur.', 'supplier');
      }

      const bankAccounts = form.supplier.bank_accounts.reduce<
        NonNullable<NonNullable<PartnerCreatePayload['supplier']>['bank_accounts']>
      >((acc, account, index) => {
          if (isBlankBankAccount(account)) {
            return acc;
          }

          const iban = account.iban.trim().replace(/\s+/g, '').toUpperCase();
          const swift = account.swift.trim().toUpperCase();
          if (iban && !/^TR\d{24}$/.test(iban)) {
            addError(`supplier.bank_accounts.${index}.iban`, 'IBAN TR ile başlamalı ve 26 karakter olmalıdır.', 'supplier');
          }
          if (swift && !/^[A-Z0-9]{8}([A-Z0-9]{3})?$/.test(swift)) {
            addError(`supplier.bank_accounts.${index}.swift`, 'SWIFT 8 veya 11 karakter olmalıdır.', 'supplier');
          }
          acc.push({
            ...(account.id ? { id: account.id } : {}),
            account_name: account.account_name.trim() || null,
            iban: iban || null,
            bank_name: account.bank_name.trim() || null,
            branch_name: account.branch_name.trim() || null,
            swift: swift || null,
            currency: account.currency.trim().toUpperCase() || null,
            is_default: account.is_default || null,
          });
          return acc;
        }, []);

      if (bankAccounts.filter((account) => account.is_default).length > 1) {
        addError('supplier.bank_accounts.default', 'En fazla bir varsayılan banka hesabı seçebilirsiniz.', 'supplier');
      }

      supplier = {
        purchase_term_days: purchaseTermDays,
        lead_time_days: leadTimeDays,
        min_order_amount: minOrderAmount,
        purchasing_blocked: form.supplier.purchasing_blocked,
        purchasing_block_reason: form.supplier.purchasing_block_reason.trim() || null,
        bank_accounts: bankAccounts,
      };
    }

    setErrors(nextErrors);
    if (Object.keys(nextErrors).length > 0) {
      return { payload: null, focusTab: firstTab };
    }

    return {
      payload: {
        code,
        partner_type: form.partner_type,
        country,
        legal_name: form.partner_type === 'ORGANIZATION' ? form.legal_name.trim() : null,
        first_name: form.partner_type === 'PERSON' ? form.first_name.trim() : null,
        last_name: form.partner_type === 'PERSON' ? form.last_name.trim() : null,
        search_name: form.search_name.trim() || null,
        group_code: form.group_code.trim().toUpperCase() || null,
        tags: form.tags
          .split(',')
          .map((tag) => tag.trim())
          .filter(Boolean),
        note: form.note.trim() || null,
        tax_id: taxId || null,
        tax_office: form.tax_office.trim() || null,
        mersis_no: mersisNo || null,
        trade_registry_no: form.trade_registry_no.trim() || null,
        phone1: form.phone1.trim() || null,
        phone2: form.phone2.trim() || null,
        email1: email1 || null,
        email2: email2 || null,
        website: website || null,
        ...(form.roles.is_customer
          ? {
              credit_limit: creditLimitForPayload,
              credit_limit_currency: form.credit_limit_currency.trim().toUpperCase() || 'TRY',
              credit_blocked: form.credit_blocked,
            }
          : {}),
        addresses,
        contacts,
        roles: {
          is_customer: form.roles.is_customer,
          is_supplier: form.roles.is_supplier,
          is_personnel: form.roles.is_personnel,
        },
        customer,
        supplier,
        all_branches: form.all_branches,
        branch_ids: form.all_branches ? [] : form.branch_ids,
      },
    };
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (isReadOnly) return;
    setFormError('');

    const { payload, focusTab } = validateForm();
    if (!payload) {
      if (focusTab) setActiveTab(focusTab);
      setFormError('Lütfen işaretli alan hatalarını düzeltin.');
      return;
    }

    setFormLoading(true);
    try {
      if (mode === 'create') {
        await createPartner(payload);
      } else {
        if (!partnerId) {
          setFormError('Partner kimliği eksik.');
          return;
        }
        await replacePartner(partnerId, payload);
      }
      router.push('/dashboard/cari/liste');
    } catch (error) {
      const axiosError = error as AxiosError<APIResponse>;
      const msg =
        axiosError.response?.data?.message ??
        (axiosError.response?.data as { detail?: string } | undefined)?.detail;
      setFormError(
        (typeof msg === 'string' ? msg : null) ||
          (mode === 'create' ? 'Kayıt oluşturulamadı.' : 'Güncelleme yapılamadı.'),
      );
    } finally {
      setFormLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-3 lg:items-start">
      <Card className="rounded-[var(--radius-lg)] border-border p-5 shadow-sm sm:p-6 lg:col-span-2">
        <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <p className="text-xs font-medium uppercase tracking-[0.12em] text-text-muted">Cari kartı</p>
            <h1 className="mt-1 font-display text-2xl font-bold text-text-heading">
              {mode === 'create' ? 'Yeni cari kartı' : mode === 'edit' ? 'Cari düzenle' : 'Cari görüntüle'}
            </h1>
            <p className="mt-1 text-sm text-text-body">
              {mode === 'view'
                ? 'Cari kartı bilgileri görüntüleme modunda açıldı. Alanlar salt okunur olarak gösterilir.'
                : mode === 'create'
                ? 'Kimlik, vergi, iletişim, adres, ilgili kişi ve rol bazlı müşteri/satıcı/personel detaylarını tek ekrandan girebilirsiniz.'
                : 'Mevcut cari bilgileri yüklendi. Kaydet ile güncelleme yapılır; doğrulama kuralları yeni kayıt ile aynıdır.'}
            </p>
          </div>
          <div className="rounded-[var(--radius-lg)] border border-indigo-100 bg-primary-soft px-4 py-3 text-sm text-primary">
            {mode === 'view'
              ? 'Sekmeler arasında geçiş yapabilir, adres, ilgili kişi ve banka kayıtlarını daraltıp açabilirsiniz.'
              : 'En az 1 adres ve en az 1 rol zorunlu. Müşteri ve satıcı sekmeleri seçilen role göre açılır.'}
          </div>
        </div>

        <form onSubmit={handleSubmit} className="mt-8 space-y-8">
          <div className="flex flex-wrap gap-2 rounded-[var(--radius-lg)] border border-border bg-slate-50 p-2">
            {visibleTabs.map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setActiveTab(tab)}
                className={cn(
                  'rounded-[var(--radius-md)] px-4 py-2 text-sm font-medium transition cursor-pointer',
                  activeTab === tab
                    ? 'bg-primary text-white shadow-sm'
                    : 'bg-white text-text-body hover:bg-slate-100 hover:text-text-heading',
                )}
              >
                {TAB_LABELS[tab]}
              </button>
            ))}
          </div>

          {activeTab === 'branches' && (
            <section className="space-y-4">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Şube kapsamı</h3>
              <BranchScopeFields
                branches={branchCatalog}
                loading={branchesLoading}
                allBranches={form.all_branches}
                selectedBranchIds={form.branch_ids}
                onAllBranchesChange={(v) =>
                  setForm((prev) => ({
                    ...prev,
                    all_branches: v,
                    branch_ids: v ? [] : prev.branch_ids.length ? prev.branch_ids : [],
                  }))
                }
                onToggleBranch={(id) =>
                  setForm((prev) => {
                    const s = new Set(prev.branch_ids);
                    if (s.has(id)) s.delete(id);
                    else s.add(id);
                    return { ...prev, branch_ids: [...s], all_branches: false };
                  })
                }
                disabled={isReadOnly}
              />
            </section>
          )}

          {activeTab === 'identity' && (
            <section className="space-y-5">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Kimlik bilgileri</h3>
              <fieldset disabled={isReadOnly} className="grid gap-4 sm:grid-cols-2">
                <div className="sm:col-span-2">
                  <span className="mb-2 block text-sm font-semibold text-slate-800">Yapı</span>
                  <div className="flex flex-wrap gap-4">
                    <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                      <input
                        type="radio"
                        name="partner_type"
                        checked={form.partner_type === 'ORGANIZATION'}
                        onChange={() => setField('partner_type', 'ORGANIZATION')}
                        className="text-emerald-700"
                      />
                      Kurum
                    </label>
                    <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                      <input
                        type="radio"
                        name="partner_type"
                        checked={form.partner_type === 'PERSON'}
                        onChange={() => setField('partner_type', 'PERSON')}
                        className="text-emerald-700"
                      />
                      Şahıs
                    </label>
                  </div>
                </div>

                <div>
                  <Input
                    label="Partner kodu *"
                    placeholder="2000000001"
                    value={form.code}
                    onChange={() => undefined}
                    error={errors.code}
                    disabled
                  />
                </div>
                <Input
                  label="Ülke (ISO-2) *"
                  placeholder="TR"
                  value={form.country}
                  onChange={(event) => setField('country', event.target.value)}
                  maxLength={2}
                  error={errors.country}
                />
                {form.partner_type === 'ORGANIZATION' ? (
                  <div className="sm:col-span-2">
                    <Input
                      label="Ünvan *"
                      value={form.legal_name}
                      onChange={(event) => setField('legal_name', event.target.value)}
                      error={errors.legal_name}
                    />
                  </div>
                ) : (
                  <>
                    <Input
                      label="Ad *"
                      value={form.first_name}
                      onChange={(event) => setField('first_name', event.target.value)}
                      error={errors.first_name}
                    />
                    <Input
                      label="Soyad *"
                      value={form.last_name}
                      onChange={(event) => setField('last_name', event.target.value)}
                      error={errors.last_name}
                    />
                  </>
                )}
                <Input
                  label="Arama adı"
                  value={form.search_name}
                  onChange={(event) => setField('search_name', event.target.value)}
                />
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">Muhattap gruplaması *</label>
                  <select
                    value={form.group_code}
                    onChange={(event) => setField('group_code', event.target.value)}
                    className={selectClass(Boolean(errors.group_code), mode !== 'create' || isReadOnly)}
                    disabled={mode !== 'create' || isReadOnly}
                  >
                    {PARTNER_CONTACT_GROUPS.map((groupCode) => (
                      <option key={groupCode} value={groupCode}>
                        {getPartnerGroupLabel(groupCode)}
                      </option>
                    ))}
                  </select>
                  <p className="mt-1 text-xs text-text-muted">
                    {mode === 'edit'
                      ? 'Muhattap gruplaması mevcut kayıtta değiştirilmez.'
                      : 'Partner kodu seçtiğiniz muhattap gruplamasına göre otomatik oluşturulur.'}
                  </p>
                  {errors.group_code && <p className="mt-1 text-xs text-error">{errors.group_code}</p>}
                </div>
                <div className="sm:col-span-2">
                  <Input
                    label="Etiketler"
                    placeholder="müşteri, e-fatura, istanbul"
                    value={form.tags}
                    onChange={(event) => setField('tags', event.target.value)}
                  />
                </div>
              </fieldset>
            </section>
          )}

          {activeTab === 'roles' && (
            <section className="space-y-5">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Rol yapısı</h3>
              <fieldset disabled={isReadOnly} className="grid gap-4 lg:grid-cols-3">
                <label className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={form.roles.is_customer}
                      onChange={(event) =>
                        setField('roles', { ...form.roles, is_customer: event.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-700"
                    />
                    <div>
                      <p className="font-semibold text-slate-900">Müşteri</p>
                      <p className="text-sm text-slate-600">Satış vadeleri, iskonto ve e-Belge alanları açılır.</p>
                    </div>
                  </div>
                </label>
                <label className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={form.roles.is_supplier}
                      onChange={(event) =>
                        setField('roles', { ...form.roles, is_supplier: event.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-700"
                    />
                    <div>
                      <p className="font-semibold text-slate-900">Satıcı / Tedarikçi</p>
                      <p className="text-sm text-slate-600">Satınalma vadeleri, termin ve banka bilgileri açılır.</p>
                    </div>
                  </div>
                </label>
                <label className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
                  <div className="flex items-center gap-3">
                    <input
                      type="checkbox"
                      checked={form.roles.is_personnel}
                      onChange={(event) =>
                        setField('roles', { ...form.roles, is_personnel: event.target.checked })
                      }
                      className="rounded border-slate-300 text-emerald-700"
                    />
                    <div>
                      <p className="font-semibold text-slate-900">Personel</p>
                      <p className="text-sm text-slate-600">Muhattap kaydını personel rolüyle işaretler.</p>
                    </div>
                  </div>
                </label>
              </fieldset>
              {errors.roles && <p className="text-sm text-error">{errors.roles}</p>}
            </section>
          )}

          {activeTab === 'communication' && (
            <section className="space-y-5">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">İletişim</h3>
              <fieldset disabled={isReadOnly} className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Telefon 1"
                  value={form.phone1}
                  onChange={(event) => setField('phone1', event.target.value)}
                />
                <Input
                  label="Telefon 2"
                  value={form.phone2}
                  onChange={(event) => setField('phone2', event.target.value)}
                />
                <Input
                  label="E-posta 1"
                  value={form.email1}
                  onChange={(event) => setField('email1', event.target.value)}
                  error={errors.email1}
                />
                <Input
                  label="E-posta 2"
                  value={form.email2}
                  onChange={(event) => setField('email2', event.target.value)}
                  error={errors.email2}
                />
                <div className="sm:col-span-2">
                  <Input
                    label="Web sitesi"
                    placeholder="https://..."
                    value={form.website}
                    onChange={(event) => setField('website', event.target.value)}
                    error={errors.website}
                  />
                </div>
                <div className="sm:col-span-2">
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">Genel not</label>
                  <textarea
                    rows={4}
                    value={form.note}
                    onChange={(event) => setField('note', event.target.value)}
                    className={textareaClass(false, isReadOnly)}
                  />
                </div>
              </fieldset>
            </section>
          )}

          {activeTab === 'tax' && (
            <section className="space-y-5">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Vergi ve resmi bilgiler</h3>
              <fieldset disabled={isReadOnly} className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="VKN / TCKN"
                  value={form.tax_id}
                  onChange={(event) => setField('tax_id', event.target.value)}
                  error={errors.tax_id}
                />
                <Input
                  label="Vergi dairesi"
                  value={form.tax_office}
                  onChange={(event) => setField('tax_office', event.target.value)}
                />
                <Input
                  label="MERSIS No"
                  value={form.mersis_no}
                  onChange={(event) => setField('mersis_no', event.target.value)}
                  error={errors.mersis_no}
                />
                <Input
                  label="Ticaret sicil No"
                  value={form.trade_registry_no}
                  onChange={(event) => setField('trade_registry_no', event.target.value)}
                />
              </fieldset>
            </section>
          )}

          {activeTab === 'addresses' && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Adresler</h3>
                {!isReadOnly && (
                  <Button type="button" variant="secondary" size="sm" onClick={addAddress}>
                    <Plus className="h-4 w-4" />
                    Adres ekle
                  </Button>
                )}
              </div>

              {errors['addresses.default_invoice'] && (
                <p className="text-sm text-error">{errors['addresses.default_invoice']}</p>
              )}
              {errors['addresses.default_delivery'] && (
                <p className="text-sm text-error">{errors['addresses.default_delivery']}</p>
              )}
              {trGeoLoading &&
                form.addresses.some((a) => a.country.trim().toUpperCase() === 'TR') && (
                  <p className="text-sm text-text-muted">Türkiye il ve ilçe listesi yükleniyor…</p>
                )}
              {trGeoError &&
                form.addresses.some((a) => a.country.trim().toUpperCase() === 'TR') && (
                  <p className="text-sm text-amber-800">
                    İl listesi alınamadı; il ve ilçeyi elle girebilirsiniz.
                  </p>
                )}

              <div className="space-y-6">
                {form.addresses.map((address, index) => (
                  <div key={index} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setOpenAddressIndex(openAddressIndex === index ? -1 : index)}
                        className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-text-heading">Adres {index + 1}</div>
                          <div className="mt-1 truncate text-xs text-text-body">
                            {accordionSummary(
                              [address.label, address.city, address.district],
                              'Henüz adres bilgisi girilmedi.',
                            )}
                          </div>
                        </div>
                        <ChevronDown
                          className={cn('h-4 w-4 shrink-0 text-slate-500 transition-transform', openAddressIndex === index && 'rotate-180')}
                        />
                      </button>
                      {!isReadOnly && form.addresses.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeAddress(index)}
                          className="rounded-lg p-2 text-error transition hover:bg-error/10 cursor-pointer"
                          aria-label="Adresi kaldır"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {openAddressIndex === index && (
                      <fieldset disabled={isReadOnly} className="mt-4 grid gap-4 sm:grid-cols-2">
                        <Input
                          label="Etiket *"
                          value={address.label}
                          onChange={(event) => updateAddress(index, { label: event.target.value })}
                          error={errors[`addresses.${index}.label`]}
                        />
                        <div>
                          <label className="mb-1.5 block text-sm font-semibold text-slate-800">Adres tipi *</label>
                          <select
                            value={address.type}
                            onChange={(event) => updateAddress(index, { type: event.target.value as PartnerAddressType })}
                            className={selectClass(false, isReadOnly)}
                          >
                            {ADDRESS_TYPES.map((type) => (
                              <option key={type} value={type}>
                                {addressTypeLabel[type] ?? type}
                              </option>
                            ))}
                          </select>
                        </div>
                        <Input
                          label="Ülke *"
                          value={address.country}
                          onChange={(event) =>
                            updateAddress(index, {
                              country: event.target.value.toUpperCase().slice(0, 2),
                            })
                          }
                          maxLength={2}
                          error={errors[`addresses.${index}.country`]}
                        />
                        {(() => {
                          const isTr = address.country.trim().toUpperCase() === 'TR';
                          const canUseTrSelects = isTr && trProvinces && !trGeoError;
                          if (!canUseTrSelects) {
                            return (
                              <>
                                <Input
                                  label="İl *"
                                  value={address.city}
                                  onChange={(event) =>
                                    updateAddress(index, { city: event.target.value })
                                  }
                                  error={errors[`addresses.${index}.city`]}
                                  disabled={isTr && trGeoLoading}
                                />
                                <Input
                                  label="İlçe *"
                                  value={address.district}
                                  onChange={(event) =>
                                    updateAddress(index, { district: event.target.value })
                                  }
                                  error={errors[`addresses.${index}.district`]}
                                  disabled={isTr && trGeoLoading}
                                />
                              </>
                            );
                          }
                          const selectedProvince = findProvinceByName(trProvinces, address.city);
                          const districts = selectedProvince?.districts ?? [];
                          const districtCanonical = findDistrictNameInList(
                            districts,
                            address.district,
                          );
                          const orphanDistrict =
                            Boolean(address.district.trim()) &&
                            !districtCanonical &&
                            Boolean(selectedProvince);

                          return (
                            <>
                              <div>
                                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                                  İl *
                                </label>
                                <select
                                  value={selectedProvince?.name ?? ''}
                                  onChange={(event) =>
                                    updateAddress(index, {
                                      city: event.target.value,
                                      district: '',
                                    })
                                  }
                                  className={selectClass(!!errors[`addresses.${index}.city`], isReadOnly)}
                                >
                                  <option value="">İl seçin</option>
                                  {trProvinces.map((p) => (
                                    <option key={p.id} value={p.name}>
                                      {p.name}
                                    </option>
                                  ))}
                                </select>
                                {errors[`addresses.${index}.city`] && (
                                  <p className="mt-1 text-sm text-error">
                                    {errors[`addresses.${index}.city`]}
                                  </p>
                                )}
                              </div>
                              <div>
                                <label className="mb-1.5 block text-sm font-semibold text-slate-800">
                                  İlçe *
                                </label>
                                <select
                                  value={districtCanonical ?? (orphanDistrict ? address.district : '')}
                                  onChange={(event) =>
                                    updateAddress(index, { district: event.target.value })
                                  }
                                  disabled={!selectedProvince || isReadOnly}
                                  className={selectClass(!!errors[`addresses.${index}.district`], isReadOnly)}
                                >
                                  <option value="">
                                    {selectedProvince ? 'İlçe seçin' : 'Önce il seçin'}
                                  </option>
                                  {orphanDistrict && (
                                    <option value={address.district}>
                                      {address.district} (kayıttan)
                                    </option>
                                  )}
                                  {districts.map((d) => (
                                    <option key={d.id} value={d.name}>
                                      {d.name}
                                    </option>
                                  ))}
                                </select>
                                {errors[`addresses.${index}.district`] && (
                                  <p className="mt-1 text-sm text-error">
                                    {errors[`addresses.${index}.district`]}
                                  </p>
                                )}
                              </div>
                            </>
                          );
                        })()}
                        <Input
                          label="Mahalle / Semt"
                          value={address.neighborhood}
                          onChange={(event) => updateAddress(index, { neighborhood: event.target.value })}
                        />
                        <Input
                          label="Posta kodu"
                          value={address.postal_code}
                          onChange={(event) => updateAddress(index, { postal_code: event.target.value })}
                        />
                        <div className="sm:col-span-2">
                          <Input
                            label="Açık adres satırı 1 *"
                            value={address.line1}
                            onChange={(event) => updateAddress(index, { line1: event.target.value })}
                            error={errors[`addresses.${index}.line1`]}
                          />
                        </div>
                        <div className="sm:col-span-2">
                          <Input
                            label="Açık adres satırı 2"
                            value={address.line2}
                            onChange={(event) => updateAddress(index, { line2: event.target.value })}
                          />
                        </div>
                        <div className="sm:col-span-2 flex flex-col gap-3 sm:flex-row sm:gap-8">
                          <label className="flex items-center gap-2 text-sm text-slate-700">
                            <input
                              type="checkbox"
                              checked={address.is_default_invoice}
                              onChange={(event) =>
                                setAddressDefault(index, 'is_default_invoice', event.target.checked)
                              }
                              className="rounded border-slate-300"
                            />
                            Varsayılan fatura adresi
                          </label>
                          <label className="flex items-center gap-2 text-sm text-slate-700">
                            <input
                              type="checkbox"
                              checked={address.is_default_delivery}
                              onChange={(event) =>
                                setAddressDefault(index, 'is_default_delivery', event.target.checked)
                              }
                              className="rounded border-slate-300"
                            />
                            Varsayılan sevk adresi
                          </label>
                        </div>
                      </fieldset>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeTab === 'contacts' && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">İlgili kişiler</h3>
                {!isReadOnly && (
                  <Button type="button" variant="secondary" size="sm" onClick={addContact}>
                    <Plus className="h-4 w-4" />
                    İlgili kişi ekle
                  </Button>
                )}
              </div>

              {errors['contacts.default'] && <p className="text-sm text-error">{errors['contacts.default']}</p>}

              <div className="space-y-6">
                {form.contacts.map((contact, index) => (
                  <div key={index} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setOpenContactIndex(openContactIndex === index ? -1 : index)}
                        className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-text-heading">İlgili kişi {index + 1}</div>
                          <div className="mt-1 truncate text-xs text-text-body">
                            {accordionSummary(
                              [contact.full_name, contact.position, contact.email],
                              'Henüz ilgili kişi bilgisi girilmedi.',
                            )}
                          </div>
                        </div>
                        <ChevronDown
                          className={cn('h-4 w-4 shrink-0 text-slate-500 transition-transform', openContactIndex === index && 'rotate-180')}
                        />
                      </button>
                      {!isReadOnly && form.contacts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeContact(index)}
                          className="rounded-lg p-2 text-error transition hover:bg-error/10 cursor-pointer"
                          aria-label="İlgili kişiyi kaldır"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>

                    {openContactIndex === index && (
                      <fieldset disabled={isReadOnly} className="mt-4 grid gap-4 sm:grid-cols-2">
                        <Input
                          label="Ad Soyad"
                          value={contact.full_name}
                          onChange={(event) => updateContact(index, { full_name: event.target.value })}
                          error={errors[`contacts.${index}.full_name`]}
                        />
                        <Input
                          label="Departman"
                          value={contact.department}
                          onChange={(event) => updateContact(index, { department: event.target.value })}
                        />
                        <Input
                          label="Pozisyon"
                          value={contact.position}
                          onChange={(event) => updateContact(index, { position: event.target.value })}
                        />
                        <Input
                          label="Telefon"
                          value={contact.phone}
                          onChange={(event) => updateContact(index, { phone: event.target.value })}
                        />
                        <Input
                          label="E-posta"
                          value={contact.email}
                          onChange={(event) => updateContact(index, { email: event.target.value })}
                          error={errors[`contacts.${index}.email`]}
                        />
                        <div className="flex items-end">
                          <label className="flex items-center gap-2 text-sm text-slate-700">
                            <input
                              type="checkbox"
                              checked={contact.is_default}
                              onChange={(event) => setDefaultContact(index, event.target.checked)}
                              className="rounded border-slate-300"
                            />
                            Varsayılan ilgili kişi
                          </label>
                        </div>
                        <div className="sm:col-span-2">
                          <label className="mb-1.5 block text-sm font-semibold text-slate-800">Not</label>
                          <textarea
                            rows={3}
                            value={contact.note}
                            onChange={(event) => updateContact(index, { note: event.target.value })}
                            className={textareaClass(false, isReadOnly)}
                          />
                        </div>
                      </fieldset>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}

          {activeTab === 'customer' && form.roles.is_customer && (
            <section className="space-y-5">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Müşteri genişletmesi</h3>
              <fieldset disabled={isReadOnly} className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Satış vade günü"
                  value={form.customer.sales_term_days}
                  onChange={(event) => updateCustomer('sales_term_days', event.target.value)}
                  error={errors['customer.sales_term_days']}
                />
                <Input
                  label="Varsayılan iskonto oranı (%)"
                  value={form.customer.default_discount_rate}
                  onChange={(event) => updateCustomer('default_discount_rate', event.target.value)}
                  error={errors['customer.default_discount_rate']}
                />
                <Input
                  label="Kredi limiti"
                  value={form.credit_limit}
                  onChange={(event) => setForm((prev) => ({ ...prev, credit_limit: event.target.value }))}
                  error={errors.credit_limit}
                />
                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">Kredi limiti para birimi</label>
                  <select
                    className={selectClass(false)}
                    value={form.credit_limit_currency}
                    onChange={(event) =>
                      setForm((prev) => ({ ...prev, credit_limit_currency: event.target.value.toUpperCase() }))
                    }
                  >
                    {['TRY', 'USD', 'EUR', 'GBP'].map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex items-end">
                  <label className="flex items-center gap-2 text-sm text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.credit_blocked}
                      onChange={(event) => setForm((prev) => ({ ...prev, credit_blocked: event.target.checked }))}
                      className="rounded border-slate-300"
                    />
                    Kredi bloğu (sipariş onayı engellenir)
                  </label>
                </div>
                <Input
                  label="Minimum sipariş tutarı"
                  value={form.customer.min_order_amount}
                  onChange={(event) => updateCustomer('min_order_amount', event.target.value)}
                  error={errors['customer.min_order_amount']}
                />

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">e-Fatura durumu</label>
                  <select
                    value={form.customer.e_invoice_status}
                    onChange={(event) =>
                      updateCustomer('e_invoice_status', event.target.value as PartnerEInvoiceStatus)
                    }
                    className={selectClass(false)}
                  >
                    {E_INVOICE_OPTIONS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="mb-1.5 block text-sm font-semibold text-slate-800">e-Belge gönderim yöntemi</label>
                  <select
                    value={form.customer.e_doc_send_method}
                    onChange={(event) =>
                      updateCustomer('e_doc_send_method', event.target.value as PartnerEDocSendMethod)
                    }
                    className={selectClass(false)}
                  >
                    {E_DOC_SEND_METHODS.map((option) => (
                      <option key={option} value={option}>
                        {option}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <Input
                    label="e-Belge e-postası"
                    value={form.customer.e_doc_email}
                    onChange={(event) => updateCustomer('e_doc_email', event.target.value)}
                    error={errors['customer.e_doc_email']}
                  />
                </div>

                <div className="sm:col-span-2">
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.customer.sales_blocked}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        updateCustomer('sales_blocked', checked);
                        if (!checked) {
                          updateCustomer('sales_block_reason', '');
                        }
                      }}
                      className="rounded border-slate-300"
                    />
                    Satış blokesi aktif
                  </label>
                </div>

                {form.customer.sales_blocked && (
                  <div className="sm:col-span-2">
                    <Input
                      label="Satış blokesi gerekçesi"
                      value={form.customer.sales_block_reason}
                      onChange={(event) => updateCustomer('sales_block_reason', event.target.value)}
                      error={errors['customer.sales_block_reason']}
                    />
                  </div>
                )}
              </fieldset>
            </section>
          )}

          {activeTab === 'supplier' && form.roles.is_supplier && (
            <section className="space-y-5">
              <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Satıcı genişletmesi</h3>
              <fieldset disabled={isReadOnly} className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Satınalma vade günü"
                  value={form.supplier.purchase_term_days}
                  onChange={(event) => updateSupplier('purchase_term_days', event.target.value)}
                  error={errors['supplier.purchase_term_days']}
                />
                <Input
                  label="Termin günü"
                  value={form.supplier.lead_time_days}
                  onChange={(event) => updateSupplier('lead_time_days', event.target.value)}
                  error={errors['supplier.lead_time_days']}
                />
                <Input
                  label="Minimum sipariş tutarı"
                  value={form.supplier.min_order_amount}
                  onChange={(event) => updateSupplier('min_order_amount', event.target.value)}
                  error={errors['supplier.min_order_amount']}
                />
                <div className="flex items-end">
                  <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                    <input
                      type="checkbox"
                      checked={form.supplier.purchasing_blocked}
                      onChange={(event) => {
                        const checked = event.target.checked;
                        updateSupplier('purchasing_blocked', checked);
                        if (!checked) {
                          updateSupplier('purchasing_block_reason', '');
                        }
                      }}
                      className="rounded border-slate-300"
                    />
                    Satınalma blokesi aktif
                  </label>
                </div>
                {form.supplier.purchasing_blocked && (
                  <div className="sm:col-span-2">
                    <Input
                      label="Satınalma blokesi gerekçesi"
                      value={form.supplier.purchasing_block_reason}
                      onChange={(event) => updateSupplier('purchasing_block_reason', event.target.value)}
                      error={errors['supplier.purchasing_block_reason']}
                    />
                  </div>
                )}
              </fieldset>
            </section>
          )}

          {activeTab === 'banking' && form.roles.is_supplier && (
            <section className="space-y-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-semibold uppercase tracking-wider text-slate-500">Banka bilgileri</h3>
                {!isReadOnly && (
                  <Button type="button" variant="secondary" size="sm" onClick={addBankAccount}>
                    <Plus className="h-4 w-4" />
                    Banka hesabı ekle
                  </Button>
                )}
              </div>

              {errors['supplier.bank_accounts.default'] && (
                <p className="text-sm text-error">{errors['supplier.bank_accounts.default']}</p>
              )}
              <div className="space-y-6">
                {form.supplier.bank_accounts.map((account, index) => (
                  <div key={index} className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 sm:p-5">
                    <div className="flex items-center justify-between gap-3">
                      <button
                        type="button"
                        onClick={() => setOpenBankIndex(openBankIndex === index ? -1 : index)}
                        className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left"
                      >
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-text-heading">Banka hesabı {index + 1}</div>
                          <div className="mt-1 truncate text-xs text-text-body">
                            {accordionSummary(
                              [account.account_name, account.bank_name, account.iban],
                              'Henüz banka bilgisi girilmedi.',
                            )}
                          </div>
                        </div>
                        <ChevronDown
                          className={cn('h-4 w-4 shrink-0 text-slate-500 transition-transform', openBankIndex === index && 'rotate-180')}
                        />
                      </button>
                      {!isReadOnly && form.supplier.bank_accounts.length > 1 && (
                        <button
                          type="button"
                          onClick={() => removeBankAccount(index)}
                          className="rounded-lg p-2 text-error transition hover:bg-error/10 cursor-pointer"
                          aria-label="Banka hesabını kaldır"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      )}
                    </div>
                    {openBankIndex === index && (
                      <fieldset disabled={isReadOnly} className="mt-4 grid gap-4 sm:grid-cols-2">
                        <Input
                          label="Hesap adı"
                          value={account.account_name}
                          onChange={(event) => updateBankAccount(index, { account_name: event.target.value })}
                        />
                        <Input
                          label="Banka adı"
                          value={account.bank_name}
                          onChange={(event) => updateBankAccount(index, { bank_name: event.target.value })}
                        />
                        <Input
                          label="Şube adı"
                          value={account.branch_name}
                          onChange={(event) => updateBankAccount(index, { branch_name: event.target.value })}
                        />
                        <Input
                          label="Para birimi"
                          value={account.currency}
                          onChange={(event) => updateBankAccount(index, { currency: event.target.value })}
                        />
                        <Input
                          label="IBAN"
                          value={account.iban}
                          onChange={(event) => updateBankAccount(index, { iban: event.target.value })}
                          error={errors[`supplier.bank_accounts.${index}.iban`]}
                        />
                        <Input
                          label="SWIFT"
                          value={account.swift}
                          onChange={(event) => updateBankAccount(index, { swift: event.target.value })}
                          error={errors[`supplier.bank_accounts.${index}.swift`]}
                        />
                        <div className="sm:col-span-2">
                          <label className="flex items-center gap-2 text-sm font-medium text-slate-700">
                            <input
                              type="checkbox"
                              checked={account.is_default}
                              onChange={(event) => setDefaultBankAccount(index, event.target.checked)}
                              className="rounded border-slate-300"
                            />
                            Varsayılan banka hesabı
                          </label>
                        </div>
                      </fieldset>
                    )}
                  </div>
                ))}
              </div>
            </section>
          )}


          {formError && (
            <div className="rounded-xl border border-error/20 bg-error/8 px-4 py-3 text-sm text-error">
              {formError}
            </div>
          )}

          {!isReadOnly && (
            <div className="sticky bottom-0 -mx-5 flex flex-wrap gap-3 border-t border-border bg-white/95 px-5 py-4 shadow-[0_-8px_24px_rgba(15,23,42,0.06)] backdrop-blur sm:-mx-6 sm:px-6">
              <Button type="submit" loading={formLoading}>
                Kaydet
              </Button>
              <Link
                href="/dashboard/cari/liste"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-[var(--radius-md)] border border-border bg-white px-4 text-sm font-medium text-text-heading shadow-sm transition hover:border-primary/30 hover:bg-primary-soft hover:text-primary"
              >
                Listeye dön
              </Link>
            </div>
          )}
        </form>
      </Card>

      <aside className="space-y-4 lg:sticky lg:top-4">
        <Card className="rounded-[var(--radius-lg)] border-border p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-text-muted">Durum</p>
          <h2 className="mt-1 font-display text-lg font-semibold text-text-heading">
            {isReadOnly ? 'Görüntüleme modu' : mode === 'create' ? 'Yeni kayıt' : 'Düzenleniyor'}
          </h2>
          <div className="mt-4 flex flex-wrap gap-2">
            {form.roles.is_customer && <Badge tone="info">Müşteri</Badge>}
            {form.roles.is_supplier && <Badge tone="warning">Satıcı</Badge>}
            {form.roles.is_personnel && <Badge tone="accent">Personel</Badge>}
          </div>
          <dl className="mt-5 space-y-3 text-sm">
            <div className="flex items-center justify-between gap-3">
              <dt className="text-text-muted">Partner kodu</dt>
              <dd className="font-mono font-medium text-text-heading">{form.code || 'Otomatik'}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-text-muted">Ülke</dt>
              <dd className="font-medium text-text-heading">{form.country || 'TR'}</dd>
            </div>
            <div className="flex items-center justify-between gap-3">
              <dt className="text-text-muted">Adres</dt>
              <dd className="font-medium text-text-heading">{form.addresses.length}</dd>
            </div>
          </dl>
        </Card>

        <Card className="rounded-[var(--radius-lg)] border-border p-5 shadow-sm">
          <p className="text-xs font-medium uppercase tracking-[0.12em] text-text-muted">İpucu</p>
          <p className="mt-2 text-sm leading-6 text-text-body">
            Zorunlu alanları tamamlayıp kaydettiğinizde kullanıcı liste ekranına yönlendirilir. Hata mesajları alanların altında Türkçe gösterilir.
          </p>
        </Card>
      </aside>
      </div>

      {!isReadOnly && (
        <p className="text-center text-sm text-text-muted">
          Kayıt sonrası{' '}
          <Link href="/dashboard/cari/liste" className="font-semibold text-primary hover:underline">
            listeye
          </Link>{' '}
          yönlendirilirsiniz.
          <ArrowRight className="ml-1 inline h-4 w-4 align-text-bottom" aria-hidden />
        </p>
      )}
    </div>
  );
}
