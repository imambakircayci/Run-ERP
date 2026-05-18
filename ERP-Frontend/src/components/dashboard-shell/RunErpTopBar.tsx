'use client';

/**
 * RUN ERP top bar — Geist dizayn (shell.jsx TopBar).
 *
 * Yapı (48px yüksekliği): solda breadcrumb, sağda 3 ikon buton (yenile / indir / bildirim).
 * Bildirim ikonu üstte küçük kırmızı pip (bildirim varsa).
 */

import { Bell, ChevronRight, Download, Menu, RefreshCw } from 'lucide-react';

type Props = {
  /** "RUN ERP > Genel Bakış" şeklinde breadcrumb */
  crumbs: string[];
  hasNotifications?: boolean;
  onRefresh?: () => void;
  onDownload?: () => void;
  onNotifications?: () => void;
  /** Mobil hamburger (sidebar açar) */
  onOpenMobileMenu?: () => void;
};

const iconBtnCls =
  'inline-flex h-8 w-8 items-center justify-center rounded-lg border border-border-soft bg-white text-[color:var(--ink-2)] transition hover:border-primary/30 hover:bg-[color:var(--primary-soft)] hover:text-primary disabled:opacity-50';

export default function RunErpTopBar({
  crumbs,
  hasNotifications,
  onRefresh,
  onDownload,
  onNotifications,
  onOpenMobileMenu,
}: Props) {
  return (
    <div
      className="sticky top-0 z-[4] flex h-12 items-center gap-3.5 border-b border-border-soft px-4 sm:px-6"
      style={{
        background: 'rgba(255,255,255,0.72)',
        backdropFilter: 'blur(10px)',
      }}
    >
      {/* Mobil hamburger */}
      {onOpenMobileMenu && (
        <button
          type="button"
          onClick={onOpenMobileMenu}
          className="rounded-lg p-1.5 text-[color:var(--ink-2)] hover:bg-slate-100 lg:hidden"
          aria-label="Menüyü aç"
        >
          <Menu className="h-5 w-5" />
        </button>
      )}

      {/* Breadcrumb */}
      <div className="flex min-w-0 items-center gap-2 text-[12.5px] text-[color:var(--ink-3)]">
        {crumbs.map((c, i) => (
          <span key={i} className="inline-flex items-center gap-2">
            {i > 0 && <ChevronRight className="h-3 w-3 text-[color:var(--ink-4)]" />}
            <span
              className="truncate"
              style={{
                color: i === crumbs.length - 1 ? 'var(--ink)' : 'var(--ink-3)',
                fontWeight: i === crumbs.length - 1 ? 500 : 400,
              }}
            >
              {c}
            </span>
          </span>
        ))}
      </div>

      <div className="ml-auto flex items-center gap-2">
        {onRefresh && (
          <button type="button" onClick={onRefresh} className={iconBtnCls} title="Yenile" aria-label="Yenile">
            <RefreshCw className="h-3.5 w-3.5" />
          </button>
        )}
        {onDownload && (
          <button type="button" onClick={onDownload} className={iconBtnCls} title="Dışa aktar" aria-label="Dışa aktar">
            <Download className="h-3.5 w-3.5" />
          </button>
        )}
        {onNotifications && (
          <button
            type="button"
            onClick={onNotifications}
            className={`${iconBtnCls} relative`}
            title="Bildirimler"
            aria-label="Bildirimler"
          >
            <Bell className="h-3.5 w-3.5" />
            {hasNotifications && (
              <span
                aria-hidden
                className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full"
                style={{ background: 'var(--error)', boxShadow: '0 0 0 2px #fff' }}
              />
            )}
          </button>
        )}
      </div>
    </div>
  );
}
