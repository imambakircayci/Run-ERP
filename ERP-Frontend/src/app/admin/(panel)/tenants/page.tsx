'use client';

import { useState, useMemo, type FormEvent } from 'react';
import { Building2, Check, X, Copy, CheckCircle, Sparkles } from 'lucide-react';
import Input from '@/components/ui/Input';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import { useAdminStore } from '@/features/admin/store/adminStore';
import { createTenant } from '@/features/admin/services/adminApi';
import type { AxiosError } from 'axios';
import type { APIResponse, TenantResponse } from '@/types';
import BrandLogo from '@/components/BrandLogo';

interface FieldErrors {
  name?: string;
  email?: string;
  fullName?: string;
  password?: string;
}

export default function AdminTenantsPage() {
  const systemKey = useAdminStore((s) => s.systemKey);

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [createdTenant, setCreatedTenant] = useState<TenantResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const passwordRules = useMemo(() => [
    { label: 'En az 8 karakter', met: password.length >= 8 },
    { label: 'Büyük harf (A-Z)', met: /[A-Z]/.test(password) },
    { label: 'Küçük harf (a-z)', met: /[a-z]/.test(password) },
    { label: 'Özel karakter (!@#$%...)', met: /[^A-Za-z0-9]/.test(password) },
  ], [password]);

  const allPasswordRulesMet = passwordRules.every((r) => r.met);

  function validate(): boolean {
    const errors: FieldErrors = {};
    if (!name.trim() || name.trim().length < 2) errors.name = 'En az 2 karakter.';
    if (!email.trim()) errors.email = 'Zorunlu alan.';
    if (!fullName.trim() || fullName.trim().length < 2) errors.fullName = 'En az 2 karakter.';
    if (!allPasswordRulesMet) errors.password = 'Tüm gereksinimleri karşılamalı.';
    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError('');
    if (!validate() || !systemKey) return;

    setLoading(true);
    try {
      const tenant = await createTenant(systemKey, {
        name: name.trim(),
        admin_email: email.trim(),
        admin_password: password,
        admin_full_name: fullName.trim(),
      });
      setCreatedTenant(tenant);
    } catch (err) {
      const axiosErr = err as AxiosError<APIResponse>;
      setError(axiosErr.response?.data?.message || 'Tenant oluşturulamadı.');
    } finally {
      setLoading(false);
    }
  }

  function handleCopyTenantId() {
    if (!createdTenant) return;
    navigator.clipboard.writeText(createdTenant.id);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  function handleReset() {
    setCreatedTenant(null);
    setName('');
    setEmail('');
    setFullName('');
    setPassword('');
    setFieldErrors({});
    setError('');
  }

  if (createdTenant) {
    return (
      <div className="max-w-lg space-y-6">
        <div className="text-center space-y-3">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-success/10">
            <CheckCircle className="h-7 w-7 text-success" />
          </div>
          <h1 className="text-2xl font-bold text-text-heading">Tenant Oluşturuldu</h1>
        </div>

        <Card className="space-y-4 rounded-[1.6rem]">
          <div>
            <p className="text-xs text-text-muted mb-1">Şirket Adı</p>
            <p className="font-medium text-text-heading">{createdTenant.name}</p>
          </div>
          <div>
            <p className="text-xs text-text-muted mb-1">Yönetici girişi</p>
            <p className="text-sm text-text-body">
              Kullanıcılar, kayıtlı <span className="font-medium">e-posta</span> ve şifre ile giriş yapar;
              şirket kodu gerekmez.
            </p>
          </div>
          <div>
            <p className="text-xs text-text-muted mb-1">Tenant ID (API / destek)</p>
            <div className="flex items-center gap-2">
              <code className="flex-1 bg-background px-3 py-2 rounded-lg text-sm font-mono text-text-heading border border-border break-all">
                {createdTenant.id}
              </code>
              <Button size="sm" variant="secondary" onClick={handleCopyTenantId}>
                {copied ? <CheckCircle className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
              </Button>
            </div>
          </div>
          <div>
            <p className="text-xs text-text-muted mb-1">Schema</p>
            <p className="text-sm font-mono text-text-body">{createdTenant.schema_name}</p>
          </div>
        </Card>

        <Button variant="secondary" onClick={handleReset} className="w-full">
          Yeni Tenant Oluştur
        </Button>
      </div>
    );
  }

  return (
    <div className="max-w-lg space-y-8">
      <div className="page-banner rounded-[1.75rem] p-6 text-white">
        <div className="relative z-10 flex flex-col gap-5 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <span className="inline-flex items-center gap-2 rounded-full border border-white/25 bg-white/12 px-3 py-1 text-xs font-semibold text-white/95">
              <Sparkles className="h-3.5 w-3.5" />
              Tenant üretimi
            </span>
            <div>
              <h1 className="text-2xl font-semibold tracking-tight">Tenant Oluştur</h1>
              <p className="mt-2 text-sm font-medium leading-relaxed text-white/92">
                Onaylanan şirket için tenant ve yönetici kullanıcı oluşturun.
              </p>
            </div>
          </div>
          <div className="shrink-0 sm:pt-0.5">
            <BrandLogo compact light />
          </div>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-error/8 border border-error/20 px-4 py-3 text-sm text-error" role="alert">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-5">
        <Input
          label="Şirket Adı"
          placeholder="Örn: Yılmaz Teknoloji A.Ş."
          value={name}
          onChange={(e) => setName(e.target.value)}
          error={fieldErrors.name}
        />
        <Input
          label="Yönetici Ad Soyad"
          placeholder="Ad Soyad"
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
          error={fieldErrors.fullName}
        />
        <Input
          label="Yönetici E-posta"
          type="email"
          placeholder="admin@sirket.com"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          error={fieldErrors.email}
        />
        <div>
          <Input
            label="Yönetici Şifre"
            type="password"
            placeholder="En az 8 karakter"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            error={fieldErrors.password}
          />
          {password.length > 0 && (
            <ul className="mt-2.5 space-y-1">
              {passwordRules.map((rule) => (
                <li key={rule.label} className="flex items-center gap-2 text-xs">
                  {rule.met ? (
                    <Check className="h-3.5 w-3.5 text-success" />
                  ) : (
                    <X className="h-3.5 w-3.5 text-text-muted" />
                  )}
                  <span className={rule.met ? 'text-success' : 'text-text-muted'}>
                    {rule.label}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <Button type="submit" loading={loading} className="w-full" size="lg">
          <Building2 className="h-4 w-4" />
          Tenant Oluştur
        </Button>
      </form>
    </div>
  );
}
