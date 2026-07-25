import { useEffect, useState } from 'react';
import { Download, FileCode, FileText, Loader2, X } from 'lucide-react';
import type { OutgoingDoc } from '../types';
import { Pill } from './primitives';
import { EbPortal, HtmlViewerModal } from './EbOverlays';
import {
  downloadDocFile,
  fetchOutgoingDetail,
  fetchOutgoingHtml,
  type DrawerDetail,
} from '../services/ebelgeApi';

export function DocumentDrawer({
  doc,
  onClose,
}: {
  doc: OutgoingDoc | null;
  onClose: () => void;
}) {
  const [detail, setDetail] = useState<DrawerDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [html, setHtml] = useState<string | null>(null);
  const [htmlLoading, setHtmlLoading] = useState(false);
  const [showHtml, setShowHtml] = useState(false);
  const [dl, setDl] = useState<string | null>(null);

  useEffect(() => {
    if (!doc) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !showHtml) onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [doc, onClose, showHtml]);

  const uuid = doc?.uuidFull;

  useEffect(() => {
    setDetail(null);
    setError(null);
    setHtml(null);
    setShowHtml(false);
    if (!uuid) return;
    let active = true;
    setLoading(true);
    fetchOutgoingDetail(uuid)
      .then((d) => {
        if (active) setDetail(d);
      })
      .catch(() => {
        if (active) setError('Belge detayı alınamadı.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [uuid]);

  if (!doc) return null;

  async function handleDownload(kind: 'pdf' | 'xml') {
    if (!uuid) return;
    setDl(kind);
    try {
      await downloadDocFile('outgoing', uuid, kind);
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
      const h = await fetchOutgoingHtml(uuid);
      setHtml(h);
      setShowHtml(true);
    } catch {
      setError('Belge HTML görünümü alınamadı.');
    } finally {
      setHtmlLoading(false);
    }
  }

  return (
    <EbPortal>
      <div className="drawer-back" onClick={onClose} />
      <aside className="drawer" role="dialog" aria-label={doc.no}>
        <div className="drawer-head">
          <div className="top">
            <div style={{ flex: 1, minWidth: 0 }}>
              <div className="eyebrow">
                {doc.type.toUpperCase()} · {doc.pipelineLabel}
              </div>
              <h2>{doc.no}</h2>
              <div className="meta">
                {doc.customer} · {doc.date} · {doc.amount}
              </div>
            </div>
            <button className="drawer-close" onClick={onClose} aria-label="Kapat">
              <X size={14} />
            </button>
          </div>
          <div style={{ display: 'flex', gap: 6, marginTop: 12, flexWrap: 'wrap' }}>
            {doc.response ? (
              <Pill variant={doc.response.variant} dot>
                {doc.response.label}
              </Pill>
            ) : null}
            <Pill variant={doc.typePill === 'despatch' ? 'success' : doc.typePill} >{doc.type}</Pill>
            <Pill variant="ghost" dot>
              UUID {doc.uuid}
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

        </div>

        <div className="drawer-foot">
          <button className="btn" onClick={() => void handleDownload('pdf')} disabled={dl === 'pdf'} title="PDF indir">
            {dl === 'pdf' ? <Loader2 className="animate-spin" /> : <Download size={13} />}
            PDF
          </button>
          <button className="btn" onClick={() => void handleDownload('xml')} disabled={dl === 'xml'} title="XML indir">
            {dl === 'xml' ? <Loader2 className="animate-spin" /> : <FileCode size={13} />}
            XML
          </button>
          <button className="btn btn-primary" style={{ flex: 1 }} onClick={handleShowHtml} disabled={htmlLoading}>
            {htmlLoading ? <Loader2 className="animate-spin" /> : <FileText size={13} />}
            HTML görüntüle
          </button>
        </div>
      </aside>

      {showHtml && html ? (
        <HtmlViewerModal
          title={doc.no}
          subtitle={`${doc.customer} · ${doc.date} · ${doc.amount}`}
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
