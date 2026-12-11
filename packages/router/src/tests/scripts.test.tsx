import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import { hydration, renderToString } from 'lithent/ssr';
import {
  Links,
  Meta,
  Outlet,
  RouterProvider,
  Scripts,
  ScrollRestoration,
  createMemoryRouter,
} from '../index';
import type { RouteObject, RouteProps } from '../index';
import {
  StaticRouterProvider,
  createStaticHandler,
  serializeHydrationData,
} from '../server';
import type { RouteManifest } from '../vite';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
  vi.restoreAllMocks();
});

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

const manifest: RouteManifest = {
  root: { file: 'assets/root.js', imports: ['assets/vendor.js'], css: [] },
  home: { file: 'assets/home.js', imports: [], css: [] },
  about: { file: 'assets/about.js', imports: ['assets/shared.js'], css: [] },
};

describe('<Scripts /> & CSP nonce (RQ-33, DC-41)', () => {
  it('renders hydration data, matched modulepreload links, entry script, and propagates CSP nonce to Scripts and ScrollRestoration', async () => {
    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        Layout: mount((_renew, _props, children) => () => (
          <html lang="en">
            <head>
              <Meta />
              <Links />
            </head>
            <body>
              {children}
              <ScrollRestoration />
              <Scripts />
            </body>
          </html>
        )),
        Component: mount(() => () => <Outlet />),
        children: [
          {
            id: 'home',
            index: true,
            loader: () => ({ msg: 'Hello </script><script>alert(1)</script>' }),
            Component: mount<RouteProps<() => { msg: string }>>(() => p => (
              <h1>{p.loaderData.msg}</h1>
            )),
          },
          {
            id: 'about',
            path: 'about',
            loader: () => ({ msg: 'About' }),
            Component: mount<RouteProps<() => { msg: string }>>(() => p => (
              <p>{p.loaderData.msg}</p>
            )),
          },
        ],
      },
    ];

    const handler = createStaticHandler(routes);
    const ctx = await handler.query(new Request('http://ex.test/'));
    if (ctx instanceof Response) throw new Error('unexpected redirect');

    const html = renderToString(
      <StaticRouterProvider
        context={ctx}
        entry="/assets/entry.client.js"
        manifest={manifest}
        assetsBase="/cdn"
        nonce="req-nonce-123"
      />
    );

    // 1. Hydration script is safely escaped and carries CSP nonce
    expect(html).toContain(
      '<script nonce="req-nonce-123">window.__lithentRouterState='
    );
    expect(html).not.toContain('</script><script>alert(1)</script>');
    expect(html).toContain('\\u003c/script\\u003e');

    // 2. Only matched routes' chunks (+ imports) appear as modulepreload links with CSP nonce & normalized base
    expect(html).toContain(
      '<link rel="modulepreload" href="/cdn/assets/root.js" nonce="req-nonce-123" />'
    );
    expect(html).toContain(
      '<link rel="modulepreload" href="/cdn/assets/vendor.js" nonce="req-nonce-123" />'
    );
    expect(html).toContain(
      '<link rel="modulepreload" href="/cdn/assets/home.js" nonce="req-nonce-123" />'
    );
    expect(html).not.toContain('/cdn/assets/about.js');
    expect(html).not.toContain('/cdn/assets/shared.js');

    // 3. Entry module script carries CSP nonce
    expect(html).toContain(
      '<script type="module" src="/assets/entry.client.js" nonce="req-nonce-123"></script>'
    );

    // 4. ScrollRestoration inherits default nonce from StaticRouterProvider
    const scrollNonceMatches = html.match(/<script nonce="req-nonce-123">/g);
    expect(scrollNonceMatches?.length).toBe(2); // ScrollRestoration + hydration state

    // 5. Without nonce, no nonce attribute is emitted
    const noNonceHtml = renderToString(
      <StaticRouterProvider
        context={ctx}
        entry="/assets/entry.client.js"
        manifest={manifest}
      />
    );
    expect(noNonceHtml).not.toContain('nonce=');
    expect(noNonceHtml).toContain(
      '<link rel="modulepreload" href="/assets/root.js" />'
    );
    expect(noNonceHtml).toContain(
      '<script type="module" src="/assets/entry.client.js"></script>'
    );
  });

  it('supports prop overrides for nonce, entry, globalName (XSS-escaped), and crossOrigin', async () => {
    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        Layout: mount((_renew, _props, children) => () => (
          <html>
            <head />
            <body>
              {children}
              <ScrollRestoration nonce="scroll-own" />
              <Scripts
                nonce="scripts-own"
                entry="/custom-entry.js"
                globalName="my-app</script>state"
                crossOrigin="anonymous"
              />
            </body>
          </html>
        )),
        loader: () => ({ ok: true }),
        Component: mount(() => () => <div>OK</div>),
      },
    ];

    const handler = createStaticHandler(routes);
    const ctx = await handler.query(new Request('http://ex.test/'));
    if (ctx instanceof Response) throw new Error('unexpected redirect');

    const html = renderToString(
      <StaticRouterProvider
        context={ctx}
        entry="/ignored-entry.js"
        manifest={manifest}
        nonce="default-nonce"
      />
    );

    expect(html).toContain('<script nonce="scroll-own">');
    expect(html).toContain(
      '<script nonce="scripts-own">window["my-app\\u003c/script\\u003estate"]='
    );
    expect(html).not.toContain('window["my-app</script>state"]');
    expect(html).toContain(
      '<link rel="modulepreload" href="/assets/root.js" nonce="scripts-own" crossorigin="anonymous" />'
    );
    expect(html).toContain(
      '<script type="module" src="/custom-entry.js" nonce="scripts-own" crossorigin="anonymous"></script>'
    );
    expect(html).not.toContain('default-nonce');
    expect(html).not.toContain('/ignored-entry.js');
  });

  it('hydrates full document cleanly with zero warnings, preserves server scripts, and renders nothing in client-only SPA', async () => {
    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        Layout: mount((_renew, _props, children) => () => (
          <html>
            <head>
              <Meta />
              <Links />
            </head>
            <body>
              <main>{children}</main>
              <ScrollRestoration />
              <Scripts />
            </body>
          </html>
        )),
        Component: mount(() => () => <Outlet />),
        children: [
          {
            id: 'home',
            index: true,
            loader: () => ({ text: 'Home SSR' }),
            Component: mount<RouteProps<() => { text: string }>>(() => p => (
              <h1 id="page">{p.loaderData.text}</h1>
            )),
          },
          {
            id: 'about',
            path: 'about',
            loader: () => ({ text: 'About Client' }),
            Component: mount<RouteProps<() => { text: string }>>(() => p => (
              <h1 id="page">{p.loaderData.text}</h1>
            )),
          },
        ],
      },
    ];

    const handler = createStaticHandler(routes);
    const ctx = await handler.query(new Request('http://ex.test/'));
    if (ctx instanceof Response) throw new Error('unexpected redirect');

    const html = renderToString(
      <StaticRouterProvider
        context={ctx}
        entry="/assets/entry.client.js"
        manifest={manifest}
        nonce="hyd-nonce"
      />
    );
    const hydrationData = JSON.parse(serializeHydrationData(ctx));

    const prevDoc = document.documentElement.innerHTML;
    document.documentElement.innerHTML = html.replace(
      /^<html[^>]*>|<\/html>$/g,
      ''
    );

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const scrollToSpy = vi
      .spyOn(window, 'scrollTo')
      .mockImplementation(() => {});

    const router = createMemoryRouter(routes, {
      initialEntries: ['/'],
      hydrationData,
    });
    await router.ready();
    const unmount = hydration(
      <RouterProvider router={router} />,
      document.documentElement
    );
    let hydratedMounted = true;
    cleanups.push(() => {
      if (hydratedMounted) {
        unmount();
        router.dispose();
        hydratedMounted = false;
      }
      document.documentElement.innerHTML = prevDoc;
      scrollToSpy.mockRestore();
    });
    await settle();

    // Zero hydration mismatch warnings
    expect(warnSpy).not.toHaveBeenCalled();
    expect(document.querySelector('#page')!.textContent).toBe('Home SSR');

    // Server-rendered script & modulepreload nodes remain untouched in DOM
    expect(
      document.body.querySelectorAll('script[src="/assets/entry.client.js"]')
        .length
    ).toBe(1);
    expect(
      document.body.querySelectorAll('link[rel="modulepreload"]').length
    ).toBe(3);

    // Client-side navigation works seamlessly after hydration
    await router.navigate('/about');
    await settle();
    expect(document.querySelector('#page')!.textContent).toBe('About Client');

    // Unmount hydrated provider before testing client-only SPA render
    unmount();
    router.dispose();
    hydratedMounted = false;

    // Client-only SPA render emits nothing for <Scripts />
    const spaRouter = createMemoryRouter(
      [
        {
          id: 'spa',
          path: '/',
          Component: mount(() => () => (
            <div id="spa">
              <span>SPA</span>
              <Scripts entry="/unused.js" nonce="n" />
            </div>
          )),
        },
      ],
      { initialEntries: ['/'] }
    );
    await spaRouter.ready();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const spaUnmount = render(<RouterProvider router={spaRouter} />, host);
    cleanups.push(() => {
      spaUnmount();
      spaRouter.dispose();
      host.remove();
    });
    await settle();
    expect(host.querySelectorAll('script').length).toBe(0);
    expect(host.querySelector('#spa')!.textContent).toBe('SPA');
  });
});
