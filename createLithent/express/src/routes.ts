import { flatRoutes } from '@lithent/router/fs-routes';
import type { RouteConfig } from '@lithent/router/routes';

// URLs come from the file names in src/routes (React Router's flat routes):
//
//   _index.tsx               /
//   $category.tsx            /:category
//   $category_.$recipe.tsx   /:category/:recipe
//
// Add a page by adding a file. `.` separates URL segments and nests a route
// inside the one named before it (which then draws <Outlet />), `$name` is a
// param, `_name` is a layout without a path, and a `_` after a segment
// (`$category_`) keeps the page out of that segment's layout. `.mdx` files
// are pages too. See the README for the whole table.
export default flatRoutes() satisfies Promise<RouteConfig>;

// Prefer listing every route by hand? Delete the export above and uncomment
// this one: nothing else changes (the route ids stay the same). The files can
// keep their names or take any name you like.
//
// import { index, route } from '@lithent/router/routes';
//
// export default [
//   index('routes/_index.tsx'),
//   route(':category', 'routes/$category.tsx'),
//   route(':category/:recipe', 'routes/$category_.$recipe.tsx'),
// ] satisfies RouteConfig;
