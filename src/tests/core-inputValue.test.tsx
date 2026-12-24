import { describe, it, expect } from 'vitest';
import { h, render, mount } from '@/index';
import type { WDom } from '@/index';

// DC-24 (docs/router/DESIGN.md): a redraw syncs `<input>`'s value only when
// it has a `value` prop now, and empties it once when the prop goes. Runs on both
// cores (the concurrent runner includes src/tests).

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise(r => setTimeout(r, 0));
};

/** Renders `view(props)` and returns a function that redraws it with new props. */
const host = (view: (props: Record<string, unknown>) => WDom) => {
  let props: Record<string, unknown> = {};
  let redraw: (next?: Record<string, unknown>) => void = () => {};
  const Host = mount(renew => {
    redraw = next => {
      if (next) props = next;
      renew();
    };
    return () => view(props);
  });
  const wrap = document.createElement('div');
  render(<Host />, wrap);
  return {
    input: () => wrap.querySelector('input') as HTMLInputElement,
    redraw: async (next?: Record<string, unknown>) => {
      redraw(next);
      await flush();
    },
  };
};

describe('input value on redraw (DC-24)', () => {
  it('keeps what the user typed in an input without a value prop', async () => {
    const { input, redraw } = host(p => (
      <div>
        <input type="text" />
        <span>{String(p.n || 0)}</span>
      </div>
    ));
    input().value = 'typed';
    await redraw({ n: 1 });
    expect(input().value).toBe('typed');
  });

  it('keeps a checkbox without a value prop at "on"', async () => {
    const { input, redraw } = host(p => (
      <div>
        <input type="checkbox" name="agree" />
        <span>{String(p.n || 0)}</span>
      </div>
    ));
    expect(input().value).toBe('on');
    await redraw({ n: 1 });
    expect(input().value).toBe('on');
  });

  it('never assigns the value of a file input without a value prop', async () => {
    const { input, redraw } = host(p => (
      <div>
        <input type="file" />
        <span>{String(p.n || 0)}</span>
      </div>
    ));
    // A real selection cannot be made here; count writes instead.
    const writes: unknown[] = [];
    Object.defineProperty(input(), 'value', {
      configurable: true,
      get: () => '',
      set: v => writes.push(v),
    });
    await redraw({ n: 1 });
    expect(writes).toEqual([]);
  });

  it('shows value={0} as "0"', async () => {
    const { input, redraw } = host(p => <input value={p.v as number} />);
    await redraw({ v: 0 });
    expect(input().value).toBe('0');
  });

  it('still puts a controlled input back to its value on every redraw', async () => {
    const { input, redraw } = host(() => <input value="state" />);
    input().value = 'typed';
    await redraw();
    expect(input().value).toBe('state');
  });

  it('shows null and undefined as empty, not as text', async () => {
    const { input, redraw } = host(p => <input value={p.v as string} />);
    await redraw({ v: 'a' });
    await redraw({ v: null });
    expect(input().value).toBe('');
    await redraw({ v: 'b' });
    await redraw({ v: undefined });
    expect(input().value).toBe('');
  });

  it('empties an input once when its value prop is removed', async () => {
    const { input, redraw } = host(p =>
      p.controlled ? <input value="state" /> : <input />
    );
    await redraw({ controlled: true });
    expect(input().value).toBe('state');
    await redraw({ controlled: false });
    expect(input().value).toBe('');
    input().value = 'typed';
    await redraw({ controlled: false, n: 1 });
    expect(input().value).toBe('typed');
  });
});
