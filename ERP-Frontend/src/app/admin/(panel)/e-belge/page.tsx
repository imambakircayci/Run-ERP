'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, Plug, Plus, ScrollText, Save, ServerCog, Trash2, X, Zap } from 'lucide-react';
import {
  createEbelgeIntegrator,
  deleteEbelgeIntegrator,
  getEbelgeIntegrators,
  getEbelgeProviders,
  testEbelgeIntegrator,
  updateEbelgeIntegrator,
  type EBelgeConnTestResult,
  type EBelgeIntegrator,
  type EBelgeIntegratorInput,
  type EBelgeProvider,
} from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import {
  AdminBadge,
  AdminField,
  AdminGhostButton,
  AdminHero,
  AdminHeroButton,
  AdminKpiCard,
  AdminPrimaryButton,
  AdminStatusPill,
  ADMIN_INPUT_CLASS,
  ADMIN_SURFACE,
  C,
  adminTd,
  adminTh,
} from '@/features/admin/adminUi';

type Draft = {
  name: string;
  provider_code: string;
  environment: 'test' | 'prod';
  base_url: string;
  default_vkn: string;
  default_username: string;
  default_password: string;
  default_api_key: string;
  default_sender_alias: string;
  default_mailbox_alias: string;
  is_active: boolean;
};

const emptyDraft = (providers: EBelgeProvider[]): Draft => ({
  name: '',
  provider_code: providers[0]?.code ?? 'nes',
  environment: 'test',
  base_url: '',
  default_vkn: '',
  default_username: '',
  default_password: '',
  default_api_key: '',
  default_sender_alias: '',
  default_mailbox_alias: '',
  is_active: true,
});

function toDraft(i: EBelgeIntegrator): Draft {
  return {
    name: i.name,
    provider_code: i.provider_code,
    environment: i.environment,
    base_url: i.base_url ?? '',
    default_vkn: i.default_vkn ?? '',
    default_username: i.default_username ?? '',
    default_password: '',
    default_api_key: '',
    default_sender_alias: i.default_sender_alias ?? '',
    default_mailbox_alias: i.default_mailbox_alias ?? '',
    is_active: i.is_active,
  };
}

export default function AdminEBelgeIntegratorsPage() {
  const systemKey = useAdminStore((s) => s.systemKey);
  const [providers, setProviders] = useState<EBelgeProvider[]>([]);
  const [rows, setRows] = useState<EBelgeIntegrator[]>([]);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState<EBelgeIntegrator | 'new' | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<EBelgeConnTestResult | null>(null);

  const load = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    try {
      const [ints, provs] = await Promise.all([getEbelgeIntegrators(systemKey), getEbelgeProviders(systemKey)]);
      setRows(ints);
      setProviders(provs);
    } catch {
      setNotice({ kind: 'err', text: 'Entegratör listesi alınamadı.' });
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => {
    void load();
  }, [load]);

  const stats = useMemo(() => {
    const active = rows.filter((r) => r.is_active).length;
    const prod = rows.filter((r) => r.environment === 'prod').length;
    return { total: rows.length, active, prod, test: rows.length - prod };
  }, [rows]);

  function startNew() {
    setEditing('new');
    setDraft(emptyDraft(providers));
    setNotice(null);
    setTestResult(null);
  }
  function startEdit(i: EBelgeIntegrator) {
    setEditing(i);
    setDraft(toDraft(i));
    setNotice(null);
    setTestResult(null);
  }
  function cancel() {
    setEditing(null);
    setDraft(null);
    setTestResult(null);
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));
  const editingMeta = editing && editing !== 'new' ? editing : null;

  async function handleTest() {
    if (!systemKey || editing === 'new' || !editing) return;
    setTesting(true);
    setTestResult(null);
    try {
      setTestResult(await testEbelgeIntegrator(systemKey, editing.id));
    } catch {
      setTestResult({ ok: false, message: 'Test isteği başarısız.' });
    } finally {
      setTesting(false);
    }
  }

  async function handleSave() {
    if (!systemKey || !draft || !editing) return;
    if (!draft.name.trim()) {
      setNotice({ kind: 'err', text: 'Entegratör adı zorunlu.' });
      return;
    }
    setSaving(true);
    setNotice(null);
    const payload: EBelgeIntegratorInput = {
      name: draft.name,
      provider_code: draft.provider_code,
      environment: draft.environment,
      base_url: draft.base_url || null,
      default_vkn: draft.default_vkn || null,
      default_username: draft.default_username || null,
      default_sender_alias: draft.default_sender_alias || null,
      default_mailbox_alias: draft.default_mailbox_alias || null,
      is_active: draft.is_active,
    };
    if (draft.default_password) payload.default_password = draft.default_password;
    if (draft.default_api_key) payload.default_api_key = draft.default_api_key;
    try {
      if (editing === 'new') await createEbelgeIntegrator(systemKey, payload);
      else await updateEbelgeIntegrator(systemKey, editing.id, payload);
      await load();
      cancel();
      setNotice({ kind: 'ok', text: 'Entegratör kaydedildi.' });
    } catch {
      setNotice({ kind: 'err', text: 'Kaydetme başarısız.' });
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(i: EBelgeIntegrator) {
    if (!systemKey) return;
    if (!window.confirm(`"${i.name}" entegratörünü silmek istediğinize emin misiniz?`)) return;
    try {
      await deleteEbelgeIntegrator(systemKey, i.id);
      await load();
      if (editing !== 'new' && editing?.id === i.id) cancel();
    } catch {
      setNotice({ kind: 'err', text: 'Silme başarısız.' });
    }
  }

  return (
    <div className="mx-auto max-w-6xl space-y-3">
      <AdminHero
        eyebrow="e-Belge Yönetimi · Entegratörler"
        title="e-Belge entegratörleri"
        description="Anlaştığınız e-Belge sağlayıcılarını (NES, Logo, Uyumsoft…) ve hesaplarını tanımlayın. Şirketlere 'Şirket Atamaları'ndan atayın. Gizli alanlar sunucuda şifreli saklanır."
        trailing={
          <AdminHeroButton onClick={startNew}>
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Yeni entegratör
          </AdminHeroButton>
        }
      />

      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <AdminKpiCard tone="info" icon={<ServerCog className="h-[18px] w-[18px]" />} label="Toplam entegratör" value={loading ? '…' : String(stats.total)} sub="Tanımlı sağlayıcı/hesap" />
        <AdminKpiCard tone="success" icon={<CheckCircle2 className="h-[18px] w-[18px]" />} label="Aktif" value={loading ? '…' : String(stats.active)} sub="Şirketlere atanabilir" />
        <AdminKpiCard tone="warning" icon={<Zap className="h-[18px] w-[18px]" />} label="Canlı (PROD)" value={loading ? '…' : String(stats.prod)} sub="Üretim ortamı" />
        <AdminKpiCard tone="info" icon={<Plug className="h-[18px] w-[18px]" />} label="Test ortamı" value={loading ? '…' : String(stats.test)} sub="Deneme amaçlı" />
      </section>

      {notice ? (
        <div
          className="rounded-[12px] px-4 py-3 text-[13px] font-medium"
          style={{ background: notice.kind === 'ok' ? C.successSoft : C.dangerSoft, color: notice.kind === 'ok' ? '#15803d' : '#b91c1c' }}
        >
          {notice.text}
        </div>
      ) : null}

      {/* Liste */}
      <div className="overflow-hidden rounded-[16px]" style={ADMIN_SURFACE}>
        <div style={{ overflowX: 'auto' }}>
          <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
            <thead>
              <tr>
                <th style={{ ...adminTh, minWidth: 200 }}>Entegratör</th>
                <th style={adminTh}>Sağlayıcı</th>
                <th style={adminTh}>Ortam</th>
                <th style={adminTh}>API anahtarı</th>
                <th style={{ ...adminTh, textAlign: 'center' }}>Durum</th>
                <th style={{ ...adminTh, textAlign: 'right' }}>İşlem</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr>
                  <td colSpan={6}>
                    <div className="flex items-center justify-center gap-2 py-16 text-[13px]" style={{ color: C.ink3 }}>
                      <Loader2 className="h-5 w-5 animate-spin" style={{ color: C.primary }} /> Entegratörler yükleniyor…
                    </div>
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={6}>
                    <div className="flex flex-col items-center gap-2 py-16 text-center" style={{ color: C.ink4 }}>
                      <ScrollText className="h-8 w-8" />
                      <div className="text-[13px]">Henüz entegratör yok. “Yeni entegratör” ile ekleyin.</div>
                    </div>
                  </td>
                </tr>
              ) : (
                rows.map((i, idx) => (
                  <tr key={i.id} style={{ background: idx % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff' }}>
                    <td style={adminTd}>
                      <button onClick={() => startEdit(i)} className="text-left font-semibold leading-tight hover:underline" style={{ color: C.primary }}>
                        {i.name}
                      </button>
                    </td>
                    <td style={adminTd}>
                      <div className="flex items-center gap-2">
                        <AdminBadge tone="info">{i.provider_label ?? i.provider_code}</AdminBadge>
                        {!i.provider_ready ? <span className="text-[10.5px]" style={{ color: C.warning }}>yakında</span> : null}
                      </div>
                    </td>
                    <td style={adminTd}>
                      <span className="font-mono text-[12px]" style={{ color: C.ink2 }}>{i.environment.toUpperCase()}</span>
                    </td>
                    <td style={adminTd}>
                      <span className="font-mono text-[12px]" style={{ color: C.ink3 }}>{i.has_default_api_key ? i.default_api_key_masked : '—'}</span>
                    </td>
                    <td style={{ ...adminTd, textAlign: 'center' }}>
                      <AdminStatusPill tone={i.is_active ? 'success' : 'neutral'}>{i.is_active ? 'Aktif' : 'Pasif'}</AdminStatusPill>
                    </td>
                    <td style={{ ...adminTd, textAlign: 'right' }}>
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          onClick={() => startEdit(i)}
                          className="rounded-[8px] border px-2.5 py-1.5 text-[12px] font-semibold transition hover:bg-slate-50"
                          style={{ borderColor: C.borderSoft, color: C.ink2 }}
                        >
                          Düzenle
                        </button>
                        <button onClick={() => void handleDelete(i)} className="grid h-8 w-8 place-items-center rounded-[8px] border transition hover:bg-red-50" style={{ borderColor: C.borderSoft, color: C.error }} title="Sil">
                          <Trash2 className="h-4 w-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Editör */}
      {draft && editing ? (
        <div className="rounded-[16px] px-5 py-5" style={ADMIN_SURFACE}>
          <div className="mb-4 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <div className="grid h-9 w-9 place-items-center rounded-[10px]" style={{ background: C.primarySoft, color: C.primary }}>
                <ServerCog className="h-[18px] w-[18px]" />
              </div>
              <div className="text-[15px] font-semibold" style={{ color: C.ink }}>
                {editing === 'new' ? 'Yeni entegratör' : `Düzenle — ${editingMeta?.name}`}
              </div>
            </div>
            <button onClick={cancel} className="grid h-8 w-8 place-items-center rounded-[8px] transition hover:bg-slate-100" style={{ color: C.ink3 }}>
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <AdminField label="Entegratör adı" full>
              <input className={ADMIN_INPUT_CLASS} value={draft.name} onChange={(e) => set('name', e.target.value)} placeholder="örn. NES — Ana Hesap" />
            </AdminField>
            <AdminField label="Sağlayıcı">
              <select className={ADMIN_INPUT_CLASS} value={draft.provider_code} onChange={(e) => set('provider_code', e.target.value)}>
                {providers.map((p) => (
                  <option key={p.code} value={p.code}>
                    {p.label}
                    {p.ready ? '' : ' (yakında)'}
                  </option>
                ))}
              </select>
            </AdminField>
            <AdminField label="Ortam">
              <select className={ADMIN_INPUT_CLASS} value={draft.environment} onChange={(e) => set('environment', e.target.value as 'test' | 'prod')}>
                <option value="test">Test</option>
                <option value="prod">Canlı / PROD</option>
              </select>
            </AdminField>
            <AdminField label="Vergi Kimlik No (VKN)" hint="NES test kurumu: 1234567801">
              <input className={ADMIN_INPUT_CLASS} value={draft.default_vkn} maxLength={11} onChange={(e) => set('default_vkn', e.target.value)} />
            </AdminField>
            <AdminField label="API base URL (opsiyonel)" hint="Boşsa sağlayıcı varsayılanı kullanılır.">
              <input className={ADMIN_INPUT_CLASS} value={draft.base_url} onChange={(e) => set('base_url', e.target.value)} placeholder="https://apitest.nes.com.tr" />
            </AdminField>
            <AdminField label="Kullanıcı adı">
              <input className={ADMIN_INPUT_CLASS} value={draft.default_username} onChange={(e) => set('default_username', e.target.value)} />
            </AdminField>
            <AdminField label="Parola" hint={editingMeta?.has_default_password ? 'Kayıtlı — değiştirmek için yazın' : undefined}>
              <input
                className={ADMIN_INPUT_CLASS}
                type="password"
                value={draft.default_password}
                placeholder={editingMeta?.has_default_password ? '•••••••• (kayıtlı)' : ''}
                onChange={(e) => set('default_password', e.target.value)}
              />
            </AdminField>
            <AdminField label="API anahtarı" full hint={editingMeta?.has_default_api_key ? `Kayıtlı: ${editingMeta.default_api_key_masked ?? '••••'}` : 'Şirkete özel NES API anahtarı'}>
              <input
                className={`${ADMIN_INPUT_CLASS} font-mono`}
                value={draft.default_api_key}
                placeholder={editingMeta?.has_default_api_key ? `${editingMeta.default_api_key_masked ?? '••••'} (kayıtlı)` : ''}
                onChange={(e) => set('default_api_key', e.target.value)}
              />
            </AdminField>
            <AdminField label="Gönderici etiket">
              <input className={ADMIN_INPUT_CLASS} value={draft.default_sender_alias} onChange={(e) => set('default_sender_alias', e.target.value)} />
            </AdminField>
            <AdminField label="Posta kutusu etiketi">
              <input className={ADMIN_INPUT_CLASS} value={draft.default_mailbox_alias} onChange={(e) => set('default_mailbox_alias', e.target.value)} />
            </AdminField>
            <label className="flex items-center gap-2 sm:col-span-2">
              <input type="checkbox" checked={draft.is_active} onChange={(e) => set('is_active', e.target.checked)} className="h-4 w-4 accent-sky-600" />
              <span className="text-[12.5px]" style={{ color: C.ink2 }}>Aktif (şirketlere atanabilir)</span>
            </label>
          </div>

          {testResult ? (
            <div className="mt-4 rounded-[10px] px-4 py-3 text-[12.5px]" style={{ background: testResult.ok ? C.successSoft : C.dangerSoft, color: testResult.ok ? '#15803d' : '#b91c1c' }}>
              <div className="font-semibold">{testResult.ok ? '✓ ' : '✕ '}{testResult.message}</div>
              {testResult.auth_status != null || testResult.probe_status != null ? (
                <div className="mt-1 font-mono text-[11px] opacity-80">
                  auth: {testResult.auth_status ?? '—'} · probe: {testResult.probe_status ?? '—'}
                  {testResult.detail ? ` · ${String(testResult.detail).slice(0, 160)}` : ''}
                </div>
              ) : null}
            </div>
          ) : null}

          <div className="mt-5 flex items-center justify-between gap-2">
            <div>
              {editingMeta ? (
                <AdminGhostButton onClick={handleTest} disabled={testing}>
                  {testing ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plug className="h-4 w-4" />}
                  Bağlantıyı test et
                </AdminGhostButton>
              ) : (
                <span className="text-[11.5px]" style={{ color: C.ink4 }}>Bağlantı testi için önce kaydedin.</span>
              )}
            </div>
            <div className="flex gap-2">
              <AdminGhostButton onClick={cancel}>Vazgeç</AdminGhostButton>
              <AdminPrimaryButton onClick={handleSave} disabled={saving}>
                {saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                Kaydet
              </AdminPrimaryButton>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
