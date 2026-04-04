'use client';

import { useEffect, useState, useCallback } from 'react';
import {
  Building2,
  RefreshCw,
  Copy,
  CheckCircle,
  XCircle,
  AlertTriangle,
  Sparkles,
  ChevronDown,
} from 'lucide-react';
import Card from '@/components/ui/Card';
import Button from '@/components/ui/Button';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { getTenants } from '@/features/admin/services/adminApi';
import type { AxiosError } from 'axios';
import type { TenantAdminListItem } from '@/types';
import BrandLogo from '@/components/BrandLogo';

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('tr-TR', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export default function AdminCompaniesPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [tenants, setTenants] = useState<TenantAdminListItem[]>([]);
  const [openTenantId, setOpenTenantId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const fetchData = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setError('');
    try {
      const data = await getTenants(systemKey);
      setTenants(data);
      setOpenTenantId((prev) => prev ?? data[0]?.id ?? null);
    } catch (err) {
      const axiosErr = err as AxiosError<{ detail?: string; message?: string }>;
      const msg =
        axiosErr.response?.data?.message ??
        axiosErr.response?.data?.detail ??
        axiosErr.message ??
        'Şirketler yüklenemedi.';
      setError(msg);
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  function handleCopy(key: string, value: string) {
    void navigator.clipboard.writeText(value);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  }

  return (
    <div className="space-y-8 max-w-5xl">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Sparkles className="h-3.5 w-3.5" />
              Tenant envanteri
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Şirketler</h1>
              <p className="mt-2 max-w-2xl text-sm font-medium leading-relaxed text-white/92">
                Kayıtlı tüm şirketler burada listelenir. Teknik alanlar API ve destek içindir; API
                anahtarını paylaşmayın.
              </p>
            </div>
          </div>
          <div className="shrink-0 sm:pt-0.5">
            <BrandLogo compact light />
          </div>
        </div>
      </div>

      <div className="flex items-center justify-end">
        <Button variant="secondary" onClick={fetchData} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          Yenile
        </Button>
      </div>

      {error && (
        <div className="flex items-start gap-3 rounded-lg bg-error/8 border border-error/20 px-4 py-3" role="alert">
          <AlertTriangle className="h-5 w-5 text-error shrink-0 mt-0.5" />
          <div>
            <p className="text-sm font-medium text-error">Veri yüklenirken hata oluştu</p>
            <p className="text-xs text-error/80 mt-0.5">{error}</p>
          </div>
        </div>
      )}

      {loading ? (
        <Card className="rounded-[1.6rem]">
          <p className="text-sm text-text-muted text-center py-4">Yükleniyor...</p>
        </Card>
      ) : !error && tenants.length === 0 ? (
        <Card className="rounded-[1.6rem]">
          <p className="text-sm text-text-muted text-center py-8">Henüz kayıtlı şirket yok.</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {tenants.map((tenant) => {
            const isOpen = openTenantId === tenant.id;

            return (
              <Card key={tenant.id} className="overflow-hidden rounded-[1.6rem]">
                <button
                  type="button"
                  onClick={() => setOpenTenantId((prev) => (prev === tenant.id ? null : tenant.id))}
                  className="flex w-full flex-col gap-4 text-left sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="flex min-w-0 items-start gap-3">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                      <Building2 className="h-5 w-5" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h2 className="text-lg font-semibold text-text-heading">{tenant.name}</h2>
                        {tenant.is_active ? (
                          <span className="inline-flex items-center gap-1 rounded-full bg-success/10 px-2 py-0.5 text-xs font-medium text-success">
                            <CheckCircle className="h-3 w-3" />
                            Aktif
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-full bg-error/10 px-2 py-0.5 text-xs font-medium text-error">
                            <XCircle className="h-3 w-3" />
                            Pasif
                          </span>
                        )}
                      </div>
                      <p className="mt-1 text-sm text-text-body">
                        {tenant.registration_contact_name || 'Kayıt iletişimi yok'}
                        {tenant.registration_contact_email ? ` · ${tenant.registration_contact_email}` : ''}
                      </p>
                      <p className="mt-1 text-xs text-text-muted">
                        Kayıt: {formatDateTime(tenant.created_at)}
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 self-end sm:self-auto">
                    <span className="text-xs font-medium uppercase tracking-[0.2em] text-text-muted">
                      {isOpen ? 'Daralt' : 'Detay'}
                    </span>
                    <span className="flex h-10 w-10 items-center justify-center rounded-2xl bg-primary-soft/70 text-primary">
                      <ChevronDown className={`h-5 w-5 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
                    </span>
                  </div>
                </button>

                {isOpen && (
                  <div className="mt-5 border-t border-border pt-5">
                    <dl className="grid gap-4 sm:grid-cols-2">
                      {(tenant.registration_contact_email || tenant.registration_contact_name) && (
                        <div className="space-y-1 border-b border-border pb-2 sm:col-span-2">
                          <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                            Başvuru / kayıt oluşturan
                          </dt>
                          <dd className="text-sm text-text-heading">
                            {tenant.registration_contact_name && (
                              <span className="font-medium">{tenant.registration_contact_name}</span>
                            )}
                            {tenant.registration_contact_name && tenant.registration_contact_email && (
                              <span className="text-text-muted"> · </span>
                            )}
                            {tenant.registration_contact_email && (
                              <span className="font-mono text-text-body">
                                {tenant.registration_contact_email}
                              </span>
                            )}
                          </dd>
                          <p className="text-xs text-text-muted">
                            Şirket başvurusu üzerinden açıldıysa iletişim bilgisi burada görünür; panelden
                            elle oluşturulan tenant&apos;ta boş olabilir.
                          </p>
                        </div>
                      )}

                      <div className="space-y-1">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Tenant ID
                        </dt>
                        <dd className="flex min-w-0 items-start gap-2">
                          <code className="flex-1 break-all rounded-md border border-border bg-background px-2 py-1.5 text-sm font-mono text-text-heading">
                            {tenant.id}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(`${tenant.id}-tid`, tenant.id)}
                            className="mt-0.5 shrink-0 rounded-md p-1.5 text-text-muted transition-colors hover:bg-primary-soft/50 hover:text-primary"
                            aria-label="Tenant ID kopyala"
                          >
                            {copiedKey === `${tenant.id}-tid` ? (
                              <CheckCircle className="h-4 w-4 text-success" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                        </dd>
                        <p className="text-xs text-text-muted">API isteklerinde X-Tenant-ID başlığı.</p>
                      </div>

                      <div className="space-y-1">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Slug (teknik)
                        </dt>
                        <dd className="flex min-w-0 items-start gap-2">
                          <code className="flex-1 break-all rounded-md border border-border bg-background px-2 py-1.5 text-sm font-mono text-text-heading">
                            {tenant.slug}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(`${tenant.id}-slug`, tenant.slug)}
                            className="mt-0.5 shrink-0 rounded-md p-1.5 text-text-muted transition-colors hover:bg-primary-soft/50 hover:text-primary"
                            aria-label="Slug kopyala"
                          >
                            {copiedKey === `${tenant.id}-slug` ? (
                              <CheckCircle className="h-4 w-4 text-success" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                        </dd>
                      </div>

                      <div className="space-y-1 sm:col-span-2">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Veritabanı şeması
                        </dt>
                        <dd className="flex min-w-0 items-start gap-2">
                          <code className="flex-1 break-all rounded-md border border-border bg-background px-2 py-1.5 text-sm font-mono text-text-heading">
                            {tenant.schema_name}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(`${tenant.id}-schema`, tenant.schema_name)}
                            className="mt-0.5 shrink-0 rounded-md p-1.5 text-text-muted transition-colors hover:bg-primary-soft/50 hover:text-primary"
                            aria-label="Şema adı kopyala"
                          >
                            {copiedKey === `${tenant.id}-schema` ? (
                              <CheckCircle className="h-4 w-4 text-success" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                        </dd>
                      </div>

                      <div className="space-y-1 sm:col-span-2">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Tenant API anahtarı
                        </dt>
                        <dd className="flex min-w-0 items-start gap-2">
                          <code className="flex-1 break-all rounded-md border border-border bg-background px-2 py-1.5 text-sm font-mono text-text-heading">
                            {tenant.api_key}
                          </code>
                          <button
                            type="button"
                            onClick={() => handleCopy(`${tenant.id}-api`, tenant.api_key)}
                            className="mt-0.5 shrink-0 rounded-md p-1.5 text-text-muted transition-colors hover:bg-primary-soft/50 hover:text-primary"
                            aria-label="API anahtarı kopyala"
                          >
                            {copiedKey === `${tenant.id}-api` ? (
                              <CheckCircle className="h-4 w-4 text-success" />
                            ) : (
                              <Copy className="h-4 w-4" />
                            )}
                          </button>
                        </dd>
                        <p className="text-xs text-text-muted">
                          Şirkete özel entegrasyon anahtarı; güvenli saklayın.
                        </p>
                      </div>

                      <div className="space-y-1">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Oluşturulma
                        </dt>
                        <dd className="text-sm text-text-heading">{formatDateTime(tenant.created_at)}</dd>
                      </div>

                      <div className="space-y-1">
                        <dt className="text-xs font-medium uppercase tracking-wide text-text-muted">
                          Son güncelleme
                        </dt>
                        <dd className="text-sm text-text-heading">{formatDateTime(tenant.updated_at)}</dd>
                      </div>
                    </dl>
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
}
