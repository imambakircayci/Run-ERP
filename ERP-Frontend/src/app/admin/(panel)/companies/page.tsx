'use client';

import { useEffect, useState, useCallback } from 'react';
import { Building2, RefreshCw, Copy, CheckCircle, XCircle, AlertTriangle, Sparkles } from 'lucide-react';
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
          {tenants.map((tenant) => (
            <Card key={tenant.id} className="overflow-hidden rounded-[1.6rem]">
              <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between border-b border-border pb-4 mb-4">
                <div className="flex items-start gap-3 min-w-0">
                  <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                    <Building2 className="h-5 w-5" />
                  </div>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <h2 className="text-lg font-semibold text-text-heading">{tenant.name}</h2>
                      {tenant.is_active ? (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-success/10 text-success">
                          <CheckCircle className="h-3 w-3" />
                          Aktif
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium bg-error/10 text-error">
                          <XCircle className="h-3 w-3" />
                          Pasif
                        </span>
                      )}
                    </div>
                    <p className="text-xs text-text-muted mt-1">
                      Kayıt: {formatDateTime(tenant.created_at)}
                    </p>
                  </div>
                </div>
              </div>

              <dl className="grid gap-4 sm:grid-cols-2">
                {(tenant.registration_contact_email || tenant.registration_contact_name) && (
                  <div className="space-y-1 sm:col-span-2 pb-2 border-b border-border">
                    <dt className="text-xs font-medium text-text-muted uppercase tracking-wide">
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
                        <span className="font-mono text-text-body">{tenant.registration_contact_email}</span>
                      )}
                    </dd>
                    <p className="text-xs text-text-muted">
                      Şirket başvurusu üzerinden açıldıysa iletişim bilgisi burada görünür; panelden elle
                      oluşturulan tenant’ta boş olabilir.
                    </p>
                  </div>
                )}

                <div className="space-y-1">
                  <dt className="text-xs font-medium text-text-muted uppercase tracking-wide">
                    Tenant ID
                  </dt>
                  <dd className="flex items-start gap-2 min-w-0">
                    <code className="flex-1 text-sm font-mono text-text-heading break-all bg-background px-2 py-1.5 rounded-md border border-border">
                      {tenant.id}
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopy(`${tenant.id}-tid`, tenant.id)}
                      className="shrink-0 mt-0.5 p-1.5 rounded-md text-text-muted hover:text-primary hover:bg-primary-soft/50 transition-colors"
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
                  <dt className="text-xs font-medium text-text-muted uppercase tracking-wide">
                    Slug (teknik)
                  </dt>
                  <dd className="flex items-start gap-2 min-w-0">
                    <code className="flex-1 text-sm font-mono text-text-heading break-all bg-background px-2 py-1.5 rounded-md border border-border">
                      {tenant.slug}
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopy(`${tenant.id}-slug`, tenant.slug)}
                      className="shrink-0 mt-0.5 p-1.5 rounded-md text-text-muted hover:text-primary hover:bg-primary-soft/50 transition-colors"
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
                  <dt className="text-xs font-medium text-text-muted uppercase tracking-wide">
                    Veritabanı şeması
                  </dt>
                  <dd className="flex items-start gap-2 min-w-0">
                    <code className="flex-1 text-sm font-mono text-text-heading break-all bg-background px-2 py-1.5 rounded-md border border-border">
                      {tenant.schema_name}
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopy(`${tenant.id}-schema`, tenant.schema_name)}
                      className="shrink-0 mt-0.5 p-1.5 rounded-md text-text-muted hover:text-primary hover:bg-primary-soft/50 transition-colors"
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
                  <dt className="text-xs font-medium text-text-muted uppercase tracking-wide">
                    Tenant API anahtarı
                  </dt>
                  <dd className="flex items-start gap-2 min-w-0">
                    <code className="flex-1 text-sm font-mono text-text-heading break-all bg-background px-2 py-1.5 rounded-md border border-border">
                      {tenant.api_key}
                    </code>
                    <button
                      type="button"
                      onClick={() => handleCopy(`${tenant.id}-api`, tenant.api_key)}
                      className="shrink-0 mt-0.5 p-1.5 rounded-md text-text-muted hover:text-primary hover:bg-primary-soft/50 transition-colors"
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
                  <dt className="text-xs font-medium text-text-muted uppercase tracking-wide">
                    Oluşturulma
                  </dt>
                  <dd className="text-sm text-text-heading">{formatDateTime(tenant.created_at)}</dd>
                </div>

                <div className="space-y-1">
                  <dt className="text-xs font-medium text-text-muted uppercase tracking-wide">
                    Son güncelleme
                  </dt>
                  <dd className="text-sm text-text-heading">{formatDateTime(tenant.updated_at)}</dd>
                </div>
              </dl>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
