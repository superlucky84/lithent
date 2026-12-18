import { flatRoutes } from '@lithent/router/fs-routes';
import type { RouteConfig } from '@lithent/router/routes';

export default flatRoutes() satisfies Promise<RouteConfig>;
