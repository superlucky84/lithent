import { describe, expect, it } from 'vitest';
import { createPath, parsePath, resolvePath } from '../index';
import { joinPaths, normalizePathname, stripBasename } from '../path';

describe('parsePath / createPath', () => {
  it('splits and joins pathname, search and hash', () => {
    expect(parsePath('/a/b?x=1&y=2#top')).toEqual({
      pathname: '/a/b',
      search: '?x=1&y=2',
      hash: '#top',
    });
    expect(parsePath('?x=1')).toEqual({ search: '?x=1' });
    expect(parsePath('#h')).toEqual({ hash: '#h' });
    expect(parsePath('')).toEqual({});
    expect(createPath({ pathname: '/a', search: 'x=1', hash: 'h' })).toBe(
      '/a?x=1#h'
    );
    expect(createPath({ search: '?', hash: '#' })).toBe('/');
  });

  it('round-trips', () => {
    for (const url of ['/', '/a', '/a?x=1', '/a#h', '/a/b?x=1#h']) {
      expect(createPath(parsePath(url))).toBe(url);
    }
  });
});

describe('resolvePath', () => {
  it.each([
    ['/x', '/a/b', '/x'],
    ['c', '/a/b', '/a/b/c'],
    ['./c', '/a/b', '/a/b/c'],
    ['..', '/a/b', '/a'],
    ['../c', '/a/b', '/a/c'],
    ['../../..', '/a/b', '/'],
    ['', '/a/b', '/a/b'],
    ['c', '/a/b/', '/a/b/c'],
  ])('%s from %s → %s', (to, from, expected) => {
    expect(resolvePath(to, from).pathname).toBe(expected);
  });

  it('normalizes search and hash and keeps them with an empty pathname', () => {
    expect(resolvePath('?q=1#h', '/a')).toEqual({
      pathname: '/a',
      search: '?q=1',
      hash: '#h',
    });
    expect(resolvePath({ pathname: '/b', search: 'q=1' }, '/a')).toEqual({
      pathname: '/b',
      search: '?q=1',
      hash: '',
    });
  });
});

describe('helpers', () => {
  it('joinPaths collapses slashes, normalizePathname fixes the ends', () => {
    expect(joinPaths(['/', 'a', '/b/', 'c'])).toBe('/a/b/c');
    expect(normalizePathname('a/b/')).toBe('/a/b');
    expect(normalizePathname('/')).toBe('/');
  });

  it('stripBasename', () => {
    expect(stripBasename('/app/a', '/')).toBe('/app/a');
    expect(stripBasename('/app/a', '/app')).toBe('/a');
    expect(stripBasename('/app', '/app')).toBe('/');
    expect(stripBasename('/apple', '/app')).toBeNull();
  });
});
