import { mount, mountCallback } from 'lithent';
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useNavigation,
} from '@lithent/router';
import type { MetaFunction, RouteErrorBoundaryProps } from '@lithent/router';
import { Header } from '@/components/Header';
import NotFound from '@/components/NotFound';
import Oops from '@/components/Oops';
import { loadFavorites } from '@/favorites';
import '@/main.css';

/** Fallback title for routes without their own `meta`, and for error pages. */
export const meta: MetaFunction = ({ error }) => [
  {
    title:
      isRouteErrorResponse(error) && error.status === 404
        ? 'Not found · Lithent App'
        : error
          ? 'Error · Lithent App'
          : 'Lithent App',
  },
];

/**
 * The document around every page, its error view included: changing pages
 * only changes what is inside `<main>`.
 */
export const Layout = mount((_renew, _props, children) => {
  const navigation = useNavigation();

  // Runs in the browser only, after hydration: the server has no storage.
  mountCallback(() => {
    loadFavorites();
  });

  return () => (
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <Meta />
        <Links />
      </head>
      <body class="min-h-screen bg-stone-50 text-stone-900">
        {navigation.value.state === 'loading' && (
          // The page on screen stays until the next one has its data.
          <div
            role="progressbar"
            aria-label="Loading"
            class="fixed inset-x-0 top-0 h-1 animate-pulse bg-amber-400"
          />
        )}
        <Header />
        <main class="mx-auto max-w-5xl px-4 py-8">
          <div>{children}</div>
        </main>
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
});

export default mount(() => () => <Outlet />);

/**
 * The text of `throw data('…', { status })`. It is for the visitor and arrives
 * in production too.
 */
const messageOf = (error: unknown) =>
  isRouteErrorResponse(error) && typeof error.data === 'string'
    ? error.data
    : '';

/** Unknown addresses and `throw data(null, { status: 404 })`, or any error. */
export const ErrorBoundary = mount<RouteErrorBoundaryProps>(
  (_renew, props) => () =>
    isRouteErrorResponse(props.error) && props.error.status === 404 ? (
      <NotFound message={messageOf(props.error)} />
    ) : (
      <Oops message={messageOf(props.error)} />
    )
);
