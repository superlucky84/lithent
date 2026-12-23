import {
  DEFAULT_AGENT_MCP_PATH,
  MAX_CALL_TIMEOUT_MS,
  OUTCOME_UNKNOWN_NOTE,
} from './agentMcp';

export interface AgentMcpStdioReadable {
  on(event: string, listener: (...args: unknown[]) => void): unknown;
  off?(event: string, listener: (...args: unknown[]) => void): unknown;
  removeListener?(
    event: string,
    listener: (...args: unknown[]) => void
  ): unknown;
}

export interface AgentMcpStdioWritable {
  write(chunk: string): unknown;
}

export type AgentMcpFetchLike = (
  input: string,
  init?: {
    method?: string;
    headers?: Record<string, string>;
    body?: string;
    signal?: AbortSignal;
  }
) => Promise<{
  status: number;
  ok: boolean;
  text(): Promise<string>;
}>;

export interface AgentMcpStdioOptions {
  /** Full MCP HTTP endpoint URL (default: 'http://127.0.0.1:5173/__lithent_mcp'). */
  url?: string;
  /** Input stream for newline-delimited JSON-RPC messages (e.g. process.stdin). */
  input: AgentMcpStdioReadable;
  /** Output stream for newline-delimited JSON-RPC responses (e.g. process.stdout). */
  output: AgentMcpStdioWritable;
  /** Optional error stream for diagnostic logs (e.g. process.stderr). */
  errorOutput?: AgentMcpStdioWritable;
  /** Optional custom fetch implementation (defaults to globalThis.fetch). */
  fetchImpl?: AgentMcpFetchLike;
}

export interface AgentMcpStdioController {
  readonly url: string;
  stop(): void;
  whenClosed(): Promise<void>;
}

const DEFAULT_STDIO_URL = `http://127.0.0.1:5173${DEFAULT_AGENT_MCP_PATH}`;
/**
 * How long calls may finish after stdin ends. It is longer than any call
 * timeout, so `echo ... | lithent-agent-mcp` still prints the answer.
 */
const STDIN_END_GRACE_MS = MAX_CALL_TIMEOUT_MS + 10_000;
/** The request cannot have reached the server. */
const NOT_SENT_CODES = new Set(['ECONNREFUSED', 'ENOTFOUND']);

const isPlainObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const extractId = (parsed: unknown): string | number | null => {
  if (!isPlainObject(parsed)) {
    return null;
  }
  const id = parsed.id;
  if (typeof id === 'string' || typeof id === 'number' || id === null) {
    return id;
  }
  return null;
};

const hasOwnId = (parsed: unknown): boolean =>
  isPlainObject(parsed) && Object.prototype.hasOwnProperty.call(parsed, 'id');

const callsLithentTool = (parsed: unknown): boolean =>
  Array.isArray(parsed)
    ? parsed.some(callsLithentTool)
    : isPlainObject(parsed) &&
      parsed.method === 'tools/call' &&
      isPlainObject(parsed.params) &&
      parsed.params.name === 'lithent_call_tool';

const wasNotSent = (err: unknown): boolean =>
  NOT_SENT_CODES.has(
    (err as { cause?: { code?: string } } | null)?.cause?.code ?? ''
  );

const isJsonRpcResponseObject = (
  value: unknown
): value is Record<string, unknown> =>
  isPlainObject(value) &&
  value.jsonrpc === '2.0' &&
  (Object.prototype.hasOwnProperty.call(value, 'result') ||
    Object.prototype.hasOwnProperty.call(value, 'error'));

export const createAgentMcpStdioHandler = (
  options: AgentMcpStdioOptions
): AgentMcpStdioController => {
  const url = options.url ?? DEFAULT_STDIO_URL;
  const fetchFn: AgentMcpFetchLike =
    options.fetchImpl ??
    ((input, init) =>
      globalThis.fetch(input, init) as Promise<{
        status: number;
        ok: boolean;
        text(): Promise<string>;
      }>);

  let buffer = '';
  let ended = false;
  let stopped = false;
  const activeControllers = new Set<AbortController>();
  const inflight = new Set<Promise<void>>();
  let resolveClosed: (() => void) | null = null;
  const closedPromise = new Promise<void>(resolve => {
    resolveClosed = resolve;
  });

  const writeLine = (payload: unknown): void => {
    if (stopped) return;
    options.output.write(`${JSON.stringify(payload)}\n`);
  };

  const forwardLine = async (line: string): Promise<void> => {
    const trimmed = line.trim();
    if (!trimmed) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      writeLine({
        jsonrpc: '2.0',
        id: null,
        error: { code: -32700, message: 'Parse error: invalid JSON on stdin' },
      });
      return;
    }

    const isBatch = Array.isArray(parsed);
    const expectResponse = isBatch || hasOwnId(parsed);
    const requestId = extractId(parsed);
    const controller = new AbortController();
    activeControllers.add(controller);

    try {
      const response = await fetchFn(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
        },
        body: trimmed,
        signal: controller.signal,
      });

      if (response.status === 202 || !expectResponse) {
        return;
      }

      const text = await response.text();
      if (!text.trim()) {
        if (!response.ok) {
          writeLine({
            jsonrpc: '2.0',
            id: requestId,
            error: {
              code: -32000,
              message: `MCP HTTP endpoint returned HTTP ${response.status}`,
            },
          });
        }
        return;
      }

      let json: unknown;
      try {
        json = JSON.parse(text);
      } catch {
        writeLine({
          jsonrpc: '2.0',
          id: requestId,
          error: {
            code: -32000,
            message: `MCP HTTP endpoint returned non-JSON response (HTTP ${response.status})`,
          },
        });
        return;
      }

      if (isBatch) {
        if (Array.isArray(json)) {
          writeLine(json);
          return;
        }
        if (isJsonRpcResponseObject(json)) {
          writeLine(json);
          return;
        }
        writeLine({
          jsonrpc: '2.0',
          id: null,
          error: {
            code: -32000,
            message: `MCP HTTP endpoint returned unexpected JSON payload (HTTP ${response.status})`,
          },
        });
        return;
      }

      if (isJsonRpcResponseObject(json)) {
        // Preserve caller requestId when HTTP 403/413/400 returned a JSON-RPC error with id: null.
        if (json.id === null && requestId !== null) {
          writeLine({ ...json, id: requestId });
          return;
        }
        writeLine(json);
        return;
      }

      writeLine({
        jsonrpc: '2.0',
        id: requestId,
        error: {
          code: -32000,
          message: `MCP HTTP endpoint returned non-JSON-RPC payload (HTTP ${response.status})`,
        },
      });
    } catch (err) {
      if (stopped) return;
      if (expectResponse) {
        const reason = controller.signal.aborted
          ? 'stdin ended before the call finished'
          : `Failed to reach Lithent Vite MCP endpoint at ${url}: ${
              err instanceof Error ? err.message : String(err)
            }`;
        const outcome =
          callsLithentTool(parsed) && !wasNotSent(err)
            ? `. ${OUTCOME_UNKNOWN_NOTE}`
            : '';
        writeLine({
          jsonrpc: '2.0',
          id: requestId,
          error: { code: -32000, message: reason + outcome },
        });
      } else {
        options.errorOutput?.write(
          `[lithent-agent-mcp] notification forward error: ${
            err instanceof Error ? err.message : String(err)
          }\n`
        );
      }
    } finally {
      activeControllers.delete(controller);
    }
  };

  const enqueueLine = (line: string): void => {
    const task = forwardLine(line).finally(() => {
      inflight.delete(task);
    });
    inflight.add(task);
  };

  const decoder = new TextDecoder();

  const onData = (chunk: unknown): void => {
    if (stopped) return;
    const text =
      typeof chunk === 'string'
        ? chunk
        : chunk instanceof Uint8Array
          ? decoder.decode(chunk, { stream: true })
          : String(chunk);
    buffer += text;

    let newlineIndex = buffer.indexOf('\n');
    while (newlineIndex !== -1) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      enqueueLine(line);
      newlineIndex = buffer.indexOf('\n');
    }
  };

  const finalize = (): void => {
    if (stopped || ended) return;
    ended = true;
    const tail = buffer + decoder.decode();
    buffer = '';
    if (tail.trim()) {
      enqueueLine(tail);
    }
    // A call can wait for the user without limit, but the MCP host that would
    // read the answer is usually gone. Do not outlive it.
    const grace = setTimeout(() => {
      for (const controller of activeControllers) {
        controller.abort();
      }
    }, STDIN_END_GRACE_MS);
    void Promise.allSettled(Array.from(inflight)).then(() => {
      clearTimeout(grace);
      stop();
    });
  };

  const onClose = (): void => {
    // On real Node.js Readable streams (process.stdin, PassThrough), 'close'
    // fires immediately after 'end' before async HTTP requests settle.
    if (ended) return;
    stop();
  };

  const onError = (err: unknown): void => {
    options.errorOutput?.write(
      `[lithent-agent-mcp] stdin error: ${
        err instanceof Error ? err.message : String(err)
      }\n`
    );
    stop();
  };

  const stop = (): void => {
    if (stopped) return;
    stopped = true;
    for (const controller of activeControllers) {
      controller.abort();
    }
    activeControllers.clear();
    options.input.off?.('data', onData);
    options.input.off?.('end', finalize);
    options.input.off?.('close', onClose);
    options.input.off?.('error', onError);
    options.input.removeListener?.('data', onData);
    options.input.removeListener?.('end', finalize);
    options.input.removeListener?.('close', onClose);
    options.input.removeListener?.('error', onError);
    resolveClosed?.();
  };

  options.input.on('data', onData);
  options.input.on('end', finalize);
  options.input.on('close', onClose);
  options.input.on('error', onError);

  return {
    url,
    stop,
    whenClosed: () => closedPromise,
  };
};
