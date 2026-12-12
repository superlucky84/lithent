import type { Register } from './index';

type Routes = Register extends { routes: infer R } ? R : never;
type Params = Record<string, string | undefined>;
type HrefArgs = [Routes] extends [never]
  ? [pattern: string, params?: Params]
  : {
      [P in keyof Routes & string]: keyof Routes[P] extends never
        ? [pattern: P]
        : {} extends Routes[P]
          ? [pattern: P, params?: Routes[P]]
          : [pattern: P, params: Routes[P]];
    }[keyof Routes & string];

/** Interpolate a route pattern. Generated types are optional and never loaded at runtime. */
export function href(...args: HrefArgs): string;
export function href(pattern: string, params: Params = {}): string {
  const parts: string[] = [];
  for (const segment of pattern.split('/')) {
    if (!segment) continue;
    const match = /^:([\w-]+)(\?)?$/.exec(segment);
    if (!match && segment !== '*') {
      parts.push(segment.replace(/\?$/, ''));
      continue;
    }
    const key = match ? match[1] : '*';
    const value = Object.prototype.hasOwnProperty.call(params, key)
      ? params[key]
      : undefined;
    if (value == null || value === '') {
      if (match?.[2]) continue;
      throw new Error(`Missing required parameter "${key}" for "${pattern}"`);
    }
    const path = match ? [value] : value.split('/');
    for (const part of path) {
      if (part === '.' || part === '..') {
        throw new Error(`Invalid path segment "${part}" for "${key}"`);
      }
      parts.push(encodeURIComponent(part));
    }
  }
  const result = (pattern.startsWith('/') ? '/' : '') + parts.join('/');
  // An initial slash inside a root splat must stay on the current origin.
  return result.replace(/^\/\//, '/%2F');
}
