'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Download, FileCode, Loader2, X } from 'lucide-react';

/**
 * İçeriği <body>'ye taşır (eb-visual-root sarmalı ile scoped stiller + CSS değişkenleri korunur).
 * Drawer/modal gibi tam ekran katmanların üst bardan/yığılma bağlamından bağımsız çalışması için.
 */
export function EbPortal({ children }: { children: ReactNode }) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    setMounted(true);
  }, []);
  if (!mounted || typeof document === 'undefined') return null;
  return createPortal(<div className="eb-visual-root eb-portal-root">{children}</div>, document.body);
}

/** Belgenin GİB/NES HTML görünümünü geniş, tam ekran bir modalda gösterir. */
export function HtmlViewerModal({
  title,
  subtitle,
  html,
  onClose,
  onDownloadPdf,
  onDownloadXml,
  dl,
}: {
  title: string;
  subtitle?: string;
  html: string;
  onClose: () => void;
  onDownloadPdf?: () => void;
  onDownloadXml?: () => void;
  dl?: string | null;
}) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <EbPortal>
      <div className="eb-modal-back" onClick={onClose}>
        <div className="eb-modal" role="dialog" aria-label={title} onClick={(e) => e.stopPropagation()}>
          <div className="eb-modal-head">
            <div style={{ minWidth: 0 }}>
              <div className="eb-modal-title">{title}</div>
              {subtitle ? <div className="eb-modal-sub">{subtitle}</div> : null}
            </div>
            <div className="eb-modal-actions">
              {onDownloadPdf ? (
                <button className="btn" onClick={onDownloadPdf} disabled={dl === 'pdf'}>
                  {dl === 'pdf' ? <Loader2 className="animate-spin" /> : <Download />}
                  PDF
                </button>
              ) : null}
              {onDownloadXml ? (
                <button className="btn" onClick={onDownloadXml} disabled={dl === 'xml'}>
                  {dl === 'xml' ? <Loader2 className="animate-spin" /> : <FileCode />}
                  XML
                </button>
              ) : null}
              <button className="drawer-close eb-modal-close" onClick={onClose} aria-label="Kapat">
                <X size={15} />
              </button>
            </div>
          </div>
          <iframe title="e-Belge görünümü" sandbox="" srcDoc={html} className="eb-modal-frame" />
        </div>
      </div>
    </EbPortal>
  );
}
