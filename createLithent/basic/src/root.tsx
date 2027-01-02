import { mount } from 'lithent';
import { pipe } from 'fp-pack';
import { component, render, withMount } from '@lithent/fp';
import {
  Outlet,
  ScrollRestoration,
  isRouteErrorResponse,
  useNavigation,
} from '@lithent/router';
import type { RouteErrorBoundaryProps } from '@lithent/router';
import { Header } from '@/components/Header';
import NotFound from '@/components/NotFound';
import { loadFavorites } from '@/favorites';
import './root.scoped.css';

/**
 * Around every page, its error view included: the header stays while the
 * page below changes.
 */
export const Layout = component(init => {
  const navigation = useNavigation();

  return pipe(
    init,
    withMount(() => {
      loadFavorites();
    }),
    render(c => (
      <div class="shell">
        {navigation.value.state === 'loading' && (
          // The page on screen stays until the next one has loaded.
          <div role="progressbar" aria-label="Loading" class="progress" />
        )}
        <Header />
        <main class="main">{c.children}</main>
        <ScrollRestoration />
      </div>
    ))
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
      <section class="error-box">
        <h1 class="error-title">Something went wrong</h1>
        <p class="error-message">
          {messageOf(props.error) || 'Please try again later.'}
        </p>
      </section>
    )
);
