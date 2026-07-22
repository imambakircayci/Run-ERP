'use client';

/**
 * RUN ERP — e-Fatura Takibi (satış faturalarının e-Belge yaşam döngüsü izleme ekranı)
 *
 * Satış Faturası listesiyle aynı görünüm dilinde; ama e-Fatura/e-Arşiv gönderim
 * durumuna odaklanır. Bu ekran ŞU AN salt-izlemedir: veriyi mevcut
 * `sales_invoice_headers.e_invoice_*` alanlarından okur (listSalesInvoices).
 * Gerçek gönderim aksiyonu (NES/GİB) sonraki fazda fatura ekranından bağlanacaktır.
 */

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, Loader2, RefreshCw, Search, Send } from 'lucide-react';

import { getPartners } from '@/features/partners/services/partnerApi';
import { formatTrAmount } from '@/features/partners/cariMoney';
import { listSalesInvoices, type SalesInvoiceListItem } from '@/features/sales/services/salesApi';
import { StatusPill } from '@/features/sales/components/workspace/StatusPill';
import type { PartnerResponse } from '@/types';
import { getAxiosErrorMessage } from '@/utils/apiError';
import { cn } from '@/utils/cn';

type StatusTone = 'default' | 'info' | 'success' | 'warning' | 'danger';

/** e-Belge yaşam döngüsü aşaması — satış faturasının e_invoice_* alanlarından türetilir. */
type EStage = 'sendable' | 'draft' | 'sent' | 'accepted' | 'rejected' | 'error' | 'none';

type StageTab = 'all' | 'sendable' | 'draft' | 'sent' | 'answered' | 'error';

const STAGE_META: Record<EStage, { label: string; tone: StatusTone }> = {
  sendable: { label: 'Gönderilecek', tone: 'warning' },
  draft: { label: 'Taslak (e-Belge)', tone: 'info' },
  sent: { label: 'Gönderildi', tone: 'success' },
  accepted: { label: 'Kabul', tone: 'success' },
  rejected: { label: 'Red', tone: 'danger' },
  error: { label: 'Hata', tone: 'danger' },
  none: { label: 'Faturalanmadı', tone: 'default' },
};

function isCredit(r: SalesInvoiceListItem): boolean {
  return (r.invoice_kind ?? '').toUpperCase().startsWith('CREDIT');
}

/** e_invoice_status + fatura status'tan tek aşama türet. */
function eStage(r: SalesInvoiceListItem): EStage {
  const est = (r.e_invoice_status ?? '').toUpperCase();
  if (est === 'ACCEPTED') return 'accepted';
  if (est === 'REJECTED') return 'rejected';
  if (est === 'ERROR') return 'error';
  if (est === 'SENT') return 'sent';
  if (est === 'DRAFT') return 'draft';
  // Henüz e-Belge'ye girmemiş: POSTED ise gönderilmeye hazır.
  if ((r.status ?? '').toUpperCase() === 'POSTED') return 'sendable';
  return 'none';
}

/** e_invoice_type → görünen etiket (e-Fatura / e-Arşiv). */
function eTypeLabel(r: SalesInvoiceListItem): string {
  const t = (r.e_invoice_type ?? '').toUpperCase();
  if (!t) return '—';
  if (t.startsWith('EARSIV') || t.startsWith('EARŞIV') || t.includes('ARSIV')) return 'e-Arşiv';
  return 'e-Fatura';
}

function money(value: string | number | null | undefined): string {
  if (value == null || value === '') return '₺ —';
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) return '₺ —';
  return `₺ ${formatTrAmount(n.toFixed(2))}`;
}

function fmtDate(value?: string | null): string {
  if (!value) return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleDateString('tr-TR', { day: '2-digit', month: '2-digit', year: 'numeric' });
}

function fmtDateTime(value?: string | null): string {
  if (!value) return '—';
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return '—';
  return dt.toLocaleString('tr-TR', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
}

function partnerLabel(p: PartnerResponse | undefined, partnerId: string): string {
  if (!p) return partnerId ? 'Bilinmeyen cari' : '—';
  if (p.search_name?.trim()) return p.search_name.trim();
  if (p.legal_name?.trim()) return p.legal_name.trim();
  const person = [p.first_name, p.last_name].filter(Boolean).join(' ').trim();
  if (person) return person;
  return p.code;
}

const KPI_CHIP_TONE: Record<StatusTone, string> = {
  default: 'bg-slate-100 text-text-body',
  info: 'bg-primary-soft text-primary',
  success: 'bg-emerald-50 text-emerald-700',
  warning: 'bg-amber-50 text-amber-700',
  danger: 'bg-rose-50 text-rose-700',
};

function KpiCard({
  label,
  value,
  sub,
  chips,
  accent,
}: {
  label: string;
  value: string;
  sub?: string;
  chips?: { label: string; tone: StatusTone }[];
  accent?: 'danger';
}) {
  return (
    <div className="relative overflow-hidden rounded-[14px] border border-border bg-white px-[18px] pb-4 pt-[18px] shadow-sm">
      <span
        aria-hidden
        className="absolute inset-y-0 left-0 w-[3px]"
        style={{
          background:
            accent === 'danger'
              ? 'linear-gradient(180deg,#fca5a5,var(--error))'
              : 'linear-gradient(180deg,var(--primary-glow),var(--primary))',
        }}
      />
      <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.07em] text-text-muted">{label}</div>
      <div className={cn('font-mono text-[22px] font-semibold tracking-[-0.01em]', accent === 'danger' ? 'text-error' : 'text-text-heading')}>
        {value}
      </div>
      {sub ? <div className="mt-1 text-[11.5px] text-text-muted">{sub}</div> : null}
      {chips && chips.length > 0 ? (
        <div className="mt-2.5 flex flex-wrap gap-1.5">
          {chips.map((c, i) => (
            <span key={i} className={cn('rounded-full px-2 py-0.5 text-[10.5px] font-semibold', KPI_CHIP_TONE[c.tone])}>
              {c.label}
            </span>
          ))}
        </div>
      ) : null}
    </div>
  );
}

const TH = 'px-3.5 py-2.5 text-left text-[10px] font-bold uppercase tracking-[0.08em] text-text-muted border-b border-border-soft whitespace-nowrap';
const TD = 'px-3.5 py-3 align-top';

export function SalesEInvoiceTrackingScreen() {
  const [rows, setRows] = useState<SalesInvoiceListItem[]>([]);
  const [partnerMap, setPartnerMap] = useState<Map<string, PartnerResponse>>(new Map());
  const [tab, setTab] = useState<StageTab>('all');
  const [query, setQuery] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    Promise.all([listSalesInvoices(), getPartners()])
      .then(([list, partners]) => {
        if (cancelled) return;
        setRows(list);
        setPartnerMap(new Map(partners.map((p) => [p.id, p])));
        setError(null);
      })
      .catch((e) => {
        if (cancelled) return;
        setError(getAxiosErrorMessage(e as never, 'e-Fatura takibi yüklenemedi.'));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadKey]);

  /** Her satırın aşamasını bir kez hesapla. */
  const staged = useMemo(() => rows.map((r) => ({ r, stage: eStage(r) })), [rows]);

  const counts = useMemo(() => {
    const c = { sendable: 0, draft: 0, sent: 0, accepted: 0, rejected: 0, error: 0 };
    for (const { stage } of staged) {
      if (stage in c) (c as Record<string, number>)[stage] += 1;
    }
    return c;
  }, [staged]);

  const tabs = useMemo(
    () => [
      { key: 'all' as StageTab, label: 'Tümü', count: staged.length },
      { key: 'sendable' as StageTab, label: 'Gönderilecek', count: counts.sendable },
      { key: 'draft' as StageTab, label: 'Taslak', count: counts.draft },
      { key: 'sent' as StageTab, label: 'Gönderildi', count: counts.sent + counts.accepted + counts.rejected },
      { key: 'answered' as StageTab, label: 'Yanıtlanan', count: counts.accepted + counts.rejected },
      { key: 'error' as StageTab, label: 'Hata', count: counts.error },
    ],
    [staged, counts],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return staged.filter(({ r, stage }) => {
      if (tab === 'sendable' && stage !== 'sendable') return false;
      if (tab === 'draft' && stage !== 'draft') return false;
      if (tab === 'sent' && !(stage === 'sent' || stage === 'accepted' || stage === 'rejected')) return false;
      if (tab === 'answered' && !(stage === 'accepted' || stage === 'rejected')) return false;
      if (tab === 'error' && stage !== 'error') return false;
      if (!q) return true;
      const p = partnerMap.get(r.partner_id);
      return (
        (r.document_no ?? '').toLowerCase().includes(q) ||
        (r.e_invoice_uuid ?? '').toLowerCase().includes(q) ||
        partnerLabel(p, r.partner_id).toLowerCase().includes(q) ||
        (p?.code ?? '').toLowerCase().includes(q)
      );
    });
  }, [staged, tab, query, partnerMap]);

  return (
    <div className="flex w-full max-w-none flex-col gap-[18px] px-3 pb-10 sm:px-4 lg:px-6">
      {/* Hero */}
      <section className="page-banner rounded-[18px] px-6 py-[26px] text-white sm:px-[30px]">
        <div className="relative z-10">
          <div className="mb-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-white/70">
            SATIŞ / e-FATURA TAKİBİ
          </div>
          <h1 className="text-[26px] font-semibold tracking-[-0.01em]">e-Fatura Takibi</h1>
          <p className="mt-1.5 max-w-[640px] text-[13.5px] text-white/85">
            Satış faturalarınızın e-Fatura / e-Arşiv gönderim durumunu tek ekrandan izleyin;
            gönderilecek, gönderilen ve GİB yanıtı bekleyen belgeleri süzün.
          </p>
          <div className="mt-[18px] flex flex-wrap items-center gap-2 text-xs">
            <span className="ml-auto text-white/70">
              {counts.sendable} gönderilecek · {counts.sent + counts.accepted + counts.rejected} gönderildi
            </span>
          </div>
        </div>
      </section>

      {error ? (
        <div className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700">
          {error}{' '}
          <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="font-semibold underline">
            Tekrar dene
          </button>
        </div>
      ) : null}

      {/* KPI grid */}
      <div className="grid grid-cols-1 gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Gönderilecek"
          value={String(counts.sendable)}
          sub="POSTED, henüz e-faturalanmamış"
          chips={[{ label: `${counts.sendable} adet`, tone: 'warning' }]}
        />
        <KpiCard
          label="Gönderildi"
          value={String(counts.sent + counts.accepted + counts.rejected)}
          sub="GİB'e iletilen belgeler"
        />
        <KpiCard
          label="Yanıtlanan"
          value={String(counts.accepted + counts.rejected)}
          sub="Alıcı yanıtı gelen faturalar"
          chips={[
            { label: `${counts.accepted} kabul`, tone: 'success' },
            { label: `${counts.rejected} red`, tone: 'danger' },
          ]}
        />
        <KpiCard label="Hata" value={String(counts.error)} sub="Manuel müdahale gereken" accent="danger" />
      </div>

      {/* Invoice list table */}
      <div className="overflow-hidden rounded-[14px] border border-border bg-white shadow-sm">
        <div className="flex flex-wrap items-center gap-3 border-b border-border-soft px-[18px] py-3.5">
          <strong className="text-sm text-text-heading">e-Fatura Takibi</strong>
          <span className="font-mono text-[11px] text-text-muted">satış e-belge durumu</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <div className="relative w-[240px]">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-text-muted" aria-hidden />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Fatura no, ETTN, cari ara…"
                className="h-8 w-full rounded-lg border border-border bg-slate-50 pl-8 pr-3 text-xs text-text-heading outline-none focus:border-primary"
              />
            </div>
            <button
              type="button"
              onClick={() => setReloadKey((k) => k + 1)}
              className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-border-soft bg-white px-3 text-xs font-medium text-text-body hover:bg-slate-50"
            >
              <RefreshCw className={cn('h-3.5 w-3.5', loading && 'animate-spin')} aria-hidden /> Yenile
            </button>
          </div>
        </div>

        <div className="flex items-center gap-1 overflow-x-auto border-b border-border-soft px-[18px]">
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              onClick={() => setTab(t.key)}
              className={cn(
                'relative inline-flex items-center gap-1.5 px-3.5 py-3 text-[12.5px] font-medium transition',
                tab === t.key ? 'text-primary' : 'text-text-muted hover:text-text-body',
              )}
            >
              {t.label}
              <span
                className={cn(
                  'rounded-full px-[7px] py-px font-mono text-[10px] font-semibold',
                  tab === t.key ? 'bg-primary-soft text-primary' : 'bg-slate-100 text-text-muted',
                )}
              >
                {t.count}
              </span>
              {tab === t.key ? (
                <span
                  aria-hidden
                  className="absolute inset-x-3.5 -bottom-px h-0.5 rounded-t"
                  style={{ background: 'linear-gradient(90deg,var(--primary),var(--primary-glow))' }}
                />
              ) : null}
            </button>
          ))}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-[12.5px]">
            <thead>
              <tr className="bg-slate-50/60">
                <th className={TH}>Fatura No</th>
                <th className={TH}>Cari</th>
                <th className={TH}>Tarih</th>
                <th className={cn(TH, 'text-right')}>Tutar</th>
                <th className={TH}>Tür</th>
                <th className={TH}>e-Belge Durumu</th>
                <th className={TH}>Gönderim</th>
                <th className={TH}>ETTN</th>
                <th className={TH} />
              </tr>
            </thead>
            <tbody>
              {loading && rows.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-16 text-center text-text-muted">
                    <Loader2 className="mr-2 inline h-4 w-4 animate-spin" aria-hidden /> Yükleniyor…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={9} className="px-4 py-12 text-center text-text-muted">
                    {rows.length === 0 ? 'Henüz fatura kaydı yok.' : 'Eşleşen kayıt yok.'}
                  </td>
                </tr>
              ) : (
                filtered.map(({ r, stage }) => {
                  const p = partnerMap.get(r.partner_id);
                  const meta = STAGE_META[stage];
                  const uuidShort = r.e_invoice_uuid ? `${r.e_invoice_uuid.slice(0, 8)}…${r.e_invoice_uuid.slice(-4)}` : null;
                  return (
                    <tr key={r.id} className="row-hover border-t border-border-soft">
                      <td className={cn(TD, 'pl-[18px]')}>
                        <strong className="font-mono text-[12.5px] text-text-heading">{r.document_no || r.id.slice(0, 8)}</strong>
                        {isCredit(r) ? <div className="font-mono text-[10px] text-rose-600">İADE</div> : null}
                      </td>
                      <td className={TD}>
                        <div className="text-[12.5px] font-medium text-text-heading">{partnerLabel(p, r.partner_id)}</div>
                        <div className="font-mono text-[10.5px] text-text-muted">{p?.code ?? ''}</div>
                      </td>
                      <td className={TD}>
                        <div className="font-mono text-[12.5px] text-text-body">{fmtDate(r.invoice_date)}</div>
                      </td>
                      <td className={cn(TD, 'text-right')}>
                        <div className="font-mono text-[13px] font-semibold text-text-heading">{money(r.grand_total_inc_vat)}</div>
                        <div className="font-mono text-[10.5px] text-text-muted">{r.currency_code}</div>
                      </td>
                      <td className={TD}>
                        <span className="text-[12px] text-text-body">{eTypeLabel(r)}</span>
                      </td>
                      <td className={TD}>
                        <StatusPill label={meta.label} tone={meta.tone} />
                      </td>
                      <td className={TD}>
                        <span className="font-mono text-[11.5px] text-text-body">{fmtDateTime(r.e_invoice_sent_at)}</span>
                      </td>
                      <td className={TD}>
                        {uuidShort ? (
                          <span className="font-mono text-[11px] text-text-muted" title={r.e_invoice_uuid ?? ''}>{uuidShort}</span>
                        ) : (
                          <span className="text-[11px] text-text-muted">—</span>
                        )}
                      </td>
                      <td className={cn(TD, 'pr-4 text-right')}>
                        <Link
                          href={`/dashboard/sales/fatura?invoiceId=${encodeURIComponent(r.id)}&mode=view`}
                          className="inline-grid h-7 w-7 place-items-center rounded-lg border border-border-soft bg-white text-text-body transition hover:bg-primary-soft hover:text-primary"
                          title="Faturayı aç"
                        >
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex items-center justify-between gap-3 border-t border-border-soft px-[18px] py-3 text-[11.5px] text-text-muted">
          <span className="inline-flex items-center gap-1.5">
            <AlertTriangle className="h-3.5 w-3.5 text-amber-500" aria-hidden />
            Salt-izleme: gönderim aksiyonu fatura ekranından yapılır (e-Belge entegrasyonu ilerleyen fazda bağlanacak).
          </span>
          <span className="inline-flex items-center gap-1.5">
            <Send className="h-3.5 w-3.5" aria-hidden />
            {filtered.length} kayıt · toplam {rows.length}
          </span>
        </div>
      </div>
    </div>
  );
}
