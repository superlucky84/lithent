import { mount, mountCallback } from 'lithent';
import type { ToolDescriptor } from 'lithent/agent';
import { appAgentBridge } from '@/agent/bridge';
import { runCopilotPrompt } from '@/agent/copilot';
import type {
  CopilotConfig,
  CopilotProvider,
  CopilotStep,
} from '@/agent/copilot';

type LogEntry = {
  id: number;
  role: 'user' | 'assistant' | 'error';
  text: string;
  steps?: CopilotStep[];
};

const QUICK_PROMPTS = [
  'open task 2',
  'filter open',
  'create task Verify WebMCP sync',
  'mark done',
  'delete task',
];

/**
 * Lightweight Cmd+K BYOK Copilot panel (OpenAI/Ollama/Anthropic + Local Demo).
 * Drives the exact same AgentBridge tools that WebMCP exposes to browser agents.
 */
export const CopilotPanel = mount(renew => {
  let open = false;
  let busy = false;
  let showInspector = false;
  let prompt = '';
  let seq = 0;
  let logs: LogEntry[] = [];
  let tools: ToolDescriptor[] = [];
  let state: Record<string, unknown> = {};

  const config: CopilotConfig = {
    provider: 'demo',
    baseUrl: '',
    model: '',
    apiKey: '',
  };

  const syncBridge = () => {
    tools = appAgentBridge.listTools();
    state = appAgentBridge.getState();
    renew();
  };

  const toggle = () => {
    open = !open;
    if (open) syncBridge();
    else renew();
  };

  const send = async (textInput?: string) => {
    const text = (textInput ?? prompt).trim();
    if (!text || busy) return;
    prompt = '';
    busy = true;
    logs = [...logs, { id: ++seq, role: 'user', text }];
    renew();

    try {
      const reply = await runCopilotPrompt(appAgentBridge, text, { ...config });
      logs = [
        ...logs,
        { id: ++seq, role: 'assistant', text: reply.text, steps: reply.steps },
      ];
    } catch (error) {
      logs = [
        ...logs,
        {
          id: ++seq,
          role: 'error',
          text: error instanceof Error ? error.message : String(error),
        },
      ];
    } finally {
      busy = false;
      syncBridge();
    }
  };

  mountCallback(() => {
    syncBridge();
    const stopSub = appAgentBridge.subscribe(() => syncBridge());
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault();
        toggle();
      } else if (event.key === 'Escape' && open) {
        open = false;
        renew();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      stopSub();
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  return () => (
    <div>
      <button
        type="button"
        data-testid="copilot-toggle"
        onClick={toggle}
        class="fixed bottom-5 right-5 z-40 flex items-center gap-2 rounded-full bg-stone-900 px-4 py-2.5 text-sm font-medium text-white shadow-lg hover:bg-stone-700"
      >
        <span>Copilot</span>
        <kbd class="rounded bg-stone-700 px-1.5 py-0.5 text-xs">Cmd+K</kbd>
      </button>

      {open && (
        <aside
          aria-label="Copilot panel"
          data-testid="copilot-panel"
          class="fixed bottom-20 right-5 z-40 flex max-h-[80vh] w-[26rem] max-w-[calc(100vw-2.5rem)] flex-col overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-2xl"
        >
          <header class="flex items-center justify-between border-b border-stone-200 px-4 py-3">
            <div>
              <h2 class="text-sm font-bold text-stone-900">
                Agent Copilot (BYOK)
              </h2>
              <p class="text-xs text-stone-500">
                {tools.length} active tools via @lithent/router/agent
              </p>
            </div>
            <div class="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  showInspector = !showInspector;
                  renew();
                }}
                class="rounded-md border border-stone-200 px-2 py-1 text-xs text-stone-600 hover:bg-stone-100"
              >
                {showInspector ? 'Hide state' : 'Inspect'}
              </button>
              <button
                type="button"
                aria-label="Close copilot"
                onClick={toggle}
                class="rounded-md px-2 py-1 text-xs text-stone-500 hover:bg-stone-100"
              >
                ✕
              </button>
            </div>
          </header>

          <div class="border-b border-stone-100 bg-stone-50 px-4 py-2.5 text-xs">
            <div class="flex items-center gap-2">
              <label class="font-medium text-stone-600" for="copilot-provider">
                Provider
              </label>
              <select
                id="copilot-provider"
                value={config.provider}
                onChange={(e: Event) => {
                  config.provider = (e.target as HTMLSelectElement)
                    .value as CopilotProvider;
                  config.baseUrl = '';
                  config.model = '';
                  config.apiKey = '';
                  renew();
                }}
                class="flex-1 rounded border border-stone-300 bg-white px-2 py-1 text-xs"
              >
                <option value="demo">Local Demo (no API key)</option>
                <option value="openai">OpenAI / Ollama compatible</option>
                <option value="anthropic">Anthropic Messages</option>
              </select>
            </div>

            {config.provider !== 'demo' && (
              <div class="mt-2 grid gap-1.5">
                <input
                  type="url"
                  value={config.baseUrl}
                  placeholder={
                    config.provider === 'openai'
                      ? 'https://api.openai.com/v1/chat/completions (or Ollama)'
                      : 'https://api.anthropic.com/v1/messages'
                  }
                  onInput={(e: Event) => {
                    config.baseUrl = (e.target as HTMLInputElement).value;
                  }}
                  class="rounded border border-stone-300 bg-white px-2 py-1"
                />
                <div class="grid grid-cols-2 gap-1.5">
                  <input
                    type="text"
                    value={config.model}
                    placeholder={
                      config.provider === 'openai'
                        ? 'gpt-4o-mini / llama3.1'
                        : 'claude-3-5-sonnet-latest'
                    }
                    onInput={(e: Event) => {
                      config.model = (e.target as HTMLInputElement).value;
                    }}
                    class="rounded border border-stone-300 bg-white px-2 py-1"
                  />
                  <input
                    type="password"
                    value={config.apiKey}
                    placeholder="API key (memory only)"
                    onInput={(e: Event) => {
                      config.apiKey = (e.target as HTMLInputElement).value;
                    }}
                    class="rounded border border-stone-300 bg-white px-2 py-1"
                  />
                </div>
              </div>
            )}
          </div>

          {showInspector && (
            <div class="max-h-48 overflow-auto border-b border-stone-200 bg-stone-900 p-3 text-[11px] text-stone-100">
              <p class="font-semibold text-amber-300">
                Tools: {tools.map(t => t.name).join(', ')}
              </p>
              <pre class="mt-1 whitespace-pre-wrap">
                {JSON.stringify(state, null, 2)}
              </pre>
            </div>
          )}

          <div
            data-testid="copilot-messages"
            class="flex-1 space-y-2.5 overflow-auto p-4 text-sm"
          >
            {logs.length === 0 ? (
              <div class="space-y-2">
                <p class="text-xs text-stone-500">
                  Try a command — mutations route through the shared approval
                  modal:
                </p>
                <div class="flex flex-wrap gap-1.5">
                  {QUICK_PROMPTS.map(sample => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => send(sample)}
                      class="rounded-full border border-stone-200 bg-stone-50 px-2.5 py-1 text-xs text-stone-700 hover:bg-stone-100"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              logs.map(entry => (
                <div
                  key={entry.id}
                  class={
                    entry.role === 'user'
                      ? 'ml-8 rounded-xl bg-stone-900 px-3 py-2 text-white'
                      : entry.role === 'error'
                        ? 'rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-red-700'
                        : 'mr-4 rounded-xl bg-stone-100 px-3 py-2 text-stone-800'
                  }
                >
                  <p>{entry.text}</p>
                  {entry.steps && entry.steps.length > 0 && (
                    <ul class="mt-1.5 space-y-1 text-xs text-stone-500">
                      {entry.steps.map((s, idx) => (
                        <li key={idx}>
                          <code>{s.tool}</code> →{' '}
                          {s.result.ok ? 'ok' : s.result.error.code}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              ))
            )}
          </div>

          <form
            onSubmit={(e: Event) => {
              e.preventDefault();
              send();
            }}
            class="flex gap-2 border-t border-stone-200 p-3"
          >
            <input
              type="text"
              data-testid="copilot-input"
              value={prompt}
              disabled={busy}
              placeholder='Ask or type e.g. "open task 2"...'
              onInput={(e: Event) => {
                prompt = (e.target as HTMLInputElement).value;
                renew();
              }}
              class="flex-1 rounded-lg border border-stone-300 px-3 py-1.5 text-sm focus:border-stone-900 focus:outline-none"
            />
            <button
              type="submit"
              data-testid="copilot-submit"
              disabled={busy}
              class="rounded-lg bg-stone-900 px-3 py-1.5 text-sm font-medium text-white hover:bg-stone-700 disabled:opacity-50"
            >
              {busy ? '...' : 'Run'}
            </button>
          </form>
        </aside>
      )}
    </div>
  );
});
