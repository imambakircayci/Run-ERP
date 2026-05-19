'use client';

import { useEffect, useMemo, useState } from 'react';
import { Search, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import Input from '@/components/ui/Input';
import { materialTypeLabel } from '@/features/materials/materialLabels';
import type { MaterialResponse } from '@/types';

type Props = {
  open: boolean;
  materials: MaterialResponse[];
  onClose: () => void;
  onSelect: (material: MaterialResponse) => void;
  /** Varsa liste üstündeki açıklama metnini özelleştirir. */
  description?: string;
  /** Varsa iletişim kutusu başlığı. */
  title?: string;
};

export function MaterialSearchHelpDialog({
  open,
  materials,
  onClose,
  onSelect,
  description,
  title,
}: Props) {
  const [q, setQ] = useState('');

  useEffect(() => {
    if (!open) return;
    setQ('');
  }, [open]);

  const baseList = useMemo(
    () =>
      [...materials]
        .filter((m) => m.is_active !== false)
        .sort((a, b) => a.material_number.localeCompare(b.material_number, 'tr')),
    [materials],
  );

  const filtered = useMemo(() => {
    const t = q.trim().toLowerCase();
    if (!t) return baseList;
    return baseList.filter((m) => {
      const hay = [
        m.material_number,
        m.name,
        m.short_name ?? '',
        m.legacy_material_number ?? '',
        m.gtin ?? '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(t);
    });
  }, [baseList, q]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-950/50 p-4 backdrop-blur-sm"
      role="presentation"
      onClick={onClose}
    >
      <Card
        noPadding
        className="flex max-h-[min(88vh,680px)] w-full max-w-3xl flex-col overflow-hidden rounded-[1.5rem] border border-border bg-white shadow-xl"
        role="dialog"
        aria-modal="true"
        aria-labelledby="material-search-help-title"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-border px-5 py-4">
          <div>
            <h2 id="material-search-help-title" className="text-lg font-semibold text-text-heading">
              {title ?? 'Malzeme seç (search help)'}
            </h2>
            <p className="mt-0.5 text-xs text-text-muted">
              {description ??
                'Kod, ad veya GTIN ile arayın; satıra tıklayınca seçilir. İsterseniz satırdaki alana da yazarak eşleştirebilirsiniz.'}
            </p>
          </div>
          <button
            type="button"
            className="flex h-10 w-10 items-center justify-center rounded-xl border border-border text-text-muted hover:bg-slate-50"
            aria-label="Kapat"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>
        <div className="border-b border-border bg-slate-50/80 px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-text-muted" />
            <Input
              className="pl-9"
              placeholder="Malzeme no, ad, kısa ad, GTIN…"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              autoFocus
            />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {filtered.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm text-text-muted">Kayıt bulunamadı.</p>
          ) : (
            <ul className="divide-y divide-border">
              {filtered.map((m) => (
                <li key={m.id}>
                  <button
                    type="button"
                    className="flex w-full flex-col items-start gap-0.5 px-4 py-3 text-left transition hover:bg-primary-soft/50"
                    onClick={() => onSelect(m)}
                  >
                    <span className="font-mono text-sm font-semibold text-primary">{m.material_number}</span>
                    <span className="text-sm text-text-heading">{m.name}</span>
                    <span className="text-xs text-text-muted">
                      {materialTypeLabel(m.material_type)}
                      {m.short_name ? ` · ${m.short_name}` : ''}
                      {m.gtin ? ` · GTIN ${m.gtin}` : ''}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="border-t border-border px-5 py-3 text-right">
          <Button type="button" variant="secondary" onClick={onClose}>
            Vazgeç
          </Button>
        </div>
      </Card>
    </div>
  );
}
