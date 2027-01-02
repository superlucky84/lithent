import { describe, expect, it } from 'vitest';
import { h, render as mountDom } from 'lithent';
import { lstore, store } from 'lithent/helper';
import type { Computed, LatestTask, OwnerScope, State } from 'lithent/helper';
import { createStore } from 'state-ref';
import { pipe, pipeSideEffect, runPipeResult } from 'fp-pack';
import {
  component,
  guard,
  render,
  withActions,
  withCache,
  withDerived,
  withEffect,
  withLatestTask,
  withMount,
  withState,
  withStore,
} from '../index';
import {
  withDebounce,
  withKeyboardShortcut,
  withPagination,
} from '../behaviors';

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
type Expect<T extends true> = T;

interface User {
  id: string;
  name: string;
}

interface SearchProps {
  orgId: string;
  maxResults: number;
}

const appStore = store({ theme: 'light' as 'light' | 'dark' });
const sessionStore = lstore({ userId: 'u1' });

describe('@lithent/fp TypeScript inference & compile-time safety', () => {
  it('infers a 15+ step pipeline with zero manual parameter annotations', () => {
    const FullPipeline = component<SearchProps>(init =>
      pipe(
        init,
        withState('query', ''),
        withState('users', [] as User[]),
        withState('loading', false),
        withState('selectedId', null as string | null),
        withStore('app', appStore, { observe: s => [s.theme] }),
        withStore('session', sessionStore),
        withLatestTask('searchTask'),
        withDebounce('debouncedQuery', c => c.query.v, 150),
        withDerived('filtered', c =>
          c.users.v
            .filter(u => u.name.includes(c.debouncedQuery.v))
            .slice(0, c.props().maxResults)
        ),
        withPagination({ items: c => c.filtered.v, pageSize: 10 }),
        withDerived('summary', c => {
          type _CheckQuery = Expect<Equal<typeof c.query, State<string>>>;
          type _CheckUsers = Expect<Equal<typeof c.users, State<User[]>>>;
          type _CheckLoading = Expect<Equal<typeof c.loading, State<boolean>>>;
          type _CheckApp = Expect<Equal<typeof c.app.theme, 'light' | 'dark'>>;
          type _CheckSession = Expect<Equal<typeof c.session.userId, string>>;
          type _CheckTask = Expect<Equal<typeof c.searchTask, LatestTask>>;
          type _CheckScope = Expect<Equal<typeof c.scope, OwnerScope>>;
          type _CheckDebounced = Expect<
            Equal<typeof c.debouncedQuery, Computed<string>>
          >;
          type _CheckFiltered = Expect<
            Equal<typeof c.filtered, Computed<User[]>>
          >;
          type _CheckPageItems = Expect<
            Equal<typeof c.pagination.pageItems, Computed<User[]>>
          >;
          const _used: [
            _CheckQuery,
            _CheckUsers,
            _CheckLoading,
            _CheckApp,
            _CheckSession,
            _CheckTask,
            _CheckScope,
            _CheckDebounced,
            _CheckFiltered,
            _CheckPageItems,
          ] = [true, true, true, true, true, true, true, true, true, true];
          void _used;
          return `${c.props().orgId}:${c.pagination.totalItems.v}:${c.app.theme}:${c.session.userId}`;
        }),
        withActions(c => ({
          setQuery: (q: string) => {
            c.query.v = q;
          },
          select: (id: string | null) => {
            c.selectedId.v = id;
          },
        })),
        withActions(c => ({
          clear: () => {
            c.actions.setQuery('');
            c.actions.select(null);
          },
        })),
        withMount(c => {
          const _org: string = c.props().orgId;
          void _org;
        }),
        withEffect(
          c => {
            void c.props().orgId;
            return () => {};
          },
          c => [c.props().orgId, c.debouncedQuery.v]
        ),
        withKeyboardShortcut('Escape', c => {
          c.actions.clear();
        }),
        withCache((c, props) => [c.summary.v, c.loading.v, props.orgId]),
        render((c, props) =>
          runPipeResult(
            pipeSideEffect(
              { c, props },
              guard(
                ({ c }) => c.loading.v,
                () => <span>loading</span>
              ),
              ({ c, props }) => {
                type _CheckProps = Expect<Equal<typeof props, SearchProps>>;
                type _CheckSetQuery = Expect<
                  Equal<typeof c.actions.setQuery, (q: string) => void>
                >;
                type _CheckClear = Expect<
                  Equal<typeof c.actions.clear, () => void>
                >;
                const _ok: [_CheckProps, _CheckSetQuery, _CheckClear] = [
                  true,
                  true,
                  true,
                ];
                void _ok;
                return (
                  <div data-org={props.orgId}>
                    {c.summary.v}:{c.selectedId.v ?? 'none'}
                  </div>
                );
              }
            )
          )
        )
      )
    );

    const host = document.createElement('div');
    const destroy = mountDom(
      <FullPipeline orgId="acme" maxResults={5} />,
      host
    );
    expect(host.textContent).toBe('acme:0:light:u1:none');
    destroy();
  });

  it('enforces compile-time safety checks via @ts-expect-error', () => {
    const _compileTimeChecks = () => {
      // 1. Duplicate key: withState + withState
      component(init =>
        pipe(
          init,
          withState('count', 0),
          // @ts-expect-error duplicate key 'count'
          withState('count', 1),
          render(() => <div />)
        )
      );

      // 2. Duplicate key: withState + withDerived
      component(init =>
        pipe(
          init,
          withState('total', 0),
          // @ts-expect-error duplicate key 'total'
          withDerived('total', () => 1),
          render(() => <div />)
        )
      );

      // 3. Duplicate key: withStore + withState
      component(init =>
        pipe(
          init,
          withStore('app', appStore),
          // @ts-expect-error duplicate key 'app'
          withState('app', 'conflict'),
          render(() => <div />)
        )
      );

      // 4. Duplicate key: withLatestTask + withState
      component(init =>
        pipe(
          init,
          withLatestTask('search'),
          // @ts-expect-error duplicate key 'search'
          withState('search', ''),
          render(() => <div />)
        )
      );

      // 5. Duplicate key: withPagination default key collision
      component(init =>
        pipe(
          init,
          withState('items', [] as string[]),
          withPagination({ items: c => c.items.v }),
          // @ts-expect-error duplicate key 'pagination'
          withPagination({ items: c => c.items.v }),
          render(() => <div />)
        )
      );

      // 6. Duplicate key: withDebounce + withState
      component(init =>
        pipe(
          init,
          withState('q', ''),
          // @ts-expect-error duplicate key 'q'
          withDebounce('q', c => c.q.v, 100),
          render(() => <div />)
        )
      );

      // 7. Reserved context keys rejected
      component(init =>
        pipe(
          init,
          // @ts-expect-error reserved key 'props'
          withState('props', 1),
          render(() => <div />)
        )
      );

      component(init =>
        pipe(
          init,
          // @ts-expect-error reserved key 'scope'
          withState('scope', 1),
          render(() => <div />)
        )
      );

      component(init =>
        pipe(
          init,
          // @ts-expect-error reserved key 'actions'
          withState('actions', 1),
          render(() => <div />)
        )
      );

      // 8. Duplicate action key across chained withActions
      component(init =>
        pipe(
          init,
          withState('n', 0),
          withActions(c => ({
            inc: () => {
              c.n.v += 1;
            },
          })),
          // @ts-expect-error duplicate action key 'inc'
          withActions(c => ({
            inc: () => {
              c.n.v += 2;
            },
          })),
          render(() => <div />)
        )
      );

      // 9. Mutating read-only Computed rejected
      component(init =>
        pipe(
          init,
          withState('n', 1),
          withDerived('doubled', c => c.n.v * 2),
          render(c => {
            // @ts-expect-error Computed.v is readonly
            c.doubled.v = 10;
            return <div>{c.doubled.v}</div>;
          })
        )
      );

      // 10. Wrong props passed to component rejected
      const TypedComp = component<{ count: number }>(init =>
        pipe(
          init,
          render((_c, props) => <span>{props.count}</span>)
        )
      );
      // @ts-expect-error count must be number, not string
      h(TypedComp, { count: 'bad' });

      // 11. DC-15: general withStore(..., { agent }) & { agentDraft: false } type safety
      component(init =>
        pipe(
          init,
          withStore('prefs', appStore, { agent: 'prefs', agentDraft: false }),
          withStore('sess', sessionStore, { agent: 'sess' }),
          render(c => {
            type _CheckPrefs = Expect<
              Equal<typeof c.prefs.theme, 'light' | 'dark'>
            >;
            type _CheckSess = Expect<Equal<typeof c.sess.userId, string>>;
            const _ok: [_CheckPrefs, _CheckSess] = [true, true];
            void _ok;
            return (
              <div>
                {c.prefs.theme}:{c.sess.userId}
              </div>
            );
          })
        )
      );

      const draftWatch = createStore({ qty: 1 });
      component(init =>
        pipe(
          init,
          // @ts-expect-error 2-arg watch form requires { agentDraft: true }
          withStore(draftWatch, { agentDraft: false }),
          render(() => <div />)
        )
      );

      component(init =>
        pipe(
          init,
          // @ts-expect-error normal store cannot enable agentDraft: true
          withStore('badDraft', appStore, { agentDraft: true }),
          render(() => <div />)
        )
      );
    };

    expect(typeof _compileTimeChecks).toBe('function');
  });
});
