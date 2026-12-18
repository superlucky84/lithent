import { mount, mountCallback } from 'lithent';
import type { ActionConfirmContext } from 'lithent/agent';
import { appAgentBridge } from '@/agent/bridge';

type PendingRequest = {
  ctx: ActionConfirmContext;
  resolve: (approved: boolean) => void;
};

/**
 * Shared confirmation modal for every mutating agent call (WebMCP or Cmd+K Copilot).
 * Wired via `appAgentBridge.setConfirmHandler(...)`.
 */
export const ConfirmModal = mount(renew => {
  let pending: PendingRequest | null = null;

  const finish = (approved: boolean) => {
    const current = pending;
    pending = null;
    renew();
    current?.resolve(approved);
  };

  mountCallback(() => {
    appAgentBridge.setConfirmHandler(ctx => {
      return new Promise<boolean>(resolve => {
        if (pending) pending.resolve(false);
        pending = { ctx, resolve };
        renew();
      });
    });

    return () => {
      if (pending) {
        pending.resolve(false);
        pending = null;
      }
      appAgentBridge.setConfirmHandler(null);
    };
  });

  return () => {
    if (!pending) return null;
    const { ctx } = pending;

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Confirm agent action"
        data-testid="agent-confirm-modal"
        class="fixed inset-0 z-50 flex items-center justify-center bg-stone-950/60 p-4 backdrop-blur-xs"
      >
        <div class="w-full max-w-md rounded-2xl border border-stone-200 bg-white p-6 shadow-2xl">
          <p class="text-xs font-semibold uppercase tracking-wider text-amber-600">
            Agent Action Approval Required
          </p>
          <h2 class="mt-1 text-lg font-bold text-stone-900">{ctx.name}</h2>
          <p class="mt-1 text-sm text-stone-600">{ctx.description}</p>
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
