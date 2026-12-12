import { createBrowserRouter } from '@lithent/router';
import Root, { ErrorBoundary, Layout } from '@/root';

// Data mode: the routes as objects, each page loaded when it is first
// visited. The ids are the ones framework mode gives the same files.
export const router = createBrowserRouter([
  {
    id: 'root',
    path: '/',
    Component: Root,
    Layout,
    ErrorBoundary,
    children: [
      {
        id: 'routes/_index',
        index: true,
        lazy: () => import('@/routes/_index'),
      },
      {
        id: 'routes/$category',
        path: ':category',
        lazy: () => import('@/routes/$category'),
      },
      {
        id: 'routes/$category_.$recipe',
        path: ':category/:recipe',
        lazy: () => import('@/routes/$category_.$recipe'),
      },
    ],
  },
]);

// Framework mode: routes from the file names in src/routes, as in the express
// template (see the README). The page files stay as they are:
//   1. vite.config.js: uncomment the two lithentRouter lines.
//   2. src/routes.ts: uncomment the export.
//   3. Here: delete the router above and its imports, and uncomment these.
//
// import { createBrowserRouter } from '@lithent/router';
// import routes from 'virtual:lithent-router/routes';
//
// export const router = createBrowserRouter(routes);
