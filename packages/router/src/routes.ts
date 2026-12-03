// `@lithent/router/routes`: the helpers a `routes.ts` file uses, with React
// Router's names and arguments (docs/router DESIGN §10.1). They only describe
// routes; the Vite plugin turns the description into route objects.

/** One route of a `routes.ts` file. `file` is relative to the app directory. */
export type RouteConfigEntry = {
  id?: string;
  path?: string;
  index?: boolean;
  caseSensitive?: boolean;
  file: string;
  children?: RouteConfigEntry[];
};

export type RouteConfig = RouteConfigEntry[] | Promise<RouteConfigEntry[]>;

type EntryOptions = { id?: string; caseSensitive?: boolean };

const entry = (
  fields: Omit<RouteConfigEntry, 'children'>,
  optionsOrChildren?: EntryOptions | RouteConfigEntry[],
  children?: RouteConfigEntry[]
): RouteConfigEntry => {
  const options = Array.isArray(optionsOrChildren) ? {} : optionsOrChildren;
  const kids = Array.isArray(optionsOrChildren) ? optionsOrChildren : children;
  return { ...fields, ...options, ...(kids ? { children: kids } : null) };
};

/** A route with a path: `route(':category', 'routes/category.tsx', [children])`. */
export const route = (
  path: string | null | undefined,
  file: string,
  optionsOrChildren?: EntryOptions | RouteConfigEntry[],
  children?: RouteConfigEntry[]
) =>
  entry(path == null ? { file } : { path, file }, optionsOrChildren, children);

/** The route drawn at its parent's own path. */
export const index = (file: string, options?: EntryOptions) =>
  entry({ index: true, file }, options);

/** A route without a path that wraps its children. */
export const layout = (
  file: string,
  optionsOrChildren?: EntryOptions | RouteConfigEntry[],
  children?: RouteConfigEntry[]
) => entry({ file }, optionsOrChildren, children);

const joinPaths = (a: string, b: string) =>
  `${a.replace(/\/+$/, '')}/${b.replace(/^\/+/, '')}`;

/**
 * The same routes under a path prefix, without a route of its own. An index
 * route stays an index at the prefix; a layout passes it to its children.
 */
export const prefix = (
  prefixPath: string,
  routes: RouteConfigEntry[]
): RouteConfigEntry[] =>
  routes.map(r =>
    r.index || typeof r.path === 'string'
      ? { ...r, path: r.path ? joinPaths(prefixPath, r.path) : prefixPath }
      : { ...r, children: r.children && prefix(prefixPath, r.children) }
  );
