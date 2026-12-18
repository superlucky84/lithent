import { afterEach, describe, expect, it } from 'vitest';
import { h, mount } from 'lithent';
import { renderToString } from 'lithent/ssr';
import { cleanup, render } from 'lithent/test';
import { AgentScope, connectWebMCP, createAgentBridge } from 'lithent/agent';
import type {
  ActionConfirmContext,
  AgentBridgeEvent,
  WebMCPModelContext,
  WebMCPTool,
} from 'lithent/agent';
import {
  Outlet,
  RouterProvider,
  createMemoryRouter,
  data,
  redirect,
  submit,
} from '../index';
import {
  RouterAgent,
  connectRouterAgent,
  defineRouteAgent,
} from '../agent';
import type { RouterAgentSnapshot } from '../agent';

/**
 * docs/agent-router Phase 2: core adapter, safe state snapshots,
 * deny-by-default data exposure, isolated/scopeId routers, and dispose lifecycle.
 */

afterEach(() => {
  cleanup();
});

const readRouterState = (
  bridge: ReturnType<typeof createAgentBridge>,
  key = 'router'
) => bridge.getState()[key] as RouterAgentSnapshot;

describe('@lithent/router/agent — Phase 2 state snapshots & lifecycle', () => {
  it('publishes reactive route snapshot and keeps loaderData/actionData hidden by default (DC-2)', async () => {
    let secretCount = 0;
    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          loader: () => ({ apiKey: 'sk-secret', user: 'alice' }),
          handle: defineRouteAgent({ title: 'App' }),
          children: [
            {
              id: 'home',
              index: true,
              validateSearch: s => ({
                q: typeof s.q === 'string' ? s.q : '',
              }),
              loader: () => ({
                items: ['a', 'b'],
                internalToken: 'do-not-leak',
                version: ++secretCount,
              }),
              action: async () => ({
                saved: true,
                privateAuditId: 'audit-999',
              }),
              handle: defineRouteAgent({
                title: 'Home',
                description: 'Task list',
              }),
            },
            {
              id: 'detail',
              path: 'tasks/:id',
              loader: ({ params }) => ({
                id: params.id,
                title: `Task ${params.id}`,
                ownerEmail: 'secret@example.com',
              }),
              handle: defineRouteAgent({
                title: 'Task detail',
                exposeLoaderData: ['id', 'title'],
              }),
            },
          ],
        },
      ],
      { initialEntries: ['/?q=alpha'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const events: AgentBridgeEvent[] = [];
    bridge.subscribe(e => events.push(e));

    const conn = connectRouterAgent(router, bridge);
    const snap = readRouterState(bridge);

    expect(snap.location).toEqual({
      pathname: '/',
      search: '?q=alpha',
      hash: '',
    });
    expect(snap.navigation).toEqual({ state: 'idle' });
    expect(snap.search).toEqual({ home: { q: 'alpha' } });
    // Neither root nor home opted in to exposeLoaderData.
    expect(snap.loaderData).toEqual({});
    expect(snap.actionData).toEqual({});
    expect(snap.matches.map(m => m.id)).toEqual(['root', 'home']);
    expect(snap.availableRoutes).toEqual([
      { id: 'home', path: '/', title: 'Home', description: 'Task list' },
      { id: 'detail', path: '/tasks/:id', title: 'Task detail' },
    ]);

    // Non-opted actionData stays hidden even after submit.
    await submit(router, { title: 'x' }, { method: 'post', action: '/?index' });
    expect(readRouterState(bridge).actionData).toEqual({});

    // Navigate to detail route with allow-listed loaderData fields.
    await router.navigate('/tasks/42');
    const next = readRouterState(bridge);
    expect(next.location.pathname).toBe('/tasks/42');
    expect(next.params).toEqual({ id: '42' });
    expect(next.loaderData).toEqual({
      detail: { id: '42', title: 'Task 42' },
    });
    expect(JSON.stringify(next)).not.toContain('secret@example.com');
    expect(JSON.stringify(next)).not.toContain('sk-secret');
    expect(events.some(e => e.type === 'state-changed')).toBe(true);

    conn.dispose();
    expect(bridge.getState()).toEqual({});
    router.dispose();
  });

  it('supports adapter-level exposeLoaderData/exposeActionData overrides (boolean, keys, transform fn)', async () => {
    const router = createMemoryRouter(
      [
        {
          id: 'item',
          path: '/items/:id',
          loader: ({ params }) => ({
            id: params.id,
            name: 'Widget',
            cost: 99,
          }),
          action: async ({ request }) => {
            const fd = await request.formData();
            return { ok: true, label: String(fd.get('label')), secret: 'x' };
          },
        },
      ],
      { initialEntries: ['/items/7'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const conn = connectRouterAgent(router, bridge, {
      exposeLoaderData: {
        item: (raw, ctx) => ({
          routeId: ctx.routeId,
          label: `${(raw as { name: string }).name}#${ctx.params.id}`,
        }),
      },
      exposeActionData: {
        item: ['ok', 'label'],
      },
    });

    expect(readRouterState(bridge).loaderData).toEqual({
      item: { routeId: 'item', label: 'Widget#7' },
    });

    await submit(router, { label: 'renamed' }, { method: 'post' });
    expect(readRouterState(bridge).actionData).toEqual({
      item: { ok: true, label: 'renamed' },
    });

    conn.dispose();
    router.dispose();
  });

  it('sanitizes errors and never exposes formData during submitting navigation', async () => {
    let resolveAction!: (val: unknown) => void;
    const router = createMemoryRouter(
      [
        {
          id: 'login',
          path: '/login',
          action: () =>
            new Promise(resolve => {
              resolveAction = resolve;
            }),
        },
        {
          id: 'broken',
          path: '/broken',
          loader: () => {
            throw data({ detail: 'missing' }, { status: 404, statusText: 'Not Found' });
          },
        },
      ],
      { initialEntries: ['/login'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const conn = connectRouterAgent(router, bridge);

    const pending = submit(
      router,
      { password: 'super-secret-password' },
      { method: 'post' }
    );
    const mid = readRouterState(bridge);
    expect(mid.navigation).toEqual({
      state: 'submitting',
      pathname: '/login',
      search: '',
      formMethod: 'POST',
      formAction: '/login',
    });
    expect(JSON.stringify(mid)).not.toContain('super-secret-password');

    resolveAction({ ok: true });
    await pending;
    expect(readRouterState(bridge).navigation).toEqual({ state: 'idle' });

    await router.navigate('/broken');
    const brokenErrors = readRouterState(bridge).errors;
    expect(brokenErrors).toEqual({
      broken: {
        status: 404,
        statusText: 'Not Found',
      },
    });
    expect(JSON.stringify(brokenErrors)).not.toContain('missing');

    conn.dispose();
    router.dispose();
  });

  it('supports isolated routers via scopeId and auto-cleans up on router.dispose() (DC-4)', async () => {
    const mainRouter = createMemoryRouter([{ id: 'm', path: '/' }], {
      initialEntries: ['/'],
    });
    const widgetRouter = createMemoryRouter(
      [{ id: 'w', path: '/panel' }, { id: 'w2', path: '/panel/edit' }],
      { initialEntries: ['/panel'] }
    );
    await Promise.all([mainRouter.ready(), widgetRouter.ready()]);

    const bridge = createAgentBridge();
    const mainConn = connectRouterAgent(mainRouter, bridge);
    connectRouterAgent(widgetRouter, bridge, { scopeId: 'widget' });

    expect(Object.keys(bridge.getState()).sort()).toEqual([
      'router',
      'widget__router',
    ]);
    expect(readRouterState(bridge, 'widget__router').location.pathname).toBe(
      '/panel'
    );

    await widgetRouter.navigate('/panel/edit');
    expect(readRouterState(bridge, 'widget__router').location.pathname).toBe(
      '/panel/edit'
    );
    expect(readRouterState(bridge, 'router').location.pathname).toBe('/');

    // Disposing the isolated router removes only its state and leaves main intact.
    widgetRouter.dispose();
    expect(Object.keys(bridge.getState())).toEqual(['router']);

    // Double dispose is idempotent.
    mainConn.dispose();
    mainConn.dispose();
    expect(bridge.getState()).toEqual({});
    mainRouter.dispose();
  });

  it('RouterAgent resolves RouterProvider and AgentScope, cleans up on unmount, and renders empty in SSR', async () => {
    const Page = mount(() => () => (
      <div>
        <RouterAgent stateName="appRouter" />
        <Outlet />
      </div>
    ));
    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: Page,
          children: [{ id: 'idx', index: true, Component: mount(() => () => <span>ok</span>) }],
        },
      ],
      { initialEntries: ['/'] }
    );
    await router.ready();

    // SSR renders null with zero registrations.
    const ssrBridge = createAgentBridge();
    const html = renderToString(
      <AgentScope bridge={ssrBridge}>
        <RouterProvider router={router} />
      </AgentScope>
    );
    expect(html).toContain('<span>ok</span>');
    expect(ssrBridge.getState()).toEqual({});

    // Browser mount attaches to the nearest AgentScope and RouterProvider.
    const bridge = createAgentBridge();
    const view = render(
      <AgentScope bridge={bridge}>
        <RouterProvider router={router} />
      </AgentScope>
    );

    expect(readRouterState(bridge, 'appRouter').location.pathname).toBe('/');

    view.unmount();
    expect(bridge.getState()).toEqual({});
    router.dispose();
  });
});

describe('@lithent/router/agent — Phase 3 navigate, route actions, confirm & WebMCP', () => {
  it('registers router_navigate with route introspection and enforces allowRoutes (DC-3, DC-5)', async () => {
    const router = createMemoryRouter(
      [
        {
          id: 'home',
          path: '/',
          handle: defineRouteAgent({ title: 'Board' }),
        },
        {
          id: 'task',
          path: '/tasks/:id',
          handle: defineRouteAgent({ title: 'Task Detail' }),
        },
        {
          id: 'admin',
          path: '/admin',
          handle: defineRouteAgent({ title: 'Admin' }),
        },
      ],
      { initialEntries: ['/'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const conn = connectRouterAgent(router, bridge, {
      navigate: {
        allowRoutes: ['/', '/tasks/:id'],
      },
    });

    const navTool = bridge.listTools().find(t => t.name === 'router_navigate');
    expect(navTool).toBeDefined();
    expect(navTool?.description).toContain('/tasks/:id');
    expect(navTool?.description).not.toContain('/admin');

    const ok = await bridge.callTool('router_navigate', {
      to: '/tasks/9?tab=notes',
    });
    expect(ok).toEqual({
      ok: true,
      value: {
        location: { pathname: '/tasks/9', search: '?tab=notes', hash: '' },
        params: { id: '9' },
        errors: null,
      },
    });
    expect(readRouterState(bridge).location.pathname).toBe('/tasks/9');

    // Disallowed route is rejected.
    const blocked = await bridge.callTool('router_navigate', { to: '/admin' });
    expect(blocked).toMatchObject({
      ok: false,
      error: { code: 'EXECUTION_ERROR', message: /not allowed/ },
    });
    expect(readRouterState(bridge).location.pathname).toBe('/tasks/9');

    conn.dispose();
    expect(bridge.listTools()).toEqual([]);
    router.dispose();
  });

  it('dynamically registers opt-in route actions, enforces confirm for mutations, and runs submit() (DC-3, RQ-4, RQ-5)', async () => {
    const items = [
      { id: '1', title: 'Initial', done: false, secret: 'internal' },
    ];
    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          children: [
            {
              id: 'home',
              index: true,
              loader: () => ({ items: items.map(i => ({ ...i })) }),
              action: async ({ request }) => {
                const fd = await request.formData();
                const title = String(fd.get('title') || '');
                const next = {
                  id: String(items.length + 1),
                  title,
                  done: false,
                  secret: 'hidden',
                };
                items.push(next);
                return { createdId: next.id, rawSecret: 'never-expose' };
              },
              handle: defineRouteAgent({
                title: 'Board',
                exposeLoaderData: raw => ({
                  count: (raw as { items: unknown[] }).items.length,
                }),
                exposeActionData: ['createdId'],
                actions: [
                  {
                    name: 'create_task',
                    description: 'Create a new task',
                    method: 'POST',
                    params: {
                      title: { type: String, required: true },
                    },
                  },
                ],
              }),
            },
            {
              id: 'detail',
              path: 'tasks/:id',
              loader: ({ params }) =>
                items.find(i => i.id === params.id) || null,
              action: async ({ params, request }) => {
                if (request.method === 'DELETE') {
                  const idx = items.findIndex(i => i.id === params.id);
                  if (idx >= 0) items.splice(idx, 1);
                  return redirect('/');
                }
                const fd = await request.formData();
                const target = items.find(i => i.id === params.id);
                if (target) target.done = fd.get('done') === 'true';
                return { updated: true };
              },
              handle: defineRouteAgent({
                title: 'Detail',
                exposeLoaderData: ['id', 'title', 'done'],
                actions: [
                  {
                    name: 'toggle_task',
                    description: 'Toggle task completion',
                    method: 'PATCH',
                    confirm: false,
                    params: { done: { type: Boolean, required: true } },
                  },
                  {
                    name: 'delete_task',
                    description: 'Delete the current task',
                    method: 'DELETE',
                  },
                ],
              }),
            },
          ],
        },
      ],
      { initialEntries: ['/'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const confirmCalls: ActionConfirmContext[] = [];
    let approve = false;
    bridge.setConfirmHandler(ctx => {
      confirmCalls.push(ctx);
      return approve;
    });

    const conn = connectRouterAgent(router, bridge);

    // Home route actions active; detail route actions not registered yet.
    expect(bridge.listTools().map(t => t.name).sort()).toEqual([
      'create_task',
      'router_navigate',
    ]);
    expect(
      bridge.listTools().find(t => t.name === 'create_task')?.requiresConfirm
    ).toBe(true);

    // Unapproved POST mutation is rejected without running action.
    const rejected = await bridge.callTool('create_task', { title: 'Blocked' });
    expect(rejected).toMatchObject({
      ok: false,
      error: { code: 'REJECTED' },
    });
    expect(items).toHaveLength(1);
    expect(confirmCalls).toHaveLength(1);
    expect(confirmCalls[0]).toMatchObject({
      name: 'create_task',
      args: { title: 'Blocked' },
    });

    // Approved POST mutation runs route action, revalidates loader, and exposes only allow-listed actionData.
    approve = true;
    const created = await bridge.callTool('create_task', { title: 'Ship it' });
    expect(created).toEqual({
      ok: true,
      value: {
        location: { pathname: '/', search: '', hash: '' },
        params: {},
        errors: null,
        actionData: { createdId: '2' },
      },
    });
    expect(items).toHaveLength(2);
    expect(readRouterState(bridge).loaderData).toEqual({ home: { count: 2 } });

    // Navigate to detail: home actions unregister, detail actions register.
    await bridge.callTool('router_navigate', { to: '/tasks/2' });
    expect(bridge.listTools().map(t => t.name).sort()).toEqual([
      'delete_task',
      'router_navigate',
      'toggle_task',
    ]);

    // Explicit confirm: false skips approval even on PATCH.
    approve = false;
    const toggled = await bridge.callTool('toggle_task', { done: true });
    expect(toggled).toMatchObject({ ok: true });
    expect(readRouterState(bridge).loaderData).toEqual({
      detail: { id: '2', title: 'Ship it', done: true },
    });

    // DELETE still requires confirm by default.
    const delDenied = await bridge.callTool('delete_task');
    expect(delDenied).toMatchObject({
      ok: false,
      error: { code: 'REJECTED' },
    });
    expect(items).toHaveLength(2);

    // Approved DELETE redirects back to '/' and swaps tools back.
    approve = true;
    const delOk = await bridge.callTool('delete_task');
    expect(delOk).toEqual({
      ok: true,
      value: {
        location: { pathname: '/', search: '', hash: '' },
        params: {},
        errors: null,
      },
    });
    expect(items).toHaveLength(1);
    expect(bridge.listTools().map(t => t.name).sort()).toEqual([
      'create_task',
      'router_navigate',
    ]);

    conn.dispose();
    router.dispose();
  });

  it('syncs active route tools and lazy route actions with connectWebMCP', async () => {
    const router = createMemoryRouter(
      [
        {
          id: 'home',
          path: '/',
          handle: defineRouteAgent({
            actions: [
              {
                name: 'home_ping',
                description: 'Ping home',
                method: 'GET',
              },
            ],
          }),
        },
        {
          id: 'lazy',
          path: '/lazy',
          lazy: async () => ({
            action: async () => ({ ok: true }),
            handle: defineRouteAgent({
              exposeActionData: true,
              actions: [
                {
                  name: 'lazy_save',
                  description: 'Save from lazy route',
                  method: 'POST',
                  confirm: false,
                },
              ],
            }),
          }),
        },
      ],
      { initialEntries: ['/'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const mcpTools = new Map<string, WebMCPTool>();
    const target: WebMCPModelContext = {
      registerTool: (tool, options) => {
        mcpTools.set(tool.name, tool);
        options?.signal?.addEventListener('abort', () => {
          mcpTools.delete(tool.name);
        });
      },
    };

    const stopMcp = connectWebMCP(bridge, { target });
    const conn = connectRouterAgent(router, bridge);

    expect([...mcpTools.keys()].sort()).toEqual([
      'home_ping',
      'router_navigate',
    ]);

    // Navigate via WebMCP tool to a lazy route -> lazy route action appears automatically.
    await mcpTools.get('router_navigate')!.execute({ to: '/lazy' });
    expect([...mcpTools.keys()].sort()).toEqual([
      'lazy_save',
      'router_navigate',
    ]);

    const res = await mcpTools.get('lazy_save')!.execute({});
    expect(res).toEqual({
      ok: true,
      value: {
        location: { pathname: '/lazy', search: '', hash: '' },
        params: {},
        errors: null,
        actionData: { ok: true },
      },
    });

    conn.dispose();
    expect([...mcpTools.keys()]).toEqual([]);
    stopMcp();
    router.dispose();
  });

  it('supports global options.actions and disabling router_navigate', async () => {
    const calls: string[] = [];
    const router = createMemoryRouter(
      [
        {
          id: 'home',
          path: '/',
          action: async ({ request }) => {
            const fd = await request.formData();
            calls.push(String(fd.get('note')));
            return { saved: true };
          },
        },
        { id: 'other', path: '/other' },
      ],
      { initialEntries: ['/other'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    bridge.setConfirmHandler(() => true);
    const conn = connectRouterAgent(router, bridge, {
      navigate: false,
      actions: [
        {
          name: 'quick_note',
          description: 'Post a note to home',
          action: '/',
          method: 'POST',
          params: { note: { type: String, required: true } },
        },
      ],
    });

    expect(bridge.listTools().map(t => t.name)).toEqual(['quick_note']);
    const res = await bridge.callTool('quick_note', { note: 'hello' });
    expect(res).toMatchObject({ ok: true });
    expect(calls).toEqual(['hello']);

    conn.dispose();
    router.dispose();
  });
});
