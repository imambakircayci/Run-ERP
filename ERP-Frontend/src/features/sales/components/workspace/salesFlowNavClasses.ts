/** Satış belge akışı (Teklif → … → İade) link pill stilleri — rounded-full pill, mockup ile uyumlu.
 *  Renk semantiği: yaratılmış belge = yeşil, üzerinde olunan belge = mavi, bir sonraki belge = renksiz. */

/** Yaratılmış belge — yeşil (tıklanabilir, görüntülemeye gider). */
export const SALES_FLOW_NAV_CREATED_CLASS =
  'inline-flex h-8 shrink-0 items-center gap-1.5 rounded-full border border-emerald-300 bg-emerald-50 px-3 text-xs font-semibold text-emerald-700 shadow-sm transition hover:bg-emerald-100';

/** Üzerinde bulunulan belge — mavi (devam eden). */
export const SALES_FLOW_NAV_CURRENT_CLASS =
  'inline-flex h-8 shrink-0 items-center rounded-full bg-gradient-to-r from-primary to-primary-hover px-3 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(0,102,204,0.28)]';

/** Bir sonraki belge — renksiz/nötr (tıklanabilir, oluşturmaya/geçişe gider). */
export const SALES_FLOW_NAV_NEXT_CLASS =
  'inline-flex h-8 shrink-0 items-center rounded-full border border-border bg-white px-3 text-xs font-medium text-text-body shadow-sm transition hover:border-primary/40 hover:bg-slate-50';

/** Erişilemeyen adım — pasif gri. */
export const SALES_FLOW_NAV_DISABLED_CLASS =
  'inline-flex h-8 shrink-0 cursor-not-allowed items-center rounded-full border border-border bg-slate-100 px-3 text-xs font-medium text-text-muted';
