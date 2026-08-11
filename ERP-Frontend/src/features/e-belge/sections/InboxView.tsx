import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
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
  Inbox,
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

const ROW_HEIGHT = 38;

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
          padding: '20px 24px',
          background: 'linear-gradient(135deg, #002d62 0%, #003d82 40%, #0066cc 100%)',
          color: '#fff',
          display: 'flex', alignItems: 'flex-start', gap: 16,
          position: 'relative', overflow: 'hidden',
        }}>
          <div style={{
            position: 'absolute', top: -40, right: -40,
            width: 140, height: 140, borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(255,255,255,0.06) 0%, transparent 70%)',
            pointerEvents: 'none',
          }} />
          <div style={{
            position: 'absolute', bottom: -20, left: '30%',
            width: 100, height: 100, borderRadius: '50%',
            background: 'radial-gradient(circle, rgba(255,255,255,0.03) 0%, transparent 70%)',
            pointerEvents: 'none',
          }} />
          <div style={{ flex: 1, minWidth: 0, position: 'relative' }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              <span className="mono" style={{ fontSize: 17, fontWeight: 700, letterSpacing: '-0.02em' }}>
                {header?.invoice_no || doc.no}
              </span>
              <span style={{
                fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 999,
                background: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.9)',
                backdropFilter: 'blur(4px)',
              }}>{doc.type}</span>
              <span style={{
                fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 999,
                background: 'rgba(255,255,255,0.12)', color: 'rgba(255,255,255,0.9)',
                backdropFilter: 'blur(4px)',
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
            <div style={{ marginTop: 8, fontSize: 12.5, color: 'rgba(255,255,255,0.85)', display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>
              <span style={{ fontWeight: 600, color: '#fff' }}>{header?.supplier_name || doc.sender}</span>
              <span style={{ color: 'rgba(255,255,255,0.35)' }}>|</span>
              <span className="mono" style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)' }}>VKN {doc.vkn}</span>
              <span style={{ color: 'rgba(255,255,255,0.35)' }}>|</span>
              <span className="mono" style={{ fontSize: 11, color: 'rgba(255,255,255,0.7)' }}>{header?.issue_date || doc.date}</span>
            </div>
          </div>
          <div style={{ textAlign: 'right', flexShrink: 0, position: 'relative' }}>
            <div style={{ fontSize: 9, fontWeight: 700, letterSpacing: '0.08em', textTransform: 'uppercase' as const, color: 'rgba(255,255,255,0.5)' }}>
              ÖDENECEK
            </div>
            <div className="mono" style={{ fontSize: 24, fontWeight: 700, letterSpacing: '-0.5px', marginTop: 2 }}>
              {header?.payable_amount ? money(header.payable_amount) : doc.amount}
            </div>
          </div>
          <button
            onClick={onClose}
            style={{
              width: 30, height: 30, borderRadius: 8, flexShrink: 0,
              background: 'rgba(255,255,255,0.1)', border: '1px solid rgba(255,255,255,0.15)',
              color: 'rgba(255,255,255,0.8)', cursor: 'pointer', display: 'grid', placeItems: 'center',
              transition: 'background 0.15s, color 0.15s',
              position: 'relative',
            }}
            title="Kapat (Esc)"
            onMouseEnter={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.2)'; e.currentTarget.style.color = '#fff'; }}
            onMouseLeave={(e) => { e.currentTarget.style.background = 'rgba(255,255,255,0.1)'; e.currentTarget.style.color = 'rgba(255,255,255,0.8)'; }}
          >
            <X size={15} />
          </button>
        </div>

        {/* Özet çubuğu */}
        {!loading && (lines.length > 0 || matchStatus) && (
          <div style={{
            padding: '0 24px', display: 'flex', alignItems: 'center', gap: 0,
            borderBottom: '1px solid var(--border-soft)', background: '#fff',
            fontSize: 11.5, color: 'var(--ink-3)', flexWrap: 'wrap',
          }}>
            <div style={{
              padding: '9px 14px 9px 0', display: 'flex', alignItems: 'center', gap: 5,
              borderRight: '1px solid var(--border-soft)',
            }}>
              <FileText size={12} style={{ color: 'var(--primary)' }} />
              <strong style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{lines.length}</strong> kalem
            </div>
            {header?.tax_amount && (
              <div style={{
                padding: '9px 14px', display: 'flex', alignItems: 'center', gap: 5,
                borderRight: '1px solid var(--border-soft)',
              }}>
                KDV: <strong className="mono" style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{money(header.tax_amount)}</strong>
              </div>
            )}
            <div style={{ padding: '9px 14px', display: 'flex', alignItems: 'center', gap: 6 }}>
              <StatusBadge status={doc.status} />
              {doc.remaining && doc.remainingVariant !== 'muted' && (
                <span className="mono" style={{
                  color: remainingColor[doc.remainingVariant],
                  fontWeight: doc.remainingVariant === 'critical' ? 700 : 500,
                  fontSize: 11,
                }}>
                  {doc.remaining}
                </span>
              )}
            </div>
            {matchStatus && (
              <div style={{
                padding: '9px 0 9px 14px', marginLeft: 'auto',
                display: 'flex', alignItems: 'center', gap: 4,
              }}>
                <span style={{
                  fontSize: 10, fontWeight: 600, padding: '2px 8px', borderRadius: 999,
                  background: 'rgba(52,211,153,0.08)', color: '#059669',
                  border: '1px solid rgba(52,211,153,0.2)',
                  display: 'inline-flex', alignItems: 'center', gap: 4,
                }}>
                  <Check size={10} />
                  {matchStatus.status === 'reconciled' || matchStatus.status === 'reconciled_adjusted' ? 'Eşleştirildi' :
                    matchStatus.status === 'created' ? 'Oluşturuldu' :
                      matchStatus.status === 'direct_accepted' ? 'Doğrudan Kabul' : matchStatus.status}
                </span>
              </div>
            )}
          </div>
        )}

        {/* Gövde — kaydırılabilir */}
        <div style={{ flex: 1, overflow: 'auto', background: '#f8fafc' }}>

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
                  boxShadow: '0 1px 3px rgba(0,0,0,0.04), 0 4px 12px rgba(0,0,0,0.02)',
                }}>
                  <div style={{
                    padding: '11px 16px', borderBottom: '1px solid var(--border-soft)',
                    fontSize: 12, fontWeight: 600, color: 'var(--ink-2)',
                    display: 'flex', alignItems: 'center', gap: 8,
                    background: 'linear-gradient(180deg, #fff, rgba(248,250,252,0.5))',
                  }}>
                    <div style={{
                      width: 24, height: 24, borderRadius: 6,
                      background: 'rgba(0,102,204,0.06)', display: 'grid', placeItems: 'center',
                    }}>
                      <FileText size={12} style={{ color: 'var(--primary)' }} />
                    </div>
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
          padding: '14px 24px',
          borderTop: '1px solid var(--border-soft)',
          background: 'linear-gradient(180deg, rgba(248,250,252,0.5), #fff)',
          display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap',
        }}>
          <div style={{ display: 'flex', gap: 5, alignItems: 'center' }}>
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
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {/* Yanıt bekleyen: Reddet doğrudan; Kabul → eşleştirme (eşleştirince kabul olur). */}
              <button
                style={{
                  height: 36, padding: '0 18px', borderRadius: 9, fontSize: 12.5, fontWeight: 600,
                  background: '#fff', color: '#dc2626', border: '1px solid rgba(239,68,68,0.25)',
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
                  fontFamily: 'inherit', transition: 'all 0.15s ease',
                }}
                disabled={busy}
                onClick={() => onAnswer([doc], 'RED')}
                onMouseEnter={(e) => { e.currentTarget.style.background = '#fef2f2'; e.currentTarget.style.borderColor = 'rgba(239,68,68,0.4)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.background = '#fff'; e.currentTarget.style.borderColor = 'rgba(239,68,68,0.25)'; }}
              >
                <XCircle size={13} />
                Reddet
              </button>
              <button
                style={{
                  height: 36, padding: '0 20px', borderRadius: 9, fontSize: 12.5, fontWeight: 600,
                  background: 'linear-gradient(135deg, #16a34a, #15803d)', color: '#fff', border: 'none',
                  cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
                  fontFamily: 'inherit', boxShadow: '0 2px 8px rgba(22,163,74,0.3), 0 1px 2px rgba(22,163,74,0.2)',
                  transition: 'all 0.15s ease',
                }}
                disabled={busy}
                onClick={() => onMatch()}
                title="Eşleştirerek kabul et"
                onMouseEnter={(e) => { e.currentTarget.style.boxShadow = '0 4px 14px rgba(22,163,74,0.35), 0 1px 3px rgba(22,163,74,0.25)'; }}
                onMouseLeave={(e) => { e.currentTarget.style.boxShadow = '0 2px 8px rgba(22,163,74,0.3), 0 1px 2px rgba(22,163,74,0.2)'; }}
              >
                <CheckCircle size={13} />
                Kabul Et
              </button>
            </div>
          ) : canMatch ? (
            /* Kabul edilmiş ama eşleştirilmemiş: sadece eşleştir. */
            <button
              style={{
                height: 36, padding: '0 20px', borderRadius: 9, fontSize: 12.5, fontWeight: 600,
                background: 'linear-gradient(135deg, var(--primary), #0052a3)', color: '#fff',
                border: 'none', cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 6,
                fontFamily: 'inherit', boxShadow: '0 2px 8px rgba(0,102,204,0.3), 0 1px 2px rgba(0,102,204,0.2)',
                transition: 'all 0.15s ease',
              }}
              onClick={() => { onMatch(); }}
              title="Mal kabul ile eşleştir"
              onMouseEnter={(e) => { e.currentTarget.style.boxShadow = '0 4px 14px rgba(0,102,204,0.35), 0 1px 3px rgba(0,102,204,0.25)'; }}
              onMouseLeave={(e) => { e.currentTarget.style.boxShadow = '0 2px 8px rgba(0,102,204,0.3), 0 1px 2px rgba(0,102,204,0.2)'; }}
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
  const [pageSize, setPageSize] = useState(0); // 0 = henüz hesaplanmadı
  const [total, setTotal] = useState(0);
  const tableWrapRef = useRef<HTMLDivElement>(null);

  // Viewport'a sığan satır sayısını otomatik hesapla
  useEffect(() => {
    function calc() {
      const el = tableWrapRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      // toolbar (~40px) + footer (~40px) + biraz margin = toplam ~120px
      const available = window.innerHeight - rect.top - 120;
      const rows = Math.max(5, Math.floor(available / ROW_HEIGHT));
      setPageSize(rows);
    }
    // İlk hesaplama için kısa bir gecikme (DOM hazır olsun)
    const t = setTimeout(calc, 50);
    window.addEventListener('resize', calc);
    return () => { clearTimeout(t); window.removeEventListener('resize', calc); };
  }, []);

  const [docs, setDocs] = useState<IncomingDoc[]>([]);
  const [matchMap, setMatchMap] = useState<Map<string, MatchRecord>>(new Map());
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<string | null>(null);
  const [result, setResult] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [detailDoc, setDetailDoc] = useState<IncomingDoc | null>(null);
  const [matchDoc, setMatchDoc] = useState<IncomingDoc | null>(null);

  // Cari oluşturma ekranından ?match=<uuid> ile dönünce ilgili faturanın eşleştirmesini aç.
  const searchParams = useSearchParams();
  const pathname = usePathname();
  const router = useRouter();

  const load = useCallback(async () => {
    if (pageSize === 0) return; // Henüz viewport hesaplanmadı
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

  // Cari oluşturulup ?match=<uuid> ile dönüldüyse: fatura yüklenince eşleştirmeyi aç, param'ı temizle.
  const matchParam = searchParams.get('match');
  useEffect(() => {
    if (!matchParam || loading) return;
    const doc = docs.find((d) => d.id === matchParam);
    if (doc) setMatchDoc(doc);
    router.replace(pathname);
  }, [matchParam, loading, docs, router, pathname]);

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

  const statusCounts = useMemo(() => {
    const counts: Record<string, number> = { all: docs.length, waiting: 0, accepted: 0, rejected: 0 };
    docs.forEach((d) => { const key = statusKey(d); if (key in counts) counts[key]++; });
    return counts;
  }, [docs]);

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
      <div className="eb-screen" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'auto' }}>
        <div style={{
          background: '#fff',
          border: '1px solid var(--border-soft)',
          borderRadius: 16,
          boxShadow: '0 4px 20px rgba(0,0,0,0.03)',
          padding: '16px 20px',
          flex: 1,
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
    <div className="eb-screen" style={{ display: 'flex', flexDirection: 'column', flex: 1, minHeight: 0, overflow: 'hidden' }}>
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
              {statusCounts[c.key] != null && (
                <span style={{
                  marginLeft: 5, fontSize: 10, fontWeight: 700, lineHeight: 1,
                  minWidth: 18, height: 18, borderRadius: 9,
                  display: 'inline-flex', alignItems: 'center', justifyContent: 'center',
                  padding: '0 5px',
                  background: statusChip === c.key ? 'rgba(0,102,204,0.12)' : 'rgba(0,0,0,0.05)',
                  color: statusChip === c.key ? 'var(--primary)' : 'var(--ink-4)',
                  transition: 'all 0.15s ease',
                }}>
                  {statusCounts[c.key]}
                </span>
              )}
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
          display: 'flex', alignItems: 'center', gap: 12, padding: '14px 18px', borderRadius: 12,
          background: 'linear-gradient(135deg, rgba(0,168,232,0.05), rgba(0,102,204,0.03))',
          border: '1px solid rgba(0,102,204,0.12)', fontSize: 12.5, color: 'var(--ink-2)',
          boxShadow: '0 1px 4px rgba(0,102,204,0.04)',
          animation: 'eb-modal-fade 0.3s ease',
        }}>
          <div style={{
            width: 30, height: 30, borderRadius: 8, flexShrink: 0,
            background: 'rgba(0,102,204,0.07)', display: 'grid', placeItems: 'center',
          }}>
            <Info size={14} style={{ color: 'var(--primary)' }} />
          </div>
          <span style={{ flex: 1 }}>{notice}</span>
        </div>
      ) : null}

      {result ? (
        <div style={{
          padding: '14px 18px', borderRadius: 12, fontSize: 13, fontWeight: 500,
          background: result.kind === 'ok'
            ? 'linear-gradient(135deg, rgba(22,163,74,0.06), rgba(21,128,61,0.03))'
            : 'linear-gradient(135deg, rgba(239,68,68,0.06), rgba(220,38,38,0.03))',
          border: result.kind === 'ok' ? '1px solid rgba(22,163,74,0.12)' : '1px solid rgba(239,68,68,0.12)',
          color: result.kind === 'ok' ? '#15803d' : '#991b1b',
          display: 'flex', alignItems: 'center', gap: 12,
          boxShadow: result.kind === 'ok' ? '0 1px 4px rgba(22,163,74,0.04)' : '0 1px 4px rgba(239,68,68,0.04)',
          animation: 'eb-modal-fade 0.3s ease',
        }}>
          <div style={{
            width: 30, height: 30, borderRadius: 8, flexShrink: 0,
            background: result.kind === 'ok' ? 'rgba(22,163,74,0.08)' : 'rgba(239,68,68,0.08)',
            display: 'grid', placeItems: 'center',
          }}>
            {result.kind === 'ok' ? <CheckCircle size={14} /> : <AlertCircle size={14} />}
          </div>
          <span style={{ flex: 1 }}>{result.text}</span>
          <button
            onClick={() => setResult(null)}
            style={{
              width: 26, height: 26, borderRadius: 7, border: 'none',
              background: 'transparent', color: 'inherit', cursor: 'pointer',
              display: 'grid', placeItems: 'center', opacity: 0.4,
              flexShrink: 0, transition: 'opacity 0.15s',
            }}
            title="Kapat"
            onMouseEnter={(e) => { e.currentTarget.style.opacity = '0.8'; }}
            onMouseLeave={(e) => { e.currentTarget.style.opacity = '0.4'; }}
          >
            <X size={14} />
          </button>
        </div>
      ) : null}

      <div ref={tableWrapRef} style={{ background: '#fff', borderRadius: 16, border: '1px solid var(--border-soft)', boxShadow: '0 4px 20px rgba(0,0,0,0.03)', overflow: 'hidden', display: 'flex', flexDirection: 'column', flex: 1 }}>
        <div style={{ padding: '10px 20px', borderBottom: '1px solid var(--border-soft)', background: '#f8fafc', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}>
          <span style={{ fontSize: 11.5, color: 'var(--ink-3)', fontWeight: 500 }}>
            Yalnız <strong style={{ color: 'var(--ink-2)' }}>TİCARİ</strong> faturalar yanıt bekler; TEMEL faturalar kaydedilir.
          </span>
          {selectedDocs.length > 0 && (
            <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--primary)' }}>
              {selectedDocs.length} belge seçili
            </span>
          )}
        </div>

        <div>
          <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left' }}>
            <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: 'rgba(248,250,252,0.95)', backdropFilter: 'blur(8px)' }}>
              <tr>
                <th style={{ width: 44, padding: '12px 16px', borderBottom: '1px solid var(--border-soft)' }}>
                  <button
                    className={['checkbox', allSelectableSelected ? 'on' : ''].filter(Boolean).join(' ')}
                    onClick={toggleAll}
                    disabled={selectableOnPage.length === 0}
                    title={allSelectableSelected ? 'Seçimi kaldır' : 'Yanıt bekleyenlerin tümünü seç'}
                    style={{ transform: 'scale(1.1)' }}
                  />
                </th>
                <th style={{ padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--ink-4)', borderBottom: '1px solid var(--border-soft)' }}>BELGE & TARİH</th>
                <th style={{ padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--ink-4)', borderBottom: '1px solid var(--border-soft)' }}>GÖNDEREN</th>
                <th style={{ padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--ink-4)', borderBottom: '1px solid var(--border-soft)' }}>TUTAR & TİP</th>
                <th style={{ padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--ink-4)', borderBottom: '1px solid var(--border-soft)' }}>SÜRE</th>
                <th style={{ padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--ink-4)', borderBottom: '1px solid var(--border-soft)' }}>DURUM</th>
                <th style={{ padding: '8px 12px', fontSize: 10, fontWeight: 600, color: 'var(--ink-4)', borderBottom: '1px solid var(--border-soft)', textAlign: 'right' }}>İŞLEM</th>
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
                    onClick={() => setDetailDoc(d)}
                    style={{
                      background: '#fff',
                      borderBottom: '1px solid var(--border-soft)',
                      transition: 'background 0.1s ease',
                      cursor: 'pointer',
                    }}
                    onMouseEnter={(e) => { e.currentTarget.style.background = '#f8fafc'; }}
                    onMouseLeave={(e) => { e.currentTarget.style.background = '#fff'; }}
                  >
                    <td style={{ padding: '6px 12px', position: 'relative' }} onClick={(e) => e.stopPropagation()}>
                      {isWaiting && (
                        <div style={{ position: 'absolute', left: 0, top: 0, bottom: 0, width: 3, background: isCritical ? 'var(--error)' : 'var(--warning)' }} />
                      )}
                      <button
                        className={['checkbox', selected.has(d.id) ? 'on' : ''].filter(Boolean).join(' ')}
                        onClick={(e) => { e.stopPropagation(); toggleRow(d.id); }}
                        disabled={!d.actionable}
                        title={d.actionable ? 'Seç' : 'Bu belge yanıt beklemiyor'}
                        style={!d.actionable ? { opacity: 0.3, cursor: 'not-allowed' } : {}}
                      />
                    </td>
                    <td style={{ padding: '6px 12px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span className="mono" style={{ color: 'var(--primary)', fontSize: 12, fontWeight: 600 }}>{d.no}</span>
                        <span className="mono" style={{ color: 'var(--ink-4)', fontSize: 10.5 }}>{d.date}</span>
                      </div>
                    </td>
                    <td style={{ padding: '6px 12px' }}>
                      <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                        <span style={{ color: 'var(--ink)', fontWeight: 500, fontSize: 12, maxWidth: 220, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }} title={d.sender}>{d.sender}</span>
                        <span className="mono" style={{ fontSize: 10, color: 'var(--ink-4)' }}>VKN {d.vkn}</span>
                      </div>
                    </td>
                    <td style={{ padding: '6px 12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <span className="mono" style={{ fontWeight: 600, fontSize: 12, color: 'var(--ink)' }}>{d.amount}</span>
                        <span style={{
                          fontSize: 9, fontWeight: 600, padding: '1px 5px', borderRadius: 4,
                          background: d.type === 'e-Fatura' ? 'rgba(59,130,246,0.1)' : 'rgba(139,92,246,0.1)',
                          color: d.type === 'e-Fatura' ? '#2563eb' : '#7c3aed',
                        }}>
                          {d.type}
                        </span>
                      </div>
                    </td>
                    <td style={{ padding: '6px 12px' }}>
                      {d.remaining ? (
                        <span className="mono" style={{ color: remainingColor[d.remainingVariant], fontWeight: d.remainingVariant === 'critical' ? 700 : d.remainingVariant === 'warning' ? 600 : 400, fontSize: 11 }}>
                          {d.remaining}
                        </span>
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--ink-4)' }}>—</span>
                      )}
                    </td>
                    <td style={{ padding: '6px 12px' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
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
                    <td style={{ padding: '6px 12px', textAlign: 'right' }} onClick={(e) => e.stopPropagation()}>
                      <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'flex-end' }}>
                        {d.actionable ? (
                          <>
                            <button
                              style={{
                                height: 26, padding: '0 10px', borderRadius: 6, fontSize: 11, fontWeight: 600,
                                background: '#16a34a', color: '#fff', border: 'none',
                                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: 'inherit',
                              }}
                              disabled={busy}
                              onClick={() => setMatchDoc(d)}
                              title="Eşleştirerek kabul et"
                            >
                              <CheckCircle size={12} />
                              Kabul
                            </button>
                            <button
                              style={{
                                height: 26, padding: '0 10px', borderRadius: 6, fontSize: 11, fontWeight: 600,
                                background: '#fff', color: '#dc2626', border: '1px solid rgba(239,68,68,0.3)',
                                cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: 'inherit',
                              }}
                              disabled={answering === d.id || busy}
                              onClick={() => askAnswer([d], 'RED')}
                              title="Bu faturayı reddet"
                            >
                              {answering === d.id ? <Loader2 size={12} className="animate-spin" /> : <XCircle size={12} />}
                              Red
                            </button>
                          </>
                        ) : canMatch ? (
                          <button
                            style={{
                              height: 26, padding: '0 10px', borderRadius: 6, fontSize: 11, fontWeight: 600,
                              background: '#f8fafc', color: 'var(--primary)', border: '1px solid var(--border-soft)',
                              cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4, fontFamily: 'inherit',
                            }}
                            onClick={() => setMatchDoc(d)}
                            title="Mal kabul ile eşleştir"
                          >
                            <ArrowLeftRight size={12} />
                            Eşleştir
                          </button>
                        ) : null}
                        <button
                          style={{
                            height: 26, width: 26, borderRadius: 6, background: '#fff', color: 'var(--ink-3)', border: '1px solid var(--border-soft)',
                            cursor: 'pointer', display: 'grid', placeItems: 'center',
                          }}
                          onClick={() => setDetailDoc(d)}
                          title="Fatura detayını aç"
                        >
                          <Eye size={13} />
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
                  <td colSpan={10} style={{ textAlign: 'center', padding: '48px 28px', color: 'var(--ink-3)' }}>
                    <div style={{
                      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 10,
                      animation: 'eb-modal-fade 0.3s ease',
                    }}>
                      <Loader2 className="animate-spin" style={{ width: 22, height: 22, color: 'var(--primary)', opacity: 0.6 }} />
                      <span style={{ fontSize: 12.5, color: 'var(--ink-3)' }}>Gelen belgeler yükleniyor...</span>
                    </div>
                  </td>
                </tr>
              </tbody>
            ) : filtered.length === 0 ? (
              <tbody>
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: '56px 40px', color: 'var(--ink-3)' }}>
                    <div style={{
                      display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 14,
                      animation: 'eb-modal-fade 0.4s ease',
                    }}>
                      <div style={{
                        width: 56, height: 56, borderRadius: 16,
                        background: 'linear-gradient(135deg, rgba(0,102,204,0.06), rgba(0,102,204,0.02))',
                        border: '1px solid rgba(0,102,204,0.08)',
                        display: 'grid', placeItems: 'center',
                      }}>
                        <Inbox size={24} style={{ color: 'var(--ink-4)' }} />
                      </div>
                      <div>
                        <div style={{ fontSize: 14, fontWeight: 600, color: 'var(--ink-2)', marginBottom: 4 }}>
                          {notice ? 'Görüntülenecek belge yok' : 'Filtreye uygun belge bulunamadı'}
                        </div>
                        <div style={{ fontSize: 12, color: 'var(--ink-4)', lineHeight: 1.5 }}>
                          {notice
                            ? 'e-Belge entegratör bağlantınızı kontrol edin.'
                            : 'Farklı bir filtre seçin veya arama terimini değiştirin.'}
                        </div>
                      </div>
                    </div>
                  </td>
                </tr>
              </tbody>
            ) : null}
          </table>
        </div>

        <div style={{ padding: '10px 20px', background: '#fff', borderTop: '1px solid var(--border-soft)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', borderBottomLeftRadius: 16, borderBottomRightRadius: 16 }}>
          <span style={{ fontSize: 11.5, color: 'var(--ink-3)' }}>
            <strong style={{ color: 'var(--ink-2)', fontWeight: 600 }}>{filtered.length}</strong> belge
            {selectedDocs.length > 0 && (
              <> · seçili: <strong style={{ color: 'var(--primary)' }}>{selectedDocs.length}</strong></>
            )}
            <span style={{ color: 'var(--ink-4)' }}> · toplam {total}</span>
          </span>
          {pageCount > 1 && (
            <div style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
              <button
                style={{ width: 28, height: 28, borderRadius: 6, border: '1px solid var(--border-soft)', background: '#fff', cursor: 'pointer', display: 'grid', placeItems: 'center', color: 'var(--ink-2)', opacity: page <= 1 || loading ? 0.4 : 1 }}
                disabled={page <= 1 || loading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
              >
                <ChevronRight size={14} style={{ transform: 'rotate(180deg)' }} />
              </button>
              <span style={{ fontSize: 11.5, color: 'var(--ink-2)', fontWeight: 500, padding: '0 6px' }}>{page} / {pageCount}</span>
              <button
                style={{ width: 28, height: 28, borderRadius: 6, border: '1px solid var(--border-soft)', background: '#fff', cursor: 'pointer', display: 'grid', placeItems: 'center', color: 'var(--ink-2)', opacity: page >= pageCount || loading ? 0.4 : 1 }}
                disabled={page >= pageCount || loading}
                onClick={() => setPage((p) => Math.min(pageCount, p + 1))}
              >
                <ChevronRight size={14} />
              </button>
            </div>
          )}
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
