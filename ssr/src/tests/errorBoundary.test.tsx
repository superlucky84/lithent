import { describe, expect, it, vi } from 'vitest';
import { h, mount, nextTick } from 'lithent';
import { ErrorBoundary } from 'lithent/helper';
import { renderToString } from '../renderToString';
import { hydration } from '../hydration';

const settle = async () => {
  for (let i = 0; i < 4; i++) {
    await nextTick();
    await new Promise(resolve => setTimeout(resolve, 0));
  }
};

describe('SSR & hydration with ErrorBoundary', () => {
  it('renderToString renders fallback HTML and calls onError once when a child throws', () => {
    const reported: string[] = [];
    const Bad = mount(() => () => {
      throw new Error('ssr-boom');
    });

    const html = renderToString(
      <ErrorBoundary
        fallback={err => <div class="err">{(err as Error).message}</div>}
        onError={err => reported.push((err as Error).message)}
      >
        <Bad />
      </ErrorBoundary>
    );

    expect(html).toBe('<div class="err">ssr-boom</div>');
    expect(reported).toEqual(['ssr-boom']);
  });

  it('renderToString throws uncaught errors when no ErrorBoundary wraps the failing component', () => {
    const Bad = mount(() => () => {
      throw new Error('ssr-unwrapped');
    });

    expect(() => renderToString(h(Bad, {}))).toThrow('ssr-unwrapped');
  });

  it('renderToString handles nested boundaries and bubbles inner fallback throw to outer', () => {
    const Bad = mount(() => () => {
      throw new Error('inner-ssr');
    });

    const html1 = renderToString(
      <ErrorBoundary fallback={err => <p>outer:{(err as Error).message}</p>}>
        <ErrorBoundary
          fallback={err => <em>inner:{(err as Error).message}</em>}
        >
          <Bad />
        </ErrorBoundary>
      </ErrorBoundary>
    );
    expect(html1).toBe('<em>inner:inner-ssr</em>');

    const html2 = renderToString(
      <ErrorBoundary fallback={err => <p>outer:{(err as Error).message}</p>}>
        <ErrorBoundary
          fallback={() => {
            throw new Error('inner-fb-ssr');
          }}
        >
          <Bad />
        </ErrorBoundary>
      </ErrorBoundary>
    );
    expect(html2).toBe('<p>outer:inner-fb-ssr</p>');
  });

  it('hydration reuses server fallback DOM without mismatch warnings and recovers on reset()', async () => {
    let fail = true;
    let triggerReset = () => {};

    const Flaky = mount(() => () => {
      if (fail) throw new Error('ssr-flaky');
      return <span class="ok">hydrated-live</span>;
    });

    const makeTree = () => (
      <div class="shell">
        <ErrorBoundary
          fallback={(err, reset) => {
            triggerReset = reset;
            return (
              <button type="button" onClick={reset}>
                retry:{(err as Error).message}
              </button>
            );
          }}
        >
          <Flaky />
        </ErrorBoundary>
      </div>
    );

    const serverHtml = renderToString(makeTree());
    expect(serverHtml).toBe(
      '<div class="shell"><button type="button">retry:ssr-flaky</button></div>'
    );

    const host = document.createElement('div');
    host.innerHTML = serverHtml;
    const serverShell = host.firstChild as HTMLElement;
    const serverButton = serverShell.firstChild as HTMLButtonElement;

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      hydration(makeTree(), host);
      expect(warnSpy).not.toHaveBeenCalled();
    } finally {
      warnSpy.mockRestore();
    }

    // Server DOM nodes were reused in place.
    expect(host.firstChild).toBe(serverShell);
    expect(serverShell.firstChild).toBe(serverButton);

    // Fix the error and click reset() to mount the live child.
    fail = false;
    serverButton.click();
    await settle();

    expect(host.innerHTML).toBe(
      '<div class="shell"><span class="ok">hydrated-live</span></div>'
    );
    expect(typeof triggerReset).toBe('function');
  });

  it('hydration throws uncaught errors before touching server DOM when no boundary wraps it', () => {
    const Bad = mount(() => () => {
      throw new Error('hydrate-unwrapped');
    });

    const host = document.createElement('div');
    host.innerHTML = '<p>server</p>';

    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
    try {
      expect(() => hydration(<Bad />, host)).toThrow('hydrate-unwrapped');
      expect(warnSpy).not.toHaveBeenCalled();
      expect(host.innerHTML).toBe('<p>server</p>');
    } finally {
      warnSpy.mockRestore();
    }
  });
});
