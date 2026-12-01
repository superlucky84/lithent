/**
 * Path helpers. The rules follow React Router (MIT License — Copyright (c)
 * React Training LLC 2015-2019, Remix Software Inc. 2020-2021, Shopify Inc.
 * 2022-2023) so that code and behavior can move between the two (DESIGN DC-1).
 */
import type { Path, To } from './types';

/** Join path pieces and collapse repeated slashes. */
export const joinPaths = (paths: string[]): string =>
  paths.join('/').replace(/\/\/+/g, '/');

/** One leading slash, no trailing slash ("/" stays "/"). */
export const normalizePathname = (pathname: string): string =>
  pathname.replace(/\/+$/, '').replace(/^\/*/, '/');

const normalizeSearch = (search: string): string =>
  !search || search === '?'
    ? ''
    : search.startsWith('?')
      ? search
      : `?${search}`;

const normalizeHash = (hash: string): string =>
  !hash || hash === '#' ? '' : hash.startsWith('#') ? hash : `#${hash}`;

/** Split a URL string into pathname, search and hash. Missing parts stay absent. */
export const parsePath = (path: string): Partial<Path> => {
  const parsed: Partial<Path> = {};
  if (!path) return parsed;

  const hashIndex = path.indexOf('#');
  if (hashIndex >= 0) {
    parsed.hash = path.slice(hashIndex);
    path = path.slice(0, hashIndex);
  }
  const searchIndex = path.indexOf('?');
  if (searchIndex >= 0) {
    parsed.search = path.slice(searchIndex);
    path = path.slice(0, searchIndex);
  }
  if (path) parsed.pathname = path;

  return parsed;
};

/** Build a URL string from its parts. */
export const createPath = ({
  pathname = '/',
  search = '',
  hash = '',
}: Partial<Path>): string => {
  let url = pathname;
  if (search && search !== '?')
    url += search.startsWith('?') ? search : `?${search}`;
  if (hash && hash !== '#') url += hash.startsWith('#') ? hash : `#${hash}`;
  return url;
};

const resolvePathname = (
  relativePath: string,
  fromPathname: string
): string => {
  const segments = fromPathname.replace(/\/+$/, '').split('/');

  relativePath.split('/').forEach(segment => {
    if (segment === '..') {
      if (segments.length > 1) segments.pop();
    } else if (segment !== '.') {
      segments.push(segment);
    }
  });

  return segments.length > 1 ? segments.join('/') : '/';
};

/**
 * Resolve `to` against `fromPathname`: an absolute pathname is kept, a
 * relative one (`child`, `./child`, `../sibling`) is joined segment by
 * segment, and a missing pathname means `fromPathname` itself.
 */
export const resolvePath = (to: To, fromPathname = '/'): Path => {
  const {
    pathname: toPathname,
    search = '',
    hash = '',
  } = typeof to === 'string' ? parsePath(to) : to;

  const pathname = toPathname
    ? toPathname.startsWith('/')
      ? toPathname
      : resolvePathname(toPathname, fromPathname)
    : fromPathname;

  return {
    pathname,
    search: normalizeSearch(search),
    hash: normalizeHash(hash),
  };
};

/**
 * Remove `basename` from the front of `pathname`. Returns `null` when the
 * pathname is outside the basename (compared without case, at a segment
 * boundary: `/app` does not own `/application`).
 */
export const stripBasename = (
  pathname: string,
  basename: string
): string | null => {
  if (basename === '/') return pathname;
  if (!pathname.toLowerCase().startsWith(basename.toLowerCase())) return null;

  const start = basename.endsWith('/') ? basename.length - 1 : basename.length;
  const next = pathname.charAt(start);
  if (next && next !== '/') return null;

  return pathname.slice(start) || '/';
};
