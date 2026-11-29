// Run from ssr/: copy to ssr/src/tests/ and run vitest there (base and LITHENT_CORE=concurrent).
// Results (2026-11-29, both cores, core unchanged): 6 passed. See README "Router-level".
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, mount, mountCallback, nextTick, render } from 'lithent';
import type { TagFunction } from 'lithent';
import { renderToString, hydration } from '@/index';
import * as core from 'lithent';
it('runs on the core the env asks for', () => expect('deferRender' in core).toBe(process.env.LITHENT_CORE === 'concurrent'));

// Probe (not kept): can a router Outlet catch render errors itself, with the
// core unchanged, by making the route component inside a try/catch?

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
  for (let i = 0; i < 6; i++) {
    await nextTick();
    await new Promise(r => setTimeout(r, 0));
  }
};
const msg = (e: unknown) => (e as Error).message;

const ErrorView = mount((_r, props: { error: unknown }) => () => (
  <em>error: {msg(props.error)}</em>
));

/** Outlet stand-in: a new route component is made here, inside try/catch. */
let navigate = (_: TagFunction) => {};
let renewOutlet = () => {};
const Outlet = mount((renew, props: { page: TagFunction }) => {
  let page = props.page;
  let shown: TagFunction | null = null;
  navigate = next => {
    page = next;
    renew();
  };
  renewOutlet = renew;
  return () => {
    if (page === shown) return h(page, {}); // same route: updated in place
    shown = page;
    try {
      const node = h(page, {}) as any;
      // In an update h() describes the component; making it now puts its
      // setup and first render (and its children's) inside this try.
      return 'resolve' in node ? node.resolve() : node;
    } catch (error) {
      return h(ErrorView, { error });
    }
  };
});

const cleanups: string[] = [];
const Good = mount(() => {
  mountCallback(() => () => cleanups.push('Good'));
  return () => <p>good</p>;
});
const Bad = mount(() => () => {
  throw new Error('page');
});
const BadChild = mount(() => {
  throw new Error('child setup');
});
const BadDeep = mount(() => () => (
  <div>
    <BadChild />
  </div>
));
let ticks = 0;
const Ticker = mount(renew => {
  setTimeout(() => {
    ticks++;
    renew();
  }, 0);
  return () => <i>tick</i>;
});
const BadAfterTicker = mount(() => () => (
  <div>
    <Ticker />
    <Bad />
  </div>
));

describe('Outlet catches errors of the route component it makes', () => {
  it('first render: render error and a child setup error', () => {
    const host = document.createElement('div');
    render(<Outlet page={Bad} />, host);
    expect(host.innerHTML).toBe('<em>error: page</em>');
    const host2 = document.createElement('div');
    render(<Outlet page={BadDeep} />, host2);
    expect(host2.innerHTML).toBe('<em>error: child setup</em>');
  });

  it('navigating to a page that throws shows the error view, the old page is cleaned up', async () => {
    cleanups.length = 0;
    const host = document.createElement('div');
    render(
      <div>
        <Outlet page={Good} />
      </div>,
      host
    );
    expect(host.innerHTML).toBe('<div><p>good</p></div>');
    navigate(Bad);
    await settle();
    expect(host.innerHTML).toBe('<div><em>error: page</em></div>');
    expect(cleanups).toEqual(['Good']);
    expect(thrown).toEqual([]);
    navigate(Good);
    await settle();
    expect(host.innerHTML).toBe('<div><p>good</p></div>');
  });

  it('a page that throws on a later update of the same route is not caught', async () => {
    let bad = false;
    const Flaky = mount(() => () => {
      if (bad) throw new Error('later');
      return <p>ok</p>;
    });
    const host = document.createElement('div');
    render(<Outlet page={Flaky} />, host);
    bad = true;
    renewOutlet();
    await settle();
    expect(thrown.map(msg)).toEqual(['later']);
    expect(host.innerHTML).toBe('<p>ok</p>');
  });

  it('a component made before the throw that renews later', async () => {
    ticks = 0;
    const host = document.createElement('div');
    render(<Outlet page={Good} />, host);
    navigate(BadAfterTicker);
    await settle();
    expect(host.innerHTML).toBe('<em>error: page</em>');
    expect({ ticks, thrown: thrown.map(msg), html: host.innerHTML }).toEqual({
      ticks: 1,
      thrown: [],
      html: '<em>error: page</em>',
    });
  });

  it('server render and hydration show the same error view', () => {
    const html = renderToString(
      <div>
        <Outlet page={Bad} />
      </div>
    );
    expect(html).toBe('<div><em>error: page</em></div>');
    const host = document.createElement('div');
    host.innerHTML = html;
    const em = host.querySelector('em');
    hydration(
      <div>
        <Outlet page={Bad} />
      </div>,
      host
    );
    expect(host.innerHTML).toBe(html);
    expect(host.querySelector('em')).toBe(em);
  });
});
