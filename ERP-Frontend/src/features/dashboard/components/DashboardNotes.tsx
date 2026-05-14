'use client';

import { useEffect, useRef, useState } from 'react';
import { Check, Loader2, MoreHorizontal, Pin, Plus, StickyNote, Trash2 } from 'lucide-react';
import type { NotePage } from '@/features/auth/services/userApi';
import { getMyNotes, saveMyNotes } from '@/features/auth/services/userApi';
import { cn } from '@/utils/cn';

type SaveState = 'idle' | 'saving' | 'saved' | 'error';

function newPage(title?: string): NotePage {
  return { id: crypto.randomUUID(), title: title ?? 'Not', content: '' };
}

function preview(content: string): string {
  const t = content.trim().replace(/\s+/g, ' ');
  if (!t) return 'Boş not';
  return t.length > 72 ? `${t.slice(0, 72)}…` : t;
}

export default function DashboardNotes() {
  const [pages, setPages] = useState<NotePage[]>([]);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [saveState, setSaveState] = useState<SaveState>('idle');
  const [pinned, setPinned] = useState<Record<string, boolean>>({});
  const [menuId, setMenuId] = useState<string | null>(null);
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    getMyNotes()
      .then(({ pages: loadedPages }) => {
        const initial = loadedPages.length > 0 ? loadedPages : [newPage('Notlarım')];
        setPages(initial);
        setActiveId(initial[0].id);
        setLoaded(true);
      })
      .catch(() => {
        const fallback = [newPage('Notlarım')];
        setPages(fallback);
        setActiveId(fallback[0].id);
        setLoaded(true);
      });
  }, []);

  const persist = (updated: NotePage[]) => {
    if (debounceRef.current) clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(async () => {
      setSaveState('saving');
      try {
        await saveMyNotes({ pages: updated });
        setSaveState('saved');
        setTimeout(() => setSaveState('idle'), 2000);
      } catch {
        setSaveState('error');
        setTimeout(() => setSaveState('idle'), 3000);
      }
    }, 800);
  };

  const updatePages = (updated: NotePage[]) => {
    setPages(updated);
    persist(updated);
  };

  const handleContentChange = (e: React.ChangeEvent<HTMLTextAreaElement>) => {
    const val = e.target.value;
    const updated = pages.map((p) => (p.id === activeId ? { ...p, content: val } : p));
    updatePages(updated);
  };

  const addPage = () => {
    const idx = pages.length + 1;
    const page = newPage(`Not ${idx}`);
    const updated = [...pages, page];
    updatePages(updated);
    setActiveId(page.id);
  };

  const deletePage = (id: string) => {
    setMenuId(null);
    const updated = pages.filter((p) => p.id !== id);
    if (updated.length === 0) {
      const fresh = newPage('Notlarım');
      setPages([fresh]);
      setActiveId(fresh.id);
      persist([fresh]);
      return;
    }
    if (activeId === id) {
      setActiveId(updated[0].id);
    }
    updatePages(updated);
  };

  const togglePin = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setPinned((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const activePage = pages.find((p) => p.id === activeId);

  return (
    <div
      id="notlar-paneli"
      className="grid w-full min-w-0 overflow-hidden rounded-[var(--radius-lg)] border border-border bg-white shadow-sm lg:grid-cols-[360px_1fr]"
    >
      <div className="flex items-center justify-between gap-2 border-b border-border px-4 py-3 lg:col-span-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-[var(--warning-light)] text-warning ring-1 ring-amber-100">
            <StickyNote className="h-4 w-4" aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-text-heading">Notlarım</h2>
            <p className="text-[11px] text-text-muted">Kısa not kartları</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className="hidden h-4 items-center sm:flex">
            {saveState === 'saving' && (
              <Loader2 className="h-3.5 w-3.5 animate-spin text-slate-400" aria-hidden />
            )}
            {saveState === 'saved' && (
              <span className="flex items-center gap-0.5 text-[10px] font-semibold text-emerald-600">
                <Check className="h-3 w-3" aria-hidden /> Kaydedildi
              </span>
            )}
            {saveState === 'error' && (
              <span className="text-[10px] font-semibold text-red-500">Hata</span>
            )}
          </span>
          <button
            type="button"
            onClick={addPage}
            className="inline-flex items-center gap-1 rounded-[var(--radius-md)] border border-border bg-white px-3 py-2 text-xs font-semibold text-text-body shadow-sm transition hover:border-primary/30 hover:bg-primary-soft hover:text-primary"
          >
            <Plus className="h-3.5 w-3.5" aria-hidden />
            Not ekle
          </button>
        </div>
      </div>

      <div className="max-h-[320px] min-h-0 overflow-y-auto border-b border-border p-3 lg:max-h-[420px] lg:border-b-0 lg:border-r">
        {!loaded ? (
          <p className="py-8 text-center text-xs text-slate-400">Yükleniyor…</p>
        ) : (
          <ul className="space-y-2">
            {pages.map((page) => {
              const active = page.id === activeId;
              return (
                <li key={page.id}>
                  <div
                    role="button"
                    tabIndex={0}
                    onClick={() => setActiveId(page.id)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setActiveId(page.id);
                      }
                    }}
                    className={cn(
                      'relative w-full cursor-pointer rounded-[var(--radius-md)] border p-3 text-left transition',
                      active
                        ? 'border-primary/30 bg-primary-soft shadow-sm ring-2 ring-primary/10'
                        : 'border-border bg-white hover:border-primary/20 hover:bg-slate-50',
                      pinned[page.id] && !active && 'border-amber-200/70',
                    )}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="min-w-0 flex-1 truncate text-sm font-semibold text-slate-900">
                        {page.title}
                      </p>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={(e) => togglePin(page.id, e)}
                          className={cn(
                            'rounded-lg p-1 text-slate-400 transition hover:bg-white hover:text-amber-600',
                            pinned[page.id] && 'text-amber-600',
                          )}
                          aria-label={pinned[page.id] ? 'Sabitlemeyi kaldır' : 'Sabitle'}
                        >
                          <Pin
                            className={cn('h-3.5 w-3.5', pinned[page.id] && 'fill-amber-400 text-amber-600')}
                            aria-hidden
                          />
                        </button>
                        <div className="relative">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setMenuId((id) => (id === page.id ? null : page.id));
                            }}
                            className="rounded-lg p-1 text-slate-400 hover:bg-white hover:text-slate-600"
                            aria-label="Not menüsü"
                          >
                            <MoreHorizontal className="h-3.5 w-3.5" aria-hidden />
                          </button>
                          {menuId === page.id ? (
                            <>
                              <button
                                type="button"
                                className="fixed inset-0 z-10 cursor-default"
                                aria-label="Kapat"
                                onClick={() => setMenuId(null)}
                              />
                              <div className="absolute right-0 top-full z-20 mt-1 w-36 overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-xs shadow-lg">
                                <button
                                  type="button"
                                  className="flex w-full items-center gap-2 px-3 py-2 text-left text-rose-600 hover:bg-rose-50"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (pages.length > 1) deletePage(page.id);
                                    else setMenuId(null);
                                  }}
                                >
                                  <Trash2 className="h-3.5 w-3.5" aria-hidden />
                                  Sil
                                </button>
                              </div>
                            </>
                          ) : null}
                        </div>
                      </div>
                    </div>
                    <p className="mt-1 line-clamp-3 text-[11px] leading-relaxed text-text-muted">
                      {preview(page.content)}
                    </p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>

      <div className="flex min-h-[260px] flex-col p-3 sm:p-4">
        {!loaded ? null : (
          <textarea
            value={activePage?.content ?? ''}
            onChange={handleContentChange}
            placeholder="Seçili notu düzenleyin… Otomatik kaydedilir."
            className="min-h-[240px] flex-1 resize-y rounded-[var(--radius-md)] border border-border bg-slate-50 p-4 text-sm leading-7 text-text-heading placeholder:text-text-muted focus:border-primary focus:bg-white focus:outline-none focus:ring-4 focus:ring-primary/12"
            aria-label="Not içeriği"
          />
        )}
      </div>

      <div className="border-t border-border px-3 py-2.5 text-center lg:col-span-2">
        <button
          type="button"
          className="text-xs font-medium text-sky-700 hover:underline"
          onClick={() =>
            document.getElementById('notlar-paneli')?.scrollIntoView({
              behavior: 'smooth',
              block: 'start',
            })
          }
        >
          Tüm notları görüntüle
        </button>
      </div>
    </div>
  );
}
