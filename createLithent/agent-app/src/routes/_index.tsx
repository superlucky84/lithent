import { mount } from 'lithent';
import { Form, Link } from '@lithent/router';
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
  RouteProps,
} from '@lithent/router';
import { defineRouteAgent } from '@lithent/router/agent';
import { createTask, listTasks } from '@/data/tasks.server';
import type { TaskPriority, TaskStatus } from '@/data/tasks.server';

type BoardSearch = {
  status: 'all' | TaskStatus;
  q: string;
};

export const validateSearch = (raw: Record<string, unknown>): BoardSearch => ({
  status: raw.status === 'open' || raw.status === 'done' ? raw.status : 'all',
  q: typeof raw.q === 'string' ? raw.q : '',
});

export const loader = async ({
  search,
}: LoaderFunctionArgs<typeof validateSearch>) => {
  const filter = search || { status: 'all' as const, q: '' };
  const items = listTasks(filter);
  return {
    tasks: items.map(({ id, title, status, priority }) => ({
      id,
      title,
      status,
      priority,
    })),
    total: items.length,
    // Demo-only marker to illustrate `exposeLoaderData` allow-listing (defense-in-depth).
    // Note: loader return values are still serialized to the browser for SSR hydration;
    // in production, never return real secrets or credentials from a route loader.
    internalToken: 'server-only-never-exposed',
  };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const formData = await request.formData();
  const title = String(formData.get('title') || '').trim();
  const priority = String(formData.get('priority') || 'medium') as TaskPriority;
  if (!title) {
    return { error: 'Task title cannot be empty.' };
  }
  const created = createTask({ title, priority });
  return { createdId: created.id, title: created.title };
};

export const handle = defineRouteAgent({
  title: 'Task Board',
  description: 'List, filter, and create workspace tasks',
  exposeLoaderData: ['tasks', 'total'],
  exposeActionData: ['createdId', 'title', 'error'],
  actions: [
    {
      name: 'create_task',
      description: 'Create a new task on the board',
      method: 'POST',
      params: {
        title: { type: String, required: true, description: 'Task title' },
        priority: {
          type: String,
          enum: ['low', 'medium', 'high'],
          description: 'Task priority',
        },
      },
    },
  ],
});

export const meta: MetaFunction = () => [
  { title: 'Task Board · Lithent Agent App' },
];

export default mount<
  RouteProps<typeof loader, typeof validateSearch, typeof action>
>(() => props => {
  const { tasks, total } = props.loaderData;
  const search = props.search;

  return (
    <div class="space-y-8">
      <section class="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 class="text-3xl font-bold tracking-tight">Task Board</h1>
          <p class="mt-1 text-sm text-stone-600">
            Humans, WebMCP browser agents, and the Cmd+K Copilot share these
            exact routes and actions.
          </p>
        </div>
        <div class="flex gap-2 text-sm">
          {(['all', 'open', 'done'] as const).map(tab => (
            <Link
              key={tab}
              to={tab === 'all' ? '/' : `/?status=${tab}`}
              class={
                search.status === tab
                  ? 'rounded-lg bg-stone-900 px-3 py-1.5 font-medium text-white'
                  : 'rounded-lg border border-stone-200 bg-white px-3 py-1.5 text-stone-700 hover:bg-stone-100'
              }
            >
              {tab}
            </Link>
          ))}
        </div>
      </section>

      <section class="rounded-2xl border border-stone-200 bg-white p-5 shadow-xs">
        <h2 class="text-sm font-semibold uppercase tracking-wide text-stone-500">
          Add Task (POST action)
        </h2>
        <Form method="post" class="mt-3 flex flex-wrap gap-2">
          <input
            type="text"
            name="title"
            required
            placeholder="Describe a new task..."
            class="min-w-[14rem] flex-1 rounded-lg border border-stone-300 px-3 py-2 text-sm"
          />
          <select
            name="priority"
            class="rounded-lg border border-stone-300 bg-white px-3 py-2 text-sm"
          >
            <option value="medium">medium</option>
            <option value="high">high</option>
            <option value="low">low</option>
          </select>
          <button
            type="submit"
            class="rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
          >
            Create
          </button>
        </Form>
        {props.actionData && 'error' in props.actionData && (
          <p class="mt-2 text-sm text-red-600">{props.actionData.error}</p>
        )}
      </section>

      <section>
        <p class="mb-3 text-xs font-semibold uppercase tracking-wide text-stone-500">
          Showing {total} task{total === 1 ? '' : 's'}
        </p>
        <ul class="space-y-2.5" data-testid="task-list">
          {tasks.map(task => (
            <li
              key={task.id}
              class="flex items-center justify-between rounded-xl border border-stone-200 bg-white px-4 py-3.5 transition hover:border-stone-400"
            >
              <Link
                to={`/tasks/${task.id}`}
                class="flex-1 font-medium text-stone-900 hover:underline"
              >
                <span class="mr-2 text-stone-400">#{task.id}</span>
                {task.title}
              </Link>
              <div class="flex items-center gap-2 text-xs">
                <span class="rounded-full bg-stone-100 px-2.5 py-0.5 font-medium text-stone-600">
                  {task.priority}
                </span>
                <span
                  class={
                    task.status === 'done'
                      ? 'rounded-full bg-emerald-100 px-2.5 py-0.5 font-semibold text-emerald-700'
                      : 'rounded-full bg-amber-100 px-2.5 py-0.5 font-semibold text-amber-700'
                  }
                >
                  {task.status}
                </span>
              </div>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
});
