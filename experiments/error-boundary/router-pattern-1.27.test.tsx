// Run from helper/: copy to helper/src/tests/ on a checkout with lithent 1.27.0 (main 6e16815) and run
// vitest there, and again with LITHENT_CORE=concurrent. Results (2026-12-01): 10 passed on each core.
// See docs/router/DESIGN.md §7.4.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as core from 'lithent';
import { h, mount, mountCallback, nextTick, render } from 'lithent';
import type { TagFunction } from 'lithent';
import { ErrorBoundary } from '@/index';

// Probe (not kept): the router pattern on lithent 1.27.0 — each Outlet wraps
// its route element in <ErrorBoundary>; the route's error view is the
// fallback; navigation resets a boundary showing an error.

let thrown: unknown[];
const realQueueMicrotask = globalThis.queueMicrotask;
beforeEach(() => {
  thrown = [];
  vi.stubGlobal('queueMicrotask', (task: () => void) =>
    realQueueMicrotask(() => {
      try {
        task();
      } catch (error) {
        thrown.push(error);
      }
    })
  );
});
afterEach(() => vi.unstubAllGlobals());
const settle = async () => {
  for (let i = 0; i < 8; i++) {
    await nextTick();
    await new Promise(r => setTimeout(r, 0));
  }
};
const msg = (e: unknown) => (e as Error).message;

type Match = { Comp: TagFunction; ErrorView?: TagFunction };

const makeRouter = () => {
  const router = {
    matches: [] as Match[],
    resets: new Map<number, () => void>(),
  };
  const Outlet = mount((_renew, props: { depth: number }) => () => {
    const match = router.matches[props.depth];
    if (!match) return null;
    const view = h(match.Comp, {});
    if (!match.ErrorView) return view;
    const ErrorView = match.ErrorView;
    return (
      <ErrorBoundary
        fallback={(error, reset) => {
          router.resets.set(props.depth, reset);
          return <ErrorView error={error} />;
        }}
      >
        {view}
      </ErrorBoundary>
    );
  });
  let renewApp = () => {};
  const App = mount(renew => {
    renewApp = renew;
    return () => (
      <main>
        <Outlet depth={0} />
      </main>
    );
  });
  const navigate = (matches: Match[]) => {
    router.matches = matches;
    renewApp();
    // React Router clears route errors on navigation: after the new route
    // elements are handed to the boundaries.
    router.resets.forEach(reset => reset());
    router.resets.clear();
  };
  return { router, Outlet, App, navigate };
};

const View = (name: string) =>
  mount((_r, props: { error: unknown }) => () => (
    <em>
      {name}: {msg(props.error)}
    </em>
  )) as unknown as TagFunction;

describe('router pattern on <ErrorBoundary> (1.27.0)', () => {
  it('runs on the core the env asks for', () => {
    expect('deferRender' in core).toBe(
      process.env.LITHENT_CORE === 'concurrent'
    );
  });

  const setup = (pageView: boolean | TagFunction = true) => {
    const r = makeRouter();
    let pageBad = false;
    let renewPage = () => {};
    let layoutBad = false;
    let renewLayout = () => {};
    const cleanups: string[] = [];
    const Page = mount(renew => {
      renewPage = renew;
      mountCallback(() => () => cleanups.push('Page'));
      return () => {
        if (pageBad) throw new Error('page');
        return <p>page</p>;
      };
    });
    const Layout = mount(renew => {
      renewLayout = renew;
      return () => {
        if (layoutBad) throw new Error('layout');
        return (
          <section>
            <h1>layout</h1>
            <r.Outlet depth={2} />
          </section>
        );
      };
    });
    const Root = mount(() => () => (
      <div>
        <r.Outlet depth={1} />
      </div>
    ));
    const matches: Match[] = [
      { Comp: Root, ErrorView: View('root') },
      { Comp: Layout, ErrorView: View('layout') },
      {
        Comp: Page,
        ErrorView:
          typeof pageView === 'function'
            ? pageView
            : pageView
              ? View('page')
              : undefined,
      },
    ];
    r.router.matches = matches;
    const host = document.createElement('div');
    render(<r.App />, host);
    return {
      ...r,
      host,
      matches,
      cleanups,
      setPageBad: (v: boolean) => (pageBad = v),
      setLayoutBad: (v: boolean) => (layoutBad = v),
      renewPage: () => renewPage(),
      renewLayout: () => renewLayout(),
    };
  };
  const ok = '<main><div><section><h1>layout</h1><p>page</p></section></div></main>';
  const pageError =
    '<main><div><section><h1>layout</h1><em>page: page</em></section></div></main>';

  it('a page that throws on its own update', async () => {
    const t = setup();
    expect(t.host.innerHTML).toBe(ok);
    t.setPageBad(true);
    t.renewPage();
    await settle();
    expect(t.host.innerHTML).toBe(pageError);
    expect(thrown).toEqual([]);
    expect(t.cleanups).toEqual(['Page']);
  });

  it('no page error view: the layout one takes it', async () => {
    const t = setup(false);
    t.setPageBad(true);
    t.renewPage();
    await settle();
    expect(t.host.innerHTML).toBe('<main><div><em>layout: page</em></div></main>');
    expect(thrown).toEqual([]);
  });

  it('an update from above that keeps the page instance', async () => {
    const t = setup();
    t.setPageBad(true);
    t.renewLayout();
    await settle();
    expect(t.host.innerHTML).toBe(pageError);
    expect(thrown).toEqual([]);
  });

  it("the layout's own render error goes to the layout error view", async () => {
    const t = setup();
    t.setLayoutBad(true);
    t.renewLayout();
    await settle();
    expect(t.host.innerHTML).toBe('<main><div><em>layout: layout</em></div></main>');
    expect(thrown).toEqual([]);
  });

  it('an error view that throws goes one level up', async () => {
    const t = setup(
      mount(() => () => {
        throw new Error('view');
      }) as unknown as TagFunction
    );
    t.setPageBad(true);
    t.renewPage();
    await settle();
    expect(t.host.innerHTML).toBe('<main><div><em>layout: view</em></div></main>');
    expect(thrown).toEqual([]);
  });

  it('first render: the page error view, or the layout one', () => {
    const r = makeRouter();
    const Bad = mount(() => () => {
      throw new Error('first');
    });
    const Layout = mount(() => () => (
      <section>
        <r.Outlet depth={1} />
      </section>
    ));
    r.router.matches = [
      { Comp: Layout, ErrorView: View('layout') },
      { Comp: Bad, ErrorView: View('page') },
    ];
    const host = document.createElement('div');
    render(<r.App />, host);
    expect(host.innerHTML).toBe('<main><section><em>page: first</em></section></main>');

    const r2 = makeRouter();
    const Layout2 = mount(() => () => (
      <section>
        <r2.Outlet depth={1} />
      </section>
    ));
    r2.router.matches = [
      { Comp: Layout2, ErrorView: View('layout') },
      { Comp: Bad },
    ];
    const host2 = document.createElement('div');
    render(<r2.App />, host2);
    expect(host2.innerHTML).toBe('<main><em>layout: first</em></main>');
  });

  it('navigating to a page that throws, then away clears the error', async () => {
    const t = setup();
    const Bad = mount(() => () => {
      throw new Error('nav');
    }) as unknown as TagFunction;
    t.navigate([t.matches[0], t.matches[1], { Comp: Bad, ErrorView: View('page') }]);
    await settle();
    expect(t.host.innerHTML).toBe(
      '<main><div><section><h1>layout</h1><em>page: nav</em></section></div></main>'
    );
    expect(t.cleanups).toEqual(['Page']);
    t.navigate(t.matches);
    await settle();
    expect(t.host.innerHTML).toBe(ok);
    expect(thrown).toEqual([]);
  });

  it('concurrent: a deferred update that throws in a later slice', async () => {
    const c = core as unknown as {
      deferRender?: (fn: () => void) => void;
      whenIdle?: () => Promise<void>;
    };
    if (!c.deferRender) return;
    const t = setup();
    c.deferRender(() => {
      t.setPageBad(true);
      t.renewLayout();
    });
    await c.whenIdle!();
    await settle();
    expect(t.host.innerHTML).toBe(pageError);
    expect(thrown).toEqual([]);
  });

  it('an error outside every route is reported as before', async () => {
    const r = makeRouter();
    let bad = false;
    let renewShell = () => {};
    const Shell = mount(renew => {
      renewShell = renew;
      return () => {
        if (bad) throw new Error('shell');
        return <r.App />;
      };
    });
    r.router.matches = [{ Comp: mount(() => () => <p>x</p>) as unknown as TagFunction, ErrorView: View('root') }];
    const host = document.createElement('div');
    render(<Shell />, host);
    bad = true;
    renewShell();
    await settle();
    expect(thrown.map(msg)).toEqual(['shell']);
    expect(host.innerHTML).toBe('<main><p>x</p></main>');
  });
});
