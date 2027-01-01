import { expect, it } from 'vitest';
import { h, nextTick, render as mountDom } from 'lithent';
import { AgentScope, createAgentBridge } from 'lithent/agent';
import { createStore } from 'state-ref';
import { pipe } from 'fp-pack';
import {
  component,
  withStore,
  withCache,
  withActions,
  withDerived,
  defineAction,
  render,
  draftReview,
} from '../index';

function cart(cached = false) {
  const watch = createStore({ qty: 1, total: 0, note: '' });
  const bridge = createAgentBridge();
  const App = component(init =>
    pipe(
      init,
      withStore(watch, { agentDraft: true }),
      withDerived('subtotal', c => c.store.qty.value * 2),
      withDerived('total', c => c.subtotal.v + 1),
      withActions(c => ({
        recalculate: () => {
          c.store.total.value = c.total.v;
        },
      })),
      withActions(c => ({
        edit: defineAction({
          description: 'Edit',
          writes: ['store.qty', 'store.total'],
          run: () => {
            c.store.qty.value = 10;
            c.actions.recalculate();
          },
        }),
      })),
      cached ? withCache(c => [c.store.qty.value]) : c => c,
      render(c => (
        <div>
          <button onClick={() => c.actions.edit()}>Human</button>
          {draftReview(c)}
        </div>
      ))
    )
  );
  const root = document.createElement('main');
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
  const edit = async () => {
    const result = await bridge.callTool('edit', {});
    await nextTick();
    expect(result.ok).toBe(true);
  };
  return { root, click, edit, destroy, source: watch() };
}
it('does not approve unchecked changes after a parent or store redraw', async () => {
  const { root, click, edit, source, destroy } = cart();
  await edit();
  root.querySelector('input')!.click();
  source.note.value = 'elsewhere';
  await nextTick();
  expect(root.querySelector('input')!.checked).toBe(false);
  click('Partial Apply');
  expect(source.qty.value).toBe(1);
  expect(source.total.value).toBe(21);
  destroy();
});
it('releases a proposal when the live store converges before review', async () => {
  const { root, edit, source, destroy } = cart();
  await edit();
  source.qty.value = 10;
  source.total.value = 21;
  await nextTick();
  expect(root.querySelector('section')).toBeNull();
  source.qty.value = 1;
  await edit();
  expect(root.querySelector('section')).not.toBeNull();
  destroy();
});
it('uses the draft in chained computed fields read by a delegated action', async () => {
  const { click, edit, source, destroy } = cart();
  await edit();
  expect(source.total.value).toBe(0);
  click('Apply');
  expect(source.total.value).toBe(21);
  destroy();
});
it('invalidates a cached view on proposal, conflict and discard', async () => {
  const { root, click, edit, source, destroy } = cart(true);
  await edit();
  expect(root.querySelector('section')).not.toBeNull();
  source.total.value = 99;
  await nextTick();
  expect(root.textContent).toContain('conflict');
  click('Discard');
  await nextTick();
  expect(root.querySelector('section')).toBeNull();
  destroy();
});

it('preserves all pending changes untouched when Partial Apply fails on a conflicted selection', async () => {
  const { root, click, edit, source, destroy } = cart();
  await edit();
  // Uncheck qty, keep total selected, then introduce a live conflict on total.
  const boxes = Array.from(
    root.querySelectorAll('input')
  ) as HTMLInputElement[];
  expect(boxes).toHaveLength(2);
  boxes[0].click();
  expect(boxes[0].checked).toBe(false);
  expect(boxes[1].checked).toBe(true);

  source.total.value = 77;
  await nextTick();
  click('Partial Apply');
  await nextTick();

  // Live store stays untouched and BOTH pending changes (qty + total) remain intact
  expect(source.qty.value).toBe(1);
  expect(source.total.value).toBe(77);
  expect(root.querySelectorAll('input')).toHaveLength(2);
  expect(root.textContent).toContain('store.qty');
  expect(root.textContent).toContain('store.total');

  // Now uncheck conflicted total, check clean qty -> Partial Apply succeeds cleanly
  const nextBoxes = Array.from(
    root.querySelectorAll('input')
  ) as HTMLInputElement[];
  nextBoxes[0].click();
  nextBoxes[1].click();
  click('Partial Apply');
  await nextTick();
  expect(source.qty.value).toBe(10);
  expect(source.total.value).toBe(77);
  expect(root.querySelector('section')).toBeNull();
  destroy();
});
