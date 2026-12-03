import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { h, mount, nextTick } from 'lithent';
import { hydration, renderToString } from 'lithent/ssr';
import {
  Link,
  Outlet,
  RouterProvider,
  createMemoryRouter,
  isRouteErrorResponse,
} from '../index';
import type { RouteErrorBoundaryProps, RouteObject } from '../index';
import { StaticRouterProvider, createStaticHandler } from '../server';
import type { StaticHandlerContext } from '../server';

// The root route's `Layout` (React Router): the document drawn around the
// root component, its error view and its fallback, so that switching
// between them keeps the one `<html>` the page was hydrated on.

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
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

const Layout = mount((_renew, _props, children) => () => (
  <html>
    <head>
      <title>app</title>
    </head>
    <body>
      <nav>
        <Link to="/">home</Link>
        <Link to="/broken">broken</Link>
        <Link to="/missing/page">missing</Link>
      </nav>
      {children}
    </body>
  </html>
));
const Root = mount(() => () => (
  <main>
    <Outlet />
  </main>
));
const ErrorBoundary = mount<RouteErrorBoundaryProps>((_r, props) => () => (
  <main>
    {isRouteErrorResponse(props.error) && props.error.status === 404
      ? 'not found'
      : 'oops'}
  </main>
));
const Broken = mount(() => () => {
  throw new Error('render failed');
});
const routes = (): RouteObject[] => [
  {
    id: 'root',
    path: '/',
    Layout,
    Component: Root,
    ErrorBoundary,
    children: [
      { index: true, Component: mount(() => () => <p>home</p>) },
      { path: 'broken', Component: Broken },
    ],
  },
];

it('the fallback while the first loaders run is inside the layout too', async () => {
  let finish!: (value: string) => void;
  const router = createMemoryRouter([
    {
      id: 'root',
      path: '/',
      Layout: mount((_r, _p, children) => () => <section>{children}</section>),
      HydrateFallback: mount(() => () => <i>loading</i>),
      loader: () => new Promise<string>(resolve => (finish = resolve)),
      Component: mount(() => () => <b>ready</b>),
    },
  ]);
  const host = document.createElement('div');
  document.body.appendChild(host);
  const { render } = await import('lithent');
  const unmount = render(<RouterProvider router={router} />, host);
  await settle();
  expect(host.innerHTML).toBe('<section><i>loading</i></section>');
  finish('x');
  await settle();
  expect(host.innerHTML).toBe('<section><b>ready</b></section>');
  unmount();
  router.dispose();
  host.remove();
});

// Last: it hydrates the document and leaves that provider mounted.
it('server render, hydration, then 404s and render errors keep the one <html>', async () => {
  const context = (await createStaticHandler(routes()).query(
    new Request('http://localhost/')
  )) as StaticHandlerContext;
  const html = renderToString(<StaticRouterProvider context={context} />);
  expect(html).toContain('<body><nav>');
  expect(html).toContain('<main><p>home</p></main></body></html>');

  document.documentElement.innerHTML = html.replace(/^<html>|<\/html>$/g, '');
  const router = createMemoryRouter(routes(), {
    hydrationData: { loaderData: {} },
  });
  hydration(<RouterProvider router={router} />, document.documentElement);
  await settle();
  const page = () => document.querySelector('main')!.textContent;
  expect(page()).toBe('home');

  // No match: the root's error view, inside the same document.
  const nav = document.querySelector('nav')!;
  (document.querySelectorAll('nav a')[2] as HTMLElement).click();
  await settle();
  expect(page()).toBe('not found');
  // A render error in a page: the root's error view again.
  await router.navigate('/broken');
  await settle();
  expect(page()).toBe('oops');
  await router.navigate('/');
  await settle();
  expect(page()).toBe('home');

  expect(document.querySelectorAll('html')).toHaveLength(1);
  expect(document.querySelector('nav')).toBe(nav);
  expect(document.querySelectorAll('body')).toHaveLength(1);
  expect(thrown).toEqual([]);
});

it('a server 404 draws the error view inside the layout, as hydration expects', async () => {
  const context = (await createStaticHandler(routes()).query(
    new Request('http://localhost/missing/page')
  )) as StaticHandlerContext;
  expect(context.statusCode).toBe(404);
  const html = renderToString(<StaticRouterProvider context={context} />);
  expect(html).toContain('<body><nav>');
  expect(html).toContain('<main>not found</main></body></html>');
});
