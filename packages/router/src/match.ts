/**
 * Route matching. The flattening, scoring and pattern rules follow React
 * Router's `matchRoutes` (MIT License — Copyright (c) React Training LLC
 * 2015-2019, Remix Software Inc. 2020-2021, Shopify Inc. 2022-2023), so a route
 * tree ranks the same way in both (DESIGN §4, DC-1). The server and the browser
 * use this one module (RQ-2).
 */
import { joinPaths, normalizePathname, parsePath, stripBasename } from './path';
import type {
  MatchableRoute,
  Params,
  Path,
  PathMatch,
  PathPattern,
  RouteMatch,
} from './types';

type RouteMeta<R> = {
  relativePath: string;
  caseSensitive: boolean;
  childrenIndex: number;
  route: R;
};

type RouteBranch<R> = {
  path: string;
  score: number;
  routesMeta: RouteMeta<R>[];
};

// --- scoring -----------------------------------------------------------------

const paramRe = /^:[\w-]+$/;
const dynamicSegmentValue = 3;
const indexRouteValue = 2;
const emptySegmentValue = 1;
const staticSegmentValue = 10;
const splatPenalty = -2;
const isSplat = (segment: string) => segment === '*';

/**
 * Segment count, plus 10 per static segment, 3 per `:param`, 1 per empty
 * segment, +2 for an index route and −2 when there is a splat.
 */
export const computeScore = (
  path: string,
  index: boolean | undefined
): number => {
  const segments = path.split('/');
  let score = segments.length;
  if (segments.some(isSplat)) score += splatPenalty;
  if (index) score += indexRouteValue;

  return segments
    .filter(segment => !isSplat(segment))
    .reduce(
      (total, segment) =>
        total +
        (paramRe.test(segment)
          ? dynamicSegmentValue
          : segment === ''
            ? emptySegmentValue
            : staticSegmentValue),
      score
    );
};

/** Ties go to declaration order, but only between siblings. */
const compareIndexes = (a: number[], b: number[]): number => {
  const siblings =
    a.length === b.length && a.slice(0, -1).every((n, i) => n === b[i]);
  return siblings ? a[a.length - 1] - b[b.length - 1] : 0;
};

const rankRouteBranches = <R>(branches: RouteBranch<R>[]): void => {
  branches.sort((a, b) =>
    a.score !== b.score
      ? b.score - a.score
      : compareIndexes(
          a.routesMeta.map(meta => meta.childrenIndex),
          b.routesMeta.map(meta => meta.childrenIndex)
        )
  );
};

// --- flattening ----------------------------------------------------------------

/**
 * `/:lang?/about` → `['/:lang/about', '/about']`: every combination of the
 * optional segments being present or absent, present first.
 */
export const explodeOptionalSegments = (path: string): string[] => {
  const segments = path.split('/');
  if (segments.length === 0) return [];

  const [first, ...rest] = segments;
  const isOptional = first.endsWith('?');
  const required = first.replace(/\?$/, '');

  if (rest.length === 0) return isOptional ? [required, ''] : [required];

  const restExploded = explodeOptionalSegments(rest.join('/'));
  const result = restExploded.map(subpath =>
    subpath === '' ? required : [required, subpath].join('/')
  );
  if (isOptional) result.push(...restExploded);

  return result.map(exploded =>
    path.startsWith('/') && exploded === '' ? '/' : exploded
  );
};

const flattenRoutes = <R extends MatchableRoute>(
  routes: R[],
  branches: RouteBranch<R>[] = [],
  parentsMeta: RouteMeta<R>[] = [],
  parentPath = ''
): RouteBranch<R>[] => {
  const flattenRoute = (route: R, index: number, relativePath?: string) => {
    const meta: RouteMeta<R> = {
      relativePath:
        relativePath === undefined ? route.path || '' : relativePath,
      caseSensitive: route.caseSensitive === true,
      childrenIndex: index,
      route,
    };

    if (meta.relativePath.startsWith('/')) {
      if (!meta.relativePath.startsWith(parentPath)) {
        throw new Error(
          `Route path "${meta.relativePath}" must start with the parent path "${parentPath}" or be relative.`
        );
      }
      meta.relativePath = meta.relativePath.slice(parentPath.length);
    }

    const path = joinPaths([parentPath, meta.relativePath]);
    const routesMeta = parentsMeta.concat(meta);

    if (route.children && route.children.length > 0) {
      if (route.index === true) {
        // Same words as the router's own check (toDataRoutes).
        throw new Error(`Index route "${path}" has children`);
      }
      flattenRoutes(route.children as R[], branches, routesMeta, path);
    }

    // A route without a path matches only through its children, unless it is
    // an index route.
    if (route.path == null && !route.index) return;

    branches.push({ path, score: computeScore(path, route.index), routesMeta });
  };

  routes.forEach((route, index) => {
    if (route.path === '' || !route.path?.includes('?')) {
      flattenRoute(route, index);
    } else {
      for (const exploded of explodeOptionalSegments(route.path)) {
        flattenRoute(route, index, exploded);
      }
    }
  });

  return branches;
};

// --- patterns ------------------------------------------------------------------

type CompiledParam = { paramName: string; isOptional?: boolean };

const compilePath = (
  path: string,
  caseSensitive = false,
  end = true
): [RegExp, CompiledParam[]] => {
  const params: CompiledParam[] = [];
  let source =
    '^' +
    path
      .replace(/\/*\*?$/, '') // trailing "/" and "/*" are handled below
      .replace(/^\/*/, '/') // exactly one leading "/"
      .replace(/[\\.*+^${}|()[\]]/g, '\\$&') // escape regex characters
      .replace(
        /\/:([\w-]+)(\?)?/g,
        (_: string, paramName: string, isOptional?: string) => {
          params.push({ paramName, isOptional: isOptional != null });
          return isOptional ? '/?([^\\/]+)?' : '/([^\\/]+)';
        }
      );

  if (path.endsWith('*')) {
    params.push({ paramName: '*' });
    source += path === '*' || path === '/*' ? '(.*)$' : '(?:\\/(.+)|\\/*)$';
  } else if (end) {
    source += '\\/*$';
  } else if (path !== '' && path !== '/') {
    source += '(?:(?=\\/|$))';
  }

  return [new RegExp(source, caseSensitive ? undefined : 'i'), params];
};

/**
 * Match one pattern against a pathname. A string pattern matches the whole
 * pathname without case.
 */
export const matchPath = (
  pattern: PathPattern | string,
  pathname: string
): PathMatch | null => {
  const full: PathPattern =
    typeof pattern === 'string'
      ? { path: pattern, caseSensitive: false, end: true }
      : pattern;
  const [matcher, compiledParams] = compilePath(
    full.path,
    full.caseSensitive,
    full.end ?? true
  );

  const found = pathname.match(matcher);
  if (!found) return null;

  const matchedPathname = found[0];
  let pathnameBase = matchedPathname.replace(/(.)\/+$/, '$1');
  const captures = found.slice(1);

  const params = compiledParams.reduce<Record<string, string | undefined>>(
    (memo, { paramName, isOptional }, index) => {
      const value = captures[index];
      if (paramName === '*') {
        const splat = value || '';
        pathnameBase = matchedPathname
          .slice(0, matchedPathname.length - splat.length)
          .replace(/(.)\/+$/, '$1');
      }
      memo[paramName] =
        isOptional && !value
          ? undefined
          : (value || '').replace(/%2F/g, '/').replace(/%25(?=25|2F)/g, '%');
      return memo;
    },
    {}
  );

  return { params, pathname: matchedPathname, pathnameBase, pattern: full };
};

/**
 * Decode each segment but keep an encoded "/" inside a segment, so `%2F`
 * stays part of one param. A malformed escape leaves the path as it was.
 */
const decodePath = (value: string): string => {
  try {
    return (
      value
        .split('/')
        // Protect a literal %2F (and its escape prefix) before marking slashes.
        .map(segment =>
          decodeURIComponent(segment)
            .replace(/%(?=25|2F)/g, '%25')
            .replace(/\//g, '%2F')
        )
        .join('/')
    );
  } catch {
    return value;
  }
};

const matchRouteBranch = <R extends MatchableRoute>(
  branch: RouteBranch<R>,
  pathname: string
): RouteMatch<R>[] | null => {
  const matchedParams: Record<string, string | undefined> = {};
  let matchedPathname = '/';
  const matches: RouteMatch<R>[] = [];

  for (let i = 0; i < branch.routesMeta.length; i++) {
    const meta = branch.routesMeta[i];
    const end = i === branch.routesMeta.length - 1;
    const remaining =
      matchedPathname === '/'
        ? pathname
        : pathname.slice(matchedPathname.length) || '/';

    const found = matchPath(
      { path: meta.relativePath, caseSensitive: meta.caseSensitive, end },
      remaining
    );
    if (!found) return null;

    Object.assign(matchedParams, found.params);
    matches.push({
      // One shared object: a parent match also carries its children's params.
      params: matchedParams as Params,
      pathname: joinPaths([matchedPathname, found.pathname]),
      pathnameBase: normalizePathname(
        joinPaths([matchedPathname, found.pathnameBase])
      ),
      route: meta.route,
    });

    if (found.pathnameBase !== '/') {
      matchedPathname = joinPaths([matchedPathname, found.pathnameBase]);
    }
  }

  return matches;
};

/**
 * Match a location against a route tree. Returns the matched routes from the
 * root to the leaf, or `null` when nothing matches or the location is outside
 * `basename`. Declaration order only breaks ties between siblings.
 */
export const matchRoutes = <R extends MatchableRoute>(
  routes: R[],
  location: Partial<Path> | string,
  basename = '/'
): RouteMatch<R>[] | null => {
  const { pathname: rawPathname = '/' } =
    typeof location === 'string' ? parsePath(location) : location;
  const pathname = stripBasename(rawPathname || '/', basename);
  if (pathname == null) return null;

  const branches = flattenRoutes(routes);
  rankRouteBranches(branches);

  const decoded = decodePath(pathname);
  for (const branch of branches) {
    const matches = matchRouteBranch(branch, decoded);
    if (matches) return matches;
  }

  return null;
};
