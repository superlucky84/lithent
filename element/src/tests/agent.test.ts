import { afterEach, expect, it, vi } from 'vitest';
import { h, mount } from 'lithent';
import { agentAction, agentState } from 'lithent/agent';
import type { WebMCPTool } from 'lithent/agent';
import { getSharedAgentBridge } from 'lithent/agent/shared';
import { defineElement, emit } from '@/index';

afterEach(async () => {
  document.body.replaceChildren();
  await Promise.resolve();
  getSharedAgentBridge().dispose();
  vi.restoreAllMocks();
});
const Widget = mount<{ host: HTMLElement }>(function (_renew, props) {
  let n = 0;
  agentAction({
    name: 'buy',
    description: 'Buy',
    confirm: true,
    run: () => {
      emit(props.host, 'order', ++n);
      return n;
    },
  });
  agentState('orders', () => n);
  return () => h('span', {}, 'Cart');
});

it('shares a WebMCP catalog, isolates local bridges, and releases approvals and tools on disconnect', async () => {
  const tools = new Map<string, WebMCPTool>();
  const registerTool = vi.fn((tool: WebMCPTool) => tools.set(tool.name, tool));
  const page = getSharedAgentBridge({
    webmcp: true,
    target: { registerTool, unregisterTool: name => tools.delete(name) },
  });
  expect(getSharedAgentBridge()).toBe(page);
  expect(
    getSharedAgentBridge({
      document: document.implementation.createHTMLDocument(),
    })
  ).not.toBe(page);
  const stop = page.registerAction({
    name: 'legacy',
    description: 'Legacy',
    run: () => 7,
  });
  const remove = page.registerState('legacy', () => 7);
  const Cart = defineElement('agent-cart', Widget, {
    agent: { webmcp: true, exposeBridge: true },
  })!;
  const a = new Cart(),
    b = new Cart();
  document.body.append(a, b);
  await vi.waitFor(() => expect(tools.size).toBe(3));
  const [first] = a.agentBridge!.listTools();
  const [second] = b.agentBridge!.listTools();
  expect(first.name).not.toBe(second.name);
  expect(a.agentBridge!.listTools()).toHaveLength(1);
  expect(a.shadowRoot?.textContent).toBe('Cart');
  document.body.append(a);
  await Promise.resolve();
  expect(registerTool).toHaveBeenCalledTimes(3);
  const order = vi.fn();
  document.body.addEventListener('order', order, { once: true });
  const modal = Object.getOwnPropertyDescriptor(
    HTMLDialogElement.prototype,
    'showModal'
  );
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', {
    value: () => {},
    configurable: true,
  });
  try {
    const run = () => tools.get(first.name)!.execute({});
    const reject = run();
    document.querySelector<HTMLButtonElement>('dialog button')!.click();
    expect(await reject).toMatchObject({
      ok: false,
      error: { code: 'REJECTED' },
    });
    const buy = run();
    document
      .querySelector<HTMLButtonElement>('dialog button:last-child')!
      .click();
    expect(await buy).toEqual({ ok: true, value: 1 });
    expect(order).toHaveBeenCalledOnce();
    expect(page.getState()).toMatchObject({
      legacy: 7,
      [first.name.replace(/buy$/, 'orders')]: 1,
    });
    const pending = run();
    a.remove();
    await Promise.resolve();
    expect(await pending).toMatchObject({ ok: false });
    expect(document.querySelector('dialog')).toBeNull();
    expect(a.agentBridge).toBeUndefined();
    expect([...tools.keys()]).toEqual(['legacy', second.name]);
    b.remove();
    await Promise.resolve();
    expect(await tools.get('legacy')!.execute({})).toEqual({
      ok: true,
      value: 7,
    });
    stop();
    remove();
    expect(tools.size).toBe(0);
    expect(page.getState()).toEqual({});
  } finally {
    if (modal)
      Object.defineProperty(HTMLDialogElement.prototype, 'showModal', modal);
    else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  }
});
it('keeps private widgets off the shared catalog and skips a detached first connection', async () => {
  const Cart = defineElement('private-cart', Widget, {
    agent: { scopeId: host => host.id },
  })!;
  const el = new Cart();
  el.id = 'private';
  document.body.append(el);
  el.remove();
  await new Promise(resolve => setTimeout(resolve, 10));
  expect(el.shadowRoot).toBeNull();
  document.body.append(el);
  await vi.waitFor(() => expect(el.shadowRoot?.textContent).toBe('Cart'));
  expect(el.agentBridge).toBeUndefined();
  expect(getSharedAgentBridge().listTools()).toEqual([]);
});

it('disconnects widget-owned WebMCP subscriptions after the last widget leaves', async () => {
  const tools = new Set<string>();
  const original = Object.getOwnPropertyDescriptor(document, 'modelContext');
  Object.defineProperty(document, 'modelContext', {
    configurable: true,
    value: {
      registerTool(tool: WebMCPTool) {
        tools.add(tool.name);
      },
      unregisterTool(name: string) {
        tools.delete(name);
      },
    },
  });
  try {
    const bridge = getSharedAgentBridge();
    const Cart = defineElement('leased-cart', Widget, {
      agent: { webmcp: true, scopeId: el => el.id },
    })!;
    const one = new Cart(),
      two = new Cart();
    one.id = 'one';
    two.id = 'two';
    document.body.append(one, two);
    await vi.waitFor(() => expect(tools.size).toBe(2));
    one.remove();
    await Promise.resolve();
    expect([...tools]).toEqual(['two__buy']);
    two.remove();
    await Promise.resolve();
    const stop = bridge.registerAction({
      name: 'late',
      description: 'Late',
      run: () => 0,
    });
    expect(tools.size).toBe(0);
    stop();
  } finally {
    if (original) Object.defineProperty(document, 'modelContext', original);
    else Reflect.deleteProperty(document, 'modelContext');
  }
});
