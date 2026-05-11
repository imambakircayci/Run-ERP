'use client';

import { useMemo, useState } from 'react';
import {
  ClipboardList,
  ListFilter,
  Loader2,
  MoreHorizontal,
  Plus,
  Trash2,
  UserPlus,
} from 'lucide-react';
import type { TaskItem, TaskLane, TaskPriority } from '@/features/auth/services/userApi';
import Button from '@/components/ui/Button';
import { TASK_LANE_ORDER, taskLaneLabel, todayIsoString } from '@/features/dashboard/lib/taskLane';
import { cn } from '@/utils/cn';

const COL_SURFACE: Record<
  TaskLane,
  { head: string; col: string; badge: string }
> = {
  assigned: {
    head: 'border-b border-sky-200/70 bg-sky-100/85 text-sky-950',
    col: 'border-slate-200/80 bg-slate-50/40',
    badge: 'bg-white/90 text-sky-800 ring-1 ring-sky-200/60',
  },
  in_progress: {
    head: 'border-b border-amber-200/70 bg-amber-100/85 text-amber-950',
    col: 'border-slate-200/80 bg-slate-50/40',
    badge: 'bg-white/90 text-amber-900 ring-1 ring-amber-200/60',
  },
  delayed: {
    head: 'border-b border-rose-200/70 bg-rose-100/85 text-rose-950',
    col: 'border-slate-200/80 bg-slate-50/40',
    badge: 'bg-white/90 text-rose-800 ring-1 ring-rose-200/60',
  },
  completed: {
    head: 'border-b border-emerald-200/70 bg-emerald-100/85 text-emerald-950',
    col: 'border-slate-200/80 bg-slate-50/40',
    badge: 'bg-white/90 text-emerald-800 ring-1 ring-emerald-200/60',
  },
};

function priorityLabel(p: TaskPriority): string {
  if (p === 'high') return 'Yüksek';
  if (p === 'low') return 'Düşük';
  return 'Orta';
}

function priorityPillClass(p: TaskPriority): string {
  if (p === 'high') return 'bg-rose-100 text-rose-800 ring-rose-200/80';
  if (p === 'low') return 'bg-slate-100 text-slate-600 ring-slate-200/80';
  return 'bg-amber-50 text-amber-800 ring-amber-200/80';
}

function formatShortDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  if (!y || !m || !d) return iso;
  return new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short' }).format(
    new Date(y, m - 1, d),
  );
}

function cyclePriority(p: TaskPriority): TaskPriority {
  if (p === 'high') return 'medium';
  if (p === 'medium') return 'low';
  return 'high';
}

function daysOverdue(taskDate: string): number | null {
  const today = todayIsoString();
  if (taskDate >= today) return null;
  const a = new Date(`${taskDate}T12:00:00`);
  const b = new Date(`${today}T12:00:00`);
  const ms = b.getTime() - a.getTime();
  const days = Math.floor(ms / 86400000);
  return days > 0 ? days : null;
}

type DashboardTaskTrackerProps = {
  tasks: TaskItem[];
  loaded: boolean;
  saving: boolean;
  onTasksChange: (next: TaskItem[]) => void;
  searchFilter: string;
  userInitial: string;
};

export default function DashboardTaskTracker({
  tasks,
  loaded,
  saving,
  onTasksChange,
  searchFilter,
  userInitial,
}: DashboardTaskTrackerProps) {
  const q = searchFilter.trim().toLowerCase();
  const visibleTasks = useMemo(
    () => (q ? tasks.filter((t) => t.text.toLowerCase().includes(q)) : tasks),
    [tasks, q],
  );

  const byLane = (lane: TaskLane) => visibleTasks.filter((t) => t.lane === lane);

  const setLane = (id: string, lane: TaskLane) => {
    onTasksChange(
      tasks.map((t) =>
        t.id === id
          ? { ...t, lane, done: lane === 'completed', priority: t.priority ?? 'medium' }
          : t,
      ),
    );
  };

  const setPriority = (id: string, priority: TaskPriority) => {
    onTasksChange(tasks.map((t) => (t.id === id ? { ...t, priority } : t)));
  };

  const deleteTask = (id: string) => {
    onTasksChange(tasks.filter((t) => t.id !== id));
  };

  const setTextAction = (id: string, text: string) => {
    onTasksChange(tasks.map((t) => (t.id === id ? { ...t, text } : t)));
  };

  const addTask = (lane: TaskLane) => {
    const today = todayIsoString();
    onTasksChange([
      ...tasks,
      {
        id: crypto.randomUUID(),
        text: 'Yeni görev',
        date: today,
        lane,
        done: lane === 'completed',
        priority: 'medium',
      },
    ]);
  };

  return (
    <div className="flex w-full min-w-0 flex-col overflow-hidden rounded-[var(--radius-lg)] border border-border bg-white shadow-sm">
      <div className="flex flex-col gap-4 border-b border-slate-100 px-4 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-5 lg:px-6">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[var(--radius-md)] bg-primary-soft text-primary ring-1 ring-indigo-100">
            <ClipboardList className="h-5 w-5" strokeWidth={1.75} aria-hidden />
          </span>
          <div className="min-w-0">
            <h2 className="font-display text-base font-semibold tracking-tight text-text-heading">İş takibi</h2>
            <p className="text-xs text-text-muted">Kanban panosu. Geniş görünüm için sütunlar yatay kaydırılır.</p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {saving ? (
            <span className="inline-flex items-center gap-1 text-xs text-slate-500">
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden />
              Kaydediliyor…
            </span>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="h-9 gap-1.5 rounded-xl border-slate-200 bg-white text-slate-700 shadow-sm"
            title="Yakında: süzme seçenekleri"
            disabled
          >
            <ListFilter className="h-3.5 w-3.5" aria-hidden />
            Filtre
          </Button>
          <Button
            type="button"
            variant="primary"
            size="sm"
            className="h-9 gap-1.5 rounded-xl shadow-md"
            onClick={() => addTask('assigned')}
          >
            <UserPlus className="h-3.5 w-3.5" aria-hidden />
            Birine görev ata
          </Button>
        </div>
      </div>

      <div className="flex min-h-0 gap-4 overflow-x-auto p-4 pb-5 lg:p-5">
        {!loaded ? (
          <div className="col-span-full flex flex-1 items-center justify-center py-16 text-sm text-slate-500">
            Görevler yükleniyor…
          </div>
        ) : (
          TASK_LANE_ORDER.map((lane) => (
            <KanbanColumn
              key={lane}
              lane={lane}
              tasks={byLane(lane)}
              userInitial={userInitial}
              onAdd={() => addTask(lane)}
              onLaneChange={setLane}
              onPriorityChange={setPriority}
              onDelete={deleteTask}
              onTextChange={setTextAction}
            />
          ))
        )}
      </div>
    </div>
  );
}

function KanbanColumn({
  lane,
  tasks,
  userInitial,
  onAdd,
  onLaneChange,
  onPriorityChange,
  onDelete,
  onTextChange,
}: {
  lane: TaskLane;
  tasks: TaskItem[];
  userInitial: string;
  onAdd: () => void;
  onLaneChange: (id: string, lane: TaskLane) => void;
  onPriorityChange: (id: string, p: TaskPriority) => void;
  onDelete: (id: string) => void;
  onTextChange: (id: string, text: string) => void;
}) {
  const style = COL_SURFACE[lane];
  return (
    <div
      className={cn(
        'flex min-h-[360px] w-[280px] shrink-0 flex-col overflow-hidden rounded-[var(--radius-lg)] border sm:w-[320px] xl:w-[340px]',
        style.col,
      )}
    >
      <div
        className={cn(
          'flex items-center justify-between gap-2 px-3 py-3.5 text-sm font-semibold sm:px-3.5',
          style.head,
        )}
      >
        <span className="truncate">{taskLaneLabel(lane)}</span>
        <span
          className={cn(
            'rounded-full px-2.5 py-1 text-xs font-bold tabular-nums',
            style.badge,
          )}
        >
          {tasks.length}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-3.5 overflow-y-auto p-3 sm:p-3.5">
        {tasks.map((task) => (
          <KanbanCard
            key={task.id}
            task={task}
            userInitial={userInitial}
            onLaneChange={onLaneChange}
            onPriorityChange={onPriorityChange}
            onDelete={onDelete}
            onTextChange={onTextChange}
          />
        ))}
      </div>
      <button
        type="button"
        onClick={onAdd}
        className="mx-3 mb-3 flex items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300/90 bg-white/90 py-3 text-sm font-semibold text-sky-700 transition hover:bg-sky-50/80 sm:mx-3.5 sm:mb-3.5"
      >
        <Plus className="h-4 w-4" aria-hidden />
        Yeni görev
      </button>
    </div>
  );
}

function KanbanCard({
  task,
  userInitial,
  onLaneChange,
  onPriorityChange,
  onDelete,
  onTextChange,
}: {
  task: TaskItem;
  userInitial: string;
  onLaneChange: (id: string, lane: TaskLane) => void;
  onPriorityChange: (id: string, p: TaskPriority) => void;
  onDelete: (id: string) => void;
  onTextChange: (id: string, text: string) => void;
}) {
  const p = task.priority ?? 'medium';
  const [menuOpen, setMenuOpen] = useState(false);
  const initials = (userInitial || 'K').trim().slice(0, 2).toUpperCase() || 'K';
  const overdue = !task.done && task.lane !== 'completed' ? daysOverdue(task.date) : null;

  return (
    <article className="rounded-[var(--radius-lg)] border border-border bg-white p-4 shadow-sm ring-1 ring-slate-900/[0.03]">
      <div className="flex items-start justify-between gap-3">
        <button
          type="button"
          onClick={() => onPriorityChange(task.id, cyclePriority(p))}
          className={cn(
            'rounded-full px-3 py-1 text-xs font-bold uppercase tracking-wide ring-1 ring-inset transition hover:opacity-90',
            priorityPillClass(p),
          )}
          title="Öncelik"
        >
          {priorityLabel(p)}
        </button>
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="rounded-lg p-1.5 text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
            aria-expanded={menuOpen}
            aria-label="Görev menüsü"
          >
            <MoreHorizontal className="h-5 w-5" aria-hidden />
          </button>
          {menuOpen ? (
            <>
              <button
                type="button"
                className="fixed inset-0 z-10 cursor-default"
                aria-label="Menüyü kapat"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute right-0 top-full z-20 mt-1.5 min-w-[11.5rem] overflow-hidden rounded-xl border border-slate-200 bg-white py-1 text-sm shadow-lg">
                <p className="px-3 py-2 text-[11px] font-semibold uppercase tracking-wide text-slate-400">
                  Taşı
                </p>
                {TASK_LANE_ORDER.map((lane) => (
                  <button
                    key={lane}
                    type="button"
                    className={cn(
                      'flex w-full px-3 py-2.5 text-left hover:bg-sky-50',
                      task.lane === lane && 'bg-sky-50/80 font-medium text-sky-800',
                    )}
                    onClick={() => {
                      onLaneChange(task.id, lane);
                      setMenuOpen(false);
                    }}
                  >
                    {taskLaneLabel(lane)}
                  </button>
                ))}
                <div className="my-1 border-t border-slate-100" />
                <button
                  type="button"
                  className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-rose-600 hover:bg-rose-50"
                  onClick={() => {
                    onDelete(task.id);
                    setMenuOpen(false);
                  }}
                >
                  <Trash2 className="h-4 w-4" aria-hidden />
                  Sil
                </button>
              </div>
            </>
          ) : null}
        </div>
      </div>
      <textarea
        value={task.text}
        onChange={(e) => onTextChange(task.id, e.target.value)}
        rows={4}
        className={cn(
          'mt-3 min-h-[6rem] w-full resize-y rounded-[var(--radius-md)] border border-border bg-slate-50 px-3 py-2.5 text-sm leading-relaxed text-text-heading placeholder:text-text-muted focus:border-primary focus:bg-white focus:outline-none focus:ring-4 focus:ring-primary/12',
          task.lane === 'completed' && 'text-slate-400 line-through',
        )}
        aria-label="Görev metni"
      />
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className="inline-flex items-center gap-2.5 text-sm font-medium text-text-body">
          <span className="flex h-9 w-9 items-center justify-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">
            {initials}
          </span>
          Sen
        </span>
        <div className="text-right">
          <time className="text-xs font-medium text-slate-600" dateTime={task.date}>
            {formatShortDate(task.date)}
          </time>
          {overdue ? (
            <p className="mt-0.5 text-xs font-semibold text-red-600">{overdue} gün gecikti</p>
          ) : null}
        </div>
      </div>
    </article>
  );
}
