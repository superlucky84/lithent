import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as lithentCore from 'lithent';
import {
  Fragment,
  h,
  lmount,
  mount,
  mountCallback,
  nextTick,
  onRenderError,
  portal,
  render,
  updateCallback,
  useRenew,
} from 'lithent';
import { ErrorBoundary } from '@/index';

let thrown: unknown[];
const realQueueMicrotask = globalThis.queueMicrotask;

beforeEach(() => {
  thrown = [];
  vi.stubGlobal('queueMicrotask', (task: () => void) =>
    realQueueMicrotask(() => {
      try {
        task();
      } catch (error) {
        thrown.push(error);
      }
    })
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

describe('ErrorBoundary', () => {
  it('1. catches direct child render throw on initial render and calls onError once', () => {
    const errors: unknown[] = [];
    const Bad = mount(() => () => {
      throw new Error('direct-init');
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={err => <p>caught:{(err as Error).message}</p>}
        onError={err => errors.push(err)}
      >
        <Bad />
      </ErrorBoundary>,
      host
    );

    expect(host.innerHTML).toBe('<p>caught:direct-init</p>');
    expect(errors.map(e => (e as Error).message)).toEqual(['direct-init']);
  });

  it('2. catches child setup (mounter) throw on initial render', () => {
    const errors: unknown[] = [];
    const BadSetup = mount(() => {
      throw new Error('setup-init');
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={err => <p>setup:{(err as Error).message}</p>}
        onError={err => errors.push(err)}
      >
        <BadSetup />
      </ErrorBoundary>,
      host
    );

    expect(host.innerHTML).toBe('<p>setup:setup-init</p>');
    expect(errors.map(e => (e as Error).message)).toEqual(['setup-init']);
  });

  it('3. catches deeply nested child throw while preserving outside siblings', () => {
    const Bad = mount(() => () => {
      throw new Error('deep-init');
    });
    const Middle = mount((_r, _p, children) => () => (
      <article>{children}</article>
    ));

    const host = document.createElement('div');
    render(
      <div>
        <header>ok</header>
        <ErrorBoundary fallback={err => <em>{(err as Error).message}</em>}>
          <section>
            <Middle>
              <Bad />
            </Middle>
          </section>
        </ErrorBoundary>
      </div>,
      host
    );

    expect(host.innerHTML).toBe(
      '<div><header>ok</header><em>deep-init</em></div>'
    );
  });

  it('4. claims multiple failing children inside the same boundary without leaking to render()', () => {
    const Bad1 = mount(() => () => {
      throw new Error('first-bad');
    });
    const Bad2 = mount(() => () => {
      throw new Error('second-bad');
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary fallback={err => <p>{(err as Error).message}</p>}>
        <Bad1 />
        <Bad2 />
      </ErrorBoundary>,
      host
    );

    expect(host.innerHTML).toBe('<p>first-bad</p>');
  });

  it('5. recovers via reset() after an initial render throw (placeholder.rs restore)', async () => {
    let fail = true;
    let triggerReset = () => {};

    const Flaky = mount(() => () => {
      if (fail) throw new Error('init-flaky');
      return <b>live</b>;
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={(err, reset) => {
          triggerReset = reset;
          return (
            <button onClick={reset}>retry:{(err as Error).message}</button>
          );
        }}
      >
        <div>
          <Flaky />
        </div>
      </ErrorBoundary>,
      host
    );

    expect(host.innerHTML).toBe('<button>retry:init-flaky</button>');

    fail = false;
    triggerReset();
    await settle();

    expect(host.innerHTML).toBe('<div><b>live</b></div>');
  });

  it('6. catches self-renew throw and recovers via reset()', async () => {
    let fail = false;
    let renewChild = () => {};
    let triggerReset = () => {};
    const errors: unknown[] = [];

    const Child = mount(renew => {
      renewChild = renew;
      return () => {
        if (fail) throw new Error('self-update');
        return <span>healthy</span>;
      };
    });

    const host = document.createElement('div');
    render(
      <div>
        <i>outside</i>
        <ErrorBoundary
          fallback={(err, reset) => {
            triggerReset = reset;
            return <em>fb:{(err as Error).message}</em>;
          }}
          onError={err => errors.push(err)}
        >
          <Child />
        </ErrorBoundary>
      </div>,
      host
    );

    expect(host.innerHTML).toBe(
      '<div><i>outside</i><span>healthy</span></div>'
    );

    fail = true;
    renewChild();
    await settle();

    expect(host.innerHTML).toBe(
      '<div><i>outside</i><em>fb:self-update</em></div>'
    );
    expect(errors.map(e => (e as Error).message)).toEqual(['self-update']);
    expect(thrown).toEqual([]);

    fail = false;
    triggerReset();
    await settle();

    expect(host.innerHTML).toBe(
      '<div><i>outside</i><span>healthy</span></div>'
    );
  });

  it('7. preserves parent sibling update when child throws during parent renew', async () => {
    let fail = false;
    let incParent = () => {};

    const Child = mount<{ n: number }>((_r, props) => () => {
      if (fail) throw new Error(`parent-n-${props.n}`);
      return <b>c={props.n}</b>;
    });

    const Parent = mount(renew => {
      let n = 0;
      incParent = () => {
        n += 1;
        renew();
      };
      return () => (
        <div>
          <i>n={n}</i>
          <ErrorBoundary fallback={err => <em>{(err as Error).message}</em>}>
            <Child n={n} />
          </ErrorBoundary>
        </div>
      );
    });

    const host = document.createElement('div');
    render(<Parent />, host);
    expect(host.innerHTML).toBe('<div><i>n=0</i><b>c=0</b></div>');

    fail = true;
    incParent();
    await settle();

    expect(host.innerHTML).toBe('<div><i>n=1</i><em>parent-n-1</em></div>');
    expect(thrown).toEqual([]);
  });

  it('8. catches newly mounted child setup throw inside existing boundary during parent update', async () => {
    let showBad = false;
    let toggle = () => {};

    const BadSetup = mount(() => {
      throw new Error('late-setup');
    });

    const App = mount(renew => {
      toggle = () => {
        showBad = !showBad;
        renew();
      };
      return () => (
        <div>
          <i>show={String(showBad)}</i>
          <ErrorBoundary fallback={err => <em>{(err as Error).message}</em>}>
            {showBad ? <BadSetup /> : <b>safe</b>}
          </ErrorBoundary>
        </div>
      );
    });

    const host = document.createElement('div');
    render(<App />, host);
    expect(host.innerHTML).toBe('<div><i>show=false</i><b>safe</b></div>');

    toggle();
    await settle();

    expect(host.innerHTML).toBe(
      '<div><i>show=true</i><em>late-setup</em></div>'
    );
    expect(thrown).toEqual([]);
  });

  it('9. catches throw inside dynamically mounted ErrorBoundary during update and supports reset()', async () => {
    let show = false;
    let fail = true;
    let setShow = (_v: boolean) => {};
    let triggerReset = () => {};
    let goodMounted = 0;

    const GoodSibling = mount(() => {
      mountCallback(() => {
        goodMounted += 1;
      });
      return () => <u>good</u>;
    });

    const Bad = mount(() => () => {
      if (fail) throw new Error('dynamic-mount');
      return <b>recovered-dynamic</b>;
    });

    const App = mount(renew => {
      setShow = v => {
        show = v;
        renew();
      };
      return () => (
        <div>
          <i>shown={String(show)}</i>
          {show ? (
            <ErrorBoundary
              fallback={(err, reset) => {
                triggerReset = reset;
                return <em>{(err as Error).message}</em>;
              }}
            >
              <section>
                <GoodSibling />
                <Bad />
              </section>
            </ErrorBoundary>
          ) : null}
        </div>
      );
    });

    const host = document.createElement('div');
    render(<App />, host);
    expect(host.innerHTML).toBe('<div><i>shown=false</i></div>');

    setShow(true);
    await settle();

    expect(host.innerHTML).toBe(
      '<div><i>shown=true</i><em>dynamic-mount</em></div>'
    );
    expect(goodMounted).toBe(0);
    expect(thrown).toEqual([]);

    fail = false;
    triggerReset();
    await settle();

    expect(host.innerHTML).toBe(
      '<div><i>shown=true</i><section><u>good</u><b>recovered-dynamic</b></section></div>'
    );
    expect(goodMounted).toBe(1);
  });

  it('10. handles two sibling boundaries failing in the same parent update with single onError each', async () => {
    let fail = false;
    let trigger = () => {};
    const errA: string[] = [];
    const errB: string[] = [];

    const BadA = mount(() => () => {
      if (fail) throw new Error('boom-a');
      return <span>A</span>;
    });
    const BadB = mount(() => () => {
      if (fail) throw new Error('boom-b');
      return <span>B</span>;
    });

    const Parent = mount(renew => {
      let step = 0;
      trigger = () => {
        step += 1;
        fail = true;
        renew();
      };
      return () => (
        <div>
          <i>s={step}</i>
          <ErrorBoundary
            fallback={e => <b>{(e as Error).message}</b>}
            onError={e => errA.push((e as Error).message)}
          >
            <BadA />
          </ErrorBoundary>
          <ErrorBoundary
            fallback={e => <b>{(e as Error).message}</b>}
            onError={e => errB.push((e as Error).message)}
          >
            <BadB />
          </ErrorBoundary>
        </div>
      );
    });

    const host = document.createElement('div');
    render(<Parent />, host);
    expect(host.innerHTML).toBe(
      '<div><i>s=0</i><span>A</span><span>B</span></div>'
    );

    trigger();
    await settle();

    expect(host.innerHTML).toBe(
      '<div><i>s=1</i><b>boom-a</b><b>boom-b</b></div>'
    );
    expect(errA).toEqual(['boom-a']);
    expect(errB).toEqual(['boom-b']);
    expect(thrown).toEqual([]);
  });

  it('11. routes nested boundary errors to inner first, and inner fallback throws to outer without infinite loop', async () => {
    let failChild = false;
    let failInnerFallback: 'none' | 'direct' | 'child' = 'none';
    let renewChild = () => {};
    let resetOuter = () => {};

    const BadFallbackChild = mount(() => () => {
      throw new Error('fb-child-boom');
    });

    const Child = mount(renew => {
      renewChild = renew;
      return () => {
        if (failChild) throw new Error('inner-child-boom');
        return <span>ok</span>;
      };
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={(err, reset) => {
          resetOuter = reset;
          return <p>outer:{(err as Error).message}</p>;
        }}
      >
        <ErrorBoundary
          fallback={err => {
            if (failInnerFallback === 'direct') {
              throw new Error('fb-direct-boom');
            }
            if (failInnerFallback === 'child') {
              return <BadFallbackChild />;
            }
            return <em>inner:{(err as Error).message}</em>;
          }}
        >
          <Child />
        </ErrorBoundary>
      </ErrorBoundary>,
      host
    );

    expect(host.innerHTML).toBe('<span>ok</span>');

    // Case A: inner boundary catches child error; outer stays untouched.
    failChild = true;
    renewChild();
    await settle();
    expect(host.innerHTML).toBe('<em>inner:inner-child-boom</em>');

    // Case B: direct fallback throw bubbles to outer boundary on initial render.
    failInnerFallback = 'direct';
    const host2 = document.createElement('div');
    render(
      <ErrorBoundary fallback={err => <p>outer:{(err as Error).message}</p>}>
        <ErrorBoundary
          fallback={() => {
            throw new Error('fb-direct-boom');
          }}
        >
          <Child />
        </ErrorBoundary>
      </ErrorBoundary>,
      host2
    );
    expect(host2.innerHTML).toBe('<p>outer:fb-direct-boom</p>');

    // Case C: fallback child component throw bubbles to outer boundary on update.
    failChild = false;
    failInnerFallback = 'child';
    const host3 = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={(err, reset) => {
          resetOuter = reset;
          return <p>outer:{(err as Error).message}</p>;
        }}
      >
        <ErrorBoundary fallback={() => <BadFallbackChild />}>
          <Child />
        </ErrorBoundary>
      </ErrorBoundary>,
      host3
    );
    expect(host3.innerHTML).toBe('<span>ok</span>');

    failChild = true;
    renewChild();
    await settle();
    expect(host3.innerHTML).toBe('<p>outer:fb-child-boom</p>');
    expect(thrown).toEqual([]);

    failChild = false;
    resetOuter();
    await settle();
    expect(host3.innerHTML).toBe('<span>ok</span>');
  });

  it('12. propagates fallback throw uncaught when there is no outer boundary (no infinite loop)', async () => {
    let fail = false;
    let renewChild = () => {};

    const Child = mount(renew => {
      renewChild = renew;
      return () => {
        if (fail) throw new Error('inner-err');
        return <span>ok</span>;
      };
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={() => {
          throw new Error('fallback-exploded');
        }}
      >
        <Child />
      </ErrorBoundary>,
      host
    );

    fail = true;
    renewChild();
    await settle();

    expect(thrown.map(e => (e as Error).message)).toEqual([
      'fallback-exploded',
    ]);
    expect(host.innerHTML).toBe('<span>ok</span>');
  });

  it('13. throws uncaught errors when no ErrorBoundary wraps the failing component', async () => {
    const BadInit = mount(() => () => {
      throw new Error('unwrapped-init');
    });

    const host = document.createElement('div');
    expect(() => render(<BadInit />, host)).toThrow('unwrapped-init');

    let fail = false;
    let renewComp = () => {};
    const BadUpdate = mount(renew => {
      renewComp = renew;
      return () => {
        if (fail) throw new Error('unwrapped-update');
        return <span>live</span>;
      };
    });

    render(<BadUpdate />, host);
    expect(host.innerHTML).toBe('<span>live</span>');

    fail = true;
    renewComp();
    await settle();
    expect(thrown.map(e => (e as Error).message)).toEqual(['unwrapped-update']);
    expect(host.innerHTML).toBe('<span>live</span>');
  });

  it('14. preserves child state across parent updates and cleans up on unmount', async () => {
    let incChild = () => {};
    let incParent = () => {};
    let hide = () => {};
    let unmounted = 0;

    const StatefulChild = mount<{ label: string }>((renew, props) => {
      let count = 0;
      incChild = () => {
        count += 1;
        renew();
      };
      mountCallback(() => () => {
        unmounted += 1;
      });
      return () => (
        <span>
          {props.label}:{count}
        </span>
      );
    });

    const Parent = mount(renew => {
      let label = 'a';
      let visible = true;
      incParent = () => {
        label = 'b';
        renew();
      };
      hide = () => {
        visible = false;
        renew();
      };
      return () => (
        <div>
          {visible ? (
            <ErrorBoundary fallback={() => <em>err</em>}>
              <StatefulChild label={label} />
            </ErrorBoundary>
          ) : null}
        </div>
      );
    });

    const host = document.createElement('div');
    render(<Parent />, host);
    expect(host.innerHTML).toBe('<div><span>a:0</span></div>');

    incChild();
    await settle();
    expect(host.innerHTML).toBe('<div><span>a:1</span></div>');

    // Parent update must keep StatefulChild's internal count = 1.
    incParent();
    await settle();
    expect(host.innerHTML).toBe('<div><span>b:1</span></div>');

    hide();
    await settle();
    expect(host.innerHTML).toBe('<div></div>');
    expect(unmounted).toBe(1);
  });

  it('15. supports plain-text/null fallback and re-installs hook after onRenderError(undefined)', () => {
    onRenderError(undefined);
    expect(onRenderError()).toBeUndefined();

    // Mounting an ErrorBoundary re-installs the hook idempotently.
    const host0 = document.createElement('div');
    render(
      <ErrorBoundary fallback={() => null}>
        <span>ok</span>
      </ErrorBoundary>,
      host0
    );
    expect(onRenderError()).toBeTypeOf('function');
    expect(host0.innerHTML).toBe('<span>ok</span>');

    const Bad = mount(() => () => {
      throw new Error('text-fb');
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary fallback={err => `plain:${(err as Error).message}`}>
        <Fragment>
          <Bad />
        </Fragment>
      </ErrorBoundary>,
      host
    );
    expect(host.innerHTML).toBe('plain:text-fb');

    const hostNull = document.createElement('div');
    render(
      <ErrorBoundary fallback={() => null}>
        <Bad />
      </ErrorBoundary>,
      hostNull
    );
    expect(hostNull.innerHTML).toBe('');
  });

  it('16. catches lmount component throws on initial render and useRenew() update', async () => {
    let failInit = true;
    let resetInit = () => {};
    const BadLInit = lmount(() => () => {
      if (failInit) throw new Error('lmount-init');
      return <b>lmount-init-ok</b>;
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={(err, reset) => {
          resetInit = reset;
          return <em>{(err as Error).message}</em>;
        }}
      >
        <BadLInit />
      </ErrorBoundary>,
      host
    );
    expect(host.innerHTML).toBe('<em>lmount-init</em>');

    failInit = false;
    resetInit();
    await settle();
    expect(host.innerHTML).toBe('<b>lmount-init-ok</b>');

    let failUpdate = false;
    let renewL = () => {};
    let resetUpdate = () => {};
    const BadLUpdate = lmount(() => {
      renewL = useRenew();
      return () => {
        if (failUpdate) throw new Error('lmount-update');
        return <span>lmount-live</span>;
      };
    });

    const host2 = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={(err, reset) => {
          resetUpdate = reset;
          return <em>{(err as Error).message}</em>;
        }}
      >
        <BadLUpdate />
      </ErrorBoundary>,
      host2
    );
    expect(host2.innerHTML).toBe('<span>lmount-live</span>');

    failUpdate = true;
    renewL();
    await settle();
    expect(host2.innerHTML).toBe('<em>lmount-update</em>');

    failUpdate = false;
    resetUpdate();
    await settle();
    expect(host2.innerHTML).toBe('<span>lmount-live</span>');
  });

  it('17. catches throws inside Fragment and nested array children (initial + update)', async () => {
    let fail = true;
    let renewItem = () => {};
    let triggerReset = () => {};

    const FlakyItem = mount(renew => {
      renewItem = renew;
      return () => {
        if (fail) throw new Error('array-boom');
        return <li>ok</li>;
      };
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={(err, reset) => {
          triggerReset = reset;
          return <p>{(err as Error).message}</p>;
        }}
      >
        <>{[<span>head</span>, [<FlakyItem />]]}</>
      </ErrorBoundary>,
      host
    );
    expect(host.innerHTML).toBe('<p>array-boom</p>');

    fail = false;
    triggerReset();
    await settle();
    expect(host.innerHTML).toBe('<span>head</span><li>ok</li>');

    fail = true;
    renewItem();
    await settle();
    expect(host.innerHTML).toBe('<p>array-boom</p>');

    fail = false;
    triggerReset();
    await settle();
    expect(host.innerHTML).toBe('<span>head</span><li>ok</li>');
  });

  it('18. catches throws inside portal children (initial + update + reset)', async () => {
    let fail = true;
    let renewPortalChild = () => {};
    let triggerReset = () => {};

    const PortalChild = mount(renew => {
      renewPortalChild = renew;
      return () => {
        if (fail) throw new Error('portal-boom');
        return <b>in-portal</b>;
      };
    });

    const host = document.createElement('div');
    const portalTarget = document.createElement('div');

    render(
      <ErrorBoundary
        fallback={(err, reset) => {
          triggerReset = reset;
          return <em>{(err as Error).message}</em>;
        }}
      >
        {portal(<PortalChild />, portalTarget)}
      </ErrorBoundary>,
      host
    );
    expect(host.innerHTML).toBe('<em>portal-boom</em>');
    expect(portalTarget.innerHTML).toBe('');

    fail = false;
    triggerReset();
    await settle();
    expect(host.innerHTML).toBe('');
    expect(portalTarget.innerHTML).toBe('<b>in-portal</b>');

    fail = true;
    renewPortalChild();
    await settle();
    expect(host.innerHTML).toBe('<em>portal-boom</em>');
    expect(portalTarget.innerHTML).toBe('');

    fail = false;
    triggerReset();
    await settle();
    expect(portalTarget.innerHTML).toBe('<b>in-portal</b>');
  });

  it('19. handles throw undefined and string throw on initial render and update', async () => {
    let mode: 'undef' | 'str' | 'ok' = 'undef';
    let renewComp = () => {};
    let triggerReset = () => {};
    const seen: unknown[] = [];

    const WeirdThrow = mount(renew => {
      renewComp = renew;
      return () => {
        if (mode === 'undef') throw undefined;
        if (mode === 'str') throw 'string-error';
        return <span>clean</span>;
      };
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={(err, reset) => {
          triggerReset = reset;
          return <em>val:{String(err)}</em>;
        }}
        onError={err => seen.push(err)}
      >
        <WeirdThrow />
      </ErrorBoundary>,
      host
    );
    expect(host.innerHTML).toBe('<em>val:undefined</em>');
    expect(seen).toEqual([undefined]);

    mode = 'ok';
    triggerReset();
    await settle();
    expect(host.innerHTML).toBe('<span>clean</span>');

    mode = 'str';
    renewComp();
    await settle();
    expect(host.innerHTML).toBe('<em>val:string-error</em>');
    expect(seen).toEqual([undefined, 'string-error']);

    mode = 'ok';
    triggerReset();
    await settle();
    expect(host.innerHTML).toBe('<span>clean</span>');

    mode = 'undef';
    renewComp();
    await settle();
    expect(host.innerHTML).toBe('<em>val:undefined</em>');
    expect(seen).toEqual([undefined, 'string-error', undefined]);
  });

  it('20. handles consecutive failed reset() attempts before eventual recovery', async () => {
    let attemptsLeft = 2;
    let triggerReset = () => {};
    const seen: string[] = [];

    const Retryable = mount(() => () => {
      if (attemptsLeft > 0) {
        const cur = attemptsLeft;
        attemptsLeft -= 1;
        throw new Error(`fail-${cur}`);
      }
      return <b>finally-ok</b>;
    });

    const host = document.createElement('div');
    render(
      <ErrorBoundary
        fallback={(err, reset) => {
          triggerReset = reset;
          return <em>{(err as Error).message}</em>;
        }}
        onError={err => seen.push((err as Error).message)}
      >
        <div>
          <Retryable />
        </div>
      </ErrorBoundary>,
      host
    );
    expect(host.innerHTML).toBe('<em>fail-2</em>');

    // First reset fails again with fail-1.
    triggerReset();
    await settle();
    expect(host.innerHTML).toBe('<em>fail-1</em>');

    // Second reset succeeds.
    triggerReset();
    await settle();
    expect(host.innerHTML).toBe('<div><b>finally-ok</b></div>');
    expect(seen).toEqual(['fail-2', 'fail-1']);
  });

  it('21. catches throws inside dynamically mounted nested <Outer><Inner><Bad /></Inner></Outer> and nested dynamic boundaries', async () => {
    let show = false;
    let fail = true;
    let setShow = (_v: boolean) => {};
    let triggerReset = () => {};

    const Bad = mount(() => () => {
      if (fail) throw new Error('deep-dynamic');
      return <u>deep-ok</u>;
    });
    const Inner = mount((_r, _p, children) => () => (
      <span class="in">{children}</span>
    ));
    const Outer = mount((_r, _p, children) => () => (
      <div class="out">{children}</div>
    ));

    const App = mount(renew => {
      setShow = v => {
        show = v;
        renew();
      };
      return () => (
        <main>
          {show ? (
            <ErrorBoundary fallback={e => <p>outer:{(e as Error).message}</p>}>
              <ErrorBoundary
                fallback={(e, reset) => {
                  triggerReset = reset;
                  return <em>inner:{(e as Error).message}</em>;
                }}
              >
                <Outer>
                  <Inner>
                    <Bad />
                  </Inner>
                </Outer>
              </ErrorBoundary>
            </ErrorBoundary>
          ) : null}
        </main>
      );
    });

    const host = document.createElement('div');
    render(<App />, host);
    expect(host.innerHTML).toBe('<main></main>');

    setShow(true);
    await settle();
    expect(host.innerHTML).toBe('<main><em>inner:deep-dynamic</em></main>');
    expect(thrown).toEqual([]);

    fail = false;
    triggerReset();
    await settle();
    expect(host.innerHTML).toBe(
      '<main><div class="out"><span class="in"><u>deep-ok</u></span></div></main>'
    );
  });

  it('22. composes outer router-style boundary with inner page boundary and resets on route key change', async () => {
    let route = '/a';
    let failWidget = false;
    let failWidgetFallback = false;
    let navigate = (_next: string) => {};
    let triggerWidget = () => {};

    const Widget = mount(renew => {
      triggerWidget = renew;
      return () => {
        if (failWidget) throw new Error('widget-crash');
        return <b>widget-ok</b>;
      };
    });

    const PageA = mount(() => () => (
      <section>
        <h1>A</h1>
        <ErrorBoundary
          fallback={err => {
            if (failWidgetFallback) throw new Error('widget-fb-crash');
            return <em>widget-fb:{(err as Error).message}</em>;
          }}
        >
          <Widget />
        </ErrorBoundary>
      </section>
    ));

    const PageB = mount(() => () => (
      <section>
        <h1>B</h1>
      </section>
    ));

    const RouterShell = mount(renew => {
      navigate = next => {
        route = next;
        renew();
      };
      return () => (
        <div class="router">
          <ErrorBoundary
            key={route}
            fallback={err => <p>route-error:{(err as Error).message}</p>}
          >
            {route === '/a' ? <PageA /> : <PageB />}
          </ErrorBoundary>
        </div>
      );
    });

    const host = document.createElement('div');
    render(<RouterShell />, host);
    expect(host.innerHTML).toBe(
      '<div class="router"><section><h1>A</h1><b>widget-ok</b></section></div>'
    );

    // Inner widget boundary catches first; page shell and router stay intact.
    failWidget = true;
    triggerWidget();
    await settle();
    expect(host.innerHTML).toBe(
      '<div class="router"><section><h1>A</h1><em>widget-fb:widget-crash</em></section></div>'
    );

    // Navigating to a new route key mounts a fresh boundary cleanly.
    failWidget = false;
    navigate('/b');
    await settle();
    expect(host.innerHTML).toBe(
      '<div class="router"><section><h1>B</h1></section></div>'
    );

    // Navigating back to /a where both widget AND its fallback throw escalates to route boundary.
    failWidget = true;
    failWidgetFallback = true;
    navigate('/a');
    await settle();
    expect(host.innerHTML).toBe(
      '<div class="router"><p>route-error:widget-fb-crash</p></div>'
    );
    expect(thrown).toEqual([]);
  });

  it('23. recovers from deferRender throw with ErrorBoundary and preserves updateCallback (upS)', async () => {
    const core = lithentCore as {
      deferRender?: (scope: () => void) => void;
      whenIdle?: () => Promise<void>;
    };
    const isConcurrent = process.env.LITHENT_CORE === 'concurrent';
    const seenUpdates: number[] = [];
    let step = 0;
    let fail = false;
    let setStep = (_n: number, _fail: boolean) => {};

    const Leaf = mount<{ idx: number; step: number }>((_r, props) => () => {
      if (fail && props.idx === 15) {
        throw new Error(`deferred-leaf-${props.step}`);
      }
      return (
        <i>
          {props.idx}:{props.step}
        </i>
      );
    });

    const App = mount(renew => {
      setStep = (n, nextFail) => {
        step = n;
        fail = nextFail;
        renew();
      };
      updateCallback(
        () => {
          seenUpdates.push(step);
        },
        () => [step]
      );
      return () => (
        <div>
          <b>s={step}</b>
          <ErrorBoundary fallback={err => <em>{(err as Error).message}</em>}>
            <ul>
              {Array.from({ length: 20 }, (_, i) => (
                <Leaf key={i} idx={i} step={step} />
              ))}
            </ul>
          </ErrorBoundary>
        </div>
      );
    });

    const host = document.createElement('div');
    render(<App />, host);
    expect(host.querySelector('b')?.textContent).toBe('s=0');

    const push = (fn: () => void) => {
      if (isConcurrent && core.deferRender) {
        core.deferRender(fn);
      } else {
        fn();
      }
    };

    push(() => setStep(1, true));
    await settle();
    if (isConcurrent && core.whenIdle) {
      await core.whenIdle();
      await settle();
    }

    expect(host.innerHTML).toBe(
      '<div><b>s=1</b><em>deferred-leaf-1</em></div>'
    );
    expect(seenUpdates).toEqual([1]);

    // Subsequent update after boundary recovery must NOT skip updateCallback (DC-3 upS).
    push(() => setStep(2, false));
    await settle();
    if (isConcurrent && core.whenIdle) {
      await core.whenIdle();
      await settle();
    }

    expect(host.querySelector('b')?.textContent).toBe('s=2');
    expect(seenUpdates).toEqual([1, 2]);
    expect(thrown).toEqual([]);
  });
});
