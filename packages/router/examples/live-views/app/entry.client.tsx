import { hydration } from 'lithent/ssr';
import {
  createBrowserRouter,
  RouterProvider,
  type HydrationData,
} from '@lithent/router';
import routes from 'virtual:lithent-router/routes';
const router = createBrowserRouter(routes, {
  hydrationData: (window as Window & { __lithentRouterState?: HydrationData })
    .__lithentRouterState,
});
await router.ready();
hydration(<RouterProvider router={router} />, document.documentElement);
document.documentElement.dataset.hydrated = 'true';
