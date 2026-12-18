import { mount, mountCallback } from 'lithent';
import type { ActionConfirmContext } from 'lithent/agent';
import { appAgentBridge } from '@/agent/bridge';

type PendingRequest = {
  ctx: ActionConfirmContext;
  routePath?: string;
  resolve: (approved: boolean) => void;
};

const readCurrentRoutePath = (): string | undefined => {
  const router = appAgentBridge.getState().router;
  if (router && typeof router === 'object') {
    const loc = (router as Record<string, unknown>).location;
    if (loc && typeof loc === 'object') {
      const pathname = (loc as Record<string, unknown>).pathname;
      const search = (loc as Record<string, unknown>).search;
      if (typeof pathname === 'string') {
        return `${pathname}${typeof search === 'string' ? search : ''}`;
      }
    }
  }
  return undefined;
};

/**
 * Shared confirmation modal for every mutating agent call (WebMCP or Cmd+K Copilot).
 * Wired via `appAgentBridge.setConfirmHandler(...)`.
 */
export const ConfirmModal = mount(renew => {
  const queue: PendingRequest[] = [];

  const finish = (approved: boolean) => {
    const current = queue.shift();
    renew();
    current?.resolve(approved);
  };

  mountCallback(() => {
    appAgentBridge.setConfirmHandler(ctx => {
      return new Promise<boolean>(resolve => {
        queue.push({ ctx, routePath: readCurrentRoutePath(), resolve });
        renew();
      });
    });

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && queue.length > 0) {
        event.preventDefault();
        event.stopImmediatePropagation();
        finish(false);
      }
    };
    window.addEventListener('keydown', onKeyDown, true);

    return () => {
      window.removeEventListener('keydown', onKeyDown, true);
      while (queue.length > 0) {
        queue.shift()?.resolve(false);
      }
      appAgentBridge.setConfirmHandler(null);
    };
  });

  return () => {
    const current = queue[0];
    if (!current) return null;
    const { ctx, routePath } = current;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Confirm agent action"
        data-testid="agent-confirm-modal"
        class="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs"
      >
        <div class="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl">
          <div class="flex items-center justify-between gap-2">
            <p class="text-xs font-semibold uppercase tracking-wider text-amber-600">
              Agent Action Approval Required
            </p>
            {queue.length > 1 && (
              <span class="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-700">
                1 of {queue.length}
              </span>
            )}
          </div>
          <h2 class="mt-1 text-lg font-bold text-stone-900">{ctx.name}</h2>
          <p class="mt-1 text-sm text-stone-600">{ctx.description}</p>
          {routePath && (
            <p class="mt-2 text-xs text-stone-500">
              Target route:{' '}
              <code class="rounded bg-stone-100 px-1.5 py-0.5 text-stone-800">
                {routePath}
              </code>
            </p>
          )}
          <pre class="mt-4 max-h-48 overflow-auto rounded-xl bg-stone-900 p-3 text-xs text-stone-100">
            {JSON.stringify(ctx.args, null, 2)}
          </pre>
          <div class="mt-5 flex justify-end gap-2">
            <button
              type="button"
              data-testid="agent-confirm-reject"
              onClick={() => finish(false)}
              class="rounded-lg border border-stone-300 px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-100"
            >
              Reject
            </button>
            <button
              type="button"
              data-testid="agent-confirm-approve"
              onClick={() => finish(true)}
              class="rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
            >
              Approve &amp; Run
            </button>
          </div>
        </div>
      </div>
    );
  };
});
