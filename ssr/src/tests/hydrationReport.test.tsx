import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { h, mount } from 'lithent';
import type { WDom } from 'lithent';
import { renderToString } from '../renderToString';
import { hydration } from '../hydration';

/** docs/ax-dx DC-3: what hydration says in development. */

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'development');
  warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

type Draw = (browser: boolean) => WDom;

/** Hydrates in a page that `change` can touch before. Gives the lines said. */
const hydrate = (
  draw: Draw,
  change: (host: HTMLElement) => void = () => {}
) => {
  const Comp = mount<{ browser: boolean }>(
    (_renew, { browser }) =>
      () =>
        draw(browser)
  );
  const host = document.createElement('div');
  host.innerHTML = renderToString(h(Comp, { browser: false }));
  document.body.replaceChildren(host);
  change(host);
  hydration(h(Comp, { browser: true }), host);
  expect(warn.mock.calls.length).toBeLessThan(2);
  const [text] = (warn.mock.calls[0] || ['']) as [string];
  if (text) {
    expect(text).toMatch(
      /^\[lithent\/ssr\] Hydration mismatch: the page and what the components drew in the browser differ\.\n/
    );
    expect(text).toMatch(/\nDraw the same from the same props .*mountCallback/);
  }
  return {
    host,
    lines: text
      .split('\n')
      .filter(line => line.startsWith('- '))
      .map(line => line.slice(2)),
  };
};

describe('a page that differs', () => {
  it('says where a text differs', () => {
    const { host, lines } = hydrate(browser => (
      <main>
        <section id="clock">
          <p class="time now">at {browser ? '5:03' : '5:02'}</p>
        </section>
      </main>
    ));
    expect(lines).toEqual([
      'main > section#clock > p.time: the page had the text "at 5:02", the component drew "at 5:03".',
    ]);
    expect(host.textContent).toBe('at 5:03');
  });

  it('says which attributes differ, are missing or should not be there', () => {
    const { lines } = hydrate(browser => (
      <main>
        <button
          class="save"
          title={browser ? 'b' : 'a'}
          disabled={!browser}
          data-on={browser ? 1 : undefined}
          style={{ color: browser ? 'red' : 'blue' }}
        >
          save
        </button>
      </main>
    ));
    const at = 'main > button.save: the page had';
    expect(lines).toEqual([
      `${at} title="a", the component drew title="b".`,
      `${at} no data-on, the component drew data-on="1".`,
      `${at} style="color: blue;", the component drew style="color: red;".`,
      `${at} disabled="disabled", the component drew none.`,
    ]);
  });

  it('says what is left over', () => {
    const { lines } = hydrate(browser => (
      <ul>
        <li>one</li>
        {browser ? null : <li class="extra">two</li>}
        {browser ? null : 'three'}
      </ul>
    ));
    expect(lines).toEqual([
      'ul: the page had <li.extra> "two", the component drew nothing for it.',
      'ul: the page had the text "three", the component drew nothing for it.',
    ]);
  });

  it('shortens long lists and long texts', () => {
    const { lines } = hydrate(browser => (
      <ul>
        {Array.from({ length: 14 }, (_, i) => (
          <li>{(browser ? 'b' : 'a').repeat(i ? 3 : 200)}</li>
        ))}
      </ul>
    ));
    expect(lines).toHaveLength(11);
    expect(lines[0].length).toBeLessThan(260);
    expect(lines[10]).toBe('… and 4 more');
  });
});

describe('no false alarm', () => {
  it('for a page that is the same', () => {
    const { lines } = hydrate(() => (
      <main>
        <h1 className="a  b" style={{ marginTop: '1px' }}>
          a &amp; "b" {'<c>'} {0} {''}
        </h1>
        <label htmlFor="x" onClick={() => {}} ref={{ value: undefined }}>
          l
        </label>
        <input id="x" value="v" checked disabled={false} title={undefined} />
        <textarea value={'\nsome\r\ntext'} />
        <select value="2">
          <option value={1} selected>
            one
          </option>
          <option value={2}>two</option>
        </select>
        <pre>{'\n x\r\n y'}</pre>
        <p>{'a\r\nb'}</p>
        <a href="/?a=1&b=2" title={'two\r\nlines'}>
          link
        </a>
        <div innerHTML="<b>raw</b>" />
        <svg viewBox="0 0 1 1">
          <path strokeWidth="2" stroke-width="1" d="M0 0" />
        </svg>
        <table>
          <tr>
            <td>1</td>
          </tr>
        </table>
        <style>{'a > b { color: red }'}</style>
        <script>{'1 > 0'}</script>
      </main>
    ));
    expect(lines).toEqual([]);
    expect(warn).not.toHaveBeenCalled();
  });

  it('for what a script, a visitor or the browser changes as a rule', () => {
    const { lines } = hydrate(
      browser => (
        <main title={(browser ? () => 1 : () => 2) as never}>
          <details open={false}>
            <summary>s</summary>
          </details>
          <my-box size="1">
            <i>in</i>
          </my-box>
          <button nonce="n">b</button>
          <button is="my-button" title="1">
            c
          </button>
          <input value="v" onInput={undefined} key={undefined} />
        </main>
      ),
      host => {
        host.querySelector('details')!.setAttribute('open', '');
        const box = host.querySelector('my-box')!;
        box.setAttribute('size', '2');
        box.append(document.createElement('b'));
        host.querySelector('button')!.setAttribute('nonce', '');
        host.querySelector('[is]')!.setAttribute('title', '2');
        host.querySelector('input')!.value = 'typed';
        host.append(document.createElement('aside'));
        host.firstElementChild!.append(
          document.createElement('script'),
          '\n  '
        );
        host.firstElementChild!.setAttribute('data-added', '1');
      }
    );
    expect(lines).toEqual([]);
  });

  it('for a theme on <html> and nodes added to <head> and <body>', () => {
    const Page = mount(() => () => (
      <html lang="en" class="light">
        <head>
          <title>t</title>
        </head>
        <body class="light">
          <p>page</p>
        </body>
      </html>
    ));
    const before = document.documentElement;
    const page = new DOMParser().parseFromString(
      renderToString(h(Page, {})),
      'text/html'
    ).documentElement;
    before.replaceWith(page);
    page.className = 'dark';
    page.querySelector('head')!.append(document.createElement('meta'));
    page.querySelector('body')!.append(document.createElement('div'));
    page.append(document.createElement('div'));
    hydration(h(Page, {}), document.documentElement);
    expect(warn).not.toHaveBeenCalled();
    page.replaceWith(before);
  });

  it('outside development', () => {
    for (const env of ['production', 'test']) {
      vi.stubEnv('NODE_ENV', env);
      hydrate(browser => <p title={`${browser}`}>{`${browser}`}</p>);
    }
    expect(warn).not.toHaveBeenCalled();
  });
});

it('starts anew for every hydration', () => {
  const draw: Draw = browser => <p>{browser ? 'b' : 'a'}</p>;
  expect(hydrate(draw).lines).toHaveLength(1);
  warn.mockClear();
  expect(hydrate(draw).lines).toHaveLength(1);
});
