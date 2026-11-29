import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Fragment,
  h,
  mount,
  mountCallback,
  nextTick,
  onRenderError,
  render,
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
});
