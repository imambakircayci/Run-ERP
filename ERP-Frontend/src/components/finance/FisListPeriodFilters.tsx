'use client';

import type { ReactNode } from 'react';
import { CalendarRange } from 'lucide-react';

export type FisListPeriodPreset =
  | 'all'
  | 'today'
  | 'week'
  | 'last7'
  | 'last30'
  | 'last90'
  | 'month'
  | 'prev_month'
  | 'quarter'
  | 'year';

function toYmdLocal(d: Date): string {
  const y = d.getFullYear();
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  const da = String(d.getDate()).padStart(2, '0');
  return `${y}-${mo}-${da}`;
}

/** Belge tarihine göre aralık (yerel saat). `all` → parametre yok. */
export function dateRangeForPreset(
  preset: FisListPeriodPreset,
  now = new Date(),
): {
  document_date_from?: string;
  document_date_to?: string;
} {
  if (preset === 'all') return {};
  const y = now.getFullYear();
  const m = now.getMonth();
  const day = now.getDate();

  if (preset === 'today') {
    const s = toYmdLocal(now);
    return { document_date_from: s, document_date_to: s };
  }
  if (preset === 'week') {
    const dow = now.getDay();
    const mondayOffset = dow === 0 ? -6 : 1 - dow;
    const mon = new Date(now);
    mon.setDate(day + mondayOffset);
    mon.setHours(0, 0, 0, 0);
    const sun = new Date(mon);
    sun.setDate(mon.getDate() + 6);
    return { document_date_from: toYmdLocal(mon), document_date_to: toYmdLocal(sun) };
  }
  if (preset === 'last7' || preset === 'last30' || preset === 'last90') {
    const days = preset === 'last7' ? 7 : preset === 'last30' ? 30 : 90;
    const end = new Date(y, m, day);
    const start = new Date(y, m, day);
    start.setDate(start.getDate() - (days - 1));
    return { document_date_from: toYmdLocal(start), document_date_to: toYmdLocal(end) };
  }
  if (preset === 'month') {
    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 0);
    return { document_date_from: toYmdLocal(start), document_date_to: toYmdLocal(end) };
  }
  if (preset === 'prev_month') {
    const start = new Date(y, m - 1, 1);
    const end = new Date(y, m, 0);
    return { document_date_from: toYmdLocal(start), document_date_to: toYmdLocal(end) };
  }
  if (preset === 'quarter') {
    const q = Math.floor(m / 3);
    const start = new Date(y, q * 3, 1);
    const end = new Date(y, q * 3 + 3, 0);
    return { document_date_from: toYmdLocal(start), document_date_to: toYmdLocal(end) };
  }
  if (preset === 'year') {
    const start = new Date(y, 0, 1);
    const end = new Date(y, 11, 31);
    return { document_date_from: toYmdLocal(start), document_date_to: toYmdLocal(end) };
  }
  return {};
}

export type FisListFilterApiParams = {
  fiscal_year?: number;
  document_date_from?: string;
  document_date_to?: string;
};

/** Liste API çağrısı için filtre nesnesi (boş alanlar gönderilmez). */
export function buildFisListQueryFilters(
  periodPreset: FisListPeriodPreset,
  fiscalYearStr: string,
): FisListFilterApiParams {
  const range = dateRangeForPreset(periodPreset);
  const trimmed = fiscalYearStr.trim();
  const fy = trimmed === '' ? undefined : Number.parseInt(trimmed, 10);
  const out: FisListFilterApiParams = { ...range };
  if (fy !== undefined && !Number.isNaN(fy) && fy >= 2000 && fy <= 2100) {
    out.fiscal_year = fy;
  }
  return out;
}

/** API filtreleri ile el ile girilen belge tarihi sınırlarının kesişimi (dar aralık). */
export function mergeManualDocumentDateBounds(
  base: FisListFilterApiParams,
  manualDocDateFrom: string,
  manualDocDateTo: string,
): FisListFilterApiParams {
  const out: FisListFilterApiParams = { ...base };
  const mf = manualDocDateFrom.trim();
  const mt = manualDocDateTo.trim();

  const maxIso = (a?: string, b?: string): string | undefined => {
    if (!a) return b;
    if (!b) return a;
    return a >= b ? a : b;
  };
  const minIso = (a?: string, b?: string): string | undefined => {
    if (!a) return b;
    if (!b) return a;
    return a <= b ? a : b;
  };

  if (mf) {
    out.document_date_from = maxIso(out.document_date_from, mf);
  }
  if (mt) {
    out.document_date_to = minIso(out.document_date_to, mt);
  }
  return out;
}

type BaseProps = {
  periodPreset: FisListPeriodPreset;
  onPeriodPresetChange: (v: FisListPeriodPreset) => void;
  disabled?: boolean;
  idPrefix?: string;
  /** İsteğe bağlı: belge tarihi üst sınırı (liste ile API aralığının kesişimi). */
  documentDateFrom?: string;
  documentDateTo?: string;
  onDocumentDateFromChange?: (v: string) => void;
  onDocumentDateToChange?: (v: string) => void;
};

type EditableFyProps = BaseProps & {
  fiscalYearMode?: 'editable';
  fiscalYearStr: string;
  onFiscalYearStrChange: (v: string) => void;
};

type CurrentFyProps = BaseProps & {
  fiscalYearMode: 'current';
};

export type FisListPeriodFiltersProps = EditableFyProps | CurrentFyProps;

const controlClass =
  'h-10 rounded-xl border border-slate-200 bg-white text-sm text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.05)] transition focus:border-primary/40 focus:outline-none focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60';

function EditableFiscalYearFields({
  yid,
  disabled,
  fiscalYearStr,
  onFiscalYearStrChange,
}: {
  yid: string;
  disabled?: boolean;
  fiscalYearStr: string;
  onFiscalYearStrChange: (v: string) => void;
}) {
  return (
    <div className="flex items-center gap-2">
      <label htmlFor={yid} className="sr-only">
        Mali yıl
      </label>
      <span className="hidden shrink-0 text-xs font-medium text-slate-600 sm:inline">Mali yıl</span>
      <input
        id={yid}
        type="number"
        min={2000}
        max={2100}
        placeholder="Tümü"
        className={`${controlClass} w-[5.5rem] tabular-nums px-3`}
        value={fiscalYearStr}
        disabled={disabled}
        onChange={(e) => onFiscalYearStrChange(e.target.value)}
        aria-label="Mali yıl"
      />
    </div>
  );
}

export default function FisListPeriodFilters(props: FisListPeriodFiltersProps) {
  const {
    periodPreset,
    onPeriodPresetChange,
    disabled,
    idPrefix = 'fis-list',
    documentDateFrom,
    documentDateTo,
    onDocumentDateFromChange,
    onDocumentDateToChange,
  } = props;
  const sid = `${idPrefix}-period`;
  const yid = `${idPrefix}-fy`;
  const dfId = `${idPrefix}-doc-from`;
  const dtId = `${idPrefix}-doc-to`;

  const fiscalYearMode = props.fiscalYearMode ?? 'editable';
  const currentYear = new Date().getFullYear();

  let fiscalBlock: ReactNode;
  if (fiscalYearMode === 'current') {
    fiscalBlock = (
      <div className="flex items-center gap-2">
        <span className="hidden shrink-0 text-xs font-medium text-slate-600 sm:inline">Mali yıl</span>
        <div
          className="flex h-10 min-w-[4.75rem] items-center justify-center rounded-xl border border-slate-200/90 bg-slate-50/90 px-3 text-sm font-semibold tabular-nums text-slate-800 shadow-[0_1px_2px_rgba(15,23,42,0.04)]"
          role="status"
          aria-label={`Mali yıl ${currentYear}`}
        >
          {currentYear}
        </div>
      </div>
    );
  } else {
    const { fiscalYearStr, onFiscalYearStrChange } = props as EditableFyProps;
    fiscalBlock = (
      <EditableFiscalYearFields
        yid={yid}
        disabled={disabled}
        fiscalYearStr={fiscalYearStr}
        onFiscalYearStrChange={onFiscalYearStrChange}
      />
    );
  }

  const showDocDates =
    documentDateFrom !== undefined &&
    documentDateTo !== undefined &&
    onDocumentDateFromChange != null &&
    onDocumentDateToChange != null;

  return (
    <div className="flex w-full min-w-0 flex-col gap-3">
      <div className="flex w-full min-w-0 flex-wrap items-center gap-x-3 gap-y-2 sm:gap-x-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:min-w-[min(100%,16rem)] sm:max-w-md">
          <CalendarRange className="h-4 w-4 shrink-0 text-slate-400" aria-hidden />
          <span className="hidden shrink-0 text-xs font-medium text-slate-600 sm:inline">Dönem</span>
          <select
            id={sid}
            className={`${controlClass} min-w-0 flex-1 cursor-pointer appearance-none bg-[length:1rem] bg-[right_0.65rem_center] bg-no-repeat px-3 pr-9`}
            style={{
              backgroundImage: `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' fill='none' viewBox='0 0 24 24' stroke='%2364748b'%3E%3Cpath stroke-linecap='round' stroke-linejoin='round' stroke-width='2' d='M19 9l-7 7-7-7'/%3E%3C/svg%3E")`,
            }}
            value={periodPreset}
            disabled={disabled}
            onChange={(e) => onPeriodPresetChange(e.target.value as FisListPeriodPreset)}
            aria-label="Dönem (belge tarihi)"
          >
            <option value="all">Tümü</option>
            <option value="today">Bugün</option>
            <option value="week">Bu hafta (Pzt–Paz)</option>
            <option value="last7">Son 7 gün</option>
            <option value="last30">Son 30 gün</option>
            <option value="last90">Son 90 gün</option>
            <option value="month">Bu ay</option>
            <option value="prev_month">Geçen ay</option>
            <option value="quarter">Bu çeyrek</option>
            <option value="year">Bu yıl (takvim)</option>
          </select>
        </div>
        <div className="flex shrink-0 items-center">{fiscalBlock}</div>
      </div>
      {showDocDates ? (
        <div className="flex w-full min-w-0 flex-wrap items-end gap-x-4 gap-y-2">
          <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
            <label htmlFor={dfId} className="text-xs font-medium text-slate-600">
              Belge tarihi (başlangıç)
            </label>
            <input
              id={dfId}
              type="date"
              disabled={disabled}
              className={`${controlClass} w-full px-3 tabular-nums`}
              value={documentDateFrom}
              onChange={(e) => onDocumentDateFromChange(e.target.value)}
            />
          </div>
          <div className="flex min-w-[10rem] flex-1 flex-col gap-1">
            <label htmlFor={dtId} className="text-xs font-medium text-slate-600">
              Belge tarihi (bitiş)
            </label>
            <input
              id={dtId}
              type="date"
              disabled={disabled}
              className={`${controlClass} w-full px-3 tabular-nums`}
              value={documentDateTo}
              onChange={(e) => onDocumentDateToChange(e.target.value)}
            />
          </div>
        </div>
      ) : null}
    </div>
  );
}
