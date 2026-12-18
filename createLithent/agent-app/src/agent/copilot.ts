import type {
  AgentBridge,
  ToolCallResult,
  ToolDescriptor,
} from 'lithent/agent';

export type CopilotProvider = 'demo' | 'openai' | 'anthropic';

export type CopilotConfig = {
  provider: CopilotProvider;
  baseUrl: string;
  model: string;
  apiKey: string;
};

export type CopilotStep = {
  tool: string;
  args: Record<string, unknown>;
  result: ToolCallResult;
};

export type CopilotReply = {
  text: string;
  steps: CopilotStep[];
};

const SYSTEM_PROMPT =
  'You are an in-app assistant controlling a Lithent full-stack router application via tools. ' +
  'Use the provided tools rather than guessing. Report outcomes concisely.';

const MAX_ERROR_TEXT = 300;

const truncateText = (text: string, limit = MAX_ERROR_TEXT): string =>
  text.length > limit ? `${text.slice(0, limit)}…` : text;

const validateHttpEndpoint = (raw: string, fallback: string): string => {
  const value = raw.trim() || fallback;
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new Error(`Invalid endpoint URL: "${value}".`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Endpoint URL must use http:// or https://.');
  }
  return parsed.toString();
};

const extractOutcomeError = (value: unknown): string | null => {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const actionData = record.actionData;
  if (
    actionData &&
    typeof actionData === 'object' &&
    typeof (actionData as Record<string, unknown>).error === 'string'
  ) {
    return (actionData as Record<string, string>).error;
  }
  const errors = record.errors;
  if (errors && typeof errors === 'object') {
    const first = Object.values(errors as Record<string, unknown>)[0];
    if (first && typeof first === 'object') {
      const err = first as Record<string, unknown>;
      if (typeof err.status === 'number') {
        const text =
          typeof err.statusText === 'string' && err.statusText
            ? ` ${err.statusText}`
            : '';
        return `HTTP ${err.status}${text}`;
      }
      if (typeof err.message === 'string' && err.message) {
        return err.message;
      }
    }
    if (Object.keys(errors as Record<string, unknown>).length > 0) {
      return 'Route error occurred.';
    }
  }
  return null;
};

const formatDemoResult = (
  res: ToolCallResult,
  okText: string,
  failPrefix: string
): string => {
  if (!res.ok) {
    return `${failPrefix} (${res.error.code}): ${res.error.message}`;
  }
  const outcomeErr = extractOutcomeError(res.value);
  if (outcomeErr) {
    return `${failPrefix}: ${outcomeErr}`;
  }
  return okText;
};

const runDemoPrompt = async (
  bridge: AgentBridge,
  prompt: string
): Promise<CopilotReply> => {
  const input = prompt.trim();
  const lower = input.toLowerCase();
  const steps: CopilotStep[] = [];

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await bridge.callTool(name, args);
    steps.push({ tool: name, args, result });
    return result;
  };

  const openMatch = /^(?:open|go|view)\s+(?:task\s+#?|\/tasks\/)(\w+)/i.exec(
    input
  );
  if (openMatch) {
    const res = await call('router_navigate', { to: `/tasks/${openMatch[1]}` });
    return {
      text: formatDemoResult(
        res,
        `Opened task #${openMatch[1]}.`,
        `Could not open task #${openMatch[1]}`
      ),
      steps,
    };
  }

  if (/^(?:home|board|back|go\s+home|\/)$/i.test(input)) {
    const res = await call('router_navigate', { to: '/' });
    return {
      text: formatDemoResult(
        res,
        'Navigated to the task board.',
        'Navigation failed'
      ),
      steps,
    };
  }

  const filterMatch = /^filter\s+(all|open|done)$/i.exec(input);
  if (filterMatch) {
    const status = filterMatch[1].toLowerCase();
    const to = status === 'all' ? '/' : `/?status=${status}`;
    const res = await call('router_navigate', { to });
    return {
      text: formatDemoResult(
        res,
        `Filtered tasks by "${status}".`,
        'Filter failed'
      ),
      steps,
    };
  }

  const createMatch = /^(?:create|add)\s+(?:task\s+)?(.+)$/i.exec(input);
  if (createMatch) {
    const title = createMatch[1].trim();
    const res = await call('create_task', { title, priority: 'medium' });
    return {
      text: formatDemoResult(
        res,
        `Created task "${title}".`,
        'Create task stopped'
      ),
      steps,
    };
  }

  const statusMatch = /^(?:mark|set)\s+(open|done)$/i.exec(input);
  if (statusMatch) {
    const status = statusMatch[1].toLowerCase();
    const res = await call('set_task_status', { status });
    return {
      text: formatDemoResult(
        res,
        `Updated task status to "${status}".`,
        'Update stopped'
      ),
      steps,
    };
  }

  if (lower.startsWith('delete')) {
    const res = await call('delete_task', {});
    return {
      text: formatDemoResult(
        res,
        'Deleted the task and returned to the board.',
        'Delete stopped'
      ),
      steps,
    };
  }

  if (lower.includes('tool')) {
    const names = bridge.listTools().map(t => t.name);
    return {
      text: `Active tools (${names.length}): ${names.join(', ') || 'none'}`,
      steps,
    };
  }

  return {
    text:
      'Local Demo commands: "open task 2", "filter open", "filter done", ' +
      '"create task Ship docs", "mark done", "delete task", or switch to OpenAI/Ollama/Anthropic BYOK.',
    steps,
  };
};

const toOpenAITools = (tools: ToolDescriptor[]) =>
  tools.map(t => ({
    type: 'function',
    function: {
      name: t.name,
      description: t.description,
      parameters: t.inputSchema,
    },
  }));

const parseToolArgs = (
  raw: string
):
  | { ok: true; args: Record<string, unknown> }
  | { ok: false; error: string } => {
  try {
    const parsed: unknown = JSON.parse(raw.trim() || '{}');
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return { ok: false, error: 'Tool arguments must be a JSON object.' };
    }
    return { ok: true, args: parsed as Record<string, unknown> };
  } catch {
    return { ok: false, error: 'Invalid JSON tool arguments.' };
  }
};

const runOpenAI = async (
  bridge: AgentBridge,
  prompt: string,
  config: CopilotConfig
): Promise<CopilotReply> => {
  const endpoint = validateHttpEndpoint(
    config.baseUrl,
    'https://api.openai.com/v1/chat/completions'
  );
  const model = config.model.trim() || 'gpt-4o-mini';
  const steps: CopilotStep[] = [];
  const messages: Record<string, unknown>[] = [
    { role: 'system', content: '' },
    { role: 'user', content: prompt },
  ];

  for (let turn = 0; turn < 4; turn++) {
    messages[0] = {
      role: 'system',
      content: `${SYSTEM_PROMPT}\nCurrent state:\n${JSON.stringify(bridge.getState())}`,
    };
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (config.apiKey.trim()) {
      headers.Authorization = `Bearer ${config.apiKey.trim()}`;
    }

    const openAITools = toOpenAITools(bridge.listTools());
    const payload: Record<string, unknown> = { model, messages };
    if (openAITools.length > 0) payload.tools = openAITools;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(
        `Provider HTTP ${res.status}: ${truncateText(await res.text())}`
      );
    }
    const data = (await res.json()) as {
      choices?: {
        message?: {
          content?: string | null;
          tool_calls?: {
            id: string;
            function: { name: string; arguments: string };
          }[];
        };
      }[];
    };
    const msg = data.choices?.[0]?.message;
    if (!msg) return { text: 'No response returned.', steps };

    const calls = msg.tool_calls || [];
    if (!calls.length) {
      return { text: msg.content || 'Done.', steps };
    }

    messages.push({
      role: 'assistant',
      content: msg.content || '',
      tool_calls: calls,
    });

    for (const tc of calls) {
      const parsed = parseToolArgs(tc.function.arguments);
      let args: Record<string, unknown> = {};
      let result: ToolCallResult;
      if (!parsed.ok) {
        result = {
          ok: false,
          error: { code: 'INVALID_PARAMS', message: parsed.error },
        };
      } else {
        args = parsed.args;
        result = await bridge.callTool(tc.function.name, args);
      }
      steps.push({ tool: tc.function.name, args, result });
      messages.push({
        role: 'tool',
        tool_call_id: tc.id,
        content: JSON.stringify(result),
      });
    }
  }

  return { text: 'Completed tool steps.', steps };
};

const toAnthropicTools = (tools: ToolDescriptor[]) =>
  tools.map(t => ({
    name: t.name,
    description: t.description,
    input_schema: t.inputSchema,
  }));

const runAnthropic = async (
  bridge: AgentBridge,
  prompt: string,
  config: CopilotConfig
): Promise<CopilotReply> => {
  const apiKey = config.apiKey.trim();
  if (!apiKey) {
    throw new Error('Anthropic API key is required.');
  }
  const endpoint = validateHttpEndpoint(
    config.baseUrl,
    'https://api.anthropic.com/v1/messages'
  );
  const model = config.model.trim() || 'claude-3-5-sonnet-latest';
  const steps: CopilotStep[] = [];
  const messages: Record<string, unknown>[] = [
    { role: 'user', content: prompt },
  ];

  for (let turn = 0; turn < 4; turn++) {
    const anthropicTools = toAnthropicTools(bridge.listTools());
    const payload: Record<string, unknown> = {
      model,
      max_tokens: 1024,
      system: `${SYSTEM_PROMPT}\nCurrent state:\n${JSON.stringify(bridge.getState())}`,
      messages,
    };
    if (anthropicTools.length > 0) payload.tools = anthropicTools;

    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) {
      throw new Error(
        `Anthropic HTTP ${res.status}: ${truncateText(await res.text())}`
      );
    }
    const data = (await res.json()) as {
      content?: (
        | { type: 'text'; text: string }
        | {
            type: 'tool_use';
            id: string;
            name: string;
            input: Record<string, unknown>;
          }
      )[];
    };
    const blocks = data.content || [];
    const toolUses = blocks.filter(b => b.type === 'tool_use');
    if (!toolUses.length) {
      const text = blocks
        .filter(b => b.type === 'text')
        .map(b => b.text)
        .join('\n');
      return { text: text || 'Done.', steps };
    }

    messages.push({ role: 'assistant', content: blocks });
    const toolResults: Record<string, unknown>[] = [];
    for (const use of toolUses) {
      const result = await bridge.callTool(use.name, use.input || {});
      steps.push({ tool: use.name, args: use.input || {}, result });
      toolResults.push({
        type: 'tool_result',
        tool_use_id: use.id,
        content: JSON.stringify(result),
      });
    }
    messages.push({ role: 'user', content: toolResults });
  }

  return { text: 'Completed tool steps.', steps };
};

export const runCopilotPrompt = (
  bridge: AgentBridge,
  prompt: string,
  config: CopilotConfig
): Promise<CopilotReply> => {
  if (config.provider === 'openai') return runOpenAI(bridge, prompt, config);
  if (config.provider === 'anthropic') {
    return runAnthropic(bridge, prompt, config);
  }
  return runDemoPrompt(bridge, prompt);
};
