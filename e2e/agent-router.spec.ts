import { test, expect, ready } from './test';

const FIXTURE = '/e2e/fixtures/agent-router/index.html';
const AGENT_APP = 'http://127.0.0.1:43142';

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
});
