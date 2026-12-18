import { hydration } from 'lithent/ssr';
import { RouterProvider, createBrowserRouter } from '@lithent/router';
import type { HydrationData } from '@lithent/router';
import routes from 'virtual:lithent-router/routes';
import { initRouterAgent } from '@/agent/bridge';

declare global {
  interface Window {
    __lithentRouterState?: HydrationData;
  }
}

const router = createBrowserRouter(routes, {
  hydrationData: window.__lithentRouterState,
});

router.ready().then(() => {
  initRouterAgent(router);
  hydration(<RouterProvider router={router} />, document.documentElement);
});
