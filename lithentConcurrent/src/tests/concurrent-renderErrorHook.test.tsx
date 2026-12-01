import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  deferRender,
  h,
  mount,
  nextTick,
  onRenderError,
  render,
  updateCallback,
  whenIdle,
} from '@/index';
import type { WDom } from '@/index';
import { setLowLaneBudget, workResumeCount } from '@/scheduler';

// Phase 4 hardening: deterministic multi-slice deferRender throw via
// setLowLaneBudget(0) — proves resumePass -> guardPass invokes Mode 2 with
// accurate errParent and preserves updateCallback (upS) alignment afterward.

beforeEach(() => {
  onRenderError(undefined);
});

afterEach(() => {
  onRenderError(undefined);
  setLowLaneBudget(undefined);
});

describe('concurrent deferRender multi-slice onRenderError + upS', () => {
  it('routes a throw in a resumed slice through guardPass Mode 2 and preserves upS on next update', async () => {
    const mode2Calls: {
      message: string;
      startCtor: unknown;
      parentCtors: unknown[];
    }[] = [];
    const seenUpdates: number[] = [];

    let step = 0;
    let fail = false;
    let showFallback = false;
    let setStep = (_next: number, _fail: boolean) => {};
    let renewShell = () => {};

    const Leaf = mount<{ idx: number; step: number }>((_r, props) => () => {
      if (fail && props.idx === 6) {
        throw new Error(`slice-boom-${props.step}`);
      }
      return (
        <i>
          {props.idx}:{props.step}
        </i>
      );
    });

    const Shell = mount((renew, _props, children) => {
      renewShell = renew;
      return () =>
        showFallback ? <em>recovered</em> : <section>{children}</section>;
    });

    const App = mount(renew => {
      setStep = (next, nextFail) => {
        step = next;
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
          <Shell>
            {Array.from({ length: 10 }, (_, i) => (
              <Leaf key={i} idx={i} step={step} />
            ))}
          </Shell>
        </div>
      );
    });

    onRenderError(function (
      error?: unknown,
      wDom?: WDom,
      parent?: () => WDom | undefined
    ) {
      if (arguments.length === 0 || !wDom) return undefined;
      const parentCtors: unknown[] = [];
      let cur = parent?.();
      while (cur) {
        if (cur.ctor) parentCtors.push(cur.ctor);
        cur = cur.getParent?.();
      }
      mode2Calls.push({
        message: (error as Error).message,
        startCtor: wDom.ctor,
        parentCtors,
      });
      showFallback = true;
      renewShell();
      return undefined;
    });

    const host = document.createElement('div');
    render(<App />, host);
    expect(host.querySelector('b')?.textContent).toBe('s=0');

    // Force yielding between work units so Leaf(6) definitely runs in a resumed slice.
    setLowLaneBudget(0);
    const resumesBefore = workResumeCount();

    deferRender(() => setStep(1, true));
    await whenIdle();
    await nextTick();
    await whenIdle();
    await nextTick();

    expect(workResumeCount()).toBeGreaterThan(resumesBefore);
    expect(mode2Calls).toHaveLength(1);
    expect(mode2Calls[0]).toEqual({
      message: 'slice-boom-1',
      startCtor: App,
      parentCtors: [Shell, App],
    });
    expect(host.innerHTML).toBe('<div><b>s=0</b><em>recovered</em></div>');
    expect(seenUpdates).toEqual([1]);

    // Subsequent update must NOT skip updateCallback due to stale upS.
    setLowLaneBudget(undefined);
    setStep(2, false);
    await nextTick();
    await whenIdle();

    expect(host.innerHTML).toBe('<div><b>s=2</b><em>recovered</em></div>');
    expect(seenUpdates).toEqual([1, 2]);
  });
});
