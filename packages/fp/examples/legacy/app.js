import { createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { createApp, h as vue } from 'vue';
import { connectReact } from '@stateref/connect-react';
import { connectVue } from '@stateref/connect-vue';
import { createStore } from 'state-ref';
import { createFlightRecorder } from '@axtape/core/recorder';
import { pipe } from 'fp-pack';
import { h } from 'lithent';
import { defineElement } from 'lithent/element';
import { getSharedAgentBridge } from 'lithent/agent/shared';
import {
  component,
  withStore,
  defineAction,
  withActions,
  draftReview,
  render,
} from '@lithent/fp';
import { install } from './generated.mjs';
import { prompt, generate } from './adapter.mjs';

const byId = id => document.getElementById(id);
const watch = createStore({ quantity: 1 });
const cart = watch();
const legacy = {
  add: () => ++cart.quantity.value,
  clear: () => (cart.quantity.value = 0),
};
byId('add').onclick = legacy.add;
byId('clear').onclick = legacy.clear;
const useCart = connectReact(watch);
function ReactCart() {
  const current = useCart();
  return createElement('p', null, 'React cart ' + current.quantity.value);
}
createRoot(byId('react')).render(createElement(ReactCart));
const useField = connectVue(watch);
createApp({
  setup() {
    const quantity = useField(store => store.quantity);
    return () => vue('p', null, 'Vue cart ' + quantity.value);
  },
}).mount('#vue');

const bridge = getSharedAgentBridge({ webmcp: true });
install(bridge, legacy);
const Cart = component(init =>
  pipe(
    init,
    withStore(watch, { agentDraft: true, agent: 'cart' }),
    withActions(c => ({
      add: defineAction({
        description: 'Propose one more item',
        writes: ['store.quantity'],
        run: () => ++c.store.quantity.value,
      }),
    })),
    render(c =>
      h(
        'div',
        {},
        h('p', {}, 'Lithent cart ' + c.store.quantity.value),
        draftReview(c)
      )
    )
  )
);
defineElement('cart-review', Cart, {
  agent: { scopeId: 'review', webmcp: true },
});
const call = async name => {
  const result = await bridge.callTool(name);
  byId('status').textContent = result.ok ? 'Done' : result.error.code;
};
byId('legacy').onclick = () => call('legacyAdd');
byId('propose').onclick = () => call('review__add');

const recorder = createFlightRecorder({ captureFetch: false });
recorder.start();
let snapshot;
byId('inspect').onclick = () => {
  try {
    snapshot = recorder.exportTape();
    byId('prompt').textContent = prompt(snapshot);
  } catch (error) {
    byId('prompt').textContent = error.message;
  }
};

// Display the suggested module for review. Never execute a model response.
byId('preview').onclick = () => {
  try {
    byId('code').textContent = generate(
      snapshot,
      JSON.parse(byId('proposal').value)
    );
  } catch (error) {
    byId('code').textContent = error.message;
  }
};
