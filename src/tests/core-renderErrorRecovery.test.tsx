import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, mount, mountCallback, nextTick, render } from '@/index';

// docs/render-error-recovery: a component that throws while rendering must not
// leave the app stuck, and components still on screen keep their effects.
// The concurrent runner applies its own alias table to this same suite.

// A redraw runs in a microtask; its error would escape as an uncaught error.
// Record it instead, the way a page's error handler would see it.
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
const messages = () => thrown.map(error => (error as Error).message);

describe('render errors do not leave the app stuck', () => {
  it('V1: a component that throws on its own redraw recovers', async () => {
    let bad = false;
    let renewChild = (_: boolean) => {};
    let inc = () => {};
    const Child = mount(renew => {
      renewChild = value => {
        bad = value;
        renew();
      };
      return () => {
        if (bad) throw new Error('child-self');
        return <b>child-ok</b>;
      };
    });
    const App = mount(renew => {
      let n = 0;
      inc = () => {
        n++;
        renew();
      };
      return () => (
        <div>
          <i>n={n}</i>
          <Child />
        </div>
      );
    });
    const host = document.createElement('div');
    render(<App />, host);

    renewChild(true);
    await settle();
    expect(messages()).toEqual(['child-self']);
    expect(host.innerHTML).toBe('<div><i>n=0</i><b>child-ok</b></div>');

    renewChild(false);
    inc();
    await settle();
    expect(host.innerHTML).toBe('<div><i>n=1</i><b>child-ok</b></div>');
    expect(messages()).toEqual(['child-self']);
  });

  it('V2: a child that throws while its parent redraws recovers once the cause is gone', async () => {
    let bad = false;
    let setBad = (_: boolean) => {};
    let inc = () => {};
    const Child = mount(() => () => {
      if (bad) throw new Error('child');
      return <b>child-ok</b>;
    });
    const App = mount(renew => {
      let n = 0;
      setBad = value => {
        bad = value;
        renew();
      };
      inc = () => {
        n++;
        renew();
      };
      return () => (
        <div>
          <i>n={n}</i>
          <Child />
        </div>
      );
    });
    const host = document.createElement('div');
    render(<App />, host);

    setBad(true);
    await settle();
    expect(messages()).toEqual(['child']);
    // The failed update changes nothing on screen.
    expect(host.innerHTML).toBe('<div><i>n=0</i><b>child-ok</b></div>');

    inc(); // still failing: the child throws again
    await settle();
    expect(host.innerHTML).toBe('<div><i>n=0</i><b>child-ok</b></div>');

    setBad(false);
    await settle();
    // The state the parent kept while failing shows up.
    expect(host.innerHTML).toBe('<div><i>n=1</i><b>child-ok</b></div>');

    inc();
    await settle();
    expect(host.innerHTML).toBe('<div><i>n=2</i><b>child-ok</b></div>');
    expect(messages()).toEqual(['child', 'child']);
  });

  it('V3: a parent whose own render throws recovers', async () => {
    let bad = false;
    let setBad = (_: boolean) => {};
    let inc = () => {};
    const App = mount(renew => {
      let n = 0;
      setBad = value => {
        bad = value;
        renew();
      };
      inc = () => {
        n++;
        renew();
      };
      return () => {
        if (bad) throw new Error('parent');
        return (
          <div>
            <i>n={n}</i>
          </div>
        );
      };
    });
    const host = document.createElement('div');
    render(<App />, host);

    setBad(true);
    await settle();
    expect(host.innerHTML).toBe('<div><i>n=0</i></div>');

    setBad(false);
    inc();
    await settle();
    expect(host.innerHTML).toBe('<div><i>n=1</i></div>');
    expect(messages()).toEqual(['parent']);
  });

  it('V4: a failed update does not clean up a component that stays on screen', async () => {
    const cleanups: string[] = [];
    let showLate = false;
    let toggle = (_: boolean) => {};
    let inc = () => {};
    let lateThrows = true;
    const Old = mount(() => {
      mountCallback(() => () => cleanups.push('Old'));
      return () => <u>old</u>;
    });
    const Late = mount(() => {
      if (lateThrows) throw new Error('late-setup');
      return () => <s>late</s>;
    });
    const App = mount(renew => {
      let n = 0;
      toggle = value => {
        showLate = value;
        renew();
      };
      inc = () => {
        n++;
        renew();
      };
      return () => (
        <div>
          <i>n={n}</i>
          {showLate ? <p>replaced</p> : <Old />}
          {showLate ? <Late /> : null}
        </div>
      );
    });
    const host = document.createElement('div');
    render(<App />, host);

    toggle(true);
    await settle();
    expect(messages()).toEqual(['late-setup']);
    expect(host.innerHTML).toBe('<div><i>n=0</i><u>old</u></div>');
    expect(cleanups).toEqual([]);

    toggle(false);
    inc();
    await settle();
    expect(host.innerHTML).toBe('<div><i>n=1</i><u>old</u></div>');
    expect(cleanups).toEqual([]);

    // Removed for real now: its cleanup runs, once.
    lateThrows = false;
    toggle(true);
    await settle();
    expect(host.innerHTML).toBe(
      '<div><i>n=1</i><p>replaced</p><s>late</s></div>'
    );
    expect(cleanups).toEqual(['Old']);
  });
});
