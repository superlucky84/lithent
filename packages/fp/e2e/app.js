import { h, render as mountDom } from 'lithent';
import { AgentScope, createAgentBridge } from 'lithent/agent';
import { mountLive } from 'lithent/live';
import { sandboxFpRuntimeCode } from 'lithent/live/runtime/fp';
import { createStore } from 'state-ref';
import { pipe } from 'fp-pack';
import {
  component,
  withStore,
  withCache,
  withActions,
  defineAction,
  draftReview,
  render,
} from '../dist/lithentFp.mjs';

const bridge = createAgentBridge();
const watch = createStore({ quantity: 1 });
const Cart = component(init =>
  pipe(
    init,
    withStore(watch, { agentDraft: true, agent: 'cart' }),
    withActions(c => ({
      add: defineAction({
        description: 'Add item',
        writes: ['store.quantity'],
        run: () => ++c.store.quantity.value,
      }),
    })),
    withCache(c => [c.store.quantity.value]),
    render(c =>
      h(
        'div',
        {},
        h('button', { onClick: () => c.actions.add() }, 'Add'),
        h('output', {}, String(c.store.quantity.value)),
        draftReview(c)
      )
    )
  )
);
mountDom(
  h(AgentScope, { bridge }, h(Cart, {})),
  document.querySelector('main')
);
window.cartBridge = bridge;

const widget = await mountLive({
  container: document.querySelector('aside'),
  runtimeCode: sandboxFpRuntimeCode,
  code: `return component(init=>pipe(init,withState('count',1,{agent:'count'}),
 withActions(c=>({add:defineAction({description:'Add',run:()=>++c.count.v})})),
 render(c=>h('button',{onClick:()=>c.actions.add()},String(c.count.v)))));`,
});
window.widgetBridge = widget.bridge;
