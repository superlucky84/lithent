// Negative controls for the router's tests (docs/router IMPLEMENT Phase 8):
// each mutation breaks one rule in src/, the named test files must then
// fail, and src/ is put back. Run from a clean src/ (it refuses otherwise).
//
//   node scripts/check-mutations.mjs            every mutation, base core
//   LITHENT_CORE=concurrent node scripts/...     the same on the concurrent core
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const vitest = resolve(root, '../../node_modules/.bin/vitest');

const mutations = [
  {
    id: 'ranking',
    rule: 'routes are ranked by score, not declaration order (RR ranking)',
    file: 'src/match.ts',
    find: 'a.score !== b.score\n      ? b.score - a.score\n      :',
    replace: 'false\n      ? 0\n      :',
    tests: ['src/tests/match.test.ts'],
  },
  {
    id: 'abort',
    rule: 'a newer navigation drops the older one (abort)',
    file: 'src/router.ts',
    find: 'if (own.signal.aborted) return;\n',
    count: 3,
    replace: '',
    tests: ['src/tests/router.test.ts', 'src/tests/edge.test.tsx'],
  },
  {
    id: 'hydration-no-loader',
    rule: 'with hydration data the first location runs no loader (DC-4)',
    file: 'src/router.ts',
    find: '    !hydrationData &&\n    initialMatches.some(',
    replace: '    initialMatches.some(',
    tests: ['src/tests/router.test.ts', 'src/tests/server.test.tsx'],
  },
  {
    id: 'per-request-data',
    rule: 'every server render draws its own request (DC-10)',
    file: 'src/server.tsx',
    find: '    const router = staticRouter(props.context, {\n      entry: props.entry,\n      manifest: props.manifest,\n      assetsBase: props.assetsBase,\n      nonce: props.nonce,\n    });',
    replace:
      '    const router = ((globalThis as Record<string, Router>).__shared ||=\n      staticRouter(props.context, {\n        entry: props.entry,\n        manifest: props.manifest,\n        assetsBase: props.assetsBase,\n        nonce: props.nonce,\n      }));',
    tests: ['src/tests/server.test.tsx'],
  },
  {
    id: 'flat-routes-escape',
    rule: "flatRoutes: a trailing `_` leaves the parent's layout",
    file: 'src/flat-routes.ts',
    find: "    if (segment.endsWith('_') && raw.endsWith('_'))\n      segment = segment.slice(0, -1);\n",
    replace: '',
    tests: ['src/tests/fs-routes.test.ts'],
  },
  {
    id: 'hash-only',
    rule: 'only a new hash skips the loaders; dropping it runs them (isHashChangeOnly)',
    file: 'src/router.ts',
    find: 'if (sameUrl && location.hash && !forceRevalidate) {',
    replace: 'if (sameUrl && location.hash !== previous.location.hash) {',
    tests: ['src/tests/edge.test.tsx'],
  },
  {
    id: 'missing-data',
    rule: 'a route without data loads again (isNewLoader)',
    file: 'src/router.ts',
    find: '                : !hasPrev ||',
    replace:
      '                : (!previous.initialized || !previous.matches[i] || previous.matches[i].route.id !== m.route.id) ||',
    tests: ['src/tests/edge.test.tsx'],
  },
  {
    id: 'same-url-replace',
    rule: 'the URL on screen is replaced, not pushed again',
    file: 'src/router.ts',
    find: '? createPath(path) === createPath(state.location)',
    replace: '? false',
    tests: ['src/tests/edge.test.tsx'],
  },
  {
    id: 'redirect-basename',
    rule: 'a redirect to an app path stays under the basename',
    file: 'src/router.ts',
    find: "const inApp = target.charAt(0) === '/' && target.charAt(1) !== '/';",
    replace: 'const inApp = false;',
    tests: ['src/tests/router.test.ts', 'src/tests/server.test.tsx'],
  },
  {
    id: 'read-catch-up',
    rule: 'a read function catches up on what changed before it mounted (RQ-17)',
    file: 'src/hooks.ts',
    find: '    update();\n    return router.subscribe(update);',
    replace: '    return router.subscribe(update);',
    tests: ['src/tests/components.test.tsx', 'src/tests/edge.test.tsx'],
  },
  {
    id: 'one-provider',
    rule: 'one non-isolated RouterProvider per document (DC-20)',
    file: 'src/components.tsx',
    find: 'throw alreadyMounted();',
    count: 2,
    replace: 'void alreadyMounted();',
    tests: ['src/tests/components.test.tsx'],
  },
  {
    id: 'isolated-provider',
    rule: 'isolated RouterProvider skips document-level registration (DC-29)',
    file: 'src/components.tsx',
    find: 'if (!isolated && getMountedRouter()) throw alreadyMounted();',
    replace: 'if (getMountedRouter()) throw alreadyMounted();',
    tests: ['src/tests/bound-hooks.test.tsx'],
  },
  {
    id: 'root-layout',
    rule: "the root Layout stays around its component and error view (React Router's root Layout)",
    file: 'src/components.tsx',
    find: '  return route.Layout && !index ? h(asTag(route.Layout), {}, element) : element;',
    replace: '  return element;',
    tests: ['src/tests/layout.test.tsx'],
  },
  {
    id: 'error-reset',
    rule: 'a navigation clears render errors (DC-11, #155)',
    file: 'src/components.tsx',
    find: '          resetKeys: [state.location],\n',
    replace: '',
    tests: ['src/tests/components.test.tsx'],
  },
  {
    id: 'deepest-meta',
    rule: 'deepest matched route with meta wins (DC-30)',
    file: 'src/head.ts',
    find: '    for (let i = end; i >= 0; i--) {',
    replace: '    for (let i = 0; i <= end; i++) {',
    tests: ['src/tests/head.test.tsx'],
  },
  {
    id: 'strip-server-loader',
    rule: 'serverLoaders: true strips loader, action and middleware exports from client route modules (DC-31, DC-35, DC-39)',
    file: 'src/split-route.ts',
    find: '  if (!hasLoader && !hasAction && !hasMiddleware && !hasHeaders) {',
    replace:
      '  if (true || (!hasLoader && !hasAction && !hasMiddleware && !hasHeaders)) {',
    tests: [
      'src/tests/server-loaders.test.tsx',
      'src/tests/split-route.test.ts',
      'src/tests/actions.test.tsx',
    ],
  },
  {
    id: 'action-cache-clear',
    rule: 'successful action invalidates staleTime loader cache before revalidating (DC-35, #149)',
    file: 'src/action.ts',
    find: '  router.invalidate(undefined, { revalidate: false });\n',
    replace: '',
    tests: ['src/tests/actions.test.tsx'],
  },
  {
    id: 'action-index-target',
    rule: '?index disambiguates index route action from parent layout action (DC-35, #149)',
    file: 'src/action.ts',
    find: "  if (new URLSearchParams(search).getAll('index').includes('')) {\n    return last && last.route.index && hasAction(last.route) ? last : undefined;\n  }\n",
    replace: '',
    tests: ['src/tests/actions.test.tsx'],
  },
  {
    id: 'concurrent-subpath-alias',
    rule: 'Vite plugin inlines lithent/* subpaths in SSR so lithent-concurrent alias reaches them (#154)',
    file: 'src/vite.ts',
    find: "        ssr: { noExternal: ['@lithent/router', 'lithent'] },\n        test:",
    replace: "        ssr: { noExternal: ['@lithent/router'] },\n        test:",
    tests: ['src/tests/vite.test.ts'],
  },
  {
    id: 'loader-cache',
    rule: 'fresh staleTime cache entry skips re-running loader (DC-32)',
    file: 'src/router.ts',
    find: '              const hit = getCached(route, m.pathname, location.search);\n              if (hit) return { value: hit.value } as Outcome;',
    replace: '',
    tests: ['src/tests/tanstack-features.test.tsx'],
  },
  {
    id: 'validate-search-gate',
    rule: 'validateSearch errors route to ErrorBoundary without running loader (DC-32)',
    file: 'src/router.ts',
    find: '            if (searchErrors.has(i)) {\n              return { error: searchErrors.get(i) } as Outcome;\n            }',
    replace: '',
    tests: ['src/tests/tanstack-features.test.tsx'],
  },
  {
    id: 'fetcher-cache-clear',
    rule: 'successful non-GET fetcher invalidates staleTime cache before revalidating (DC-36, #160)',
    file: 'src/fetcher.ts',
    find: '  router.invalidate(undefined, { revalidate: false });\n',
    replace: '',
    tests: ['src/tests/fetcher.test.tsx'],
  },
  {
    id: 'fetcher-unmount-abort',
    rule: 'unmounting the last subscriber of a fetcher aborts its in-flight request (DC-36, #160)',
    file: 'src/fetcher.ts',
    find: '          if (rec.controller) {\n            rec.controller.abort();\n            rec.controller = null;\n          }\n',
    replace: '',
    tests: ['src/tests/fetcher.test.tsx'],
  },
  {
    id: 'typegen-prune-stale',
    rule: 'route typegen prunes stale .d.ts files when routes are removed (DC-37, #161)',
    file: 'src/typegen.ts',
    find: '  pruneStaleDts(outDir, keep, removed);\n',
    replace: '',
    tests: ['src/tests/typegen.test.ts'],
  },
  {
    id: 'typegen-optional-param',
    rule: 'optional :param? segments remain optional in generated +types Params (DC-37, #161)',
    file: 'src/typegen.ts',
    find: '      if (optional) {\n        if (!out.get(name)) out.set(name, false);\n      } else {',
    replace:
      '      if (optional) {\n        out.set(name, true);\n      } else {',
    tests: ['src/tests/typegen.test.ts'],
  },
  {
    id: 'should-revalidate-skip',
    rule: 'shouldRevalidate overrides default loader revalidation when already loaded (DC-38, #162)',
    file: 'src/router.ts',
    find: '                shouldRun = route.shouldRevalidate({\n                  ...getRevalBase(),\n                  defaultShouldRevalidate: defaultShould,\n                });',
    replace: '                shouldRun = defaultShould;',
    tests: ['src/tests/navigation-controls.test.tsx'],
  },
  {
    id: 'blocker-pop-restore',
    rule: 'useBlocker restores history index on blocked POP so reset() keeps clean history (DC-38, #162)',
    file: 'src/blocker.ts',
    find: '      if (delta !== 0) {\n        created.ignorePopCount += 1;\n        internal.h.go(delta);\n      }',
    replace: '',
    tests: ['src/tests/navigation-controls.test.tsx'],
  },
  {
    id: 'blocker-unmount-cleanup',
    rule: 'unmounting a useBlocker component unregisters its guard (DC-38, #162)',
    file: 'src/blocker.ts',
    find: '      store.entries.delete(entry);\n',
    replace: '',
    tests: ['src/tests/navigation-controls.test.tsx'],
  },
  {
    id: 'middleware-strip',
    rule: 'serverLoaders: true strips server middleware export from client route modules (DC-39, #163)',
    file: 'src/split-route.ts',
    find: "const SERVER_EXPORTS = new Set(['loader', 'action', 'middleware', 'headers']);",
    replace: "const SERVER_EXPORTS = new Set(['loader', 'action', 'headers']);",
    tests: ['src/tests/split-route.test.ts'],
  },
  {
    id: 'client-middleware-chain',
    rule: 'clientMiddleware runs parent -> child before loaders and shares RouterContextProvider (DC-39, #163)',
    file: 'src/router.ts',
    find: '  if (!queue.length) {\n    await runTarget();\n    return { ok: true };\n  }',
    replace:
      '  if (true || !queue.length) {\n    await runTarget();\n    return { ok: true };\n  }',
    tests: ['src/tests/middleware.test.tsx'],
  },
  {
    id: 'server-middleware-headers',
    rule: 'server middleware mutated Response headers propagate to StaticHandlerContext.headers (DC-39, #163)',
    file: 'src/server.tsx',
    find: '        mergeHeaders(finalRes.headers, synced);\n        innerContext.headers = synced;',
    replace: '',
    tests: ['src/tests/middleware.test.tsx'],
  },
  {
    id: 'hash-router-prefix',
    rule: 'createHashRouter prefixes hrefs with # for Link and Form (DC-39, #163)',
    file: 'src/hash-router.ts',
    find: "    '#' + hrefFrom(router.basename, router.state.location, to);",
    replace: '    hrefFrom(router.basename, router.state.location, to);',
    tests: ['src/tests/advanced-features.test.tsx'],
  },
  {
    id: 'view-transition-call',
    rule: 'viewTransition wraps final commit in document.startViewTransition when supported (DC-39, #163)',
    file: 'src/router.ts',
    find: "    if (doc && typeof doc.startViewTransition === 'function') {",
    replace:
      "    if (false && doc && typeof doc.startViewTransition === 'function') {",
    tests: ['src/tests/advanced-features.test.tsx'],
  },
  {
    id: 'prerender-skip-dynamic',
    rule: 'collectStaticPaths skips dynamic :param and * splat branches (DC-39, #163)',
    file: 'src/prerender.ts',
    find: '        if (segs.some(isDynamicSegment)) continue;\n',
    replace: '',
    tests: ['src/tests/prerender.test.ts'],
  },
  {
    id: 'scripts-hydration-output',
    rule: '<Scripts /> renders SSR hydration data, modulepreload links, and entry script (RQ-33, DC-41)',
    file: 'src/scripts.ts',
    find: '  if (!payload) return () => null;',
    replace: '  if (true || !payload) return () => null;',
    tests: ['src/tests/scripts.test.tsx'],
  },
  {
    id: 'scripts-csp-nonce',
    rule: '<Scripts /> propagates CSP nonce from props or StaticRouterProvider to script tags (RQ-33, DC-41)',
    file: 'src/scripts.ts',
    find: '  const nonce = props.nonce ?? payload.nonce;',
    replace: '  const nonce = undefined;',
    tests: ['src/tests/scripts.test.tsx'],
  },
  {
    id: 'resource-stream',
    rule: 'resource responses reach the caller without body conversion (DC-42)',
    file: 'src/server.tsx',
    find: 'if (resource && value instanceof Response',
    replace: 'if (false && value instanceof Response',
    tests: ['src/tests/resources.test.tsx'],
  },
  {
    id: 'document-headers',
    rule: 'document headers are composed before middleware (DC-42)',
    file: 'src/server.tsx',
    find: 'headers: documentHeaders(matches, fields, errors),',
    replace: 'headers: new Headers(),',
    tests: ['src/tests/resources.test.tsx'],
  },
  {
    id: 'strip-route-headers',
    rule: 'headers-only exports cannot reach the client (DC-42)',
    file: 'src/split-route.ts',
    find: "const SERVER_EXPORTS = new Set(['loader', 'action', 'middleware', 'headers']);",
    replace:
      "const SERVER_EXPORTS = new Set(['loader', 'action', 'middleware']);",
    tests: ['src/tests/split-route.test.ts'],
  },
  {
    id: 'href-encoding',
    rule: 'href encodes each dynamic segment (DC-43)',
    file: 'src/href.ts',
    find: 'parts.push(encodeURIComponent(part));',
    replace: 'parts.push(part);',
    tests: ['src/tests/href.test.ts'],
  },
  {
    id: 'route-star-export',
    rule: 'route star re-exports cannot bypass serverLoaders (DC-44)',
    file: 'src/split-route.ts',
    find: "if (stmt.type === 'ExportAllDeclaration') {",
    replace: 'if (false) {',
    tests: ['src/tests/split-route.test.ts'],
  },
  {
    id: 'resource-parent-error',
    rule: 'a parent loader error wins over a leaf Response (DC-44)',
    file: 'src/server.tsx',
    find: "if (!outcomes.some(outcome => 'error' in outcome)) return resource;",
    replace: 'return resource;',
    tests: ['src/tests/resources.test.tsx'],
  },
  {
    id: 'resource-post-revalidation',
    rule: 'post-action revalidation never replaces the action with a resource (DC-44)',
    file: 'src/server.tsx',
    find: '!isDataRequest && !isMutation',
    replace: '!isDataRequest',
    tests: ['src/tests/resources.test.tsx'],
  },
  {
    id: 'boundary-action-cookie',
    rule: 'committed action cookies survive an ancestor error boundary (DC-44)',
    file: 'src/server.tsx',
    find: 'appendCookies(child.actionHeaders, parentHeaders);',
    replace: 'continue;',
    tests: ['src/tests/resources.test.tsx'],
  },
  {
    id: 'middleware-error-reset',
    rule: 'a middleware error clears stale success metadata (DC-44)',
    file: 'src/server.tsx',
    find: '          resetForError();',
    replace: '',
    tests: ['src/tests/resources.test.tsx'],
  },
  {
    id: 'middleware-fetch-headers',
    rule: 'middleware can add headers to a fetched resource (DC-44)',
    file: 'src/server.tsx',
    find: 'return forMiddleware(result);',
    replace: 'return result;',
    tests: ['src/tests/resources.test.tsx'],
  },
  {
    id: 'href-percent-escape',
    rule: 'a literal %2F stays distinct from an encoded slash (DC-45)',
    file: 'src/match.ts',
    find: ".replace(/%25(?=25|2F)/g, '%')",
    replace: '',
    tests: ['src/tests/href.test.ts'],
  },
  {
    id: 'form-native-methods',
    rule: 'a native form cannot turn DELETE into POST (DC-45)',
    file: 'src/form.ts',
    find: 'if (reloadDocument && !/^(get|post)$/i.test(method))',
    replace: 'if (false)',
    tests: ['src/tests/resources.test.tsx'],
  },
  {
    id: 'revalidator-superseded',
    rule: 'an older completion cannot clear a newer refresh (DC-47)',
    file: 'src/hooks.ts',
    find: 'if (pending !== stop) return;',
    replace: '',
    tests: ['src/tests/revalidator.test.tsx'],
  },
  {
    id: 'beforeunload-cleanup',
    rule: 'unmount removes the matching beforeunload listener (DC-47)',
    file: 'src/hooks.ts',
    find: "return () => window.removeEventListener('beforeunload', listener, capture);",
    replace: '',
    tests: ['src/tests/revalidator.test.tsx'],
  },
  {
    id: 'fallback-owner',
    rule: 'relative links resolve from the deeper fallback owner (DC-48)',
    file: 'src/components.tsx',
    find: 'draw: () => drawRoute(router, j, owner)',
    replace: 'draw: owner.draw',
    tests: ['src/tests/initial-fallback.test.tsx'],
  },
  {
    id: 'lazy-search',
    rule: 'a lazy shell receives validated search before its child loads (DC-48)',
    file: 'src/router.ts',
    find: 'searchData,\n          errors: assignSearchErrors(matches, searchErrors, state.errors)',
    replace: 'errors: assignSearchErrors(matches, searchErrors, state.errors)',
    tests: ['src/tests/initial-fallback.test.tsx'],
  },
  {
    id: 'lazy-middleware-only',
    rule: 'loaderless lazy middleware can supply a fallback (DC-48)',
    file: 'src/router.ts',
    find: 'if (lazyOutcomes && !state.initialized',
    replace:
      'if (lazyOutcomes && matches.some(m => hasAnyLoader(m.route)) && !state.initialized',
    tests: ['src/tests/initial-fallback.test.tsx'],
  },
  {
    id: 'error-source',
    rule: 'a skipped child cannot restore a recovered ancestor error (DC-51)',
    file: 'src/router.ts',
    find: '(previous.errorSources?.[id] ?? id) === route.id',
    replace: 'true',
    tests: ['src/tests/devtools.test.tsx', 'src/tests/server.test.tsx'],
  },
  {
    id: 'skipped-error',
    rule: 'partial invalidation retains skipped loader errors (DC-51)',
    file: 'src/router.ts',
    find: 'if (!hasPrev && previous.errors && hasAnyLoader(route))',
    replace: 'if (false)',
    tests: [
      'src/tests/devtools.test.tsx',
      'src/tests/initial-fallback.test.tsx',
    ],
  },
  {
    id: 'fallback-middleware',
    rule: 'a child loader cannot reveal a pending middleware parent (DC-48)',
    file: 'src/components.tsx',
    find: '!(route.clientMiddleware?.length && !serverRendered.has(router))',
    replace: 'true',
    tests: ['src/tests/initial-fallback.test.tsx'],
  },
  {
    id: 'cookie-signature',
    rule: 'a signed cookie must pass verification (DC-49)',
    file: 'src/cookie.ts',
    find: 'if (!valid) return null;',
    replace: '',
    tests: ['src/tests/cookie.test.ts'],
  },
  {
    id: 'session-consume-flash',
    rule: 'a consumed flash value does not survive the next commit (DC-50)',
    file: 'src/session.ts',
    find: 'flashes.delete(key);\n      return value;',
    replace: 'return value;',
    tests: ['src/tests/session.test.ts'],
  },
  {
    id: 'memory-session-expiry',
    rule: 'expired memory sessions must be rejected and removed on read (router-0.4-followup DC-1)',
    file: 'src/session.ts',
    find: 'if (entry.expiresAt !== null && entry.expiresAt <= Date.now()) {\n        store.delete(parsed);\n        return createSession(null);\n      }',
    replace: '',
    tests: ['src/tests/session.test.ts'],
  },
  {
    id: 'memory-session-fixation',
    rule: 'unknown session IDs from cookies must not be reused (router-0.4-followup DC-1)',
    file: 'src/session.ts',
    find: 'if (!entry) return createSession(null);',
    replace: 'if (!entry) return createSession(null, parsed);',
    tests: ['src/tests/session.test.ts'],
  },
  {
    id: 'memory-session-destroy',
    rule: 'destroySession must delete the server-side memory entry (router-0.4-followup DC-1)',
    file: 'src/session.ts',
    find: "if (session.id) {\n        store.delete(session.id);\n        sessionIds.set(session, '');\n      }",
    replace: '',
    tests: ['src/tests/session.test.ts'],
  },
  {
    id: 'memory-session-clone',
    rule: 'memory session reads must clone stored payloads to isolate uncommitted edits (router-0.4-followup DC-1)',
    file: 'src/session.ts',
    find: 'return createSession(clonePayload(entry.data), parsed);',
    replace: 'return createSession(entry.data, parsed);',
    tests: ['src/tests/session.test.ts'],
  },
  {
    id: 'memory-session-evict',
    rule: 'memory session storage must evict oldest entries when maxEntries is reached (router-0.4-followup DC-1)',
    file: 'src/session.ts',
    find: 'while (store.size >= maxEntries) {\n        const oldest = store.keys().next().value;\n        if (oldest === undefined) break;\n        store.delete(oldest);\n      }',
    replace: '',
    tests: ['src/tests/session.test.ts'],
  },
  {
    id: 'memory-session-sweep',
    rule: 'expired memory sessions must be swept before evicting live entries (router-0.4-followup DC-1)',
    file: 'src/session.ts',
    find: 'sweep(now);',
    replace: '',
    tests: ['src/tests/session.test.ts'],
  },
  {
    id: 'memory-session-expires-override',
    rule: 'explicit expires override must strip default Max-Age from Set-Cookie (router-0.4-followup DC-1)',
    file: 'src/session.ts',
    find: '? { ...commitOptions, maxAge: undefined }',
    replace: '? commitOptions',
    tests: ['src/tests/session.test.ts'],
  },
  {
    id: 'memory-session-cookie-defaults',
    rule: 'pre-built Cookie default maxAge/expires must propagate to memory session TTL (router-0.4-followup DC-1)',
    file: 'src/session.ts',
    find: 'const defaults = getCookieDefaults(config);',
    replace: 'const defaults = undefined;',
    tests: ['src/tests/session.test.ts'],
  },
  {
    id: 'devtools-preview-limit',
    rule: 'large responses cannot hide other payloads or requests (DC-51)',
    file: 'src/devtools.tsx',
    find: 'JSON.stringify(value, null, 2)',
    replace: 'JSON.stringify(snapshot(value), null, 2)',
    tests: ['src/tests/devtools.test.tsx'],
  },
  {
    id: 'devtools-disposed-trigger',
    rule: 'a stale button cannot open the replacement router (DC-51)',
    file: 'src/devtools.tsx',
    find: 'open = !inspect.disposed();',
    replace: 'open = true;',
    tests: ['src/tests/devtools.test.tsx'],
  },
  {
    id: 'devtools-unsubscribe',
    rule: 'closing the inspector removes its router subscription (DC-51)',
    file: 'src/devtools.tsx',
    find: 'unsubscribe?.();\n      unsubscribe = undefined;',
    replace: 'unsubscribe = undefined;',
    tests: ['src/tests/devtools.test.tsx'],
  },
  {
    id: 'devtools-clear-timer',
    rule: 'closing the inspector stops polling (DC-51)',
    file: 'src/devtools.tsx',
    find: 'clearInterval(timer);',
    replace: '',
    tests: ['src/tests/devtools.test.tsx'],
  },
];

const dirty = execFileSync('git', ['status', '--porcelain', '--', 'src'], {
  cwd: root,
  encoding: 'utf8',
});
if (dirty.trim()) {
  console.error(
    'src/ has uncommitted changes; this script edits src/ and puts it back.'
  );
  process.exit(2);
}

const run = tests =>
  spawnSync(vitest, ['run', ...tests], {
    cwd: root,
    encoding: 'utf8',
    timeout: 180_000,
  });

const all = [...new Set(mutations.flatMap(m => m.tests))];
if (run(all).status !== 0) {
  console.error('The tests fail without any mutation; fix them first.');
  process.exit(2);
}
console.log(
  `baseline: ${all.length} test files pass (${process.env.LITHENT_CORE || 'base'} core)`
);

let restore = null;
for (const signal of ['SIGINT', 'SIGTERM'])
  process.on(signal, () => {
    if (restore) restore();
    process.exit(130);
  });

let missed = 0;
for (const mutation of mutations) {
  const path = join(root, mutation.file);
  const original = readFileSync(path, 'utf8');
  const count = original.split(mutation.find).length - 1;
  if (count !== (mutation.count || 1)) {
    console.log(
      `BROKEN ${mutation.id}: the code to mutate appears ${count} times`
    );
    missed++;
    continue;
  }
  restore = () => writeFileSync(path, original);
  try {
    writeFileSync(path, original.split(mutation.find).join(mutation.replace));
    const detected = run(mutation.tests).status !== 0;
    console.log(
      `${detected ? 'DETECTED' : 'MISSED  '} ${mutation.id}: ${mutation.rule}`
    );
    if (!detected) missed++;
  } finally {
    restore();
    restore = null;
  }
}
console.log(
  missed
    ? `${missed} of ${mutations.length} mutations not detected`
    : `all ${mutations.length} mutations detected`
);
process.exit(missed ? 1 : 0);
