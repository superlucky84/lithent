// `@lithent/router/virtual`: the type of the module the Vite plugin serves.
// Reference it once, for example in `src/vite-env.d.ts`:
//
//   /// <reference types="@lithent/router/virtual" />
//
// or with `"types": ["@lithent/router/virtual"]` in tsconfig.json.

declare module 'virtual:lithent-router/routes' {
  import type { RouteObject } from '@lithent/router';

  /** The routes of `routes.ts` under the root route, every module lazy. */
  const routes: RouteObject[];
  export default routes;
}
