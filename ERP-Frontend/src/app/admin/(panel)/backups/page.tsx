'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Loader2,
  Plus,
  RefreshCw,
  HardDrive,
  ShieldCheck,
  Clock,
  Archive,
  Building2,
  AlertTriangle,
} from 'lucide-react';
import { getSystemJobs, createSystemJob, getTenants, getSnapshots, deleteSnapshot, type ResticSnapshot } from '@/features/admin/services/adminApi';
import { useAdminStore } from '@/features/admin/store/adminStore';
import type { SystemJob, TenantAdminListItem, CreateSystemJobDto } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { withStepUp } from '@/features/admin/services/stepUp';
import {
  AdminHero,
  AdminHeroButton,
  AdminKpiCard,
  AdminStatusPill,
  ADMIN_SURFACE,
  C,
  adminTd,
  adminTh,
} from '@/features/admin/adminUi';

/* ── Tarih formatlama yardımcıları ─────────────────────────────────────── */
const fmtShort = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' });

const fmtFull = (iso: string) =>
  new Date(iso).toLocaleDateString('tr-TR', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });

/* ── Durum / tip etiket yardımcıları ───────────────────────────────────── */
const STATUS_MAP: Record<string, { label: string; tone: 'success' | 'danger' | 'neutral' }> = {
  completed: { label: 'Tamamlandı', tone: 'success' },
  processing: { label: 'İşleniyor', tone: 'neutral' },
  failed: { label: 'Başarısız', tone: 'danger' },
  pending: { label: 'Bekliyor', tone: 'neutral' },
};

const TYPE_MAP: Record<string, { label: string; icon: typeof HardDrive }> = {
  backup_full: { label: 'Tam Sistem Yedeği', icon: HardDrive },
  backup_tenant: { label: 'Firma Yedeği', icon: Building2 },
  restore_full: { label: 'Tam Sistem Geri Yükleme', icon: HardDrive },
  restore_tenant: { label: 'Firma Geri Yükleme', icon: Building2 },
};

/* ── Modal kutusu ──────────────────────────────────────────────────────── */
function ModalBackdrop({ children, onClose }: { children: React.ReactNode; onClose: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-[2px]"
      onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        className="relative mx-4 w-full max-w-md overflow-hidden rounded-[18px] shadow-2xl"
        style={{ background: '#fff', border: `1px solid ${C.borderSoft}` }}
      >
        {children}
      </div>
    </div>
  );
}

/* ═══════════════════════════════════════════════════════════════════════ */
export default function AdminBackupsPage() {
  const systemKey = useAdminStore((s) => s.token);

  /* ── Veri durumları ──────────────────────────────────────────────────── */
  const [jobs, setJobs] = useState<SystemJob[]>([]);
  const [snapshots, setSnapshots] = useState<ResticSnapshot[]>([]);
  const [tenants, setTenants] = useState<TenantAdminListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const [activeTab, setActiveTab] = useState<'snapshots' | 'jobs'>('snapshots');

  /* ── Sayfalama (Pagination) ──────────────────────────────────────────── */
  const [snapshotsPage, setSnapshotsPage] = useState(1);
  const [jobsPage, setJobsPage] = useState(1);
  const ITEMS_PER_PAGE = 7;

  const currentSnapshots = useMemo(() => {
    const start = (snapshotsPage - 1) * ITEMS_PER_PAGE;
    return snapshots.slice(start, start + ITEMS_PER_PAGE);
  }, [snapshots, snapshotsPage]);
  const totalSnapshotPages = Math.ceil(snapshots.length / ITEMS_PER_PAGE) || 1;

  const currentJobs = useMemo(() => {
    const start = (jobsPage - 1) * ITEMS_PER_PAGE;
    return jobs.slice(start, start + ITEMS_PER_PAGE);
  }, [jobs, jobsPage]);
  const totalJobPages = Math.ceil(jobs.length / ITEMS_PER_PAGE) || 1;

  /* ── Modal durumları ─────────────────────────────────────────────────── */
  const [showBackupModal, setShowBackupModal] = useState(false);
  const [showRestoreModal, setShowRestoreModal] = useState(false);
  const [selectedTenant, setSelectedTenant] = useState('');
  const [snapshotId, setSnapshotId] = useState('');
  const [backupType, setBackupType] = useState<'backup_full' | 'backup_tenant'>('backup_full');
  const [restoreType, setRestoreType] = useState<'restore_full' | 'restore_tenant'>('restore_full');

  /* ── Log modal ───────────────────────────────────────────────────────── */
  const [logModal, setLogModal] = useState<SystemJob | null>(null);

  /* ── Veri yükle ──────────────────────────────────────────────────────── */
  const load = useCallback(async () => {
    if (!systemKey) return;
    setLoading(true);
    setError('');
    try {
      const [j, t, s] = await Promise.all([
        getSystemJobs(systemKey),
        getTenants(systemKey),
        getSnapshots(systemKey)
      ]);
      setJobs(j);
      setTenants(t);
      setSnapshots(s);
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Veriler yüklenemedi.'));
    } finally {
      setLoading(false);
    }
  }, [systemKey]);

  useEffect(() => { void load(); }, [load]);

  /* ── KPI istatistikleri ──────────────────────────────────────────────── */
  const stats = useMemo(() => {
    const total = jobs.length;
    const success = jobs.filter((j) => j.status === 'completed' && j.job_type.includes('backup')).length;
    const active = jobs.filter((j) => j.status === 'pending' || j.status === 'processing').length;
    const failed = jobs.filter((j) => j.status === 'failed').length;
    return { total, success, active, failed };
  }, [jobs]);

  /* ── Yedek oluştur ───────────────────────────────────────────────────── */
  async function handleCreateJob(payload: CreateSystemJobDto) {
    if (!systemKey) return;
    setCreating(true);
    setError('');
    try {
      await withStepUp(() => createSystemJob(systemKey, payload), 'Yedekleme / geri yükleme');
      setShowBackupModal(false);
      setShowRestoreModal(false);
      setSelectedTenant('');
      setSnapshotId('');
      await load();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'İş emri oluşturulamadı.'));
    } finally {
      setCreating(false);
    }
  }


  async function handleDeleteSnapshot(id: string) {
    if (!systemKey) return;
    if (!window.confirm("Bu yedeği kalıcı olarak silmek istediğinize emin misiniz? Bu işlem geri alınamaz!")) return;
    setLoading(true);
    try {
      await withStepUp(() => deleteSnapshot(systemKey, id));
      await load();
    } catch (e) {
      setError(getAxiosErrorMessage(e, 'Yedek silinemedi.'));
      setLoading(false);
    }
  }

  /* ── Buton stili ─────────────────────────────────────────────────────── */
  const btnPrimary: React.CSSProperties = {
    background: 'linear-gradient(135deg,#002d62,#0066cc 70%,#00a8e8)',
    color: '#fff',
    border: 'none',
  };
  const btnSecondary: React.CSSProperties = {
    background: '#fff',
    color: C.ink2,
    border: `1px solid ${C.borderSoft}`,
  };

  return (
    <div className="mx-auto w-full space-y-3">
      {/* ── ÜST KISIM ──────────────────────────────────────────────────────── */}
      <AdminHero
        eyebrow="Sistem Yönetimi · Yedeklemeler"
        title="Yedekleme ve Geri Yükleme"
        description="Veritabanı yedekleme iş emirlerini yönetin, geçmişteki yedekleme operasyonlarını takip edin."
        trailing={
          <div className="flex gap-2">
            <AdminHeroButton onClick={() => setShowBackupModal(true)} disabled={creating}>
              <Plus className="h-3.5 w-3.5" aria-hidden />
              Yedek Al
            </AdminHeroButton>
          </div>
        }
      />

      {/* ── KPI Kartları ────────────────────────────────────────────────── */}
      <section className="grid grid-cols-2 gap-2.5 lg:grid-cols-4">
        <AdminKpiCard
          tone="info"
          icon={<Archive className="h-[18px] w-[18px]" />}
          label="Toplam İşlem"
          value={loading ? '…' : String(stats.total)}
          sub="Tüm yedekleme operasyonları"
        />
        <AdminKpiCard
          tone="success"
          icon={<ShieldCheck className="h-[18px] w-[18px]" />}
          label="Başarılı Yedekler"
          value={loading ? '…' : String(stats.success)}
          sub="Tamamlanan yedeklemeler"
        />
        <AdminKpiCard
          tone="warning"
          icon={<Clock className="h-[18px] w-[18px]" />}
          label="Bekleyen / İşlenen"
          value={loading ? '…' : String(stats.active)}
          sub="Devam eden operasyonlar"
        />
        <AdminKpiCard
          tone="danger"
          icon={<AlertTriangle className="h-[18px] w-[18px]" />}
          label="Başarısız"
          value={loading ? '…' : String(stats.failed)}
          sub="Hata alan operasyonlar"
        />
      </section>

      {/* ── Hata bildirimi ──────────────────────────────────────────────── */}
      {error ? (
        <div
          className="rounded-[12px] px-4 py-3 text-[13px]"
          style={{ background: C.dangerSoft, color: '#b91c1c', border: `1px solid ${C.borderSoft}` }}
        >
          {error}
        </div>
      ) : null}

      {/* ── SEKMELER (TABS) ────────────────────────────────────────────────── */}
      <div className="flex items-center gap-1 border-b" style={{ borderColor: C.borderSoft }}>
        <button
          onClick={() => setActiveTab('snapshots')}
          className={`border-b-2 px-4 py-2.5 text-[13.5px] font-semibold transition-colors ${
            activeTab === 'snapshots'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Mevcut Yedekler (R2)
        </button>
        <button
          onClick={() => setActiveTab('jobs')}
          className={`border-b-2 px-4 py-2.5 text-[13.5px] font-semibold transition-colors ${
            activeTab === 'jobs'
              ? 'border-blue-600 text-blue-700'
              : 'border-transparent text-gray-500 hover:text-gray-800'
          }`}
        >
          Görev Geçmişi
        </button>
      </div>

      {activeTab === 'snapshots' ? (
        /* ── R2 YEDEKLER TABLOSU ────────────────────────────────────────── */
        <div className="overflow-hidden rounded-[16px]" style={ADMIN_SURFACE}>
          <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: `1px solid ${C.borderSoft}` }}>
            <span className="text-[13px] font-semibold" style={{ color: C.ink }}>
              Cloudflare R2 Deposu
            </span>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[12px] font-medium transition hover:bg-[rgba(15,45,98,0.05)]"
              style={{ color: C.ink3 }}
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              )}
              Yenile
            </button>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
              <thead>
                <tr>
                  <th style={{ ...adminTh, minWidth: 150 }}>Tarih</th>
                  <th style={{ ...adminTh, minWidth: 120 }}>Yedek Tipi</th>
                  <th style={{ ...adminTh, minWidth: 150 }}>Firma (Tenant)</th>
                  <th style={{ ...adminTh, minWidth: 100 }}>Snapshot ID</th>
                  <th style={{ ...adminTh, textAlign: 'center', minWidth: 120 }}>İşlem</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={5}>
                      <div className="flex items-center justify-center gap-2 py-16 text-[13px]" style={{ color: C.ink3 }}>
                        <Loader2 className="h-5 w-5 animate-spin" style={{ color: C.primary }} />
                        Yedekler yükleniyor…
                      </div>
                    </td>
                  </tr>
                ) : snapshots.length === 0 ? (
                  <tr>
                    <td colSpan={5}>
                      <div className="flex flex-col items-center gap-2 py-16 text-center" style={{ color: C.ink4 }}>
                        <Archive className="h-8 w-8" style={{ color: C.ink4 }} />
                        <span className="text-[13px]">Cloudflare deposunda henüz bir yedek bulunmuyor.</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  currentSnapshots.map((snap, i) => {
                    const isTenant = snap.tags?.includes('tenant-backup');
                    const schemaName = snap.tags?.find(t => t.startsWith('tenant:'))?.split(':')[1];
                    const matchedTenant = tenants.find(t => t.schema_name === schemaName);
                    const tenantName = matchedTenant ? `${matchedTenant.name} (${schemaName})` : (schemaName || 'Tüm Sistem');
                    return (
                      <tr key={snap.id} style={{ background: i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff' }}>
                        <td style={adminTd}>{fmtFull(snap.time)}</td>
                        <td style={adminTd}>
                           <div className="flex items-center gap-2">
                              {isTenant ? <Building2 className="h-4 w-4 text-gray-500" /> : <HardDrive className="h-4 w-4 text-blue-500" />}
                              <span>{isTenant ? 'Firma Yedeği' : 'Tam Sistem Yedeği'}</span>
                           </div>
                        </td>
                        <td style={adminTd}>{tenantName}</td>
                        <td style={adminTd}>
                          <span className="font-mono text-xs text-gray-500">{snap.id.substring(0, 8)}</span>
                        </td>
                        <td style={{ ...adminTd, textAlign: 'center' }}>
                          <div className="flex justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => {
                                 setSnapshotId(snap.id);
                                 setRestoreType(isTenant ? 'restore_tenant' : 'restore_full');
                                 setSelectedTenant(isTenant && tenantName !== 'Tüm Sistem' ? tenantName : '');
                                 setShowRestoreModal(true);
                              }}
                              className="rounded-[6px] bg-blue-50 px-3 py-1.5 text-[11px] font-semibold text-blue-700 transition hover:bg-blue-100"
                            >
                              Geri Yükle
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteSnapshot(snap.id)}
                              className="rounded-[6px] bg-red-50 px-3 py-1.5 text-[11px] font-semibold text-red-700 transition hover:bg-red-100"
                            >
                              Sil
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          
          {/* Snapshots Pagination */}
          {snapshots.length > 0 && (
            <div className="flex items-center justify-between border-t px-4 py-3 text-[13px]" style={{ borderColor: C.borderSoft, color: C.ink3 }}>
              <span>Toplam {snapshots.length} kayıt, Sayfa {snapshotsPage} / {totalSnapshotPages}</span>
              <div className="flex gap-1">
                {Array.from({ length: totalSnapshotPages }, (_, i) => i + 1).map((page) => (
                  <button
                    key={page}
                    type="button"
                    onClick={() => setSnapshotsPage(page)}
                    className={`rounded px-2.5 py-1.5 transition ${
                      snapshotsPage === page
                        ? 'bg-blue-600 text-white hover:bg-blue-700'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    {page}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        /* ── İŞLEM GEÇMİŞİ TABLOSU (JOBS) ────────────────────────────────── */
        <div className="overflow-hidden rounded-[16px]" style={ADMIN_SURFACE}>
          <div className="flex items-center justify-between px-4 py-3" style={{ borderBottom: `1px solid ${C.borderSoft}` }}>
            <span className="text-[13px] font-semibold" style={{ color: C.ink }}>
              İşlem Geçmişi
            </span>
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading}
              className="inline-flex items-center gap-1.5 rounded-[8px] px-2.5 py-1.5 text-[12px] font-medium transition hover:bg-[rgba(15,45,98,0.05)]"
              style={{ color: C.ink3 }}
            >
              {loading ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" aria-hidden />
              )}
              Yenile
            </button>
          </div>

          <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, fontSize: 13 }}>
              <thead>
                <tr>
                  <th style={{ ...adminTh, minWidth: 200 }}>İşlem Tipi</th>
                  <th style={{ ...adminTh, minWidth: 140 }}>Hedef</th>
                  <th style={{ ...adminTh, minWidth: 170 }}>Oluşturulma</th>
                  <th style={{ ...adminTh, minWidth: 170 }}>Başlangıç</th>
                  <th style={{ ...adminTh, minWidth: 170 }}>Tamamlanma</th>
                  <th style={{ ...adminTh, textAlign: 'center', minWidth: 110 }}>Durum</th>
                  <th style={{ ...adminTh, textAlign: 'center', minWidth: 80 }}>Log</th>
                </tr>
              </thead>
              <tbody>
                {loading ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="flex items-center justify-center gap-2 py-16 text-[13px]" style={{ color: C.ink3 }}>
                        <Loader2 className="h-5 w-5 animate-spin" style={{ color: C.primary }} />
                        İşlemler yükleniyor…
                      </div>
                    </td>
                  </tr>
                ) : jobs.length === 0 ? (
                  <tr>
                    <td colSpan={7}>
                      <div className="flex flex-col items-center gap-2 py-16 text-center" style={{ color: C.ink4 }}>
                        <Archive className="h-8 w-8" style={{ color: C.ink4 }} />
                        <span className="text-[13px]">Henüz bir yedekleme veya geri yükleme işlemi yapılmamış.</span>
                      </div>
                    </td>
                  </tr>
                ) : (
                  currentJobs.map((job, i) => {
                    const typeInfo = TYPE_MAP[job.job_type] ?? { label: job.job_type, icon: HardDrive };
                    const statusInfo = STATUS_MAP[job.status] ?? { label: job.status, tone: 'neutral' as const };
                    const Icon = typeInfo.icon;
                    return (
                      <tr key={job.id} style={{ background: i % 2 === 1 ? 'rgba(248,251,255,0.5)' : '#fff' }}>
                        <td style={adminTd}>
                          <div className="flex items-center gap-2.5">
                            <div
                              className="grid h-7 w-7 shrink-0 place-items-center rounded-[8px]"
                              style={{
                                background: job.job_type.includes('restore') ? C.warningSoft : C.primarySoft,
                                color: job.job_type.includes('restore') ? '#a16207' : C.primaryStrong,
                              }}
                            >
                              <Icon className="h-3.5 w-3.5" />
                            </div>
                            <div className="min-w-0">
                              <div className="font-semibold leading-tight" style={{ color: C.ink }}>
                                {typeInfo.label}
                              </div>
                              <div className="font-mono text-[10.5px]" style={{ color: C.ink4 }}>
                                {job.id.substring(0, 8)}…
                              </div>
                            </div>
                          </div>
                        </td>
                        <td style={adminTd}>
                          <div className="text-[12.5px]" style={{ color: C.ink2 }}>
                            {(() => {
                              const matchedJobTenant = tenants.find(t => t.schema_name === job.target_tenant_schema);
                              const jobTenantName = job.target_tenant_name || matchedJobTenant?.name;
                              return jobTenantName 
                                ? `${jobTenantName} (${job.target_tenant_schema})` 
                                : job.target_tenant_schema || 'Tüm Sistem';
                            })()}
                          </div>
                        </td>
                        <td style={adminTd}>
                          <span className="text-[12.5px]" style={{ color: C.ink2 }}>
                            {fmtFull(job.created_at)}
                          </span>
                        </td>
                        <td style={adminTd}>
                          <span className="text-[12.5px]" style={{ color: C.ink2 }}>
                            {job.started_at ? fmtFull(job.started_at) : '—'}
                          </span>
                        </td>
                        <td style={adminTd}>
                          <span className="text-[12.5px]" style={{ color: C.ink2 }}>
                            {job.completed_at ? fmtFull(job.completed_at) : '—'}
                          </span>
                        </td>
                        <td style={{ ...adminTd, textAlign: 'center' }}>
                          <AdminStatusPill tone={statusInfo.tone}>{statusInfo.label}</AdminStatusPill>
                        </td>
                        <td style={{ ...adminTd, textAlign: 'center' }}>
                          {job.logs ? (
                            <button
                              type="button"
                              onClick={() => setLogModal(job)}
                              className="rounded-[6px] px-2 py-1 text-[11px] font-medium transition hover:bg-[rgba(15,45,98,0.06)]"
                              style={{ color: C.primary }}
                            >
                              Görüntüle
                            </button>
                          ) : (
                            <span className="text-[11px]" style={{ color: C.ink4 }}>—</span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
          
          {/* Jobs Pagination */}
          {jobs.length > 0 && (
            <div className="flex items-center justify-between border-t px-4 py-3 text-[13px]" style={{ borderColor: C.borderSoft, color: C.ink3 }}>
              <span>Toplam {jobs.length} kayıt, Sayfa {jobsPage} / {totalJobPages}</span>
              <div className="flex gap-1">
                {Array.from({ length: totalJobPages }, (_, i) => i + 1).map((page) => (
                  <button
                    key={page}
                    type="button"
                    onClick={() => setJobsPage(page)}
                    className={`rounded px-2.5 py-1.5 transition ${
                      jobsPage === page
                        ? 'bg-blue-600 text-white hover:bg-blue-700'
                        : 'text-gray-600 hover:bg-gray-100'
                    }`}
                  >
                    {page}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ═══════════════ YEDEKLEME MODAL ═══════════════════════════════════ */}
      {showBackupModal && (
        <ModalBackdrop onClose={() => setShowBackupModal(false)}>
          <div className="px-5 pb-5 pt-4">
            <h3 className="mb-1 text-[15px] font-bold" style={{ color: C.ink }}>Yeni Yedekleme Oluştur</h3>
            <p className="mb-4 text-[12.5px]" style={{ color: C.ink3 }}>
              Tam sistem yedeği veya seçtiğiniz bir firmanın yedeğini alabilirsiniz.
            </p>

            {/* Tip seçimi */}
            <div className="mb-4 flex gap-2">
              {(['backup_full', 'backup_tenant'] as const).map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => { setBackupType(t); setSelectedTenant(''); }}
                  className="flex-1 rounded-[10px] px-3 py-2.5 text-[12.5px] font-semibold transition"
                  style={backupType === t ? btnPrimary : btnSecondary}
                >
                  {t === 'backup_full' ? '🖥️ Tam Sistem' : '🏢 Firma Bazlı'}
                </button>
              ))}
            </div>

            {/* Firma seçimi (tenant) */}
            {backupType === 'backup_tenant' && (
              <div className="mb-4">
                <label className="mb-1.5 block text-[12px] font-semibold" style={{ color: C.ink2 }}>
                  Firma seçin
                </label>
                <select
                  value={selectedTenant}
                  onChange={(e) => setSelectedTenant(e.target.value)}
                  className="h-10 w-full rounded-[10px] border bg-white px-3 text-[13px] outline-none"
                  style={{ borderColor: C.borderSoft, color: C.ink }}
                >
                  <option value="">Firma seçiniz…</option>
                  {tenants.map((t) => (
                    <option key={t.id} value={t.schema_name}>
                      {t.name} ({t.schema_name})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {/* Aksiyon */}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowBackupModal(false)}
                className="rounded-[10px] px-4 py-2.5 text-[12.5px] font-semibold transition hover:bg-gray-50"
                style={btnSecondary}
              >
                İptal
              </button>
              <button
                type="button"
                disabled={creating || (backupType === 'backup_tenant' && !selectedTenant)}
                onClick={() =>
                  void handleCreateJob({
                    job_type: backupType,
                    ...(backupType === 'backup_tenant' ? { target_tenant_schema: selectedTenant } : {}),
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2.5 text-[12.5px] font-semibold transition disabled:opacity-50"
                style={btnPrimary}
              >
                {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Yedeklemeyi Başlat
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {/* ═══════════════ GERİ YÜKLEME MODAL ════════════════════════════════ */}
      {showRestoreModal && (
        <ModalBackdrop onClose={() => setShowRestoreModal(false)}>
          <div className="px-5 pb-5 pt-4">
            <h3 className="mb-1 text-[15px] font-bold" style={{ color: C.ink }}>Geri Yükleme</h3>
            <p className="mb-4 text-[12.5px]" style={{ color: C.ink3 }}>
              Bir Restic snapshot ID&apos;si girerek tam sistem veya firma bazlı geri yükleme yapabilirsiniz.
            </p>

            {/* Uyarı */}
            <div
              className="mb-4 flex items-start gap-2.5 rounded-[10px] px-3 py-2.5 text-[12px]"
              style={{ background: C.warningSoft, color: '#92400e', border: `1px solid rgba(180,83,9,0.15)` }}
            >
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>
                <strong>Dikkat:</strong> Geri yükleme işlemi mevcut verilerin üzerine yazacaktır. Bu işlem geri alınamaz.
              </span>
            </div>

            {/* Snapshot Bilgisi */}
            <div className="mb-4">
              <label className="mb-1.5 block text-[12px] font-semibold" style={{ color: C.ink2 }}>
                Seçilen Yedek (Snapshot ID)
              </label>
              <div className="rounded-[10px] bg-gray-50 px-3 py-2 font-mono text-[13px] text-gray-700 border border-gray-200">
                {snapshotId}
              </div>
            </div>

            {/* Aksiyon */}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowRestoreModal(false)}
                className="rounded-[10px] px-4 py-2.5 text-[12.5px] font-semibold transition hover:bg-gray-50"
                style={btnSecondary}
              >
                İptal
              </button>
              <button
                type="button"
                disabled={creating || !snapshotId.trim() || (restoreType === 'restore_tenant' && !selectedTenant)}
                onClick={() =>
                  void handleCreateJob({
                    job_type: restoreType,
                    target_snapshot_id: snapshotId.trim(),
                    ...(restoreType === 'restore_tenant' ? { target_tenant_schema: selectedTenant } : {}),
                  })
                }
                className="inline-flex items-center gap-1.5 rounded-[10px] px-4 py-2.5 text-[12.5px] font-semibold transition disabled:opacity-50"
                style={{ ...btnPrimary, background: 'linear-gradient(135deg,#b91c1c,#dc2626 70%,#ef4444)' }}
              >
                {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Geri Yüklemeyi Başlat
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}

      {/* ═══════════════ LOG MODAL ══════════════════════════════════════════ */}
      {logModal && (
        <ModalBackdrop onClose={() => setLogModal(null)}>
          <div className="px-5 pb-5 pt-4">
            <h3 className="mb-1 text-[15px] font-bold" style={{ color: C.ink }}>İşlem Logları</h3>
            <p className="mb-3 text-[12px]" style={{ color: C.ink3 }}>
              {TYPE_MAP[logModal.job_type]?.label ?? logModal.job_type} — {logModal.id.substring(0, 8)}…
            </p>
            <pre
              className="max-h-[320px] overflow-auto whitespace-pre-wrap rounded-[10px] p-3 font-mono text-[11.5px] leading-relaxed"
              style={{ background: '#0f172a', color: '#e2e8f0' }}
            >
              {logModal.logs || 'Log kaydı yok.'}
            </pre>
            <div className="mt-3 flex justify-end">
              <button
                type="button"
                onClick={() => setLogModal(null)}
                className="rounded-[10px] px-4 py-2 text-[12.5px] font-semibold transition hover:bg-gray-50"
                style={btnSecondary}
              >
                Kapat
              </button>
            </div>
          </div>
        </ModalBackdrop>
      )}
    </div>
  );
}
