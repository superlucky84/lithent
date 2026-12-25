import { mount } from 'lithent';
import { Form, Link, data, redirect } from '@lithent/router';
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
  RouteProps,
} from '@lithent/router';
import { defineRouteAgent } from '@lithent/router/agent';
import { deleteTask, getTask, updateTaskStatus } from '@/data/tasks.server';
import type { TaskStatus } from '@/data/tasks.server';

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const task = params.id ? getTask(params.id) : undefined;
  if (!task) {
    throw data(null, { status: 404, statusText: 'Task Not Found' });
  }
  // Demo-only: `task.internalAuditNote` illustrates `exposeLoaderData` allow-listing.
  // In production, omit real server secrets before returning from a loader because
  // loader payloads are serialized into the SSR hydration script for the browser.
  return task;
};

export const action = async ({ params, request }: ActionFunctionArgs) => {
  const id = params.id;
  if (!id) throw data(null, { status: 400, statusText: 'Missing Task ID' });

  if (request.method === 'DELETE') {
    deleteTask(id);
    return redirect('/');
  }

  const formData = await request.formData();
  const nextStatus = formData.get('status') === 'done' ? 'done' : 'open';
  const updated = updateTaskStatus(id, nextStatus as TaskStatus);
  if (!updated) throw data(null, { status: 404, statusText: 'Task Not Found' });
  return { updated: true, status: updated.status };
};

export const handle = defineRouteAgent({
  title: 'Task Detail',
  description: 'Inspect, update status, or delete a single task',
  // Explicitly omit `internalAuditNote` from agentState (security by default).
  exposeLoaderData: ['id', 'title', 'status', 'priority'],
  exposeActionData: ['updated', 'status'],
  actions: [
    {
      name: 'set_task_status',
      description: 'Update this task status to open or done',
      method: 'PATCH',
      params: {
        status: {
          type: String,
          enum: ['open', 'done'],
          required: true,
        },
      },
    },
    {
      name: 'delete_task',
      description: 'Permanently delete this task and return to the board',
      method: 'DELETE',
    },
  ],
});

export const meta: MetaFunction<typeof loader> = ({ data: task }) => [
  {
    title: task
      ? `#${task.id} ${task.title} · Lithent Agent App`
      : 'Task · Lithent Agent App',
  },
];

export default mount<RouteProps<typeof loader, unknown, typeof action>>(
  () => props => {
    const task = props.loaderData;
    const toggleTo = task.status === 'done' ? 'open' : 'done';

    return (
      <article class="space-y-6">
        <Link to="/" class="text-sm text-stone-500 hover:text-stone-900">
          ← Back to board
        </Link>

        <div class="rounded-2xl border border-stone-200 bg-white p-6 shadow-xs">
          <div class="flex items-start justify-between gap-4">
            <div>
              <p class="text-xs font-semibold uppercase tracking-wide text-stone-400">
                Task #{task.id} · {task.priority} priority
              </p>
              <h1
                class="mt-1 text-2xl font-bold text-stone-900"
                data-testid="task-title"
              >
                {task.title}
              </h1>
            </div>
            <span
              data-testid="task-status"
              class={
                task.status === 'done'
                  ? 'rounded-full bg-emerald-100 px-3 py-1 text-xs font-semibold text-emerald-700'
                  : 'rounded-full bg-amber-100 px-3 py-1 text-xs font-semibold text-amber-700'
              }
            >
              {task.status}
            </span>
          </div>

          <div class="mt-6 flex flex-wrap gap-3">
            <Form method="patch">
              <input type="hidden" name="status" value={toggleTo} />
              <button
                type="submit"
                class="rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
              >
                Mark as {toggleTo}
              </button>
            </Form>

            <Form method="delete">
              <button
                type="submit"
                class="rounded-lg border border-red-200 bg-red-50 px-4 py-2 text-sm font-medium text-red-700 hover:bg-red-100"
              >
                Delete task
              </button>
            </Form>
          </div>
        </div>
      </article>
    );
  }
);
