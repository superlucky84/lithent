// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as lithentCore from 'lithent';
import {
  componentMap,
  h,
  lmount,
  mount,
  nextTick,
  render,
  useRenew,
} from 'lithent';
import type { WDom } from 'lithent';
import {
  AgentScope,
  createAgentBridge,
  registerAgentState,
  registerAgentTool,
} from 'lithent/agent';
import type { AgentBridge } from 'lithent/agent';
import {
  Form,
  Links,
  Meta,
  NavLink,
  Outlet,
  RouterProvider,
  Scripts,
  ScrollRestoration,
  createMemoryRouter,
  useBlocker,
  useFetcher,
  useViewTransitionState,
} from '../index';
import type { Blocker } from '../blocker';
import { routerInternals } from '../router';
import { RouterAgent, connectRouterAgent } from '../agent';
import { RouterDevtools } from '../devtools';
import {
  LithentAxtape,
  connectLithentAxtape,
  type LithentAxtapeAdapter,
  type LithentAxtapeConnection,
} from '../axtape';

describe('@lithent/router/axtape (#182)', () => {
  const cleanups: Array<() => void> = [];

  const mountDom = (vdom: ReturnType<typeof h>) => {
    const el = document.createElement('div');
    document.body.appendChild(el);
    const unmount = render(vdom, el);
    cleanups.push(() => {
      unmount();
      el.remove();
    });
    return el;
  };

  afterEach(() => {
    while (cleanups.length > 0) {
      cleanups.pop()!();
    }
    delete (window as unknown as Record<string, unknown>).__AXTAPE__;
    delete (window as unknown as Record<string, unknown>).__LITHENT_AXTAPE__;
    vi.restoreAllMocks();
  });

  it('automatically traces mount/lmount renew() including pre-mounted components and restores componentMap.set/get on dispose', async () => {
    let bumpPreMounted: (() => void) | undefined;
    const PreMounted = mount(function PreMountedCounter(renew) {
      let n = 0;
      bumpPreMounted = () => {
        n += 1;
        renew();
      };
      return () => h('span', { id: 'pre' }, String(n));
    });

    // Mount BEFORE connecting axtape (Critical #1 regression: simulates post-render connect)
    const preHost = mountDom(h(PreMounted, {}));

    const conn = connectLithentAxtape({ autoRegister: false });
    cleanups.push(() => conn.dispose());

    let bumpManual: (() => void) | undefined;
    let bumpLight: (() => void) | undefined;

    const ManualCounter = mount(function ManualCounter(renew) {
      let n = 0;
      bumpManual = () => {
        n += 1;
        renew();
      };
      return () => h('span', { id: 'manual' }, String(n));
    });

    const LightCounter = lmount(function LightCounter() {
      const renew = useRenew();
      let n = 0;
      bumpLight = () => {
        n += 1;
        renew();
      };
      return () => h('span', { id: 'light' }, String(n));
    });

    const host = mountDom(
      h('div', {}, h(ManualCounter, {}), h(LightCounter, {}))
    );

    bumpPreMounted!();
    bumpManual!();
    bumpLight!();
    await nextTick();

    expect(preHost.querySelector('#pre')?.textContent).toBe('1');
    expect(host.querySelector('#manual')?.textContent).toBe('1');
    expect(host.querySelector('#light')?.textContent).toBe('1');

    const trace = conn.adapter.captureTurnTrace();
    const names = trace.recentRenews.map(r => r.component);
    expect(names).toContain('PreMountedCounter');
    expect(names).toContain('ManualCounter');
    expect(names).toContain('LightCounter');
    expect(trace.recentRenews.every(r => r.reason.length > 0)).toBe(true);

    // Dispose must restore both componentMap.set and componentMap.get cleanly
    conn.dispose();
    expect(Object.prototype.hasOwnProperty.call(componentMap, 'set')).toBe(
      false
    );
    expect(Object.prototype.hasOwnProperty.call(componentMap, 'get')).toBe(
      false
    );

    // Renewing after dispose incurs no further tracing
    const beforeLen = conn.adapter.captureTurnTrace().recentRenews.length;
    bumpManual!();
    await nextTick();
    expect(conn.adapter.captureTurnTrace().recentRenews.length).toBe(beforeLen);
  });

  it('tells the code of the app that asked for a redraw', async () => {
    const conn = connectLithentAxtape({ autoRegister: false });
    cleanups.push(() => conn.dispose());
    let redraw = () => {};
    const Counter = mount(renew => {
      redraw = renew;
      return () => h('span', {});
    });
    mountDom(h(Counter, {}));
    const lastReason = () =>
      conn.adapter.captureTurnTrace().recentRenews.at(-1)?.reason;

    function addOne() {
      redraw();
    }
    addOne();
    expect(lastReason()).toMatch(/^addOne \(\/.*\/axtape\.test\.tsx\)$/);

    // As Chrome gives it for the dev server of Vite.
    const origin = 'http://localhost:5173';
    const bundled = `
    at ${origin}/node_modules/.vite/deps/lithent-BqbE7Rch.js?v=1:488:14
    at f (${origin}/node_modules/.vite/deps/lithent_helper.js?v=1:64:185)`;
    const stackOf = vi.spyOn(Error, 'captureStackTrace');
    for (const [frame, reason] of [
      [`at update (${origin}/src/cart.ts:9:3)`, 'update (/src/cart.ts)'],
      [`at async load (${origin}/src/a.ts?t=1:9:3)`, 'load (/src/a.ts)'],
      [`at ${origin}/src/Promo.tsx:138:17`, '/src/Promo.tsx'],
      [
        `at HTMLInputElement.onInput (${origin}/src/a.tsx:1:3)`,
        'HTMLInputElement.onInput (/src/a.tsx)',
      ],
      [
        `at HTMLFormElement.<anonymous> (${origin}/src/a.tsx:1:3)`,
        '/src/a.tsx',
      ],
      ['at Array.forEach (<anonymous>)', 'renew()'],
    ] as const) {
      stackOf.mockImplementation(target => {
        (target as { stack?: string }).stack = `Error${bundled}\n    ${frame}`;
      });
      addOne();
      expect(lastReason()).toBe(reason);
    }
  });

  it('names the components of the router', async () => {
    const Home = mount(() => () => h('p', {}, 'home'));
    const router = createMemoryRouter([
      {
        path: '/',
        Component: mount(
          () => () => h('nav', {}, h(NavLink, { to: '/a' }), h(Outlet, {}))
        ),
        children: [{ path: 'a', Component: Home }],
      },
    ]);
    const conn = connectLithentAxtape({ router, autoRegister: false });
    cleanups.push(() => {
      conn.dispose();
      router.dispose();
    });
    mountDom(h(RouterProvider, { router }));
    await router.navigate('/a');
    await nextTick();
    const names = conn.adapter
      .captureTurnTrace()
      .recentRenews.map(renew => renew.component);
    expect(names).toEqual(
      expect.arrayContaining(['RouterProvider', 'NavLink'])
    );
    expect(names).not.toContain('Anonymous');
  });

  it('names every other component of the router as well', async () => {
    const Page = mount(() => {
      const fetcher = useFetcher();
      return () =>
        h(
          'main',
          {},
          h(Meta, {}),
          h(Links, {}),
          h(Scripts, {}),
          h(ScrollRestoration, {}),
          h(Form, { action: '/' }),
          h(fetcher.Form, { action: '/' }),
          h(RouterDevtools, {}),
          h(RouterAgent, {})
        );
    });
    const router = createMemoryRouter([{ path: '/', Component: Page }]);
    const conn = connectLithentAxtape({ router, autoRegister: false });
    cleanups.push(() => {
      conn.dispose();
      router.dispose();
    });
    const page = h(RouterProvider, { router });
    mountDom(page);
    await nextTick();

    const redraw = (node: WDom) => {
      (node.children ?? []).forEach(redraw);
      if (node.compKey) lithentCore.componentMap.get(node.compKey)?.up();
    };
    redraw(page as WDom);
    await nextTick();
    const names = conn.adapter
      .captureTurnTrace()
      .recentRenews.map(renew => renew.component);
    expect(names).toEqual(
      expect.arrayContaining([
        'Meta',
        'Links',
        'Scripts',
        'ScrollRestoration',
        'Form',
        'FetcherForm',
        'RouterDevtools',
        'RouterAgent',
      ])
    );
  });

  it('waitForStable awaits async navigation, in-flight fetchers, blocker.proceed(), viewTransition (coexisting with useViewTransitionState), and ScrollRestoration', async () => {
    let resolveLoader: ((value: unknown) => void) | undefined;
    let resolveFetcher: ((value: unknown) => void) | undefined;
    let triggerFetch: (() => void) | undefined;
    let activeBlocker: Blocker | undefined;
    let shouldBlock = false;

    const scrollSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    const Home = mount(() => {
      const fetcher = useFetcher();
      const vt = useViewTransitionState('/slow');
      activeBlocker = useBlocker(() => shouldBlock);
      triggerFetch = () => {
        fetcher.load('/api');
      };
      return () =>
        h(
          'div',
          { id: 'home', 'data-vt': String(vt.value) },
          `home:${fetcher.state}`
        );
    });

    const Slow = mount(() => () => h('div', { id: 'slow' }, 'slow'));

    const Layout = mount(
      () => () => h('div', {}, h(Outlet, {}), h(ScrollRestoration, {}))
    );

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: Layout,
          children: [
            { id: 'home', index: true, Component: Home },
            {
              id: 'slow',
              path: 'slow',
              loader: () =>
                new Promise(resolve => {
                  resolveLoader = resolve;
                }),
              Component: Slow,
            },
            {
              id: 'api',
              path: 'api',
              loader: () =>
                new Promise(resolve => {
                  resolveFetcher = resolve;
                }),
            },
          ],
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => router.dispose());

    const conn = connectLithentAxtape({ router, autoRegister: false });
    cleanups.push(() => conn.dispose());

    const host = mountDom(h(RouterProvider, { router }));
    await router.ready();
    await nextTick();

    // 1. In-flight fetcher blocks waitForStable and reports exact pending fetcher on timeout
    triggerFetch!();
    await nextTick();
    const timedOut = await conn.waitForStable(60);
    expect(timedOut.settled).toBe(false);
    expect(timedOut.pending?.fetchers?.length).toBe(1);
    expect(timedOut.reason).toContain('fetchers=1');

    const waitFetch = conn.waitForStable(1000);
    resolveFetcher!({ ok: true });
    expect((await waitFetch).settled).toBe(true);

    // 2. Blocker blocked -> proceed() -> async loader + viewTransition (data-vt false -> true -> false)
    let finishVt: (() => void) | undefined;
    const origStartVt = (document as unknown as Record<string, unknown>)
      .startViewTransition;
    (document as unknown as Record<string, unknown>).startViewTransition = (
      cb: () => Promise<void>
    ) => {
      void cb();
      return {
        finished: new Promise<void>(resolve => {
          finishVt = resolve;
        }),
      };
    };
    cleanups.push(() => {
      if (origStartVt === undefined) {
        delete (document as unknown as Record<string, unknown>)
          .startViewTransition;
      } else {
        (document as unknown as Record<string, unknown>).startViewTransition =
          origStartVt;
      }
    });

    expect(host.querySelector('#home')?.getAttribute('data-vt')).toBe('false');

    shouldBlock = true;
    void router.navigate('/slow', { viewTransition: true });
    await nextTick();
    expect(activeBlocker?.state).toBe('blocked');
    const blockedRes = await conn.waitForStable(200);
    expect(blockedRes.settled).toBe(true);
    expect(blockedRes.blocked).toBe(true);

    // Calling blocker.proceed() moves blocker to 'proceeding' and starts async /slow loader
    activeBlocker!.proceed();
    await nextTick();
    const proceedingPending = await conn.waitForStable(50);
    expect(proceedingPending.settled).toBe(false);
    expect(proceedingPending.pending?.navigationState).toBe('loading');

    // Resolve loader -> viewTransition becomes active & useViewTransitionState sees true
    resolveLoader!({ ready: true });
    await nextTick();
    await Promise.resolve();

    const vtPending = await conn.waitForStable(50);
    expect(vtPending.settled).toBe(false);
    expect(vtPending.pending?.viewTransitionActive).toBe(true);

    const waitVtDone = conn.waitForStable(1000);
    finishVt!();
    const settledVt = await waitVtDone;
    expect(settledVt.settled).toBe(true);
    expect(scrollSpy).toHaveBeenCalled();

    // Verify internals.v chain remains intact after conn.dispose()
    conn.dispose();
    expect(typeof routerInternals.get(router)?.v).toBe('function');
  });

  it('executes semantic actions with causal traces (router transition, actionData, agentStateDiff, confirm, readOnly, and accurate blockerIntercepted)', async () => {
    let blockNav = false;

    const Home = mount(function HomeView() {
      useBlocker(() => blockNav);
      return () => h('div', { id: 'home' }, 'Home');
    });

    const Items = mount(function ItemsView() {
      return () => h('div', { id: 'items' }, 'Items');
    });

    const router = createMemoryRouter(
      [
        {
          id: 'home',
          path: '/',
          Component: Home,
        },
        {
          id: 'items',
          path: '/items',
          action: async ({ request }) => {
            const fd = await request.formData();
            return { created: fd.get('title') };
          },
          Component: Items,
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => router.dispose());

    const bridge = createAgentBridge();
    let count = 0;
    const stopState = registerAgentState(bridge, 'counter', () => ({ count }));
    const stopInc = registerAgentTool(bridge, {
      name: 'increment',
      description: 'Increment counter',
      run: () => {
        count += 1;
        return { count };
      },
    });
    const stopDanger = registerAgentTool(bridge, {
      name: 'delete_all',
      description: 'Dangerous confirmed action',
      confirm: true,
      run: () => ({ deleted: true }),
    });
    const routerConn = connectRouterAgent(router, bridge, {
      exposeActionData: { items: true },
      actions: [
        {
          name: 'create_item',
          description: 'Create an item',
          routeId: 'items',
          action: '/items',
          method: 'POST',
          confirm: false,
          params: { title: { type: String, required: true } },
        },
      ],
    });
    cleanups.push(() => {
      routerConn.dispose();
      stopState();
      stopInc();
      stopDanger();
      bridge.dispose();
    });

    const conn = connectLithentAxtape({
      router,
      bridge,
      autoRegister: false,
    });
    cleanups.push(() => conn.dispose());

    mountDom(h(RouterProvider, { router }));
    await router.ready();
    await nextTick();

    // 1. State diff on semantic action
    const incRes = await conn.callSemanticAction('increment');
    expect(incRes.result.ok).toBe(true);
    expect(incRes.trace.settled).toBe(true);
    expect(incRes.trace.agentStateDiff?.changed.counter).toEqual({
      before: { count: 0 },
      after: { count: 1 },
    });

    // 2. Respects confirm policy (unapproved -> REJECTED)
    const unapproved = await conn.callSemanticAction('delete_all');
    expect(unapproved.result.ok).toBe(false);
    if (!unapproved.result.ok) {
      expect(unapproved.result.error.code).toBe('REJECTED');
    }

    // 3. Respects readOnly mode
    const readOnlyRes = await conn.callSemanticAction(
      'increment',
      {},
      { readOnly: true }
    );
    expect(readOnlyRes.result.ok).toBe(false);
    expect(count).toBe(1);

    // 4. Blocker interception does not hang and flags blockerIntercepted: true
    blockNav = true;
    const blockedNav = await conn.callSemanticAction('router_navigate', {
      to: '/items',
    });
    expect(blockedNav.trace.settled).toBe(true);
    expect(blockedNav.trace.blocked).toBe(true);
    expect(blockedNav.trace.router?.blockerIntercepted).toBe(true);
    expect(blockedNav.trace.router?.navigated).toBe(false);
    expect(blockedNav.trace.router?.blockers[0]?.destination).toBe('/items');

    // Warning #1 regression: unrelated action while old blocker remains blocked must NOT report blockerIntercepted: true
    const unrelatedWhileBlocked = await conn.callSemanticAction('increment');
    expect(unrelatedWhileBlocked.result.ok).toBe(true);
    expect(unrelatedWhileBlocked.trace.router?.blockerIntercepted).toBe(false);

    // 5. Unblock -> navigate to /items & run mutating route action -> captures navigation + actionData
    blockNav = false;
    const unblockedNav = await conn.callSemanticAction('router_navigate', {
      to: '/items',
    });
    expect(unblockedNav.result.ok).toBe(true);
    expect(unblockedNav.trace.router?.before).toBe('/');
    expect(unblockedNav.trace.router?.after).toBe('/items');
    expect(unblockedNav.trace.router?.navigated).toBe(true);
    expect(unblockedNav.trace.router?.blockerIntercepted).toBe(false);

    const created = await conn.callSemanticAction('create_item', {
      title: 'Tape',
    });
    expect(created.result.ok).toBe(true);
    expect(created.trace.router?.after).toBe('/items');
    expect(created.trace.router?.actionData).toEqual({
      items: { created: 'Tape' },
    });
    expect(conn.getLatestTrace()?.tool?.name).toBe('create_item');
    expect(conn.adapter.captureTurnTrace().lastTurnTrace?.tool?.name).toBe(
      'create_item'
    );
  });

  it('counts redraws from the start of the tape, also the ones before axtape was there', async () => {
    let renew = () => {};
    const Counter = mount(function Counter(renewCounter) {
      renew = renewCounter;
      return () => h('p', {});
    });
    mountDom(h(Counter, {}));
    const bridge = createAgentBridge();
    registerAgentTool(bridge, {
      name: 'count',
      description: 'Redraws the counter',
      run: () => renew(),
    });

    // Also for an app that registers the adapter by itself.
    const conn = connectLithentAxtape({ bridge, autoRegister: false });
    cleanups.push(() => conn.dispose());
    const connectedAt = Date.now();
    await conn.callSemanticAction('count');
    const times = () =>
      conn.adapter.captureTurnTrace().recentRenews.map(({ t }) => t);
    const [before] = times();
    expect(before).toBeLessThan(1000);

    const early = conn.adapter.captureTurnTrace();

    // The tape began five seconds before the adapter connected.
    (window as unknown as Record<string, unknown>).__AXTAPE__ = {
      observer: { startTime: connectedAt - 5000 },
    };
    // The trace of the call has the same redraw.
    const [inCall] = conn.getLatestTrace()!.renews;
    expect(inCall.t).toBeGreaterThan(before + 4900);
    expect(inCall.t).toBeLessThan(before + 5100);
    expect(times()).toEqual([inCall.t]);
    // What was handed out stays as it was.
    expect(early.recentRenews[0].t).toBe(before);
    expect(early.lastTurnTrace!.renews[0].t).toBe(before);

    renew();
    expect(times()).toHaveLength(2);
    expect(times()[1]).toBeGreaterThanOrEqual(times()[0]);
    expect(times()[1]).toBeLessThan(Date.now() - connectedAt + 5100);
  });

  it('declarative <LithentAxtape /> traces initial-tree sibling renew(), supports delayed window.__AXTAPE__ registration, and cleans up on unmount', async () => {
    const registered: LithentAxtapeAdapter[] = [];
    const unregistered: string[] = [];

    const bridge = createAgentBridge();
    const stopScopedTool = registerAgentTool(bridge, {
      name: 'scoped_ping',
      description: 'Ping scoped bridge',
      run: () => ({ pong: true }),
    });

    let triggerSiblingRenew: (() => void) | undefined;
    const SiblingWidget = mount(function InitialSibling(renew) {
      let clicks = 0;
      triggerSiblingRenew = () => {
        clicks += 1;
        renew();
      };
      return () => h('span', { id: 'sib' }, String(clicks));
    });

    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: mount(
            () => () => h('div', {}, h(SiblingWidget, {}), h(LithentAxtape, {}))
          ),
        },
      ],
      { initialEntries: ['/'] }
    );
    cleanups.push(() => {
      stopScopedTool();
      router.dispose();
      bridge.dispose();
    });

    const el = document.createElement('div');
    document.body.appendChild(el);
    let unmounted = false;
    const unmount = render(
      h(AgentScope, { bridge }, h(RouterProvider, { router })),
      el
    );
    cleanups.push(() => {
      if (!unmounted) {
        unmounted = true;
        unmount();
        el.remove();
      }
    });
    await router.ready();
    await nextTick();

    // Delayed window.__AXTAPE__ arrival (simulates <script defer> loading after mount)
    (window as unknown as Record<string, unknown>).__AXTAPE__ = {
      registerAdapter(adapter: LithentAxtapeAdapter) {
        registered.push(adapter);
        return () => unregistered.push(adapter.name);
      },
    };
    await new Promise(r => setTimeout(r, 80));

    expect(registered.length).toBe(1);
    expect(registered[0]?.name).toBe('lithent');
    const handle = (
      window as unknown as { __LITHENT_AXTAPE__?: LithentAxtapeConnection }
    ).__LITHENT_AXTAPE__;
    expect(handle?.active).toBe(true);
    expect(handle?.router).toBe(router);

    // Critical #1 regression: InitialSibling mounted BEFORE <LithentAxtape /> mountCallback MUST be traced
    triggerSiblingRenew!();
    await nextTick();
    expect(el.querySelector('#sib')?.textContent).toBe('1');
    expect(
      handle!.adapter.captureTurnTrace().recentRenews.map(r => r.component)
    ).toContain('InitialSibling');

    const ping = await handle!.callSemanticAction('scoped_ping');
    expect(ping.result).toEqual({ ok: true, value: { pong: true } });

    unmounted = true;
    unmount();
    el.remove();
    expect(unregistered).toEqual(['lithent']);
    expect(
      (window as unknown as Record<string, unknown>).__LITHENT_AXTAPE__
    ).toBeUndefined();
  });

  it('hardening: prod no-op, global handle stack restoration, dispose during waitForStable, maxRenews wraparound, NODE_ENV-less router.dispose, and raw circular/NaN/BigInt/throwing-getter diffAgentState', async () => {
    // 1. Production guard returns no-op without mutating window or componentMap
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    try {
      const prodConn = connectLithentAxtape();
      expect(prodConn.active).toBe(false);
      expect(
        (window as unknown as Record<string, unknown>).__LITHENT_AXTAPE__
      ).toBeUndefined();
      expect(Object.prototype.hasOwnProperty.call(componentMap, 'set')).toBe(
        false
      );
      expect(Object.prototype.hasOwnProperty.call(componentMap, 'get')).toBe(
        false
      );
      const denied = await prodConn.callSemanticAction('anything');
      expect(denied.result.ok).toBe(false);
    } finally {
      process.env.NODE_ENV = prevEnv;
    }

    // 2. Out-of-order dispose restores previous global handle & componentMap.set/get
    const router = createMemoryRouter(
      [
        {
          id: 'root',
          path: '/',
          Component: mount(() => () => h('div', {}, 'hi')),
        },
        {
          id: 'never',
          path: '/never',
          loader: () => new Promise(() => {}),
          Component: mount(() => () => h('div', {}, 'never')),
        },
      ],
      { initialEntries: ['/'] }
    );
    const c1 = connectLithentAxtape({
      router,
      autoRegister: false,
      exposeGlobalHandle: true,
    });
    const c2 = connectLithentAxtape({
      router,
      autoRegister: false,
      exposeGlobalHandle: true,
    });
    const win = window as unknown as {
      __LITHENT_AXTAPE__?: LithentAxtapeConnection;
    };
    expect(win.__LITHENT_AXTAPE__).toBe(c2);
    c2.dispose();
    // Restores c1 rather than deleting global handle while c1 is active
    expect(win.__LITHENT_AXTAPE__).toBe(c1);

    // Warning #4 regression: disposing during an active waitForStable resolves immediately with settled: true
    void router.navigate('/never');
    await nextTick();
    const waitDuringDispose = c1.waitForStable(5000);
    c1.dispose();
    expect((await waitDuringDispose).settled).toBe(true);
    expect(win.__LITHENT_AXTAPE__).toBeUndefined();
    expect(Object.prototype.hasOwnProperty.call(componentMap, 'set')).toBe(
      false
    );
    expect(Object.prototype.hasOwnProperty.call(componentMap, 'get')).toBe(
      false
    );

    // 3. Raw circular / BigInt / NaN / throwing getter directly into diffAgentState via custom AgentBridge
    let step = 0;
    const makeRawState = () => {
      const cyclic: Record<string, unknown> = {
        big: step === 0 ? 1n : 2n,
        num: step === 0 ? Number.NaN : 1,
      };
      cyclic.self = cyclic;
      Object.defineProperty(cyclic, 'boom', {
        enumerable: true,
        get() {
          throw new Error('raw getter exploded');
        },
      });
      return { raw: cyclic };
    };
    const rawBridge: AgentBridge = {
      listTools: () => [],
      getState: () => makeRawState(),
      callTool: async () => {
        step += 1;
        return { ok: true, value: { big: 42n, bad: Number.POSITIVE_INFINITY } };
      },
      subscribe: () => () => {},
      setConfirmHandler: () => {},
      notifyStateChange: () => {},
      dispose: () => {},
    };

    // Warning #5 regression: router.dispose() detected even when allowInProd & NODE_ENV is unset
    const savedNodeEnv = process.env.NODE_ENV;
    delete process.env.NODE_ENV;
    try {
      const rNoEnv = createMemoryRouter(
        [
          {
            id: 'root',
            path: '/',
            Component: mount(() => () => h('div', {}, 'ok')),
          },
        ],
        { initialEntries: ['/'] }
      );
      const c3 = connectLithentAxtape({
        router: rNoEnv,
        bridge: rawBridge,
        autoRegister: false,
        exposeGlobalHandle: false,
        maxRenews: 2,
      });
      const res = await c3.callSemanticAction('mutate_raw');
      expect(res.result.ok).toBe(true);
      expect(res.trace.tool?.value).toEqual({ big: '42n', bad: 'Infinity' });
      expect(res.trace.agentStateDiff?.changed.raw).toBeTruthy();

      rNoEnv.dispose();
      // Router trace is omitted cleanly once disposed even without internals.inspect
      expect(c3.adapter.captureTurnTrace().router).toBeUndefined();
      c3.dispose();
    } finally {
      process.env.NODE_ENV = savedNodeEnv;
    }

    // 4. maxRenews ring buffer wraparound + concurrent deferRender (when available)
    const c4 = connectLithentAxtape({
      autoRegister: false,
      exposeGlobalHandle: false,
      maxRenews: 2,
    });
    cleanups.push(() => c4.dispose());
    let bumpRing: (() => void) | undefined;
    const RingComp = mount(function RingComp(renew) {
      let v = 0;
      bumpRing = () => {
        v += 1;
        renew();
      };
      return () => h('span', {}, String(v));
    });
    mountDom(h(RingComp, {}));
    const deferRender = (
      lithentCore as unknown as { deferRender?: (fn: () => void) => void }
    ).deferRender;
    for (let i = 0; i < 4; i++) {
      if (deferRender) deferRender(() => bumpRing!());
      else bumpRing!();
    }
    expect((await c4.waitForStable(500)).settled).toBe(true);
    expect(c4.adapter.captureTurnTrace().recentRenews.length).toBe(2);
  });
});
