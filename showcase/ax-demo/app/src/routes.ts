import type { RouteObject } from '@lithent/router';
import { loadCatalog } from '@/data/catalog';
import Root, { ErrorBoundary } from '@/root';
import Account, { loader as accountLoader } from '@/routes/account';
import Cart from '@/routes/cart';
import Home from '@/routes/home';
import ProductPage, { loader as productLoader } from '@/routes/product';

export const routes: RouteObject[] = [
  {
    id: 'root',
    path: '/',
    Component: Root,
    ErrorBoundary,
    children: [
      { id: 'home', index: true, loader: loadCatalog, Component: Home },
      {
        id: 'product',
        path: 'products/:id',
        loader: productLoader,
        Component: ProductPage,
      },
      { id: 'cart', path: 'cart', Component: Cart },
      {
        id: 'account',
        path: 'account',
        loader: accountLoader,
        Component: Account,
      },
    ],
  },
];
