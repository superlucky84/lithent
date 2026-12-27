import { h, mount, mountCallback } from 'lithent';
import type { TagFunction } from 'lithent';
import {
  AgentScope,
  connectWebMCP,
  createAgentBridge,
  registerAgentState,
  registerAgentTool,
} from 'lithent/agent';
import type {
  AgentBridge,
  ActionConfirmContext,
  RegisterAgentToolOptions,
  ParamSpec,
  WebMCPModelContext,
} from './types';
import type { Registry } from './bridge';

export type SharedAgentBridge = AgentBridge & {
  registerAction<R>(
    options: RegisterAgentToolOptions<undefined, R>
  ): () => void;
  registerAction<S extends ParamSpec, R>(
    options: RegisterAgentToolOptions<S, R> & { params: S }
  ): () => void;
  registerState(name: string, getter: () => unknown): () => void;
};
export type ElementAgentOptions = {
  webmcp?: boolean;
  exposeBridge?: boolean;
  scopeId?: string | ((host: HTMLElement) => string);
};

const PAGE = Symbol.for('lithent.agent.page.v1');
const REG = Symbol.for('lithent.agent.registry.v1');
type Page = {
  bridge: SharedAgentBridge;
  stop?: () => void;
  pinned: boolean;
  users: number;
  serial: number;
  scopes: Set<string>;
};
type Owner = Document & { [PAGE]?: Page };

// The dialog is host-owned. Never interpret tool descriptions or arguments as HTML.
function approve(
  doc: Document,
  bridge: AgentBridge,
  ctx: ActionConfirmContext
) {
  const descriptor = bridge.listTools().find(d => d.name === ctx.name);
  if (!descriptor || !doc.body) return false;
  const dialog = doc.createElement('dialog');
  if (!dialog.showModal) return false;
  const text = doc.createElement('pre');
  text.textContent =
    ctx.name +
    '\n' +
    ctx.description +
    '\n' +
    JSON.stringify(ctx.args, null, 2);
  dialog.append(text);
  return new Promise<boolean>(resolve => {
    const finish = (ok: boolean) => {
      stop();
      dialog.remove();
      resolve(ok);
    };
    const stop = bridge.subscribe(event => {
      if (event.type === 'tools-changed' && !event.tools.includes(descriptor))
        finish(false);
    });
    dialog.oncancel = dialog.onclose = () => finish(false);
    for (const label of ['Cancel', 'Approve']) {
      const button = doc.createElement('button');
      button.textContent = label;
      button.onclick = () => finish(label === 'Approve');
      dialog.append(button);
    }
    doc.body.append(dialog);
    try {
      dialog.showModal();
    } catch {
      finish(false);
    }
  });
}

function pageFor(doc: Owner): Page {
  if (doc[PAGE]) return doc[PAGE];
  const bridge = createAgentBridge({
    onConflict: 'error',
  }) as SharedAgentBridge;
  const page: Page = {
    bridge,
    pinned: false,
    users: 0,
    serial: 0,
    scopes: new Set(),
  };
  bridge.setConfirmHandler(ctx => approve(doc, bridge, ctx));
  bridge.registerAction = registerAgentTool.bind(
    null,
    bridge
  ) as SharedAgentBridge['registerAction'];
  bridge.registerState = (name, get) => registerAgentState(bridge, name, get);
  const dispose = bridge.dispose;
  bridge.dispose = () => {
    page.stop?.();
    dispose();
    if (doc[PAGE] === page) delete doc[PAGE];
  };
  Object.defineProperty(doc, PAGE, { value: page, configurable: true });
  return page;
}

export function getSharedAgentBridge(
  options: {
    document?: Document;
    webmcp?: boolean;
    target?: WebMCPModelContext;
  } = {}
): SharedAgentBridge {
  const doc = options.document ?? globalThis.document;
  if (!doc) throw new Error('A document is required for a shared agent bridge');
  const page = pageFor(doc);
  if (options.webmcp) {
    page.pinned = true;
    connect(page, doc, options.target);
  }
  return page.bridge;
}

function connect(page: Page, doc: Document, provided?: WebMCPModelContext) {
  if (page.stop) return;
  const target =
    provided ??
    (doc as Document & { modelContext?: WebMCPModelContext }).modelContext ??
    (
      doc.defaultView?.navigator as
        | { modelContext?: WebMCPModelContext }
        | undefined
    )?.modelContext;
  if (target) page.stop = connectWebMCP(page.bridge, { target });
}

const registry = (bridge: AgentBridge) =>
  (bridge as AgentBridge & { [REG]: Registry })[REG];

// Keep the instance's public bridge local. Only its scoped declarations are
// published, and removing one element never disposes another owner's tools.
export function agentElement(
  host: HTMLElement,
  component: TagFunction,
  options: ElementAgentOptions
) {
  if (options.exposeBridge && 'agentBridge' in host)
    throw Error('agentBridge is reserved');
  const doc = host.ownerDocument;
  const page = pageFor(doc);
  const id =
    typeof options.scopeId === 'function'
      ? options.scopeId(host)
      : (options.scopeId ?? host.localName + '-' + ++page.serial);
  if (!/^[a-zA-Z0-9_-]+$/.test(id) || page.scopes.has(id))
    throw new Error('Invalid or duplicate agent scope: ' + id);
  return mount<{ host: HTMLElement }>(() => {
    const local = createAgentBridge();
    local.setConfirmHandler(ctx => approve(doc, local, ctx));
    const original = registry(local);
    const shared = options.webmcp ? registry(page.bridge) : undefined;
    const prefix = id + '__';
    // Imperative registrations through the exposed local bridge also belong
    // to this connection. Never leave them in the page after disconnect.
    const removals = new Set<() => void>();
    const both = (a: () => void, b?: () => void) => {
      const remove = () => {
        if (!removals.delete(remove)) return;
        a();
        b?.();
      };
      removals.add(remove);
      return remove;
    };
    const dispose = local.dispose;
    local.dispose = () => {
      removals.forEach(remove => remove());
      dispose();
      (local as AgentBridge & { [REG]: Registry })[REG] = original;
    };
    const queue = () => {
      original.q();
      shared?.q();
    };
    // The page owns its existing names. Keep a conflicting widget tool
    // available locally and tell the host why publication failed.
    function publish(add: (registry: Registry) => () => void) {
      if (!shared) return;
      try {
        return add(shared);
      } catch (error) {
        host.dispatchEvent(
          new CustomEvent('agent-error', {
            detail: error,
            bubbles: true,
            composed: true,
          })
        );
        return;
      }
    }
    (local as AgentBridge & { [REG]: Registry })[REG] = {
      t: (name, entry) => {
        const key = prefix + name;
        const scoped = { ...entry, d: { ...entry.d, name: key }, q: queue };
        return both(
          original.t(key, scoped),
          publish(r => r.t(key, scoped))
        );
      },
      s: (name, entry) =>
        both(
          original.s(prefix + name, entry),
          publish(r => r.s(prefix + name, { ...entry }))
        ),
      q: queue,
    };
    mountCallback(() => {
      page.scopes.add(id);
      if (shared) {
        page.users++;
        connect(page, doc);
      }
      if (options.exposeBridge)
        Object.defineProperty(host, 'agentBridge', {
          value: local,
          configurable: true,
        });
      return () => {
        page.scopes.delete(id);
        if (options.exposeBridge) Reflect.deleteProperty(host, 'agentBridge');
        local.dispose();
        if (shared && --page.users === 0 && !page.pinned) {
          page.stop?.();
          page.stop = undefined;
        }
      };
    });
    return current => h(AgentScope, { bridge: local }, h(component, current));
  });
}
