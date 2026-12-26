import { describe, expect, it, vi } from 'vitest';
import { h, nextTick, render as mountDom } from 'lithent';
import { lstore, store } from 'lithent/helper';
import { pipe, pipeSideEffect, runPipeResult, isSideEffect } from 'fp-pack';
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

describe('@lithent/fp core primitives', () => {
  it('renders reactive state, derived values, chained actions, and children', async () => {
    const Counter = component<{ initial: number }>(init =>
      pipe(
        init,
        withState('count', init.props().initial),
        withState('step', 1),
        withDerived('doubled', c => c.count.v * 2),
        withActions(c => ({
          inc: () => {
            c.count.v += c.step.v;
          },
          setStep: (n: number) => {
            c.step.v = n;
          },
        })),
        withActions(c => ({
          incTwice: () => {
            c.actions.inc();
            c.actions.inc();
          },
          reset: () => {
            c.count.v = init.props().initial;
          },
        })),
        render(c => (
          <div>
            <span class="count">{c.count.v}</span>
            <span class="doubled">{c.doubled.v}</span>
            <button class="inc" onClick={c.actions.inc}>
              +
            </button>
            <button class="twice" onClick={c.actions.incTwice}>
              +2
            </button>
            <button class="step3" onClick={() => c.actions.setStep(3)}>
              s3
            </button>
            <button class="reset" onClick={c.actions.reset}>
              reset
            </button>
            <div class="slot">{c.children}</div>
          </div>
        ))
      )
    );

    const host = document.createElement('div');
    const destroy = mountDom(
      <Counter initial={2}>
        <em>child-content</em>
      </Counter>,
      host
    );

    expect(host.querySelector('.count')?.textContent).toBe('2');
    expect(host.querySelector('.doubled')?.textContent).toBe('4');
    expect(host.querySelector('.slot')?.textContent).toBe('child-content');

    (host.querySelector('.inc') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.count')?.textContent).toBe('3');
    expect(host.querySelector('.doubled')?.textContent).toBe('6');

    (host.querySelector('.step3') as HTMLButtonElement).click();
    await nextTick();
    (host.querySelector('.twice') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.count')?.textContent).toBe('9');
    expect(host.querySelector('.doubled')?.textContent).toBe('18');

    (host.querySelector('.reset') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.count')?.textContent).toBe('2');

    destroy();
  });

  it('keeps c.props() fresh across parent re-renders in derived, actions, and effects', async () => {
    const effectLog: string[] = [];
    const actionObserved: string[] = [];

    const Child = component<{ orgId: string; multiplier: number }>(init =>
      pipe(
        init,
        withState('base', 5),
        withDerived('scaled', c => c.base.v * c.props().multiplier),
        withActions(c => ({
          record: () => {
            actionObserved.push(`${c.props().orgId}:${c.scaled.v}`);
          },
        })),
        withEffect(
          c => {
            const id = c.props().orgId;
            effectLog.push(`mount:${id}`);
            return () => {
              effectLog.push(`cleanup:${id}`);
            };
          },
          c => [c.props().orgId]
        ),
        render((c, props) => (
          <div>
            <span class="org">{props.orgId}</span>
            <span class="scaled">{c.scaled.v}</span>
            <button class="rec" onClick={c.actions.record}>
              rec
            </button>
          </div>
        ))
      )
    );

    const Parent = component(init =>
      pipe(
        init,
        withState('orgId', 'acme'),
        withState('multiplier', 2),
        withActions(c => ({
          switchOrg: () => {
            c.orgId.v = 'globex';
            c.multiplier.v = 10;
          },
        })),
        render(c => (
          <div>
            <button class="switch" onClick={c.actions.switchOrg}>
              switch
            </button>
            <Child orgId={c.orgId.v} multiplier={c.multiplier.v} />
          </div>
        ))
      )
    );

    const host = document.createElement('div');
    const destroy = mountDom(<Parent />, host);

    expect(host.querySelector('.org')?.textContent).toBe('acme');
    expect(host.querySelector('.scaled')?.textContent).toBe('10');
    expect(effectLog).toEqual(['mount:acme']);

    (host.querySelector('.rec') as HTMLButtonElement).click();
    expect(actionObserved).toEqual(['acme:10']);

    (host.querySelector('.switch') as HTMLButtonElement).click();
    await nextTick();

    expect(host.querySelector('.org')?.textContent).toBe('globex');
    expect(host.querySelector('.scaled')?.textContent).toBe('50');
    expect(effectLog).toEqual(['mount:acme', 'cleanup:acme', 'mount:globex']);

    (host.querySelector('.rec') as HTMLButtonElement).click();
    expect(actionObserved).toEqual(['acme:10', 'globex:50']);

    destroy();
    expect(effectLog).toEqual([
      'mount:acme',
      'cleanup:acme',
      'mount:globex',
      'cleanup:globex',
    ]);
  });

  it('supports both store() and lstore() with selective observe', async () => {
    const sharedStore = store({ count: 0, ignored: 'a' });
    const sharedLStore = lstore({ label: 'hello', other: 1 });
    let renderCount = 0;

    const Viewer = component(init =>
      pipe(
        init,
        withStore('counter', sharedStore, { observe: s => [s.count] }),
        withStore('meta', sharedLStore, { observe: s => [s.label] }),
        render(c => {
          renderCount += 1;
          return (
            <p>
              {c.counter.count}:{c.meta.label}
            </p>
          );
        })
      )
    );

    const host = document.createElement('div');
    const destroy = mountDom(<Viewer />, host);

    expect(host.textContent).toBe('0:hello');
    expect(renderCount).toBe(1);

    // Mutate observed store() field
    const externalStore = sharedStore();
    externalStore.count = 4;
    await nextTick();
    expect(host.textContent).toBe('4:hello');
    expect(renderCount).toBe(2);

    // Mutate unobserved store() field -> should not re-render
    externalStore.ignored = 'b';
    await nextTick();
    expect(renderCount).toBe(2);

    // Mutate observed lstore() field
    const externalLStore = sharedLStore.watch();
    externalLStore.label = 'world';
    await nextTick();
    expect(host.textContent).toBe('4:world');
    expect(renderCount).toBe(3);

    // Mutate unobserved lstore() field -> should not re-render
    externalLStore.other = 99;
    await nextTick();
    expect(renderCount).toBe(3);

    destroy();
  });

  it('runs withMount on mount and cleans up on unmount', () => {
    const events: string[] = [];

    const Mounted = component(init =>
      pipe(
        init,
        withMount(() => {
          events.push('mounted');
          return () => {
            events.push('unmounted');
          };
        }),
        render(() => <div>ok</div>)
      )
    );

    const host = document.createElement('div');
    const destroy = mountDom(<Mounted />, host);
    expect(events).toEqual(['mounted']);

    destroy();
    expect(events).toEqual(['mounted', 'unmounted']);
  });

  it('re-runs withEffect on every update when deps are omitted, and only on change when deps are given', async () => {
    const allRuns: string[] = [];
    const depRuns: string[] = [];

    const Demo = component(init =>
      pipe(
        init,
        withState('a', 1),
        withState('b', 1),
        withEffect(c => {
          const snap = `${c.a.v}:${c.b.v}`;
          allRuns.push(`run:${snap}`);
          return () => allRuns.push(`clean:${snap}`);
        }),
        withEffect(
          c => {
            const snap = `${c.a.v}`;
            depRuns.push(`run:${snap}`);
            return () => depRuns.push(`clean:${snap}`);
          },
          c => [c.a.v]
        ),
        withActions(c => ({
          bumpA: () => {
            c.a.v += 1;
          },
          bumpB: () => {
            c.b.v += 1;
          },
        })),
        render(c => (
          <div>
            <button class="a" onClick={c.actions.bumpA}>
              {c.a.v}
            </button>
            <button class="b" onClick={c.actions.bumpB}>
              {c.b.v}
            </button>
          </div>
        ))
      )
    );

    const host = document.createElement('div');
    const destroy = mountDom(<Demo />, host);

    expect(allRuns).toEqual(['run:1:1']);
    expect(depRuns).toEqual(['run:1']);

    (host.querySelector('.b') as HTMLButtonElement).click();
    await nextTick();
    expect(allRuns).toEqual(['run:1:1', 'clean:1:1', 'run:1:2']);
    expect(depRuns).toEqual(['run:1']);

    (host.querySelector('.a') as HTMLButtonElement).click();
    await nextTick();
    expect(allRuns).toEqual([
      'run:1:1',
      'clean:1:1',
      'run:1:2',
      'clean:1:2',
      'run:2:2',
    ]);
    expect(depRuns).toEqual(['run:1', 'clean:1', 'run:2']);

    destroy();
    expect(allRuns.at(-1)).toBe('clean:2:2');
    expect(depRuns.at(-1)).toBe('clean:2');
  });

  it('memoizes render with withCache including falsy outputs, NaN, props, dep-length changes, and chained withCache steps', async () => {
    let childViewCalls = 0;

    const CachedChild = component<{ tag: string; extra: number }>(init =>
      pipe(
        init,
        withState('visible', false),
        withState('noise', 0),
        withState('score', Number.NaN),
        withState('dynamicDeps', [1] as unknown[]),
        withCache(c => [c.visible.v, c.score.v, ...c.dynamicDeps.v]),
        withCache((_c, props) => [props.tag]),
        withActions(c => ({
          toggle: () => {
            c.visible.v = !c.visible.v;
          },
          bumpNoise: () => {
            c.noise.v += 1;
          },
          setScore: (n: number) => {
            c.score.v = n;
          },
          setDynamicDeps: (deps: unknown[]) => {
            c.dynamicDeps.v = deps;
          },
        })),
        render((c, props) => {
          childViewCalls += 1;
          if (!c.visible.v) return null;
          return (
            <span class="shown">
              {props.tag}:{String(c.score.v)}:{c.dynamicDeps.v.length}:
              {childViewCalls}
            </span>
          );
        })
      )
    );

    let exposeChild: {
      toggle: () => void;
      bumpNoise: () => void;
      setScore: (n: number) => void;
      setDynamicDeps: (deps: unknown[]) => void;
    } | null = null;
    let exposeParent: {
      setTag: (t: string) => void;
      bumpExtra: () => void;
    } | null = null;

    const InstrumentedChild = component<{ tag: string; extra: number }>(init =>
      pipe(
        init,
        withState('visible', false),
        withState('noise', 0),
        withState('score', Number.NaN),
        withState('dynamicDeps', [1] as unknown[]),
        withCache(c => [c.visible.v, c.score.v, ...c.dynamicDeps.v]),
        withCache((_c, props) => [props.tag]),
        withActions(c => {
          const acts = {
            toggle: () => {
              c.visible.v = !c.visible.v;
            },
            bumpNoise: () => {
              c.noise.v += 1;
            },
            setScore: (n: number) => {
              c.score.v = n;
            },
            setDynamicDeps: (deps: unknown[]) => {
              c.dynamicDeps.v = deps;
            },
          };
          exposeChild = acts;
          return acts;
        }),
        render((c, props) => {
          childViewCalls += 1;
          if (!c.visible.v) return null;
          return (
            <span class="shown">
              {props.tag}:{String(c.score.v)}:{c.dynamicDeps.v.length}:
              {childViewCalls}
            </span>
          );
        })
      )
    );

    const Parent = component(init =>
      pipe(
        init,
        withState('tag', 'v1'),
        withState('extra', 0),
        withActions(c => {
          const acts = {
            setTag: (t: string) => {
              c.tag.v = t;
            },
            bumpExtra: () => {
              c.extra.v += 1;
            },
          };
          exposeParent = acts;
          return acts;
        }),
        render(c => <InstrumentedChild tag={c.tag.v} extra={c.extra.v} />)
      )
    );

    expect(typeof CachedChild).toBe('function');

    const host = document.createElement('div');
    const destroy = mountDom(<Parent />, host);

    // Initial falsy (null) render
    expect(host.textContent).toBe('');
    expect(childViewCalls).toBe(1);

    // Unrelated state + uncached parent prop + NaN equality -> null output stays cached
    exposeChild!.bumpNoise();
    exposeParent!.bumpExtra();
    await nextTick();
    expect(childViewCalls).toBe(1);

    // Flip visible -> cache misses and renders
    exposeChild!.toggle();
    await nextTick();
    expect(host.querySelector('.shown')?.textContent).toBe('v1:NaN:1:2');
    expect(childViewCalls).toBe(2);

    // Uncached prop change keeps cached tree
    exposeParent!.bumpExtra();
    await nextTick();
    expect(childViewCalls).toBe(2);

    // Cached prop change invalidates cache
    exposeParent!.setTag('v2');
    await nextTick();
    expect(host.querySelector('.shown')?.textContent).toBe('v2:NaN:1:3');
    expect(childViewCalls).toBe(3);

    // Dependency length change ([1] -> [1, undefined]) invalidates cache
    exposeChild!.setDynamicDeps([1, undefined]);
    await nextTick();
    expect(host.querySelector('.shown')?.textContent).toBe('v2:NaN:2:4');
    expect(childViewCalls).toBe(4);

    // Change score -> cache misses
    exposeChild!.setScore(42);
    await nextTick();
    expect(host.querySelector('.shown')?.textContent).toBe('v2:42:2:5');
    expect(childViewCalls).toBe(5);

    destroy();
  });

  it('disposes c.scope on unmount and isolates cleanup errors via reportCleanupError', () => {
    const reported: unknown[] = [];
    const cleaned: string[] = [];
    const capturedScopes: Array<{ disposed: boolean }> = [];

    const Scoped = component(
      init =>
        pipe(
          init,
          withMount(c => {
            capturedScopes.push(c.scope);
            c.scope.own(() => {
              cleaned.push('first');
              throw new Error('boom');
            });
            c.scope.own(() => {
              cleaned.push('second');
            });
          }),
          render(() => <div>scoped</div>)
        ),
      {
        reportCleanupError: err => reported.push(err),
      }
    );

    const host = document.createElement('div');
    const destroy = mountDom(<Scoped />, host);

    expect(capturedScopes[0]?.disposed).toBe(false);
    destroy();

    expect(capturedScopes[0]?.disposed).toBe(true);
    expect(cleaned).toEqual(['first', 'second']);
    expect(reported).toHaveLength(1);
    expect(reported[0]).toBeInstanceOf(AggregateError);
  });

  it('cancels stale requests and aborts on unmount with withLatestTask', async () => {
    const signals: AbortSignal[] = [];
    const resolvers: Array<(value: string) => void> = [];
    let runSearch: ((term: string) => Promise<unknown>) | null = null;

    const Search = component(init =>
      pipe(
        init,
        withState('result', ''),
        withState('loading', false),
        withLatestTask('search'),
        withActions(c => {
          const actions = {
            search: (term: string) =>
              c.search.run(
                signal => {
                  signals.push(signal);
                  return new Promise<string>(resolve => {
                    resolvers.push(val => resolve(`${term}:${val}`));
                  });
                },
                {
                  pending: p => {
                    c.loading.v = p;
                  },
                  success: value => {
                    c.result.v = value;
                  },
                }
              ),
          };
          runSearch = actions.search;
          return actions;
        }),
        render(c => (
          <div>
            <span class="loading">{String(c.loading.v)}</span>
            <span class="result">{c.result.v}</span>
          </div>
        ))
      )
    );

    const host = document.createElement('div');
    const destroy = mountDom(<Search />, host);

    const firstPromise = runSearch!('first');
    await nextTick();
    expect(host.querySelector('.loading')?.textContent).toBe('true');
    expect(signals[0].aborted).toBe(false);

    // Start overlapping second request -> aborts first
    const secondPromise = runSearch!('second');
    expect(signals[0].aborted).toBe(true);
    expect(signals[1].aborted).toBe(false);

    // Resolve stale first request -> ignored
    resolvers[0]('old');
    expect(await firstPromise).toEqual({ status: 'stale' });
    expect(host.querySelector('.result')?.textContent).toBe('');

    // Resolve latest second request -> updates UI
    resolvers[1]('fresh');
    expect(await secondPromise).toEqual({
      status: 'success',
      value: 'second:fresh',
    });
    await nextTick();
    expect(host.querySelector('.loading')?.textContent).toBe('false');
    expect(host.querySelector('.result')?.textContent).toBe('second:fresh');

    // Start third request then unmount -> aborted and ignored
    const thirdPromise = runSearch!('third');
    expect(signals[2].aborted).toBe(false);
    destroy();
    expect(signals[2].aborted).toBe(true);

    resolvers[2]('after-unmount');
    expect(await thirdPromise).toEqual({ status: 'stale' });
  });

  it('short-circuits render branches cleanly with guard + pipeSideEffect + runPipeResult', async () => {
    const contentSpy = vi.fn();

    const Panel = component(init =>
      pipe(
        init,
        withState('loading', true),
        withState('items', [] as string[]),
        withActions(c => ({
          finishEmpty: () => {
            c.loading.v = false;
          },
          loadItems: () => {
            c.loading.v = false;
            c.items.v = ['alpha', 'beta'];
          },
        })),
        render(c =>
          runPipeResult(
            pipeSideEffect(
              c,
              guard(
                ctx => ctx.loading.v,
                () => <p class="state">loading</p>,
                'loading-guard'
              ),
              guard(
                ctx => ctx.items.v.length === 0,
                () => <p class="state">empty</p>,
                'empty-guard'
              ),
              ctx => {
                contentSpy();
                return <p class="state">{ctx.items.v.join(',')}</p>;
              }
            )
          )
        )
      )
    );

    // Verify guard label directly
    const directResult = guard(
      (n: number) => n < 0,
      () => 'negative',
      'neg-check'
    )(-1);
    expect(isSideEffect(directResult)).toBe(true);
    if (isSideEffect(directResult)) {
      expect(directResult.label).toBe('neg-check');
    }

    let triggerFinishEmpty: (() => void) | null = null;
    let triggerLoadItems: (() => void) | null = null;

    const Host = component(init =>
      pipe(
        init,
        withState('loading', true),
        withState('items', [] as string[]),
        withActions(c => {
          triggerFinishEmpty = () => {
            c.loading.v = false;
          };
          triggerLoadItems = () => {
            c.loading.v = false;
            c.items.v = ['alpha', 'beta'];
          };
          return {};
        }),
        render(c =>
          runPipeResult(
            pipeSideEffect(
              c,
              guard(
                ctx => ctx.loading.v,
                () => <p class="state">loading</p>,
                'loading-guard'
              ),
              guard(
                ctx => ctx.items.v.length === 0,
                () => <p class="state">empty</p>,
                'empty-guard'
              ),
              ctx => {
                contentSpy();
                return <p class="state">{ctx.items.v.join(',')}</p>;
              }
            )
          )
        )
      )
    );

    expect(typeof Panel).toBe('function');

    const host = document.createElement('div');
    const destroy = mountDom(<Host />, host);

    expect(host.querySelector('.state')?.textContent).toBe('loading');
    expect(contentSpy).not.toHaveBeenCalled();

    triggerFinishEmpty!();
    await nextTick();
    expect(host.querySelector('.state')?.textContent).toBe('empty');
    expect(contentSpy).not.toHaveBeenCalled();

    triggerLoadItems!();
    await nextTick();
    expect(host.querySelector('.state')?.textContent).toBe('alpha,beta');
    expect(contentSpy).toHaveBeenCalledTimes(1);

    destroy();
  });
});
