'use client';

/**
 * Çek Yönetimi — liste + detail drawer + create/status modallar
 *
 * Tasarım: claude.ai/design "RUN ERP — Cari & Finans" handoff bundle
 * (sap/project/app/screens-cek.jsx).
 *
 * Backend: /api/v1/checks (alınan/verilen çek CRUD + durum geçişleri).
 */

import { Suspense, useCallback, useEffect, useMemo, useState, type FormEvent } from 'react';
import { createPortal } from 'react-dom';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import {
  AlertTriangle,
  ArrowLeft,
  Banknote,
  Check,
  Download,
  Inbox,
  List,
  Plus,
  RefreshCw,
  Search,
  Shuffle,
  Upload,
  X,
} from 'lucide-react';
import {
  bounceCheck,
  collectCheck,
  createCheck,
  depositCheck,
  endorseCheck,
  listChecks,
  patchCheck,
  type CheckRow,
  type CheckStatus,
  type CheckType,
} from '@/features/cek/services/checkApi';
import { getPartners } from '@/features/partners/services/partnerApi';
import type { PartnerResponse } from '@/types';

/* ------------------------------------------------------------------ */
/* Helpers                                                            */
/* ------------------------------------------------------------------ */

function fmtMoney(value: number | string): string {
  const n = typeof value === 'string' ? Number(value) : value;
  if (!Number.isFinite(n)) return '—';
  return `₺${Math.abs(n).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function fmtDate(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(`${iso}T00:00:00`);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString('tr-TR');
}

function daysFromToday(iso: string): number {
  const t = new Date(`${iso}T00:00:00`).getTime();
  const today = new Date(); today.setHours(0, 0, 0, 0);
  return Math.round((t - today.getTime()) / 86400000);
}

const STATUS_META: Record<CheckStatus, { label: string; bg: string; fg: string; dot: string }> = {
  portfoy:     { label: 'Portföyde',     bg: '#dbeafe', fg: '#1d4ed8', dot: '#3b82f6' },
  ibrazda:     { label: 'Bankada',       bg: '#fef3c7', fg: '#a16207', dot: '#f59e0b' },
  tahsil:      { label: 'Tahsil edildi', bg: '#dcfce7', fg: '#15803d', dot: '#22c55e' },
  karsiliksiz: { label: 'Karşılıksız',   bg: '#fee2e2', fg: '#b91c1c', dot: '#ef4444' },
  ciro:        { label: 'Ciro edildi',   bg: '#f1f5f9', fg: '#475569', dot: '#64748b' },
};

const BANK_OPTIONS: { code: string; name: string }[] = [
  { code: 'TGBAT', name: 'Garanti BBVA' },
  { code: 'AKBKT', name: 'Akbank' },
  { code: 'ISBKT', name: 'İş Bankası' },
  { code: 'YAPIT', name: 'Yapı Kredi' },
  { code: 'TEBUT', name: 'TEB' },
  { code: 'DENIT', name: 'DenizBank' },
  { code: 'TCZBT', name: 'Ziraat Bankası' },
  { code: 'TRHBT', name: 'Halkbank' },
];

function partnerLabel(p: PartnerResponse | null | undefined): string {
  if (!p) return '';
  if (p.legal_name?.trim()) return p.legal_name;
  const full = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  return full || p.search_name || p.code;
}

/* ------------------------------------------------------------------ */
/* Modal shell                                                        */
/* ------------------------------------------------------------------ */

function Modal({ title, subtitle, onClose, children, width = 520 }: {
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
  width?: number;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4 backdrop-blur-sm">
      <div className="surface-panel max-h-[90vh] w-full overflow-hidden rounded-[16px]" style={{ maxWidth: width }}>
        <div className="flex items-start justify-between gap-4 border-b border-border-soft px-5 py-4">
          <div className="min-w-0">
            <div className="text-[15px] font-semibold text-[color:var(--ink)]">{title}</div>
            {subtitle && <div className="mt-0.5 text-[12px] text-[color:var(--ink-3)]">{subtitle}</div>}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="grid h-8 w-8 place-items-center rounded-lg text-[color:var(--ink-3)] hover:bg-slate-100 hover:text-[color:var(--ink)]"
            aria-label="Kapat"
          >
            <X size={16} />
          </button>
        </div>
        <div className="max-h-[calc(90vh-58px)] overflow-y-auto px-5 py-4">
          {children}
        </div>
      </div>
    </div>
  );
}

function Field({ label, required, children, hint }: { label: string; required?: boolean; children: React.ReactNode; hint?: string }) {
  return (
    <label className="block">
      <span className="mb-1.5 flex items-center gap-1 text-[12px] font-semibold text-[color:var(--ink-2)]">
        {label}{required && <span className="text-[color:var(--error)]">*</span>}
      </span>
      {children}
      {hint && <span className="mt-1 block text-[11px] text-[color:var(--ink-4)]">{hint}</span>}
    </label>
  );
}

const inputCls = 'block w-full rounded-[10px] border border-border-soft bg-white px-3 py-2 text-[13.5px] text-[color:var(--ink)] outline-none transition focus:border-primary focus:ring-2 focus:ring-primary/15';
const monoInputCls = `${inputCls} font-mono tabular-nums`;

/* ------------------------------------------------------------------ */
/* New / Edit Check modal                                             */
/* ------------------------------------------------------------------ */

type NewCheckProps = {
  partners: PartnerResponse[];
  defaultType: CheckType;
  onClose: () => void;
  onCreated: () => void;
};

function NewCheckModal({ partners, defaultType, onClose, onCreated }: NewCheckProps) {
  const [type, setType] = useState<CheckType>(defaultType);
  const [code, setCode] = useState('');
  const [partnerId, setPartnerId] = useState<string>('');
  const [drawer, setDrawer] = useState('');
  const [bank, setBank] = useState('TGBAT');
  const [branch, setBranch] = useState('');
  const [account, setAccount] = useState('');
  const [no, setNo] = useState('');
  const [issueDate, setIssueDate] = useState(new Date().toISOString().slice(0, 10));
  const [dueDate, setDueDate] = useState('');
  const [amount, setAmount] = useState('');
  const [note, setNote] = useState('');
  const [payee, setPayee] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  /** Partner seçilince drawer adını otomatik doldur (alinan için). */
  useEffect(() => {
    if (type === 'alinan' && partnerId) {
      const p = partners.find((x) => x.id === partnerId);
      if (p && !drawer) setDrawer(partnerLabel(p));
    }
  }, [partnerId, partners, type, drawer]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    if (!code.trim() || !drawer.trim() || !no.trim() || !dueDate || !amount) {
      setErr('Zorunlu alanları doldurun.');
      return;
    }
    setSaving(true);
    try {
      await createCheck({
        code: code.trim(),
        type,
        partner_id: partnerId || null,
        drawer: drawer.trim(),
        bank: bank.trim().toUpperCase(),
        branch: branch.trim() || null,
        account: account.trim() || null,
        no: no.trim(),
        issue_date: issueDate,
        due_date: dueDate,
        amount: Number(amount),
        note: note.trim() || null,
        payee: type === 'verilen' ? (payee.trim() || null) : null,
      });
      onCreated();
      onClose();
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { detail?: string; message?: string } } };
      setErr(ax.response?.data?.detail || ax.response?.data?.message || 'Çek oluşturulamadı.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal
      title="Yeni Çek Girişi"
      subtitle="Çek bilgilerini girin — kayıt sonrası durum 'portföyde' olarak başlar."
      onClose={onClose}
      width={620}
    >
      <form onSubmit={submit} className="space-y-3">
        <div className="grid grid-cols-2 gap-2 rounded-[10px] border border-border-soft bg-slate-50 p-1">
          {(['alinan', 'verilen'] as const).map((t) => {
            const active = type === t;
            return (
              <button
                key={t}
                type="button"
                onClick={() => setType(t)}
                className="rounded-[8px] px-3 py-2 text-[13px] font-medium transition"
                style={{
                  background: active ? '#fff' : 'transparent',
                  color: active ? 'var(--primary-strong)' : 'var(--ink-2)',
                  boxShadow: active ? '0 2px 6px rgba(8,31,72,0.06)' : 'none',
                  fontWeight: active ? 600 : 500,
                }}
              >
                {t === 'alinan' ? 'Alınan Çek' : 'Verilen Çek'}
              </button>
            );
          })}
        </div>

        <div className="grid grid-cols-2 gap-3">
          <Field label="Kayıt No" required hint="Tenant'ta benzersiz">
            <input className={monoInputCls} value={code} onChange={(e) => setCode(e.target.value)} placeholder="CK-1042" maxLength={32} />
          </Field>
          <Field label="Çek No" required>
            <input className={monoInputCls} value={no} onChange={(e) => setNo(e.target.value)} placeholder="0078451" maxLength={32} />
          </Field>
        </div>

        <Field label={type === 'alinan' ? 'Keşideci (Müşteri)' : 'Lehdar (Tedarikçi)'}>
          <select className={inputCls} value={partnerId} onChange={(e) => setPartnerId(e.target.value)}>
            <option value="">— Seçilmedi —</option>
            {partners.map((p) => (
              <option key={p.id} value={p.id}>{p.code} — {partnerLabel(p)}</option>
            ))}
          </select>
        </Field>

        <Field label={type === 'alinan' ? 'Keşideci adı' : 'İşletme banka hesabı / etiketi'} required>
          <input className={inputCls} value={drawer} onChange={(e) => setDrawer(e.target.value)} placeholder={type === 'alinan' ? 'Yıldız Tekstil A.Ş.' : 'İşletme — Akbank 0124'} maxLength={255} />
        </Field>

        {type === 'verilen' && (
          <Field label="Lehdar adı (snapshot)">
            <input className={inputCls} value={payee} onChange={(e) => setPayee(e.target.value)} placeholder="Asya Kimya A.Ş." maxLength={255} />
          </Field>
        )}

        <div className="grid grid-cols-3 gap-3">
          <Field label="Banka" required>
            <select className={inputCls} value={bank} onChange={(e) => setBank(e.target.value)}>
              {BANK_OPTIONS.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
            </select>
          </Field>
          <Field label="Şube">
            <input className={inputCls} value={branch} onChange={(e) => setBranch(e.target.value)} placeholder="Bakırköy / 0341" maxLength={128} />
          </Field>
          <Field label="Hesap No">
            <input className={monoInputCls} value={account} onChange={(e) => setAccount(e.target.value)} placeholder="6201458" maxLength={64} />
          </Field>
        </div>

        <div className="grid grid-cols-3 gap-3">
          <Field label="Düzenleme tarihi" required>
            <input type="date" className={inputCls} value={issueDate} onChange={(e) => setIssueDate(e.target.value)} />
          </Field>
          <Field label="Vade tarihi" required>
            <input type="date" className={inputCls} value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </Field>
          <Field label="Tutar (₺)" required>
            <input type="number" step="0.01" min="0" className={monoInputCls} value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="0,00" />
          </Field>
        </div>

        <Field label="Not (opsiyonel)">
          <textarea className={inputCls} rows={2} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />
        </Field>

        {err && <div className="rounded-[10px] bg-red-50 px-3 py-2 text-[12.5px] text-red-800 ring-1 ring-red-200">{err}</div>}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-[10px] border border-border bg-white px-4 py-2 text-[13px] font-medium text-[color:var(--ink-2)] hover:bg-slate-50">İptal</button>
          <button type="submit" disabled={saving} className="rounded-[10px] bg-gradient-to-r from-primary to-[#0a3f8e] px-4 py-2 text-[13px] font-semibold text-white shadow-[0_10px_22px_rgba(0,102,204,0.30)] hover:-translate-y-px disabled:opacity-60">
            {saving ? 'Kaydediliyor…' : 'Çek Oluştur'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Status transition modals                                           */
/* ------------------------------------------------------------------ */

type TransitionKind = 'ibraz' | 'tahsil' | 'karsiliksiz' | 'ciro';

function TransitionModal({
  kind, check, onClose, onDone,
}: { kind: TransitionKind; check: CheckRow; onClose: () => void; onDone: () => void }) {
  const today = new Date().toISOString().slice(0, 10);
  const [depositBank, setDepositBank] = useState('AKBKT');
  const [depositDate, setDepositDate] = useState(today);
  const [collectedDate, setCollectedDate] = useState(today);
  const [protested, setProtested] = useState(false);
  const [partialPaid, setPartialPaid] = useState('0');
  const [bounceNote, setBounceNote] = useState('');
  const [endorsedTo, setEndorsedTo] = useState('');
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState('');

  const meta = (() => {
    switch (kind) {
      case 'ibraz':       return { title: 'Bankaya İbraz', subtitle: 'Çek bankaya teslim edildi olarak işaretlenir.' };
      case 'tahsil':      return { title: 'Tahsil Edildi', subtitle: 'Çek tutarı tahsil edildi.' };
      case 'karsiliksiz': return { title: 'Karşılıksız İşaretle', subtitle: 'Çek karşılıksız çıktı; gerekirse kısmi tahsilat veya protesto girin.' };
      case 'ciro':        return { title: 'Ciro Et', subtitle: 'Alınan çek başka tarafa devrediliyor.' };
    }
  })();

  async function submit(e: FormEvent) {
    e.preventDefault();
    setErr('');
    setSaving(true);
    try {
      if (kind === 'ibraz') await depositCheck(check.id, { deposit_bank: depositBank, deposit_date: depositDate });
      else if (kind === 'tahsil') await collectCheck(check.id, { collected_date: collectedDate });
      else if (kind === 'karsiliksiz') await bounceCheck(check.id, { protested, partial_paid: Number(partialPaid) || 0, note: bounceNote || undefined });
      else if (kind === 'ciro') await endorseCheck(check.id, { endorsed_to: endorsedTo.trim() });
      onDone();
      onClose();
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { detail?: string; message?: string } } };
      setErr(ax.response?.data?.detail || ax.response?.data?.message || 'İşlem başarısız.');
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal title={meta.title} subtitle={meta.subtitle} onClose={onClose} width={480}>
      <div className="mb-4 rounded-[10px] bg-slate-50 px-3 py-2 text-[12px] text-[color:var(--ink-2)] ring-1 ring-border-soft">
        <div className="flex items-center justify-between">
          <span className="font-mono">{check.code} · {check.no}</span>
          <span className="font-mono font-semibold">{fmtMoney(check.amount)}</span>
        </div>
        <div className="mt-1 text-[11.5px] text-[color:var(--ink-3)]">{check.drawer} · Vade {fmtDate(check.due_date)}</div>
      </div>
      <form onSubmit={submit} className="space-y-3">
        {kind === 'ibraz' && (
          <>
            <Field label="İbraz edilen banka" required>
              <select className={inputCls} value={depositBank} onChange={(e) => setDepositBank(e.target.value)}>
                {BANK_OPTIONS.map((b) => <option key={b.code} value={b.code}>{b.name}</option>)}
              </select>
            </Field>
            <Field label="İbraz tarihi" required>
              <input type="date" className={inputCls} value={depositDate} onChange={(e) => setDepositDate(e.target.value)} />
            </Field>
          </>
        )}
        {kind === 'tahsil' && (
          <Field label="Tahsilat tarihi" required>
            <input type="date" className={inputCls} value={collectedDate} onChange={(e) => setCollectedDate(e.target.value)} />
          </Field>
        )}
        {kind === 'karsiliksiz' && (
          <>
            <Field label="Kısmi tahsilat (₺)" hint="Müşteri kısmi ödeme yaptıysa girin, yoksa 0">
              <input type="number" step="0.01" min="0" max={Number(check.amount)} className={monoInputCls} value={partialPaid} onChange={(e) => setPartialPaid(e.target.value)} />
            </Field>
            <label className="flex items-start gap-2.5 rounded-[10px] bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 ring-1 ring-amber-200">
              <input type="checkbox" className="mt-0.5 h-4 w-4 accent-amber-600" checked={protested} onChange={(e) => setProtested(e.target.checked)} />
              <span><strong>Protesto edildi</strong> — noter veya icra dairesi süreci başlatıldı</span>
            </label>
            <Field label="Açıklama">
              <textarea className={inputCls} rows={2} value={bounceNote} onChange={(e) => setBounceNote(e.target.value)} placeholder="Müşteri ile görüşüldü…" />
            </Field>
          </>
        )}
        {kind === 'ciro' && (
          <Field label="Ciro edilen kişi/firma" required hint="Çekin devredildiği taraf">
            <input className={inputCls} value={endorsedTo} onChange={(e) => setEndorsedTo(e.target.value)} placeholder="Berk Ambalaj Ltd." />
          </Field>
        )}

        {err && <div className="rounded-[10px] bg-red-50 px-3 py-2 text-[12.5px] text-red-800 ring-1 ring-red-200">{err}</div>}

        <div className="flex justify-end gap-2 pt-2">
          <button type="button" onClick={onClose} className="rounded-[10px] border border-border bg-white px-4 py-2 text-[13px] font-medium text-[color:var(--ink-2)] hover:bg-slate-50">İptal</button>
          <button type="submit" disabled={saving} className="rounded-[10px] bg-gradient-to-r from-primary to-[#0a3f8e] px-4 py-2 text-[13px] font-semibold text-white shadow-[0_10px_22px_rgba(0,102,204,0.30)] hover:-translate-y-px disabled:opacity-60">
            {saving ? 'İşleniyor…' : 'Onayla'}
          </button>
        </div>
      </form>
    </Modal>
  );
}

/* ------------------------------------------------------------------ */
/* Detail drawer (right slide)                                        */
/* ------------------------------------------------------------------ */

function DetailDrawer({ check, partners, onClose, onAction }: {
  check: CheckRow;
  partners: PartnerResponse[];
  onClose: () => void;
  onAction: (kind: TransitionKind) => void;
}) {
  const bank = BANK_OPTIONS.find((b) => b.code === check.bank);
  const days = daysFromToday(check.due_date);
  const partner = partners.find((p) => p.id === check.partner_id) ?? null;
  const status = STATUS_META[check.status];

  const pipelineSteps =
    check.status === 'karsiliksiz' ? ['portfoy', 'ibrazda', 'karsiliksiz'] :
    check.status === 'ciro'        ? ['portfoy', 'ciro'] :
                                     ['portfoy', 'ibrazda', 'tahsil'];
  const stepLabel: Record<string, string> = { portfoy: 'Portföy', ibrazda: 'İbraz', tahsil: 'Tahsil', karsiliksiz: 'Karşılıksız', ciro: 'Ciro' };
  const ci = pipelineSteps.indexOf(check.status);

  if (typeof document === 'undefined') return null;
  return createPortal(
    <div className="fixed inset-0 z-[9999] flex" role="dialog" aria-labelledby="drawer-title">
      <div className="flex-1 bg-black/35 backdrop-blur-sm" onClick={onClose} aria-hidden />
      <div className="flex h-screen w-full max-w-[min(640px,95vw)] flex-col overflow-y-auto bg-white shadow-[0_24px_60px_rgba(8,31,72,0.14)]">
        <div className="flex items-start justify-between gap-4 border-b border-border-soft px-5 py-4">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">
              {check.code} · {check.type === 'alinan' ? 'Alınan' : 'Verilen'} çek
            </div>
            <h2 id="drawer-title" className="mt-1 truncate text-[16px] font-semibold text-[color:var(--ink)]">{check.drawer}</h2>
          </div>
          <div className="flex items-center gap-2">
            <span
              className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold"
              style={{ background: status.bg, color: status.fg }}
            >
              <span className="h-1.5 w-1.5 rounded-full" style={{ background: status.dot }} />
              {status.label}
            </span>
            <button onClick={onClose} className="grid h-8 w-8 place-items-center rounded-lg text-[color:var(--ink-3)] hover:bg-slate-100" aria-label="Kapat">
              <X size={16} />
            </button>
          </div>
        </div>

        {/* Amount hero */}
        <div className="border-b border-border-soft px-5 py-5" style={{ background: 'linear-gradient(180deg, rgba(232,244,255,0.5), transparent)' }}>
          <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">Çek tutarı</div>
          <div
            className="mt-1 font-mono text-[32px] font-bold tracking-tight"
            style={{ color: check.status === 'karsiliksiz' ? 'var(--error)' : 'var(--ink)' }}
          >
            {fmtMoney(check.amount)}
          </div>
          {Number(check.partial_paid) > 0 && (
            <div className="mt-1.5 text-[12px] font-semibold text-[color:var(--success)]">
              Kısmi tahsilat: {fmtMoney(check.partial_paid)} — Kalan: {fmtMoney(Number(check.amount) - Number(check.partial_paid))}
            </div>
          )}
        </div>

        {/* Key details */}
        <div className="border-b border-border-soft px-5 py-4">
          <div className="grid grid-cols-2 gap-4">
            <KV label="Düzenleme tarihi" mono value={fmtDate(check.issue_date)} />
            <KV
              label="Vade tarihi"
              mono
              value={fmtDate(check.due_date)}
              tone={check.status === 'tahsil' || check.status === 'ciro' ? null : days < 0 ? 'bad' : days <= 3 ? 'warn' : null}
              sub={
                check.status === 'tahsil' || check.status === 'ciro' ? null :
                days === 0 ? 'Bugün' :
                days > 0 ? `${days} gün kaldı` : `${Math.abs(days)} gün geçti`
              }
            />
            <KV label="Banka" value={bank?.name || check.bank} />
            <KV label="Şube" value={check.branch || '—'} />
            <KV label="Hesap" mono value={check.account || '—'} />
            <KV label="Çek No" mono value={check.no} />
            {partner && <KV label="Cari" value={`${partner.code} — ${partnerLabel(partner)}`} />}
            {check.type === 'verilen' && check.payee && <KV label="Lehdar" value={check.payee} />}
          </div>
        </div>

        {/* Pipeline */}
        <div className="border-b border-border-soft px-5 py-4">
          <div className="mb-3 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">Süreç</div>
          <div className="flex items-center">
            {pipelineSteps.map((s, i) => {
              const done = i <= ci;
              const isBad = s === 'karsiliksiz';
              const color = !done ? 'rgba(15,45,98,.18)' : isBad ? '#ef4444' : s === 'tahsil' ? '#16a34a' : '#0066cc';
              return (
                <span key={s} className="flex items-center" style={{ flex: i < pipelineSteps.length - 1 ? 1 : '0 0 auto' }}>
                  <div className="flex flex-col items-center gap-1.5">
                    <div
                      className="grid h-[26px] w-[26px] place-items-center rounded-full"
                      style={{ background: done ? color : '#fff', border: `2px solid ${done ? color : 'rgba(15,45,98,.18)'}`, color: '#fff' }}
                    >
                      {done ? (isBad ? <AlertTriangle size={12} strokeWidth={2.4} /> : <Check size={12} strokeWidth={2.4} />) : <span className="h-1.5 w-1.5 rounded-full bg-[color:var(--border)]" />}
                    </div>
                    <span className="text-[11.5px]" style={{ color: done ? 'var(--ink)' : 'var(--ink-4)', fontWeight: i === ci ? 700 : 500 }}>{stepLabel[s]}</span>
                  </div>
                  {i < pipelineSteps.length - 1 && (
                    <div
                      className="mx-1.5 mb-5 h-0.5 flex-1"
                      style={{
                        background: i < ci ? (pipelineSteps[i + 1] === 'karsiliksiz' ? '#ef4444' : '#0066cc') : 'var(--border-soft)',
                      }}
                    />
                  )}
                </span>
              );
            })}
          </div>
        </div>

        {/* Next actions */}
        <div className="border-b border-border-soft px-5 py-4">
          <div className="mb-2.5 text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">Sıradaki adım</div>
          {check.status === 'portfoy' && (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => onAction('ibraz')} className="inline-flex items-center gap-2 rounded-[10px] bg-gradient-to-r from-primary to-[#0a3f8e] px-3 py-2 text-[13px] font-semibold text-white shadow-[0_8px_18px_rgba(0,102,204,0.30)]">
                <Banknote size={13} /> Bankaya İbraz
              </button>
              {check.type === 'alinan' && (
                <button onClick={() => onAction('ciro')} className="inline-flex items-center gap-2 rounded-[10px] border border-border bg-white px-3 py-2 text-[13px] font-medium text-[color:var(--ink-2)] hover:bg-slate-50">
                  <Shuffle size={13} /> Ciro Et
                </button>
              )}
              <button onClick={() => onAction('karsiliksiz')} className="inline-flex items-center gap-2 rounded-[10px] border border-red-200 bg-white px-3 py-2 text-[13px] font-medium text-[color:var(--error)] hover:bg-red-50">
                <AlertTriangle size={13} /> Karşılıksız
              </button>
            </div>
          )}
          {check.status === 'ibrazda' && (
            <div className="flex flex-wrap gap-2">
              <button onClick={() => onAction('tahsil')} className="inline-flex items-center gap-2 rounded-[10px] bg-emerald-600 px-3 py-2 text-[13px] font-semibold text-white hover:bg-emerald-700">
                <Check size={13} /> Tahsil Edildi
              </button>
              <button onClick={() => onAction('karsiliksiz')} className="inline-flex items-center gap-2 rounded-[10px] border border-red-200 bg-white px-3 py-2 text-[13px] font-medium text-[color:var(--error)] hover:bg-red-50">
                <AlertTriangle size={13} /> Karşılıksız Çıktı
              </button>
            </div>
          )}
          {check.status === 'tahsil' && (
            <div className="flex items-center gap-2.5 rounded-[10px] bg-emerald-50 px-3 py-2.5 text-[12.5px] text-emerald-900 ring-1 ring-emerald-200">
              <Check size={14} /> Çek tahsil edildi · {fmtDate(check.collected_date)}
            </div>
          )}
          {check.status === 'karsiliksiz' && (
            <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-900 ring-1 ring-red-200">
              <div className="flex items-start gap-2">
                <AlertTriangle size={14} className="mt-0.5" />
                <div>
                  <div className="font-semibold">Karşılıksız çıktı{check.protested ? ' · Protesto edildi' : ''}</div>
                  {Number(check.partial_paid) > 0 && (
                    <div className="mt-1">Kısmi: {fmtMoney(check.partial_paid)} · Kalan: {fmtMoney(Number(check.amount) - Number(check.partial_paid))}</div>
                  )}
                </div>
              </div>
            </div>
          )}
          {check.status === 'ciro' && (
            <div className="rounded-[10px] bg-slate-50 px-3 py-2.5 text-[12.5px] text-[color:var(--ink-2)]">
              <strong>{check.endorsed_to}</strong> lehine ciro edildi.
            </div>
          )}
        </div>

        {check.note && (
          <div className="px-5 py-4">
            <div className="rounded-[10px] bg-amber-50 px-3 py-2.5 text-[12.5px] text-amber-900 ring-1 ring-amber-200">
              <div className="mb-1 text-[10px] font-bold uppercase tracking-wider">Not</div>
              {check.note}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}

function KV({ label, value, mono, tone, sub }: {
  label: string;
  value: string | null;
  mono?: boolean;
  tone?: 'bad' | 'warn' | null;
  sub?: string | null;
}) {
  const color = tone === 'bad' ? 'var(--error)' : tone === 'warn' ? 'var(--warning)' : 'var(--ink)';
  return (
    <div className="min-w-0">
      <div className="text-[11px] font-semibold uppercase tracking-wider text-[color:var(--ink-3)]">{label}</div>
      <div
        className={`mt-0.5 text-[13.5px] ${mono ? 'font-mono tabular-nums' : ''}`}
        style={{ color }}
      >
        {value || '—'}
      </div>
      {sub && <div className="mt-0.5 text-[11px]" style={{ color }}>{sub}</div>}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Main list page                                                     */
/* ------------------------------------------------------------------ */

type RouteTab = 'alinan' | 'verilen' | 'tum';
type ChipKey = 'hepsi' | CheckStatus;

function CekListePageInner() {
  const searchParams = useSearchParams();
  const initialStatus = searchParams.get('status') as CheckStatus | null;

  const [route, setRoute] = useState<RouteTab>('alinan');
  const [chip, setChip] = useState<ChipKey>(initialStatus && ['portfoy', 'ibrazda', 'tahsil', 'karsiliksiz', 'ciro'].includes(initialStatus) ? (initialStatus as ChipKey) : 'hepsi');
  const [query, setQuery] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showNew, setShowNew] = useState(false);
  const [transition, setTransition] = useState<{ kind: TransitionKind; check: CheckRow } | null>(null);

  const [checks, setChecks] = useState<CheckRow[]>([]);
  const [partners, setPartners] = useState<PartnerResponse[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const [c, p] = await Promise.all([listChecks(), getPartners().catch(() => [])]);
      setChecks(c);
      setPartners(p);
    } catch (e: unknown) {
      const ax = e as { response?: { data?: { detail?: string; message?: string } } };
      setErr(ax.response?.data?.detail || ax.response?.data?.message || 'Çekler yüklenemedi.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  /* Filter + sort */
  const visible = useMemo(() => {
    let list = checks;
    if (route === 'alinan')  list = list.filter((c) => c.type === 'alinan');
    if (route === 'verilen') list = list.filter((c) => c.type === 'verilen');
    if (chip !== 'hepsi')    list = list.filter((c) => c.status === chip);
    if (query.trim()) {
      const q = query.toLowerCase();
      list = list.filter((c) =>
        c.drawer.toLowerCase().includes(q) ||
        c.no.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q),
      );
    }
    return [...list].sort((a, b) => (a.due_date < b.due_date ? -1 : a.due_date > b.due_date ? 1 : 0));
  }, [checks, route, chip, query]);

  /* KPI totals */
  const totals = useMemo(() => {
    const src = checks.filter((c) => (route === 'tum' ? true : c.type === route));
    const sum = (s: CheckStatus) => src.filter((c) => c.status === s).reduce((a, c) => a + Number(c.amount), 0);
    const cnt = (s: CheckStatus) => src.filter((c) => c.status === s).length;
    return {
      portfoy: sum('portfoy'), portfoyCount: cnt('portfoy'),
      ibrazda: sum('ibrazda'), ibrazCount: cnt('ibrazda'),
      tahsil: sum('tahsil'),   tahsilCount: cnt('tahsil'),
      karsiliksiz: sum('karsiliksiz'), karsiliksizCount: cnt('karsiliksiz'),
    };
  }, [checks, route]);

  const selected = selectedId ? checks.find((c) => c.id === selectedId) : null;

  const tabCounts = useMemo(() => ({
    alinan:  checks.filter((c) => c.type === 'alinan').length,
    verilen: checks.filter((c) => c.type === 'verilen').length,
    tum:     checks.length,
  }), [checks]);

  return (
    <div className="page-enter flex flex-col gap-3.5 px-4 py-4 pb-7 sm:px-6 lg:px-8">
      {/* Page banner */}
      <div className="page-banner relative overflow-hidden rounded-[18px] px-6 py-5 text-white sm:px-7 sm:py-6">
        <div className="relative z-[1] flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/65">Finans Yönetimi</div>
            <h1 className="mt-1.5 text-[28px] font-semibold leading-tight tracking-tight text-white">Çek yönetimi</h1>
            <p className="mt-2 max-w-2xl text-[13.5px] leading-[1.55] text-white/80">
              Müşteri ve kendi çeklerinizi tek ekrandan yönetin: çek girişi, bankaya ibraz, tahsilat, karşılıksız ve ciro süreçlerini takip edin.
            </p>
            <div className="mt-3 flex flex-wrap gap-4 text-white/80">
              <Stat label="Aktif portföy"      value={fmtMoney(totals.portfoy)} />
              <Stat label="Bankada bekleyen"   value={fmtMoney(totals.ibrazda)} />
              <Stat label="Karşılıksız"        value={fmtMoney(totals.karsiliksiz)} />
            </div>
          </div>
          <div className="flex shrink-0 gap-2">
            <Link
              href="/dashboard"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/20 bg-white/10 px-3 text-[13px] font-medium text-white backdrop-blur transition hover:bg-white/16"
            >
              <ArrowLeft size={14} /> Dashboard
            </Link>
            <button
              type="button"
              onClick={() => undefined}
              disabled
              title="Toplu içe aktarım yakında"
              className="inline-flex h-10 items-center gap-2 rounded-[11px] border border-white/20 bg-white/10 px-3 text-[13px] font-medium text-white backdrop-blur transition disabled:opacity-50"
            >
              <Upload size={14} /> Toplu İçe Aktar
            </button>
            <button
              type="button"
              onClick={() => setShowNew(true)}
              className="inline-flex h-10 items-center gap-2 rounded-[11px] bg-white px-4 text-[13px] font-semibold text-[color:var(--primary-strong)] transition hover:-translate-y-px hover:shadow-[0_12px_28px_rgba(0,0,0,0.20)]"
            >
              <Plus size={14} /> Yeni Çek Girişi
            </button>
          </div>
        </div>
      </div>

      {/* Type tabs */}
      <div className="flex flex-wrap gap-1.5">
        {([
          { id: 'alinan',  label: 'Alınan Çekler',  Icon: Inbox,  count: tabCounts.alinan },
          { id: 'verilen', label: 'Verilen Çekler', Icon: Upload, count: tabCounts.verilen },
          { id: 'tum',     label: 'Tüm Çekler',     Icon: List,   count: tabCounts.tum },
        ] as const).map((t) => {
          const active = route === t.id;
          const Ico = t.Icon;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setRoute(t.id)}
              className="inline-flex items-center gap-2 rounded-[10px] border px-3.5 py-2 text-[13px] transition"
              style={{
                borderColor: active ? 'var(--primary)' : 'var(--border)',
                background: active ? 'var(--primary-soft)' : '#fff',
                color: active ? 'var(--primary-strong)' : 'var(--ink-2)',
                fontWeight: active ? 600 : 500,
              }}
            >
              <Ico size={14} />
              {t.label}
              <span className="font-mono text-[11px] opacity-70">{t.count}</span>
            </button>
          );
        })}
      </div>

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {([
          { key: 'portfoy',     label: 'Portföyde',     value: totals.portfoy,     count: totals.portfoyCount,     stripe: 'linear-gradient(180deg,#60a5fa,#1d4ed8)', tone: '#1d4ed8' },
          { key: 'ibrazda',     label: 'Bankada',       value: totals.ibrazda,     count: totals.ibrazCount,       stripe: 'linear-gradient(180deg,#fbbf24,#d97706)', tone: '#a16207' },
          { key: 'tahsil',      label: 'Tahsil Edildi', value: totals.tahsil,      count: totals.tahsilCount,      stripe: 'linear-gradient(180deg,#34d399,#16a34a)', tone: '#15803d' },
          { key: 'karsiliksiz', label: 'Karşılıksız',   value: totals.karsiliksiz, count: totals.karsiliksizCount, stripe: 'linear-gradient(180deg,#fca5a5,#dc2626)', tone: '#b91c1c' },
        ] as const).map((k) => {
          const active = chip === k.key;
          return (
            <button
              key={k.key}
              type="button"
              onClick={() => setChip(active ? 'hepsi' : k.key)}
              className="surface-panel relative overflow-hidden rounded-[14px] px-4 py-3.5 pl-5 text-left transition hover:-translate-y-0.5 hover:shadow-[0_24px_55px_rgba(8,31,72,0.10)]"
              style={{ outline: active ? `2px solid ${k.tone}` : 'none', outlineOffset: '-2px' }}
            >
              <span aria-hidden className="absolute inset-y-0 left-0 w-1" style={{ background: k.stripe }} />
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-[color:var(--ink-3)]">{k.label}</div>
              <div className="mt-1.5 font-mono text-[22px] font-semibold tabular-nums" style={{ color: k.tone }}>{fmtMoney(k.value)}</div>
              <div className="mt-1 text-[11.5px] text-[color:var(--ink-3)]">{k.count} çek</div>
            </button>
          );
        })}
      </div>

      {/* Toolbar */}
      <div className="surface-panel flex flex-wrap items-center gap-3 rounded-[14px] px-4 py-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-[color:var(--ink-3)]" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Keşideci, çek no, kayıt no ara…"
            className={`${inputCls} pl-9`}
          />
        </div>
        <div className="flex flex-wrap gap-1.5">
          {([
            { id: 'hepsi',       label: 'Hepsi' },
            { id: 'portfoy',     label: 'Portföyde' },
            { id: 'ibrazda',     label: 'Bankada' },
            { id: 'tahsil',      label: 'Tahsil' },
            { id: 'karsiliksiz', label: 'Karşılıksız' },
            { id: 'ciro',        label: 'Ciro' },
          ] as const).map((c) => {
            const active = chip === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setChip(c.id)}
                className="rounded-full border px-3 py-1.5 text-[12px] transition"
                style={{
                  borderColor: active ? 'var(--primary)' : 'var(--border)',
                  background: active ? 'var(--primary-soft)' : '#fff',
                  color: active ? 'var(--primary-strong)' : 'var(--ink-2)',
                  fontWeight: active ? 600 : 500,
                }}
              >
                {c.label}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 text-[12.5px] text-[color:var(--ink-2)] hover:bg-slate-50"
        >
          <RefreshCw size={13} className={loading ? 'animate-spin' : ''} /> Yenile
        </button>
        <button type="button" disabled title="Excel dışa aktarım yakında" className="inline-flex h-9 items-center gap-1.5 rounded-[10px] border border-border bg-white px-3 text-[12.5px] text-[color:var(--ink-2)] opacity-60">
          <Download size={13} /> Excel
        </button>
      </div>

      {err && <div className="rounded-[10px] bg-red-50 px-3 py-2.5 text-[12.5px] text-red-800 ring-1 ring-red-200">{err}</div>}

      {/* Table */}
      <div className="surface-panel overflow-hidden rounded-[14px]">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[860px] text-left text-[13px]">
            <thead className="border-b border-border-soft bg-white/60 text-[11px] font-semibold uppercase tracking-[0.08em] text-[color:var(--ink-3)]">
              <tr>
                <th className="px-4 py-3 font-semibold">Kayıt No</th>
                <th className="px-4 py-3 font-semibold">Keşideci / Lehdar</th>
                <th className="px-4 py-3 font-semibold">Banka</th>
                <th className="px-4 py-3 font-semibold">Çek No</th>
                <th className="px-4 py-3 font-semibold">Vade</th>
                <th className="px-4 py-3 text-right font-semibold">Tutar</th>
                <th className="px-4 py-3 font-semibold">Durum</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-4)]">Yükleniyor…</td></tr>
              ) : visible.length === 0 ? (
                <tr><td colSpan={7} className="px-4 py-10 text-center text-[12px] text-[color:var(--ink-4)]">Kayıt bulunamadı.</td></tr>
              ) : (
                visible.map((c) => {
                  const status = STATUS_META[c.status];
                  const bank = BANK_OPTIONS.find((b) => b.code === c.bank);
                  const days = daysFromToday(c.due_date);
                  const isOpen = c.status !== 'tahsil' && c.status !== 'ciro';
                  const dueTone = !isOpen ? null : days < 0 ? 'bad' : days <= 3 ? 'warn' : null;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => setSelectedId(c.id)}
                      className="row-hover cursor-pointer border-b border-border-soft transition-colors"
                      style={{ background: selectedId === c.id ? 'var(--primary-soft)' : undefined }}
                    >
                      <td className="px-4 py-2.5 font-mono text-[12px] text-[color:var(--ink-3)]">{c.code}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-medium text-[color:var(--ink)]">{c.drawer}</div>
                        <div className="text-[11.5px] text-[color:var(--ink-3)]">
                          {c.type === 'alinan' ? 'Müşteri çeki' : `Lehdar: ${c.payee || '—'}`}
                        </div>
                      </td>
                      <td className="px-4 py-2.5">
                        <div className="text-[13px] text-[color:var(--ink)]">{bank?.name || c.bank}</div>
                        <div className="text-[11px] text-[color:var(--ink-3)]">{c.branch || '—'}</div>
                      </td>
                      <td className="px-4 py-2.5 font-mono tabular-nums text-[12.5px]">{c.no}</td>
                      <td className="px-4 py-2.5">
                        <div className="font-mono text-[12.5px] tabular-nums">{fmtDate(c.due_date)}</div>
                        {isOpen && (
                          <div
                            className="text-[11px]"
                            style={{ color: dueTone === 'bad' ? 'var(--error)' : dueTone === 'warn' ? 'var(--warning)' : 'var(--ink-3)' }}
                          >
                            {days === 0 ? 'Bugün' : days > 0 ? `${days} gün kaldı` : `${Math.abs(days)} gün geçti`}
                          </div>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <span
                          className="font-mono text-[14.5px] font-semibold tabular-nums"
                          style={{ color: c.status === 'karsiliksiz' ? 'var(--error)' : 'var(--ink)' }}
                        >
                          {fmtMoney(c.amount)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5">
                        <span
                          className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-[11px] font-semibold"
                          style={{ background: status.bg, color: status.fg }}
                        >
                          <span className="h-1.5 w-1.5 rounded-full" style={{ background: status.dot }} />
                          {status.label}
                        </span>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <DetailDrawer
          check={selected}
          partners={partners}
          onClose={() => setSelectedId(null)}
          onAction={(kind) => setTransition({ kind, check: selected })}
        />
      )}

      {showNew && (
        <NewCheckModal
          partners={partners}
          defaultType={route === 'verilen' ? 'verilen' : 'alinan'}
          onClose={() => setShowNew(false)}
          onCreated={() => void load()}
        />
      )}

      {transition && (
        <TransitionModal
          kind={transition.kind}
          check={transition.check}
          onClose={() => setTransition(null)}
          onDone={() => { setSelectedId(null); void load(); }}
        />
      )}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <div className="text-[10.5px] font-semibold uppercase tracking-wider text-white/55">{label}</div>
      <div className="mt-0.5 font-mono text-[15px] font-semibold tabular-nums text-white">{value}</div>
    </div>
  );
}

export default function CekListePage() {
  // Lint: patchCheck export'unu burada kullanmasak da future-proof tutuyoruz
  void patchCheck;
  return (
    <Suspense fallback={<div className="p-6 text-[color:var(--ink-3)]">Yükleniyor…</div>}>
      <CekListePageInner />
    </Suspense>
  );
}
