import { describe, expect, it } from 'vitest';
import { matchPath, matchRoutes } from '../index';
import { computeScore, explodeOptionalSegments } from '../match';

type R = {
  id: string;
  path?: string;
  index?: boolean;
  caseSensitive?: boolean;
  children?: R[];
};

const ids = (routes: R[], location: string, basename?: string) =>
  matchRoutes(routes, location, basename)?.map(m => m.route.id) ?? null;

const leaf = (routes: R[], location: string) => {
  const matches = matchRoutes(routes, location);
  return matches ? matches[matches.length - 1].route.id : null;
};

describe('ranking (independent of declaration order)', () => {
  // The same table React Router ranks; declared deliberately out of order.
  const routes: R[] = [
    { id: 'catchall', path: '*' },
    { id: 'five', path: '/:one/:two/:three/:four/:five' },
    { id: 'files', path: '/files' },
    { id: 'files-splat', path: '/files/*' },
    { id: 'groups', path: '/groups' },
    { id: 'group', path: '/groups/:groupId' },
    { id: 'group-main', path: '/groups/main' },
    { id: 'group-users', path: '/groups/:groupId/users' },
    { id: 'main-users', path: '/groups/main/users' },
    { id: 'users-splat', path: '/groups/:groupId/users/*' },
    { id: 'user', path: '/groups/:groupId/users/:userId' },
    { id: 'group-me', path: '/groups/:groupId/users/me' },
    { id: 'main-me', path: '/groups/main/users/me' },
    { id: 'root', path: '/' },
  ];

  it.each([
    ['/groups/main/users/me', 'main-me'],
    ['/groups/other/users/me', 'group-me'],
    ['/groups/123/users/456', 'user'],
    ['/groups/main/users/a/b', 'users-splat'],
    ['/groups/main/users', 'main-users'],
    ['/groups/123/users', 'group-users'],
    ['/groups/main', 'group-main'],
    ['/groups/123', 'group'],
    ['/groups', 'groups'],
    ['/files/some/long/path', 'files-splat'],
    ['/files', 'files'],
    ['/one/two/three/four/five', 'five'],
    ['/', 'root'],
    ['/no/where', 'catchall'],
  ])('%s → %s', (location, expected) => {
    expect(leaf(routes, location)).toBe(expected);
  });

  it('the express template case: a fixed segment beats a param at the first difference', () => {
    // sortFiles.js: `blog._slug.tsx` (/blog/:slug) before `index._category._recipe.tsx` (/:category/:recipe)
    const tree: R[] = [
      { id: 'recipe', path: '/:category/:recipe' },
      { id: 'blog-post', path: '/blog/:slug' },
      { id: 'category', path: '/:category' },
      { id: 'home', path: '/' },
    ];
    expect(leaf(tree, '/blog/hello')).toBe('blog-post');
    expect(leaf(tree, '/pasta/carbonara')).toBe('recipe');
    expect(leaf(tree, '/pasta')).toBe('category');
    expect(leaf(tree, '/')).toBe('home');
  });

  it('equal scores between siblings keep declaration order', () => {
    const tree: R[] = [
      { id: 'a', path: '/:x' },
      { id: 'b', path: '/:y' },
    ];
    expect(leaf(tree, '/v')).toBe('a');
    expect(leaf([...tree].reverse(), '/v')).toBe('b');
  });

  it('computeScore matches the documented weights', () => {
    expect(computeScore('/groups/:id', false)).toBe(3 + 1 + 10 + 3); // 3 segments, "", static, param
    expect(computeScore('/files/*', false)).toBe(3 - 2 + 1 + 10);
    expect(computeScore('/', true)).toBe(2 + 2 + 1 + 1);
  });
});

describe('nested routes', () => {
  const tree: R[] = [
    {
      id: 'root',
      path: '/',
      children: [
        { id: 'home', index: true },
        {
          id: 'category',
          path: ':category',
          children: [
            { id: 'category-index', index: true },
            { id: 'recipe', path: ':recipe' },
          ],
        },
        {
          id: 'auth',
          children: [{ id: 'login', path: 'login' }],
        },
      ],
    },
  ];

  it('returns matches from the root to the leaf', () => {
    expect(ids(tree, '/')).toEqual(['root', 'home']);
    expect(ids(tree, '/pasta')).toEqual(['root', 'category', 'category-index']);
    expect(ids(tree, '/pasta/carbonara')).toEqual([
      'root',
      'category',
      'recipe',
    ]);
  });

  it('a pathless layout adds no segment', () => {
    expect(ids(tree, '/login')).toEqual(['root', 'auth', 'login']);
  });

  it('every match shares the full params, pathnames grow per level', () => {
    const matches = matchRoutes(tree, '/pasta/carbonara')!;
    expect(matches[0].params).toEqual({
      category: 'pasta',
      recipe: 'carbonara',
    });
    expect(matches[0].params).toBe(matches[2].params);
    expect(matches.map(m => m.pathname)).toEqual([
      '/',
      '/pasta',
      '/pasta/carbonara',
    ]);
    expect(matches.map(m => m.pathnameBase)).toEqual([
      '/',
      '/pasta',
      '/pasta/carbonara',
    ]);
  });

  it('nothing matches → null', () => {
    expect(matchRoutes(tree, '/pasta/carbonara/extra')).toBeNull();
  });

  it('an index route with children is rejected', () => {
    expect(() =>
      matchRoutes(
        [{ id: 'x', index: true, children: [{ id: 'y', path: 'y' }] }],
        '/'
      )
    ).toThrow(/index routes must not have child routes/);
  });

  it('an absolute child path must start with the parent path', () => {
    const ok: R[] = [
      { id: 'p', path: '/a', children: [{ id: 'c', path: '/a/b' }] },
    ];
    expect(ids(ok, '/a/b')).toEqual(['p', 'c']);
    const bad: R[] = [
      { id: 'p', path: '/a', children: [{ id: 'c', path: '/x' }] },
    ];
    expect(() => matchRoutes(bad, '/x')).toThrow(
      /must start with the parent path/
    );
  });
});

describe('path syntax', () => {
  it('optional segments expand present-first', () => {
    expect(explodeOptionalSegments('/:lang?/about')).toEqual([
      '/:lang/about',
      '/about',
    ]);
    expect(explodeOptionalSegments('/a?/b?')).toEqual([
      '/a/b',
      '/a',
      '/b',
      '/',
    ]);
    const tree: R[] = [{ id: 'about', path: '/:lang?/about' }];
    expect(matchRoutes(tree, '/about')![0].params).toEqual({});
    expect(matchRoutes(tree, '/en/about')![0].params).toEqual({ lang: 'en' });
  });

  it('a splat takes the rest of the pathname', () => {
    const tree: R[] = [{ id: 'files', path: '/files/*' }];
    const [m] = matchRoutes(tree, '/files/a/b/c.txt')!;
    expect(m.params['*']).toBe('a/b/c.txt');
    expect(m.pathnameBase).toBe('/files');
    expect(matchRoutes(tree, '/files')![0].params['*']).toBe('');
  });

  it('a trailing slash is ignored', () => {
    const tree: R[] = [{ id: 'groups', path: '/groups' }];
    expect(ids(tree, '/groups/')).toEqual(['groups']);
  });

  it('case is ignored unless caseSensitive', () => {
    expect(ids([{ id: 'a', path: '/About' }], '/about')).toEqual(['a']);
    expect(
      ids([{ id: 'a', path: '/About', caseSensitive: true }], '/about')
    ).toBeNull();
    expect(
      ids([{ id: 'a', path: '/About', caseSensitive: true }], '/About')
    ).toEqual(['a']);
  });

  it('params are decoded, an encoded "/" stays inside one param, a bad escape is kept raw', () => {
    const tree: R[] = [{ id: 'user', path: '/users/:name' }];
    expect(matchRoutes(tree, '/users/john%20doe')![0].params.name).toBe(
      'john doe'
    );
    expect(matchRoutes(tree, '/users/a%2Fb')![0].params.name).toBe('a/b');
    expect(matchRoutes(tree, '/users/%E0%A4%A')![0].params.name).toBe(
      '%E0%A4%A'
    );
  });

  it('search and hash are not part of matching', () => {
    expect(ids([{ id: 'a', path: '/a' }], '/a?x=1#top')).toEqual(['a']);
    expect(
      ids([{ id: 'a', path: '/a' }], {
        pathname: '/a',
        search: '?x=1',
      } as never)
    ).toEqual(['a']);
  });

  it('basename is stripped at a segment boundary, case-insensitively', () => {
    const tree: R[] = [
      { id: 'root', path: '/', children: [{ id: 'a', path: 'a' }] },
    ];
    expect(ids(tree, '/app/a', '/app')).toEqual(['root', 'a']);
    expect(ids(tree, '/APP/a', '/app')).toEqual(['root', 'a']);
    expect(ids(tree, '/app/a', '/app/')).toEqual(['root', 'a']);
    // Like React Router, "/app" is outside the basename "/app/"; the router
    // normalizes the basename it is given (Phase 3).
    expect(ids(tree, '/app', '/app/')).toBeNull();
    expect(ids(tree, '/application/a', '/app')).toBeNull();
    expect(ids(tree, '/other', '/app')).toBeNull();
  });
});

describe('matchPath', () => {
  it('matches whole by default and as a prefix with end: false', () => {
    expect(matchPath('/a/:id', '/a/7')).toMatchObject({
      params: { id: '7' },
      pathname: '/a/7',
    });
    expect(matchPath('/a', '/a/b')).toBeNull();
    expect(matchPath({ path: '/a', end: false }, '/a/b')).toMatchObject({
      pathname: '/a',
      pathnameBase: '/a',
    });
    expect(matchPath({ path: '/a', end: false }, '/ab')).toBeNull();
  });

  it('escapes regex characters in static segments', () => {
    expect(matchPath('/a.b', '/a.b')).not.toBeNull();
    expect(matchPath('/a.b', '/axb')).toBeNull();
  });
});
