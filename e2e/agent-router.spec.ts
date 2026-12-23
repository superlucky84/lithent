import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test, expect, ready } from './test';
import { origin, ports } from './ports.mjs';

const FIXTURE = '/e2e/fixtures/agent-router/index.html';
const AGENT_APP = origin(ports.agentApp);

test.describe('@lithent/router/agent — dual-core browser integration (M-1..M-6)', () => {
  test('syncs route snapshots, WebMCP tools, confirm policy, and isolated sidebar router', async ({
    page,
  }, info) => {
    await ready(page, FIXTURE, info.project.name);
    await expect(page.locator('.items li')).toHaveCount(2);
    await expect(page.locator('.sidebar')).toHaveText('Help Home');

    // Initial state & WebMCP tools across main + isolated sidebar router.
    const initial = await page.evaluate(() => ({
      state: window.agentRouterFixture.bridge.getState(),
      mcp: [...window.agentRouterFixture.mcpTools.keys()].sort(),
    }));

    expect(initial.mcp).toEqual([
      'add_item',
      'router_navigate',
      'sidebar__router_navigate',
    ]);
    expect(JSON.stringify(initial.state)).not.toContain('top-secret');
    expect(JSON.stringify(initial.state)).not.toContain('never-expose');

    // Human creates an item via <Form>; agent state updates reactively.
    await page.fill('input[name="title"]', 'Human Item');
    await page.click('button[type="submit"]');
    await expect(page.locator('.items li')).toHaveCount(3);

    // Agent calls POST action without approval -> REJECTED.
    const denied = await page.evaluate(() =>
      window.agentRouterFixture.mcpTools
        .get('add_item')!
        .execute({ title: 'Blocked Item' })
    );
    expect(denied).toMatchObject({ ok: false, error: { code: 'REJECTED' } });
    await expect(page.locator('.items li')).toHaveCount(3);

    // Approve and call POST action via WebMCP -> DOM and state update.
    await page.evaluate(() => window.agentRouterFixture.setApprove(true));
    const created = await page.evaluate(() =>
      window.agentRouterFixture.mcpTools
        .get('add_item')!
        .execute({ title: 'Agent Item' })
    );
    expect(created).toMatchObject({
      ok: true,
      value: { actionData: { createdId: '4' } },
    });
    await expect(page.locator('.items li')).toHaveCount(4);

    // Navigate via WebMCP to detail route -> WebMCP swaps active route actions.
    await page.evaluate(() =>
      window.agentRouterFixture.mcpTools
        .get('router_navigate')!
        .execute({ to: '/items/4' })
    );
    await expect(page.locator('.detail-title')).toHaveText('Agent Item');
    const detailMcp = await page.evaluate(() =>
      [...window.agentRouterFixture.mcpTools.keys()].sort()
    );
    expect(detailMcp).toEqual([
      'delete_item',
      'router_navigate',
      'sidebar__router_navigate',
    ]);

    // Isolated sidebar router navigates independently without affecting main router.
    await page.evaluate(() =>
      window.agentRouterFixture.mcpTools
        .get('sidebar__router_navigate')!
        .execute({ to: '/help/faq' })
    );
    await expect(page.locator('.sidebar')).toHaveText('Help FAQ');
    await expect(page.locator('.detail-title')).toHaveText('Agent Item');

    // Disposing isolated sidebar removes only its tools & state.
    await page.evaluate(() => window.agentRouterFixture.disposeSidebar());
    const afterDispose = await page.evaluate(() => ({
      mcp: [...window.agentRouterFixture.mcpTools.keys()].sort(),
      stateKeys: Object.keys(window.agentRouterFixture.bridge.getState()),
    }));
    expect(afterDispose.mcp).toEqual(['delete_item', 'router_navigate']);
    expect(afterDispose.stateKeys).toEqual(['router']);

    // Approved DELETE redirects back to '/' and restores home tools.
    const delRes = await page.evaluate(() =>
      window.agentRouterFixture.mcpTools.get('delete_item')!.execute({})
    );
    expect(delRes).toMatchObject({
      ok: true,
      value: { location: { pathname: '/' } },
    });
    await expect(page.locator('.items li')).toHaveCount(3);
  });
});

test.describe('agent-app SSR starter template (M-1..M-5, M-7)', () => {
  test('hydrates SSR, syncs WebMCP, and runs Cmd+K Copilot + ConfirmModal end-to-end', async ({
    page,
  }, info) => {
    test.skip(
      info.project.name === 'concurrent',
      'Built template ships with the base core.'
    );

    // Inject a WebMCP document.modelContext mock before hydration runs.
    await page.addInitScript(() => {
      const tools = new Map<string, unknown>();
      (window as unknown as { __mcpTools: Map<string, unknown> }).__mcpTools =
        tools;
      (
        document as unknown as {
          modelContext: {
            registerTool: (
              t: { name: string },
              opts?: { signal?: AbortSignal }
            ) => void;
          };
        }
      ).modelContext = {
        registerTool: (tool, opts) => {
          tools.set(tool.name, tool);
          opts?.signal?.addEventListener('abort', () => {
            tools.delete(tool.name);
          });
        },
      };
    });

    const res = await page.goto(`${AGENT_APP}/`);
    expect(res?.status()).toBe(200);
    await expect(page.locator('h1')).toHaveText('Task Board');
    await expect(page.locator('[data-testid="task-list"] li')).toHaveCount(3);

    // Wait for hydration & agent bridge initialization.
    await page.waitForFunction(
      () =>
        Boolean(
          (window as unknown as { __lithentAgentBridge?: unknown })
            .__lithentAgentBridge
        )
    );

    // Verify WebMCP tools registered and internal secrets never leak into agentState.
    const initial = await page.evaluate(() => {
      const w = window as unknown as {
        __lithentAgentBridge: { getState: () => Record<string, unknown> };
        __mcpTools: Map<string, unknown>;
      };
      return {
        mcp: [...w.__mcpTools.keys()].sort(),
        stateJson: JSON.stringify(w.__lithentAgentBridge.getState()),
      };
    });
    expect(initial.mcp).toEqual(['create_task', 'router_navigate']);
    expect(initial.stateJson).not.toContain('server-only-never-exposed');
    expect(initial.stateJson).not.toContain('audit-internal');

    // Open Copilot via Cmd/Ctrl+K shortcut and create a task -> triggers ConfirmModal.
    await page.keyboard.press('Control+k');
    await expect(page.locator('[data-testid="copilot-panel"]')).toBeVisible();

    await page.fill(
      '[data-testid="copilot-input"]',
      'create task Ship agent-router E2E'
    );
    await page.click('[data-testid="copilot-submit"]');
    await expect(
      page.locator('[data-testid="agent-confirm-modal"]')
    ).toBeVisible();

    // Reject first -> list remains 3 items.
    await page.click('[data-testid="agent-confirm-reject"]');
    await expect(
      page.locator('[data-testid="agent-confirm-modal"]')
    ).toBeHidden();
    await expect(page.locator('[data-testid="task-list"] li')).toHaveCount(3);

    // Try again and Approve -> server POST action runs and list becomes 4 items.
    await page.fill(
      '[data-testid="copilot-input"]',
      'create task Ship agent-router E2E'
    );
    await page.click('[data-testid="copilot-submit"]');
    await expect(
      page.locator('[data-testid="agent-confirm-modal"]')
    ).toBeVisible();
    await page.click('[data-testid="agent-confirm-approve"]');
    await expect(page.locator('[data-testid="task-list"] li')).toHaveCount(4);
    await expect(page.locator('[data-testid="task-list"]')).toContainText(
      'Ship agent-router E2E'
    );

    // Open newly created task via Copilot -> WebMCP swaps tools to detail route.
    const createdHref = await page
      .locator('[data-testid="task-list"] a', {
        hasText: 'Ship agent-router E2E',
      })
      .getAttribute('href');
    expect(createdHref).toMatch(/^\/tasks\/\w+$/);
    const createdId = createdHref!.replace('/tasks/', '');

    await page.fill('[data-testid="copilot-input"]', `open task ${createdId}`);
    await page.click('[data-testid="copilot-submit"]');
    await expect(page).toHaveURL(`${AGENT_APP}/tasks/${createdId}`);
    await expect(page.locator('[data-testid="task-title"]')).toHaveText(
      'Ship agent-router E2E'
    );

    const detailCheck = await page.evaluate(() => {
      const w = window as unknown as {
        __lithentAgentBridge: { getState: () => Record<string, unknown> };
        __mcpTools: Map<string, unknown>;
      };
      return {
        mcp: [...w.__mcpTools.keys()].sort(),
        stateJson: JSON.stringify(w.__lithentAgentBridge.getState()),
      };
    });
    expect(detailCheck.mcp).toEqual([
      'delete_task',
      'router_navigate',
      'set_task_status',
    ]);
    expect(detailCheck.stateJson).not.toContain('audit-internal');

    // Mark done via Copilot + Approve modal -> badge updates to done.
    await page.fill('[data-testid="copilot-input"]', 'mark done');
    await page.click('[data-testid="copilot-submit"]');
    await expect(
      page.locator('[data-testid="agent-confirm-modal"]')
    ).toBeVisible();
    await page.click('[data-testid="agent-confirm-approve"]');
    await expect(page.locator('[data-testid="task-status"]')).toHaveText(
      'done'
    );

    // Delete the created task via Copilot + Approve modal -> redirects back to board with 3 tasks.
    await page.fill('[data-testid="copilot-input"]', 'delete task');
    await page.click('[data-testid="copilot-submit"]');
    await expect(
      page.locator('[data-testid="agent-confirm-modal"]')
    ).toBeVisible();
    await page.click('[data-testid="agent-confirm-approve"]');
    await expect(page).toHaveURL(`${AGENT_APP}/`);
    await expect(page.locator('[data-testid="task-list"] li')).toHaveCount(3);
  });

  test('executes OpenAI-compatible and Anthropic BYOK multi-turn tool loops against mock HTTP endpoints', async ({
    page,
  }, info) => {
    test.skip(
      info.project.name === 'concurrent',
      'Built template ships with the base core.'
    );

    const openAICalls: {
      auth?: string;
      body: Record<string, unknown>;
    }[] = [];
    const anthropicCalls: {
      apiKey?: string;
      version?: string;
      directBrowser?: string;
      body: Record<string, unknown>;
    }[] = [];

    const mockServer = createServer((req, res) => {
      res.setHeader('Access-Control-Allow-Origin', '*');
      res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
      res.setHeader(
        'Access-Control-Allow-Headers',
        'Content-Type, Authorization, x-api-key, anthropic-version, anthropic-dangerous-direct-browser-access'
      );

      if (req.method === 'OPTIONS') {
        res.writeHead(204);
        res.end();
        return;
      }

      const chunks: Buffer[] = [];
      req.on('data', c => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8')) as Record<
          string,
          unknown
        >;
        res.setHeader('Content-Type', 'application/json');

        if (req.url === '/v1/chat/completions') {
          openAICalls.push({
            auth: req.headers.authorization,
            body,
          });
          if (openAICalls.length === 1) {
            res.end(
              JSON.stringify({
                choices: [
                  {
                    message: {
                      role: 'assistant',
                      content: null,
                      tool_calls: [
                        {
                          id: 'call_bad_json',
                          type: 'function',
                          function: {
                            name: 'create_task',
                            arguments: '{not valid json',
                          },
                        },
                        {
                          id: 'call_create',
                          type: 'function',
                          function: {
                            name: 'create_task',
                            arguments: JSON.stringify({
                              title: 'BYOK OpenAI Task',
                              priority: 'high',
                            }),
                          },
                        },
                      ],
                    },
                  },
                ],
              })
            );
            return;
          }
          res.end(
            JSON.stringify({
              choices: [
                {
                  message: {
                    role: 'assistant',
                    content: 'Created BYOK OpenAI Task successfully.',
                  },
                },
              ],
            })
          );
          return;
        }

        if (req.url === '/v1/messages') {
          anthropicCalls.push({
            apiKey: String(req.headers['x-api-key'] || ''),
            version: String(req.headers['anthropic-version'] || ''),
            directBrowser: String(
              req.headers['anthropic-dangerous-direct-browser-access'] || ''
            ),
            body,
          });
          if (anthropicCalls.length === 1) {
            const system = String(body.system || '');
            const idMatch =
              /"id":"(\w+)","title":"BYOK OpenAI Task"/.exec(system);
            const taskId = idMatch?.[1] || 'missing';
            res.end(
              JSON.stringify({
                content: [
                  {
                    type: 'tool_use',
                    id: 'toolu_nav',
                    name: 'router_navigate',
                    input: { to: `/tasks/${taskId}` },
                  },
                ],
              })
            );
            return;
          }
          if (anthropicCalls.length === 2) {
            res.end(
              JSON.stringify({
                content: [
                  {
                    type: 'tool_use',
                    id: 'toolu_del',
                    name: 'delete_task',
                    input: {},
                  },
                ],
              })
            );
            return;
          }
          res.end(
            JSON.stringify({
              content: [
                {
                  type: 'text',
                  text: 'Deleted BYOK OpenAI Task and returned to board.',
                },
              ],
            })
          );
          return;
        }

        res.writeHead(404);
        res.end(JSON.stringify({ error: 'Unknown mock route' }));
      });
    });

    await new Promise<void>(resolve =>
      mockServer.listen(0, '127.0.0.1', () => resolve())
    );
    const { port } = mockServer.address() as AddressInfo;

    try {
      const res = await page.goto(`${AGENT_APP}/`);
      expect(res?.status()).toBe(200);
      await page.waitForFunction(() =>
        Boolean(
          (window as unknown as { __lithentAgentBridge?: unknown })
            .__lithentAgentBridge
        )
      );

      // Open Copilot and switch to OpenAI-compatible provider.
      await page.click('[data-testid="copilot-toggle"]');
      const panel = page.locator('[data-testid="copilot-panel"]');
      await expect(panel).toBeVisible();

      await panel.locator('#copilot-provider').selectOption('openai');
      const urlInput = panel.locator('input[type="url"]');
      const modelInput = panel.locator(
        'input[placeholder*="gpt-4o-mini"], input[placeholder*="claude"]'
      );
      const keyInput = panel.locator('input[type="password"]');

      await urlInput.fill(`http://127.0.0.1:${port}/v1/chat/completions`);
      await modelInput.fill('mock-gpt');
      await keyInput.fill('sk-test-openai');

      await page.fill(
        '[data-testid="copilot-input"]',
        'Create a BYOK task and confirm'
      );
      await page.click('[data-testid="copilot-submit"]');

      // Mutating create_task tool call pauses for approval in ConfirmModal.
      await expect(
        page.locator('[data-testid="agent-confirm-modal"]')
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="agent-confirm-modal"]')
      ).toContainText('Target route:');
      await page.click('[data-testid="agent-confirm-approve"]');

      await expect(page.locator('[data-testid="copilot-messages"]')).toContainText(
        'Created BYOK OpenAI Task successfully.'
      );
      await expect(page.locator('[data-testid="task-list"]')).toContainText(
        'BYOK OpenAI Task'
      );

      // Verify OpenAI request headers, per-turn state refresh, and invalid-JSON INVALID_PARAMS.
      expect(openAICalls).toHaveLength(2);
      expect(openAICalls[0].auth).toBe('Bearer sk-test-openai');
      expect(openAICalls[0].body.model).toBe('mock-gpt');
      const openAITurn1System = String(
        (openAICalls[0].body.messages as { content: string }[])[0].content
      );
      expect(openAITurn1System).not.toContain('server-only-never-exposed');
      const openAITurn2Msgs = openAICalls[1].body.messages as {
        role: string;
        tool_call_id?: string;
        content: string;
      }[];
      expect(openAITurn2Msgs[0].content).toContain('BYOK OpenAI Task');
      const badJsonToolMsg = openAITurn2Msgs.find(
        m => m.tool_call_id === 'call_bad_json'
      );
      expect(badJsonToolMsg?.content).toContain('INVALID_PARAMS');
      const createdToolMsg = openAITurn2Msgs.find(
        m => m.tool_call_id === 'call_create'
      );
      expect(createdToolMsg?.content).toContain('"ok":true');

      // Switch to Anthropic -> credentials/config reset cleanly; empty key is rejected client-side.
      await panel.locator('#copilot-provider').selectOption('anthropic');
      await expect(urlInput).toHaveValue('');
      await expect(modelInput).toHaveValue('');
      await expect(keyInput).toHaveValue('');

      await page.fill('[data-testid="copilot-input"]', 'Should fail without key');
      await page.click('[data-testid="copilot-submit"]');
      await expect(page.locator('[data-testid="copilot-messages"]')).toContainText(
        'Anthropic API key is required.'
      );
      expect(anthropicCalls).toHaveLength(0);

      // Run multi-turn Anthropic tool loop: router_navigate -> dynamic tool swap -> delete_task + ConfirmModal.
      await urlInput.fill(`http://127.0.0.1:${port}/v1/messages`);
      await modelInput.fill('mock-claude');
      await keyInput.fill('sk-ant-test');

      await page.fill(
        '[data-testid="copilot-input"]',
        'Open and delete BYOK OpenAI Task'
      );
      await page.click('[data-testid="copilot-submit"]');

      // Turn 1 navigates to /tasks/<id>, Turn 2 triggers ConfirmModal for delete_task.
      await expect(
        page.locator('[data-testid="agent-confirm-modal"]')
      ).toBeVisible();
      await expect(
        page.locator('[data-testid="agent-confirm-modal"]')
      ).toContainText('delete_task');
      await page.click('[data-testid="agent-confirm-approve"]');

      await expect(page.locator('[data-testid="copilot-messages"]')).toContainText(
        'Deleted BYOK OpenAI Task and returned to board.'
      );
      await expect(page).toHaveURL(`${AGENT_APP}/`);
      await expect(page.locator('[data-testid="task-list"] li')).toHaveCount(3);

      // Verify Anthropic headers, dynamic route tools on turn 2, and secret omission.
      expect(anthropicCalls).toHaveLength(3);
      expect(anthropicCalls[0].apiKey).toBe('sk-ant-test');
      expect(anthropicCalls[0].version).toBe('2023-06-01');
      expect(anthropicCalls[0].directBrowser).toBe('true');
      const turn2ToolNames = (
        anthropicCalls[1].body.tools as { name: string }[]
      )
        .map(t => t.name)
        .sort();
      expect(turn2ToolNames).toEqual([
        'delete_task',
        'router_navigate',
        'set_task_status',
      ]);
      expect(String(anthropicCalls[1].body.system)).not.toContain(
        'audit-internal'
      );

      // Confirm API keys never persist into browser storage.
      const persisted = await page.evaluate(() => ({
        local: JSON.stringify(window.localStorage),
        session: JSON.stringify(window.sessionStorage),
      }));
      expect(persisted.local).not.toContain('sk-test-openai');
      expect(persisted.local).not.toContain('sk-ant-test');
      expect(persisted.session).not.toContain('sk-test-openai');
      expect(persisted.session).not.toContain('sk-ant-test');
    } finally {
      await new Promise<void>(resolve => mockServer.close(() => resolve()));
    }
  });
});
