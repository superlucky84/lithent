import { it, expect, vi } from 'vitest';
import { h, render as mountDom, nextTick } from 'lithent';
import { lstore, store } from 'lithent/helper';
import {
  AgentScope,
  createAgentBridge,
  connectWebMCP,
  type WebMCPTool,
} from 'lithent/agent';
import { pipe, SideEffect } from 'fp-pack';
import { createStore } from 'state-ref';
import {
  component,
  withGuard,
  withState,
  withStore,
  withActions,
  withInspection,
  withCache,
  defineAction,
  draftReview,
  draftSession,
  render,
} from '../index';

it('checks ordered guards before cache and shares typed actions with the scoped bridge', async () => {
  const bridge = createAgentBridge();
  const confirm = vi.fn(() => false);
  bridge.setConfirmHandler(confirm);
  const App = component(init =>
    pipe(
      init,
      withState('count', 0, { agent: 'counter' }),
      withActions(c => ({
        set: defineAction({
          description: 'Set count',
          params: { value: { type: Number, required: true } },
          confirm: true,
          writes: ['count'],
          run: ({ value }) => (c.count.v = value),
        }),
      })),
      withInspection('structure'),
      withCache(() => []),
      withGuard(
        c => c.count.v === 2,
        () => null
      ),
      withGuard(
        c => c.count.v > 0,
        c => <span>{c.count.v}</span>
      ),
      render(c => (
        <button onClick={() => c.actions.set({ value: 1 })}>Start</button>
      ))
    )
  );
  const root = document.createElement('div');
  const destroy = mountDom(
    <AgentScope bridge={bridge}>
      <App />
    </AgentScope>,
    root
  );
  root.querySelector('button')!.click();
  await nextTick();
  expect(confirm).not.toHaveBeenCalled();
  expect(bridge.getState()).toMatchObject({
    counter: 1,
    structure: {
      states: ['count'],
      actions: [{ name: 'set', writes: ['count'] }],
    },
  });
  expect((await bridge.callTool('set', { value: 2 })).ok).toBe(false);
  expect(root.textContent).toBe('1');
  confirm.mockReturnValue(true);
  expect((await bridge.callTool('set', { value: 2 })).ok).toBe(true);
  await nextTick();
  expect(root.textContent).toBe('');
  destroy();
  expect(bridge.listTools()).toHaveLength(0);
});

it('isolates bridge writes, rejects forbidden paths and SideEffects, supports partial approval and conflicts', async () => {
  const bridge = createAgentBridge();
  const watch = createStore({ shipping: { city: 'A' }, note: 'old' });
  const App = component(init =>
    pipe(
      init,
      withStore('order', watch, { agentDraft: true, agent: 'order' }),
      withActions(c => ({
        edit: defineAction({
          description: 'Edit',
          writes: ['order.shipping', 'order.note'],
          run: () => {
            c.order.shipping.city.value = 'B';
            c.order.note.value = 'new';
          },
        }),
        bad: defineAction({
          description: 'Invalid',
          writes: ['order.shipping'],
          run: () => {
            c.order.shipping.city.value = 'C';
            c.order.note.value = 'bad';
          },
        }),
        stop: defineAction({
          description: 'Stop',
          writes: ['order.note'],
          run: async () => {
            c.order.note.value = 'stop';
            return SideEffect.of(() => false);
          },
        }),
      })),
      render(c => (
        <div>
          <button onClick={() => c.actions.edit()}>Human</button>
          {c.order.shipping.city.value}
          {draftReview(c)}
        </div>
      ))
    )
  );
  const root = document.createElement('div');
  const destroy = mountDom(
    <AgentScope bridge={bridge}>
      <App />
    </AgentScope>,
    root
  );
  const click = (label: string) =>
    Array.from(root.querySelectorAll('button'))
      .find(b => b.textContent === label)!
      .click();
  for (const name of ['bad', 'stop'])
    expect((await bridge.callTool(name, {})).ok).toBe(false);
  expect(watch().value).toEqual({ shipping: { city: 'A' }, note: 'old' });
  const tools = new Map<string, WebMCPTool>();
  const disconnect = connectWebMCP(bridge, {
    target: {
      registerTool(tool) {
        tools.set(tool.name, tool);
      },
    },
  });
  expect(await tools.get('edit')!.execute({})).toMatchObject({
    ok: true,
    value: { pending: true },
  });
  await nextTick();
  expect(bridge.getState()).toMatchObject({ order: { note: 'old' } });
  expect(root.textContent).toContain('order.shipping.city');
  expect((await bridge.callTool('edit', {})).ok).toBe(false);
  watch().shipping.city.value = 'external';
  await nextTick();
  expect(root.textContent).toContain('conflict');
  click('Apply');
  expect(watch().note.value).toBe('old');
  await nextTick();
  root.querySelector('input')!.click();
  click('Partial Apply');
  await nextTick();
  expect(watch().value).toEqual({
    shipping: { city: 'external' },
    note: 'new',
  });
  await bridge.callTool('edit', {});
  await nextTick();
  click('Discard');
  expect(watch().shipping.city.value).toBe('external');
  disconnect();
  click('Human');
  expect(watch().shipping.city.value).toBe('B');
  destroy();
});

it('keeps delegated actions isolated across awaits and cleans up on unmount', async () => {
  const bridge = createAgentBridge();
  const watch = createStore({ amount: 1 });
  let release!: () => void;
  const wait = new Promise<void>(resolve => {
    release = resolve;
  });
  const App = component(init =>
    pipe(
      init,
      withStore(watch, { agentDraft: true }),
      withActions(c => ({ increment: () => ++c.store.amount.value })),
      withActions(c => ({
        later: defineAction({
          description: 'Delayed',
          writes: ['store.amount'],
          run: async () => {
            c.actions.increment();
            await wait;
          },
        }),
      })),
      render(c => <div>{draftReview(c)}</div>)
    )
  );
  const destroy = mountDom(
    <AgentScope bridge={bridge}>
      <App />
    </AgentScope>,
    document.createElement('div')
  );
  const pending = bridge.callTool('later', {});
  await nextTick();
  expect(watch().amount.value).toBe(1);
  destroy();
  release();
  expect((await pending).ok).toBe(false);
  expect(watch().amount.value).toBe(1);
});

it('exposes regular store() and lstore() read-only via withStore(..., { agent }) and respects agentDraft: false (DC-15)', async () => {
  const bridge = createAgentBridge();
  const prefs = store({ theme: 'light', density: 'comfortable' });
  const filters = lstore({ tag: 'all' });
  let capturedDraft: unknown = 'unset';

  const Panel = component(init =>
    pipe(
      init,
      withStore('prefs', prefs, { agent: 'user_prefs', agentDraft: false }),
      withStore('filters', filters, { agent: 'active_filters' }),
      withActions(c => ({
        setDark: () => {
          c.prefs.theme = 'dark';
          c.filters.tag = 'featured';
        },
      })),
      render(c => {
        capturedDraft = draftSession(c);
        return (
          <button class="toggle" onClick={c.actions.setDark}>
            {c.prefs.theme}:{c.filters.tag}
          </button>
        );
      })
    )
  );

  const root = document.createElement('div');
  const destroy = mountDom(
    <AgentScope bridge={bridge}>
      <Panel />
    </AgentScope>,
    root
  );

  expect(capturedDraft).toBeUndefined();
  expect(bridge.getState()).toMatchObject({
    user_prefs: { theme: 'light', density: 'comfortable' },
    active_filters: { tag: 'all' },
  });

  (root.querySelector('.toggle') as HTMLButtonElement).click();
  await nextTick();
  expect(root.textContent).toBe('dark:featured');
  expect(bridge.getState()).toMatchObject({
    user_prefs: { theme: 'dark', density: 'comfortable' },
    active_filters: { tag: 'featured' },
  });

  destroy();
  expect(bridge.getState()).toEqual({});

  // Runtime defense: 2-arg watch form with agentDraft: false must reject cleanly
  const watch = createStore({ n: 1 });
  const Bad = component(init =>
    pipe(
      init,
      withStore(watch, { agentDraft: false } as unknown as {
        agentDraft: true;
      }),
      render(() => <div />)
    )
  );
  expect(() => mountDom(<Bad />, document.createElement('div'))).toThrow(
    TypeError
  );
});
