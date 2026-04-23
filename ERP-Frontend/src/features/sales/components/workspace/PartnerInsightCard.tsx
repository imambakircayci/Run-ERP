import { Building2, CalendarClock, Mail, Percent, Phone, Scale, ShieldCheck, Wallet } from 'lucide-react';

import { formatTrAmount } from '@/features/partners/cariMoney';
import type { PartnerCustomerRoleDto, PartnerResponse } from '@/types';
import { cn } from '@/utils/cn';

type VoucherBalance = {
  borc: string;
  alacak: string;
  bakiye: string;
};

type PartnerInsightCardProps = {
  partnerDetail: PartnerResponse;
  customerRole: PartnerCustomerRoleDto | null | undefined;
  voucherBalance: VoucherBalance | null;
  balanceLoading: boolean;
  className?: string;
};

function asMoney(value: number | string | null | undefined): string {
  if (value == null || value === '') return '—';
  return formatTrAmount(String(value));
}

function eInvoiceBadgeLabel(status: PartnerCustomerRoleDto['e_invoice_status'] | undefined): string {
  if (status === 'YES') return 'e-Fatura Mükellefi';
  if (status === 'NO') return 'e-Fatura Mükellefi Değil';
  return 'e-Fatura Bilinmiyor';
}

export function PartnerInsightCard({
  partnerDetail,
  customerRole,
  voucherBalance,
  balanceLoading,
  className,
}: PartnerInsightCardProps) {
  const companyName = partnerDetail.legal_name || partnerDetail.search_name || '—';
  const avatarLetter = companyName.trim().charAt(0).toUpperCase() || 'C';
  const commInfo = [partnerDetail.phone1, partnerDetail.email1].filter(Boolean).join(' · ') || '—';
  const isCreditBlocked = Boolean(partnerDetail.credit_blocked || customerRole?.sales_blocked);

  return (
    <div className={cn('mt-2 rounded-xl border border-border bg-white p-4 shadow-sm', className)}>
      <div className="flex items-start gap-3">
        <div className="grid h-10 w-10 place-items-center rounded-lg border border-primary/30 bg-primary-soft text-sm font-semibold text-primary">
          {avatarLetter}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Building2 className="h-4 w-4 text-primary" />
            <p className="truncate text-sm font-semibold text-text-heading">{companyName}</p>
          </div>
          <p className="mt-1 text-[11px] text-text-body">
            {partnerDetail.code} {partnerDetail.tax_id ? `· ${partnerDetail.tax_id}` : ''}{' '}
            {partnerDetail.tax_office ? `· ${partnerDetail.tax_office}` : ''}
          </p>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-3 gap-2">
        <div className="rounded-lg border border-error/25 bg-error/5 p-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-error">Borç</p>
          <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-text-heading">
            {balanceLoading ? 'Yükleniyor...' : voucherBalance ? formatTrAmount(voucherBalance.borc) : '—'}
          </p>
        </div>
        <div className="rounded-lg border border-success/25 bg-success/5 p-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-success">Alacak</p>
          <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-text-heading">
            {balanceLoading ? 'Yükleniyor...' : voucherBalance ? formatTrAmount(voucherBalance.alacak) : '—'}
          </p>
        </div>
        <div className="rounded-lg border border-primary/25 bg-primary-soft/60 p-2">
          <p className="text-[10px] font-semibold uppercase tracking-[0.08em] text-primary">Bakiye</p>
          <p className="mt-1 font-mono text-sm font-semibold tabular-nums text-text-heading">
            {balanceLoading ? 'Yükleniyor...' : voucherBalance ? formatTrAmount(voucherBalance.bakiye) : '—'}
          </p>
        </div>
      </div>

      <div className="mt-3 grid gap-2 text-[11px] text-text-body sm:grid-cols-2">
        <p className="flex items-center gap-1.5">
          <CalendarClock className="h-3.5 w-3.5 text-text-muted" />
          <span>Ödeme vadesi:</span>
          <strong className="text-text-heading">{customerRole?.sales_term_days ?? '—'} gün</strong>
        </p>
        <p className="flex items-center gap-1.5">
          <Percent className="h-3.5 w-3.5 text-text-muted" />
          <span>Varsayılan iskonto:</span>
          <strong className="text-text-heading">
            {customerRole?.default_discount_rate != null ? `%${customerRole.default_discount_rate}` : '—'}
          </strong>
        </p>
        <p className="flex items-center gap-1.5">
          <Scale className="h-3.5 w-3.5 text-text-muted" />
          <span>Min. siparis tutari:</span>
          <strong className="text-text-heading">{asMoney(customerRole?.min_order_amount)} TRY</strong>
        </p>
        <p className="flex items-center gap-1.5">
          <Wallet className="h-3.5 w-3.5 text-text-muted" />
          <span>Kredi limiti:</span>
          <strong className="text-text-heading">{asMoney(customerRole?.credit_limit)} TRY</strong>
        </p>
        <p className="flex items-center gap-1.5 sm:col-span-2">
          <Phone className="h-3.5 w-3.5 text-text-muted" />
          <Mail className="h-3.5 w-3.5 text-text-muted" />
          <span>{commInfo}</span>
        </p>
      </div>

      <div className="mt-3 flex flex-wrap gap-2">
        <span
          className={cn(
            'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-semibold',
            isCreditBlocked
              ? 'border-error/35 bg-error/10 text-error'
              : 'border-success/35 bg-success/10 text-success',
          )}
        >
          <ShieldCheck className="h-3.5 w-3.5" />
          {isCreditBlocked ? 'Kredi Bloklu' : 'Kredi Uygun'}
        </span>
        <span className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary-soft px-2 py-1 text-[11px] font-semibold text-primary">
          <Mail className="h-3.5 w-3.5" />
          {eInvoiceBadgeLabel(customerRole?.e_invoice_status)}
        </span>
      </div>
    </div>
  );
}
