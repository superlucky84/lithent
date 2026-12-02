import { hydration } from 'lithent/ssr';
import { RouterProvider, createBrowserRouter } from '@lithent/router';
import type { HydrationData } from '@lithent/router';
import routes from 'virtual:lithent-router/routes';

declare global {
  interface Window {
    __lithentRouterState?: HydrationData;
  }
}

// The server's data: the first render runs no loader and matches its HTML.
const router = createBrowserRouter(routes, {
  hydrationData: window.__lithentRouterState,
});

// Load the matched routes' modules, then take over the server's document.
router.ready().then(() => {
  hydration(<RouterProvider router={router} />, document.documentElement);
});
