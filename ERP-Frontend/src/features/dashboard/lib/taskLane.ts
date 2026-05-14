import type { TaskItem, TaskLane, TasksPayload } from '@/features/auth/services/userApi';

export function todayIsoString(): string {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d.toISOString().slice(0, 10);
}

export function normalizeTask(t: TaskItem, todayIso: string): TaskItem {
  const priority = t.priority ?? 'medium';
  if (t.done || t.lane === 'completed') {
    return { ...t, lane: 'completed', done: true, priority };
  }
  if (t.lane) {
    return { ...t, done: false, priority };
  }
  const lane: TaskLane = t.date < todayIso ? 'delayed' : 'assigned';
  return { ...t, lane, done: false, priority };
}

export function normalizeTasksPayload(raw: TasksPayload, todayIso: string): TasksPayload {
  return { tasks: raw.tasks.map((t) => normalizeTask(t, todayIso)) };
}

export const TASK_LANE_ORDER: TaskLane[] = [
  'assigned',
  'in_progress',
  'delayed',
  'completed',
];

export function taskLaneLabel(lane: TaskLane): string {
  const map: Record<TaskLane, string> = {
    assigned: 'Bana atananlar',
    in_progress: 'Devam edenler',
    delayed: 'Gecikmişler',
    completed: 'Tamamlananlar',
  };
  return map[lane];
}
