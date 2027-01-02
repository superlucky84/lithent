import { defineElement } from 'lithent/element';
import { getSharedAgentBridge } from 'lithent/agent/shared';
import { CartWidget } from './CartWidget';
import { cartStore } from './store';
import './tokens.css';
import './reset.css';
import tokensCss from './tokens.css?inline';

// 1. Acquire the document-scoped shared agent bridge (Pillar C, DC-5).
const bridge = getSharedAgentBridge({ document });

// 2. Register a legacy host action on the exact same WebMCP catalog.
bridge.registerAction({
  name: 'legacy_add_item',
  description: 'Add one item using the existing legacy host handler',
  run: () => {
    const ref = cartStore();
    ref.items.value += 1;
    return { items: ref.items.value };
  },
});

// 3. Register the Lithent 2.0 custom element wired to the shared bridge.
defineElement('legacy-cart-widget', CartWidget, {
  styles: [tokensCss],
  agent: {
    webmcp: true,
    exposeBridge: true,
    scopeId: 'cart',
  },
});

// 4. Sync the plain-DOM legacy host controls with the shared state-ref store.
const statusEl = document.getElementById('legacy-status');
const toolsEl = document.getElementById('bridge-tools');
const addBtn = document.getElementById('legacy-add');
const proposeBtn = document.getElementById('agent-propose');

const renderTools = () => {
  if (toolsEl) {
    const names = bridge.listTools().map(tool => tool.name);
    toolsEl.textContent = `Shared WebMCP tools: ${names.join(', ')}`;
  }
};

const renderStatus = (items: number, note: string) => {
  if (statusEl) {
    statusEl.textContent = `Shared store: ${items} item(s) — "${note}"`;
  }
};

// Subscribe with state-ref lens tracking by reading items/note on the tracked ref
// (state-ref invokes the callback synchronously on initial subscription).
cartStore(nextRef => {
  renderStatus(nextRef.items.value, nextRef.note.value);
});

bridge.subscribe(() => {
  renderTools();
});
renderTools();

addBtn?.addEventListener('click', () => {
  const ref = cartStore();
  ref.items.value += 1;
});

proposeBtn?.addEventListener('click', async () => {
  const res = await bridge.callTool('cart__proposeCartUpdate', {
    add: 2,
    note: 'Express shipping (AI proposal)',
  });
  renderTools();
  if (!res.ok && toolsEl) {
    toolsEl.textContent = `${toolsEl.textContent} — ${res.error.message}`;
  }
});
