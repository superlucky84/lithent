import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import {
  Outlet,
  RouterProvider,
  ScrollRestoration,
  createMemoryRouter,
} from '../index';
import type { RouteObject, Router, ScrollRestorationProps } from '../index';

// jsdom does not scroll: keep the position in variables the page reads.
let position: [number, number];
let scrolls: string[];
let cleanups: (() => void)[];
const realScrollTo = window.scrollTo;
beforeEach(() => {
  position = [0, 0];
  scrolls = [];
  cleanups = [];
  sessionStorage.clear();
  Object.defineProperty(window, 'scrollX', {
    configurable: true,
    get: () => position[0],
  });
  Object.defineProperty(window, 'scrollY', {
    configurable: true,
    get: () => position[1],
  });
  window.scrollTo = ((x: number, y: number) => {
    position = [x, y];
    scrolls.push(`to ${x},${y}`);
  }) as typeof window.scrollTo;
  Element.prototype.scrollIntoView = function (this: Element) {
    scrolls.push(`into #${this.id}`);
  };
});
afterEach(() => {
  cleanups.forEach(cleanup => cleanup());
  window.scrollTo = realScrollTo;
});

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

const routes = (props?: ScrollRestorationProps | false): RouteObject[] => [
  {
    path: '/',
    Component: mount(() => () => (
      <main>
        {props === false ? null : <ScrollRestoration {...(props || {})} />}
        <Outlet />
      </main>
    )),
    children: [
      { index: true, Component: mount(() => () => <p>home</p>) },
      {
        path: 'list',
        Component: mount(() => () => (
          <div>
            <p>list</p>
            <h2 id="end">end</h2>
          </div>
        )),
      },
      { path: 'item/:id', Component: mount(() => () => <p>item</p>) },
    ],
  },
];

const show = async (router: Router) => {
  await router.ready();
  const host = document.createElement('div');
  document.body.appendChild(host);
  const unmount = render(<RouterProvider router={router} />, host);
  cleanups.push(() => {
    unmount();
    host.remove();
    router.dispose();
  });
  await settle();
  return host;
};

describe('ScrollRestoration (DC-18)', () => {
  it('without it the router does not scroll', async () => {
    const router = createMemoryRouter(routes(false));
    await show(router);
    position = [0, 300];
    await router.navigate('/list');
    await settle();
    expect(scrolls).toEqual([]);
    expect(window.history.scrollRestoration).not.toBe('manual');
  });

  it('new navigations start at the top, back returns to the saved position', async () => {
    const router = createMemoryRouter(routes());
    await show(router);
    expect(window.history.scrollRestoration).toBe('manual');
    await router.navigate('/list');
    await settle();
    expect(scrolls).toEqual(['to 0,0']);
    position = [0, 800];
    await router.navigate('/item/1');
    await settle();
    expect(scrolls).toEqual(['to 0,0', 'to 0,0']);
    router.navigate(-1);
    await settle();
    expect(router.state.location.pathname).toBe('/list');
    expect(scrolls[2]).toBe('to 0,800');
  });

  it('goes to the hash element, and leaves the position with preventScrollReset', async () => {
    const router = createMemoryRouter(routes());
    await show(router);
    await router.navigate('/list#end');
    await settle();
    expect(scrolls).toEqual(['into #end']);
    await router.navigate('/item/2', { preventScrollReset: true });
    await settle();
    expect(scrolls).toEqual(['into #end']);
  });

  it('keeps positions in sessionStorage, so a new page load restores them', async () => {
    const first = createMemoryRouter(routes(), {
      initialEntries: ['/', '/list'],
    });
    await show(first);
    position = [0, 450];
    await first.navigate('/item/3');
    await settle();
    const stored = JSON.parse(
      sessionStorage.getItem('lithent-router-scroll-positions')!
    );
    expect(Object.values(stored)).toContainEqual([0, 450]);
    cleanups.forEach(cleanup => cleanup());
    cleanups = [];
    scrolls = [];
    // A reload of the same entry: same key, new router and component.
    const key = Object.keys(stored).find(k => stored[k][1] === 450)!;
    const reloaded = createMemoryRouter(routes(), {
      initialEntries: ['/list'],
    });
    (reloaded.state.location as { key: string }).key = key;
    await show(reloaded);
    expect(scrolls).toEqual(['to 0,450']);
  });

  it('getKey decides what positions are remembered by', async () => {
    const router = createMemoryRouter(
      routes({ getKey: location => location.pathname })
    );
    await show(router);
    await router.navigate('/list');
    await settle();
    position = [0, 120];
    await router.navigate('/item/1');
    await settle();
    expect(
      JSON.parse(sessionStorage.getItem('lithent-router-scroll-positions')!)[
        '/list'
      ]
    ).toEqual([0, 120]);
  });

  it('works without storage', async () => {
    const real = Storage.prototype.setItem;
    Storage.prototype.setItem = () => {
      throw new Error('blocked');
    };
    cleanups.push(() => (Storage.prototype.setItem = real));
    const router = createMemoryRouter(routes());
    await show(router);
    await router.navigate('/list');
    await settle();
    position = [0, 60];
    await router.navigate('/item/1');
    await settle();
    router.navigate(-1);
    await settle();
    expect(scrolls[scrolls.length - 1]).toBe('to 0,60');
  });
});
