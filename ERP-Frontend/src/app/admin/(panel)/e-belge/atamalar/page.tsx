'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Building2, KeyRound, Link2, Loader2, Plug, Save, Settings2, Hash } from 'lucide-react';
import {
  getEbelgeIntegrators,
  getEbelgeSettings,
  getTenants,
  saveEbelgeSettings,
  testEbelgeAssignment,
  type EBelgeConnTestResult,
  type EBelgeIntegrator,
  type EBelgeSettings,
  type EBelgeSettingsUpdate,
} from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import {
  AdminField,
  AdminGhostButton,
  AdminHero,
  AdminPrimaryButton,
  ADMIN_INPUT_CLASS,
  ADMIN_SURFACE,
  C,
} from '@/features/admin/adminUi';
import type { TenantAdminListItem } from '@/types';

type Draft = {
  integrator_id: string;
  vkn: string;
  username: string;
  password: string;
  api_key: string;
  sender_alias: string;
  mailbox_alias: string;
  einvoice_prefix: string;
  earchive_prefix: string;
  edespatch_prefix: string;
  serial_year: string;
  auto_send: boolean;
  auto_accept_incoming: boolean;
  auto_save_incoming: boolean;
};

function toDraft(s: EBelgeSettings): Draft {
  return {
    integrator_id: s.integrator_id ?? '',
    vkn: s.vkn ?? '',
    username: s.username ?? '',
    password: '',
    api_key: '',
    sender_alias: s.sender_alias ?? '',
    mailbox_alias: s.mailbox_alias ?? '',
    einvoice_prefix: s.einvoice_prefix,
    earchive_prefix: s.earchive_prefix,
    edespatch_prefix: s.edespatch_prefix,
    serial_year: s.serial_year != null ? String(s.serial_year) : '',
    auto_send: s.auto_send,
    auto_accept_incoming: s.auto_accept_incoming,
    auto_save_incoming: s.auto_save_incoming,
  };
}

export default function AdminEBelgeAssignmentsPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [tenants, setTenants] = useState<TenantAdminListItem[]>([]);
  const [integrators, setIntegrators] = useState<EBelgeIntegrator[]>([]);
  const [tenantId, setTenantId] = useState('');
  const [meta, setMeta] = useState<EBelgeSettings | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<EBelgeConnTestResult | null>(null);

  useEffect(() => {
    if (!systemKey) return;
    Promise.all([getTenants(systemKey), getEbelgeIntegrators(systemKey)])
      .then(([t, i]) => {
        setTenants(t);
        setIntegrators(i);
      })
      .catch(() => setNotice({ kind: 'err', text: 'Liste alınamadı.' }));
  }, [systemKey]);

  const loadSettings = useCallback(
    async (id: string) => {
      if (!systemKey || !id) return;
      setLoading(true);
      setNotice(null);
      try {
        const s = await getEbelgeSettings(systemKey, id);
        setMeta(s);
        setDraft(toDraft(s));
      } catch {
        setNotice({ kind: 'err', text: 'Ayarlar alınamadı.' });
        setMeta(null);
        setDraft(null);
      } finally {
        setLoading(false);
      }
    },
    [systemKey],
  );

  useEffect(() => {
    setTestResult(null);
    if (tenantId) void loadSettings(tenantId);
    else {
      setDraft(null);
      setMeta(null);
    }
  }, [tenantId, loadSettings]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const selectedIntegrator = draft?.integrator_id ? integrators.find((i) => i.id === draft.integrator_id) : null;

  async function handleTest() {
    if (!systemKey || !tenantId) return;
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await testEbelgeAssignment(systemKey, tenantId));
    } catch {
      setTestResult({ ok: false, message: 'Test isteği başarısız.' });
    } finally {
      setTesting(false);
    }
  }

  async function handleSave() {
    if (!systemKey || !tenantId || !draft) return;
    setSaving(true);
    setNotice(null);
    const payload: EBelgeSettingsUpdate = {
      integrator_id: draft.integrator_id || null,
      vkn: draft.vkn || null,
      username: draft.username || null,
      sender_alias: draft.sender_alias || null,
      mailbox_alias: draft.mailbox_alias || null,
      einvoice_prefix: draft.einvoice_prefix || undefined,
      earchive_prefix: draft.earchive_prefix || undefined,
      edespatch_prefix: draft.edespatch_prefix || undefined,
      serial_year: draft.serial_year ? Number(draft.serial_year) : null,
      auto_send: draft.auto_send,
      auto_accept_incoming: draft.auto_accept_incoming,
      auto_save_incoming: draft.auto_save_incoming,
    };
    if (draft.password) payload.password = draft.password;
    if (draft.api_key) payload.api_key = draft.api_key;
    try {
      const s = await saveEbelgeSettings(systemKey, tenantId, payload);
      setMeta(s);
      setDraft(toDraft(s));
      setNotice({ kind: 'ok', text: 'Atama kaydedildi.' });
    } catch {
      setNotice({ kind: 'err', text: 'Kaydetme başarısız.' });
    } finally {
      setSaving(false);
    }
  }

  const serialPreview = draft ? `${draft.einvoice_prefix}${draft.serial_year || '----'}000000001` : '';

  return (
    <div className="mx-auto max-w-5xl space-y-3">
      <AdminHero
        eyebrow="e-Belge Yönetimi · Şirket Atamaları"
        title="Şirket → entegratör ataması"
        description="Her aktif şirket için kullanılacak e-Belge entegratörünü seçin. İsterseniz şirkete özel kimlik girin; boş bırakırsanız entegratörün varsayılan kimliği kullanılır."
      />

      {/* Şirket seçimi */}
      <div className="rounded-[16px] px-5 py-4" style={ADMIN_SURFACE}>
        <div className="flex items-center gap-2.5">
          <div className="grid h-9 w-9 place-items-center rounded-[10px]" style={{ background: C.primarySoft, color: C.primary }}>
            <Building2 className="h-[18px] w-[18px]" />
          </div>
          <div className="min-w-0 flex-1">
            <label className="text-[12px] font-semibold" style={{ color: C.ink2 }}>
              Şirket (tenant)
            </label>
            <select
              value={tenantId}
              onChange={(e) => setTenantId(e.target.value)}
              className={`${ADMIN_INPUT_CLASS} mt-1.5`}
            >
              <option value="">— Şirket seçin —</option>
              {tenants.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} {t.is_active ? '' : '(pasif)'}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {notice ? (
        <div className="rounded-[12px] px-4 py-3 text-[13px] font-medium" style={{ background: notice.kind === 'ok' ? C.successSoft : C.dangerSoft, color: notice.kind === 'ok' ? '#15803d' : '#b91c1c' }}>
          {notice.text}
        </div>
      ) : null}

      {loading ? (
        <div className="flex items-center gap-2 px-2 py-6 text-[13px]" style={{ color: C.ink3 }}>
          <Loader2 className="h-4 w-4 animate-spin" style={{ color: C.primary }} /> Yükleniyor…
        </div>
      ) : null}

      {!tenantId && !loading ? (
        <div className="flex flex-col items-center gap-2 rounded-[16px] px-6 py-12 text-center" style={ADMIN_SURFACE}>
          <Link2 className="h-8 w-8" style={{ color: C.ink4 }} />
          <div className="text-[14px] font-semibold" style={{ color: C.ink }}>Bir şirket seçin</div>
          <p className="max-w-md text-[12.5px]" style={{ color: C.ink3 }}>
            Seçtiğiniz şirkete entegratör atayıp şirkete özel kimliğini girebilirsiniz.
          </p>
        </div>
      ) : null}

      {draft && !loading ? (
        <>
          <Card title="Entegratör seçimi" icon={<Link2 className="h-[18px] w-[18px]" />}>
            <AdminField label="Kullanılacak entegratör" full hint={selectedIntegrator && !selectedIntegrator.provider_ready ? 'Bu sağlayıcının bağlantı katmanı henüz hazır değil.' : undefined}>
              <select className={ADMIN_INPUT_CLASS} value={draft.integrator_id} onChange={(e) => set('integrator_id', e.target.value)}>
                <option value="">— Atanmadı —</option>
                {integrators.map((i) => (
                  <option key={i.id} value={i.id} disabled={!i.is_active}>
                    {i.name} · {i.provider_label ?? i.provider_code} · {i.environment.toUpperCase()}
                    {i.is_active ? '' : ' (pasif)'}
                  </option>
                ))}
              </select>
            </AdminField>
          </Card>

          <Card title="Şirkete özel kimlik (opsiyonel override)" icon={<KeyRound className="h-[18px] w-[18px]" />}>
            <AdminField label="VKN / TCKN">
              <input className={ADMIN_INPUT_CLASS} value={draft.vkn} maxLength={11} onChange={(e) => set('vkn', e.target.value)} />
            </AdminField>
            <AdminField label="Kullanıcı adı">
              <input className={ADMIN_INPUT_CLASS} value={draft.username} onChange={(e) => set('username', e.target.value)} />
            </AdminField>
            <AdminField label="Parola" hint={meta?.has_password ? 'Kayıtlı — değiştirmek için yazın' : 'Boşsa entegratör varsayılanı'}>
              <input className={ADMIN_INPUT_CLASS} type="password" value={draft.password} placeholder={meta?.has_password ? '•••••••• (kayıtlı)' : ''} onChange={(e) => set('password', e.target.value)} />
            </AdminField>
            <AdminField label="API anahtarı" hint={meta?.has_api_key ? `Kayıtlı: ${meta.api_key_masked ?? '••••'}` : 'Boşsa entegratör varsayılanı'}>
              <input className={`${ADMIN_INPUT_CLASS} font-mono`} value={draft.api_key} placeholder={meta?.has_api_key ? `${meta.api_key_masked ?? '••••'} (kayıtlı)` : ''} onChange={(e) => set('api_key', e.target.value)} />
            </AdminField>
            <AdminField label="Gönderici etiket">
              <input className={ADMIN_INPUT_CLASS} value={draft.sender_alias} onChange={(e) => set('sender_alias', e.target.value)} />
            </AdminField>
            <AdminField label="Posta kutusu etiketi">
              <input className={ADMIN_INPUT_CLASS} value={draft.mailbox_alias} onChange={(e) => set('mailbox_alias', e.target.value)} />
            </AdminField>
          </Card>

          <Card title="Belge serisi & numaralandırma" icon={<Hash className="h-[18px] w-[18px]" />}>
            <AdminField label="e-Fatura ön eki">
              <input className={ADMIN_INPUT_CLASS} value={draft.einvoice_prefix} maxLength={3} onChange={(e) => set('einvoice_prefix', e.target.value.toUpperCase())} />
            </AdminField>
            <AdminField label="Yıl">
              <input className={ADMIN_INPUT_CLASS} value={draft.serial_year} maxLength={4} onChange={(e) => set('serial_year', e.target.value)} />
            </AdminField>
            <AdminField label="e-Arşiv ön eki">
              <input className={ADMIN_INPUT_CLASS} value={draft.earchive_prefix} maxLength={3} onChange={(e) => set('earchive_prefix', e.target.value.toUpperCase())} />
            </AdminField>
            <AdminField label="e-İrsaliye ön eki">
              <input className={ADMIN_INPUT_CLASS} value={draft.edespatch_prefix} maxLength={3} onChange={(e) => set('edespatch_prefix', e.target.value.toUpperCase())} />
            </AdminField>
            <AdminField label="Sonraki belge no (önizleme)" full>
              <input className={`${ADMIN_INPUT_CLASS} font-mono`} value={serialPreview} readOnly />
            </AdminField>
          </Card>

          {/* NOT: Bu üç otomasyon henüz UYGULANMADI — ayarlar tenant şemasında saklanır,
              fakat hiçbir servis/zamanlanmış iş bunları okumaz. Çalışıyormuş gibi
              göstermek yerine "Yakında" olarak kilitlendi (bkz. e-Belge yol haritası). */}
          <Card title="Otomasyon tercihleri" icon={<Settings2 className="h-[18px] w-[18px]" />}>
            <div className="rounded-[10px] border px-3.5 py-2.5 text-[11.5px] sm:col-span-2" style={{ borderColor: C.borderSoft, background: '#fffbeb', color: '#92400e' }}>
              Bu otomasyonlar henüz devrede değil. Faturalar <strong>e-Belge modülünden elle</strong> gönderilir ve gelen
              faturalar <strong>elle kabul/red</strong> edilir.
            </div>
            <Toggle planned label="Satış faturasını otomatik GİB'e gönder" on={draft.auto_send} onChange={(v) => set('auto_send', v)} />
            <Toggle planned label="Gelen faturaları süre dolunca otomatik kabul et" on={draft.auto_accept_incoming} onChange={(v) => set('auto_accept_incoming', v)} />
            <Toggle planned label="Gelen belgeleri muhasebeye otomatik kaydet" on={draft.auto_save_incoming} onChange={(v) => set('auto_save_incoming', v)} />
          </Card>

          {testResult ? (
            <div className="rounded-[12px] px-4 py-3 text-[12.5px]" style={{ background: testResult.ok ? C.successSoft : C.dangerSoft, color: testResult.ok ? '#15803d' : '#b91c1c' }}>
              <div className="font-semibold">{testResult.ok ? '✓ ' : '✕ '}{testResult.message}</div>
              {testResult.auth_status != null || testResult.probe_status != null ? (
                <div className="mt-1 font-mono text-[11px] opacity-80">
                  auth: {testResult.auth_status ?? '—'} · probe: {testResult.probe_status ?? '—'}
                  {testResult.detail ? ` · ${String(testResult.detail).slice(0, 160)}` : ''}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="flex justify-between gap-2">
            <AdminGhostButton onClick={handleTest} disabled={testing}>
              {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />}
              Bağlantıyı test et
            </AdminGhostButton>
            <AdminPrimaryButton onClick={handleSave} disabled={saving}>
              {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
              Atamayı kaydet
            </AdminPrimaryButton>
          </div>
        </>
      ) : null}
    </div>
  );
}

function Card({ title, icon, children }: { title: string; icon: ReactNode; children: ReactNode }) {
  return (
    <div className="rounded-[16px] px-5 py-5" style={ADMIN_SURFACE}>
      <div className="mb-4 flex items-center gap-2.5">
        <div className="grid h-9 w-9 place-items-center rounded-[10px]" style={{ background: C.primarySoft, color: C.primary }}>
          {icon}
        </div>
        <div className="text-[14px] font-semibold" style={{ color: C.ink }}>
          {title}
        </div>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">{children}</div>
    </div>
  );
}

function Toggle({
  label,
  on,
  onChange,
  planned = false,
}: {
  label: string;
  on: boolean;
  onChange: (v: boolean) => void;
  /** Ayar DB'de saklanır ama HENÜZ hiçbir kod okumuyor — kapalı ve işaretli göster. */
  planned?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-[10px] border px-3.5 py-3 sm:col-span-2" style={{ borderColor: C.borderSoft, background: '#f8fafc' }}>
      <span className="text-[12.5px] font-medium" style={{ color: planned ? C.ink3 : C.ink }}>
        {label}
        {planned ? (
          <span
            className="ml-2 rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
            style={{ background: '#e2e8f0', color: '#64748b' }}
            title="Bu otomasyon henüz uygulanmadı; ayar kaydedilir fakat çalışmaz."
          >
            Yakında
          </span>
        ) : null}
      </span>
      <button
        type="button"
        onClick={() => !planned && onChange(!on)}
        aria-pressed={on}
        disabled={planned}
        title={planned ? 'Henüz aktif değil' : undefined}
        className="relative h-[22px] w-[40px] shrink-0 rounded-full transition disabled:cursor-not-allowed disabled:opacity-50"
        style={{ background: on && !planned ? C.primary : '#cbd5e1' }}
      >
        <span className="absolute top-[2px] h-[18px] w-[18px] rounded-full bg-white transition-all" style={{ left: on && !planned ? 20 : 2, boxShadow: '0 1px 3px rgba(0,0,0,0.2)' }} />
      </button>
    </div>
  );
}
