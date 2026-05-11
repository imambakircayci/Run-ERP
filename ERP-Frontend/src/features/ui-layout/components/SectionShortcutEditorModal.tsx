'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import Button from '@/components/ui/Button';
import Card from '@/components/ui/Card';
import type { SectionShortcutCandidate } from '@/features/ui-layout/shortcutCandidates';
import { cn } from '@/utils/cn';

type SectionShortcutEditorModalProps = {
  open: boolean;
  title: string;
  candidates: SectionShortcutCandidate[];
  initialPinnedIds: string[];
  saving: boolean;
  onClose: () => void;
  onSave: (pinnedIds: string[]) => void;
  onReset: () => void;
};

export default function SectionShortcutEditorModal({
  open,
  title,
  candidates,
  initialPinnedIds,
  saving,
  onClose,
  onSave,
  onReset,
}: SectionShortcutEditorModalProps) {
  /** Yalnızca seçili kısayollar; sıra = gösterim sırası. */
  const [selectedOrdered, setSelectedOrdered] = useState<string[]>([]);

  const byId = useMemo(
    () => new Map(candidates.map((c) => [c.id, c] as const)),
    [candidates],
  );

  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => {
      const hasConfig = initialPinnedIds.length > 0;
      setSelectedOrdered(
        hasConfig
          ? initialPinnedIds.filter((id) => byId.has(id))
          : candidates.map((c) => c.id),
      );
    }, 0);
    return () => window.clearTimeout(t);
  }, [open, initialPinnedIds, candidates, byId]);

  const toggle = useCallback((id: string) => {
    setSelectedOrdered((prev) => {
      if (prev.includes(id)) {
        return prev.filter((x) => x !== id);
      }
      return [...prev, id];
    });
  }, []);

  const move = useCallback((index: number, dir: -1 | 1) => {
    setSelectedOrdered((prev) => {
      const next = [...prev];
      const j = index + dir;
      if (j < 0 || j >= next.length) return prev;
      const t = next[index];
      next[index] = next[j];
      next[j] = t;
      return next;
    });
  }, []);

  if (!open) return null;

  const orderedRows = selectedOrdered
    .map((id) => byId.get(id))
    .filter((c): c is SectionShortcutCandidate => Boolean(c));

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-950/45 p-4 backdrop-blur-sm">
      <Card
        className="flex max-h-[min(90vh,720px)] w-full max-w-lg flex-col rounded-[1.6rem] border border-border/80 bg-white"
        role="dialog"
        aria-modal="true"
        aria-labelledby="shortcut-editor-title"
      >
        <div className="flex items-start justify-between gap-3 border-b border-border/70 px-5 py-4">
          <h2 id="shortcut-editor-title" className="text-lg font-semibold text-text-heading">
            {title}
          </h2>
          <button
            type="button"
            className="rounded-xl p-2 text-text-muted hover:bg-slate-100 hover:text-text-heading"
            aria-label="Kapat"
            onClick={onClose}
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <p className="px-5 pt-3 text-sm text-text-body">
          Gösterilecek kısayolları işaretleyin; sırayı oklarla değiştirin. Kayıtlı düzen yoksa tüm
          uygulamalar gösterilir.
        </p>

        <div className="min-h-0 flex-1 overflow-y-auto px-3 py-3 sm:px-5">
          <ul className="space-y-1">
            {candidates.map((c) => {
              const checked = selectedOrdered.includes(c.id);
              return (
                <li
                  key={c.id}
                  className={cn(
                    'flex items-center gap-2 rounded-xl border border-transparent px-2 py-2',
                    checked && 'border-primary/15 bg-primary-soft/30',
                  )}
                >
                  <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                    <input
                      type="checkbox"
                      className="h-4 w-4 shrink-0 rounded border-border text-primary"
                      checked={checked}
                      onChange={() => toggle(c.id)}
                    />
                    <c.Icon className="h-4 w-4 shrink-0 text-primary" aria-hidden />
                    <span className="min-w-0 truncate text-sm font-medium text-text-heading">
                      {c.label}
                    </span>
                  </label>
                </li>
              );
            })}
          </ul>
        </div>

        <div className="border-t border-border/70 px-5 py-3">
          <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-text-muted">
            Seçili sıra
          </p>
          <ul className="max-h-40 space-y-1 overflow-y-auto">
            {orderedRows.length === 0 ? (
              <li className="text-sm text-text-muted">Henüz seçim yok.</li>
            ) : (
              orderedRows.map((c, idx) => (
                <li
                  key={c.id}
                  className="flex items-center gap-1 rounded-lg border border-border/60 bg-slate-50/80 px-2 py-1.5"
                >
                  <span className="min-w-0 flex-1 truncate text-sm text-text-heading">{c.label}</span>
                  <button
                    type="button"
                    className="rounded-lg p-1.5 text-text-muted hover:bg-white hover:text-primary"
                    aria-label="Yukarı"
                    disabled={idx === 0}
                    onClick={() => move(idx, -1)}
                  >
                    <ArrowUp className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    className="rounded-lg p-1.5 text-text-muted hover:bg-white hover:text-primary"
                    aria-label="Aşağı"
                    disabled={idx === orderedRows.length - 1}
                    onClick={() => move(idx, 1)}
                  >
                    <ArrowDown className="h-4 w-4" />
                  </button>
                </li>
              ))
            )}
          </ul>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border/70 px-5 py-4">
          <Button type="button" variant="ghost" onClick={onReset} disabled={saving}>
            Varsayılana dön
          </Button>
          <Button type="button" variant="secondary" onClick={onClose} disabled={saving}>
            İptal
          </Button>
          <Button
            type="button"
            onClick={() => onSave(selectedOrdered)}
            disabled={saving || selectedOrdered.length === 0}
          >
            {saving ? 'Kaydediliyor…' : 'Kaydet'}
          </Button>
        </div>
      </Card>
    </div>
  );
}
