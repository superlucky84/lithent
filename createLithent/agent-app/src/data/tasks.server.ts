// `.server` in the name keeps this file on the server: only loaders and actions
// may import it. If browser code does, the dev server and the build stop.
export type TaskStatus = 'open' | 'done';
export type TaskPriority = 'low' | 'medium' | 'high';

export type TaskRecord = {
  id: string;
  title: string;
  status: TaskStatus;
  priority: TaskPriority;
  /** Server-only audit metadata — never exposed to agentState by default. */
  internalAuditNote: string;
};

let seq = 3;
const tasks: TaskRecord[] = [
  {
    id: '1',
    title: 'Wire @lithent/router/agent into SSR app',
    status: 'done',
    priority: 'high',
    internalAuditNote: 'audit-internal-001',
  },
  {
    id: '2',
    title: 'Review confirmation policy for DELETE actions',
    status: 'open',
    priority: 'high',
    internalAuditNote: 'audit-internal-002',
  },
  {
    id: '3',
    title: 'Connect browser WebMCP or BYOK Copilot (Cmd+K)',
    status: 'open',
    priority: 'medium',
    internalAuditNote: 'audit-internal-003',
  },
];

export const listTasks = (filter: {
  status?: 'all' | TaskStatus;
  q?: string;
}): TaskRecord[] => {
  const status = filter.status || 'all';
  const q = (filter.q || '').trim().toLowerCase();
  return tasks
    .filter(t => (status === 'all' ? true : t.status === status))
    .filter(t => (!q ? true : t.title.toLowerCase().includes(q)))
    .map(t => ({ ...t }));
};

export const getTask = (id: string): TaskRecord | undefined => {
  const found = tasks.find(t => t.id === id);
  return found ? { ...found } : undefined;
};

export const createTask = (input: {
  title: string;
  priority?: TaskPriority;
}): TaskRecord => {
  const title = input.title.trim();
  if (!title) throw new Error('Title is required');
  const priority: TaskPriority =
    input.priority === 'low' || input.priority === 'high'
      ? input.priority
      : 'medium';
  const task: TaskRecord = {
    id: String(++seq),
    title,
    status: 'open',
    priority,
    internalAuditNote: `audit-internal-${seq}`,
  };
  tasks.unshift(task);
  return { ...task };
};

export const updateTaskStatus = (
  id: string,
  status: TaskStatus
): TaskRecord | undefined => {
  const found = tasks.find(t => t.id === id);
  if (!found) return undefined;
  found.status = status;
  return { ...found };
};

export const deleteTask = (id: string): boolean => {
  const idx = tasks.findIndex(t => t.id === id);
  if (idx < 0) return false;
  tasks.splice(idx, 1);
  return true;
};
