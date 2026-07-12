import { useEffect, useState } from 'react';
import { Check, Download, FileCode, FileText, Loader2, X } from 'lucide-react';
import type { IncomingDoc } from '../types';
import { Pill } from './primitives';
import { EbPortal, HtmlViewerModal } from './EbOverlays';
import { answerIncoming, downloadDocFile, fetchIncomingDetail, fetchIncomingHtml, type DrawerDetail } from '../services/ebelgeApi';

export function IncomingDrawer({
  doc,
  onClose,
  onAnswered,
}: {
  doc: IncomingDoc | null;
  onClose: () => void;
  onAnswered: () => void;
}) {
  const [detail, setDetail] = useState<DrawerDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [html, setHtml] = useState<string | null>(null);
  const [htmlLoading, setHtmlLoading] = useState(false);
  const [showHtml, setShowHtml] = useState(false);
  const [answering, setAnswering] = useState(false);
  const [dl, setDl] = useState<string | null>(null);

  const uuid = doc?.id;

  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showHtml) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [doc, onClose, showHtml]);

  useEffect(() => {
    setDetail(null);
    setError(null);
    setHtml(null);
    setShowHtml(false);
    if (!uuid) return;
    let active = true;
    setLoading(true);
    fetchIncomingDetail(uuid)
      .then((d) => active && setDetail(d))
      .catch(() => active && setError('Detay alınamadı.'))
      .finally(() => active && setLoading(false));
    return () => {
      active = false;
    };
  }, [uuid]);

  if (!doc) return null;

  async function handleDownload(kind: 'pdf' | 'xml') {
    if (!uuid) return;
    setDl(kind);
    try {
      await downloadDocFile('incoming', uuid, kind);
    } catch {
      setError('İndirme başarısız.');
    } finally {
      setDl(null);
    }
  }

  async function handleShowHtml() {
    if (!uuid) return;
    if (html) {
      setShowHtml(true);
      return;
    }
    setHtmlLoading(true);
    try {
      setHtml(await fetchIncomingHtml(uuid));
      setShowHtml(true);
    } catch {
      setError('HTML görünümü alınamadı.');
    } finally {
      setHtmlLoading(false);
    }
  }

  async function handleAnswer(decision: 'KABUL' | 'RED') {
    if (!uuid) return;
    let note: string | undefined;
    if (decision === 'RED') {
      const r = window.prompt(`${doc.no} — red gerekçesi (opsiyonel):`);
      if (r === null) return;
      note = r;
    } else if (!window.confirm(`${doc.no} faturasını KABUL etmek istediğinize emin misiniz?\nGİB'e sistem yanıtı gönderilir, geri alınamaz.`)) {
      return;
    }
    setAnswering(true);
    try {
      await answerIncoming(uuid, decision, note);
      onAnswered();
      onClose();
    } catch {
      setError('Yanıt gönderilemedi.');
    } finally {
      setAnswering(false);
    }
  }

  return (
    <EbPortal>
      <div className="drawer-back" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={doc.no}>
        <div className="drawer-head">
          <div className="top">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="eyebrow">GELEN · {doc.type.toUpperCase()} · {doc.scenario}</div>
              <h2>{doc.no}</h2>
              <div className="meta">
                {doc.sender} · {doc.date} · {doc.amount}
              </div>
            </div>
            <button className="drawer-close" onClick={onClose} aria-label="Kapat">
              <X size={14} />
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
            <Pill variant={doc.status.variant} dot>
              {doc.status.label}
            </Pill>
            <Pill variant="ghost" dot>
              VKN {doc.vkn}
            </Pill>
          </div>
        </div>

        <div className="drawer-body">
          {error ? (
            <div className="drawer-section" style={{ color: 'var(--error)', fontSize: 12.5 }}>
              {error}
            </div>
          ) : null}

          <div className="drawer-amount">
            <div>
              <div className="lbl">Tutar</div>
              <div className="sub">{doc.type} · {doc.date}</div>
            </div>
            <div className="val">{doc.amount}</div>
          </div>

          <div className="drawer-section">
            <h4>GİB / ENTEGRATÖR OLAY GÜNLÜĞÜ</h4>
            {loading ? (
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--ink-3)', fontSize: 12 }}>
                <Loader2 size={14} className="animate-spin" /> Yükleniyor…
              </div>
            ) : detail && detail.timeline.length > 0 ? (
              <div className="timeline">
                {detail.timeline.map((t, i) => (
                  <div className="tl-row" key={i}>
                    <div className={['tl-dot', t.dot].filter(Boolean).join(' ')} />
                    <div className="tl-content">
                      <strong>{t.title}</strong>
                      <div className="tl-time mono">{t.time}</div>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div style={{ color: 'var(--ink-4)', fontSize: 12 }}>Kayıt yok.</div>
            )}
          </div>

          <div className="drawer-section">
            <h4>BELGE BİLGİLERİ</h4>
            {loading ? (
              <div style={{ color: 'var(--ink-3)', fontSize: 12 }}>Yükleniyor…</div>
            ) : (
              <div className="kv">
                {(detail?.info ?? []).map((row, i) => (
                  <span key={i} style={{ display: 'contents' }}>
                    <span className="k">{row.k}</span>
                    <span className={['v', row.mono ? 'mono' : ''].filter(Boolean).join(' ')}>{row.v}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          <div className="drawer-section">
            <h4>BELGE GÖRÜNÜMÜ & İNDİR</h4>
            <div className="drawer-actions">
              <button className="btn btn-primary full" onClick={handleShowHtml} disabled={htmlLoading}>
                {htmlLoading ? <Loader2 className="animate-spin" /> : <FileText size={13} />}
                HTML görüntüle
              </button>
              <button className="btn" onClick={() => void handleDownload('pdf')} disabled={dl === 'pdf'}>
                {dl === 'pdf' ? <Loader2 className="animate-spin" /> : <Download size={13} />}
                PDF indir
              </button>
              <button className="btn" onClick={() => void handleDownload('xml')} disabled={dl === 'xml'}>
                {dl === 'xml' ? <Loader2 className="animate-spin" /> : <FileCode size={13} />}
                XML indir
              </button>
            </div>
          </div>
        </div>

        <div className="drawer-foot">
          {doc.actionable ? (
            <>
              <button className="btn" style={{ flex: 1, color: '#991b1b', borderColor: '#fecaca' }} onClick={() => void handleAnswer('RED')} disabled={answering}>
                {answering ? <Loader2 className="animate-spin" /> : <X size={12} />}
                Reddet
              </button>
              <button className="btn btn-primary" style={{ flex: 1.4 }} onClick={() => void handleAnswer('KABUL')} disabled={answering}>
                {answering ? <Loader2 className="animate-spin" /> : <Check size={12} />}
                Kabul et
              </button>
            </>
          ) : (
            <button className="btn" style={{ flex: 1 }} onClick={onClose}>
              Kapat
            </button>
          )}
        </div>
      </aside>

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
    </EbPortal>
  );
}
