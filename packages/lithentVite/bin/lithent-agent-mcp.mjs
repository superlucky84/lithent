#!/usr/bin/env node
import {
  DEFAULT_AGENT_MCP_PATH,
  createAgentMcpStdioHandler,
} from '../dist/index.mjs';

const args = process.argv.slice(2);

let url = process.env.LITHENT_MCP_URL ?? '';
let host = process.env.LITHENT_MCP_HOST ?? '127.0.0.1';
let port = process.env.LITHENT_MCP_PORT ?? '5173';
let path = process.env.LITHENT_MCP_PATH ?? DEFAULT_AGENT_MCP_PATH;

const printUsage = () => {
  process.stdout.write(
    `Usage: lithent-agent-mcp [options]

Stdio MCP bridge forwarding local AI agent JSON-RPC requests to a running
@lithent/lithent-vite dev server (standalone Vite or Express middlewareMode).

Options:
  --url <http-url>   Full MCP endpoint URL (e.g. http://127.0.0.1:3000/__lithent_mcp)
  --port <port>      Dev server port when --url is not set (default: 5173)
  --host <host>      Loopback host when --url is not set (default: 127.0.0.1)
  --path <path>      Endpoint path when --url is not set (default: ${DEFAULT_AGENT_MCP_PATH})
  -h, --help         Show this help message
`
  );
};

const fail = message => {
  process.stderr.write(`${message}\n`);
  process.exit(1);
};

const VALUE_FLAGS = new Set(['--url', '--port', '--host', '--path']);

for (let i = 0; i < args.length; i += 1) {
  const rawArg = args[i];
  if (rawArg === '-h' || rawArg === '--help') {
    printUsage();
    process.exit(0);
  }

  let flag = rawArg;
  let value;
  const eqIndex = rawArg.indexOf('=');
  if (eqIndex !== -1) {
    flag = rawArg.slice(0, eqIndex);
    value = rawArg.slice(eqIndex + 1);
  }

  if (VALUE_FLAGS.has(flag)) {
    if (value === undefined) {
      value = args[i + 1];
      if (!value || value.startsWith('-')) {
        fail(`Missing value for ${flag}`);
      }
      i += 1;
    } else if (!value) {
      fail(`Missing value for ${flag}`);
    }
    if (flag === '--url') url = value;
    else if (flag === '--port') port = value;
    else if (flag === '--host') host = value;
    else if (flag === '--path') path = value;
    continue;
  }

  process.stderr.write(`Unknown option: ${rawArg}\n`);
  printUsage();
  process.exit(1);
}

const formatHost = rawHost => {
  const trimmed = rawHost.trim();
  if (!trimmed) fail('Invalid --host: must not be empty');
  if (trimmed.includes(':') && !trimmed.startsWith('[')) {
    return `[${trimmed}]`;
  }
  return trimmed;
};

let targetUrl = url.trim();
if (!targetUrl) {
  if (!/^\d+$/.test(port.trim())) {
    fail(`Invalid --port "${port}": must be an integer between 1 and 65535`);
  }
  const portNum = Number(port.trim());
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) {
    fail(`Invalid --port "${port}": must be between 1 and 65535`);
  }
  const normalizedPath = path.startsWith('/') ? path : `/${path}`;
  targetUrl = `http://${formatHost(host)}:${portNum}${normalizedPath}`;
}

let parsedUrl;
try {
  parsedUrl = new URL(targetUrl);
} catch {
  fail(`Invalid target URL: "${targetUrl}"`);
}
if (parsedUrl.protocol !== 'http:' && parsedUrl.protocol !== 'https:') {
  fail(
    `Invalid target URL protocol "${parsedUrl.protocol}": only http: and https: are supported`
  );
}

const controller = createAgentMcpStdioHandler({
  url: parsedUrl.toString(),
  input: process.stdin,
  output: process.stdout,
  errorOutput: process.stderr,
});

const handleSignal = () => {
  controller.stop();
  process.exit(0);
};

process.once('SIGINT', handleSignal);
process.once('SIGTERM', handleSignal);
