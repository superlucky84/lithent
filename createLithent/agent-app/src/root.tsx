import { mount } from 'lithent';
import {
  Link,
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  isRouteErrorResponse,
  useNavigation,
} from '@lithent/router';
import type { MetaFunction, RouteErrorBoundaryProps } from '@lithent/router';
import { ConfirmModal } from '@/components/ConfirmModal';
import { CopilotPanel } from '@/components/CopilotPanel';
import '@/main.css';

export const meta: MetaFunction = ({ error }) => [
  {
    title:
      isRouteErrorResponse(error) && error.status === 404
        ? 'Not found · Lithent Agent App'
        : error
          ? 'Error · Lithent Agent App'
          : 'Lithent Agent App',
  },
];

export const Layout = mount((_renew, _props, children) => {
  const navigation = useNavigation();

  return () => (
    <html lang="en">
      <head>
        <meta charset="UTF-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1.0" />
        <link rel="icon" href="data:," />
        <Meta />
        <Links />
      </head>
      <body class="min-h-screen bg-stone-50 text-stone-900">
        {navigation.value.state !== 'idle' && (
          <div
            role="progressbar"
            aria-label="Loading"
            class="fixed inset-x-0 top-0 z-50 h-1 animate-pulse bg-amber-400"
          />
        )}
        <header class="border-b border-stone-200 bg-white">
          <div class="mx-auto flex max-w-4xl items-center justify-between px-4 py-4">
            <Link to="/" class="text-lg font-bold tracking-tight">
              Lithent Agent Workspace
            </Link>
            <span class="rounded-full bg-stone-100 px-3 py-1 text-xs font-medium text-stone-600">
              Router + WebMCP + Cmd+K Copilot
            </span>
          </div>
        </header>
        <main class="mx-auto max-w-4xl px-4 py-8">
          <div>{children}</div>
        </main>
        <ConfirmModal />
        <CopilotPanel />
        <ScrollRestoration />
        <Scripts />
      </body>
    </html>
  );
});

export default mount(() => () => <Outlet />);

/**
 * What the visitor reads. The text of `throw data('…', { status })` is for them
 * and arrives in production too.
 */
const messageOf = (error: unknown) =>
  isRouteErrorResponse(error) && typeof error.data === 'string' && error.data
    ? error.data
    : error instanceof Error
      ? error.message
      : 'Something went wrong while loading this route.';

export const ErrorBoundary = mount<RouteErrorBoundaryProps>(
  (_renew, props) => () => (
    <section class="rounded-2xl border border-stone-200 bg-white p-8 text-center">
      <h1 class="text-2xl font-bold">
        {isRouteErrorResponse(props.error)
          ? `${props.error.status} ${props.error.statusText}`
          : 'Unexpected Application Error'}
      </h1>
      <p class="mt-2 text-sm text-stone-600">{messageOf(props.error)}</p>
      <Link
        to="/"
        class="mt-5 inline-block rounded-lg bg-stone-900 px-4 py-2 text-sm font-medium text-white hover:bg-stone-700"
      >
        Back to board
      </Link>
    </section>
  )
);
