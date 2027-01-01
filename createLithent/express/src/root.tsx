import { mount } from 'lithent';
import { pipe } from 'fp-pack';
import { component, render, withMount } from '@lithent/fp';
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
import '@/tokens.css';
import '@/reset.css';
import './root.scoped.css';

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
export const Layout = component(init => {
  const navigation = useNavigation();

  return pipe(
    init,
    // Runs in the browser only, after hydration: the server has no storage.
    withMount(() => {
      loadFavorites();
    }),
    render(c => (
      <html lang="en">
        <head>
          <meta charset="UTF-8" />
          <meta
            name="viewport"
            content="width=device-width, initial-scale=1.0"
          />
          <link rel="icon" href="data:," />
          <Meta />
          <Links />
        </head>
        <body>
          {navigation.value.state === 'loading' && (
            // The page on screen stays until the next one has its data.
            <div role="progressbar" aria-label="Loading" class="progress" />
          )}
          <Header />
          <main class="main">
            <div>{c.children}</div>
          </main>
          <ScrollRestoration />
          <Scripts />
        </body>
      </html>
    ))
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
