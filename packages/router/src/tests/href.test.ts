import { describe, expect, it } from 'vitest';
import { createMemoryRouter, href, matchPath, matchRoutes } from '../index';

describe('href (#170)', () => {
  it('works without a registry and encodes dynamic values as single segments', () => {
    expect(href('/')).toBe('/');
    expect(
      href('/posts/:user-id/:slug', { 'user-id': 'a/b', slug: '글 ?#%' })
    ).toBe('/posts/a%2Fb/%EA%B8%80%20%3F%23%25');
    expect(href('/:lang?/about')).toBe('/about');
    expect(href('/:lang?/about', { lang: 'ko' })).toBe('/ko/about');
    expect(href('/docs/edit?/:id', { id: '5' })).toBe('/docs/edit/5');
  });

  it('rejects traversal and inherited values', () => {
    expect(() => href('/users/:id', { id: '..' })).toThrow(
      'Invalid path segment'
    );
    expect(() => href('/files/*', { '*': 'a/../b' })).toThrow(
      'Invalid path segment'
    );
    expect(() => href('/:constructor', {})).toThrow(
      'Missing required parameter'
    );
  });

  it('round trips literal escapes independently of encoded slashes', () => {
    for (const id of ['a%2Fb', 'a/b', '%252F', '%25', 'a%2fb', '글 ?#%']) {
      const path = '/posts/:id';
      expect(matchRoutes([{ path }], href(path, { id }))![0].params.id).toBe(
        id
      );
    }
  });

  it('preserves empty splat segments without creating protocol-relative URLs', () => {
    for (const path of ['/files/*', '/*']) {
      for (const value of ['a//b/', '/', '/files/a', 'a%2Fb//c']) {
        const url = href(path, { '*': value });
        expect(url.startsWith('//')).toBe(false);
        expect(matchRoutes([{ path }], url)![0].params['*']).toBe(value);
      }
    }
  });

  it('retains splat boundaries when adding a basename', () => {
    const router = createMemoryRouter([{ path: '/files/*' }], {
      basename: '/app',
      initialEntries: ['/app/files/a'],
    });
    try {
      expect(router.createHref(href('/files/*', { '*': 'a//b/' }))).toBe(
        '/app/files/a//b/'
      );
    } finally {
      router.dispose();
    }
  });

  it('keeps splat boundaries and reports missing values', () => {
    const url = href('/files/*', { '*': 'a b/c?#' });
    expect(url).toBe('/files/a%20b/c%3F%23');
    expect(matchPath('/files/*', url)).toBeTruthy();
    expect(() => href('/files/*')).toThrow('Missing required parameter "*"');
    expect(() => href('/users/:id', {})).toThrow(
      'Missing required parameter "id"'
    );
  });
});
