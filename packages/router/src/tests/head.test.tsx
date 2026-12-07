import { afterEach, describe, expect, it } from 'vitest';
import { h, mount, nextTick, render } from 'lithent';
import { hydration, renderToString } from 'lithent/ssr';
import {
  Links,
  Meta,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  data,
  isRouteErrorResponse,
} from '../index';
import type {
  LinksFunction,
  MetaFunction,
  RouteErrorBoundaryProps,
  RouteObject,
  RouteProps,
} from '../index';
import {
  StaticRouterProvider,
  createStaticHandler,
  serializeHydrationData,
} from '../server';

const cleanups: (() => void)[] = [];
afterEach(() => {
  while (cleanups.length) cleanups.pop()!();
});

const settle = async () => {
  for (let i = 0; i < 6; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

const makeRoutes = (): RouteObject[] => {
  const rootLinks: LinksFunction = () => [
    { rel: 'stylesheet', href: '/base.css' },
    { rel: 'icon', href: '/favicon.ico' },
  ];
  const rootMeta: MetaFunction = ({ error }) => [
    { charSet: 'utf-8' },
    {
      title: isRouteErrorResponse(error)
        ? `${error.status} Not Found`
        : 'Site Root',
    },
    { name: 'description', content: 'Root description' },
  ];

  const categoryLoader = ({
    params,
  }: {
    params: Record<string, string | undefined>;
  }) => {
    if (params.category === 'missing') throw data('nope', { status: 404 });
    return { name: params.category!.toUpperCase() };
  };
  const categoryMeta: MetaFunction<typeof categoryLoader> = ({
    data: d,
    params,
    location,
  }) => [
    { title: `${d.name} · Site` },
    { property: 'og:title', content: d.name },
    { httpEquiv: 'x-cat', content: params.category || '' },
    {
      tagName: 'link',
      rel: 'canonical',
      href: `https://ex.test${location.pathname}`,
    },
    {
      'script:ld+json': {
        '@type': 'CollectionPage',
        name: `${d.name}</script><script>alert(1)`,
      },
    },
  ];
  const categoryLinks: LinksFunction = () => [
    // Duplicate of root link should be deduplicated
    { rel: 'stylesheet', href: '/base.css' },
    { rel: 'stylesheet', href: '/category.css' },
  ];

  const Layout = mount((_renew, _props, children) => () => (
    <html lang="en">
      <head>
        <Meta />
        <Links />
      </head>
      <body>
        <main>{children}</main>
      </body>
    </html>
  ));

  const ErrorBoundary = mount<RouteErrorBoundaryProps>(() => ({ error }) => (
    <p class="err">{isRouteErrorResponse(error) ? error.status : 'err'}</p>
  ));

  return [
    {
      id: 'root',
      path: '/',
      Layout,
      Component: mount(() => () => <Outlet />),
      ErrorBoundary,
      meta: rootMeta,
      links: rootLinks,
      children: [
        {
          id: 'home',
          index: true,
          // No meta export: falls back to root's meta
          Component: mount(() => () => <h1>Home</h1>),
        },
        {
          id: 'category',
          path: ':category',
          loader: categoryLoader,
          meta: categoryMeta,
          links: categoryLinks,
          Component: mount<RouteProps<typeof categoryLoader>>(() => props => (
            <section>
              <h1>{props.loaderData.name}</h1>
              <Outlet />
            </section>
          )),
          children: [
            {
              id: 'item',
              path: ':item',
              loader: ({ params }) => ({ item: params.item! }),
              meta: ({ data: d, matches }) => {
                const cat = matches.find(m => m.id === 'category')?.data as {
                  name: string;
                };
                return [
                  { title: `${(d as { item: string }).item} · ${cat.name}` },
                ];
              },
              links: () => [{ rel: 'stylesheet', href: '/item.css' }],
              Component: mount(() => () => <article>Item</article>),
            },
          ],
        },
      ],
    },
  ];
};

describe('<Meta /> and <Links /> (DC-30, #150)', () => {
  it('renders SSR <head> tags with deepest meta winning and deduplicated links', async () => {
    const routes = makeRoutes();
    const handler = createStaticHandler(routes);

    // Home has no meta -> falls back to root meta
    const homeCtx = await handler.query(new Request('http://ex.test/'));
    if (homeCtx instanceof Response) throw new Error('unexpected redirect');
    const homeHtml = renderToString(<StaticRouterProvider context={homeCtx} />);
    expect(homeHtml).toContain('<meta charset="utf-8" />');
    expect(homeHtml).toContain('<title>Site Root</title>');
    expect(homeHtml).toContain(
      '<meta name="description" content="Root description" />'
    );
    expect(homeHtml).toContain('<link rel="stylesheet" href="/base.css" />');
    expect(homeHtml).toContain('<link rel="icon" href="/favicon.ico" />');

    // Category overrides root meta, deduplicates /base.css, escapes JSON-LD
    const catCtx = await handler.query(new Request('http://ex.test/pasta'));
    if (catCtx instanceof Response) throw new Error('unexpected redirect');
    const catHtml = renderToString(<StaticRouterProvider context={catCtx} />);
    expect(catHtml).toContain('<title>PASTA · Site</title>');
    expect(catHtml).not.toContain('<title>Site Root</title>');
    expect(catHtml).toContain('<meta property="og:title" content="PASTA" />');
    expect(catHtml).toContain('<meta content="pasta" http-equiv="x-cat" />');
    expect(catHtml).toContain(
      '<link rel="canonical" href="https://ex.test/pasta" />'
    );
    expect(catHtml).toContain('application/ld+json');
    expect(catHtml).not.toContain('</script><script>alert(1)');
    expect(catHtml.match(/href="\/base\.css"/g)?.length).toBe(1);
    expect(catHtml).toContain('<link rel="stylesheet" href="/category.css" />');

    // Deepest leaf (item) wins and can read parent matches
    const itemCtx = await handler.query(
      new Request('http://ex.test/pasta/carbonara')
    );
    if (itemCtx instanceof Response) throw new Error('unexpected redirect');
    const itemHtml = renderToString(<StaticRouterProvider context={itemCtx} />);
    expect(itemHtml).toContain('<title>carbonara · PASTA</title>');
    expect(itemHtml).toContain(
      '<link rel="stylesheet" href="/category.css" />'
    );
    expect(itemHtml).toContain('<link rel="stylesheet" href="/item.css" />');
  });

  it('passes error to the error boundary route meta and skips inactive child meta', async () => {
    const routes = makeRoutes();
    const handler = createStaticHandler(routes);
    const errCtx = await handler.query(new Request('http://ex.test/missing'));
    if (errCtx instanceof Response) throw new Error('unexpected redirect');
    expect(errCtx.statusCode).toBe(404);
    const html = renderToString(<StaticRouterProvider context={errCtx} />);
    expect(html).toContain('<title>404 Not Found</title>');
    expect(html).toContain('<p class="err">404</p>');
  });

  it('updates <head> meta and links on client navigation', async () => {
    const routes = makeRoutes();
    const router = createMemoryRouter(routes, { initialEntries: ['/'] });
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

    expect(host.querySelector('title')!.textContent).toBe('Site Root');
    expect(host.querySelectorAll('link[rel="stylesheet"]').length).toBe(1);

    await router.navigate('/soups');
    await settle();
    expect(host.querySelector('title')!.textContent).toBe('SOUPS · Site');
    expect(
      [...host.querySelectorAll('link[rel="stylesheet"]')].map(el =>
        el.getAttribute('href')
      )
    ).toEqual(['/base.css', '/category.css']);

    await router.navigate('/soups/miso');
    await settle();
    expect(host.querySelector('title')!.textContent).toBe('miso · SOUPS');
    expect(
      [...host.querySelectorAll('link[rel="stylesheet"]')].map(el =>
        el.getAttribute('href')
      )
    ).toEqual(['/base.css', '/category.css', '/item.css']);

    await router.navigate('/missing');
    await settle();
    expect(host.querySelector('title')!.textContent).toBe('404 Not Found');

    await router.navigate('/');
    await settle();
    expect(host.querySelector('title')!.textContent).toBe('Site Root');
  });

  it('hydrates server-rendered head tags on document.documentElement and updates them cleanly', async () => {
    const routes = makeRoutes();
    const handler = createStaticHandler(routes);
    const ctx = await handler.query(new Request('http://ex.test/pasta'));
    if (ctx instanceof Response) throw new Error('unexpected redirect');
    const html = renderToString(<StaticRouterProvider context={ctx} />);
    const hydrationData = JSON.parse(serializeHydrationData(ctx));

    const prev = document.documentElement.innerHTML;
    document.documentElement.innerHTML = html.replace(
      /^<html[^>]*>|<\/html>$/g,
      ''
    );

    const router = createMemoryRouter(routes, {
      initialEntries: ['/pasta'],
      hydrationData,
    });
    await router.ready();
    const unmount = hydration(
      <RouterProvider router={router} />,
      document.documentElement
    );
    cleanups.push(() => {
      unmount();
      router.dispose();
      document.documentElement.innerHTML = prev;
    });
    await settle();

    expect(document.head.querySelector('title')!.textContent).toBe(
      'PASTA · Site'
    );
    await router.navigate('/pasta/pesto');
    await settle();
    expect(document.head.querySelector('title')!.textContent).toBe(
      'pesto · PASTA'
    );
    expect(
      [...document.head.querySelectorAll('link[rel="stylesheet"]')].map(el =>
        el.getAttribute('href')
      )
    ).toEqual(['/base.css', '/category.css', '/item.css']);
  });

  it('skips loading routes in <Meta /> during !state.initialized, guards undefined JSON-LD, and stops <Links /> at active ErrorBoundary', async () => {
    let resolveLoader!: (value: { title: string }) => void;
    const loaderPromise = new Promise<{ title: string }>(resolve => {
      resolveLoader = resolve;
    });

    const Layout = mount((_renew, _props, children) => () => (
      <div id="shell">
        <div id="head">
          <Meta />
          <Links />
        </div>
        <div id="body">{children}</div>
      </div>
    ));

    const routes: RouteObject[] = [
      {
        id: 'root',
        path: '/',
        Layout,
        Component: mount(() => () => <Outlet />),
        meta: () => [
          { title: 'Loading Shell' },
          // Non-serializable ld+json value must be safely skipped, not throw
          {
            'script:ld+json': (() => {}) as unknown as Record<string, unknown>,
          },
        ],
        links: () => [{ rel: 'stylesheet', href: '/root.css' }],
        ErrorBoundary: mount(() => () => <p>root-err</p>),
        children: [
          {
            id: 'slow',
            path: 'slow',
            loader: () => loaderPromise,
            HydrateFallback: mount(() => () => <p>hydrating...</p>),
            // Accesses `data.title` directly — would crash if called while !initialized!
            meta: ({ data }) => [{ title: (data as { title: string }).title }],
            Component: mount<RouteProps>(() => props => (
              <p>{(props.loaderData as { title: string }).title}</p>
            )),
          },
          {
            id: 'boom-parent',
            path: 'boom',
            loader: () => {
              throw new Response('nope', {
                status: 403,
                statusText: 'Forbidden',
              });
            },
            ErrorBoundary: mount(() => () => <p>parent-err</p>),
            links: () => [{ rel: 'stylesheet', href: '/parent.css' }],
            children: [
              {
                id: 'boom-child',
                path: 'leaf',
                links: () => [
                  { rel: 'stylesheet', href: '/inactive-child.css' },
                ],
                Component: mount(() => () => <p>unreachable</p>),
              },
            ],
          },
        ],
      },
    ];

    const router = createMemoryRouter(routes, { initialEntries: ['/slow'] });
    const host = document.createElement('div');
    const unmount = render(<RouterProvider router={router} />, host);
    cleanups.push(() => {
      unmount();
      router.dispose();
    });
    await settle();

    // While slow loader is pending (!state.initialized), root fallback meta renders without crashing
    expect(host.querySelector('#body')!.textContent).toContain('hydrating...');
    expect(host.querySelector('#head title')!.textContent).toBe(
      'Loading Shell'
    );
    expect(host.querySelector('#head script')).toBeNull();

    resolveLoader({ title: 'Loaded Page' });
    await router.ready();
    await settle();
    expect(host.querySelector('#head title')!.textContent).toBe('Loaded Page');

    // Navigate to errored parent: inactive child's <link> is NOT emitted
    await router.navigate('/boom/leaf');
    await settle();
    expect(
      [...host.querySelectorAll('#head link[rel="stylesheet"]')].map(el =>
        el.getAttribute('href')
      )
    ).toEqual(['/root.css', '/parent.css']);
  });
});
