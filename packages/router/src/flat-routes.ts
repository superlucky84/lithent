import { posix } from 'node:path';
import type { RouteConfigEntry } from './routes';

// React Router's flat routes convention (`@react-router/fs-routes` 8.5.3,
// docs/router DESIGN §11), as a pure function of the files under the routes
// directory so the rules can be tested without a file system. The steps and
// their order follow React Router's own implementation, so the routes, their
// ids, their nesting and which file wins a collision come out the same.
// One difference (DC-22): only route modules (ROUTE_EXTENSIONS) are routes.
// React Router also takes `styles.css` or `LICENSE` as routes; such a route
// draws nothing, and `about.css` would even take `about.tsx`'s place.

/** Extensions of route modules, in the order a folder's `route` or `index` module is looked up. */
export const ROUTE_EXTENSIONS = ['.js', '.jsx', '.ts', '.tsx', '.md', '.mdx'];

export type FlatRoutesFromFilesOptions = {
  /** The routes directory, relative to the app directory. */
  prefix?: string;
  /** Globs (relative to the app directory) of files that are not routes. */
  ignoredRouteFiles?: string[];
  /** Where collisions are reported. */
  warn?: (message: string) => void;
};

type ManifestRoute = {
  id: string;
  file: string;
  path?: string;
  index?: true;
  parentId?: string;
};

/** Splits a route id into URL segments: `.` and `/` separate, `[ ]` escapes. */
const routeSegments = (routeId: string) => {
  const segments: string[] = [];
  const raws: string[] = [];
  let segment = '';
  let raw = '';
  let state: 'normal' | 'escape' | 'optional' | 'optionalEscape' = 'normal';
  const push = () => {
    if (!segment) return;
    for (const char of ['*', ':', '/']) {
      if (raw.includes(char)) {
        throw new Error(
          `Route segment "${char === '/' ? segment : raw}" for "${routeId}" cannot contain "${char}".`
        );
      }
    }
    segments.push(segment);
    raws.push(raw);
  };
  for (let index = 0; index < routeId.length; ) {
    const char = routeId[index++];
    const dynamic = () => {
      // `$` at the very end is a splat, anywhere else it starts a param.
      segment += index === routeId.length ? '*' : ':';
      raw += char;
    };
    if (state === 'normal') {
      if (char === '/' || char === '.' || char === '\\') {
        push();
        segment = raw = '';
      } else if (char === '[') {
        state = 'escape';
        raw += char;
      } else if (char === '(') {
        state = 'optional';
        raw += char;
      } else if (!segment && char === '$') {
        dynamic();
      } else {
        segment += char;
        raw += char;
      }
    } else if (state === 'escape') {
      if (char === ']') state = 'normal';
      else segment += char;
      raw += char;
    } else if (state === 'optional') {
      if (char === ')') {
        segment += '?';
        raw += char;
        state = 'normal';
      } else if (char === '[') {
        state = 'optionalEscape';
        raw += char;
      } else if (!segment && char === '$') {
        dynamic();
      } else {
        segment += char;
        raw += char;
      }
    } else {
      if (char === ']') state = 'optional';
      else segment += char;
      raw += char;
    }
  }
  push();
  return [segments, raws] as const;
};

/** `_name` is pathless, a trailing `_` leaves the parent's layout. */
const routePath = (
  segments: readonly string[],
  raws: readonly string[],
  isIndex: boolean
) => {
  const result: string[] = [];
  const count = isIndex ? segments.length - 1 : segments.length;
  for (let i = 0; i < count; i++) {
    let segment = segments[i];
    const raw = raws[i];
    if (segment.startsWith('_') && raw.startsWith('_')) continue;
    if (segment.endsWith('_') && raw.endsWith('_'))
      segment = segment.slice(0, -1);
    result.push(segment);
  }
  return result.length ? result.join('/') : undefined;
};

const collision = (kind: string, name: string, files: string[]) =>
  `Route ${kind} collision: "${name}". Only the first of these files is used:\n` +
  files.map((file, i) => `${i ? '  ignored' : '  used   '} ${file}`).join('\n');

/**
 * The route config for `files`, the paths of every file under the routes
 * directory relative to the app directory (`routes/about.tsx`,
 * `routes/concerts.$city/route.tsx`, …).
 */
export const flatRoutesFromFiles = (
  files: string[],
  {
    prefix = 'routes',
    ignoredRouteFiles = [],
    warn = message => console.error(message),
  }: FlatRoutesFromFilesOptions = {}
): RouteConfigEntry[] => {
  const ignored = [...new Set(['**/.*', ...ignoredRouteFiles])];
  const isIgnored = (path: string) =>
    ignored.some(glob => posix.matchesGlob(path, glob));

  // What sits directly in the routes directory: a file (null), or a folder
  // with the names of the files in it.
  const top = new Map<string, string[] | null>();
  for (const file of files) {
    const rest = file.slice(prefix.length + 1);
    const slash = rest.indexOf('/');
    if (slash < 0) {
      top.set(rest, null);
    } else {
      const folder = rest.slice(0, slash);
      const inside = top.get(folder) || [];
      inside.push(rest.slice(slash + 1));
      top.set(folder, inside);
    }
  }

  // A route module is a route; a folder is one through its `route` module, or
  // else its `index` module. Other files are not routes.
  const modules: string[] = [];
  for (const name of [...top.keys()].sort()) {
    const inside = top.get(name);
    const path = `${prefix}/${name}`;
    if (isIgnored(path)) continue;
    if (!inside) {
      if (ROUTE_EXTENSIONS.includes(posix.extname(name))) modules.push(path);
      continue;
    }
    const find = (base: string) =>
      ROUTE_EXTENSIONS.map(ext => base + ext).find(file =>
        inside.includes(file)
      );
    const route = find('route');
    const index = find('index');
    if (route && index) {
      // React Router reads the folder's segments with the routes directory
      // in front here, so a name it cannot use fails with that text.
      routeSegments(path);
      const [segments, raws] = routeSegments(name);
      warn(
        collision('path', '/' + (routePath(segments, raws, false) || ''), [
          `${path}/${route}`,
          `${path}/${index}`,
        ])
      );
    }
    if (route || index) modules.push(`${path}/${route || index}`);
  }

  // Route ids: the file without its extension, or the folder.
  const routeIds = new Map<string, string>();
  const idCollisions = new Map<string, string[]>();
  for (const file of modules) {
    const ext = posix.extname(file);
    const id =
      posix.dirname(file) === prefix
        ? file.slice(0, -ext.length)
        : posix.dirname(file);
    const taken = routeIds.get(id);
    if (taken) {
      idCollisions.set(id, [...(idCollisions.get(id) || [taken]), file]);
      continue;
    }
    routeIds.set(id, file);
  }

  // Longest ids first: a route's parent is the longest other id it starts
  // with, followed by `.` or `/`. A trailing `_` breaks the prefix.
  const sorted = [...routeIds].sort(([a], [b]) => b.length - a.length);
  const manifest: Record<string, ManifestRoute> = {};
  const fullPaths = new Map<string, string | undefined>();
  const unclaimed: string[] = [];
  for (const [id, file] of sorted) {
    const index = id.endsWith('_index');
    const [segments, raws] = routeSegments(id.slice(prefix.length + 1));
    const path = routePath(segments, raws, index);
    manifest[id] = { id, file, path };
    if (index) manifest[id].index = true;
    fullPaths.set(id, path);
    for (let i = unclaimed.length - 1; i >= 0; i--) {
      const child = unclaimed[i];
      if (
        child.startsWith(id) &&
        (child[id.length] === '.' || child[id.length] === '/')
      ) {
        manifest[child].parentId = id;
        unclaimed.splice(i, 1);
      }
    }
    unclaimed.push(id);
  }

  // Paths relative to the parent, and URL collisions: two routes on the same
  // URL keep the first. A route whose last part is pathless is not checked,
  // as pathless siblings may share a URL on purpose.
  const seen = new Map<string, ManifestRoute>();
  const urlCollisions = new Map<string, ManifestRoute[]>();
  for (const [id] of sorted) {
    const route = manifest[id];
    const full = fullPaths.get(id) || '';
    const parentPath = route.parentId
      ? fullPaths.get(route.parentId)
      : undefined;
    let path = route.path;
    if (parentPath && path) {
      path = path
        .slice(parentPath.length)
        .replace(/^\//, '')
        .replace(/\/$/, '');
    }
    route.parentId ||= 'root';
    route.path = path || undefined;

    const last = id
      .slice(prefix.length + 1)
      .split('.')
      .pop();
    if (last && last.startsWith('_') && last !== '_index') continue;
    const key = full + (route.index ? '?index' : '');
    const first = seen.get(key);
    seen.set(key, route);
    if (first && (full || route.index)) {
      urlCollisions.set(full, [...(urlCollisions.get(full) || [first]), route]);
    }
  }

  idCollisions.forEach((list, id) => warn(collision('id', id, list)));
  urlCollisions.forEach((list, url) => {
    list.slice(1).forEach(route => delete manifest[route.id]);
    warn(
      collision(
        'path',
        '/' + url,
        list.map(route => route.file)
      )
    );
  });

  // The manifest as a tree under the root route.
  const entries: Record<string, RouteConfigEntry> = {};
  for (const id in manifest) {
    const { file, path, index } = manifest[id];
    entries[id] = { id, file };
    if (path !== undefined) entries[id].path = path;
    if (index) entries[id].index = true;
  }
  const config: RouteConfigEntry[] = [];
  for (const id in entries) {
    const parentId = manifest[id].parentId;
    if (parentId === 'root') {
      config.push(entries[id]);
    } else {
      const parent = parentId && entries[parentId];
      if (parent) (parent.children ||= []).push(entries[id]);
    }
  }
  return config;
};
