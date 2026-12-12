import { describe, expect, it } from 'vitest';
import { href, matchPath } from '../index';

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
