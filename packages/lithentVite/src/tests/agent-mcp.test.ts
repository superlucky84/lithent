import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer as createNodeHttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { PassThrough } from 'node:stream';
import { build, createServer as createViteServer } from 'vite';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createAgentBridge,
  registerAgentState,
  registerAgentTool,
} from 'lithent/agent';
import {
  AGENT_MCP_VIRTUAL_URL,
  AGENT_MCP_WS_EVENTS,
  createAgentMcpHub,
  generateAgentMcpClientCode,
  isAllowedHostHeader,
  isAllowedOriginHeader,
  isLoopbackAddress,
  lithentAgentMcpPlugin,
  type AgentMcpHttpRequestLike,
  type AgentMcpHttpResponseLike,
  type AgentMcpWsChannelLike,
  type AgentMcpWsClientLike,
  type JsonRpcResponse,
} from '../agentMcp';
import { createAgentMcpStdioHandler } from '../mcpStdio';
import { lithentVitePlugin } from '../plugin';

class MockWsSocket extends EventEmitter {}

class MockWsClient implements AgentMcpWsClientLike {
  readonly socket = new MockWsSocket();
  readonly sent: Array<{ event: string; payload: unknown }> = [];
  private readonly handlers = new Map<
    string,
    Set<(payload: unknown) => unknown>
  >();
  private readonly queue: Array<{ event: string; payload: unknown }> = [];
  private busy = false;
  private blocked = false;

  send(event: string, payload?: unknown): void {
    this.sent.push({ event, payload });
    this.queue.push({ event, payload });
    this.deliverNext();
  }

  /** Hold messages back, like a page whose main thread is blocked. */
  blockPage(): void {
    this.blocked = true;
  }

  unblockPage(): void {
    this.blocked = false;
    this.deliverNext();
  }

  /** Like Vite's client: one message at a time, each listener awaited. */
  private deliverNext(): void {
    if (this.busy || this.blocked) return;
    const message = this.queue.shift();
    if (!message) return;
    this.busy = true;
    const listeners = [...(this.handlers.get(message.event) ?? [])];
    void Promise.allSettled(listeners.map(fn => fn(message.payload))).then(
      () => {
        this.busy = false;
        this.deliverNext();
      }
    );
  }

  onServerEvent(event: string, listener: (payload: unknown) => unknown): void {
    let set = this.handlers.get(event);
    if (!set) {
      set = new Set();
      this.handlers.set(event, set);
    }
    set.add(listener);
  }

  offServerEvent(event: string, listener: (payload: unknown) => unknown): void {
    this.handlers.get(event)?.delete(listener);
  }

  close(): void {
    this.socket.emit('close');
  }
}

class MockWsChannel implements AgentMcpWsChannelLike {
  private readonly listeners = new Map<
    string,
    Set<(data: unknown, client: AgentMcpWsClientLike) => void>
  >();

  on(
    event: string,
    listener: (data: unknown, client: AgentMcpWsClientLike) => void
  ): void {
    let set = this.listeners.get(event);
    if (!set) {
      set = new Set();
      this.listeners.set(event, set);
    }
    set.add(listener);
  }

  off(event: string, listener: (...args: unknown[]) => void): void {
    this.listeners
      .get(event)
      ?.delete(
        listener as (data: unknown, client: AgentMcpWsClientLike) => void
      );
  }

  emitFromClient(
    event: string,
    data: unknown,
    client: AgentMcpWsClientLike
  ): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) {
      fn(data, client);
    }
  }
}

const createMockHttpCall = async (
  hub: ReturnType<typeof createAgentMcpHub>,
  options: {
    method?: string;
    url?: string;
    headers?: Record<string, string>;
    remoteAddress?: string;
    body?: string;
  }
) => {
  const reqEmitter = new EventEmitter();
  const req: AgentMcpHttpRequestLike = {
    method: options.method ?? 'POST',
    url: options.url ?? '/__lithent_mcp',
    headers: options.headers ?? { host: '127.0.0.1:5173' },
    socket: {
      remoteAddress:
        'remoteAddress' in options ? options.remoteAddress : '127.0.0.1',
    },
    on(event, listener) {
      reqEmitter.on(event, listener);
      return reqEmitter;
    },
  };

  const responseHeaders: Record<string, string> = {};
  let responseBody = '';
  const res: AgentMcpHttpResponseLike = {
    statusCode: 200,
    setHeader(name, value) {
      responseHeaders[name.toLowerCase()] = value;
    },
    end(chunk?: string) {
      if (chunk) responseBody += chunk;
    },
  };

  const handledPromise = hub.handleHttpRequest(req, res);
  if (options.body !== undefined) {
    reqEmitter.emit('data', options.body);
  }
  reqEmitter.emit('end');

  const handled = await handledPromise;
  return {
    handled,
    status: res.statusCode,
    headers: responseHeaders,
    body: responseBody,
    json: () => (responseBody ? JSON.parse(responseBody) : null),
  };
};

interface BrowserHarness {
  windowObj: Record<string, unknown>;
  wsClient: MockWsClient;
  dispose: () => void;
  triggerWsReconnect: () => void;
  triggerPageHide: () => void;
}

const mountGeneratedBrowserClient = (
  wsChannel: MockWsChannel,
  options: {
    readOnly?: boolean;
    bridgeGlobal?: string;
    href?: string;
    title?: string;
    initialTabId?: string;
  } = {}
): BrowserHarness => {
  const code = generateAgentMcpClientCode({
    readOnly: options.readOnly ?? false,
    bridgeGlobal: options.bridgeGlobal ?? '__lithentAgentBridge',
  }).replace('import.meta.hot', '__hotArg__');

  const wsClient = new MockWsClient();
  const storageMap = new Map<string, string>();
  if (options.initialTabId) {
    storageMap.set('__lithent_agent_mcp_tab_id__', options.initialTabId);
  }

  const pageListeners = new Map<string, Set<() => void>>();
  const disposeCallbacks: Array<() => void> = [];
  const intervals = new Set<ReturnType<typeof setInterval>>();

  const windowObj: Record<string, unknown> = {
    location: { href: options.href ?? 'http://localhost:5173/dashboard' },
    sessionStorage: {
      getItem: (key: string) => storageMap.get(key) ?? null,
      setItem: (key: string, value: string) => {
        storageMap.set(key, value);
      },
    },
    addEventListener: (event: string, listener: () => void) => {
      let set = pageListeners.get(event);
      if (!set) {
        set = new Set();
        pageListeners.set(event, set);
      }
      set.add(listener);
    },
    removeEventListener: (event: string, listener: () => void) => {
      pageListeners.get(event)?.delete(listener);
    },
    setInterval: (fn: () => void, ms: number) => {
      const id = setInterval(fn, ms);
      if (typeof id === 'object' && id !== null && 'unref' in id) {
        (id as { unref?: () => void }).unref?.();
      }
      intervals.add(id);
      return id;
    },
    clearInterval: (id: ReturnType<typeof setInterval>) => {
      clearInterval(id);
      intervals.delete(id);
    },
  };

  const documentObj = { title: options.title ?? 'Lithent Dev App' };

  const hot = {
    on(event: string, listener: (payload: unknown) => void) {
      wsClient.onServerEvent(event, listener);
    },
    off(event: string, listener: (payload: unknown) => void) {
      wsClient.offServerEvent(event, listener);
    },
    send(event: string, payload: unknown) {
      wsChannel.emitFromClient(event, payload, wsClient);
    },
    dispose(cb: () => void) {
      disposeCallbacks.push(cb);
    },
  };

  const runner = new Function('__hotArg__', 'window', 'document', code) as (
    hotArg: typeof hot,
    win: Record<string, unknown>,
    doc: { title: string }
  ) => void;
  runner(hot, windowObj, documentObj);

  return {
    windowObj,
    wsClient,
    dispose: () => {
      for (const cb of disposeCallbacks.splice(0, disposeCallbacks.length)) {
        cb();
      }
      for (const id of intervals) {
        clearInterval(id);
      }
      intervals.clear();
    },
    triggerWsReconnect: () => {
      wsClient.send('vite:ws:connect', {});
    },
    triggerPageHide: () => {
      for (const listener of pageListeners.get('pagehide') ?? []) {
        listener();
      }
    },
  };
};

describe('@lithent/lithent-vite dev-server MCP bridge (#179)', () => {
  const tempDirs: string[] = [];

  afterEach(() => {
    vi.useRealTimers();
    for (const dir of tempDirs.splice(0, tempDirs.length)) {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  describe('MCP JSON-RPC 2.0 protocol and tool surface', () => {
    it('supports initialize, notifications/initialized, ping, and exposes only lithent/agent + #182 trace tools', async () => {
      const hub = createAgentMcpHub();

      const initRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-03-26' },
      })) as JsonRpcResponse;
      expect(initRes.error).toBeUndefined();
      expect(initRes.result).toMatchObject({
        protocolVersion: '2025-03-26',
        capabilities: { tools: {} },
        serverInfo: { name: 'lithent-agent-mcp' },
      });

      const notifRes = await hub.handleJsonRpc({
        jsonrpc: '2.0',
        method: 'notifications/initialized',
      });
      expect(notifRes).toBeNull();

      const pingRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 2,
        method: 'ping',
      })) as JsonRpcResponse;
      expect(pingRes.result).toEqual({});

      const listRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/list',
      })) as JsonRpcResponse;
      const tools = (listRes.result as { tools: Array<{ name: string }> })
        .tools;
      expect(tools.map(t => t.name)).toEqual([
        'lithent_list_clients',
        'lithent_list_tools',
        'lithent_get_state',
        'lithent_call_tool',
        'lithent_get_trace',
      ]);
      // Verify zero DOM probe duplication from @axtape/core.
      expect(tools.some(t => t.name.includes('layout'))).toBe(false);
      expect(tools.some(t => t.name.includes('scroll'))).toBe(false);

      const unknownMethod = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 4,
        method: 'resources/list',
      })) as JsonRpcResponse;
      expect(unknownMethod.error?.code).toBe(-32601);

      const unknownTool = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'axtape_layout_audit', arguments: {} },
      })) as JsonRpcResponse;
      expect(unknownTool.error?.code).toBe(-32602);

      hub.dispose();
    });

    it('validates lithent_call_tool parameters and handles JSON-RPC batches cleanly', async () => {
      const hub = createAgentMcpHub();

      const missingName = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'lithent_call_tool', arguments: {} },
      })) as JsonRpcResponse;
      expect(missingName.error?.code).toBe(-32602);

      const badArgs = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'lithent_call_tool',
          arguments: { name: 'counter', args: ['not-an-object'] },
        },
      })) as JsonRpcResponse;
      expect(badArgs.error?.code).toBe(-32602);

      const batch = await createMockHttpCall(hub, {
        body: JSON.stringify([
          { jsonrpc: '2.0', id: 'a', method: 'ping' },
          { jsonrpc: '2.0', method: 'notifications/initialized' },
        ]),
      });
      expect(batch.status).toBe(200);
      expect(batch.json()).toEqual([{ jsonrpc: '2.0', id: 'a', result: {} }]);

      const invalidJson = await createMockHttpCall(hub, {
        body: '{not-valid-json',
      });
      expect(invalidJson.status).toBe(400);
      expect(invalidJson.json().error.code).toBe(-32700);

      hub.dispose();
    });
  });

  describe('security hardening (loopback, Origin, Host, body cap, readOnly)', () => {
    it('validates loopback addresses, Host headers, and Origin headers strictly', () => {
      expect(isLoopbackAddress('127.0.0.1')).toBe(true);
      expect(isLoopbackAddress('::1')).toBe(true);
      expect(isLoopbackAddress('::ffff:127.0.0.1')).toBe(true);
      expect(isLoopbackAddress('192.168.0.10')).toBe(false);
      expect(isLoopbackAddress(undefined)).toBe(false);

      expect(isAllowedOriginHeader(undefined)).toBe(true);
      expect(isAllowedOriginHeader('http://localhost:5173')).toBe(true);
      expect(isAllowedOriginHeader('http://127.0.0.1:3000')).toBe(true);
      expect(isAllowedOriginHeader('http://[::1]:3000')).toBe(true);
      expect(isAllowedOriginHeader('https://evil.example')).toBe(false);
      expect(isAllowedOriginHeader('http://localhost.evil.com')).toBe(false);
      expect(isAllowedOriginHeader('http://user@localhost:5173')).toBe(false);
      expect(isAllowedOriginHeader('http://localhost:5173/path')).toBe(false);
      expect(isAllowedOriginHeader('null')).toBe(false);

      expect(isAllowedHostHeader('localhost:5173')).toBe(true);
      expect(isAllowedHostHeader('127.0.0.1:3000')).toBe(true);
      expect(isAllowedHostHeader('[::1]:3000')).toBe(true);
      expect(isAllowedHostHeader('evil.example:5173')).toBe(false);
      expect(isAllowedHostHeader('127.0.0.1.evil.example')).toBe(false);
      expect(isAllowedHostHeader('evil@localhost:5173')).toBe(false);
      expect(isAllowedHostHeader('localhost/evil')).toBe(false);
    });

    it('rejects non-loopback remoteAddress, untrusted Origin/Host, oversized bodies, and SSE GET', async () => {
      const hub = createAgentMcpHub({ maxBodyBytes: 64 });

      const remoteDenied = await createMockHttpCall(hub, {
        remoteAddress: '10.0.0.42',
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });
      expect(remoteDenied.status).toBe(403);

      const originDenied = await createMockHttpCall(hub, {
        headers: {
          host: '127.0.0.1:5173',
          origin: 'https://attacker.example',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });
      expect(originDenied.status).toBe(403);

      const hostDenied = await createMockHttpCall(hub, {
        headers: { host: 'rebinding.attacker.example:5173' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });
      expect(hostDenied.status).toBe(403);

      const tooLarge = await createMockHttpCall(hub, {
        body: JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          method: 'ping',
          params: { pad: 'x'.repeat(200) },
        }),
      });
      expect(tooLarge.status).toBe(413);

      const sseGet = await createMockHttpCall(hub, {
        method: 'GET',
        headers: {
          host: '127.0.0.1:5173',
          accept: 'text/event-stream',
        },
      });
      expect(sseGet.status).toBe(405);

      const statusGet = await createMockHttpCall(hub, {
        method: 'GET',
        headers: { host: '127.0.0.1:5173' },
      });
      expect(statusGet.status).toBe(200);
      expect(statusGet.json()).toMatchObject({
        ok: true,
        path: '/__lithent_mcp',
        clients: 0,
      });

      hub.dispose();
    });

    it('blocks lithent_call_tool server-side in readOnly mode before any browser RPC', async () => {
      const hub = createAgentMcpHub({ readOnly: true });
      const ws = new MockWsChannel();
      hub.attachWs(ws);
      const client = new MockWsClient();
      ws.emitFromClient(
        AGENT_MCP_WS_EVENTS.HELLO,
        {
          tabId: 'tab_ro',
          url: 'http://localhost:5173/',
          title: 'App',
          hasBridge: true,
          hasAxtape: false,
          bridgeSource: 'global',
          toolCount: 1,
        },
        client
      );

      const res = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'lithent_call_tool',
          arguments: { name: 'delete_all', args: {} },
        },
      })) as JsonRpcResponse;

      const result = res.result as {
        isError?: boolean;
        structuredContent: {
          readOnly: boolean;
          result: { ok: boolean; error: { code: string } };
        };
      };
      expect(result.isError).toBe(true);
      expect(result.structuredContent.readOnly).toBe(true);
      expect(result.structuredContent.result.error.code).toBe('REJECTED');
      // Crucially, zero WS messages were sent to the browser!
      expect(client.sent).toHaveLength(0);

      hub.dispose();
    });
  });

  describe('multi-tab tracking, HMR reconnect, and disconnect cleanup', () => {
    it('routes by clientId, prefers bridged tabs by default, replaces same tabId on reconnect, and rejects dangling RPCs', async () => {
      const hub = createAgentMcpHub({ callTimeoutMs: 5000 });
      const ws = new MockWsChannel();
      hub.attachWs(ws);

      const tabNoBridge = new MockWsClient();
      const tabBridgedV1 = new MockWsClient();
      const tabBridgedV2 = new MockWsClient();

      ws.emitFromClient(
        AGENT_MCP_WS_EVENTS.HELLO,
        {
          tabId: 'tab_empty',
          url: 'http://localhost:5173/about',
          title: 'About',
          hasBridge: false,
          hasAxtape: false,
          bridgeSource: 'none',
          toolCount: 0,
        },
        tabNoBridge
      );

      ws.emitFromClient(
        AGENT_MCP_WS_EVENTS.HELLO,
        {
          tabId: 'tab_main',
          url: 'http://localhost:5173/tasks',
          title: 'Tasks',
          hasBridge: true,
          hasAxtape: true,
          bridgeSource: 'axtape',
          toolCount: 3,
        },
        tabBridgedV1
      );

      const listClients = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'lithent_list_clients', arguments: {} },
      })) as JsonRpcResponse;
      const listPayload = (
        listClients.result as {
          structuredContent: {
            defaultClientId: string;
            clients: Array<{ clientId: string }>;
          };
        }
      ).structuredContent;
      expect(listPayload.defaultClientId).toBe('tab_main');
      expect(listPayload.clients).toHaveLength(2);

      // Start an in-flight RPC on tabBridgedV1, then reconnect same tabId on tabBridgedV2.
      const pendingCall = hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'lithent_get_state',
          arguments: { clientId: 'tab_main' },
        },
      });

      ws.emitFromClient(
        AGENT_MCP_WS_EVENTS.HELLO,
        {
          tabId: 'tab_main',
          url: 'http://localhost:5173/tasks?reloaded=1',
          title: 'Tasks',
          hasBridge: true,
          hasAxtape: true,
          bridgeSource: 'axtape',
          toolCount: 3,
        },
        tabBridgedV2
      );

      const reconnectRes = (await pendingCall) as JsonRpcResponse;
      expect(
        (
          reconnectRes.result as {
            isError: boolean;
            structuredContent: { error: { code: string } };
          }
        ).structuredContent.error.code
      ).toBe('CLIENT_RECONNECTED');
      expect(hub.listClients()).toHaveLength(2);

      // Closing the OLD socket must not remove the newly reconnected tab_main.
      tabBridgedV1.close();
      expect(hub.listClients().map(c => c.clientId)).toContain('tab_main');

      // Start a new RPC on tabBridgedV2 and disconnect it -> immediate CLIENT_DISCONNECTED.
      const disconnectCall = hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'lithent_get_state',
          arguments: { clientId: 'tab_main' },
        },
      });
      tabBridgedV2.close();

      const disconnectRes = (await disconnectCall) as JsonRpcResponse;
      expect(
        (
          disconnectRes.result as {
            isError: boolean;
            structuredContent: { error: { code: string } };
          }
        ).structuredContent.error.code
      ).toBe('CLIENT_DISCONNECTED');
      expect(hub.listClients().map(c => c.clientId)).toEqual(['tab_empty']);

      // Explicit unknown clientId reports CLIENT_NOT_FOUND cleanly.
      const missingRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'lithent_list_tools',
          arguments: { clientId: 'tab_missing' },
        },
      })) as JsonRpcResponse;
      expect(
        (
          missingRes.result as {
            isError: boolean;
            structuredContent: { error: { code: string } };
          }
        ).structuredContent.error.code
      ).toBe('CLIENT_NOT_FOUND');

      hub.dispose();
    });
  });

  describe('generated browser client with lithent/agent + #182 causal traces', () => {
    it('bridges window.__lithentAgentBridge, respects confirm policies, records subscribe events, and computes agentStateDiff', async () => {
      const hub = createAgentMcpHub();
      const ws = new MockWsChannel();
      hub.attachWs(ws);

      const browser = mountGeneratedBrowserClient(ws, {
        initialTabId: 'tab_agent_bridge',
        href: 'http://localhost:3000/tasks',
      });

      const bridge = createAgentBridge();
      let count = 1;
      const deleteSpy = vi.fn(() => {
        count = 0;
        bridge.notifyStateChange('count');
        return { cleared: true };
      });

      registerAgentState(bridge, 'count', () => count);
      registerAgentTool(bridge, {
        name: 'increment',
        description: 'Increment counter',
        params: { delta: { type: Number, required: true } },
        run: ({ delta }) => {
          count += delta;
          bridge.notifyStateChange('count');
          return { count };
        },
      });
      registerAgentTool(bridge, {
        name: 'reset_all',
        description: 'Reset counter to zero',
        confirm: true,
        run: deleteSpy,
      });

      // Simulate asynchronous late attachment (like createLithent/agent-app after router.ready()).
      browser.windowObj.__lithentAgentBridge = bridge;

      const listToolsRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name: 'lithent_list_tools', arguments: {} },
      })) as JsonRpcResponse;
      const toolsPayload = (
        listToolsRes.result as {
          structuredContent: {
            bridgeSource: string;
            tools: Array<{ name: string; requiresConfirm?: boolean }>;
          };
        }
      ).structuredContent;
      expect(toolsPayload.bridgeSource).toBe('global');
      expect(toolsPayload.tools).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'increment' }),
          expect.objectContaining({ name: 'reset_all', requiresConfirm: true }),
        ])
      );

      // confirm: true rejected when handler returns false -> run() never called.
      bridge.setConfirmHandler(async () => false);
      const rejectedCall = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: {
          name: 'lithent_call_tool',
          arguments: { name: 'reset_all', args: {} },
        },
      })) as JsonRpcResponse;
      const rejectedPayload = rejectedCall.result as {
        isError: boolean;
        structuredContent: {
          traceSource: string;
          result: { ok: boolean; error: { code: string } };
        };
      };
      expect(rejectedPayload.isError).toBe(true);
      expect(rejectedPayload.structuredContent.result.error.code).toBe(
        'REJECTED'
      );
      expect(deleteSpy).not.toHaveBeenCalled();

      // Normal tool execution computes agentStateDiff and triggers bridge.subscribe event.
      const incCall = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: {
          name: 'lithent_call_tool',
          arguments: { name: 'increment', args: { delta: 4 } },
        },
      })) as JsonRpcResponse;
      const incPayload = incCall.result as {
        isError?: boolean;
        structuredContent: {
          traceSource: string;
          result: { ok: boolean; value: { count: number } };
          trace: {
            agentStateDiff: {
              changed: Record<string, { before: unknown; after: unknown }>;
            };
          };
        };
      };
      expect(incPayload.isError).toBeUndefined();
      expect(incPayload.structuredContent.traceSource).toBe('bridge');
      expect(incPayload.structuredContent.result).toEqual({
        ok: true,
        value: { count: 5 },
      });
      expect(incPayload.structuredContent.trace.agentStateDiff.changed).toEqual(
        {
          count: { before: 1, after: 5 },
        }
      );

      // Approved confirm: true executes cleanly.
      bridge.setConfirmHandler(async () => true);
      const approvedCall = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 4,
        method: 'tools/call',
        params: {
          name: 'lithent_call_tool',
          arguments: { name: 'reset_all', args: {} },
        },
      })) as JsonRpcResponse;
      expect(deleteSpy).toHaveBeenCalledTimes(1);
      expect(
        (
          approvedCall.result as {
            structuredContent: { result: { ok: boolean; value: unknown } };
          }
        ).structuredContent.result
      ).toEqual({ ok: true, value: { cleared: true } });

      // lithent_get_state returns updated state + recorded bridge subscribe events.
      const stateRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 5,
        method: 'tools/call',
        params: { name: 'lithent_get_state', arguments: {} },
      })) as JsonRpcResponse;
      const statePayload = (
        stateRes.result as {
          structuredContent: {
            state: Record<string, unknown>;
            recentEvents: Array<{ type: string; name?: string }>;
          };
        }
      ).structuredContent;
      expect(statePayload.state).toEqual({ count: 0 });
      expect(
        statePayload.recentEvents.some(
          ev => ev.type === 'state-changed' && ev.name === 'count'
        )
      ).toBe(true);

      // Without #182, lithent_get_trace reports hasAxtape: false with guidance hint.
      const traceRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 6,
        method: 'tools/call',
        params: { name: 'lithent_get_trace', arguments: {} },
      })) as JsonRpcResponse;
      expect(
        (
          traceRes.result as {
            structuredContent: { hasAxtape: boolean; hint: string };
          }
        ).structuredContent
      ).toMatchObject({
        hasAxtape: false,
        hint: expect.stringContaining('@lithent/router/axtape'),
      });

      // Disposing HMR module unregisters tab cleanly via bye.
      browser.dispose();
      expect(hub.listClients()).toHaveLength(0);

      bridge.dispose();
      hub.dispose();
    });

    it('coordinates with #182 window.__LITHENT_AXTAPE__ to return router/blocker/actionData/renew causal traces', async () => {
      const hub = createAgentMcpHub();
      const ws = new MockWsChannel();
      hub.attachWs(ws);

      const bridge = createAgentBridge();
      registerAgentTool(bridge, {
        name: 'router_navigate',
        description: 'Navigate router',
        params: { to: { type: String, required: true } },
        run: ({ to }) => ({ to }),
      });

      const sampleTrace = {
        tool: { name: 'router_navigate', ok: true, value: { to: '/settings' } },
        durationMs: 14,
        settled: true,
        blocked: true,
        router: {
          before: '/tasks',
          after: '/tasks',
          navigated: false,
          navigationState: 'idle',
          blockerIntercepted: true,
          blockers: [{ state: 'blocked', destination: '/settings' }],
          inFlightFetchers: [],
          viewTransitionActive: false,
          actionData: { draftSaved: false },
          errors: null,
        },
        agentStateDiff: {
          added: [],
          removed: [],
          changed: { route: { before: '/tasks', after: '/tasks' } },
        },
        renews: [
          {
            t: 1234,
            component: 'LeaveGuardModal',
            reason: 'action:router_navigate',
          },
        ],
      };

      const callSemanticAction = vi.fn(async () => ({
        result: { ok: true as const, value: { to: '/settings' } },
        trace: sampleTrace,
      }));

      const browser = mountGeneratedBrowserClient(ws, {
        initialTabId: 'tab_axtape',
        href: 'http://localhost:3000/tasks',
      });
      browser.windowObj.__LITHENT_AXTAPE__ = {
        active: true,
        bridge,
        callSemanticAction,
        getLatestTrace: () => sampleTrace,
        adapter: {
          name: 'lithent',
          captureTurnTrace: () => ({
            recentRenews: sampleTrace.renews,
            pendingConcurrent: false,
            router: {
              location: '/tasks',
              navigationState: 'idle',
              inFlightFetchers: [],
              blockers: sampleTrace.router.blockers,
              viewTransitionActive: false,
            },
            lastTurnTrace: sampleTrace,
          }),
        },
      };

      const callRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'lithent_call_tool',
          arguments: {
            name: 'router_navigate',
            args: { to: '/settings' },
            timeoutMs: 3000,
          },
        },
      })) as JsonRpcResponse;

      // C-3: must NOT pass readOnly: false, so axtape's own readOnly policy stays intact.
      expect(callSemanticAction).toHaveBeenCalledWith(
        'router_navigate',
        { to: '/settings' },
        { timeoutMs: 3000 }
      );
      const payload = (
        callRes.result as {
          structuredContent: {
            traceSource: string;
            hasAxtape: boolean;
            trace: typeof sampleTrace;
          };
        }
      ).structuredContent;
      expect(payload.traceSource).toBe('axtape');
      expect(payload.hasAxtape).toBe(true);
      expect(payload.trace.router.blockerIntercepted).toBe(true);
      expect(payload.trace.router.actionData).toEqual({ draftSaved: false });
      expect(payload.trace.renews[0].component).toBe('LeaveGuardModal');

      const getTraceRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'lithent_get_trace', arguments: {} },
      })) as JsonRpcResponse;
      const getTraceContent = getTraceRes.result as {
        content: Array<{ text: string }>;
        structuredContent: {
          hasAxtape: boolean;
          latestTrace: typeof sampleTrace;
          snapshot: {
            pendingConcurrent: boolean;
            lastTurnTrace: typeof sampleTrace;
            recentRenews: typeof sampleTrace.renews;
          };
        };
      };
      // C-2: shared references between latestTrace and snapshot must NOT become "[Circular]".
      expect(getTraceContent.structuredContent).toMatchObject({
        hasAxtape: true,
        latestTrace: sampleTrace,
        snapshot: {
          pendingConcurrent: false,
          lastTurnTrace: sampleTrace,
          recentRenews: sampleTrace.renews,
        },
      });
      expect(getTraceContent.content[0].text).not.toContain('[Circular]');

      browser.dispose();
      bridge.dispose();
      hub.dispose();
    });
  });

  describe('real Vite 8 integration: standalone, Express middlewareMode, prod 0 B, and stdio bridge', () => {
    const createTempApp = () => {
      const dir = mkdtempSync(join(tmpdir(), 'lithent-vite-mcp-'));
      tempDirs.push(dir);
      writeFileSync(
        join(dir, 'index.html'),
        '<!doctype html><html><head><title>App</title></head><body><div id="app"></div><script type="module" src="/main.js"></script></body></html>'
      );
      writeFileSync(
        join(dir, 'main.js'),
        'export const appTitle = "Lithent Prod Safe"; document.title = appTitle;\n'
      );
      return dir;
    };

    it('works in standalone Vite dev server and serves /__lithent_mcp + stdio bridge over real HTTP', async () => {
      const root = createTempApp();
      const server = await createViteServer({
        root,
        configFile: false,
        logLevel: 'silent',
        server: {
          host: '127.0.0.1',
          port: 0,
        },
        plugins: [lithentVitePlugin({ agentMcp: true })],
      });

      try {
        await server.listen();
        const address = server.httpServer?.address() as AddressInfo;
        const baseUrl = `http://127.0.0.1:${address.port}`;

        const html = await server.transformIndexHtml(
          '/',
          '<html><head></head><body></body></html>'
        );
        expect(html).toContain(AGENT_MCP_VIRTUAL_URL);

        const transformed = await server.transformRequest(
          AGENT_MCP_VIRTUAL_URL
        );
        expect(transformed?.code).toContain('lithent:agent-mcp:hello');
        expect(transformed?.code).toContain('__LITHENT_AXTAPE__');

        // Real HTTP MCP initialize & tools/list
        const initHttp = await fetch(`${baseUrl}/__lithent_mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 1,
            method: 'initialize',
            params: { protocolVersion: '2025-03-26' },
          }),
        });
        expect(initHttp.status).toBe(200);
        const initJson = (await initHttp.json()) as JsonRpcResponse;
        expect(initJson.result).toMatchObject({
          serverInfo: { name: 'lithent-agent-mcp' },
        });

        // Untrusted Origin rejected over real HTTP
        const evilOrigin = await fetch(`${baseUrl}/__lithent_mcp`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Origin: 'https://evil.example',
          },
          body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }),
        });
        expect(evilOrigin.status).toBe(403);

        // Stdio MCP handler forwarding to live standalone Vite /__lithent_mcp
        const stdin = new EventEmitter();
        const stdoutLines: string[] = [];
        const stdio = createAgentMcpStdioHandler({
          url: `${baseUrl}/__lithent_mcp`,
          input: stdin,
          output: {
            write: chunk => {
              stdoutLines.push(chunk);
            },
          },
        });

        stdin.emit('data', '{malformed-json\n');
        stdin.emit(
          'data',
          `${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`
        );
        stdin.emit(
          'data',
          `${JSON.stringify({ jsonrpc: '2.0', id: 10, method: 'tools/list' })}\n`
        );
        stdin.emit('end');
        await stdio.whenClosed();

        const parsedOutputs = stdoutLines.map(line => JSON.parse(line));
        expect(parsedOutputs).toHaveLength(2);
        expect(parsedOutputs[0].error.code).toBe(-32700);
        expect(parsedOutputs[1].id).toBe(10);
        expect(
          parsedOutputs[1].result.tools.map((t: { name: string }) => t.name)
        ).toContain('lithent_call_tool');
      } finally {
        await server.close();
      }
    });

    it('works in Express-style middlewareMode: true (server.httpServer === null) without server.js changes', async () => {
      const root = createTempApp();
      const vite = await createViteServer({
        root,
        configFile: false,
        logLevel: 'silent',
        appType: 'custom',
        server: {
          middlewareMode: true,
          hmr: false,
        },
        plugins: [lithentAgentMcpPlugin({ readOnly: true })],
      });

      expect(vite.httpServer).toBeNull();

      const httpServer = createNodeHttpServer((req, res) => {
        vite.middlewares(req, res, () => {
          res.statusCode = 404;
          res.end('Not found');
        });
      });

      await new Promise<void>(resolve =>
        httpServer.listen(0, '127.0.0.1', () => resolve())
      );

      try {
        const address = httpServer.address() as AddressInfo;
        const baseUrl = `http://127.0.0.1:${address.port}`;

        const html = await vite.transformIndexHtml(
          '/ssr-route',
          '<html><head></head><body><div>SSR</div></body></html>'
        );
        expect(html).toContain(AGENT_MCP_VIRTUAL_URL);

        const statusRes = await fetch(`${baseUrl}/__lithent_mcp`);
        expect(statusRes.status).toBe(200);
        expect(await statusRes.json()).toMatchObject({
          ok: true,
          readOnly: true,
          clients: 0,
        });

        const callRes = await fetch(`${baseUrl}/__lithent_mcp`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            jsonrpc: '2.0',
            id: 99,
            method: 'tools/call',
            params: {
              name: 'lithent_call_tool',
              arguments: { name: 'router_navigate', args: { to: '/x' } },
            },
          }),
        });
        expect(callRes.status).toBe(200);
        const callJson = (await callRes.json()) as JsonRpcResponse;
        expect(
          (
            callJson.result as {
              isError: boolean;
              structuredContent: {
                readOnly: boolean;
                result: { error: { code: string } };
              };
            }
          ).structuredContent.result.error.code
        ).toBe('REJECTED');
      } finally {
        await new Promise<void>(resolve => httpServer.close(() => resolve()));
        await vite.close();
      }
    });

    it('emits 0 B of MCP bridge or virtual client code in production vite build', async () => {
      const root = createTempApp();
      const output = await build({
        root,
        configFile: false,
        logLevel: 'silent',
        plugins: [lithentVitePlugin({ agentMcp: true })],
        build: {
          write: false,
          minify: false,
        },
      });

      const bundles = Array.isArray(output) ? output : [output];
      const emittedTexts: string[] = [];
      for (const item of bundles) {
        if ('output' in item && Array.isArray(item.output)) {
          for (const chunk of item.output) {
            if (chunk.type === 'chunk') {
              emittedTexts.push(chunk.code);
            } else if (typeof chunk.source === 'string') {
              emittedTexts.push(chunk.source);
            }
          }
        }
      }

      const combined = emittedTexts.join('\n');
      expect(combined).toContain('Lithent Prod Safe');
      expect(combined).not.toContain('__lithent_mcp');
      expect(combined).not.toContain('lithent:agent-mcp');
      expect(combined).not.toContain('__LITHENT_AGENT_MCP__');
      expect(combined).not.toContain(AGENT_MCP_VIRTUAL_URL);
    });

    it('handles pre-parsed Express req.body without hanging and supports registerBridge + circular/BigInt state', async () => {
      const hub = createAgentMcpHub({ maxBodyBytes: 128 });
      const ws = new MockWsChannel();
      hub.attachWs(ws);

      // Simulate an Express app that mounted express.json() before vite.middlewares.
      const preParsedReq: AgentMcpHttpRequestLike = {
        method: 'POST',
        url: '/__lithent_mcp',
        headers: { host: '127.0.0.1:3000' },
        socket: { remoteAddress: '127.0.0.1' },
        readableEnded: true,
        body: { jsonrpc: '2.0', id: 7, method: 'ping' },
        on() {
          return this;
        },
      };
      let rawOut = '';
      const preParsedRes: AgentMcpHttpResponseLike = {
        statusCode: 200,
        setHeader() {
          return this;
        },
        end(chunk?: string) {
          if (chunk) rawOut += chunk;
        },
      };
      const handled = await hub.handleHttpRequest(preParsedReq, preParsedRes);
      expect(handled).toBe(true);
      expect(preParsedRes.statusCode).toBe(200);
      expect(JSON.parse(rawOut)).toEqual({ jsonrpc: '2.0', id: 7, result: {} });

      // Oversized pre-parsed body still enforces maxBodyBytes (413).
      const bigReq: AgentMcpHttpRequestLike = {
        ...preParsedReq,
        body: {
          jsonrpc: '2.0',
          id: 8,
          method: 'ping',
          params: { big: 'a'.repeat(300) },
        },
      };
      const bigRes: AgentMcpHttpResponseLike = {
        statusCode: 200,
        setHeader() {
          return this;
        },
        end() {
          return this;
        },
      };
      await hub.handleHttpRequest(bigReq, bigRes);
      expect(bigRes.statusCode).toBe(413);

      // registerBridge + circular/BigInt values in tool return payload serialize safely.
      const browser = mountGeneratedBrowserClient(ws, {
        initialTabId: 'tab_registered',
      });
      const bridge = createAgentBridge();
      registerAgentState(bridge, 'status', () => 'ready');
      registerAgentTool(bridge, {
        name: 'inspect_graph',
        description: 'Return circular + BigInt structure',
        run: () => {
          const circular: Record<string, unknown> = { label: 'node', big: 42n };
          circular.self = circular;
          return circular;
        },
      });

      const handle = browser.windowObj.__LITHENT_AGENT_MCP__ as {
        registerBridge: (b: unknown) => () => void;
      };
      const unregister = handle.registerBridge(bridge);

      const callRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 9,
        method: 'tools/call',
        params: {
          name: 'lithent_call_tool',
          arguments: { name: 'inspect_graph', args: {} },
        },
      })) as JsonRpcResponse;
      const callPayload = (
        callRes.result as {
          structuredContent: {
            bridgeSource: string;
            result: {
              ok: boolean;
              value: { label: string; big: string; self: string };
            };
          };
        }
      ).structuredContent;
      expect(callPayload.bridgeSource).toBe('registered');
      expect(callPayload.result).toEqual({
        ok: true,
        value: {
          label: 'node',
          big: '42',
          self: '[Circular]',
        },
      });

      unregister();
      const afterUnregister = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 10,
        method: 'tools/call',
        params: { name: 'lithent_list_tools', arguments: {} },
      })) as JsonRpcResponse;
      expect(
        (
          afterUnregister.result as {
            isError: boolean;
            structuredContent: { error: { code: string } };
          }
        ).structuredContent.error.code
      ).toBe('NO_BRIDGE');

      browser.dispose();
      bridge.dispose();
      hub.dispose();
    });
  });

  describe('review regressions (C-1..C-4, W-1..W-6, timeout & dispose)', () => {
    it('C-1 & W-2: handles real Node PassThrough end->close without aborting in-flight HTTP and preserves JSON-RPC id on HTTP 403/413/500', async () => {
      // C-1: real Node PassThrough emits 'end' followed immediately by 'close'.
      const pass = new PassThrough();
      const outputs: string[] = [];
      const stdio = createAgentMcpStdioHandler({
        url: 'http://127.0.0.1:5173/__lithent_mcp',
        input: pass,
        output: { write: chunk => outputs.push(chunk) },
        fetchImpl: async (_url, init) => {
          await new Promise(resolveDelay => setTimeout(resolveDelay, 25));
          expect(init?.signal?.aborted).toBe(false);
          const body = JSON.parse(init?.body ?? '{}');
          if (body.id === 1) {
            return {
              status: 200,
              ok: true,
              text: async () =>
                JSON.stringify({
                  jsonrpc: '2.0',
                  id: 1,
                  result: { pong: true },
                }),
            };
          }
          if (body.id === 2) {
            // HTTP 403 returning id: null must be rewritten to caller's id: 2.
            return {
              status: 403,
              ok: false,
              text: async () =>
                JSON.stringify({
                  jsonrpc: '2.0',
                  id: null,
                  error: { code: -32003, message: 'Forbidden' },
                }),
            };
          }
          // Non-JSON-RPC Express 500 JSON must be wrapped into JSON-RPC error with caller id.
          return {
            status: 500,
            ok: false,
            text: async () => JSON.stringify({ error: 'Upstream boom' }),
          };
        },
      });

      pass.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' })}\n`
      );
      pass.write(
        `${JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' })}\n`
      );
      pass.end(
        `${JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'ping' })}\n`
      );
      await stdio.whenClosed();

      const parsed = outputs
        .map(line => JSON.parse(line))
        .sort((a, b) => a.id - b.id);
      expect(parsed).toEqual([
        { jsonrpc: '2.0', id: 1, result: { pong: true } },
        {
          jsonrpc: '2.0',
          id: 2,
          error: { code: -32003, message: 'Forbidden' },
        },
        {
          jsonrpc: '2.0',
          id: 3,
          error: {
            code: -32000,
            message:
              'MCP HTTP endpoint returned non-JSON-RPC payload (HTTP 500)',
          },
        },
      ]);
    });

    it('C-2: preserves shared DAG references in bridge trace.tool.value/error and handles Invalid Date and throwing getters', async () => {
      const hub = createAgentMcpHub();
      const ws = new MockWsChannel();
      hub.attachWs(ws);
      const browser = mountGeneratedBrowserClient(ws, {
        initialTabId: 'tab_dag',
      });

      const bridge = createAgentBridge();
      registerAgentTool(bridge, {
        name: 'shared_payload',
        description: 'Return shared DAG, invalid date, and throwing getter',
        run: () => {
          const shared = { id: 'item-1', tags: ['a', 'b'] };
          const obj: Record<string, unknown> = {
            first: shared,
            second: shared,
            badDate: new Date(Number.NaN),
          };
          Object.defineProperty(obj, 'broken', {
            enumerable: true,
            get() {
              throw new Error('getter boom');
            },
          });
          return obj;
        },
      });
      browser.windowObj.__lithentAgentBridge = bridge;

      const res = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'lithent_call_tool',
          arguments: { name: 'shared_payload', args: {} },
        },
      })) as JsonRpcResponse;
      const toolRes = res.result as {
        content: Array<{ text: string }>;
        structuredContent: {
          result: { ok: boolean; value: Record<string, unknown> };
          trace: { tool: { ok: boolean; value: Record<string, unknown> } };
        };
      };

      const expectedValue = {
        first: { id: 'item-1', tags: ['a', 'b'] },
        second: { id: 'item-1', tags: ['a', 'b'] },
        badDate: 'Invalid Date',
        broken: '[Unreadable]',
      };
      expect(toolRes.structuredContent.result.value).toEqual(expectedValue);
      // Critically, trace.tool.value shares the same object reference as result.value and must NOT become "[Circular]".
      expect(toolRes.structuredContent.trace.tool.value).toEqual(expectedValue);
      expect(toolRes.content[0].text).not.toContain('[Circular]');

      browser.dispose();
      bridge.dispose();
      hub.dispose();
    });

    it('C-4: falls back to window.__lithentAgentBridge when #182 axtape is active without a bridge', async () => {
      const hub = createAgentMcpHub();
      const ws = new MockWsChannel();
      hub.attachWs(ws);

      const bridge = createAgentBridge();
      registerAgentTool(bridge, {
        name: 'ping_tool',
        description: 'Ping',
        run: () => ({ pong: true }),
      });

      const callSemanticAction = vi.fn(async () => ({
        result: {
          ok: false as const,
          error: { code: 'NOT_FOUND', message: 'No AgentBridge' },
        },
        trace: null,
      }));

      const browser = mountGeneratedBrowserClient(ws, {
        initialTabId: 'tab_axtape_no_bridge',
      });
      // Simulate connectLithentAxtape({ router }) without bridge + window.__lithentAgentBridge
      browser.windowObj.__LITHENT_AXTAPE__ = {
        active: true,
        bridge: undefined,
        callSemanticAction,
      };
      browser.windowObj.__lithentAgentBridge = bridge;

      const res = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: {
          name: 'lithent_call_tool',
          arguments: { name: 'ping_tool', args: {} },
        },
      })) as JsonRpcResponse;

      expect(callSemanticAction).not.toHaveBeenCalled();
      const payload = (
        res.result as {
          isError?: boolean;
          structuredContent: {
            bridgeSource: string;
            hasAxtape: boolean;
            traceSource: string;
            result: { ok: boolean; value: { pong: boolean } };
          };
        }
      ).structuredContent;
      expect(payload.bridgeSource).toBe('global');
      expect(payload.hasAxtape).toBe(true);
      expect(payload.traceSource).toBe('bridge');
      expect(payload.result).toEqual({ ok: true, value: { pong: true } });

      browser.dispose();
      bridge.dispose();
      hub.dispose();
    });

    it('W-1, W-3, W-5, W-6, TIMEOUT & BRIDGE_DISPOSED: validates empty/duplicate headers, aborted body, agentMcp: null, timeout, and dispose', async () => {
      // W-5: empty strings are NOT absent headers
      expect(isAllowedOriginHeader('')).toBe(false);
      expect(isAllowedHostHeader('')).toBe(false);

      // W-6: agentMcp: null does not crash in JS configs and omits MCP plugin
      const nullPlugin = lithentVitePlugin({
        agentMcp: null as unknown as boolean,
      });
      const nullPlugins = Array.isArray(nullPlugin) ? nullPlugin : [nullPlugin];
      expect(
        nullPlugins.some(
          p =>
            !!p &&
            typeof p === 'object' &&
            'name' in p &&
            p.name === 'lithent:agent-mcp'
        )
      ).toBe(false);

      // W-5: mixed-case header & duplicate conflicting Host header array -> 403
      const hub = createAgentMcpHub({ callTimeoutMs: 120 });
      const conflictingHost = await createMockHttpCall(hub, {
        headers: {
          Host: '127.0.0.1:5173',
          host: 'evil.example:5173',
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }),
      });
      expect(conflictingHost.status).toBe(403);

      // W-3: aborted request stream settles cleanly with 400
      const abortEmitter = new EventEmitter();
      const abortReq: AgentMcpHttpRequestLike = {
        method: 'POST',
        url: '/__lithent_mcp',
        headers: { host: '127.0.0.1:5173' },
        socket: { remoteAddress: '127.0.0.1' },
        on(event, listener) {
          abortEmitter.on(event, listener);
          return abortEmitter;
        },
        off(event, listener) {
          abortEmitter.off(event, listener);
          return abortEmitter;
        },
      };
      const abortRes: AgentMcpHttpResponseLike = {
        statusCode: 200,
        setHeader() {
          return this;
        },
        end() {
          return this;
        },
      };
      const abortPromise = hub.handleHttpRequest(abortReq, abortRes);
      abortEmitter.emit('close');
      await abortPromise;
      expect(abortRes.statusCode).toBe(400);

      // TIMEOUT & BRIDGE_DISPOSED on unresponsive WS client
      const ws = new MockWsChannel();
      hub.attachWs(ws);
      const silentClient = new MockWsClient();
      ws.emitFromClient(
        AGENT_MCP_WS_EVENTS.HELLO,
        {
          tabId: 'tab_silent',
          url: 'http://localhost:5173/',
          title: 'Silent',
          hasBridge: true,
          hasAxtape: false,
          bridgeSource: 'global',
          toolCount: 1,
        },
        silentClient
      );

      const timeoutRes = (await hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 2,
        method: 'tools/call',
        params: { name: 'lithent_list_tools', arguments: {} },
      })) as JsonRpcResponse;
      expect(
        (
          timeoutRes.result as {
            isError: boolean;
            structuredContent: { error: { code: string } };
          }
        ).structuredContent.error.code
      ).toBe('TIMEOUT');

      const pendingDispose = hub.handleJsonRpc({
        jsonrpc: '2.0',
        id: 3,
        method: 'tools/call',
        params: { name: 'lithent_get_state', arguments: {} },
      });
      hub.dispose();
      const disposeRes = (await pendingDispose) as JsonRpcResponse;
      expect(
        (
          disposeRes.result as {
            isError: boolean;
            structuredContent: { error: { code: string } };
          }
        ).structuredContent.error.code
      ).toBe('BRIDGE_DISPOSED');
    });

    it('W-4: CLI validates --port, --url protocol, and --flag=value flags cleanly', () => {
      const cliPath = resolve(
        import.meta.dirname,
        '../../bin/lithent-agent-mcp.mjs'
      );
      const help = execFileSync(process.execPath, [cliPath, '--help'], {
        encoding: 'utf8',
      });
      expect(help).toContain('Usage: lithent-agent-mcp');

      expect(() =>
        execFileSync(process.execPath, [cliPath, '--port=notanumber'], {
          stdio: 'pipe',
        })
      ).toThrow();

      expect(() =>
        execFileSync(
          process.execPath,
          [cliPath, '--url=ftp://127.0.0.1:5173'],
          {
            stdio: 'pipe',
          }
        )
      ).toThrow();
    });
  });

  describe('requiresConfirm tools wait for the user', () => {
    const MINUTE = 60_000;

    const setup = (options: { axtape?: boolean } = {}) => {
      vi.useFakeTimers();
      const hub = createAgentMcpHub({ callTimeoutMs: 1_000 });
      const ws = new MockWsChannel();
      hub.attachWs(ws);
      const browser = mountGeneratedBrowserClient(ws, {
        initialTabId: 'tab_approval',
      });
      const bridge = createAgentBridge();
      const run = vi.fn(() => 'deleted');
      registerAgentTool(bridge, {
        name: 'delete_task',
        description: 'Delete a task',
        confirm: true,
        run,
      });
      const dialogs: Array<(approved: boolean) => void> = [];
      bridge.setConfirmHandler(
        () =>
          new Promise<boolean>(resolve => {
            dialogs.push(resolve);
          })
      );
      if (options.axtape) {
        browser.windowObj.__LITHENT_AXTAPE__ = {
          active: true,
          bridge,
          callSemanticAction: async (name: string, args: object) => ({
            result: await bridge.callTool(name, { ...args }),
            trace: { renews: [] },
          }),
        };
      } else {
        browser.windowObj.__lithentAgentBridge = bridge;
      }
      return {
        hub,
        ws,
        browser,
        bridge,
        run,
        dialogs,
        decide: (approved: boolean) => {
          const dialog = dialogs.shift();
          if (!dialog) throw new Error('The approval dialog is not open');
          dialog(approved);
        },
        close: () => {
          browser.dispose();
          bridge.dispose();
          hub.dispose();
        },
      };
    };

    const callRequest = (name: string, args: object = {}) => ({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name, arguments: args },
    });

    const payloadOf = (response: JsonRpcResponse | null) =>
      (
        response?.result as {
          structuredContent: {
            traceSource?: string;
            result?: { ok: boolean; value?: unknown; error?: { code: string } };
            error?: { code: string; message: string };
          };
        }
      ).structuredContent;

    it.each([
      { axtape: false, approved: true },
      { axtape: false, approved: false },
      { axtape: true, approved: true },
      { axtape: true, approved: false },
    ])(
      'answers with the decision made long after the timeout (axtape: $axtape, approved: $approved)',
      async ({ axtape, approved }) => {
        const t = setup({ axtape });
        const settled = vi.fn();
        const call = t.hub.handleJsonRpc(
          callRequest('lithent_call_tool', {
            name: 'delete_task',
            args: {},
            timeoutMs: 100,
          })
        );
        void call.then(settled);

        await vi.advanceTimersByTimeAsync(10 * MINUTE);
        expect(settled).not.toHaveBeenCalled();
        expect(t.run).not.toHaveBeenCalled();

        t.decide(approved);
        const payload = payloadOf(await call);
        expect(payload.traceSource).toBe(axtape ? 'axtape' : 'bridge');
        if (approved) {
          expect(payload.result).toEqual({ ok: true, value: 'deleted' });
          expect(t.run).toHaveBeenCalledTimes(1);
        } else {
          expect(payload.result?.error?.code).toBe('REJECTED');
          expect(t.run).not.toHaveBeenCalled();
        }
        t.close();
      }
    );

    it('stops waiting when the tab closes and says the outcome is unknown', async () => {
      const t = setup();
      const call = t.hub.handleJsonRpc(
        callRequest('lithent_call_tool', { name: 'delete_task', args: {} })
      );
      await vi.advanceTimersByTimeAsync(MINUTE);
      t.browser.wsClient.close();
      const { error } = payloadOf(await call);
      expect(error?.code).toBe('CLIENT_DISCONNECTED');
      expect(error?.message).toContain('may have run or may still run');
      t.close();
    });

    it('keeps the timeout for other tools, and tells the agent the tool may still run', async () => {
      const t = setup();
      let finish: () => void = () => {};
      registerAgentTool(t.bridge, {
        name: 'slow_export',
        description: 'Export slowly',
        run: () =>
          new Promise<void>(resolve => {
            finish = resolve;
          }),
      });
      const call = t.hub.handleJsonRpc(
        callRequest('lithent_call_tool', { name: 'slow_export', args: {} })
      );
      await vi.advanceTimersByTimeAsync(3_000);
      const { error } = payloadOf(await call);
      expect(error?.code).toBe('TIMEOUT');
      expect(error?.message).toContain('may have run or may still run');
      finish();
      t.close();
    });

    it('answers other calls while an approval dialog is open', async () => {
      const t = setup();
      const plain = vi.fn(() => 'done');
      registerAgentTool(t.bridge, {
        name: 'refresh',
        description: 'Refresh',
        run: plain,
      });
      const first = t.hub.handleJsonRpc(
        callRequest('lithent_call_tool', { name: 'delete_task', args: {} })
      );
      await vi.advanceTimersByTimeAsync(0);
      expect(t.dialogs).toHaveLength(1);

      const second = t.hub.handleJsonRpc(
        callRequest('lithent_call_tool', { name: 'delete_task', args: {} })
      );
      const other = t.hub.handleJsonRpc(
        callRequest('lithent_call_tool', { name: 'refresh', args: {} })
      );
      const read = t.hub.handleJsonRpc(callRequest('lithent_get_state'));
      await vi.advanceTimersByTimeAsync(10);
      expect(t.dialogs).toHaveLength(2);
      expect(payloadOf(await other).result).toEqual({
        ok: true,
        value: 'done',
      });
      expect(payloadOf(await read).error).toBeUndefined();

      await vi.advanceTimersByTimeAsync(10 * MINUTE);
      t.decide(true);
      expect(payloadOf(await first).result?.ok).toBe(true);
      t.decide(false);
      expect(payloadOf(await second).result?.error?.code).toBe('REJECTED');
      expect(t.run).toHaveBeenCalledTimes(1);
      t.close();
    });

    it.each(['delete_task', 'refresh'])(
      'never starts %s when the page receives the call after the timeout',
      async name => {
        const t = setup();
        const plain = vi.fn();
        registerAgentTool(t.bridge, {
          name: 'refresh',
          description: 'Refresh',
          run: plain,
        });
        t.browser.wsClient.blockPage();
        const call = t.hub.handleJsonRpc(
          callRequest('lithent_call_tool', { name, args: {} })
        );
        await vi.advanceTimersByTimeAsync(4_000);
        const { error } = payloadOf(await call);
        expect(error?.code).toBe('TIMEOUT');
        expect(error?.message).toContain('The tool did not start.');
        expect(error?.message).not.toContain('may still run');

        t.browser.wsClient.unblockPage();
        await vi.advanceTimersByTimeAsync(MINUTE);
        expect(t.dialogs).toHaveLength(0);
        expect(t.run).not.toHaveBeenCalled();
        expect(plain).not.toHaveBeenCalled();
        t.close();
      }
    );

    it('does not start a tool when the connection is lost before the server agrees', async () => {
      const ws = new MockWsChannel();
      const starts: string[] = [];
      ws.on(AGENT_MCP_WS_EVENTS.START, data => {
        starts.push((data as { requestId: string }).requestId);
      });
      const browser = mountGeneratedBrowserClient(ws);
      const bridge = createAgentBridge();
      const run = vi.fn();
      registerAgentTool(bridge, { name: 'refresh', description: 'R', run });
      browser.windowObj.__lithentAgentBridge = bridge;
      const flush = () => new Promise(resolve => setTimeout(resolve, 0));
      const call = (requestId: string) =>
        browser.wsClient.send(AGENT_MCP_WS_EVENTS.RPC, {
          requestId,
          method: 'call_tool',
          params: { name: 'refresh' },
        });
      const agree = (requestId: string) =>
        browser.wsClient.send(AGENT_MCP_WS_EVENTS.START_REPLY, {
          requestId,
          ok: true,
        });

      call('rpc_lost');
      await flush();
      browser.triggerWsReconnect();
      await flush();
      agree('rpc_lost');
      await flush();
      expect(run).not.toHaveBeenCalled();

      call('rpc_ok');
      await flush();
      agree('rpc_ok');
      await flush();
      expect(starts).toEqual(['rpc_lost', 'rpc_ok']);
      expect(run).toHaveBeenCalledTimes(1);
      browser.dispose();
      bridge.dispose();
    });

    it('says the outcome is unknown when a started call breaks in the page', async () => {
      const t = setup({ axtape: true });
      (
        t.browser.windowObj.__LITHENT_AXTAPE__ as Record<string, unknown>
      ).callSemanticAction = async () => {
        throw new Error('trace failed');
      };
      const { error } = payloadOf(
        await t.hub.handleJsonRpc(
          callRequest('lithent_call_tool', { name: 'delete_task', args: {} })
        )
      );
      expect(error?.code).toBe('CLIENT_ERROR');
      expect(error?.message).toContain('trace failed. The tool may have run');
      t.close();
    });

    it('refuses to start calls of another tab, unknown calls and calls that read', async () => {
      vi.useFakeTimers();
      const hub = createAgentMcpHub({ callTimeoutMs: 1_000 });
      const ws = new MockWsChannel();
      hub.attachWs(ws);
      const silent = new MockWsClient();
      const other = new MockWsClient();
      ws.emitFromClient(
        AGENT_MCP_WS_EVENTS.HELLO,
        { tabId: 'tab_silent', hasBridge: true },
        silent
      );
      const lastRequestId = () =>
        (
          silent.sent.filter(m => m.event === AGENT_MCP_WS_EVENTS.RPC).at(-1)
            ?.payload as { requestId: string }
        ).requestId;
      const start = (requestId: unknown, client: MockWsClient) =>
        ws.emitFromClient(
          AGENT_MCP_WS_EVENTS.START,
          { requestId, awaitsApproval: true },
          client
        );
      const replies = (client: MockWsClient) =>
        client.sent
          .filter(m => m.event === AGENT_MCP_WS_EVENTS.START_REPLY)
          .map(m => (m.payload as { ok: boolean }).ok);

      const call = hub.handleJsonRpc(
        callRequest('lithent_call_tool', { name: 'delete_task' })
      );
      start(lastRequestId(), other);
      expect(replies(other)).toEqual([false]);
      start('rpc_unknown', silent);
      start(undefined, silent);
      const read = hub.handleJsonRpc(callRequest('lithent_get_state'));
      start(lastRequestId(), silent);
      expect(replies(silent)).toEqual([false, false]);

      await vi.advanceTimersByTimeAsync(4_000);
      const callError = payloadOf(await call).error;
      expect(callError?.code).toBe('TIMEOUT');
      expect(callError?.message).toContain('The tool did not start.');
      const readError = payloadOf(await read).error;
      expect(readError?.code).toBe('TIMEOUT');
      expect(readError?.message).not.toContain('The tool');
      void hub.dispose();
    });

    it('sends whitespace while an HTTP response waits, and the body stays valid JSON', async () => {
      const t = setup();
      const request = new EventEmitter();
      const response = new EventEmitter();
      const chunks: string[] = [];
      const headers = new Map<string, string>();
      let status = 0;
      let ended = false;
      const res: AgentMcpHttpResponseLike = {
        statusCode: 200,
        setHeader: (name, value) => {
          if (chunks.length > 0) throw new Error('ERR_HTTP_HEADERS_SENT');
          headers.set(name, value);
        },
        write: chunk => {
          status ||= res.statusCode;
          chunks.push(chunk);
        },
        once: (event, listener) => response.once(event, listener),
        end: chunk => {
          if (chunk) chunks.push(chunk);
          ended = true;
        },
      };
      const handled = t.hub.handleHttpRequest(
        {
          method: 'POST',
          url: '/__lithent_mcp',
          headers: { host: '127.0.0.1:5173' },
          socket: { remoteAddress: '127.0.0.1' },
          on: (event, listener) => request.on(event, listener),
        },
        res
      );
      request.emit(
        'data',
        JSON.stringify(
          callRequest('lithent_call_tool', { name: 'delete_task', args: {} })
        )
      );
      request.emit('end');

      await vi.advanceTimersByTimeAsync(14_000);
      expect(chunks).toEqual([]);
      await vi.advanceTimersByTimeAsync(5 * MINUTE);
      expect(chunks.length).toBeGreaterThanOrEqual(20);
      expect(status).toBe(200);
      // Without `no-transform`, compression middleware buffers the whitespace.
      expect(headers.get('Cache-Control')).toContain('no-transform');
      expect(ended).toBe(false);

      t.decide(true);
      await handled;
      expect(ended).toBe(true);
      expect(payloadOf(JSON.parse(chunks.join(''))).result).toEqual({
        ok: true,
        value: 'deleted',
      });
      const sent = chunks.length;
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(chunks).toHaveLength(sent);
      t.close();
    });

    it('stops sending whitespace once the MCP client disconnects', async () => {
      const t = setup();
      const response = new EventEmitter();
      const write = vi.fn();
      const handled = t.hub.handleHttpRequest(
        {
          method: 'POST',
          url: '/__lithent_mcp',
          headers: { host: '127.0.0.1:5173' },
          socket: { remoteAddress: '127.0.0.1' },
          body: callRequest('lithent_call_tool', { name: 'delete_task' }),
          readableEnded: true,
          on: () => undefined,
        },
        {
          statusCode: 200,
          setHeader: () => undefined,
          write,
          once: (event, listener) => response.once(event, listener),
          end: () => undefined,
        }
      );
      await vi.advanceTimersByTimeAsync(16_000);
      expect(write).toHaveBeenCalledTimes(1);
      response.emit('close');
      await vi.advanceTimersByTimeAsync(MINUTE);
      expect(write).toHaveBeenCalledTimes(1);
      t.decide(false);
      await handled;
      t.close();
    });
  });

  describe('calls cut off outside the page', () => {
    const callLine = (id: number) => ({
      jsonrpc: '2.0',
      id,
      method: 'tools/call',
      params: { name: 'lithent_call_tool', arguments: { name: 'delete_task' } },
    });

    it.each(['close', 'restart'] as const)(
      'answers a started call before Vite drops the connection on %s()',
      async how => {
        const root = mkdtempSync(join(tmpdir(), 'lithent-agent-mcp-'));
        tempDirs.push(root);
        const server = await createViteServer({
          root,
          configFile: false,
          logLevel: 'silent',
          server: { host: '127.0.0.1', port: 0 },
          plugins: [lithentVitePlugin({ agentMcp: true })],
        });
        const sockets: WebSocket[] = [];
        // A page that starts every call and never answers it.
        const openPage = async () => {
          const { port } = server.httpServer?.address() as AddressInfo;
          const socket = new WebSocket(
            `ws://127.0.0.1:${port}/?token=${server.config.webSocketToken}`,
            'vite-hmr'
          );
          sockets.push(socket);
          const send = (event: string, data: object) =>
            socket.send(JSON.stringify({ type: 'custom', event, data }));
          const started = new Promise<void>(resolve => {
            socket.addEventListener('message', message => {
              const { event, data } = JSON.parse(String(message.data));
              if (event === AGENT_MCP_WS_EVENTS.RPC) {
                send(AGENT_MCP_WS_EVENTS.START, {
                  requestId: data.requestId,
                  awaitsApproval: true,
                });
              }
              if (event === AGENT_MCP_WS_EVENTS.START_REPLY && data.ok) {
                resolve();
              }
            });
          });
          await new Promise(resolve => {
            socket.addEventListener('open', resolve, { once: true });
          });
          send(AGENT_MCP_WS_EVENTS.HELLO, { tabId: 'tab', hasBridge: true });
          const url = `http://127.0.0.1:${port}/__lithent_mcp`;
          await vi.waitFor(async () => {
            const status = await (await fetch(url)).json();
            expect(status.clients).toBe(1);
          });
          return { url, started };
        };
        const cutOff = async () => {
          const { url, started } = await openPage();
          const answer = fetch(url, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(callLine(1)),
          }).then(res => res.json());
          await started;
          await server[how]();
          const { error } = (await answer).result.structuredContent;
          expect(error.code).toBe('BRIDGE_DISPOSED');
          expect(error.message).toContain('may have run or may still run');
        };

        try {
          await server.listen();
          await cutOff();
          // The restarted server has a bridge of its own.
          if (how === 'restart') await cutOff();
        } finally {
          for (const socket of sockets) socket.close();
          await server.close();
        }
      }
    );

    const runStdio = (
      fetchImpl: Parameters<typeof createAgentMcpStdioHandler>[0]['fetchImpl']
    ) => {
      const input = new EventEmitter();
      const lines: string[] = [];
      const stdio = createAgentMcpStdioHandler({
        input,
        output: { write: chunk => lines.push(chunk) },
        fetchImpl,
      });
      return {
        send: (message: object) =>
          input.emit('data', `${JSON.stringify(message)}\n`),
        end: () => input.emit('end'),
        closed: stdio.whenClosed(),
        messages: () =>
          lines.map(line => JSON.parse(line).error.message as string),
      };
    };

    it.each([
      { code: 'ECONNRESET', sent: true },
      { code: 'ECONNREFUSED', sent: false },
    ])(
      'the CLI says whether the tool may have run after $code',
      async ({ code, sent }) => {
        const cli = runStdio(() =>
          Promise.reject(new TypeError('fetch failed', { cause: { code } }))
        );
        cli.send(callLine(1));
        cli.send({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
        cli.end();
        await cli.closed;
        const [call, list] = cli.messages();
        expect(call).toContain('fetch failed');
        expect(call.includes('may have run or may still run')).toBe(sent);
        expect(list).not.toContain('may have run');
      }
    );

    it('the CLI does not wait for an approval forever after stdin ends', async () => {
      vi.useFakeTimers();
      const cli = runStdio(
        (_url, init) =>
          new Promise((_resolve, reject) => {
            init?.signal?.addEventListener('abort', () =>
              reject(new Error('aborted'))
            );
          })
      );
      cli.send(callLine(1));
      await vi.advanceTimersByTimeAsync(10 * 60_000);
      cli.end();
      // Longer than the longest call timeout.
      await vi.advanceTimersByTimeAsync(125_000);
      expect(cli.messages()).toEqual([]);
      await vi.advanceTimersByTimeAsync(10_000);
      await cli.closed;
      expect(cli.messages()).toEqual([
        expect.stringMatching(/stdin ended .* may have run or may still run/),
      ]);
    });
  });

  it('reports the package version to MCP clients', async () => {
    const { version } = JSON.parse(
      readFileSync(resolve(import.meta.dirname, '../../package.json'), 'utf8')
    ) as { version: string };
    const hub = createAgentMcpHub();
    const status = await createMockHttpCall(hub, { method: 'GET' });
    expect(status.json().version).toBe(version);
    hub.dispose();
  });
});
