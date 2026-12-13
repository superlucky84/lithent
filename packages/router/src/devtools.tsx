import {
  getComponentKey,
  h,
  mount,
  mountCallback,
  updateCallback,
} from 'lithent';
import type { CompKey } from 'lithent';
import { componentRouter } from './components';
import { currentContext } from './context';
import { inspectBlockers } from './blocker';
import { inspectFetchers } from './fetcher';
import { createPath } from './path';
import { routerInternals } from './router';
import type { DataRoute, Router } from './router';

export type RouterDevtoolsProps = {
  /** Select a specific router, for example a memory router in an isolated widget. */
  router?: Router;
};

// Avoid calling application getters, toJSON or custom string conversions.
// Give each payload its own limit so it cannot hide other fields or requests.
const snapshot = (value: unknown) => {
  const seen = new WeakSet<object>();
  let remaining = 100;
  const visit = (v: unknown, depth: number): unknown => {
    if (typeof v === 'string')
      return v.length > 512 ? v.slice(0, 512) + '…' : v;
    if (typeof v === 'bigint') return String(v) + 'n';
    if (typeof v === 'function') return '[Function]';
    if (v === undefined || typeof v === 'symbol') return String(v);
    if (typeof v !== 'object' || v === null) return v;
    if (seen.has(v)) return '[Circular]';
    if (!depth) return '…';
    if (v instanceof Date)
      return Number.isFinite(Date.prototype.getTime.call(v))
        ? Date.prototype.toISOString.call(v)
        : 'Invalid Date';
    seen.add(v);
    if (v instanceof Map || v instanceof Set) {
      const entries: unknown[] = [];
      const items =
        v instanceof Map
          ? Map.prototype.entries.call(v)
          : Set.prototype.values.call(v);
      for (const item of items) {
        if (--remaining < 0) {
          entries.push('… truncated');
          break;
        }
        entries.push(visit(item, depth - 1));
      }
      seen.delete(v);
      return v instanceof Map ? { Map: entries } : { Set: entries };
    }
    const out: Record<string, unknown> = Object.create(null);
    const keys = Object.keys(v);
    if (v instanceof Error) {
      const name = Object.getOwnPropertyDescriptor(
        Object.getPrototypeOf(v),
        'name'
      );
      out.name =
        typeof name?.value === 'string'
          ? visit(name.value, depth - 1)
          : 'Error';
      // Show message and cause before a long list of enumerable fields.
      for (const key of ['cause', 'message', 'name']) {
        if (Object.prototype.hasOwnProperty.call(v, key) && !keys.includes(key))
          keys.unshift(key);
      }
    }
    for (const key of keys) {
      if (--remaining < 0) {
        out['…'] = 'truncated';
        break;
      }
      const field = Object.getOwnPropertyDescriptor(v, key);
      out[key] =
        field && 'value' in field
          ? visit(field.value, depth - 1)
          : '[Accessor]';
    }
    seen.delete(v);
    return Array.isArray(v) ? Object.values(out) : out;
  };
  try {
    return visit(value, 6);
  } catch {
    return '[Unavailable]';
  }
};

const preview = (value: unknown) => JSON.stringify(value, null, 2);

const cacheEntries = (router: Router) => {
  const inspect = routerInternals.get(router)?.inspect;
  if (!inspect) return [];
  const routes = new Map<string, DataRoute>();
  const collect = (items: DataRoute[]) => {
    for (const route of items) {
      routes.set(route.id, route);
      if (route.children) collect(route.children);
    }
  };
  collect(router.routes);
  const now = Date.now();
  return Array.from(inspect.cache, ([key, { at }]) => {
    const [id, pathname, search] = key.split('\0');
    const route = routes.get(id);
    const ttl = route ? inspect.ttlOf(route) : 0;
    const left = ttl - (now - at);
    return {
      key,
      id,
      path: pathname + search,
      remaining:
        left === Infinity
          ? '∞'
          : left > 0
            ? Math.ceil(left / 1000) + 's'
            : 'Stale',
    };
  });
};

const sections = ['Routes', 'Cache', 'Activity'] as const;

const Inspector = /*#__PURE__*/ mount<{ router: Router; close: () => void }>(
  (renew, props) => {
    let section: (typeof sections)[number] = 'Routes';
    let unsubscribe: (() => void) | undefined;
    let timer: ReturnType<typeof setInterval>;
    let failure = '';
    const bind = () => {
      unsubscribe?.();
      failure = '';
      unsubscribe = props.router.subscribe(() => renew());
    };
    const stop = () => {
      unsubscribe?.();
      unsubscribe = undefined;
      clearInterval(timer);
    };
    updateCallback(bind, () => [props.router]);
    mountCallback(() => {
      bind();
      // Cache expiry, preloads and blocker changes need not emit a navigation.
      timer = setInterval(() => {
        if (routerInternals.get(props.router)?.inspect?.disposed()) {
          stop();
          props.close();
        } else if (section !== 'Routes') renew();
      }, 250);
      return stop;
    });
    const invalidate = async (router: Router, id: string) => {
      failure = '';
      try {
        await router.invalidate(id);
      } catch {
        if (unsubscribe && props.router === router) {
          failure = 'Could not invalidate ' + id;
          renew();
        }
      }
    };
    return () => {
      const { router } = props;
      const {
        matches,
        navigation,
        location,
        loaderData,
        actionData,
        errors,
        searchData,
      } = router.state;
      const entries = section === 'Cache' ? cacheEntries(router) : [];
      return (
        <aside aria-label="Router devtools">
          <header>
            <strong>Lithent Router</strong>
            <span>{navigation.state}</span>
            <button
              type="button"
              aria-label="Close router devtools"
              onClick={props.close}
            >
              ×
            </button>
          </header>
          <code>{createPath(location)}</code>
          <nav aria-label="Inspector views">
            {sections.map(name => (
              <button
                type="button"
                key={name}
                aria-pressed={String(section === name)}
                onClick={() => {
                  section = name;
                  renew();
                }}
              >
                {name}
              </button>
            ))}
          </nav>
          <div class="lr-body" key={section}>
            {section === 'Routes' &&
              matches.map(({ route: { id }, pathname, params }) => (
                <article key={id}>
                  <strong>{id}</strong> <small>{pathname}</small>
                  <pre>
                    {preview({
                      params: snapshot(params),
                      search: snapshot(searchData[id]),
                      loaderData: snapshot(loaderData[id]),
                      actionData: snapshot(actionData?.[id]),
                      error:
                        errors && id in errors
                          ? snapshot(errors[id])
                          : undefined,
                    })}
                  </pre>
                </article>
              ))}
            {section === 'Cache' && (
              <div>
                <small>
                  {entries.length
                    ? 'Invalidate clears every cached URL for that route.'
                    : 'No cached loaders.'}
                </small>
                {failure && <p role="alert">{failure}</p>}
                {entries.map(({ key, id, path, remaining }) => (
                  <article key={key}>
                    <div class="lr-row">
                      <strong>{id}</strong>
                      <span>{remaining}</span>
                      <button
                        type="button"
                        aria-label={'Invalidate ' + id}
                        disabled={navigation.state !== 'idle'}
                        onClick={() => void invalidate(router, id)}
                      >
                        Invalidate
                      </button>
                    </div>
                    <small>{path}</small>
                  </article>
                ))}
              </div>
            )}
            {section === 'Activity' && (
              <div>
                <strong>Navigation</strong>
                <pre>
                  {preview(
                    navigation.state === 'idle'
                      ? navigation
                      : {
                          state: navigation.state,
                          to: snapshot(createPath(navigation.location)),
                          method: navigation.formMethod,
                        }
                  )}
                </pre>
                <strong>Fetchers</strong>
                <pre>
                  {preview(
                    inspectFetchers(router).map(
                      ({ key, state, data, formAction, formMethod }) => ({
                        key,
                        state,
                        data: snapshot(data),
                        formAction: snapshot(formAction),
                        formMethod,
                      })
                    )
                  )}
                </pre>
                <strong>Blockers</strong>
                <pre>{preview(inspectBlockers(router))}</pre>
              </div>
            )}
          </div>
        </aside>
      );
    };
  }
);

// Scoped to the opt-in inspector so installing the package adds no global CSS.
const styles = `
.lr-devtools { position:fixed; right:16px; bottom:16px; z-index:2147483646; color:#e5eff7; font:13px/1.5 system-ui,sans-serif; text-align:left; color-scheme:dark; }
.lr-devtools * { box-sizing:border-box; }
.lr-devtools aside,.lr-devtools .lr-toggle { background:#101923; border:1px solid #354453; border-radius:14px; box-shadow:0 12px 40px #0004; }
.lr-devtools aside { width:min(416px,calc(100vw - 32px)); max-height:calc(100vh - 32px); display:flex; flex-direction:column; overflow:auto; }
.lr-devtools header,.lr-devtools .lr-row,.lr-devtools nav { display:flex; align-items:center; gap:10px; }
.lr-devtools header { padding:12px 16px 4px; }
.lr-devtools strong { font-size:14px; color:#f5faff; overflow-wrap:anywhere; }
.lr-devtools span { margin-left:auto; color:#67e8cd; font:12px ui-monospace,monospace; }
.lr-devtools button { color:#dce8f4; border:1px solid #3a485a; background:#202f3f; border-radius:7px; cursor:pointer; font:600 12px/1.5 system-ui,sans-serif; padding:5px 10px; }
.lr-devtools .lr-toggle { padding:9px 15px; color:#83f1d5; }
.lr-devtools button:hover,.lr-devtools button[aria-pressed=true] { color:#092626; background:#83f1d5; border-color:#83f1d5; }
.lr-devtools button:disabled { opacity:.5; cursor:wait; }
.lr-devtools nav { padding:12px 16px; border-bottom:1px solid #354453; }
.lr-devtools nav button { flex:1; }
.lr-devtools code { padding:0 16px; color:#a8c1da; overflow-wrap:anywhere; }
.lr-devtools .lr-body { overflow:auto; padding:14px 16px; }
.lr-devtools pre { background:#0a111a; border-radius:8px; color:#dce8f4; padding:10px; margin:6px 0 12px; white-space:pre-wrap; overflow-wrap:anywhere; font:12px/1.5 ui-monospace,monospace; }
.lr-devtools small { font-size:12px; color:#abc0d2; overflow-wrap:anywhere; }
.lr-devtools article { margin:8px 0; }
`;

/** Mount inside a route or pass a router explicitly. No panel during SSR. */
export const RouterDevtools = /*#__PURE__*/ mount<RouterDevtoolsProps>(
  (renew, props) => {
    const key = getComponentKey() as CompKey;
    const context = currentContext();
    let mounted = false;
    let open = false;
    mountCallback(() => {
      mounted = true;
      renew();
    });
    const close = () => {
      open = false;
      renew();
    };
    return () => {
      if (!mounted) return null;
      const router = props.router ?? context?.router ?? componentRouter(key);
      const inspect = router && routerInternals.get(router)?.inspect;
      if (!router || !inspect || inspect.disposed()) {
        open = false;
        return null;
      }
      return (
        <div class="lr-devtools">
          <style>{styles}</style>
          {open ? (
            <Inspector router={router} close={close} />
          ) : (
            <button
              type="button"
              class="lr-toggle"
              aria-label="Open router devtools"
              onClick={() => {
                // A closed inspector has no subscription to observe disposal.
                open = !inspect.disposed();
                renew();
              }}
            >
              ◈ Router
            </button>
          )}
        </div>
      );
    };
  }
);
