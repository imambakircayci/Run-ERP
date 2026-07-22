import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowRight, BookCheck, Check, Eye, Info, Loader2, RefreshCw, Search, X } from 'lucide-react';
import type { IncomingDoc } from '../types';
import { StatusBadge } from '../components/primitives';
import { IncomingDrawer } from '../components/IncomingDrawer';
import { EbConfirmDialog } from '../components/EbOverlays';
import { answerIncoming, answerIncomingBulk, fetchIncoming, fetchIncomingMatches, type MatchRecord } from '../services/ebelgeApi';

function statusKey(doc: IncomingDoc): string {
  if (doc.status.variant === 'warning' || doc.status.variant === 'danger') {
    if (doc.status.label.startsWith('RED')) return 'rejected';
    return 'waiting';
  }
  if (doc.status.variant === 'success') return 'accepted';
  return doc.status.label.startsWith('RED') ? 'rejected' : 'waiting';
}

const STATUS_CHIPS = [
  { key: 'all', label: 'Tümü', pill: undefined as string | undefined },
  { key: 'waiting', label: 'Yanıt bekliyor', pill: 'warning' },
  { key: 'accepted', label: 'Kabul', pill: 'success' },
  { key: 'rejected', label: 'Red', pill: 'danger' },
];

/** Yanıt süresi filtreleri — backend'in hesapladığı remainingVariant üzerinden. */
const REMAINING_CHIPS = [
  { key: 'all', label: 'Tümü', color: undefined as string | undefined },
  { key: 'critical', label: 'Kritik', color: 'var(--error)' },
  { key: 'warning', label: 'Yaklaşıyor', color: 'var(--warning)' },
  { key: 'normal', label: 'Süre var', color: undefined },
];

const remainingColor: Record<IncomingDoc['remainingVariant'], string | undefined> = {
  normal: 'var(--ink-2)',
  warning: 'var(--warning)',
  critical: 'var(--error)',
  muted: 'var(--ink-3)',
};

const PAGE_SIZES = [25, 50, 100];

export function InboxView() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusChip, setStatusChip] = useState('all');
  const [remainingChip, setRemainingChip] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [total, setTotal] = useState(0);

  const [docs, setDocs] = useState<IncomingDoc[]>([]);
  const [matchMap, setMatchMap] = useState<Map<string, MatchRecord>>(new Map());
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setNotice(null);
    try {
      const [res, mts] = await Promise.all([
        fetchIncoming({ page, pageSize, search: debouncedSearch.trim() || undefined }),
        fetchIncomingMatches().catch(() => [] as MatchRecord[]),
      ]);
      if (!res.configured) {
        setNotice(res.message ?? 'e-Belge entegratörü yapılandırılmamış.');
        setDocs([]);
        setTotal(0);
      } else if (res.ok === false) {
        setNotice(res.message ?? 'NES bağlantısı başarısız.');
        setDocs([]);
        setTotal(0);
      } else {
        setDocs(res.items);
        setTotal(res.total ?? res.items.length);
      }
      setMatchMap(new Map(mts.map((m) => [m.incoming_uuid, m])));
    } catch {
      setNotice('Gelen belgeler alınamadı.');
      setDocs([]);
      setTotal(0);
    } finally {
      setLoading(false);
    }
  }, [page, pageSize, debouncedSearch]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebouncedSearch(search);
      setPage(1);
    }, 400);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => {
    setSelected(new Set());
  }, [page, pageSize, debouncedSearch]);

  const [answering, setAnswering] = useState<string | null>(null);
  const [drawerDoc, setDrawerDoc] = useState<IncomingDoc | null>(null);
  /** Onay diyaloğu — tekil ya da toplu, KABUL ya da RED. */
  const [confirm, setConfirm] = useState<{ docs: IncomingDoc[]; decision: 'KABUL' | 'RED' } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { all: docs.length };
    for (const d of docs) {
      const k = statusKey(d);
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [docs]);

  const filtered = useMemo(() => {
    return docs.filter((d) => {
      if (statusChip !== 'all' && statusKey(d) !== statusChip) return false;
      if (remainingChip !== 'all' && d.remainingVariant !== remainingChip) return false;
      return true;
    });
  }, [docs, statusChip, remainingChip]);

  /** Yalnız yanıt verilebilir (TİCARİ + yanıtsız) belgeler toplu işleme girer. */
  const selectableOnPage = useMemo(() => filtered.filter((d) => d.actionable), [filtered]);
  const selectedDocs = useMemo(() => selectableOnPage.filter((d) => selected.has(d.id)), [selectableOnPage, selected]);
  const allSelectableSelected = selectableOnPage.length > 0 && selectableOnPage.every((d) => selected.has(d.id));
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  const toggleRow = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleAll = () =>
    setSelected((prev) =>
      selectableOnPage.every((d) => prev.has(d.id)) ? new Set() : new Set(selectableOnPage.map((d) => d.id)),
    );

  function askAnswer(docsToAnswer: IncomingDoc[], decision: 'KABUL' | 'RED') {
    setNote('');
    setResult(null);
    setConfirm({ docs: docsToAnswer, decision });
  }

  async function runAnswer() {
    if (!confirm) return;
    const { docs: targets, decision } = confirm;
    setBusy(true);
    if (targets.length === 1) setAnswering(targets[0].id);
    try {
      if (targets.length === 1) {
        await answerIncoming(targets[0].id, decision, note.trim() || undefined);
        setResult({ kind: 'ok', text: `${targets[0].no} ${decision === 'KABUL' ? 'kabul edildi' : 'reddedildi'}.` });
      } else {
        const r = await answerIncomingBulk(targets.map((d) => d.id), decision, note.trim() || undefined);
        const verb = decision === 'KABUL' ? 'kabul edildi' : 'reddedildi';
        setResult({
          kind: r.failed.length ? 'err' : 'ok',
          text: r.failed.length
            ? `${r.succeeded.length} fatura ${verb}; ${r.failed.length} belge yanıtlanamadı (${r.failed[0].error}).`
            : `${r.succeeded.length} fatura ${verb}.`,
        });
      }
      setSelected(new Set());
      setConfirm(null);
      await load();
    } catch (e) {
      const msg = (e as { response?: { data?: { detail?: string } } })?.response?.data?.detail;
      setResult({ kind: 'err', text: msg ? `Hata: ${msg}` : 'Yanıt gönderilemedi.' });
      setConfirm(null);
    } finally {
      setBusy(false);
      setAnswering(null);
    }
  }

  const confirmTotal = confirm?.docs.reduce((s, d) => s + parseFloat((d.amount || '0').replace(/[^\d,]/g, '').replace(',', '.') || '0'), 0) ?? 0;

  return (
    <div className="eb-screen">
      <div className="filter-bar">
        <div className="input-wrap">
          <Search />
          <input
            className="input"
            placeholder="Gönderen ünvanı ile GİB’de ara…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {search !== debouncedSearch ? (
            <Loader2 className="animate-spin" style={{ position: 'absolute', right: 10, top: '50%', transform: 'translateY(-50%)', width: 13, height: 13, color: 'var(--ink-4)' }} />
          ) : null}
        </div>
        <div className="chip-group">
          {STATUS_CHIPS.map((c) => (
            <button
              key={c.key}
              className={['chip', statusChip === c.key ? 'on' : ''].filter(Boolean).join(' ')}
              onClick={() => setStatusChip(c.key)}
            >
              {c.pill ? (
                <span className={`pill ${c.pill}`} style={{ padding: '1px 7px' }}>
                  <span className="dot" />
                  {c.label}
                </span>
              ) : (
                c.label
              )}
              <span className="n">{counts[c.key] ?? 0}</span>
            </button>
          ))}
        </div>
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 6 }}>
          <button className="btn" onClick={() => void load()} disabled={loading}>
            {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            GİB'den çek
          </button>
          <button
            className="btn"
            disabled={selectedDocs.length === 0 || busy}
            onClick={() => askAnswer(selectedDocs, 'RED')}
          >
            <X />
            GİB Yanıtı: Red{selectedDocs.length ? ` (${selectedDocs.length})` : ''}
          </button>
          <button
            className="btn btn-primary"
            disabled={selectedDocs.length === 0 || busy}
            onClick={() => askAnswer(selectedDocs, 'KABUL')}
          >
            <Check />
            GİB Yanıtı: Kabul{selectedDocs.length ? ` (${selectedDocs.length})` : ''}
          </button>
          <button
            className="btn"
            style={{ gap: 4 }}
            onClick={() => {
              window.location.href = '/dashboard/procurement/e-fatura-eslestirme';
            }}
          >
            <BookCheck size={15} />
            Eşleştirmeye Git
            <ArrowRight size={13} />
          </button>
        </div>
      </div>

      {notice ? (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 8,
            padding: '12px 16px',
            borderRadius: 10,
            background: 'rgba(0,168,232,0.06)',
            border: '1px solid rgba(0,102,204,0.20)',
            fontSize: 12.5,
            color: 'var(--ink-2)',
          }}
        >
          <Info size={15} style={{ color: 'var(--primary)', flexShrink: 0 }} />
          {notice}
        </div>
      ) : null}

      {result ? (
        <div
          style={{
            padding: '12px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 500,
            background: result.kind === 'ok' ? 'var(--success-soft)' : 'var(--danger-soft)',
            color: result.kind === 'ok' ? '#15803d' : '#991b1b',
          }}
        >
          {result.text}
        </div>
      ) : null}

      <div className="dense-table-wrap">
        <div className="dt-toolbar">
          <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>Yanıt süresi:</span>
          <div className="chip-group">
            {REMAINING_CHIPS.map((c) => (
              <button
                key={c.key}
                className={['chip', remainingChip === c.key ? 'on' : ''].filter(Boolean).join(' ')}
                onClick={() => setRemainingChip(c.key)}
              >
                {c.color ? <span style={{ color: c.color }}>●</span> : null}
                {c.label}
              </button>
            ))}
          </div>
          <span style={{ marginLeft: 'auto', fontSize: 11, color: 'var(--ink-3)' }}>
            Yalnız <strong style={{ color: 'var(--ink-2)' }}>TİCARİ</strong> faturalar yanıt bekler; TEMEL faturalar
            kaydedilir.
          </span>
        </div>

        <div className="table-scroll">
          <table className="dense">
            <thead>
              <tr>
                <th style={{ width: 26 }}>
                  <button
                    className={['checkbox', allSelectableSelected ? 'on' : ''].filter(Boolean).join(' ')}
                    onClick={toggleAll}
                    disabled={selectableOnPage.length === 0}
                    title={allSelectableSelected ? 'Seçimi kaldır' : 'Yanıt bekleyenlerin tümünü seç'}
                  />
                </th>
                <th>BELGE NO</th>
                <th>ALINIŞ TARİHİ</th>
                <th>GÖNDEREN</th>
                <th>VKN</th>
                <th>TİP</th>
                <th style={{ textAlign: 'right' }}>TUTAR</th>
                <th>SENARYO</th>
                <th>YANIT KALAN</th>
                <th>DURUM</th>
                <th>AKSİYON</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((d) => (
                <tr key={d.id} className={d.rowVariant === 'warning' ? 'row-warning' : undefined}>
                  <td>
                    <button
                      className={['checkbox', selected.has(d.id) ? 'on' : ''].filter(Boolean).join(' ')}
                      onClick={() => toggleRow(d.id)}
                      disabled={!d.actionable}
                      title={d.actionable ? 'Seç' : 'Bu belge yanıt beklemiyor'}
                      style={!d.actionable ? { opacity: 0.3, cursor: 'not-allowed' } : undefined}
                    />
                  </td>
                  <td>
                    <strong className="mono" style={{ color: 'var(--primary)' }}>
                      {d.no}
                    </strong>
                  </td>
                  <td className="mono" style={{ color: 'var(--ink-2)' }}>
                    {d.date}
                  </td>
                  <td>
                    <div style={{ lineHeight: 1.15 }}>
                      <div style={{ color: 'var(--ink)', fontWeight: 500 }}>{d.sender}</div>
                      <div className="mono" style={{ fontSize: 10, color: 'var(--ink-4)' }}>
                        {d.senderCode}
                      </div>
                    </div>
                  </td>
                  <td className="mono" style={{ color: 'var(--ink-2)' }}>
                    {d.vkn}
                  </td>
                  <td>
                    <span className={`pill ${d.typePill}`}>{d.type}</span>
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <span className="mono" style={{ fontWeight: 600 }}>
                      {d.amount}
                    </span>
                  </td>
                  <td>
                    <span className="pill default">{d.scenario}</span>
                  </td>
                  <td>
                    <span
                      className="mono"
                      style={{
                        color: remainingColor[d.remainingVariant],
                        fontWeight: d.remainingVariant === 'critical' ? 700 : d.remainingVariant === 'warning' ? 600 : 400,
                      }}
                    >
                      {d.remaining}
                    </span>
                  </td>
                  <td>
                    <StatusBadge status={d.status} />
                    {(() => {
                      const m = matchMap.get(d.id);
                      if (!m) return null;
                      const cfg: Record<string, { label: string; bg: string; fg: string; border: string }> = {
                        reconciled: { label: 'Eşleştirildi', bg: 'rgba(16,185,129,0.08)', fg: '#059669', border: 'rgba(16,185,129,0.25)' },
                        reconciled_adjusted: { label: 'Eşleştirildi', bg: 'rgba(16,185,129,0.08)', fg: '#059669', border: 'rgba(16,185,129,0.25)' },
                        created: { label: 'Oluşturuldu', bg: 'rgba(14,165,233,0.08)', fg: '#0284c7', border: 'rgba(14,165,233,0.25)' },
                        direct_accepted: { label: 'Doğrudan Kabul', bg: 'rgba(139,92,246,0.08)', fg: '#7c3aed', border: 'rgba(139,92,246,0.25)' },
                        ignored: { label: 'Yoksayıldı', bg: 'rgba(100,116,139,0.06)', fg: '#64748b', border: 'rgba(100,116,139,0.2)' },
                      };
                      const c = cfg[m.status] ?? { label: m.status, bg: 'rgba(100,116,139,0.08)', fg: '#475569', border: 'rgba(100,116,139,0.25)' };
                      return (
                        <span
                          style={{
                            display: 'inline-block',
                            marginTop: 3,
                            fontSize: 10,
                            fontWeight: 600,
                            padding: '1px 6px',
                            borderRadius: 4,
                            background: c.bg,
                            color: c.fg,
                            border: `1px solid ${c.border}`,
                          }}
                        >
                          {c.label}
                        </span>
                      );
                    })()}
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 3 }}>
                      {d.actionable ? (
                        <>
                          <button
                            className="mini-ico accept"
                            title="Kabul"
                            disabled={answering === d.id || busy}
                            onClick={() => askAnswer([d], 'KABUL')}
                          >
                            {answering === d.id ? <Loader2 className="animate-spin" /> : <Check />}
                          </button>
                          <button
                            className="mini-ico reject"
                            title="Red"
                            disabled={answering === d.id || busy}
                            onClick={() => askAnswer([d], 'RED')}
                          >
                            <X />
                          </button>
                        </>
                      ) : null}
                      <button
                        className="btn"
                        style={{ height: 26, padding: '0 9px', fontSize: 11 }}
                        title="Fatura görünümü, GİB geçmişi, PDF/XML"
                        onClick={() => setDrawerDoc(d)}
                      >
                        <Eye size={12} />
                        Detay
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
              {loading ? (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Loader2 className="animate-spin" /> Gelen belgeler yükleniyor…
                    </span>
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={11} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    {notice ? 'Görüntülenecek belge yok.' : 'Filtreye uygun gelen belge bulunamadı.'}
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </div>

        <div className="dt-foot">
          <span>
            Bu sayfada <strong style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{filtered.length}</strong> belge
            {selectedDocs.length ? (
              <>
                {' '}· seçili: <strong style={{ color: 'var(--ink-2)' }}>{selectedDocs.length}</strong>
              </>
            ) : null}
            <span style={{ color: 'var(--ink-4)' }}> · toplam {total} kayıt</span>
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span>Sayfa başı:</span>
            <select
              className="select"
              style={{ height: 26, padding: '0 22px 0 8px', fontSize: 11 }}
              value={pageSize}
              onChange={(e) => {
                setPageSize(Number(e.target.value));
                setPage(1);
              }}
            >
              {PAGE_SIZES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <div className="pager">
              <button className="mini-ico" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                ‹
              </button>
              <span style={{ fontSize: 11, color: 'var(--ink-3)', padding: '0 6px' }}>
                {page} / {pageCount}
              </span>
              <button className="mini-ico" disabled={page >= pageCount || loading} onClick={() => setPage((p) => Math.min(pageCount, p + 1))}>
                ›
              </button>
            </div>
          </div>
        </div>
      </div>

      <IncomingDrawer doc={drawerDoc} onClose={() => setDrawerDoc(null)} onAnswered={() => void load()} />

      <EbConfirmDialog
        open={confirm !== null}
        tone={confirm?.decision === 'RED' ? 'danger' : 'positive'}
        badge={`e-Belge · Gelen ${confirm?.decision === 'RED' ? 'red' : 'kabul'}`}
        title={
          confirm
            ? confirm.docs.length === 1
              ? `${confirm.docs[0].no} ${confirm.decision === 'RED' ? 'reddedilecek' : 'kabul edilecek'}`
              : `${confirm.docs.length} fatura ${confirm.decision === 'RED' ? 'reddedilecek' : 'kabul edilecek'}`
            : ''
        }
        message={
          confirm
            ? `GİB'e sistem yanıtı gönderilir:\n\n` +
              `• Belge sayısı: ${confirm.docs.length}\n` +
              `• Toplam tutar: ${confirmTotal.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} ₺\n` +
              (confirm.docs.length <= 5
                ? `• ${confirm.docs.map((d) => d.no).join(', ')}\n`
                : '') +
              `\nBu işlem GERİ ALINAMAZ.`
            : ''
        }
        extra={
          confirm ? (
            <div className="form-field">
              <label style={{ fontSize: 11, color: 'var(--ink-3)' }}>
                {confirm.decision === 'RED' ? 'Red gerekçesi' : 'Kabul notu'} (opsiyonel)
              </label>
              <input
                className="input"
                style={{ paddingLeft: 10 }}
                value={note}
                onChange={(e) => setNote(e.target.value)}
                placeholder={confirm.decision === 'RED' ? 'örn. Miktar hatalı' : 'örn. Mal kabul ile uyumlu'}
                maxLength={500}
              />
            </div>
          ) : null
        }
        confirmLabel={confirm?.decision === 'RED' ? 'Reddet' : 'Kabul et'}
        confirmLoading={busy}
        onCancel={() => setConfirm(null)}
        onConfirm={() => void runAnswer()}
      />
    </div>
  );
}
