import type { Connect, Plugin, ViteDevServer } from 'vite';
import { findDescribeRoutes } from './appRoutes';
import { extractDesignSystemManifest } from './designSystem';
import type { LithentScopedCssApi } from './scopedCss';

export const DEFAULT_AGENT_MCP_PATH = '/__lithent_mcp';
export const DEFAULT_AGENT_MCP_BRIDGE_GLOBAL = '__lithentAgentBridge';
export const DEFAULT_AGENT_MCP_CALL_TIMEOUT_MS = 15_000;
export const DEFAULT_AGENT_MCP_MAX_BODY_BYTES = 1_048_576;

export const AGENT_MCP_VIRTUAL_URL = '/@lithent-agent-mcp/client';
const AGENT_MCP_VIRTUAL_ID = '\0virtual:lithent-agent-mcp/client';

const PROTOCOL_VERSION = '2025-03-26';
const SUPPORTED_PROTOCOL_VERSIONS = new Set([
  '2025-06-18',
  '2025-03-26',
  '2024-11-05',
]);
const SERVER_NAME = 'lithent-agent-mcp';
const SERVER_VERSION = '0.8.0';
const MAX_CLIENT_EVENTS = 20;
const MIN_CALL_TIMEOUT_MS = 100;
export const MAX_CALL_TIMEOUT_MS = 120_000;
/**
 * How often a waiting HTTP response sends a byte. Node's `fetch` (the stdio
 * CLI, most MCP clients) drops a response that stays silent for 5 minutes.
 */
const KEEP_ALIVE_INTERVAL_MS = 15_000;
/** Longest wait for cancelled calls to be written before the server closes. */
const FLUSH_TIMEOUT_MS = 1_000;
/** Ends an error for a tool call that started but has no known result. */
export const OUTCOME_UNKNOWN_NOTE =
  'The tool may have run or may still run: check lithent_get_state before calling it again.';

export const AGENT_MCP_WS_EVENTS = {
  HELLO: 'lithent:agent-mcp:hello',
  BYE: 'lithent:agent-mcp:bye',
  EVENT: 'lithent:agent-mcp:event',
  RPC: 'lithent:agent-mcp:rpc',
  START: 'lithent:agent-mcp:start',
  START_REPLY: 'lithent:agent-mcp:start-reply',
  RESULT: 'lithent:agent-mcp:result',
} as const;

export interface LithentAgentMcpOptions {
  /** MCP Streamable HTTP endpoint path (default: '/__lithent_mcp'). */
  path?: string;
  /** Reject all `lithent_call_tool` mutations at the bridge layer (default: false). */
  readOnly?: boolean;
  /**
   * Default timeout in ms for browser RPC calls (default: 15000). A
   * `requiresConfirm` tool has none once the page starts it: the call ends
   * when the user rejects it or the approved tool finishes.
   */
  callTimeoutMs?: number;
  /** Window global fallback property name for AgentBridge (default: '__lithentAgentBridge'). */
  bridgeGlobal?: string;
  /** Allow non-loopback HTTP requests (default: false — loopback only). */
  allowNonLocalhost?: boolean;
  /** Max JSON-RPC HTTP request body size in bytes (default: 1048576 / 1 MiB). */
  maxBodyBytes?: number;
}

export interface AgentMcpClientEventRecord {
  t: number;
  type: 'tools-changed' | 'state-changed';
  name?: string;
  toolCount?: number;
  stateKeys?: string[];
}

export interface AgentMcpClientInfo {
  clientId: string;
  tabId: string;
  url: string;
  title: string;
  hasBridge: boolean;
  hasAxtape: boolean;
  bridgeSource: 'axtape' | 'registered' | 'global' | 'none';
  toolCount: number;
  readOnly: boolean;
  connectedAt: number;
  lastSeenAt: number;
}

export interface AgentMcpWsClientLike {
  send(event: string, payload?: unknown): void;
  socket?: {
    once?: (event: string, listener: () => void) => unknown;
    off?: (event: string, listener: () => void) => unknown;
    removeListener?: (event: string, listener: () => void) => unknown;
  };
}

export interface AgentMcpWsChannelLike {
  on(
    event: string,
    listener: (data: unknown, client: AgentMcpWsClientLike) => void
  ): void;
  off?(event: string, listener: (...args: unknown[]) => void): void;
}

export interface JsonRpcRequest {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: unknown;
}

export interface JsonRpcResponse {
  jsonrpc: '2.0';
  id: string | number | null;
  result?: unknown;
  error?: {
    code: number;
    message: string;
    data?: unknown;
  };
}

export interface AgentMcpHttpRequestLike {
  method?: string;
  url?: string;
  headers: Record<string, string | string[] | undefined>;
  socket?: {
    remoteAddress?: string;
  };
  body?: unknown;
  readableEnded?: boolean;
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  off?(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(
    event: string,
    listener: (...args: unknown[]) => void
  ): unknown;
  destroy?: () => unknown;
}

export interface AgentMcpHttpResponseLike {
  statusCode: number;
  setHeader(name: string, value: string): unknown;
  write?(chunk: string): unknown;
  once?(event: 'close' | 'finish', listener: () => void): unknown;
  end(body?: string): unknown;
}

export interface AgentMcpHub {
  readonly path: string;
  readonly readOnly: boolean;
  readonly bridgeGlobal: string;
  listClients(): AgentMcpClientInfo[];
  attachWs(ws: AgentMcpWsChannelLike): () => void;
  handleJsonRpc(request: unknown): Promise<JsonRpcResponse | null>;
  handleHttpRequest(
    req: AgentMcpHttpRequestLike,
    res: AgentMcpHttpResponseLike
  ): Promise<boolean>;
  createMiddleware(): Connect.NextHandleFunction;
  /** Answer every waiting call with an error; resolves once those are sent. */
  cancelPendingCalls(message: string): Promise<void>;
  /** Cancel the waiting calls and forget every tab. */
  dispose(): Promise<void>;
}

interface InternalClientRecord extends AgentMcpClientInfo {
  wsClient: AgentMcpWsClientLike;
  events: AgentMcpClientEventRecord[];
  closeListener?: () => void;
}

interface PendingRpc {
  requestId: string;
  method: string;
  clientId: string;
  wsClient: AgentMcpWsClientLike;
  /** The page asked to start the tool and was told to. */
  started: boolean;
  /** Unset once a `requiresConfirm` tool starts. */
  timer?: ReturnType<typeof setTimeout>;
  resolve: (value: unknown) => void;
  reject: (error: RpcError) => void;
}

type RpcError = Error & { code?: string; started?: boolean };

interface RpcHelloPayload {
  tabId?: unknown;
  url?: unknown;
  title?: unknown;
  hasBridge?: unknown;
  hasAxtape?: unknown;
  bridgeSource?: unknown;
  toolCount?: unknown;
}

interface RpcEventPayload {
  tabId?: unknown;
  url?: unknown;
  title?: unknown;
  hasBridge?: unknown;
  hasAxtape?: unknown;
  bridgeSource?: unknown;
  toolCount?: unknown;
  event?: {
    t?: unknown;
    type?: unknown;
    name?: unknown;
    toolCount?: unknown;
    stateKeys?: unknown;
  };
}

interface RpcResultPayload {
  requestId?: unknown;
  ok?: unknown;
  result?: unknown;
  error?: {
    code?: unknown;
    message?: unknown;
    details?: unknown;
  };
}

interface McpToolCallResult {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent: Record<string, unknown>;
  isError?: boolean;
}

const MCP_TOOLS = [
  {
    name: 'lithent_list_clients',
    description:
      'List live browser tabs connected to the Lithent Vite dev server MCP bridge, including whether lithent/agent AgentBridge and @lithent/router/axtape causal tracing are active.',
    inputSchema: {
      type: 'object',
      properties: {},
      additionalProperties: false,
    },
  },
  {
    name: 'lithent_list_tools',
    description:
      'List all semantic lithent/agent tools currently registered on the running browser AgentBridge (preserving inputSchema and requiresConfirm metadata).',
    inputSchema: {
      type: 'object',
      properties: {
        clientId: {
          type: 'string',
          description:
            'Optional tab clientId from lithent_list_clients. Defaults to the most recently active tab with an AgentBridge.',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'lithent_get_state',
    description:
      'Read the current lithent/agent AgentBridge.getState() snapshot and recent bridge subscription events (tools-changed / state-changed) from the running browser tab.',
    inputSchema: {
      type: 'object',
      properties: {
        clientId: {
          type: 'string',
          description:
            'Optional tab clientId from lithent_list_clients. Defaults to the most recently active tab with an AgentBridge.',
        },
        includeEvents: {
          type: 'boolean',
          description:
            'Include recent AgentBridge subscription event metadata (default: true).',
        },
      },
      additionalProperties: false,
    },
  },
  {
    name: 'lithent_call_tool',
    description:
      'Invoke a registered lithent/agent semantic tool in the running browser tab. Respects readOnly mode and confirm policies: a call to a requiresConfirm tool ends when the user rejects it or the approved tool finishes, however long that takes. Returns @lithent/router/axtape (#182) causal traces (router transitions, blockers, actionData, agentStateDiff, renews) when attached.',
    inputSchema: {
      type: 'object',
      properties: {
        name: {
          type: 'string',
          description: 'Registered tool name from lithent_list_tools.',
        },
        args: {
          type: 'object',
          description: 'Tool arguments matching its inputSchema.',
        },
        clientId: {
          type: 'string',
          description:
            'Optional tab clientId from lithent_list_clients. Defaults to the most recently active tab with an AgentBridge.',
        },
        timeoutMs: {
          type: 'number',
          description:
            'Optional timeout in ms for tool execution and router settle (100..120000). Does not limit requiresConfirm tools once the page has started them.',
        },
      },
      required: ['name'],
      additionalProperties: false,
    },
  },
  {
    name: 'lithent_get_trace',
    description:
      'Read the latest Lithent causal turn trace and router/renew snapshot from @lithent/router/axtape (#182) in the running browser tab.',
    inputSchema: {
      type: 'object',
      properties: {
        clientId: {
          type: 'string',
          description:
            'Optional tab clientId from lithent_list_clients. Defaults to the most recently active tab with an AgentBridge.',
        },
      },
      additionalProperties: false,
    },
  },
] as const;

/** Listed when the app has a `@lithent/router` that can answer (docs/ax-dx DC-5). */
const ROUTES_TOOL = {
  name: 'lithent_get_routes',
  description:
    'Find the source files behind a screen, or the screens that use a source file, without searching the project. For an address (such as the url from lithent_list_clients) it gives the files from the layout to the page, with the loader, action and agent tools each one has, the agent tools of the components it uses, its +types file and its tests. For a file it gives every screen that uses it, to know what to check after a change. Without a target it gives every route of the app. Reads the files on disk: needs no browser tab.',
  inputSchema: {
    type: 'object',
    properties: {
      target: {
        type: 'string',
        description:
          'An address ("/tasks/42" or a whole URL) or a file ("src/data/tasks.ts", from the project root). Leave it out for the whole app.',
      },
    },
    additionalProperties: false,
  },
} as const;

/** Answers `lithent_get_routes`. */
type GetRoutes = (target?: string) => Promise<Record<string, unknown>>;

/**
 * Listed when the app has a Design System (`tokens.css` / `ui/`) or the
 * `lithentScopedCssPlugin` active (`RQ-9`, `#226`).
 */
const DESIGN_SYSTEM_TOOL = {
  name: 'lithent_get_design_system',
  description:
    'Read the compact Design System Manifest (tokens.css variables and Layer 2 ui/ component prop/variant metadata), dev-only data-l-<hash> scoped CSS reverse map (for attributing DOM audit hits back to *.scoped.css files), and current ax-dx static CSS guardrail diagnostics. Reads project files and Vite dev state: needs no browser tab.',
  inputSchema: {
    type: 'object',
    properties: {
      scopeAttr: {
        type: 'string',
        description:
          'Optional data-l-<hash> attribute to resolve directly to its source *.scoped.css file and importing component files.',
      },
    },
    additionalProperties: false,
  },
} as const;

/** Answers `lithent_get_design_system`. */
type GetDesignSystem = (scopeAttr?: string) => Promise<Record<string, unknown>>;

let fallbackIdCounter = 0;

const createUniqueId = (prefix: string): string => {
  const cryptoObj = globalThis.crypto as
    | { randomUUID?: () => string }
    | undefined;
  if (typeof cryptoObj?.randomUUID === 'function') {
    return `${prefix}_${cryptoObj.randomUUID()}`;
  }
  fallbackIdCounter += 1;
  return `${prefix}_${Date.now().toString(36)}_${fallbackIdCounter.toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
};

const normalizeEndpointPath = (rawPath?: string): string => {
  const trimmed = (rawPath ?? DEFAULT_AGENT_MCP_PATH).trim();
  if (!trimmed || trimmed === '/') return DEFAULT_AGENT_MCP_PATH;
  const withSlash = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  return withSlash.replace(/\/+$/, '') || DEFAULT_AGENT_MCP_PATH;
};

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const normalizeBridgeSource = (
  value: unknown
): AgentMcpClientInfo['bridgeSource'] => {
  if (value === 'axtape' || value === 'registered' || value === 'global') {
    return value;
  }
  return 'none';
};

const clampTimeout = (value: unknown, fallback: number): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) {
    return Math.min(
      MAX_CALL_TIMEOUT_MS,
      Math.max(MIN_CALL_TIMEOUT_MS, Math.floor(fallback))
    );
  }
  return Math.min(
    MAX_CALL_TIMEOUT_MS,
    Math.max(MIN_CALL_TIMEOUT_MS, Math.floor(value))
  );
};

const readHeaderValues = (
  headers: Record<string, string | string[] | undefined>,
  name: string
): string[] => {
  const target = name.toLowerCase();
  const values: string[] = [];
  for (const [key, raw] of Object.entries(headers)) {
    if (key.toLowerCase() !== target || raw === undefined) continue;
    if (Array.isArray(raw)) {
      values.push(...raw);
    } else {
      values.push(raw);
    }
  }
  return values;
};

const readSingleHeader = (
  headers: Record<string, string | string[] | undefined>,
  name: string
): { ok: true; value: string | undefined } | { ok: false } => {
  const values = readHeaderValues(headers, name);
  if (values.length === 0) return { ok: true, value: undefined };
  const first = values[0];
  for (let i = 1; i < values.length; i += 1) {
    if (values[i].trim().toLowerCase() !== first.trim().toLowerCase()) {
      return { ok: false };
    }
  }
  return { ok: true, value: first };
};

const firstHeader = (
  headers: Record<string, string | string[] | undefined>,
  name: string
): string | undefined => readHeaderValues(headers, name)[0];

export const isLoopbackAddress = (address?: string): boolean => {
  if (!address) return false;
  const normalized = address.trim().toLowerCase();
  return (
    normalized === '127.0.0.1' ||
    normalized === '::1' ||
    normalized === '::ffff:127.0.0.1'
  );
};

const isLoopbackHostname = (hostname: string): boolean => {
  const lower = hostname.trim().toLowerCase();
  return (
    lower === 'localhost' ||
    lower === '127.0.0.1' ||
    lower === '[::1]' ||
    lower === '::1'
  );
};

export const isAllowedOriginHeader = (origin?: string): boolean => {
  if (origin === undefined) return true;
  const trimmed = origin.trim();
  if (!trimmed) return false;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return false;
    }
    if (
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== ''
    ) {
      return false;
    }
    return isLoopbackHostname(parsed.hostname);
  } catch {
    return false;
  }
};

export const isAllowedHostHeader = (host?: string): boolean => {
  if (host === undefined) return true;
  const trimmed = host.trim();
  if (!trimmed || /[\s/@\\?#]/.test(trimmed)) return false;
  try {
    const parsed = new URL(`http://${trimmed}`);
    if (
      parsed.username !== '' ||
      parsed.password !== '' ||
      parsed.pathname !== '/' ||
      parsed.search !== '' ||
      parsed.hash !== ''
    ) {
      return false;
    }
    return isLoopbackHostname(parsed.hostname);
  } catch {
    return false;
  }
};

const sanitizeForJson = (
  value: unknown,
  ancestors: WeakSet<object> = new WeakSet(),
  depth = 0
): unknown => {
  if (value === null || value === undefined) return value;
  const t = typeof value;
  if (t === 'string' || t === 'number' || t === 'boolean') return value;
  if (t === 'bigint') return value.toString();
  if (t === 'function') return '[Function]';
  if (t === 'symbol') return String(value);
  if (depth >= 20) return '[MaxDepth]';
  if (value instanceof Error) {
    return { name: value.name, message: value.message };
  }
  if (value instanceof Date) {
    return Number.isFinite(value.getTime())
      ? value.toISOString()
      : 'Invalid Date';
  }
  if (typeof value === 'object') {
    if (ancestors.has(value)) return '[Circular]';
    ancestors.add(value);
    try {
      if (Array.isArray(value)) {
        return value.map(item => sanitizeForJson(item, ancestors, depth + 1));
      }
      const out: Record<string, unknown> = {};
      for (const key of Object.keys(value as Record<string, unknown>)) {
        let propValue: unknown;
        try {
          propValue = (value as Record<string, unknown>)[key];
        } catch {
          propValue = '[Unreadable]';
        }
        const sanitized = sanitizeForJson(propValue, ancestors, depth + 1);
        if (sanitized !== undefined) {
          out[key] = sanitized;
        }
      }
      return out;
    } finally {
      ancestors.delete(value);
    }
  }
  return String(value);
};

const safeJsonStringify = (
  value: unknown,
  space: number | undefined = 2
): string => JSON.stringify(sanitizeForJson(value), null, space);

const makeToolResponse = (
  payload: Record<string, unknown>,
  isError = false
): McpToolCallResult => ({
  content: [{ type: 'text', text: safeJsonStringify(payload) }],
  structuredContent: payload,
  ...(isError ? { isError: true } : {}),
});

const makeError = (code: string, message: string): Error & { code: string } => {
  const err = new Error(message) as Error & { code: string };
  err.code = code;
  return err;
};

const toPublicClientInfo = (
  record: InternalClientRecord
): AgentMcpClientInfo => ({
  clientId: record.clientId,
  tabId: record.tabId,
  url: record.url,
  title: record.title,
  hasBridge: record.hasBridge,
  hasAxtape: record.hasAxtape,
  bridgeSource: record.bridgeSource,
  toolCount: record.toolCount,
  readOnly: record.readOnly,
  connectedAt: record.connectedAt,
  lastSeenAt: record.lastSeenAt,
});

const readRequestBody = (
  req: AgentMcpHttpRequestLike,
  maxBytes: number
): Promise<
  { ok: true; text: string } | { ok: false; status: number; message: string }
> => {
  const encoder = new TextEncoder();
  if (req.readableEnded && req.body !== undefined) {
    const text =
      typeof req.body === 'string'
        ? req.body
        : req.body instanceof Uint8Array
          ? new TextDecoder().decode(req.body)
          : safeJsonStringify(req.body, undefined);
    if (encoder.encode(text).byteLength > maxBytes) {
      return Promise.resolve({
        ok: false,
        status: 413,
        message: `Request body exceeds limit of ${maxBytes} bytes`,
      });
    }
    return Promise.resolve({ ok: true, text });
  }

  return new Promise(resolve => {
    let total = 0;
    let settled = false;
    const chunks: Uint8Array[] = [];
    const decoder = new TextDecoder();

    const cleanup = () => {
      req.off?.('data', onData);
      req.off?.('end', onEnd);
      req.off?.('error', onError);
      req.off?.('close', onClose);
      req.off?.('aborted', onClose);
      req.removeListener?.('data', onData);
      req.removeListener?.('end', onEnd);
      req.removeListener?.('error', onError);
      req.removeListener?.('close', onClose);
      req.removeListener?.('aborted', onClose);
    };

    const finish = (
      outcome:
        | { ok: true; text: string }
        | { ok: false; status: number; message: string }
    ) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(outcome);
    };

    const onData = (chunk: unknown) => {
      if (settled) return;
      const bytes =
        typeof chunk === 'string'
          ? encoder.encode(chunk)
          : chunk instanceof Uint8Array
            ? chunk
            : encoder.encode(String(chunk));
      total += bytes.byteLength;
      if (total > maxBytes) {
        finish({
          ok: false,
          status: 413,
          message: `Request body exceeds limit of ${maxBytes} bytes`,
        });
        return;
      }
      chunks.push(bytes);
    };

    const onEnd = () => {
      if (settled) return;
      if (chunks.length === 0) {
        finish({ ok: true, text: '' });
        return;
      }
      const combined = new Uint8Array(total);
      let offset = 0;
      for (const chunk of chunks) {
        combined.set(chunk, offset);
        offset += chunk.byteLength;
      }
      finish({ ok: true, text: decoder.decode(combined) });
    };

    const onError = (err: unknown) => {
      finish({
        ok: false,
        status: 400,
        message:
          err instanceof Error ? err.message : 'Failed to read request body',
      });
    };

    const onClose = () => {
      finish({
        ok: false,
        status: 400,
        message: 'Client connection closed before request body completed',
      });
    };

    req.on('data', onData);
    req.on('end', onEnd);
    req.on('error', onError);
    req.on('close', onClose);
    req.on('aborted', onClose);
  });
};

const startJson = (res: AgentMcpHttpResponseLike, status: number): void => {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  // `no-transform` keeps a compression middleware from buffering the
  // keep-alive bytes.
  res.setHeader('Cache-Control', 'no-store, no-transform');
};

const writeJson = (
  res: AgentMcpHttpResponseLike,
  status: number,
  body: unknown
): void => {
  startJson(res, status);
  res.end(safeJsonStringify(body));
};

/**
 * Keep a response open while a call waits for the user's approval, with line
 * breaks that JSON parsers skip. `stop()` tells whether the headers are out.
 */
const keepJsonAlive = (res: AgentMcpHttpResponseLike): (() => boolean) => {
  let started = false;
  const timer = setInterval(() => {
    if (!started) {
      started = true;
      startJson(res, 200);
    }
    res.write?.('\n');
  }, KEEP_ALIVE_INTERVAL_MS);
  (timer as { unref?: () => void }).unref?.();
  const stop = () => {
    clearInterval(timer);
    return started;
  };
  res.once?.('close', stop);
  return stop;
};

export const generateAgentMcpClientCode = (options: {
  readOnly: boolean;
  bridgeGlobal: string;
}): string => {
  const configJson = JSON.stringify({
    readOnly: options.readOnly,
    bridgeGlobal: options.bridgeGlobal,
  });

  return `const __LITHENT_MCP_CONFIG__ = ${configJson};
const __hot__ = import.meta.hot;

if (typeof window !== 'undefined' && __hot__) {
  (function initLithentAgentMcpClient(hot, config) {
    const TAB_STORAGE_KEY = '__lithent_agent_mcp_tab_id__';
    const EVENTS = ${JSON.stringify(AGENT_MCP_WS_EVENTS)};

    const prevHandle = window.__LITHENT_AGENT_MCP__;
    if (prevHandle && typeof prevHandle._cleanup === 'function') {
      try {
        prevHandle._cleanup();
      } catch {}
    }

    let explicitBridge = prevHandle && prevHandle._explicitBridge ? prevHandle._explicitBridge : null;

    const createTabId = () => {
      try {
        const existing = window.sessionStorage && window.sessionStorage.getItem(TAB_STORAGE_KEY);
        if (existing) return existing;
      } catch {}
      const generated =
        typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
          ? 'tab_' + crypto.randomUUID()
          : 'tab_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 10);
      try {
        if (window.sessionStorage) {
          window.sessionStorage.setItem(TAB_STORAGE_KEY, generated);
        }
      } catch {}
      return generated;
    };

    const tabId = createTabId();
    let subscribedBridge = null;
    let unsubscribeBridge = null;
    let disposed = false;

    const isAgentBridge = candidate =>
      !!candidate &&
      typeof candidate === 'object' &&
      typeof candidate.listTools === 'function' &&
      typeof candidate.getState === 'function' &&
      typeof candidate.callTool === 'function';

    const getAxtape = () => {
      const ax = window.__LITHENT_AXTAPE__;
      return ax && ax.active === true ? ax : null;
    };

    const resolveBridge = () => {
      const axtape = getAxtape();
      if (axtape && isAgentBridge(axtape.bridge)) {
        return { bridge: axtape.bridge, source: 'axtape', axtape };
      }
      if (isAgentBridge(explicitBridge)) {
        return { bridge: explicitBridge, source: 'registered', axtape };
      }
      const globalCandidate = config.bridgeGlobal ? window[config.bridgeGlobal] : null;
      if (isAgentBridge(globalCandidate)) {
        return { bridge: globalCandidate, source: 'global', axtape };
      }
      return { bridge: null, source: 'none', axtape };
    };

    const safeClone = (value, ancestors = new WeakSet(), depth = 0) => {
      if (value === null || value === undefined) return value;
      const t = typeof value;
      if (t === 'string' || t === 'number' || t === 'boolean') return value;
      if (t === 'bigint') return value.toString();
      if (t === 'function') return '[Function]';
      if (t === 'symbol') return String(value);
      if (depth >= 12) return '[MaxDepth]';
      if (value instanceof Error) {
        return { name: value.name, message: value.message };
      }
      if (value instanceof Date) {
        return Number.isFinite(value.getTime()) ? value.toISOString() : 'Invalid Date';
      }
      if (typeof value === 'object') {
        if (ancestors.has(value)) return '[Circular]';
        ancestors.add(value);
        try {
          if (Array.isArray(value)) {
            return value.map(item => safeClone(item, ancestors, depth + 1));
          }
          const out = {};
          for (const key of Object.keys(value)) {
            let propVal;
            try {
              propVal = value[key];
            } catch {
              propVal = '[Unreadable]';
            }
            out[key] = safeClone(propVal, ancestors, depth + 1);
          }
          return out;
        } finally {
          ancestors.delete(value);
        }
      }
      return String(value);
    };

    const safeJsonEqual = (a, b) => {
      try {
        return JSON.stringify(safeClone(a)) === JSON.stringify(safeClone(b));
      } catch {
        return Object.is(a, b);
      }
    };

    const computeStateDiff = (before, after) => {
      const b = before && typeof before === 'object' ? before : {};
      const a = after && typeof after === 'object' ? after : {};
      const added = [];
      const removed = [];
      const changed = {};
      const keys = new Set([...Object.keys(b), ...Object.keys(a)]);
      for (const key of keys) {
        const inB = Object.prototype.hasOwnProperty.call(b, key);
        const inA = Object.prototype.hasOwnProperty.call(a, key);
        if (!inB && inA) {
          added.push(key);
        } else if (inB && !inA) {
          removed.push(key);
        } else if (!safeJsonEqual(b[key], a[key])) {
          changed[key] = { before: safeClone(b[key]), after: safeClone(a[key]) };
        }
      }
      return { added, removed, changed };
    };

    // The server may have given up on a call before it got here (a blocked or
    // paused page). A tool starts only if the server still waits for it.
    const startReplies = new Map();

    const mayStart = (requestId, awaitsApproval) =>
      new Promise(resolve => {
        startReplies.set(requestId, resolve);
        hot.send(EVENTS.START, { requestId, awaitsApproval });
      });

    const onStartReply = payload => {
      const reply = payload && startReplies.get(payload.requestId);
      if (!reply) return;
      startReplies.delete(payload.requestId);
      reply(payload.ok === true);
    };

    const refuseStarts = () => {
      for (const reply of startReplies.values()) reply(false);
      startReplies.clear();
    };

    const requiresConfirm = (bridge, name) => {
      try {
        return bridge.listTools().some(t => t.name === name && t.requiresConfirm === true);
      } catch {
        return false;
      }
    };

    const getClientSummary = () => {
      const { bridge, source, axtape } = resolveBridge();
      let toolCount = 0;
      if (bridge) {
        try {
          const tools = bridge.listTools();
          toolCount = Array.isArray(tools) ? tools.length : 0;
        } catch {}
      }
      return {
        tabId,
        url: typeof window.location !== 'undefined' ? window.location.href : '',
        title: typeof document !== 'undefined' ? document.title || '' : '',
        hasBridge: !!bridge,
        hasAxtape: !!axtape,
        bridgeSource: source,
        toolCount,
      };
    };

    let lastSentSummaryKey = '';

    const sendHello = (force = false) => {
      if (disposed) return false;
      const summary = getClientSummary();
      const summaryKey = JSON.stringify(summary);
      if (!force && summaryKey === lastSentSummaryKey) {
        return false;
      }
      lastSentSummaryKey = summaryKey;
      try {
        hot.send(EVENTS.HELLO, summary);
        return true;
      } catch {
        return false;
      }
    };

    const ensureBridgeSubscribed = () => {
      const { bridge } = resolveBridge();
      if (bridge === subscribedBridge) return false;
      if (unsubscribeBridge) {
        try {
          unsubscribeBridge();
        } catch {}
        unsubscribeBridge = null;
      }
      subscribedBridge = bridge;
      if (bridge && typeof bridge.subscribe === 'function') {
        try {
          unsubscribeBridge = bridge.subscribe(event => {
            if (disposed) return;
            const summary = getClientSummary();
            lastSentSummaryKey = JSON.stringify(summary);
            const eventRecord =
              event && event.type === 'tools-changed'
                ? {
                    t: Date.now(),
                    type: 'tools-changed',
                    toolCount: Array.isArray(event.tools) ? event.tools.length : summary.toolCount,
                  }
                : {
                    t: Date.now(),
                    type: 'state-changed',
                    name: event && typeof event.name === 'string' ? event.name : undefined,
                    stateKeys:
                      event && event.state && typeof event.state === 'object'
                        ? Object.keys(event.state)
                        : [],
                  };
            try {
              hot.send(EVENTS.EVENT, {
                ...summary,
                event: eventRecord,
              });
            } catch {}
          });
        } catch {}
      }
      return true;
    };

    const handleRpc = async payload => {
      if (disposed || !payload || typeof payload !== 'object') return;
      const requestId = payload.requestId;
      const method = payload.method;
      const params = payload.params && typeof payload.params === 'object' ? payload.params : {};
      if (typeof requestId !== 'string') return;

      if (ensureBridgeSubscribed()) {
        sendHello(false);
      }
      const { bridge, source, axtape } = resolveBridge();
      const url = typeof window.location !== 'undefined' ? window.location.href : '';

      const replyOk = result => {
        if (disposed) return;
        hot.send(EVENTS.RESULT, {
          requestId,
          ok: true,
          result: safeClone(result),
        });
      };

      const replyErr = (code, message, details) => {
        if (disposed) return;
        hot.send(EVENTS.RESULT, {
          requestId,
          ok: false,
          error: safeClone({ code, message, ...(details !== undefined ? { details } : {}) }),
        });
      };

      try {
        if (method === 'list_tools') {
          if (!bridge) {
            replyErr(
              'NO_BRIDGE',
              'No Lithent AgentBridge found in this tab. Expose window.' +
                config.bridgeGlobal +
                ', connect @lithent/router/axtape, or call window.__LITHENT_AGENT_MCP__.registerBridge(bridge).'
            );
            return;
          }
          replyOk({
            url,
            bridgeSource: source,
            hasAxtape: !!axtape,
            readOnly: !!config.readOnly,
            tools: bridge.listTools(),
          });
          return;
        }

        if (method === 'get_state') {
          if (!bridge) {
            replyErr(
              'NO_BRIDGE',
              'No Lithent AgentBridge found in this tab. Expose window.' +
                config.bridgeGlobal +
                ', connect @lithent/router/axtape, or call window.__LITHENT_AGENT_MCP__.registerBridge(bridge).'
            );
            return;
          }
          replyOk({
            url,
            bridgeSource: source,
            hasAxtape: !!axtape,
            state: bridge.getState(),
          });
          return;
        }

        if (method === 'call_tool') {
          const toolName = params.name;
          const toolArgs = params.args;
          const timeoutMs = params.timeoutMs;
          const readOnly = Boolean(config.readOnly || params.readOnly);

          if (readOnly) {
            replyOk({
              url,
              bridgeSource: source,
              hasAxtape: !!axtape,
              traceSource: source === 'axtape' ? 'axtape' : 'bridge',
              result: {
                ok: false,
                error: {
                  code: 'REJECTED',
                  message: 'lithent_call_tool is disabled because agentMcp readOnly mode is enabled',
                },
              },
              trace: null,
            });
            return;
          }

          if (!bridge) {
            replyErr(
              'NO_BRIDGE',
              'No Lithent AgentBridge found in this tab. Expose window.' +
                config.bridgeGlobal +
                ', connect @lithent/router/axtape, or call window.__LITHENT_AGENT_MCP__.registerBridge(bridge).'
            );
            return;
          }

          if (!(await mayStart(requestId, requiresConfirm(bridge, toolName)))) {
            return;
          }

          if (
            source === 'axtape' &&
            axtape &&
            typeof axtape.callSemanticAction === 'function'
          ) {
            const callOpts = { timeoutMs };
            const { result, trace } = await axtape.callSemanticAction(
              toolName,
              toolArgs,
              callOpts
            );
            replyOk({
              url: typeof window.location !== 'undefined' ? window.location.href : url,
              bridgeSource: source,
              hasAxtape: true,
              traceSource: 'axtape',
              result,
              trace,
            });
            return;
          }

          let beforeState = {};
          try {
            beforeState = safeClone(bridge.getState());
          } catch {}
          const startedAt = Date.now();
          const result = await bridge.callTool(toolName, toolArgs);
          let afterState = {};
          try {
            afterState = safeClone(bridge.getState());
          } catch {}
          const agentStateDiff = computeStateDiff(beforeState, afterState);

          replyOk({
            url: typeof window.location !== 'undefined' ? window.location.href : url,
            bridgeSource: source,
            hasAxtape: !!axtape,
            traceSource: 'bridge',
            result,
            trace: {
              tool: result && result.ok
                ? { name: toolName, ok: true, value: result.value }
                : { name: toolName, ok: false, error: result && result.error },
              durationMs: Math.max(0, Date.now() - startedAt),
              settled: true,
              agentStateDiff,
              renews: [],
            },
          });
          return;
        }

        if (method === 'get_trace') {
          if (axtape) {
            const latestTrace =
              typeof axtape.getLatestTrace === 'function' ? axtape.getLatestTrace() : null;
            const snapshot =
              axtape.adapter && typeof axtape.adapter.captureTurnTrace === 'function'
                ? axtape.adapter.captureTurnTrace()
                : null;
            replyOk({
              url,
              hasAxtape: true,
              latestTrace,
              snapshot,
            });
            return;
          }
          replyOk({
            url,
            hasAxtape: false,
            latestTrace: null,
            snapshot: null,
            hint: 'Connect @lithent/router/axtape (<LithentAxtape /> or connectLithentAxtape) for full router & renew causal traces.',
          });
          return;
        }

        replyErr('UNKNOWN_METHOD', 'Unsupported RPC method: ' + String(method));
      } catch (err) {
        replyErr(
          'CLIENT_ERROR',
          err instanceof Error ? err.message : String(err)
        );
      }
    };

    // Vite handles one message at a time and waits for the promise a listener
    // returns. A call can wait for the user, so do not return its promise:
    // it would hold back every later call and HMR update.
    const onRpc = payload => {
      handleRpc(payload).catch(() => {});
    };

    const onWsConnect = () => {
      refuseStarts();
      ensureBridgeSubscribed();
      sendHello(true);
    };

    const onPageHide = () => {
      if (disposed) return;
      lastSentSummaryKey = '';
      try {
        hot.send(EVENTS.BYE, { tabId });
      } catch {}
    };

    const onPageShow = event => {
      if (disposed) return;
      if (event && event.persisted) {
        ensureBridgeSubscribed();
        sendHello(true);
      }
    };

    const pollTimer =
      typeof window.setInterval === 'function'
        ? window.setInterval(() => {
            if (disposed) return;
            ensureBridgeSubscribed();
            sendHello(false);
          }, 1500)
        : null;

    const cleanup = () => {
      if (disposed) return;
      disposed = true;
      refuseStarts();
      if (pollTimer !== null && typeof window.clearInterval === 'function') {
        window.clearInterval(pollTimer);
      }
      if (unsubscribeBridge) {
        try {
          unsubscribeBridge();
        } catch {}
        unsubscribeBridge = null;
      }
      subscribedBridge = null;
      if (typeof window.removeEventListener === 'function') {
        window.removeEventListener('pagehide', onPageHide);
        window.removeEventListener('pageshow', onPageShow);
      }
      if (typeof hot.off === 'function') {
        hot.off(EVENTS.RPC, onRpc);
        hot.off(EVENTS.START_REPLY, onStartReply);
        hot.off('vite:ws:connect', onWsConnect);
      }
      try {
        hot.send(EVENTS.BYE, { tabId });
      } catch {}
    };

    window.__LITHENT_AGENT_MCP__ = {
      tabId,
      readOnly: !!config.readOnly,
      _explicitBridge: explicitBridge,
      registerBridge(bridge) {
        explicitBridge = bridge;
        window.__LITHENT_AGENT_MCP__._explicitBridge = bridge;
        ensureBridgeSubscribed();
        sendHello(false);
        return () => {
          if (explicitBridge === bridge) {
            explicitBridge = null;
            if (window.__LITHENT_AGENT_MCP__) {
              window.__LITHENT_AGENT_MCP__._explicitBridge = null;
            }
            ensureBridgeSubscribed();
            sendHello(false);
          }
        };
      },
      _cleanup: cleanup,
    };

    hot.on(EVENTS.RPC, onRpc);
    hot.on(EVENTS.START_REPLY, onStartReply);
    hot.on('vite:ws:connect', onWsConnect);
    if (typeof window.addEventListener === 'function') {
      window.addEventListener('pagehide', onPageHide);
      window.addEventListener('pageshow', onPageShow);
    }
    if (typeof hot.dispose === 'function') {
      hot.dispose(cleanup);
    }

    ensureBridgeSubscribed();
    sendHello(true);
  })(__hot__, __LITHENT_MCP_CONFIG__);
}
`;
};

export const createAgentMcpHub = (
  options: LithentAgentMcpOptions = {},
  /** Finds what answers `lithent_get_routes`; asked once, at the first need. */
  findRoutes: () => Promise<GetRoutes | undefined> = async () => undefined,
  /** Finds what answers `lithent_get_design_system`; asked once, at the first need. */
  findDesignSystem: () => Promise<GetDesignSystem | undefined> = async () =>
    undefined
): AgentMcpHub => {
  const opts = options ?? {};
  const endpointPath = normalizeEndpointPath(opts.path);
  const readOnly = Boolean(opts.readOnly);
  const bridgeGlobal = opts.bridgeGlobal ?? DEFAULT_AGENT_MCP_BRIDGE_GLOBAL;
  const defaultCallTimeoutMs = clampTimeout(
    opts.callTimeoutMs,
    DEFAULT_AGENT_MCP_CALL_TIMEOUT_MS
  );
  const allowNonLocalhost = Boolean(opts.allowNonLocalhost);
  const maxBodyBytes =
    typeof opts.maxBodyBytes === 'number' && opts.maxBodyBytes > 0
      ? Math.floor(opts.maxBodyBytes)
      : DEFAULT_AGENT_MCP_MAX_BODY_BYTES;

  const clients = new Map<string, InternalClientRecord>();
  const pendingRpcs = new Map<string, PendingRpc>();
  const wsCleanups: Array<() => void> = [];
  const openResponses = new Set<Promise<void>>();

  const rejectPendingForSocket = (
    clientId: string,
    wsClient: AgentMcpWsClientLike,
    code: string,
    message: string
  ): void => {
    for (const [requestId, pending] of pendingRpcs.entries()) {
      if (pending.clientId === clientId && pending.wsClient === wsClient) {
        clearTimeout(pending.timer);
        pendingRpcs.delete(requestId);
        pending.reject(makeError(code, message));
      }
    }
  };

  const detachCloseListener = (record: InternalClientRecord): void => {
    if (!record.closeListener || !record.wsClient.socket) return;
    record.wsClient.socket.off?.('close', record.closeListener);
    record.wsClient.socket.removeListener?.('close', record.closeListener);
    record.closeListener = undefined;
  };

  const removeClientIfSameSocket = (
    clientId: string,
    wsClient: AgentMcpWsClientLike,
    reasonCode: string,
    reasonMessage: string
  ): void => {
    const existing = clients.get(clientId);
    if (!existing || existing.wsClient !== wsClient) return;
    detachCloseListener(existing);
    clients.delete(clientId);
    rejectPendingForSocket(clientId, wsClient, reasonCode, reasonMessage);
  };

  const upsertClient = (
    payload: RpcHelloPayload | RpcEventPayload,
    wsClient: AgentMcpWsClientLike
  ): InternalClientRecord | null => {
    const tabId =
      typeof payload.tabId === 'string' && payload.tabId.trim()
        ? payload.tabId.trim()
        : null;
    if (!tabId) return null;

    const now = Date.now();
    const existing = clients.get(tabId);
    const sameSocket = existing && existing.wsClient === wsClient;

    if (existing && !sameSocket) {
      detachCloseListener(existing);
      rejectPendingForSocket(
        tabId,
        existing.wsClient,
        'CLIENT_RECONNECTED',
        `Browser tab ${tabId} reconnected; pending RPC cancelled`
      );
    }

    const record: InternalClientRecord = {
      clientId: tabId,
      tabId,
      url:
        typeof payload.url === 'string' ? payload.url : (existing?.url ?? ''),
      title:
        typeof payload.title === 'string'
          ? payload.title
          : (existing?.title ?? ''),
      hasBridge:
        typeof payload.hasBridge === 'boolean'
          ? payload.hasBridge
          : (existing?.hasBridge ?? false),
      hasAxtape:
        typeof payload.hasAxtape === 'boolean'
          ? payload.hasAxtape
          : (existing?.hasAxtape ?? false),
      bridgeSource:
        payload.bridgeSource !== undefined
          ? normalizeBridgeSource(payload.bridgeSource)
          : (existing?.bridgeSource ?? 'none'),
      toolCount:
        typeof payload.toolCount === 'number' &&
        Number.isFinite(payload.toolCount)
          ? Math.max(0, Math.floor(payload.toolCount))
          : (existing?.toolCount ?? 0),
      readOnly,
      connectedAt: existing?.connectedAt ?? now,
      lastSeenAt: now,
      wsClient,
      events: existing?.events ?? [],
      closeListener: sameSocket ? existing.closeListener : undefined,
    };

    if (
      !sameSocket &&
      wsClient.socket &&
      typeof wsClient.socket.once === 'function'
    ) {
      const onClose = () => {
        removeClientIfSameSocket(
          tabId,
          wsClient,
          'CLIENT_DISCONNECTED',
          `Browser tab ${tabId} disconnected`
        );
      };
      record.closeListener = onClose;
      wsClient.socket.once('close', onClose);
    }

    clients.set(tabId, record);
    return record;
  };

  const selectDefaultClientId = (): string | null => {
    const all = Array.from(clients.values());
    if (all.length === 0) return null;
    const withBridge = all.filter(c => c.hasBridge);
    const pool = withBridge.length > 0 ? withBridge : all;
    pool.sort(
      (a, b) => b.lastSeenAt - a.lastSeenAt || b.connectedAt - a.connectedAt
    );
    return pool[0].clientId;
  };

  const resolveTargetClient = (
    requestedClientId?: string
  ):
    | { ok: true; client: InternalClientRecord }
    | { ok: false; code: string; message: string } => {
    if (requestedClientId !== undefined) {
      const found = clients.get(requestedClientId);
      if (!found) {
        const available = Array.from(clients.keys());
        return {
          ok: false,
          code: 'CLIENT_NOT_FOUND',
          message:
            available.length > 0
              ? `Client "${requestedClientId}" is not connected. Connected clients: ${available.join(', ')}`
              : `Client "${requestedClientId}" is not connected. No browser tabs are currently connected.`,
        };
      }
      return { ok: true, client: found };
    }

    const defaultId = selectDefaultClientId();
    if (!defaultId) {
      return {
        ok: false,
        code: 'NO_CLIENT',
        message:
          'No Lithent dev browser tab is connected. Open the app in a browser so the Vite dev client connects.',
      };
    }
    const found = clients.get(defaultId);
    if (!found) {
      return {
        ok: false,
        code: 'NO_CLIENT',
        message: 'No Lithent dev browser tab is connected.',
      };
    }
    return { ok: true, client: found };
  };

  const sendBrowserRpc = (
    client: InternalClientRecord,
    method: string,
    params: Record<string, unknown>,
    timeoutMs: number
  ): Promise<unknown> =>
    new Promise((resolve, reject) => {
      const requestId = createUniqueId('rpc');
      const timer = setTimeout(() => {
        pendingRpcs.delete(requestId);
        pending.reject(
          makeError(
            'TIMEOUT',
            `Browser RPC "${method}" to client "${client.clientId}" timed out after ${timeoutMs}ms`
          )
        );
      }, timeoutMs);
      if (typeof timer === 'object' && timer !== null && 'unref' in timer) {
        (timer as { unref?: () => void }).unref?.();
      }

      const pending: PendingRpc = {
        requestId,
        method,
        clientId: client.clientId,
        wsClient: client.wsClient,
        started: false,
        timer,
        resolve,
        reject: error =>
          reject(Object.assign(error, { started: pending.started })),
      };
      pendingRpcs.set(requestId, pending);

      try {
        client.wsClient.send(AGENT_MCP_WS_EVENTS.RPC, {
          requestId,
          method,
          params,
        });
      } catch (err) {
        clearTimeout(timer);
        pendingRpcs.delete(requestId);
        pending.reject(
          makeError(
            'SEND_FAILED',
            err instanceof Error ? err.message : 'Failed to send browser RPC'
          )
        );
      }
    });

  const attachWs = (ws: AgentMcpWsChannelLike): (() => void) => {
    const onHello = (data: unknown, wsClient: AgentMcpWsClientLike) => {
      if (!isPlainObject(data)) return;
      upsertClient(data as RpcHelloPayload, wsClient);
    };

    const onEvent = (data: unknown, wsClient: AgentMcpWsClientLike) => {
      if (!isPlainObject(data)) return;
      const payload = data as RpcEventPayload;
      const record = upsertClient(payload, wsClient);
      if (!record || !isPlainObject(payload.event)) return;
      const ev = payload.event;
      if (ev.type !== 'tools-changed' && ev.type !== 'state-changed') return;
      record.events.push({
        t: typeof ev.t === 'number' ? ev.t : Date.now(),
        type: ev.type,
        ...(typeof ev.name === 'string' ? { name: ev.name } : {}),
        ...(typeof ev.toolCount === 'number'
          ? { toolCount: ev.toolCount }
          : {}),
        ...(Array.isArray(ev.stateKeys)
          ? {
              stateKeys: ev.stateKeys.filter(
                (k): k is string => typeof k === 'string'
              ),
            }
          : {}),
      });
      if (record.events.length > MAX_CLIENT_EVENTS) {
        record.events.splice(0, record.events.length - MAX_CLIENT_EVENTS);
      }
    };

    const onBye = (data: unknown, wsClient: AgentMcpWsClientLike) => {
      if (!isPlainObject(data) || typeof data.tabId !== 'string') return;
      removeClientIfSameSocket(
        data.tabId,
        wsClient,
        'CLIENT_DISCONNECTED',
        `Browser tab ${data.tabId} closed`
      );
    };

    const onStart = (data: unknown, wsClient: AgentMcpWsClientLike) => {
      if (!isPlainObject(data) || typeof data.requestId !== 'string') return;
      const pending = pendingRpcs.get(data.requestId);
      const ok =
        pending?.wsClient === wsClient && pending.method === 'call_tool';
      if (ok) {
        pending.started = true;
        // A person decides when this call ends.
        if (data.awaitsApproval === true) {
          clearTimeout(pending.timer);
          pending.timer = undefined;
        }
      }
      wsClient.send(AGENT_MCP_WS_EVENTS.START_REPLY, {
        requestId: data.requestId,
        ok,
      });
    };

    const onResult = (data: unknown, wsClient: AgentMcpWsClientLike) => {
      if (!isPlainObject(data)) return;
      const payload = data as RpcResultPayload;
      if (typeof payload.requestId !== 'string') return;
      const pending = pendingRpcs.get(payload.requestId);
      if (!pending || pending.wsClient !== wsClient) return;

      clearTimeout(pending.timer);
      pendingRpcs.delete(payload.requestId);
      const record = clients.get(pending.clientId);
      if (record && record.wsClient === wsClient) {
        record.lastSeenAt = Date.now();
      }

      if (payload.ok) {
        pending.resolve(payload.result);
      } else {
        const errCode =
          typeof payload.error?.code === 'string'
            ? payload.error.code
            : 'BROWSER_ERROR';
        const errMsg =
          typeof payload.error?.message === 'string'
            ? payload.error.message
            : 'Browser RPC failed';
        pending.reject(makeError(errCode, errMsg));
      }
    };

    ws.on(AGENT_MCP_WS_EVENTS.HELLO, onHello);
    ws.on(AGENT_MCP_WS_EVENTS.EVENT, onEvent);
    ws.on(AGENT_MCP_WS_EVENTS.BYE, onBye);
    ws.on(AGENT_MCP_WS_EVENTS.START, onStart);
    ws.on(AGENT_MCP_WS_EVENTS.RESULT, onResult);

    const detach = () => {
      ws.off?.(
        AGENT_MCP_WS_EVENTS.HELLO,
        onHello as (...args: unknown[]) => void
      );
      ws.off?.(
        AGENT_MCP_WS_EVENTS.EVENT,
        onEvent as (...args: unknown[]) => void
      );
      ws.off?.(AGENT_MCP_WS_EVENTS.BYE, onBye as (...args: unknown[]) => void);
      ws.off?.(
        AGENT_MCP_WS_EVENTS.START,
        onStart as (...args: unknown[]) => void
      );
      ws.off?.(
        AGENT_MCP_WS_EVENTS.RESULT,
        onResult as (...args: unknown[]) => void
      );
    };

    wsCleanups.push(detach);
    return detach;
  };

  const listClients = (): AgentMcpClientInfo[] =>
    Array.from(clients.values())
      .map(toPublicClientInfo)
      .sort(
        (a, b) => b.lastSeenAt - a.lastSeenAt || b.connectedAt - a.connectedAt
      );

  let routes: Promise<GetRoutes | undefined> | undefined;
  const routesFinder = () => (routes ||= findRoutes());
  let designSystem: Promise<GetDesignSystem | undefined> | undefined;
  const designSystemFinder = () => (designSystem ||= findDesignSystem());

  const invokeTool = async (
    toolName: string,
    rawArgs: Record<string, unknown>
  ): Promise<
    | { ok: true; result: McpToolCallResult }
    | { ok: false; code: number; message: string }
  > => {
    const clientId =
      rawArgs.clientId === undefined
        ? undefined
        : typeof rawArgs.clientId === 'string'
          ? rawArgs.clientId
          : null;
    if (clientId === null) {
      return { ok: false, code: -32602, message: 'clientId must be a string' };
    }

    const getRoutes =
      toolName === ROUTES_TOOL.name ? await routesFinder() : undefined;
    if (getRoutes) {
      const { target } = rawArgs;
      if (target !== undefined && typeof target !== 'string') {
        return { ok: false, code: -32602, message: 'target must be a string' };
      }
      try {
        return { ok: true, result: makeToolResponse(await getRoutes(target)) };
      } catch (err) {
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              error: {
                code: 'ROUTES_ERROR',
                message: err instanceof Error ? err.message : String(err),
              },
            },
            true
          ),
        };
      }
    }

    const getDesignSystem =
      toolName === DESIGN_SYSTEM_TOOL.name
        ? await designSystemFinder()
        : undefined;
    if (getDesignSystem) {
      const { scopeAttr } = rawArgs;
      if (scopeAttr !== undefined && typeof scopeAttr !== 'string') {
        return {
          ok: false,
          code: -32602,
          message: 'scopeAttr must be a string',
        };
      }
      try {
        return {
          ok: true,
          result: makeToolResponse(await getDesignSystem(scopeAttr)),
        };
      } catch (err) {
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              error: {
                code: 'DESIGN_SYSTEM_ERROR',
                message: err instanceof Error ? err.message : String(err),
              },
            },
            true
          ),
        };
      }
    }

    if (toolName === 'lithent_list_clients') {
      const list = listClients();
      return {
        ok: true,
        result: makeToolResponse({
          readOnly,
          defaultClientId: selectDefaultClientId(),
          clients: list,
        }),
      };
    }

    if (toolName === 'lithent_list_tools') {
      const target = resolveTargetClient(clientId);
      if (!target.ok) {
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              error: { code: target.code, message: target.message },
            },
            true
          ),
        };
      }
      try {
        const res = (await sendBrowserRpc(
          target.client,
          'list_tools',
          {},
          defaultCallTimeoutMs
        )) as Record<string, unknown>;
        return {
          ok: true,
          result: makeToolResponse({
            clientId: target.client.clientId,
            readOnly,
            ...res,
          }),
        };
      } catch (err) {
        const code = (err as { code?: string }).code ?? 'RPC_ERROR';
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              clientId: target.client.clientId,
              error: {
                code,
                message: err instanceof Error ? err.message : String(err),
              },
            },
            true
          ),
        };
      }
    }

    if (toolName === 'lithent_get_state') {
      if (
        rawArgs.includeEvents !== undefined &&
        typeof rawArgs.includeEvents !== 'boolean'
      ) {
        return {
          ok: false,
          code: -32602,
          message: 'includeEvents must be a boolean',
        };
      }
      const includeEvents = rawArgs.includeEvents !== false;
      const target = resolveTargetClient(clientId);
      if (!target.ok) {
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              error: { code: target.code, message: target.message },
            },
            true
          ),
        };
      }
      try {
        const res = (await sendBrowserRpc(
          target.client,
          'get_state',
          {},
          defaultCallTimeoutMs
        )) as Record<string, unknown>;
        return {
          ok: true,
          result: makeToolResponse({
            clientId: target.client.clientId,
            ...res,
            ...(includeEvents
              ? { recentEvents: [...target.client.events] }
              : {}),
          }),
        };
      } catch (err) {
        const code = (err as { code?: string }).code ?? 'RPC_ERROR';
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              clientId: target.client.clientId,
              error: {
                code,
                message: err instanceof Error ? err.message : String(err),
              },
            },
            true
          ),
        };
      }
    }

    if (toolName === 'lithent_call_tool') {
      if (typeof rawArgs.name !== 'string' || !rawArgs.name.trim()) {
        return {
          ok: false,
          code: -32602,
          message: 'lithent_call_tool requires a non-empty string "name"',
        };
      }
      if (rawArgs.args !== undefined && !isPlainObject(rawArgs.args)) {
        return {
          ok: false,
          code: -32602,
          message: 'lithent_call_tool "args" must be an object when provided',
        };
      }
      if (
        rawArgs.timeoutMs !== undefined &&
        (typeof rawArgs.timeoutMs !== 'number' ||
          !Number.isFinite(rawArgs.timeoutMs))
      ) {
        return {
          ok: false,
          code: -32602,
          message: 'lithent_call_tool "timeoutMs" must be a finite number',
        };
      }

      // Enforce readOnly server-side BEFORE dispatching any RPC to the browser.
      if (readOnly) {
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              readOnly: true,
              result: {
                ok: false,
                error: {
                  code: 'REJECTED',
                  message:
                    'lithent_call_tool is disabled because agentMcp readOnly mode is enabled',
                },
              },
              trace: null,
            },
            true
          ),
        };
      }

      const target = resolveTargetClient(clientId);
      if (!target.ok) {
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              error: { code: target.code, message: target.message },
            },
            true
          ),
        };
      }

      const timeoutMs = clampTimeout(rawArgs.timeoutMs, defaultCallTimeoutMs);
      // Allow a small transport margin beyond the browser settle timeout so the
      // browser returns structured timeout traces instead of a raw RPC timeout.
      const rpcTimeoutMs = Math.min(
        MAX_CALL_TIMEOUT_MS + 5_000,
        timeoutMs + 2_000
      );

      try {
        const res = (await sendBrowserRpc(
          target.client,
          'call_tool',
          {
            name: rawArgs.name,
            args: rawArgs.args,
            timeoutMs,
            ...(readOnly ? { readOnly: true } : {}),
          },
          rpcTimeoutMs
        )) as Record<string, unknown>;
        const toolResult = isPlainObject(res.result) ? res.result : null;
        const ok = toolResult?.ok === true;
        return {
          ok: true,
          result: makeToolResponse(
            {
              clientId: target.client.clientId,
              ...res,
            },
            !ok
          ),
        };
      } catch (err) {
        const { code = 'RPC_ERROR', message, started } = err as RpcError;
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              clientId: target.client.clientId,
              error: {
                code,
                message: `${message.replace(/\.$/, '')}. ${
                  started ? OUTCOME_UNKNOWN_NOTE : 'The tool did not start.'
                }`,
              },
            },
            true
          ),
        };
      }
    }

    if (toolName === 'lithent_get_trace') {
      const target = resolveTargetClient(clientId);
      if (!target.ok) {
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              error: { code: target.code, message: target.message },
            },
            true
          ),
        };
      }
      try {
        const res = (await sendBrowserRpc(
          target.client,
          'get_trace',
          {},
          defaultCallTimeoutMs
        )) as Record<string, unknown>;
        return {
          ok: true,
          result: makeToolResponse({
            clientId: target.client.clientId,
            ...res,
            recentEvents: [...target.client.events],
          }),
        };
      } catch (err) {
        const code = (err as { code?: string }).code ?? 'RPC_ERROR';
        return {
          ok: true,
          result: makeToolResponse(
            {
              ok: false,
              clientId: target.client.clientId,
              error: {
                code,
                message: err instanceof Error ? err.message : String(err),
              },
            },
            true
          ),
        };
      }
    }

    return { ok: false, code: -32602, message: `Unknown tool: ${toolName}` };
  };

  const handleJsonRpc = async (
    request: unknown
  ): Promise<JsonRpcResponse | null> => {
    if (!isPlainObject(request)) {
      return {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32600, message: 'Invalid Request' },
      };
    }

    const req = request as JsonRpcRequest;
    const hasId = Object.prototype.hasOwnProperty.call(req, 'id');
    const id =
      typeof req.id === 'string' ||
      typeof req.id === 'number' ||
      req.id === null
        ? req.id
        : null;

    if (req.jsonrpc !== '2.0' || typeof req.method !== 'string') {
      return {
        jsonrpc: '2.0',
        id,
        error: { code: -32600, message: 'Invalid Request' },
      };
    }

    const method = req.method;

    // Notifications (no id) require no JSON-RPC response body.
    if (!hasId) {
      return null;
    }

    if (method === 'initialize') {
      const requestedVersion =
        isPlainObject(req.params) &&
        typeof req.params.protocolVersion === 'string'
          ? req.params.protocolVersion
          : PROTOCOL_VERSION;
      const negotiatedVersion = SUPPORTED_PROTOCOL_VERSIONS.has(
        requestedVersion
      )
        ? requestedVersion
        : PROTOCOL_VERSION;
      return {
        jsonrpc: '2.0',
        id,
        result: {
          protocolVersion: negotiatedVersion,
          capabilities: { tools: {} },
          serverInfo: {
            name: SERVER_NAME,
            version: SERVER_VERSION,
          },
        },
      };
    }

    if (method === 'ping') {
      return { jsonrpc: '2.0', id, result: {} };
    }

    if (method === 'tools/list') {
      const [hasRoutes, hasDesignSystem] = await Promise.all([
        routesFinder(),
        designSystemFinder(),
      ]);
      const tools: Array<
        | (typeof MCP_TOOLS)[number]
        | typeof ROUTES_TOOL
        | typeof DESIGN_SYSTEM_TOOL
      > = [...MCP_TOOLS];
      if (hasRoutes) tools.push(ROUTES_TOOL);
      if (hasDesignSystem) tools.push(DESIGN_SYSTEM_TOOL);
      return {
        jsonrpc: '2.0',
        id,
        result: {
          tools,
        },
      };
    }

    if (method === 'tools/call') {
      if (!isPlainObject(req.params) || typeof req.params.name !== 'string') {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32602,
            message: 'tools/call requires params.name as a string',
          },
        };
      }
      const toolArgs = req.params.arguments;
      if (toolArgs !== undefined && !isPlainObject(toolArgs)) {
        return {
          jsonrpc: '2.0',
          id,
          error: {
            code: -32602,
            message: 'tools/call params.arguments must be an object',
          },
        };
      }

      const outcome = await invokeTool(req.params.name, toolArgs ?? {});
      if (!outcome.ok) {
        return {
          jsonrpc: '2.0',
          id,
          error: { code: outcome.code, message: outcome.message },
        };
      }
      return {
        jsonrpc: '2.0',
        id,
        result: outcome.result,
      };
    }

    return {
      jsonrpc: '2.0',
      id,
      error: {
        code: -32601,
        message: `Method not found: ${method}`,
      },
    };
  };

  const handleHttpRequest = async (
    req: AgentMcpHttpRequestLike,
    res: AgentMcpHttpResponseLike
  ): Promise<boolean> => {
    const rawUrl = req.url ?? '/';
    const pathname = rawUrl.split('?')[0];
    if (pathname !== endpointPath) {
      return false;
    }

    if (!allowNonLocalhost) {
      if (!isLoopbackAddress(req.socket?.remoteAddress)) {
        writeJson(res, 403, {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32003,
            message:
              'Forbidden: Lithent agent MCP endpoint accepts loopback (127.0.0.1 / ::1) requests only',
          },
        });
        return true;
      }

      const hostHeader = readSingleHeader(req.headers, 'host');
      if (!hostHeader.ok || !isAllowedHostHeader(hostHeader.value)) {
        writeJson(res, 403, {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32003,
            message: 'Forbidden: non-loopback Host header rejected',
          },
        });
        return true;
      }

      const originHeader = readSingleHeader(req.headers, 'origin');
      if (!originHeader.ok || !isAllowedOriginHeader(originHeader.value)) {
        writeJson(res, 403, {
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32003,
            message: 'Forbidden: non-loopback Origin header rejected',
          },
        });
        return true;
      }
    }

    const method = (req.method ?? 'GET').toUpperCase();

    if (method === 'GET') {
      const accept = firstHeader(req.headers, 'accept') ?? '';
      if (accept.includes('text/event-stream')) {
        res.statusCode = 405;
        res.setHeader('Allow', 'POST, GET');
        res.end('Method Not Allowed: SSE streaming is not enabled on GET');
        return true;
      }
      writeJson(res, 200, {
        ok: true,
        name: SERVER_NAME,
        version: SERVER_VERSION,
        protocolVersion: PROTOCOL_VERSION,
        path: endpointPath,
        readOnly,
        clients: listClients().length,
      });
      return true;
    }

    if (method !== 'POST') {
      res.statusCode = 405;
      res.setHeader('Allow', 'POST, GET');
      res.end('Method Not Allowed');
      return true;
    }

    const bodyResult = await readRequestBody(req, maxBodyBytes);
    if (!bodyResult.ok) {
      writeJson(res, bodyResult.status, {
        jsonrpc: '2.0',
        id: null,
        error: {
          code: bodyResult.status === 413 ? -32013 : -32700,
          message: bodyResult.message,
        },
      });
      return true;
    }

    let parsed: unknown;
    try {
      parsed = JSON.parse(bodyResult.text);
    } catch {
      writeJson(res, 400, {
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON' },
      });
      return true;
    }

    if (res.once) {
      const sent = new Promise<void>(resolve => {
        res.once?.('finish', resolve);
        res.once?.('close', resolve);
      }).then(() => {
        openResponses.delete(sent);
      });
      openResponses.add(sent);
    }

    let headersSent = false;
    const settle = async <T>(work: Promise<T>): Promise<T> => {
      const stop = keepJsonAlive(res);
      try {
        return await work;
      } finally {
        headersSent = stop();
      }
    };
    const finish = (body: unknown): void => {
      if (headersSent) res.end(safeJsonStringify(body));
      else writeJson(res, 200, body);
    };

    if (Array.isArray(parsed)) {
      if (parsed.length === 0) {
        writeJson(res, 400, {
          jsonrpc: '2.0',
          id: null,
          error: { code: -32600, message: 'Invalid Request: empty batch' },
        });
        return true;
      }
      const responses = (
        await settle(Promise.all(parsed.map(handleJsonRpc)))
      ).filter((item): item is JsonRpcResponse => item !== null);
      if (responses.length === 0) {
        res.statusCode = 202;
        res.end();
        return true;
      }
      finish(responses);
      return true;
    }

    const response = await settle(handleJsonRpc(parsed));
    if (response === null) {
      res.statusCode = 202;
      res.end();
      return true;
    }

    finish(response);
    return true;
  };

  const createMiddleware = (): Connect.NextHandleFunction => {
    return (req, res, next) => {
      void handleHttpRequest(
        req as unknown as AgentMcpHttpRequestLike,
        res as unknown as AgentMcpHttpResponseLike
      )
        .then(handled => {
          if (!handled) next();
        })
        .catch(err => {
          next(err);
        });
    };
  };

  const cancelPendingCalls = async (message: string): Promise<void> => {
    for (const [requestId, pending] of pendingRpcs.entries()) {
      clearTimeout(pending.timer);
      pendingRpcs.delete(requestId);
      pending.reject(makeError('BRIDGE_DISPOSED', message));
    }
    if (openResponses.size === 0) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([
      Promise.all(openResponses),
      new Promise(resolve => {
        timer = setTimeout(resolve, FLUSH_TIMEOUT_MS);
      }),
    ]);
    clearTimeout(timer);
  };

  const dispose = (): Promise<void> => {
    for (const detach of wsCleanups.splice(0, wsCleanups.length)) {
      detach();
    }
    const cancelled = cancelPendingCalls(
      'Lithent agent MCP bridge was disposed'
    );
    for (const record of clients.values()) {
      detachCloseListener(record);
    }
    clients.clear();
    return cancelled;
  };

  return {
    path: endpointPath,
    readOnly,
    bridgeGlobal,
    listClients,
    attachWs,
    handleJsonRpc,
    handleHttpRequest,
    createMiddleware,
    cancelPendingCalls,
    dispose,
  };
};

export const lithentAgentMcpPlugin = (
  options: LithentAgentMcpOptions = {}
): Plugin => {
  const clientCode = generateAgentMcpClientCode(createAgentMcpHub(options));

  // One hub per server: `server.restart()` sets up the new server before it
  // closes the old one, and may do so with this same plugin object.
  const attachServer = (server: ViteDevServer) => {
    const { config } = server;
    const findScopedCssApi = (): LithentScopedCssApi | undefined => {
      for (const p of config.plugins || []) {
        const candidate = (
          p.api as { lithentScopedCss?: LithentScopedCssApi } | undefined
        )?.lithentScopedCss;
        if (candidate) return candidate;
      }
      return undefined;
    };

    const findRouterAppDir = (): string | undefined => {
      for (const p of config.plugins || []) {
        const api = p.api as { app?: () => { appDir?: string } } | undefined;
        const appDir =
          typeof api?.app === 'function' ? api.app()?.appDir : undefined;
        if (typeof appDir === 'string' && appDir.trim()) return appDir;
      }
      return undefined;
    };

    const readFallbackManifest = () => {
      const appDir = findRouterAppDir();
      if (!appDir) return extractDesignSystemManifest(config.root);
      return extractDesignSystemManifest(config.root, {
        tokensPaths: [
          `${appDir}/tokens.css`,
          `${appDir}/styles/tokens.css`,
          'src/tokens.css',
          'src/styles/tokens.css',
          'app/tokens.css',
          'app/styles/tokens.css',
          'tokens.css',
          'styles/tokens.css',
        ],
        uiDirs: [
          `${appDir}/ui`,
          `${appDir}/components/ui`,
          'src/ui',
          'app/ui',
          'src/components/ui',
          'app/components/ui',
          'ui',
        ],
      });
    };

    const hub = createAgentMcpHub(
      options,
      async () => {
        const describeRoutes = await findDescribeRoutes(server);
        return describeRoutes && (target => describeRoutes({ config, target }));
      },
      async () => {
        const scopedApi = findScopedCssApi();
        const initialManifest = scopedApi
          ? scopedApi.getDesignSystem()
          : readFallbackManifest();
        if (!scopedApi && !initialManifest) return undefined;

        return async (scopeAttr?: string) => {
          const scopeMap = scopedApi
            ? scopedApi.getRelativeScopeMap()
            : (Object.create(null) as Record<string, unknown>);
          if (scopeAttr !== undefined) {
            return {
              scopeAttr,
              match: Object.prototype.hasOwnProperty.call(scopeMap, scopeAttr)
                ? scopeMap[scopeAttr]
                : null,
            };
          }
          const manifest = scopedApi
            ? scopedApi.getDesignSystem()
            : readFallbackManifest();
          return {
            ...(manifest ?? { components: [] }),
            scopeMap,
            diagnostics: scopedApi ? [...scopedApi.getDiagnostics()] : [],
          };
        };
      }
    );
    hub.attachWs(server.ws as unknown as AgentMcpWsChannelLike);
    server.middlewares.use(hub.createMiddleware());
    server.httpServer?.once('close', () => {
      void hub.dispose();
    });

    // Vite drops open connections as soon as it closes, so answer first.
    const close = server.close.bind(server);
    server.close = async () => {
      await hub.dispose();
      await close();
    };
    const restart = server.restart.bind(server);
    server.restart = async forceOptimize => {
      await hub.cancelPendingCalls('The Vite dev server is restarting');
      await restart(forceOptimize);
    };
  };

  return {
    name: 'lithent:agent-mcp',
    apply: 'serve',
    resolveId(id) {
      const cleanId = id.split('?')[0];
      if (
        cleanId === AGENT_MCP_VIRTUAL_URL ||
        cleanId === 'virtual:lithent-agent-mcp/client'
      ) {
        return AGENT_MCP_VIRTUAL_ID;
      }
      return null;
    },
    load(id) {
      if (id === AGENT_MCP_VIRTUAL_ID) {
        return clientCode;
      }
      return null;
    },
    transformIndexHtml() {
      return [
        {
          tag: 'script',
          attrs: {
            type: 'module',
            src: AGENT_MCP_VIRTUAL_URL,
          },
          injectTo: 'head',
        },
      ];
    },
    configureServer(server) {
      attachServer(server);
    },
  };
};
