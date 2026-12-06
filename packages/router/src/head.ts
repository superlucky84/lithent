import { Fragment, h, mount, mountCallback, useRenew } from 'lithent';
import type { MiddleStateWDom, TagFunction } from 'lithent';
import { isRouteLoading } from './components';
import { appLocation, routerOf } from './context';
import { uiMatches } from './hooks';
import type { UIMatch } from './hooks';
import type { Location } from './history';
import type { DataRouteMatch, LoaderData, RouterState } from './router';
import type { Params } from './types';

// `<Meta />` and `<Links />` (docs/router DC-30, #150): separate exports that
// tree-shake completely out of apps that don't import them (`ROUTER_TYPICAL` +0B).

/** One entry returned by a route's `meta()` export (React Router 8.x shape). */
export type MetaDescriptor =
  | { title: string }
  | { charSet: 'utf-8' | string }
  | { name: string; content: string }
  | { property: string; content: string }
  | { httpEquiv: string; content: string }
  | { tagName: 'meta' | 'link'; [attribute: string]: unknown }
  | { 'script:ld+json': Record<string, unknown> }
  | Record<string, unknown>;

export type MetaArgs<L = unknown> = {
  data: LoaderData<L>;
  params: Params;
  location: Location;
  matches: UIMatch[];
  error?: unknown;
};

export type MetaFunction<L = unknown> = (args: MetaArgs<L>) => MetaDescriptor[];

/** One entry returned by a route's `links()` export. */
export type LinkDescriptor = {
  rel: string;
  href?: string;
  [attribute: string]: unknown;
};

export type LinksFunction = () => LinkDescriptor[];

const escapeJson = (value: unknown) => {
  const json = JSON.stringify(value);
  return json
    ? json.replace(
        /[<>&\u2028\u2029]/g,
        c => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`
      )
    : null;
};

const renderMetaDescriptor = (desc: MetaDescriptor): MiddleStateWDom => {
  if (!desc || typeof desc !== 'object') return null;
  if ('title' in desc && desc.title != null) {
    return h('title', {}, String(desc.title));
  }
  if ('script:ld+json' in desc && desc['script:ld+json'] != null) {
    const innerHTML = escapeJson(desc['script:ld+json']);
    return innerHTML
      ? h('script', { type: 'application/ld+json', innerHTML })
      : null;
  }
  const { tagName, charSet, httpEquiv, ...rest } = desc as Record<
    string,
    unknown
  >;
  const attrs: Record<string, unknown> = { ...rest };
  if (charSet != null) attrs.charset = charSet;
  if (httpEquiv != null) attrs['http-equiv'] = httpEquiv;
  return h(tagName === 'link' ? 'link' : 'meta', attrs);
};

const committedChanged = (a: RouterState, b: RouterState) =>
  a.location !== b.location ||
  a.matches !== b.matches ||
  a.loaderData !== b.loaderData ||
  a.errors !== b.errors ||
  a.initialized !== b.initialized;

/** Active match range: matches below an active error boundary are inactive. */
const activeBoundary = (
  matches: DataRouteMatch[],
  errors: Record<string, unknown> | null
) => {
  let end = matches.length - 1;
  let error: unknown;
  if (errors) {
    for (let i = 0; i < matches.length; i++) {
      const id = matches[i].route.id;
      if (id in errors) {
        end = i;
        error = errors[id];
        break;
      }
    }
  }
  return { end, error };
};

/**
 * Renders the active route's `meta()` descriptors inside root `Layout`'s
 * `<head>` (DC-30, #150). Follows React Router 8.x: the deepest matched route
 * (up to any active error boundary) that exports `meta` wins.
 */
export const Meta: TagFunction = /*#__PURE__*/ mount(() => {
  const router = routerOf('Meta');
  const renew = useRenew();
  let seen = router.state;

  mountCallback(() => {
    const update = () => {
      const next = router.state;
      if (committedChanged(seen, next)) {
        seen = next;
        renew();
      }
    };
    update();
    return router.subscribe(update);
  });

  return (): MiddleStateWDom => {
    const { state } = router;
    const { matches, errors } = state;
    const { end, error } = activeBoundary(matches, errors);
    let chosen = -1;
    for (let i = end; i >= 0; i--) {
      const route = matches[i].route;
      if (
        typeof route.meta === 'function' &&
        ((errors && route.id in errors) ||
          !isRouteLoading(router, state, route))
      ) {
        chosen = i;
        break;
      }
    }
    if (chosen < 0) return h(Fragment as unknown as TagFunction, {});
    const match = matches[chosen];
    const descriptors = match.route.meta!({
      data: state.loaderData[match.route.id] as never,
      params: match.params,
      location: appLocation(router, state.location),
      matches: uiMatches(state),
      ...(error !== undefined ? { error } : null),
    });
    if (!Array.isArray(descriptors) || !descriptors.length) {
      return h(Fragment as unknown as TagFunction, {});
    }
    return h(
      Fragment as unknown as TagFunction,
      {},
      ...descriptors.map(renderMetaDescriptor).filter(Boolean)
    );
  };
}) as unknown as TagFunction;

const linkKey = (desc: LinkDescriptor) =>
  Object.keys(desc)
    .sort()
    .map(k => `${k}=${JSON.stringify(desc[k])}`)
    .join('&');

/**
 * Renders the deduplicated `links()` descriptors of all matched routes from
 * root to leaf inside root `Layout`'s `<head>` (DC-30, #150).
 */
export const Links: TagFunction = /*#__PURE__*/ mount(() => {
  const router = routerOf('Links');
  const renew = useRenew();
  let seen = router.state;

  mountCallback(() => {
    const update = () => {
      const next = router.state;
      if (committedChanged(seen, next)) {
        seen = next;
        renew();
      }
    };
    update();
    return router.subscribe(update);
  });

  return (): MiddleStateWDom => {
    const { state } = router;
    const { end } = activeBoundary(state.matches, state.errors);
    const seenKeys = new Set<string>();
    const elements: MiddleStateWDom[] = [];
    for (let i = 0; i <= end; i++) {
      const { route } = state.matches[i];
      if (typeof route.links !== 'function') continue;
      const list = route.links();
      if (!Array.isArray(list)) continue;
      for (const desc of list) {
        if (!desc || typeof desc !== 'object') continue;
        const key = linkKey(desc);
        if (seenKeys.has(key)) continue;
        seenKeys.add(key);
        elements.push(h('link', desc as Record<string, unknown>));
      }
    }
    return h(Fragment as unknown as TagFunction, {}, ...elements);
  };
}) as unknown as TagFunction;
