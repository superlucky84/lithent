import { afterEach, describe, expect, it, vi } from 'vitest';
import { h, nextTick, render as mountDom } from 'lithent';
import { pipe } from 'fp-pack';
import {
  component,
  render,
  withActions,
  withDerived,
  withState,
} from '../index';
import {
  withDebounce,
  withKeyboardShortcut,
  withPagination,
} from '../behaviors';

afterEach(() => {
  vi.useRealTimers();
});

describe('@lithent/fp/behaviors', () => {
  it('composes withPagination horizontally with clamping and zero wrapper DOM nodes', async () => {
    const List = component(init =>
      pipe(
        init,
        withState('query', ''),
        withState('items', ['a1', 'a2', 'a3', 'b1', 'b2']),
        withDerived('filtered', c =>
          c.items.v.filter(item => item.includes(c.query.v))
        ),
        withPagination({
          items: c => c.filtered.v,
          pageSize: 2,
        }),
        withActions(c => ({
          setQuery: (q: string) => {
            c.query.v = q;
          },
        })),
        render(c => (
          <section class="root">
            <span class="meta">
              {c.pagination.page.v}/{c.pagination.totalPages.v}
            </span>
            <span class="items">{c.pagination.pageItems.v.join(',')}</span>
            <span class="flags">
              {String(c.pagination.hasPrev.v)}:{String(c.pagination.hasNext.v)}
            </span>
            <button class="prev" onClick={c.pagination.prev}>
              prev
            </button>
            <button class="next" onClick={c.pagination.next}>
              next
            </button>
            <button class="goto3" onClick={() => c.pagination.goTo(3)}>
              3
            </button>
            <button class="filterB" onClick={() => c.actions.setQuery('b')}>
              b
            </button>
            <button class="size5" onClick={() => c.pagination.setPageSize(5)}>
              size5
            </button>
            <button class="reset" onClick={c.pagination.reset}>
              reset
            </button>
          </section>
        ))
      )
    );

    const host = document.createElement('div');
    const destroy = mountDom(<List />, host);

    // Zero HOC wrapper nodes: host's direct child is <section class="root">
    expect(host.children).toHaveLength(1);
    expect(host.firstElementChild?.tagName).toBe('SECTION');
    expect(host.querySelector('.meta')?.textContent).toBe('1/3');
    expect(host.querySelector('.items')?.textContent).toBe('a1,a2');
    expect(host.querySelector('.flags')?.textContent).toBe('false:true');

    // Navigate to page 3
    (host.querySelector('.goto3') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.meta')?.textContent).toBe('3/3');
    expect(host.querySelector('.items')?.textContent).toBe('b2');
    expect(host.querySelector('.flags')?.textContent).toBe('true:false');

    // Filtering shrinks totalPages from 3 -> 1: page automatically clamps to 1
    (host.querySelector('.filterB') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.meta')?.textContent).toBe('1/1');
    expect(host.querySelector('.items')?.textContent).toBe('b1,b2');
    expect(host.querySelector('.flags')?.textContent).toBe('false:false');

    destroy();
  });

  it('supports multiple withPagination instances via custom keys', async () => {
    const DualList = component(init =>
      pipe(
        init,
        withState('left', ['l1', 'l2', 'l3']),
        withState('right', ['r1', 'r2', 'r3']),
        withPagination('leftPage', { items: c => c.left.v, pageSize: 1 }),
        withPagination('rightPage', { items: c => c.right.v, pageSize: 2 }),
        render(c => (
          <div>
            <span class="left">{c.leftPage.pageItems.v.join(',')}</span>
            <span class="right">{c.rightPage.pageItems.v.join(',')}</span>
            <button class="nextLeft" onClick={c.leftPage.next}>
              nextLeft
            </button>
          </div>
        ))
      )
    );

    const host = document.createElement('div');
    const destroy = mountDom(<DualList />, host);

    expect(host.querySelector('.left')?.textContent).toBe('l1');
    expect(host.querySelector('.right')?.textContent).toBe('r1,r2');

    (host.querySelector('.nextLeft') as HTMLButtonElement).click();
    await nextTick();
    expect(host.querySelector('.left')?.textContent).toBe('l2');
    expect(host.querySelector('.right')?.textContent).toBe('r1,r2');

    destroy();
  });

  it('debounces rapid state updates and cancels pending timer on unmount', async () => {
    vi.useFakeTimers();
    let setQuery: ((q: string) => void) | null = null;

    const SearchBox = component(init =>
      pipe(
        init,
        withState('query', 'init'),
        withDebounce('debounced', c => c.query.v, 200),
        withActions(c => {
          setQuery = (q: string) => {
            c.query.v = q;
          };
          return {};
        }),
        render(c => (
          <div>
            <span class="raw">{c.query.v}</span>
            <span class="debounced">{c.debounced.v}</span>
          </div>
        ))
      )
    );

    const host = document.createElement('div');
    const destroy = mountDom(<SearchBox />, host);

    expect(host.querySelector('.raw')?.textContent).toBe('init');
    expect(host.querySelector('.debounced')?.textContent).toBe('init');

    setQuery!('a');
    await nextTick();
    vi.advanceTimersByTime(100);
    expect(host.querySelector('.debounced')?.textContent).toBe('init');

    setQuery!('ab');
    await nextTick();
    vi.advanceTimersByTime(100);
    expect(host.querySelector('.debounced')?.textContent).toBe('init');

    vi.advanceTimersByTime(100);
    await nextTick();
    expect(host.querySelector('.debounced')?.textContent).toBe('ab');

    // Trigger another change and unmount before delay elapses
    setQuery!('abc');
    await nextTick();
    destroy();
    expect(() => vi.advanceTimersByTime(300)).not.toThrow();
  });

  it('handles keyboard shortcuts with modifiers, input guard, enabled flag, and cleanup', async () => {
    const hits: string[] = [];

    const Palette = component(init =>
      pipe(
        init,
        withState('open', false),
        withState('enabled', true),
        withActions(c => ({
          toggle: () => {
            c.open.v = !c.open.v;
          },
          close: () => {
            c.open.v = false;
          },
          disable: () => {
            c.enabled.v = false;
          },
        })),
        withKeyboardShortcut(
          'mod+k',
          c => {
            hits.push('mod+k');
            c.actions.toggle();
          },
          { preventDefault: true, enabled: c => c.enabled.v }
        ),
        withKeyboardShortcut('Escape', c => {
          hits.push('escape');
          c.actions.close();
        }),
        withKeyboardShortcut('j', () => {
          hits.push('j');
        }),
        render(c => (
          <div>
            <span class="open">{String(c.open.v)}</span>
            <input class="field" />
            <button class="disable" onClick={c.actions.disable}>
              disable
            </button>
          </div>
        ))
      )
    );

    const host = document.createElement('div');
    document.body.appendChild(host);
    const destroy = mountDom(<Palette />, host);

    // Ctrl+K triggers mod+k and prevents default
    const ctrlK = new KeyboardEvent('keydown', {
      key: 'k',
      ctrlKey: true,
      cancelable: true,
    });
    window.dispatchEvent(ctrlK);
    await nextTick();
    expect(ctrlK.defaultPrevented).toBe(true);
    expect(host.querySelector('.open')?.textContent).toBe('true');

    // Bare key 'j' on input is ignored by default
    const input = host.querySelector('.field') as HTMLInputElement;
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'j', bubbles: true })
    );
    expect(hits).toEqual(['mod+k']);

    // Bare key 'j' on window fires
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }));
    expect(hits).toEqual(['mod+k', 'j']);

    // Escape still fires even when originating from an input
    input.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })
    );
    await nextTick();
    expect(host.querySelector('.open')?.textContent).toBe('false');
    expect(hits).toEqual(['mod+k', 'j', 'escape']);

    // Disabled shortcut does not fire
    (host.querySelector('.disable') as HTMLButtonElement).click();
    await nextTick();
    window.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'k', metaKey: true })
    );
    await nextTick();
    expect(host.querySelector('.open')?.textContent).toBe('false');
    expect(hits).toEqual(['mod+k', 'j', 'escape']);

    // Unmount removes all listeners
    destroy();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'j' }));
    expect(hits).toEqual(['mod+k', 'j', 'escape']);
    host.remove();
  });
});
