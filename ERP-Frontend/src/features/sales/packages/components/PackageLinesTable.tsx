'use client';

import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronUp, Plus, Search, Trash2 } from 'lucide-react';
import type { MaterialResponse, UnitOfMeasureResponse } from '@/types';
import { cn } from '@/utils/cn';

export interface EditableLine {
  key: string;
  material_id: string;
  quantity: string;
  uom_id: string;
  unit_price: string;
  discount_percent: string;
  is_mandatory: boolean;
}

export function makeEmptyLine(): EditableLine {
  return {
    key: `l-${Math.random().toString(36).slice(2)}-${Date.now()}`,
    material_id: '',
    quantity: '1',
    uom_id: '',
    unit_price: '',
    discount_percent: '0',
    is_mandatory: true,
  };
}

const TH = 'px-2.5 py-2 text-left text-[10px] font-bold uppercase tracking-[0.06em] text-text-muted whitespace-nowrap';
const cellInput =
  'h-8 w-full rounded-md border border-border bg-white px-2 text-xs text-text-heading outline-none focus:border-primary';

function MaterialCombobox({
  value,
  materials,
  disabled,
  onSelect,
}: {
  value: string;
  materials: MaterialResponse[];
  disabled?: boolean;
  onSelect: (m: MaterialResponse) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (ref.current && !ref.current.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onDoc);
    return () => document.removeEventListener('mousedown', onDoc);
  }, []);

  const selected = materials.find((m) => m.id === value);
  const display = selected ? `${selected.material_number} — ${selected.name}` : '';
  const q = query.trim().toLowerCase();
  const filtered = (
    q
      ? materials.filter(
          (m) => m.material_number.toLowerCase().includes(q) || m.name.toLowerCase().includes(q),
        )
      : materials
  ).slice(0, 50);

  if (disabled) {
    return <span className="text-xs text-text-heading">{display || '—'}</span>;
  }

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <Search className="pointer-events-none absolute left-2 top-1/2 h-3 w-3 -translate-y-1/2 text-text-muted" aria-hidden />
        <input
          value={open ? query : display}
          placeholder="Malzeme ara…"
          onFocus={() => {
            setOpen(true);
            setQuery('');
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setOpen(true);
          }}
          className={cn(cellInput, 'pl-7')}
        />
      </div>
      {open ? (
        <div className="absolute z-20 mt-1 max-h-60 w-[320px] overflow-auto rounded-lg border border-border bg-white shadow-lg">
          {filtered.length === 0 ? (
            <div className="px-3 py-2 text-xs text-text-muted">Sonuç bulunamadı</div>
          ) : (
            filtered.map((m) => (
              <button
                key={m.id}
                type="button"
                onClick={() => {
                  onSelect(m);
                  setOpen(false);
                  setQuery('');
                }}
                className="flex w-full items-center gap-2 px-3 py-1.5 text-left text-xs hover:bg-primary-soft"
              >
                <span className="font-mono text-[11px] font-bold text-primary">{m.material_number}</span>
                <span className="truncate text-text-body">{m.name}</span>
              </button>
            ))
          )}
        </div>
      ) : null}
    </div>
  );
}

export function PackageLinesTable({
  lines,
  materials,
  units,
  readOnly = false,
  onChange,
}: {
  lines: EditableLine[];
  materials: MaterialResponse[];
  units: UnitOfMeasureResponse[];
  readOnly?: boolean;
  onChange: (lines: EditableLine[]) => void;
}) {
  const unitById = new Map(units.map((u) => [u.id, u]));
  const matById = new Map(materials.map((m) => [m.id, m]));

  function patch(key: string, fields: Partial<EditableLine>) {
    onChange(lines.map((l) => (l.key === key ? { ...l, ...fields } : l)));
  }
  function remove(key: string) {
    onChange(lines.filter((l) => l.key !== key));
  }
  function move(key: string, dir: -1 | 1) {
    const idx = lines.findIndex((l) => l.key === key);
    const next = idx + dir;
    if (idx < 0 || next < 0 || next >= lines.length) return;
    const copy = [...lines];
    [copy[idx], copy[next]] = [copy[next], copy[idx]];
    onChange(copy);
  }
  function add() {
    onChange([...lines, makeEmptyLine()]);
  }
  function onPickMaterial(key: string, m: MaterialResponse) {
    const line = lines.find((l) => l.key === key);
    patch(key, {
      material_id: m.id,
      uom_id: line?.uom_id || m.base_unit_of_measure_id,
      unit_price: line && line.unit_price ? line.unit_price : (m.sales_price ?? ''),
    });
  }

  return (
    <div className="overflow-hidden rounded-xl border border-border">
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-xs">
          <thead className="bg-slate-50/70">
            <tr>
              <th className={cn(TH, 'w-8')}>#</th>
              <th className={cn(TH, 'min-w-[240px]')}>Malzeme</th>
              <th className={cn(TH, 'w-[90px]')}>Miktar</th>
              <th className={cn(TH, 'w-[110px]')}>Birim</th>
              <th className={cn(TH, 'w-[110px]')}>Birim fiyat</th>
              <th className={cn(TH, 'w-[80px]')}>İsk %</th>
              <th className={cn(TH, 'w-[80px] text-center')}>Zorunlu</th>
              {!readOnly ? <th className={cn(TH, 'w-[90px]')} /> : null}
            </tr>
          </thead>
          <tbody>
            {lines.length === 0 ? (
              <tr>
                <td colSpan={readOnly ? 7 : 8} className="px-3 py-8 text-center text-text-muted">
                  Henüz satır yok.
                </td>
              </tr>
            ) : (
              lines.map((line, idx) => {
                const mat = matById.get(line.material_id);
                return (
                  <tr key={line.key} className="border-t border-border-soft align-middle">
                    <td className="px-2.5 py-1.5 font-mono text-text-muted">{idx + 1}</td>
                    <td className="px-2.5 py-1.5">
                      <MaterialCombobox
                        value={line.material_id}
                        materials={materials}
                        disabled={readOnly}
                        onSelect={(m) => onPickMaterial(line.key, m)}
                      />
                    </td>
                    <td className="px-2.5 py-1.5">
                      {readOnly ? (
                        <span className="tabular-nums">{line.quantity}</span>
                      ) : (
                        <input
                          inputMode="decimal"
                          value={line.quantity}
                          onChange={(e) => patch(line.key, { quantity: e.target.value })}
                          className={cn(cellInput, 'text-right tabular-nums')}
                        />
                      )}
                    </td>
                    <td className="px-2.5 py-1.5">
                      {readOnly ? (
                        <span>{unitById.get(line.uom_id)?.code ?? '—'}</span>
                      ) : (
                        <select
                          value={line.uom_id}
                          onChange={(e) => patch(line.key, { uom_id: e.target.value })}
                          className={cn(cellInput, 'cursor-pointer')}
                        >
                          <option value="">—</option>
                          {units.map((u) => (
                            <option key={u.id} value={u.id}>
                              {u.code}
                            </option>
                          ))}
                        </select>
                      )}
                    </td>
                    <td className="px-2.5 py-1.5">
                      {readOnly ? (
                        <span className="tabular-nums">{line.unit_price || '—'}</span>
                      ) : (
                        <input
                          inputMode="decimal"
                          value={line.unit_price}
                          placeholder={mat?.sales_price ?? ''}
                          onChange={(e) => patch(line.key, { unit_price: e.target.value })}
                          className={cn(cellInput, 'text-right tabular-nums')}
                        />
                      )}
                    </td>
                    <td className="px-2.5 py-1.5">
                      {readOnly ? (
                        <span className="tabular-nums">{line.discount_percent || '0'}</span>
                      ) : (
                        <input
                          inputMode="decimal"
                          value={line.discount_percent}
                          onChange={(e) => patch(line.key, { discount_percent: e.target.value })}
                          className={cn(cellInput, 'text-right tabular-nums')}
                        />
                      )}
                    </td>
                    <td className="px-2.5 py-1.5 text-center">
                      <input
                        type="checkbox"
                        checked={line.is_mandatory}
                        disabled={readOnly}
                        onChange={(e) => patch(line.key, { is_mandatory: e.target.checked })}
                        className="h-4 w-4 cursor-pointer rounded border-[1.5px] border-border accent-primary disabled:cursor-not-allowed"
                      />
                    </td>
                    {!readOnly ? (
                      <td className="px-2.5 py-1.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => move(line.key, -1)}
                            disabled={idx === 0}
                            className="grid h-6 w-6 place-items-center rounded border border-border-soft text-text-muted hover:text-primary disabled:opacity-30"
                            aria-label="Yukarı taşı"
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => move(line.key, 1)}
                            disabled={idx === lines.length - 1}
                            className="grid h-6 w-6 place-items-center rounded border border-border-soft text-text-muted hover:text-primary disabled:opacity-30"
                            aria-label="Aşağı taşı"
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => remove(line.key)}
                            className="grid h-6 w-6 place-items-center rounded border border-border-soft text-rose-500 hover:bg-rose-50"
                            aria-label="Satırı sil"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    ) : null}
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>
      {!readOnly ? (
        <div className="border-t border-border-soft bg-slate-50/40 px-3 py-2">
          <button
            type="button"
            onClick={add}
            className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-dashed border-border px-3 text-xs font-medium text-primary transition hover:bg-primary-soft"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden /> Satır ekle
          </button>
        </div>
      ) : null}
    </div>
  );
}
