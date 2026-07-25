'use client';

import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle, Download, FileCode, Loader2, Send, X } from 'lucide-react';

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

const TONE_STYLE = {
  warning: { accent: 'var(--warning)', soft: 'var(--warning-soft)', Icon: AlertTriangle },
  positive: { accent: 'var(--success)', soft: 'var(--success-soft)', Icon: CheckCircle },
  danger: { accent: 'var(--error)', soft: 'var(--danger-soft)', Icon: AlertTriangle },
  send: { accent: 'var(--primary)', soft: 'var(--info-soft)', Icon: Send },
} as const;

/**
 * e-Belge onay diyaloğu — GİB'e giden, geri alınamaz işlemler için.
 *
 * Satınalma'daki ProcurementConfirmDialog ile aynı "ne olacağını göster, sonra
 * onayla" kalıbı; ancak o bileşen `.pr-visual-root` altındaki --pr-* değişkenlerine
 * bağlı olduğu için burada kullanılamaz (e-Belge `.eb-visual-root` token'ları kullanır).
 */
export function EbConfirmDialog({
  open,
  tone = 'warning',
  badge,
  title,
  message,
  cancelLabel = 'Vazgeç',
  confirmLabel = 'Devam et',
  confirmLoading = false,
  confirmDisabled = false,
  extra,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  tone?: keyof typeof TONE_STYLE;
  badge?: string;
  title: string;
  message: string;
  cancelLabel?: string;
  confirmLabel?: string;
  confirmLoading?: boolean;
  confirmDisabled?: boolean;
  /** Mesajın altına ek alan (ör. red gerekçesi girişi). */
  extra?: ReactNode;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmLoading) onCancel();
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, confirmLoading, onCancel]);

  if (!open) return null;
  const { accent, soft, Icon } = TONE_STYLE[tone];

  return (
    <EbPortal>
      <div className="eb-modal-back" onClick={() => !confirmLoading && onCancel()}>
        <div
          role="dialog"
          aria-modal="true"
          aria-label={title}
          onClick={(e) => e.stopPropagation()}
          style={{
            width: '100%',
            maxWidth: 520,
            background: '#fff',
            borderRadius: 16,
            border: '1px solid var(--border)',
            boxShadow: 'var(--shadow-card)',
            overflow: 'hidden',
          }}
        >
          <div style={{ display: 'flex', gap: 12, padding: '18px 20px', borderBottom: '1px solid var(--border-soft)', background: soft }}>
            <span
              style={{
                flexShrink: 0,
                width: 40,
                height: 40,
                borderRadius: 12,
                display: 'grid',
                placeItems: 'center',
                background: '#fff',
                color: accent,
                border: `1px solid ${accent}33`,
              }}
            >
              <Icon size={19} strokeWidth={2.2} />
            </span>
            <div style={{ minWidth: 0 }}>
              {badge ? (
                <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.09em', textTransform: 'uppercase', color: accent }}>
                  {badge}
                </div>
              ) : null}
              <div style={{ fontSize: 16.5, fontWeight: 600, color: 'var(--ink)', marginTop: 2, lineHeight: 1.3 }}>{title}</div>
            </div>
          </div>

          <div style={{ padding: '18px 20px' }}>
            <div
              style={{
                whiteSpace: 'pre-line',
                fontSize: 13,
                lineHeight: 1.6,
                color: 'var(--ink-2)',
                background: 'var(--neutral-soft)',
                border: '1px solid var(--border-soft)',
                borderRadius: 10,
                padding: '12px 14px',
              }}
            >
              {message}
            </div>
            {extra ? <div style={{ marginTop: 14 }}>{extra}</div> : null}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 18 }}>
              <button className="btn" onClick={onCancel} disabled={confirmLoading}>
                {cancelLabel}
              </button>
              <button
                className="btn btn-primary"
                onClick={onConfirm}
                disabled={confirmLoading || confirmDisabled}
                style={{ background: accent, borderColor: accent, opacity: confirmDisabled ? 0.5 : undefined }}
              >
                {confirmLoading ? <Loader2 className="animate-spin" /> : <Icon />}
                {confirmLabel}
              </button>
            </div>
          </div>
        </div>
      </div>
    </EbPortal>
  );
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
