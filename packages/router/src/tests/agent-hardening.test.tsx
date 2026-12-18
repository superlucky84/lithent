import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, mount } from 'lithent';
import { act, cleanup, render } from 'lithent/test';
import { AgentScope, createAgentBridge } from 'lithent/agent';
import { Outlet, RouterProvider, createMemoryRouter } from '../index';
import {
  RouterAgent,
  connectRouterAgent,
  defineRouteAgent,
} from '../agent';
import type { RouterAgentSnapshot } from '../agent';

/**
 * docs/agent-router Phase 6 — Test Hardening (security boundaries, async races,
 * defensive snapshot sanitization, invalid names, multi-connection dispose, and leak checks).
 */

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const readSnap = (
  bridge: ReturnType<typeof createAgentBridge>,
  key = 'router'
) => bridge.getState()[key] as RouterAgentSnapshot;

describe('@lithent/router/agent — Phase 6 hardening', () => {
  it('blocks external URLs, protocol-relative URLs, javascript: URIs, and control chars in navigate and action targets', async () => {
    const actionSpy = vi.fn(() => ({ ok: true }));
    const router = createMemoryRouter(
      [
        {
          id: 'home',
          path: '/',
          action: actionSpy,
          handle: defineRouteAgent({
            actions: [
              {
                name: 'bad_target',
                description: 'Action with dynamic unsafe target',
                method: 'POST',
                confirm: false,
                params: { dest: { type: String, required: true } },
                action: args => String(args.dest),
              },
            ],
          }),
        },
        { id: 'safe', path: '/safe' },
      ],
      { initialEntries: ['/'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const conn = connectRouterAgent(router, bridge);

    const malicious = [
      '',
      '   ',
      'https://evil.example/phish',
      'http://evil.example/phish',
      '//evil.example/phish',
      '\\\\evil.example\\share',
      'javascript:alert(1)',
      'data:text/html,<script>alert(1)</script>',
      '/safe\r\nX-Injected: 1',
      '/safe\0null',
    ];

    for (const to of malicious) {
      const res = await bridge.callTool('router_navigate', { to });
      expect(res).toMatchObject({
        ok: false,
        error: { code: 'EXECUTION_ERROR', message: /Unsafe target/ },
      });
      expect(readSnap(bridge).location.pathname).toBe('/');
    }

    for (const dest of ['https://evil.example/post', '//evil.example/post']) {
      const res = await bridge.callTool('bad_target', { dest });
      expect(res).toMatchObject({
        ok: false,
        error: { code: 'EXECUTION_ERROR', message: /Unsafe target/ },
      });
    }
    expect(actionSpy).not.toHaveBeenCalled();

    conn.dispose();
    router.dispose();
  });

  it('rejects mutating actions when confirmHandler is absent, throws, or returns non-true', async () => {
    const actionSpy = vi.fn(() => ({ deleted: true }));
    const router = createMemoryRouter(
      [
        {
          id: 'item',
          path: '/items/:id',
          action: actionSpy,
          handle: defineRouteAgent({
            actions: [
              {
                name: 'remove_item',
                description: 'Remove item',
                method: 'DELETE',
              },
            ],
          }),
        },
      ],
      { initialEntries: ['/items/1'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const conn = connectRouterAgent(router, bridge);

    // 1. No handler configured -> REJECTED
    expect(await bridge.callTool('remove_item')).toMatchObject({
      ok: false,
      error: { code: 'REJECTED' },
    });

    // 2. Handler throws -> REJECTED
    bridge.setConfirmHandler(() => {
      throw new Error('Modal crashed');
    });
    expect(await bridge.callTool('remove_item')).toMatchObject({
      ok: false,
      error: { code: 'REJECTED', message: 'Modal crashed' },
    });

    // 3. Handler returns truthy non-boolean -> REJECTED (strict === true)
    bridge.setConfirmHandler(
      () => 'yes' as unknown as boolean
    );
    expect(await bridge.callTool('remove_item')).toMatchObject({
      ok: false,
      error: { code: 'REJECTED' },
    });

    expect(actionSpy).not.toHaveBeenCalled();
    conn.dispose();
    router.dispose();
  });

  it('prevents action execution if route changes or connection/router disposes while confirm is pending', async () => {
    const actionSpy = vi.fn(() => ({ wiped: true }));
    const makeRouter = async () => {
      const r = createMemoryRouter(
        [
          { id: 'home', path: '/' },
          {
            id: 'danger',
            path: '/danger',
            action: actionSpy,
            handle: defineRouteAgent({
              actions: [
                {
                  name: 'wipe_all',
                  description: 'Wipe everything',
                  method: 'DELETE',
                },
              ],
            }),
          },
        ],
        { initialEntries: ['/danger'] }
      );
      await r.ready();
      return r;
    };

    // Case A: route navigates away during pending confirm.
    const r1 = await makeRouter();
    const b1 = createAgentBridge();
    let resolveConfirm!: (ok: boolean) => void;
    b1.setConfirmHandler(
      () =>
        new Promise<boolean>(resolve => {
          resolveConfirm = resolve;
        })
    );
    const c1 = connectRouterAgent(r1, b1);

    const pendingA = b1.callTool('wipe_all');
    await r1.navigate('/');
    resolveConfirm(true);
    const resA = await pendingA;
    expect(resA.ok).toBe(false);
    expect(actionSpy).not.toHaveBeenCalled();
    c1.dispose();
    r1.dispose();

    // Case B: router disposes during pending confirm on a global action.
    const r2 = await makeRouter();
    const b2 = createAgentBridge();
    let resolveConfirm2!: (ok: boolean) => void;
    b2.setConfirmHandler(
      () =>
        new Promise<boolean>(resolve => {
          resolveConfirm2 = resolve;
        })
    );
    connectRouterAgent(r2, b2, {
      actions: [
        {
          name: 'global_wipe',
          description: 'Global wipe',
          method: 'DELETE',
          action: '/danger',
        },
      ],
    });

    const pendingB = b2.callTool('global_wipe');
    r2.dispose();
    resolveConfirm2(true);
    const resB = await pendingB;
    expect(resB.ok).toBe(false);
    expect(actionSpy).not.toHaveBeenCalled();
  });

  it('safely sanitizes circular objects, throwing getters/toJSON, BigInt, deep nesting, and large payloads', async () => {
    let getterCalls = 0;
    let toJsonCalls = 0;

    const hostile: Record<string, unknown> = {
      id: '1',
      big: 42n,
      nan: Number.NaN,
      inf: Number.POSITIVE_INFINITY,
      when: new Date('2026-12-13T00:00:00.000Z'),
      badDate: new Date('invalid'),
      map: new Map([['k', 'v']]),
      set: new Set([1, 2]),
      longStr: 'x'.repeat(700),
      bigArray: Array.from({ length: 150 }, (_, i) => i),
      err: new TypeError('boom'),
      fn: () => 'secret',
      toJSON() {
        toJsonCalls++;
        throw new Error('toJSON should never run');
      },
    };
    Object.defineProperty(hostile, 'trap', {
      enumerable: true,
      get() {
        getterCalls++;
        throw new Error('getter should never run');
      },
    });
    hostile.self = hostile;

    let deep: Record<string, unknown> = { leaf: 'end' };
    for (let i = 0; i < 10; i++) deep = { next: deep };
    hostile.deep = deep;

    const router = createMemoryRouter(
      [
        {
          id: 'hostile',
          path: '/hostile',
          loader: () => hostile,
          handle: defineRouteAgent({ exposeLoaderData: true }),
        },
        {
          id: 'bad-fn',
          path: '/bad-fn',
          loader: () => ({ a: 1 }),
          handle: defineRouteAgent({
            exposeLoaderData: () => {
              throw new Error('transform broke');
            },
          }),
        },
        {
          id: 'prim',
          path: '/prim',
          loader: () => 123,
          handle: defineRouteAgent({ exposeLoaderData: ['id'] }),
        },
      ],
      { initialEntries: ['/hostile'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const conn = connectRouterAgent(router, bridge);

    const exposed = readSnap(bridge).loaderData.hostile as Record<
      string,
      unknown
    >;
    expect(getterCalls).toBe(0);
    expect(toJsonCalls).toBe(0);
    expect(exposed.trap).toBe('[Accessor]');
    expect(exposed.self).toBe('[Circular]');
    expect(exposed.big).toBe('42n');
    expect(exposed.nan).toBe('NaN');
    expect(exposed.inf).toBe('Infinity');
    expect(exposed.when).toBe('2026-12-13T00:00:00.000Z');
    expect(exposed.badDate).toBe('Invalid Date');
    expect(exposed.map).toEqual({ Map: [['k', 'v']] });
    expect(exposed.set).toEqual({ Set: [1, 2] });
    expect((exposed.longStr as string).length).toBe(513);
    expect(exposed.err).toEqual({ name: 'TypeError', message: 'boom' });
    expect(exposed.fn).toBe('[Function]');
    expect(JSON.stringify(exposed)).not.toContain('at ');

    await router.navigate('/bad-fn');
    expect(readSnap(bridge).loaderData['bad-fn']).toBe('[Unavailable]');

    await router.navigate('/prim');
    expect(readSnap(bridge).loaderData.prim).toBeUndefined();

    conn.dispose();
    router.dispose();
  });

  it('rejects invalid tool/scope names cleanly and restores router.dispose across multiple connections', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const router = createMemoryRouter(
      [
        {
          id: 'home',
          path: '/',
          handle: defineRouteAgent({
            actions: [
              {
                name: 'bad.name',
                description: 'Invalid dot name',
                method: 'GET',
              },
              {
                name: 'good_name',
                description: 'Valid underscore name',
                method: 'GET',
              },
            ],
          }),
        },
      ],
      { initialEntries: ['/'] }
    );
    await router.ready();
    const origDispose = router.dispose;

    const bridge = createAgentBridge();
    // Invalid scopeId is skipped without registering anything.
    const badScope = connectRouterAgent(router, bridge, {
      scopeId: 'bad.scope',
    });
    expect(bridge.listTools()).toEqual([]);
    expect(bridge.getState()).toEqual({});
    badScope.dispose();

    // Two valid connections on the same router.
    const connA = connectRouterAgent(router, bridge, {
      scopeId: 'a',
      navigate: { name: 'bad nav' },
    });
    const connB = connectRouterAgent(router, bridge, { scopeId: 'b' });

    expect(bridge.listTools().map(t => t.name).sort()).toEqual([
      'a__good_name',
      'b__good_name',
      'b__router_navigate',
    ]);
    expect(warn).toHaveBeenCalled();

    // Dispose in reverse order and confirm original router.dispose is restored.
    connB.dispose();
    expect(bridge.listTools().map(t => t.name)).toEqual(['a__good_name']);
    connA.dispose();
    expect(bridge.listTools()).toEqual([]);
    expect(bridge.getState()).toEqual({});
    expect(router.dispose).toBe(origDispose);

    router.dispose();
  });

  it('leaves zero tools, state, or listeners behind across repeated RouterAgent mount/unmount cycles', async () => {
    const Root = mount(() => () => (
      <div>
        <RouterAgent />
        <Outlet />
      </div>
    ));
    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: Root,
          children: [
            {
              id: 'idx',
              index: true,
              Component: mount(() => () => <span>home</span>),
              handle: defineRouteAgent({
                actions: [
                  { name: 'ping', description: 'Ping', method: 'GET' },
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

    for (let i = 0; i < 15; i++) {
      const view = render(
        <AgentScope bridge={bridge}>
          <RouterProvider router={router} />
        </AgentScope>
      );
      expect(bridge.listTools().map(t => t.name).sort()).toEqual([
        'ping',
        'router_navigate',
      ]);
      expect(readSnap(bridge).location.pathname).toBe('/');
      view.unmount();
      expect(bridge.listTools()).toEqual([]);
      expect(bridge.getState()).toEqual({});
    }

    router.dispose();
  });

  it('blocks canonicalization bypasses, control chars, backslashes, and unsafe Path parts (H-1)', async () => {
    let submittedAction = false;
    const router = createMemoryRouter(
      [
        {
          id: 'tasks',
          path: '/tasks/:id',
          action: () => {
            submittedAction = true;
            return { ok: true };
          },
          handle: defineRouteAgent({
            actions: [
              {
                name: 'bad_search_action',
                description: 'Returns Path with control char in search',
                method: 'GET',
                action: () => ({ pathname: '/tasks/1', search: '?x=1\n2' }),
              },
              {
                name: 'bad_hash_action',
                description: 'Returns Path with backslash in hash',
                method: 'GET',
                action: () => ({ pathname: '/tasks/1', hash: '#a\\b' }),
              },
            ],
          }),
        },
        { id: 'admin', path: '/admin' },
      ],
      { initialEntries: ['/tasks/1'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const conn = connectRouterAgent(router, bridge, {
      navigate: { allowRoutes: ['/tasks/:id'] },
    });

    for (const bad of [
      './/evil.example',
      '/\\evil.example',
      '/tasks/1\x01',
      '/tasks/1\t2',
      '/tasks/../admin',
      '/tasks/..//evil.example',
      '../../admin',
    ]) {
      const res = await bridge.callTool('router_navigate', { to: bad });
      expect(res.ok, `expected "${bad}" to be rejected`).toBe(false);
    }
    expect(router.state.location.pathname).toBe('/tasks/1');

    // Valid relative navigation within allowRoutes succeeds cleanly.
    const okNav = await bridge.callTool('router_navigate', {
      to: '/tasks/1/../2',
    });
    expect(okNav.ok).toBe(true);
    expect(router.state.location.pathname).toBe('/tasks/2');

    // Path objects with control chars / backslashes in search or hash are rejected.
    const badSearch = await bridge.callTool('bad_search_action');
    expect(badSearch.ok).toBe(false);
    const badHash = await bridge.callTool('bad_hash_action');
    expect(badHash.ok).toBe(false);
    expect(submittedAction).toBe(false);

    conn.dispose();
    router.dispose();
  });

  it('prevents stale pending confirm from mutating another resource when route params change (H-2)', async () => {
    const deleted: string[] = [];
    const router = createMemoryRouter(
      [
        {
          id: 'task',
          path: '/tasks/:id',
          action: ({ params }) => {
            deleted.push(String(params.id));
            return { deleted: params.id };
          },
          handle: defineRouteAgent({
            actions: [
              {
                name: 'delete_task',
                description: 'Delete current task',
                method: 'DELETE',
              },
            ],
          }),
        },
      ],
      { initialEntries: ['/tasks/1'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    let resolveConfirm!: (ok: boolean) => void;
    bridge.setConfirmHandler(
      () =>
        new Promise<boolean>(resolve => {
          resolveConfirm = resolve;
        })
    );
    const conn = connectRouterAgent(router, bridge);

    // Start DELETE on /tasks/1, pause on confirm modal.
    const pending = bridge.callTool('delete_task', {});
    await Promise.resolve();

    // User navigates to /tasks/2 (same route.id, different param).
    await router.navigate('/tasks/2');

    // Approving the stale confirmation must NOT delete /tasks/2.
    resolveConfirm(true);
    const res = await pending;
    expect(res.ok).toBe(false);
    if (!res.ok) {
      expect(['NOT_FOUND', 'EXECUTION_ERROR']).toContain(res.error.code);
    }
    expect(deleted).toEqual([]);

    // Even navigating back to /tasks/1 cannot resurrect an already-superseded call.
    const pending2 = bridge.callTool('delete_task', {});
    await Promise.resolve();
    await router.navigate('/tasks/1');
    await router.navigate('/tasks/2');
    resolveConfirm(true);
    const res2 = await pending2;
    expect(res2.ok).toBe(false);
    expect(deleted).toEqual([]);

    conn.dispose();
    router.dispose();
  });

  it('survives hostile thrown errors and null-prototype / sparse-array / subclass-Error snapshots (H-3, M-1)', async () => {
    class SubTypeError extends TypeError {}
    const subErr = new SubTypeError('nested');
    const customNameErr = new Error('custom');
    customNameErr.name = 'CustomOwnError';

    const nullProtoData = Object.assign(Object.create(null), {
      ok: 'yes',
      hidden: 'no',
    });
    const sparse: unknown[] = [];
    sparse[1] = 'second';

    let errorGetterCalls = 0;
    const throwingMsgErr = new Error('ignored');
    Object.defineProperty(throwingMsgErr, 'message', {
      get() {
        errorGetterCalls++;
        throw new Error('boom getter');
      },
    });

    const router = createMemoryRouter(
      [
        {
          id: 'm1',
          path: '/m1',
          loader: () => ({
            nullProto: nullProtoData,
            sparse,
            subErr,
            customNameErr,
          }),
          handle: defineRouteAgent({ exposeLoaderData: true }),
        },
        {
          id: 'm1pick',
          path: '/m1pick',
          loader: () =>
            Object.assign(Object.create(null), {
              ok: 'yes',
              nested: { n: 1 },
              hidden: 'no',
            }),
          handle: defineRouteAgent({
            exposeLoaderData: ['ok', 'nested', 'nested'],
          }),
        },
        {
          id: 'errNullProto',
          path: '/err-null-proto',
          loader: () => {
            throw Object.create(null);
          },
        },
        {
          id: 'errGetter',
          path: '/err-getter',
          loader: () => {
            throw throwingMsgErr;
          },
        },
        {
          id: 'errStatusGetter',
          path: '/err-status-getter',
          loader: () => {
            throw {
              get status() {
                throw new Error('hostile status getter');
              },
            };
          },
        },
      ],
      { initialEntries: ['/m1'] }
    );
    await router.ready();

    const bridge = createAgentBridge();
    const conn = connectRouterAgent(router, bridge);

    const m1 = readSnap(bridge).loaderData.m1 as Record<string, unknown>;
    expect(m1.nullProto).toEqual({ ok: 'yes', hidden: 'no' });
    expect(m1.sparse).toEqual([null, 'second']);
    expect(m1.subErr).toEqual({ name: 'TypeError', message: 'nested' });
    expect(m1.customNameErr).toEqual({
      name: 'CustomOwnError',
      message: 'custom',
    });

    await router.navigate('/m1pick');
    expect(readSnap(bridge).loaderData.m1pick).toEqual({
      ok: 'yes',
      nested: { n: 1 },
    });

    await router.navigate('/err-null-proto');
    expect(readSnap(bridge).errors).toEqual({
      errNullProto: { message: '[Unavailable]' },
    });

    await router.navigate('/err-getter');
    expect(errorGetterCalls).toBe(0);
    expect(readSnap(bridge).errors).toEqual({
      errGetter: { message: '[Accessor]' },
    });

    await router.navigate('/err-status-getter');
    expect(readSnap(bridge).errors).toEqual({
      errStatusGetter: { message: '[Unavailable]' },
    });

    conn.dispose();
    router.dispose();
  });

  it('re-attaches RouterAgent post-commit when option props change (M-2)', async () => {
    const router = createMemoryRouter(
      [{ id: 'home', path: '/', loader: () => ({ secret: 'x', pub: 'ok' }) }],
      { initialEntries: ['/'] }
    );
    await router.ready();
    const bridge = createAgentBridge();

    let expose: Record<string, readonly string[]> | undefined;
    let trigger!: () => void;
    const Host = mount(renew => {
      trigger = renew;
      return () => (
        <div>
          <RouterAgent router={router} exposeLoaderData={expose} />
        </div>
      );
    });

    const view = render(
      <AgentScope bridge={bridge}>
        <Host />
      </AgentScope>
    );
    expect(readSnap(bridge).loaderData).toEqual({});

    await act(() => {
      expose = { home: ['pub'] };
      trigger();
    });
    expect(readSnap(bridge).loaderData).toEqual({ home: { pub: 'ok' } });

    view.unmount();
    router.dispose();
  });
});
