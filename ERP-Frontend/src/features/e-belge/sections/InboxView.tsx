import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  ArrowLeftRight,
  Check,
  CheckCircle,
  ChevronRight,
  Download,
  Eye,
  FileCode,
  FileText,
  HelpCircle,
  Info,
  Loader2,
  RefreshCw,
  Search,
  X,
  XCircle,
} from 'lucide-react';
import type { IncomingDoc } from '../types';
import { StatusBadge } from '../components/primitives';
import { EbConfirmDialog } from '../components/EbOverlays';
import { HtmlViewerModal } from '../components/EbOverlays';
import {
  answerIncoming,
  answerIncomingBulk,
  fetchIncoming,
  fetchIncomingMatches,
  fetchIncomingHtml,
  fetchIncomingMatchView,
  downloadDocFile,
  type MatchRecord,
  type IncomingMatchView,
} from '../services/ebelgeApi';
import EInvoiceMatchPanel from '../components/EInvoiceMatchPanel';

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

const remainingColor: Record<IncomingDoc['remainingVariant'], string | undefined> = {
  normal: 'var(--ink-2)',
  warning: 'var(--warning)',
  critical: 'var(--error)',
  muted: 'var(--ink-3)',
};

const PAGE_SIZES = [25, 50, 100];

const money = (v: string | undefined) => {
  const n = parseFloat((v || '0').replace(/[^\d.,-]/g, '').replace(',', '.'));
  if (!Number.isFinite(n)) return v ?? '—';
  return `${n.toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ₺`;
};

/* ═══════════════════ Detay Modal (Popup) ═══════════════════ */

function DetailModal({
  doc,
  matchMap,
  onAnswer,
  busy,
  canMatch,
  onMatch,
  onClose,
}: {
  doc: IncomingDoc;
  matchMap: Map<string, MatchRecord>;
  onAnswer: (docs: IncomingDoc[], decision: 'KABUL' | 'RED') => void;
  busy: boolean;
  canMatch: boolean;
  onMatch: () => void;
  onClose: () => void;
}) {
  const [matchView, setMatchView] = useState<IncomingMatchView | null>(null);
  const [loading, setLoading] = useState(true);
  const [html, setHtml] = useState<string | null>(null);
  const [htmlLoading, setHtmlLoading] = useState(false);
  const [showHtml, setShowHtml] = useState(false);
  const [dl, setDl] = useState<string | null>(null);

  useEffect(() => {
    setLoading(true);
    fetchIncomingMatchView(doc.id)
      .then((mv) => setMatchView(mv))
      .catch(() => setMatchView(null))
      .finally(() => setLoading(false));
  }, [doc.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !showHtml) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose, showHtml]);

  async function handleDownload(kind: 'pdf' | 'xml') {
    setDl(kind);
    try { await downloadDocFile('incoming', doc.id, kind); } catch { /* */ }
    finally { setDl(null); }
  }

  async function handleShowHtml() {
    if (html) { setShowHtml(true); return; }
    setHtmlLoading(true);
    try {
      setHtml(await fetchIncomingHtml(doc.id));
      setShowHtml(true);
    } catch { /* */ }
    finally { setHtmlLoading(false); }
  }

  const matchStatus = matchMap.get(doc.id);
  const lines = matchView?.lines ?? [];
  const header = matchView?.header;
  const scenario = matchView?.scenario;
  const isWaiting = statusKey(doc) === 'waiting';

  return (
    <div
      onClick={onClose}
      style={{
        position: 'fixed', inset: 0, zIndex: 2100,
        background: 'rgba(8,20,38,0.5)', backdropFilter: 'blur(4px)',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        padding: 24, animation: 'eb-modal-fade 0.18s ease',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: 'min(760px, 96vw)', maxHeight: '92vh',
          background: '#fff', borderRadius: 16,
          boxShadow: '0 40px 120px rgba(8,31,72,0.4)',
          display: 'flex', flexDirection: 'column', overflow: 'hidden',
          animation: 'eb-modal-pop 0.2s ease',
        }}
      >
        {/* Modal başlık — koyu şerit */}
        <div style={{
          padding: '16px 22px',
          background: 'linear-gradient(135deg, rgba(0,45,98,0.97), rgba(0,102,204,0.93))',
          color: '#fff',
          display: 'flex', alignItems: 'flex-start', gap: 16,
        }}>
          <div style={{ flex: 1, minWidth: 0 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="mono" style={{ fontSize: 16, fontWeight: 700, letterSpacing: '-0.01em' }}>
                {header?.invoice_no || doc.no}
              </span>
              <span style={{
                fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 999,
                background: 'rgba(255,255,255,0.15)', color: '#fff',
              }}>{doc.type}</span>
              <span style={{
                fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 999,
                background: 'rgba(255,255,255,0.15)', color: '#fff',
              }}>{doc.scenario}</span>
              {matchStatus && (
                <span style={{
                  fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 999,
                  background: 'rgba(52,211,153,0.25)', color: '#d1fae5',
                  border: '1px solid rgba(52,211,153,0.4)',
                }}>
                  {matchStatus.status === 'reconciled' || matchStatus.status === 'reconciled_adjusted' ? 'Eşleştirildi' :
                    matchStatus.status === 'created' ? 'Oluşturuldu' :
                      matchStatus.status === 'direct_accepted' ? 'Doğrudan Kabul' : matchStatus.status}
                </span>
              )}
            </div>
            <div style={{ marginTop: 5, fontSize: 12.5, color: 'rgba(255,255,255,0.85)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600, color: '#fff' }}>{header?.supplier_name || doc.sender}</span>
              <span style={{ color: 'rgba(255,255,255,0.5)' }}>·</span>
              <span className="mono" style={{ fontSize: 11 }}>VKN {doc.vkn}</span>
              <span style={{ color: 'rgba(255,255,255,0.5)' }}>·</span>
              <span className="mono" style={{ fontSize: 11 }}>{header?.issue_date || doc.date}</span>
            </div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0 }}>
            <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' as const, color: 'rgba(255,255,255,0.6)' }}>
              ÖDENECEK
            </div>
            <div className="mono" style={{ fontSize: 22, fontWeight: 700, letterSpacing: '-0.5px', marginTop: 2 }}>
              {header?.payable_amount ? money(header.payable_amount) : doc.amount}
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              width: 32, height: 32, borderRadius: 8, flexShrink: 0,
              background: 'rgba(255,255,255,0.12)', border: '1px solid rgba(255,255,255,0.2)',
              color: '#fff', cursor: 'pointer', display: 'grid', placeItems: 'center',
            }}
            title="Kapat (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        {/* Gövde — kaydırılabilir */}
        <div style={{ flex: 1, overflow: 'auto', background: '#f8fafc' }}>
          {/* Durum + kalan süre satırı */}
          <div style={{
            padding: '10px 22px', display: 'flex', alignItems: 'center', gap: 12,
            borderBottom: '1px solid var(--border-soft)', background: '#fff', flexWrap: 'wrap',
          }}>
            <StatusBadge status={doc.status} />
            {doc.remaining && doc.remainingVariant !== 'muted' && (
              <span className="mono" style={{
                color: remainingColor[doc.remainingVariant],
                fontWeight: doc.remainingVariant === 'critical' ? 700 : 500,
                fontSize: 11.5,
              }}>
                Kalan süre: {doc.remaining}
              </span>
            )}
          </div>

          {/* Aksiyon rehberi */}
          {isWaiting && !matchStatus && !loading && (
            <div style={{
              margin: '14px 22px 0',
              padding: '12px 14px',
              borderRadius: 10,
              background: 'linear-gradient(135deg, rgba(254,243,199,0.5), rgba(255,237,213,0.3))',
              border: '1px solid rgba(217,119,6,0.18)',
              fontSize: 12, color: '#92400e',
              display: 'flex', alignItems: 'flex-start', gap: 8,
            }}>
              <HelpCircle size={15} style={{ flexShrink: 0, marginTop: 1 }} />
              <div>
                <strong>Bu fatura yanıtınızı bekliyor.</strong>
                <div style={{ display: 'flex', gap: 18, marginTop: 8, fontSize: 11.5, color: '#78350f', flexWrap: 'wrap' }}>
                  {[
                    'Kalemleri inceleyin',
                    scenario === 'reconcile' ? 'Mal kabulle eşleştirin' : 'Eşleştirme ile kayıt oluşturun',
                    'Kabul veya Red verin',
                  ].map((step, i) => (
                    <span key={i} style={{ display: 'flex', alignItems: 'center', gap: 5 }}>
                      <span style={{
                        width: 19, height: 19, borderRadius: '50%', fontSize: 10.5, fontWeight: 700,
                        background: '#f59e0b', color: '#fff', display: 'inline-grid', placeItems: 'center',
                      }}>{i + 1}</span>
                      {step}
                    </span>
                  ))}
                </div>
              </div>
            </div>
          )}

          {loading ? (
            <div style={{ padding: 40, textAlign: 'center', color: 'var(--ink-3)', fontSize: 12.5 }}>
              <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                <Loader2 className="animate-spin" style={{ width: 15, height: 15 }} /> Fatura detayı yükleniyor…
              </span>
            </div>
          ) : (
            <div style={{ padding: '14px 22px 20px' }}>
              {/* Kalem bilgileri kartı */}
              {lines.length > 0 ? (
                <div style={{
                  borderRadius: 12, border: '1px solid var(--border-soft)', background: '#fff', overflow: 'hidden',
                }}>
                  <div style={{
                    padding: '10px 16px', borderBottom: '1px solid var(--border-soft)',
                    fontSize: 12, fontWeight: 600, color: 'var(--ink-2)',
                    display: 'flex', alignItems: 'center', gap: 8,
                  }}>
                    <FileText size={14} style={{ color: 'var(--primary)' }} />
                    Kalem Bilgileri
                    <span style={{ fontSize: 10.5, color: 'var(--ink-4)', fontWeight: 500 }}>({lines.length} kalem)</span>
                  </div>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 11.5 }}>
                      <thead>
                        <tr style={{ background: 'rgba(245,247,250,0.7)' }}>
                          {['#', 'MALZEME / HİZMET', 'MİKTAR', 'B.FİYAT', 'KDV %', 'TUTAR'].map((h, hi) => (
                            <th key={h} style={{
                              padding: '7px 14px',
                              textAlign: hi >= 2 ? 'right' : 'left',
                              fontSize: 9, fontWeight: 700, letterSpacing: '0.08em',
                              textTransform: 'uppercase' as const, color: 'var(--ink-3)', whiteSpace: 'nowrap',
                            }}>{h}</th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {lines.map((ln, i) => (
                          <tr key={i} style={{ borderTop: '1px solid rgba(15,45,98,0.04)' }}>
                            <td className="mono" style={{ padding: '8px 14px', color: 'var(--ink-4)', fontSize: 10.5 }}>{i + 1}</td>
                            <td style={{ padding: '8px 14px' }}>
                              <div style={{ fontWeight: 500, color: 'var(--ink)' }}>{ln.name}</div>
                              {ln.seller_item_code && (
                                <div className="mono" style={{ fontSize: 10, color: 'var(--ink-4)', marginTop: 1 }}>Kod: {ln.seller_item_code}</div>
                              )}
                            </td>
                            <td className="mono" style={{ padding: '8px 14px', textAlign: 'right', color: 'var(--ink-2)' }}>{ln.quantity} {ln.unit_code}</td>
                            <td className="mono" style={{ padding: '8px 14px', textAlign: 'right', color: 'var(--ink-2)' }}>{money(ln.unit_price)}</td>
                            <td className="mono" style={{ padding: '8px 14px', textAlign: 'right', color: 'var(--ink-3)' }}>%{ln.vat_percent}</td>
                            <td className="mono" style={{ padding: '8px 14px', textAlign: 'right', fontWeight: 600, color: 'var(--ink)' }}>{money(ln.line_amount)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  {header && (
                    <div style={{
                      display: 'flex', justifyContent: 'flex-end', gap: 24, padding: '12px 20px',
                      background: 'rgba(232,244,255,0.4)', borderTop: '1px solid var(--border-soft)',
                      fontSize: 12,
                    }}>
                      {header.tax_exclusive_amount && (
                        <span style={{ color: 'var(--ink-3)' }}>Matrah: <strong className="mono" style={{ color: 'var(--ink-2)' }}>{money(header.tax_exclusive_amount)}</strong></span>
                      )}
                      {header.tax_amount && (
                        <span style={{ color: 'var(--ink-3)' }}>KDV: <strong className="mono" style={{ color: 'var(--ink-2)' }}>{money(header.tax_amount)}</strong></span>
                      )}
                      {header.payable_amount && (
                        <span style={{ color: 'var(--ink-3)' }}>Ödenecek: <strong className="mono" style={{ color: 'var(--primary-strong)', fontSize: 13 }}>{money(header.payable_amount)}</strong></span>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div style={{ padding: 24, textAlign: 'center', color: 'var(--ink-3)', fontSize: 12 }}>
                  Bu belge için kalem bilgisi bulunamadı.
                </div>
              )}
            </div>
          )}
        </div>

        {/* Alt aksiyon çubuğu — sabit */}
        <div style={{
          padding: '12px 22px',
          borderTop: '1px solid var(--border-soft)',
          background: '#fff',
          display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap',
        }}>
          <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
            <button className="btn" onClick={handleShowHtml} disabled={htmlLoading} style={{ height: 32, fontSize: 11.5 }}>
              {htmlLoading ? <Loader2 className="animate-spin" /> : <Eye size={12} />}
              Önizle
            </button>
            <button className="btn" onClick={() => void handleDownload('pdf')} disabled={dl === 'pdf'} style={{ height: 32, fontSize: 11.5 }}>
              {dl === 'pdf' ? <Loader2 className="animate-spin" /> : <Download size={12} />}
              PDF
            </button>
            <button className="btn" onClick={() => void handleDownload('xml')} disabled={dl === 'xml'} style={{ height: 32, fontSize: 11.5 }}>
              {dl === 'xml' ? <Loader2 className="animate-spin" /> : <FileCode size={12} />}
              XML
            </button>
          </div>

          <div style={{ flex: 1 }} />

          {doc.actionable ? (
            <>
              {/* Yanıt bekleyen: Reddet doğrudan; Kabul → eşleştirme (eşleştirince kabul olur). */}
              <button
                style={{
                  height: 36, padding: '0 16px', borderRadius: 8, fontSize: 12.5, fontWeight: 600,
                  background: '#fee2e2', color: '#991b1b', border: '1px solid #fecaca',
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5,
                  fontFamily: 'inherit',
                }}
                disabled={busy}
                onClick={() => onAnswer([doc], 'RED')}
              >
                <XCircle size={13} />
                Reddet
              </button>
              <button
                style={{
                  height: 36, padding: '0 16px', borderRadius: 8, fontSize: 12.5, fontWeight: 600,
                  background: 'linear-gradient(90deg, #16a34a, #15803d)', color: '#fff', border: 'none',
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5,
                  fontFamily: 'inherit', boxShadow: '0 3px 10px rgba(22,163,74,0.25)',
                }}
                disabled={busy}
                onClick={() => onMatch()}
                title="Eşleştirerek kabul et"
              >
                <CheckCircle size={13} />
                Kabul Et
              </button>
            </>
          ) : canMatch ? (
            /* Kabul edilmiş ama eşleştirilmemiş: sadece eşleştir. */
            <button
              style={{
                height: 36, padding: '0 16px', borderRadius: 8, fontSize: 12.5, fontWeight: 600,
                background: 'linear-gradient(90deg, var(--primary), #0052a3)', color: '#fff',
                border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
                fontFamily: 'inherit', boxShadow: '0 3px 10px rgba(0,102,204,0.25)',
              }}
              onClick={() => { onMatch(); }}
              title="Mal kabul ile eşleştir"
            >
              <ArrowLeftRight size={14} />
              Eşleştir
            </button>
          ) : null}
        </div>
      </div>

      {showHtml && html ? (
        <HtmlViewerModal
          title={doc.no}
          subtitle={`${doc.sender} · ${doc.date} · ${doc.amount}`}
          html={html}
          onClose={() => setShowHtml(false)}
          onDownloadPdf={() => void handleDownload('pdf')}
          onDownloadXml={() => void handleDownload('xml')}
          dl={dl}
        />
      ) : null}
    </div>
  );
}

/* ═══════════════════ Toplu İşlem Çubuğu ═══════════════════ */

function BulkActionBar({
  selectedDocs,
  busy,
  onAnswer,
  onClear,
}: {
  selectedDocs: IncomingDoc[];
  busy: boolean;
  onAnswer: (docs: IncomingDoc[], decision: 'KABUL' | 'RED') => void;
  onClear: () => void;
}) {
  if (selectedDocs.length === 0) return null;

  const totalAmount = selectedDocs.reduce(
    (s, d) => s + parseFloat((d.amount || '0').replace(/[^\d,]/g, '').replace(',', '.') || '0'),
    0,
  );

  return (
    <div style={{
      position: 'sticky',
      bottom: 0,
      zIndex: 100,
      margin: '0 -2px',
      padding: '12px 20px',
      borderRadius: '12px 12px 0 0',
      background: 'linear-gradient(135deg, rgba(0,45,98,0.97), rgba(0,102,204,0.95))',
      color: '#fff',
      display: 'flex',
      alignItems: 'center',
      gap: 14,
      boxShadow: '0 -8px 30px rgba(8,31,72,0.3)',
      animation: 'eb-slide-up 0.2s ease',
    }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span style={{
          width: 28, height: 28, borderRadius: 8, fontSize: 13, fontWeight: 700,
          background: 'rgba(255,255,255,0.18)', display: 'inline-grid', placeItems: 'center',
        }}>
          {selectedDocs.length}
        </span>
        <div>
          <div style={{ fontSize: 12.5, fontWeight: 600 }}>fatura seçildi</div>
          <div className="mono" style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)' }}>
            Toplam: {totalAmount.toLocaleString('tr-TR', { minimumFractionDigits: 2 })} ₺
          </div>
        </div>
      </div>

      <div style={{ flex: 1 }} />

      <button
        onClick={onClear}
        style={{
          height: 32, padding: '0 12px', borderRadius: 7, fontSize: 11.5, fontWeight: 500,
          background: 'rgba(255,255,255,0.1)', color: '#fff', border: '1px solid rgba(255,255,255,0.2)',
          cursor: 'pointer', fontFamily: 'inherit',
        }}
      >
        Seçimi kaldır
      </button>
      <button
        disabled={busy}
        onClick={() => onAnswer(selectedDocs, 'RED')}
        style={{
          height: 34, padding: '0 16px', borderRadius: 8, fontSize: 12, fontWeight: 600,
          background: '#fee2e2', color: '#991b1b', border: 'none',
          cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5,
          fontFamily: 'inherit',
        }}
      >
        <XCircle size={13} />
        Toplu Red
      </button>
      <button
        disabled={busy}
        onClick={() => onAnswer(selectedDocs, 'KABUL')}
        style={{
          height: 34, padding: '0 16px', borderRadius: 8, fontSize: 12, fontWeight: 600,
          background: 'linear-gradient(90deg, #16a34a, #15803d)', color: '#fff', border: 'none',
          cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 5,
          fontFamily: 'inherit', boxShadow: '0 3px 10px rgba(22,163,74,0.3)',
        }}
      >
        <CheckCircle size={13} />
        Toplu Kabul
      </button>
    </div>
  );
}

/* ═══════════════════ Ana Bileşen ═══════════════════ */

export function InboxView() {
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [statusChip, setStatusChip] = useState('all');
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(50);
  const [total, setTotal] = useState(0);

  const [docs, setDocs] = useState<IncomingDoc[]>([]);
  const [matchMap, setMatchMap] = useState<Map<string, MatchRecord>>(new Map());
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [detailDoc, setDetailDoc] = useState<IncomingDoc | null>(null);
  const [matchDoc, setMatchDoc] = useState<IncomingDoc | null>(null);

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

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const t = setTimeout(() => { setDebouncedSearch(search); setPage(1); }, 400);
    return () => clearTimeout(t);
  }, [search]);

  useEffect(() => { setSelected(new Set()); }, [page, pageSize, debouncedSearch]);

  const [answering, setAnswering] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<{ docs: IncomingDoc[]; decision: 'KABUL' | 'RED' } | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);

  const filtered = useMemo(() => {
    return docs.filter((d) => {
      if (statusChip !== 'all' && statusKey(d) !== statusChip) return false;
      return true;
    });
  }, [docs, statusChip]);

  const selectableOnPage = useMemo(() => filtered.filter((d) => d.actionable), [filtered]);
  const selectedDocs = useMemo(() => selectableOnPage.filter((d) => selected.has(d.id)), [selectableOnPage, selected]);
  const allSelectableSelected = selectableOnPage.length > 0 && selectableOnPage.every((d) => selected.has(d.id));
  const pageCount = Math.max(1, Math.ceil(total / pageSize));

  const toggleRow = (id: string) =>
    setSelected((prev) => { const next = new Set(prev); if (next.has(id)) next.delete(id); else next.add(id); return next; });
  const toggleAll = () =>
    setSelected((prev) => selectableOnPage.every((d) => prev.has(d.id)) ? new Set() : new Set(selectableOnPage.map((d) => d.id)));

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

  if (matchDoc) {
    // GİB'den henüz yanıtlanmamış (yanıt bekleyen) fatura eşleştirilirken önce KABUL edilir.
    const needsGibAccept = matchDoc.actionable;
    return (
      <div className="eb-screen">
        <div style={{
          background: '#fff',
          border: '1px solid var(--border)',
          borderRadius: 14,
          boxShadow: 'var(--shadow-card)',
          padding: '12px 16px',
          minHeight: '60vh',
        }}>
          <EInvoiceMatchPanel
            uuid={matchDoc.id}
            needsGibAccept={needsGibAccept}
            onClose={() => setMatchDoc(null)}
            onApplied={() => void load()}
          />
        </div>
      </div>
    );
  }

  return (
    <div className="eb-screen">
      {/* Filter bar */}
      <div className="filter-bar">
        <div className="input-wrap">
          <Search />
          <input
            className="input"
            placeholder="Gönderen ünvanı ile GİB'de ara…"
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
              ) : c.label}
            </button>
          ))}
        </div>
        <div style={{ marginLeft: 'auto' }}>
          <button className="btn" onClick={() => void load()} disabled={loading} style={{ height: 30, padding: '0 10px', fontSize: 11 }}>
            {loading ? <Loader2 className="animate-spin" /> : <RefreshCw />}
            Yenile
          </button>
        </div>
      </div>

      {notice ? (
        <div style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '12px 16px', borderRadius: 10,
          background: 'rgba(0,168,232,0.06)', border: '1px solid rgba(0,102,204,0.20)', fontSize: 12.5, color: 'var(--ink-2)',
        }}>
          <Info size={15} style={{ color: 'var(--primary)', flexShrink: 0 }} />
          {notice}
        </div>
      ) : null}

      {result ? (
        <div style={{
          padding: '12px 16px', borderRadius: 10, fontSize: 13, fontWeight: 500,
          background: result.kind === 'ok' ? 'var(--success-soft)' : 'var(--danger-soft)',
          color: result.kind === 'ok' ? '#15803d' : '#991b1b',
          display: 'flex', alignItems: 'center', gap: 8,
        }}>
          {result.kind === 'ok' ? <CheckCircle size={15} /> : <AlertCircle size={15} />}
          {result.text}
        </div>
      ) : null}

      <div className="dense-table-wrap">
        <div className="dt-toolbar">
          <span style={{ fontSize: 11, color: 'var(--ink-3)' }}>
            Yalnız <strong style={{ color: 'var(--ink-2)' }}>TİCARİ</strong> faturalar yanıt bekler; TEMEL faturalar kaydedilir.
          </span>
        </div>

        <div className="table-scroll" style={{ maxHeight: 'calc(100vh - 250px)', overflowY: 'auto' }}>
          <table className="dense eb-sticky-head">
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
                <th style={{ width: 28 }} />
                <th>BELGE NO</th>
                <th>TARİH</th>
                <th>GÖNDEREN</th>
                <th>TİP</th>
                <th style={{ textAlign: 'right' }}>TUTAR</th>
                <th>SÜRE</th>
                <th>DURUM</th>
                <th>AKSİYON</th>
              </tr>
            </thead>
            {filtered.map((d) => {
              const m = matchMap.get(d.id);
              const isWaiting = statusKey(d) === 'waiting';
              const isCritical = d.remainingVariant === 'critical' && isWaiting;
              // Eşleştirilebilir: henüz eşleştirilmemiş ve reddedilmemiş her fatura
              // (yanıt bekleyen de, daha önce kabul edilmiş olan da).
              const canMatch = !m && statusKey(d) !== 'rejected';

              return (
                <tbody key={d.id}>
                  <tr
                    style={{
                      ...(isCritical ? { borderLeft: '3px solid var(--error)' } : isWaiting ? { borderLeft: '3px solid var(--warning)' } : { borderLeft: '3px solid transparent' }),
                    }}
                  >
                    <td>
                      <button
                        className={['checkbox', selected.has(d.id) ? 'on' : ''].filter(Boolean).join(' ')}
                        onClick={(e) => { e.stopPropagation(); toggleRow(d.id); }}
                        disabled={!d.actionable}
                        title={d.actionable ? 'Seç' : 'Bu belge yanıt beklemiyor'}
                        style={!d.actionable ? { opacity: 0.3, cursor: 'not-allowed' } : undefined}
                      />
                    </td>
                    <td>
                      <button
                        onClick={() => setDetailDoc(d)}
                        style={{
                          width: 24, height: 24, borderRadius: 7, border: '1px solid var(--border-soft)',
                          background: '#fff', color: 'var(--ink-3)',
                          cursor: 'pointer', display: 'inline-grid', placeItems: 'center', padding: 0,
                          fontFamily: 'inherit', transition: 'all 0.15s ease',
                        }}
                        title="Detayı aç"
                      >
                        <ChevronRight style={{ width: 12, height: 12 }} />
                      </button>
                    </td>
                    <td>
                      <button
                        onClick={() => setDetailDoc(d)}
                        style={{ background: 'none', border: 'none', cursor: 'pointer', padding: 0, fontFamily: 'inherit' }}
                      >
                        <strong className="mono" style={{ color: 'var(--primary)', fontSize: 11.5 }}>{d.no}</strong>
                      </button>
                    </td>
                    <td className="mono" style={{ color: 'var(--ink-2)', fontSize: 11 }}>{d.date}</td>
                    <td>
                      <div style={{ lineHeight: 1.15 }}>
                        <div style={{ color: 'var(--ink)', fontWeight: 500, fontSize: 11.5 }}>{d.sender}</div>
                        <div className="mono" style={{ fontSize: 10, color: 'var(--ink-4)' }}>VKN {d.vkn}</div>
                      </div>
                    </td>
                    <td>
                      <span className={`pill ${d.typePill}`}>{d.type}</span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <span className="mono" style={{ fontWeight: 700, fontSize: 12 }}>{d.amount}</span>
                    </td>
                    <td>
                      {d.remaining ? (
                        <span
                          className="mono"
                          style={{
                            color: remainingColor[d.remainingVariant],
                            fontWeight: d.remainingVariant === 'critical' ? 700 : d.remainingVariant === 'warning' ? 600 : 400,
                            fontSize: 11,
                          }}
                        >
                          {d.remaining}
                        </span>
                      ) : (
                        <span style={{ fontSize: 10.5, color: 'var(--ink-4)' }}>—</span>
                      )}
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                        <StatusBadge status={d.status} />
                        {(() => {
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
                            <span style={{
                              fontSize: 10, fontWeight: 600, padding: '1px 6px', borderRadius: 4,
                              background: c.bg, color: c.fg, border: `1px solid ${c.border}`,
                            }}>
                              {c.label}
                            </span>
                          );
                        })()}
                      </div>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
                        {d.actionable ? (
                          <>
                            {/* Yanıt bekleyen: Kabul → eşleştirme ekranı (eşleştirince kabul olur). Red → doğrudan. */}
                            <button
                              style={{
                                height: 28, padding: '0 10px', borderRadius: 7, fontSize: 11, fontWeight: 600,
                                background: 'linear-gradient(90deg, #16a34a, #15803d)', color: '#fff', border: 'none',
                                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: 'inherit',
                                boxShadow: '0 2px 6px rgba(22,163,74,0.2)',
                              }}
                              disabled={busy}
                              onClick={() => setMatchDoc(d)}
                              title="Eşleştirerek kabul et"
                            >
                              <Check style={{ width: 11, height: 11 }} />
                              Kabul
                            </button>
                            <button
                              style={{
                                height: 28, padding: '0 10px', borderRadius: 7, fontSize: 11, fontWeight: 600,
                                background: '#fee2e2', color: '#991b1b', border: '1px solid #fecaca',
                                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: 'inherit',
                              }}
                              disabled={answering === d.id || busy}
                              onClick={() => askAnswer([d], 'RED')}
                              title="Bu faturayı reddet"
                            >
                              <X style={{ width: 11, height: 11 }} />
                              Red
                            </button>
                          </>
                        ) : canMatch ? (
                          /* Kabul edilmiş ama eşleştirilmemiş: sadece eşleştir. */
                          <button
                            style={{
                              height: 28, padding: '0 10px', borderRadius: 7, fontSize: 11, fontWeight: 600,
                              background: 'var(--primary-soft)', color: 'var(--primary)', border: '1px solid rgba(0,102,204,0.2)',
                              cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: 'inherit',
                            }}
                            onClick={() => setMatchDoc(d)}
                            title="Mal kabul ile eşleştir"
                          >
                            <ArrowLeftRight style={{ width: 11, height: 11 }} />
                            Eşleştir
                          </button>
                        ) : null}
                        <button
                          className="btn"
                          style={{ height: 28, padding: '0 8px', fontSize: 10.5 }}
                          onClick={() => setDetailDoc(d)}
                          title="Fatura detayını aç"
                        >
                          <Eye size={11} />
                        </button>
                      </div>
                    </td>
                  </tr>
                </tbody>
              );
            })}
            {loading ? (
              <tbody>
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: 28, color: 'var(--ink-3)' }}>
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: 8 }}>
                      <Loader2 className="animate-spin" /> Gelen belgeler yükleniyor…
                    </span>
                  </td>
                </tr>
              </tbody>
            ) : filtered.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: 40, color: 'var(--ink-3)' }}>
                    <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
                      <FileText size={32} style={{ color: 'var(--ink-4)' }} />
                      <div style={{ fontSize: 13, fontWeight: 500 }}>
                        {notice ? 'Görüntülenecek belge yok.' : 'Filtreye uygun gelen belge bulunamadı.'}
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--ink-4)' }}>
                        Farklı bir filtre seçin veya sayfayı yenileyin.
                      </div>
                    </div>
                  </td>
                </tr>
              </tbody>
            ) : null}
          </table>
        </div>

        <div className="dt-foot">
          <span>
            Bu sayfada <strong style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{filtered.length}</strong> belge
            {selectedDocs.length ? (
              <> · seçili: <strong style={{ color: 'var(--primary)' }}>{selectedDocs.length}</strong></>
            ) : null}
            <span style={{ color: 'var(--ink-4)' }}> · toplam {total} kayıt</span>
          </span>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <span>Sayfa başı:</span>
            <select
              className="select"
              style={{ height: 26, padding: '0 22px 0 8px', fontSize: 11 }}
              value={pageSize}
              onChange={(e) => { setPageSize(Number(e.target.value)); setPage(1); }}
            >
              {PAGE_SIZES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
            <div className="pager">
              <button className="mini-ico" disabled={page <= 1 || loading} onClick={() => setPage((p) => Math.max(1, p - 1))}>‹</button>
              <span style={{ fontSize: 11, color: 'var(--ink-3)', padding: '0 6px' }}>{page} / {pageCount}</span>
              <button className="mini-ico" disabled={page >= pageCount || loading} onClick={() => setPage((p) => Math.min(pageCount, p + 1))}>›</button>
            </div>
          </div>
        </div>
      </div>

      {/* Toplu işlem çubuğu */}
      <BulkActionBar
        selectedDocs={selectedDocs}
        busy={busy}
        onAnswer={askAnswer}
        onClear={() => setSelected(new Set())}
      />

      {/* Detay modalı */}
      {detailDoc && (
        <DetailModal
          doc={detailDoc}
          matchMap={matchMap}
          onAnswer={(docsToAnswer, decision) => { setDetailDoc(null); askAnswer(docsToAnswer, decision); }}
          busy={busy}
          canMatch={!matchMap.has(detailDoc.id) && statusKey(detailDoc) !== 'rejected'}
          onMatch={() => { const d = detailDoc; setDetailDoc(null); setMatchDoc(d); }}
          onClose={() => setDetailDoc(null)}
        />
      )}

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
