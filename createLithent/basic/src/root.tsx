import { mount, mountCallback } from 'lithent';
import type { WDom } from 'lithent';
import {
  Outlet,
  ScrollRestoration,
  isRouteErrorResponse,
  useNavigation,
} from '@lithent/router';
import type { RouteErrorBoundaryProps } from '@lithent/router';
import { Header } from '@/components/Header';
import { NotFound } from '@/components/NotFound';
import { loadFavorites } from '@/favorites';

/**
 * Around every page, its error view included: the header stays while the
 * page below changes.
 */
export const Layout = mount((_renew, _props, children: WDom[]) => {
  const navigation = useNavigation();

  mountCallback(() => {
    loadFavorites();
  });

  return () => (
    <div class="min-h-screen bg-stone-50 text-stone-900">
      {navigation.value.state === 'loading' && (
        // The page on screen stays until the next one has loaded.
        <div
          role="progressbar"
          aria-label="Loading"
          class="fixed inset-x-0 top-0 h-1 animate-pulse bg-amber-400"
        />
      )}
      <Header />
      <main class="mx-auto max-w-5xl px-4 py-8">{children}</main>
      <ScrollRestoration />
    </div>
  );
});

export default mount(() => () => <Outlet />);

/** The text of `throw data('…', { status })`, which is for the visitor. */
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
      <section class="py-16 text-center">
        <h1 class="text-2xl font-bold">Something went wrong</h1>
        <p class="mt-2 text-stone-600">
          {messageOf(props.error) || 'Please try again later.'}
        </p>
      </section>
    )
);
