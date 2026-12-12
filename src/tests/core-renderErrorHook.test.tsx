import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  Fragment,
  h,
  mount,
  nextTick,
  onRenderError,
  render,
  updateCallback,
} from '@/index';
import type { WDom } from '@/index';

// docs/error-boundary: contract tests for the 3-mode low-level `onRenderError`
// hook and the `upS` rollback fix. Runs on both base and concurrent cores.

let thrown: unknown[];
const realQueueMicrotask = globalThis.queueMicrotask;

beforeEach(() => {
  thrown = [];
  onRenderError(undefined);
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
  onRenderError(undefined);
  vi.unstubAllGlobals();
});

const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

const collectAncestorCtors = (start?: WDom) => {
  const ctors: unknown[] = [];
  let cur: WDom | undefined = start;
  while (cur) {
    if (cur.ctor) ctors.push(cur.ctor);
    cur = cur.getParent?.();
  }
  return ctors;
};

describe('onRenderError 3-mode hook', () => {
  it('supports 0-arg read and 1-arg set/clear', () => {
    expect(onRenderError()).toBeUndefined();

    const hook = () => {};
    expect(onRenderError(hook)).toBe(hook);
    expect(onRenderError()).toBe(hook);

    expect(onRenderError(undefined)).toBeUndefined();
    expect(onRenderError()).toBeUndefined();
  });

  it('preserves 1.26.2 throw behavior when hook is unset', async () => {
    const BadInit = mount(() => () => {
      throw new Error('init-boom');
    });
    expect(() => <BadInit />).toThrow('init-boom');

    let bad = false;
    let trigger = () => {};
    const Toggle = mount(renew => {
      trigger = () => renew();
      return () => {
        if (bad) throw new Error('update-boom');
        return <span>ok</span>;
      };
    });

    const host = document.createElement('div');
    render(<Toggle />, host);
    expect(host.innerHTML).toBe('<span>ok</span>');

    bad = true;
    trigger();
    await settle();
    expect(thrown.map(e => (e as Error).message)).toEqual(['update-boom']);
    expect(host.innerHTML).toBe('<span>ok</span>');

    bad = false;
    trigger();
    await settle();
    expect(host.innerHTML).toBe('<span>ok</span>');
  });

  it('Mode 1: captures first-build throw, attaches original resolver to placeholder.rs, and handles throw undefined/null', () => {
    const calls: { argc: number; error: unknown; wDom: WDom | undefined }[] =
      [];

    onRenderError(function (error?: unknown, wDom?: WDom) {
      calls.push({ argc: arguments.length, error, wDom });
      if (arguments.length === 1) {
        return Fragment({});
      }
      return undefined;
    });

    let mode: 'err' | 'undef' | 'null' | 'ok' = 'err';
    const Bad = mount(() => () => {
      if (mode === 'err') throw new Error('first-build');
      if (mode === 'undef') throw undefined;
      if (mode === 'null') throw null;
      return <p>recovered</p>;
    });

    const node1 = (<Bad />) as WDom;
    expect(calls).toHaveLength(1);
    expect(calls[0].argc).toBe(1);
    expect((calls[0].error as Error).message).toBe('first-build');
    expect(calls[0].wDom).toBeUndefined();
    expect(node1.rs).toBeDefined();

    mode = 'undef';
    const node2 = (<Bad />) as WDom;
    expect(calls).toHaveLength(2);
    expect(calls[1].argc).toBe(1);
    expect(calls[1].error).toBeUndefined();
    expect(calls[1].wDom).toBeUndefined();
    expect(node2.rs).toBeDefined();

    mode = 'null';
    const node3 = (<Bad />) as WDom;
    expect(calls).toHaveLength(3);
    expect(calls[2].argc).toBe(1);
    expect(calls[2].error).toBeNull();
    expect(node3.rs).toBeDefined();

    // Restoring and resolving placeholder.rs creates a live component node.
    mode = 'ok';
    const resolved = node1.rs!.resolve();
    const host = document.createElement('div');
    render(resolved, host);
    expect(host.innerHTML).toBe('<p>recovered</p>');
  });

  it('Mode 3: flushes at render() entry and before update commit (rolling back if flush throws)', async () => {
    const events: string[] = [];
    let throwOnFlush = false;

    onRenderError(function (error?: unknown, wDom?: WDom) {
      if (arguments.length === 0) {
        events.push('flush');
        if (throwOnFlush) {
          throwOnFlush = false;
          throw new Error('flush-boom');
        }
        return;
      }
      if (wDom) {
        events.push(`mode2:${(error as Error).message}`);
      }
    });

    let count = 0;
    let inc = () => {};
    const Counter = mount(renew => {
      inc = () => {
        count += 1;
        renew();
      };
      return () => <span>{count}</span>;
    });

    const host = document.createElement('div');
    render(<Counter />, host);
    expect(events).toEqual(['flush']);
    expect(host.innerHTML).toBe('<span>0</span>');

    inc();
    await settle();
    expect(events).toEqual(['flush', 'flush']);
    expect(host.innerHTML).toBe('<span>1</span>');

    // If Mode 3 flush throws before commit, the update is rolled back and Mode 2 receives it.
    throwOnFlush = true;
    inc();
    await settle();
    expect(events).toEqual(['flush', 'flush', 'flush', 'mode2:flush-boom']);
    expect(host.innerHTML).toBe('<span>1</span>');

    // Subsequent update still commits cleanly.
    inc();
    await settle();
    expect(host.innerHTML).toBe('<span>3</span>');
  });

  it('Mode 2: receives (error, startWDom, errParent) after rollback for self-renew, parent-renew, and new-child setup', async () => {
    type Mode2Record = {
      argc: number;
      error: unknown;
      startCtor: unknown;
      startRetired: boolean | undefined;
      ancestorCtors: unknown[];
    };
    const records: Mode2Record[] = [];
    let onMode2Action: (() => void) | null = null;

    onRenderError(function (
      error?: unknown,
      wDom?: WDom,
      parent?: () => WDom | undefined
    ) {
      if (arguments.length === 0) return;
      if (!wDom) return Fragment({});
      records.push({
        argc: arguments.length,
        error,
        startCtor: wDom.ctor,
        startRetired: wDom.il,
        ancestorCtors: collectAncestorCtors(parent?.()),
      });
      onMode2Action?.();
      return undefined;
    });

    let childFail: 'none' | 'err' | 'undef' | 'null' = 'none';
    let showNewBad = false;
    let renewChild = () => {};
    let renewParent = () => {};
    let showFallback = false;
    let renewShell = () => {};

    const NewBad = mount(() => {
      throw new Error('new-child-setup');
    });

    const Child = mount(renew => {
      renewChild = renew;
      return () => {
        if (childFail === 'err') throw new Error('child-render');
        if (childFail === 'undef') throw undefined;
        if (childFail === 'null') throw null;
        return <b>ok</b>;
      };
    });

    const Shell = mount((renew, _props, children) => {
      renewShell = renew;
      return () =>
        showFallback ? <em>fallback</em> : <section>{children}</section>;
    });

    const Parent = mount(renew => {
      renewParent = renew;
      return () => (
        <div>
          <Shell>{showNewBad ? <NewBad /> : <Child />}</Shell>
        </div>
      );
    });

    const host = document.createElement('div');
    render(<Parent />, host);
    expect(host.innerHTML).toBe('<div><section><b>ok</b></section></div>');

    // 1. Self-renew throw: startWDom is Child, errParent walks up through Shell -> Parent.
    childFail = 'err';
    renewChild();
    await settle();
    expect(records).toHaveLength(1);
    expect(records[0].argc).toBe(3);
    expect((records[0].error as Error).message).toBe('child-render');
    expect(records[0].startCtor).toBe(Child);
    expect(records[0].startRetired).toBeFalsy();
    expect(records[0].ancestorCtors).toEqual([Shell, Parent]);
    expect(host.innerHTML).toBe('<div><section><b>ok</b></section></div>');

    // 2. Parent-renew throw (Child fails during Parent diff):
    //    startWDom is Parent, errParent STILL points inside Shell -> Parent!
    childFail = 'undef';
    renewParent();
    await settle();
    expect(records).toHaveLength(2);
    expect(records[1].argc).toBe(3);
    expect(records[1].error).toBeUndefined();
    expect(records[1].startCtor).toBe(Parent);
    expect(records[1].ancestorCtors).toEqual([Shell, Parent]);

    childFail = 'null';
    renewParent();
    await settle();
    expect(records).toHaveLength(3);
    expect(records[2].argc).toBe(3);
    expect(records[2].error).toBeNull();
    expect(records[2].ancestorCtors).toEqual([Shell, Parent]);

    // 3. Newly mounted child throws in setup during parent update + redraw from Mode 2 works.
    childFail = 'none';
    showNewBad = true;
    onMode2Action = () => {
      showFallback = true;
      renewShell();
    };
    renewParent();
    await settle();
    expect(records).toHaveLength(4);
    expect((records[3].error as Error).message).toBe('new-child-setup');
    expect(records[3].startCtor).toBe(Parent);
    expect(records[3].ancestorCtors).toEqual([Shell, Parent]);
    expect(host.innerHTML).toBe('<div><em>fallback</em></div>');
  });
});

describe('DC-3: updateCallback upS stays aligned after a failed render', () => {
  it('does not skip updateCallback on the next render after a throw', async () => {
    const seenPrimary: number[] = [];
    const seenSecondary: string[] = [];
    let x = 0;
    let shouldThrow = false;
    let update = (_nextX: number, _fail: boolean) => {};

    const Comp = mount(renew => {
      update = (nextX, fail) => {
        x = nextX;
        shouldThrow = fail;
        renew();
      };

      updateCallback(
        () => {
          seenPrimary.push(x);
        },
        () => [x]
      );

      updateCallback(
        () => {
          seenSecondary.push(`s:${x}`);
        },
        () => [x]
      );

      return () => {
        if (shouldThrow) throw new Error('render-fail');
        return <div>{x}</div>;
      };
    });

    const host = document.createElement('div');
    render(<Comp />, host);
    expect(host.innerHTML).toBe('<div>0</div>');
    expect(seenPrimary).toEqual([]);
    expect(seenSecondary).toEqual([]);

    // Normal update: x = 1
    update(1, false);
    await settle();
    expect(host.innerHTML).toBe('<div>1</div>');
    expect(seenPrimary).toEqual([1]);
    expect(seenSecondary).toEqual(['s:1']);

    // Failed update: x = 2 (updateCallbacks run before render throws, commit skipped)
    update(2, true);
    await settle();
    expect(thrown.map(e => (e as Error).message)).toEqual(['render-fail']);
    expect(host.innerHTML).toBe('<div>1</div>');
    expect(seenPrimary).toEqual([1, 2]);
    expect(seenSecondary).toEqual(['s:1', 's:2']);

    // Recovery update: x = 3 (must NOT skip either updateCallback due to stale upS)
    update(3, false);
    await settle();
    expect(host.innerHTML).toBe('<div>3</div>');
    expect(seenPrimary).toEqual([1, 2, 3]);
    expect(seenSecondary).toEqual(['s:1', 's:2', 's:3']);
  });
});
