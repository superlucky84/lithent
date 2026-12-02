import { mount, mountCallback } from 'lithent';
import {
  Outlet,
  ScrollRestoration,
  isRouteErrorResponse,
  useMatches,
  useNavigation,
} from '@lithent/router';
import type { RouteErrorBoundaryProps } from '@lithent/router';
import { Header } from '@/components/Header';
import NotFound from '@/components/NotFound';
import Oops from '@/components/Oops';
import { loadFavorites } from '@/favorites';
import '@/main.css';

/** A route's `handle.title` gives the page title from its loader data. */
type TitleHandle = { title?: (data: never) => string };

/**
 * The document around every page, its error view included: changing pages
 * only changes what is inside `<main>`.
 */
export const Layout = mount((_renew, _props, children) => {
  const matches = useMatches();
  const navigation = useNavigation();

  const title = () => {
    for (const match of [...matches.value].reverse()) {
      const handle = match.handle as TitleHandle | undefined;
      if (handle && handle.title) {
        return `${handle.title(match.data as never)} · Lithent App`;
      }
    }
    return 'Lithent App';
  };

  // Runs in the browser only, after hydration: the server has no storage.
  mountCallback(() => {
    loadFavorites();
  });

  return () => (
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <title>{title()}</title>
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
      </body>
    </html>
  );
});

export default mount(() => () => <Outlet />);

/** Unknown addresses and `throw data(null, { status: 404 })`, or any error. */
export const ErrorBoundary = mount<RouteErrorBoundaryProps>(
  (_renew, props) => () =>
    isRouteErrorResponse(props.error) && props.error.status === 404 ? (
      <NotFound />
    ) : (
      <Oops />
    )
);
