'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Building2,
  CheckCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  KeyRound,
  Layers3,
  Package2,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { getRegistrations, updateRegistrationStatus } from '@/features/admin/services/adminApi';
import type { RegistrationApprovalResult, RegistrationQuoteSummary, RegistrationResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';

/** Paket teklifindeki total_amount tek kullanıcı için modül toplamıdır (birim); sözleşme tutarı = birim × talep edilen kullanıcı (backend start_license ile aynı). */
function registrationPricing(quote: RegistrationQuoteSummary | null | undefined, requestedUserCount: number) {
  if (!quote) return null;
  const perSeat = Math.round((Number(quote.total_amount) || 0) * 100) / 100;
  const users = Math.max(0, requestedUserCount);
  const contractTotal = users > 0 ? Math.round(perSeat * users * 100) / 100 : 0;
  return { perSeat, contractTotal, currency: quote.currency, users };
}

const statusConfig: Record<string, { label: string; color: string; icon: typeof Clock }> = {
  pending: { label: 'Bekliyor', color: 'bg-warning/10 text-warning', icon: Clock },
  approved: { label: 'Onaylandı', color: 'bg-success/10 text-success', icon: CheckCircle },
  rejected: { label: 'Reddedildi', color: 'bg-error/10 text-error', icon: XCircle },
};

type RegistrationTab = 'pending' | 'approved' | 'rejected';

export default function AdminRegistrationsPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [registrations, setRegistrations] = useState<RegistrationResponse[]>([]);
  const [activeTab, setActiveTab] = useState<RegistrationTab>('pending');
  const [selectedYear, setSelectedYear] = useState<number>(new Date().getFullYear());
  const [loading, setLoading] = useState(true);
  const [listRefreshing, setListRefreshing] = useState(false);
  const [actionLoading, setActionLoading] = useState<string | null>(null);
  const [approvalResult, setApprovalResult] = useState<RegistrationApprovalResult | null>(null);
  const [passwordCopied, setPasswordCopied] = useState(false);
  const [listError, setListError] = useState('');
  const [actionError, setActionError] = useState('');
  const [expandedRegistrationId, setExpandedRegistrationId] = useState<string | null>(null);
  /** Başvuru kartında "İçerik özeti" permission listesi açık/kapalı */
  const [contentSummaryOpenByReg, setContentSummaryOpenByReg] = useState<Record<string, boolean>>({});

  const fetchData = useCallback(async (opts?: { background?: boolean }) => {
    if (!systemKey) return;
    const background = opts?.background === true;
    if (background) setListRefreshing(true);
    else setLoading(true);
    setListError('');
    try {
      setRegistrations(await getRegistrations(systemKey));
    } catch (err) {
      setListError(getAxiosErrorMessage(err, 'Başvurular yüklenemedi.'));
    } finally {
      if (background) setListRefreshing(false);
      else setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void fetchData();
  }, [fetchData]);

  async function handleAction(id: string, status: 'approved' | 'rejected') {
    if (!systemKey) return;
    setActionLoading(id);
    setApprovalResult(null);
    setPasswordCopied(false);
    setActionError('');
    try {
      const result = await updateRegistrationStatus(systemKey, id, status);
      if (status === 'approved' && result.generated_password) {
        setApprovalResult(result);
      }
      await fetchData({ background: true });
    } catch (err) {
      setActionError(getAxiosErrorMessage(err, 'İşlem tamamlanamadı.'));
    } finally {
      setActionLoading(null);
    }
  }

  function copyGeneratedPassword() {
    if (!approvalResult?.generated_password) return;
    void navigator.clipboard.writeText(approvalResult.generated_password);
    setPasswordCopied(true);
    setTimeout(() => setPasswordCopied(false), 2000);
  }

  const yearOptions = useMemo(() => {
    const currentYear = new Date().getFullYear();
    const years = new Set<number>([currentYear]);
    registrations.forEach((registration) => {
      years.add(new Date(registration.created_at).getFullYear());
    });
    return [...years].sort((a, b) => b - a);
  }, [registrations]);

  const filteredRegistrations = useMemo(
    () =>
      registrations.filter(
        (registration) => new Date(registration.created_at).getFullYear() === selectedYear,
      ),
    [registrations, selectedYear],
  );

  const pending = filteredRegistrations.filter((r) => r.status === 'pending');
  const approved = filteredRegistrations.filter((r) => r.status === 'approved');
  const rejected = filteredRegistrations.filter((r) => r.status === 'rejected');

  const tabItems: Array<{ id: RegistrationTab; label: string; count: number }> = [
    { id: 'pending', label: 'Bekleyen', count: pending.length },
    { id: 'approved', label: 'Onaylananlar', count: approved.length },
    { id: 'rejected', label: 'Reddedilenler', count: rejected.length },
  ];

  const approvalResultPricing = useMemo(() => {
    if (!approvalResult?.registration.package_selection) return null;
    return registrationPricing(
      approvalResult.registration.package_selection,
      approvalResult.registration.requested_user_count,
    );
  }, [approvalResult]);

  const activeList =
    activeTab === 'pending' ? pending : activeTab === 'approved' ? approved : rejected;

  function renderEmptyState() {
    const emptyLabel =
      activeTab === 'pending'
        ? 'Bekleyen başvuru yok.'
        : activeTab === 'approved'
          ? 'Onaylanan başvuru yok.'
          : 'Reddedilen başvuru yok.';

    return (
      <Card className="rounded-[1.6rem]">
        <p className="py-4 text-center text-sm text-text-muted">{emptyLabel}</p>
      </Card>
    );
  }

  function toggleExpanded(registrationId: string) {
    setExpandedRegistrationId((current) => (current === registrationId ? null : registrationId));
  }

  function toggleContentSummary(registrationId: string) {
    setContentSummaryOpenByReg((prev) => ({
      ...prev,
      [registrationId]: !prev[registrationId],
    }));
  }

  function renderSelectionOverview(reg: RegistrationResponse) {
    const quote = reg.package_selection;
    if (!quote) {
      return (
        <div className="rounded-[1.3rem] border border-dashed border-slate-200 bg-slate-50/80 px-4 py-5 text-sm text-text-muted">
          Paket seçimi bulunamadı.
        </div>
      );
    }

    return (
      <div className="grid gap-4 xl:grid-cols-[1.05fr_0.95fr]">
        <div className="rounded-[1.35rem] border border-slate-200 bg-white/95 p-5 shadow-[0_18px_40px_rgba(8,31,72,0.06)]">
          <div className="flex items-center gap-3">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-primary-soft text-primary">
              <Package2 className="h-5 w-5" />
            </div>
            <div>
              <p className="text-sm font-semibold text-text-heading">Seçilen paketler</p>
              <p className="text-xs text-text-muted">
                  {quote.selected_packages.length} paket · {quote.duration_months} ay · {reg.requested_user_count} kullanıcı
              </p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {quote.selected_packages.map((item) => (
              <div key={`${reg.id}-${item.package_id}`} className="rounded-[1.15rem] border border-slate-200 bg-slate-50/80 p-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="font-semibold text-text-heading">{item.package_name}</p>
                    <p className="mt-1 text-xs text-text-muted">
                      {(item.selected_groups?.length ?? 0)} modül seçildi
                    </p>
                  </div>
                  <span className="rounded-full bg-primary-soft px-3 py-1 text-xs font-semibold text-primary">
                    {item.duration_months} ay
                  </span>
                </div>
                <div className="mt-3 flex flex-wrap gap-2">
                  {(item.selected_groups ?? []).map((group) => (
                    <span
                      key={`${reg.id}-${item.package_id}-${group}`}
                      className="rounded-full border border-primary/10 bg-white px-3 py-1 text-xs font-medium text-text-heading"
                    >
                      {group}
                    </span>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="rounded-[1.35rem] border border-primary/10 bg-[linear-gradient(180deg,rgba(239,246,255,0.9),rgba(248,250,252,0.96))] p-5">
          <button
            type="button"
            onClick={() => toggleContentSummary(reg.id)}
            className="flex w-full items-center justify-between gap-3 rounded-2xl text-left transition hover:bg-white/40"
          >
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-white text-primary shadow-sm">
                <Layers3 className="h-5 w-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-semibold text-text-heading">İçerik özeti</p>
                <p className="text-xs text-text-muted">
                  Toplam {quote.selected_items.length} modül kalemi
                  {contentSummaryOpenByReg[reg.id] ? '' : ' · Detay için tıklayın'}
                </p>
              </div>
            </div>
            <span className="inline-flex shrink-0 items-center gap-2 rounded-full border border-primary/15 bg-white/90 px-3 py-1.5 text-xs font-semibold text-primary">
              {contentSummaryOpenByReg[reg.id] ? 'Gizle' : 'Detayı aç'}
              <ChevronDown
                className={`h-4 w-4 transition-transform ${contentSummaryOpenByReg[reg.id] ? 'rotate-180' : ''}`}
              />
            </span>
          </button>
          {contentSummaryOpenByReg[reg.id] ? (
            <div className="mt-4 space-y-3">
              {quote.selected_packages.map((selectedPackage) => {
                const packageItems = quote.selected_items.filter(
                  (item) => item.package_id === selectedPackage.package_id,
                );
                return (
                  <div
                    key={`${reg.id}-summary-${selectedPackage.package_id}`}
                    className="rounded-[1.15rem] border border-white/70 bg-white/80 p-4 shadow-sm"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <p className="font-semibold text-text-heading">{selectedPackage.package_name}</p>
                      <span className="rounded-full bg-slate-100 px-3 py-1 text-xs font-semibold text-slate-700">
                        {packageItems.length} kalem
                      </span>
                    </div>
                    <ul className="mt-3 space-y-2 text-sm text-text-body">
                      {packageItems.map((item) => (
                        <li key={`${reg.id}-${selectedPackage.package_id}-${item.item_id}`}>
                          {item.label}
                        </li>
                      ))}
                    </ul>
                  </div>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  function renderRegistrationCard(reg: RegistrationResponse) {
    const quote = reg.package_selection;
    const pricing = registrationPricing(quote, reg.requested_user_count);
    const cfg = statusConfig[reg.status] ?? statusConfig.pending;
    const StatusIcon = cfg.icon;
    const isExpanded = expandedRegistrationId === reg.id;
    const canReview = reg.status === 'pending';

    return (
      <Card key={reg.id} className="overflow-hidden rounded-[1.7rem] border-slate-200/90 p-0">
        <div className="p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-3">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-primary-soft text-primary">
                  <Building2 className="h-5 w-5" />
                </div>
                <div className="min-w-0">
                  <p className="truncate text-lg font-semibold text-text-heading">{reg.company_name}</p>
                  <p className="truncate text-sm text-text-body">
                    {reg.contact_name} · {reg.contact_email}
                    {reg.contact_phone && ` · ${reg.contact_phone}`}
                  </p>
                </div>
                <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium ${cfg.color}`}>
                  <StatusIcon className="h-3.5 w-3.5" />
                  {cfg.label}
                </span>
              </div>
              <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <div className="rounded-2xl border border-slate-200 bg-slate-50/75 px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Paket</p>
                  <p className="mt-1 text-lg font-semibold text-text-heading">
                    {quote?.selected_packages.length ?? 0}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50/75 px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Sözleşme</p>
                  <p className="mt-1 text-lg font-semibold text-text-heading">
                    {quote?.duration_months ?? 0} ay
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50/75 px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Birim (1 kullanıcı)</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-text-heading">
                    {pricing
                      ? `${pricing.perSeat.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${pricing.currency}`
                      : '—'}
                  </p>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-slate-50/75 px-4 py-3">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Kullanıcı</p>
                  <p className="mt-1 text-lg font-semibold text-text-heading">
                    {reg.requested_user_count}
                  </p>
                </div>
                <div className="rounded-2xl border border-primary/15 bg-primary-soft/35 px-4 py-3 sm:col-span-2 xl:col-span-1">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.16em] text-text-muted">Toplam sözleşme</p>
                  <p className="mt-1 text-lg font-semibold tabular-nums text-primary">
                    {pricing
                      ? `${pricing.contractTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${pricing.currency}`
                      : '—'}
                  </p>
                  <p className="mt-1 text-[11px] text-text-muted">Birim × kullanıcı sayısı</p>
                </div>
              </div>
              <p className="mt-4 text-xs text-text-muted">
                {new Date(reg.created_at).toLocaleDateString('tr-TR', {
                  day: 'numeric',
                  month: 'long',
                  year: 'numeric',
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => toggleExpanded(reg.id)}
              >
                {isExpanded ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                {isExpanded ? 'Detayı kapat' : 'Detaya bak'}
              </Button>
              {canReview && (
                <>
                  <Button
                    size="sm"
                    onClick={() => handleAction(reg.id, 'approved')}
                    loading={actionLoading === reg.id}
                    disabled={!!actionLoading}
                  >
                    <CheckCircle className="h-3.5 w-3.5" />
                    Onayla
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => handleAction(reg.id, 'rejected')}
                    disabled={!!actionLoading}
                    className="text-error hover:bg-error/8 hover:text-error"
                  >
                    <XCircle className="h-3.5 w-3.5" />
                    Reddet
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>

        {isExpanded && (
          <div className="border-t border-slate-200 bg-slate-50/65 p-5">
            {renderSelectionOverview(reg)}
          </div>
        )}
      </Card>
    );
  }

  return (
    <div className="space-y-8 max-w-5xl">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Sparkles className="h-3.5 w-3.5" />
              Başvuru yönetimi
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Şirket başvuruları</h1>
              <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/92">
                Müşterinin seçtiği paket ve lisans detaylarını görüp başvuruyu onaylayın veya reddedin.
              </p>
            </div>
          </div>
          <div className="w-full max-w-[180px] shrink-0 sm:pt-0.5">
            <label className="block text-xs font-semibold uppercase tracking-[0.18em] text-white/80">
              Yıl
            </label>
            <select
              value={selectedYear}
              onChange={(e) => setSelectedYear(Number(e.target.value))}
              className="mt-2 w-full rounded-xl border border-white/20 bg-white/12 px-3 py-2 text-sm font-semibold text-white outline-none backdrop-blur"
            >
              {yearOptions.map((year) => (
                <option key={year} value={year} className="text-slate-900">
                  {year}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end">
        <Button variant="secondary" onClick={() => void fetchData({ background: true })} disabled={loading || listRefreshing}>
          <RefreshCw className={`h-4 w-4 ${loading || listRefreshing ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {listError && <div className="rounded-lg bg-error/8 border border-error/20 px-4 py-3 text-sm text-error">{listError}</div>}
      {actionError && <div className="rounded-lg bg-error/8 border border-error/20 px-4 py-3 text-sm text-error">{actionError}</div>}

      {approvalResult?.generated_password && (
        <Card className="space-y-4 rounded-[1.6rem] border border-success/25 bg-success/5">
          <div className="flex items-start gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-success/15 text-success">
              <KeyRound className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <h2 className="text-lg font-semibold text-text-heading">Hesap oluşturuldu</h2>
              <p className="text-sm text-text-body">
                Geçici şifre yalnızca bu ekranda gösterilir. Yetkiliye güvenli bir kanalla iletin.
              </p>
              <p className="text-sm text-text-body">
                <span className="text-text-muted">Giriş e-postası:</span>{' '}
                <span className="font-mono text-text-heading">
                  {approvalResult.registration.contact_email}
                </span>
              </p>
              {approvalResult.registration.package_selection && (
                <p className="text-sm text-text-body">
                  <span className="text-text-muted">Seçilen paketler:</span>{' '}
                  <span className="font-semibold text-text-heading">
                    {approvalResult.registration.package_selection.selected_packages.map((item) => item.package_name).join(', ')}
                  </span>
                </p>
              )}
              <p className="text-sm text-text-body">
                <span className="text-text-muted">Kullanıcı sayısı:</span>{' '}
                <span className="font-semibold text-text-heading">
                  {approvalResult.registration.requested_user_count}
                </span>
              </p>
              {approvalResultPricing ? (
                <p className="text-sm text-text-body">
                  <span className="text-text-muted">Tutarlar:</span> birim{' '}
                  <span className="font-semibold text-text-heading">
                    {approvalResultPricing.perSeat.toLocaleString('tr-TR', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    {approvalResultPricing.currency}
                  </span>
                  {' · '}
                  toplam{' '}
                  <span className="font-semibold text-text-heading">
                    {approvalResultPricing.contractTotal.toLocaleString('tr-TR', {
                      minimumFractionDigits: 2,
                      maximumFractionDigits: 2,
                    })}{' '}
                    {approvalResultPricing.currency}
                  </span>
                </p>
              ) : null}
              <div className="flex flex-wrap items-center gap-2">
                <code className="flex-1 min-w-[12rem] rounded-lg border border-border bg-background px-3 py-2 text-sm font-mono text-text-heading break-all">
                  {approvalResult.generated_password}
                </code>
                <Button variant="secondary" size="sm" onClick={copyGeneratedPassword}>
                  <Copy className="h-4 w-4" />
                  {passwordCopied ? 'Kopyalandı' : 'Kopyala'}
                </Button>
              </div>
            </div>
          </div>
        </Card>
      )}

      <div className="flex flex-wrap gap-2">
        {tabItems.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-full px-4 py-2 text-sm font-semibold transition-colors ${
              activeTab === tab.id
                ? 'bg-primary text-white shadow-[0_12px_26px_rgba(0,102,204,0.28)]'
                : 'bg-white text-text-body hover:bg-primary-soft'
            }`}
          >
            {tab.label} ({tab.count})
          </button>
        ))}
      </div>

      {activeList.length === 0 ? (
        renderEmptyState()
      ) : (
        <div className="space-y-3">
          {activeList.map(renderRegistrationCard)}
        </div>
      )}
    </div>
  );
}
