import { describe, it, expect, vi, afterEach } from 'vitest';
import { h, mount, Fragment, nextTick } from 'lithent';
import type { TagFunction, WDom } from 'lithent';
import { renderToString } from '../renderToString';
import { hydration } from '../hydration';

/**
 * Hydration when the server HTML is what the component renders: the server
 * nodes are reused as they are, and events and updates work on them. Markup
 * that differs from the component is in hydrationMismatch.test.tsx.
 */

/** A host holding `html` as the server sent it. */
function serverHtml(html: string) {
  const host = document.createElement('div');
  host.innerHTML = html;
  document.body.replaceChildren(host);
  return host;
}

/** A host holding the markup `renderToString` gives for `Comp`. */
function serverRender(Comp: TagFunction) {
  return serverHtml(renderToString(h(Comp, {})));
}

function hydrate(Comp: TagFunction, host: HTMLElement) {
  return hydration(h(Comp, {}), host);
}

/** Every element and text node under `root`, in document order. */
function nodesOf(root: Node) {
  const nodes: Node[] = [];
  const walker = document.createTreeWalker(
    root,
    NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT
  );
  while (walker.nextNode()) nodes.push(walker.currentNode);
  return nodes;
}

/** The element and text nodes under `root` are the very nodes in `before`. */
function expectSameNodes(root: Node, before: Node[]) {
  const after = nodesOf(root);
  expect(after).toHaveLength(before.length);
  after.forEach((node, index) => expect(node).toBe(before[index]));
}

function spyWarn() {
  return vi.spyOn(console, 'warn').mockImplementation(() => {});
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('hydration — reusing the server DOM', () => {
  it('keeps every server node and adds or removes none', () => {
    const warn = spyWarn();
    const Badge = mount<{ label: string }>((_renew, props) => () => (
      <span class="badge">{props.label}</span>
    ));
    const Card = mount(() => () => (
      <article id="card">
        <h2>Title</h2>
        <p>
          <Badge label="new" />
          <a href="/more">more</a>
        </p>
        <input value="kept" />
      </article>
    ));
    const host = serverRender(Card);
    const before = nodesOf(host);
    const observer = new MutationObserver(() => {});
    observer.observe(host, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    hydrate(Card, host);

    expect(observer.takeRecords()).toEqual([]);
    observer.disconnect();
    expectSameNodes(host, before);
    expect(host.innerHTML).toBe(
      '<article id="card"><h2>Title</h2><p><span class="badge">new</span><a href="/more">more</a></p><input value="kept"></article>'
    );
    expect(warn).not.toHaveBeenCalled();
  });

  it('gives each node of the tree the server node it stands for', () => {
    // h gives a WDom for a tag name; its type also allows a component's.
    const heading = h('h1', {}, 'heading') as WDom;
    const first = h('li', {}, 'one') as WDom;
    const second = h('li', {}, 'two') as WDom;
    const list = h('ul', {}, first, second) as WDom;
    const tree = h('section', {}, heading, list) as WDom;
    const host = serverHtml(renderToString(tree));
    const [one, two] = Array.from(host.querySelectorAll('li'));

    hydration(tree, host);

    expect(tree.el).toBe(host.querySelector('section'));
    expect(heading.el).toBe(host.querySelector('h1'));
    expect((heading.children as WDom[])[0].el).toBe(
      host.querySelector('h1')!.firstChild
    );
    expect(list.el).toBe(host.querySelector('ul'));
    expect(first.el).toBe(one);
    expect(second.el).toBe(two);
  });
});

describe('hydration — events and updates', () => {
  const Counter = mount(renew => {
    let count = 0;
    const inc = () => {
      count += 1;
      renew();
    };

    return () => (
      <div>
        <p>static</p>
        <button onClick={inc}>{count}</button>
      </div>
    );
  });

  it('runs an event handler and updates the server DOM after renew()', async () => {
    const warn = spyWarn();
    const host = serverRender(Counter);
    expect(host.innerHTML).toBe('<div><p>static</p><button>0</button></div>');
    const paragraph = host.querySelector('p');
    const button = host.querySelector('button')!;
    const text = button.firstChild;

    hydrate(Counter, host);
    button.click();
    await nextTick();

    expect(host.innerHTML).toBe('<div><p>static</p><button>1</button></div>');
    expect(host.querySelector('p')).toBe(paragraph);
    expect(host.querySelector('button')).toBe(button);
    expect(button.firstChild).toBe(text);

    button.click();
    await nextTick();
    expect(button.textContent).toBe('2');
    expect(warn).not.toHaveBeenCalled();
  });

  it('does not run a handler before hydration attaches it', async () => {
    const host = serverRender(Counter);
    const button = host.querySelector('button')!;

    button.click();
    await nextTick();
    expect(button.textContent).toBe('0');

    hydrate(Counter, host);
    button.click();
    await nextTick();
    expect(button.textContent).toBe('1');
  });

  it('updates attributes of server elements', async () => {
    const Toggle = mount(renew => {
      let open = false;
      return () => (
        <button
          class={open ? 'on' : 'off'}
          aria-pressed={String(open)}
          onClick={() => {
            open = !open;
            renew();
          }}
        >
          toggle
        </button>
      );
    });
    const host = serverRender(Toggle);
    const button = host.querySelector('button')!;
    expect(button.className).toBe('off');

    hydrate(Toggle, host);
    button.click();
    await nextTick();

    expect(host.querySelector('button')).toBe(button);
    expect(button.className).toBe('on');
    expect(button.getAttribute('aria-pressed')).toBe('true');
  });
});

describe('hydration — adjacent texts', () => {
  it('updates "Clicked {count}", which the server sends as one text node', async () => {
    const warn = spyWarn();
    const Clicker = mount(renew => {
      let count = 0;
      return () => (
        <button
          onClick={() => {
            count += 1;
            renew();
          }}
        >
          Clicked {count}
        </button>
      );
    });
    const host = serverRender(Clicker);
    const button = host.querySelector('button')!;
    expect(button.childNodes.length).toBe(1);
    const serverText = button.firstChild;
    expect(serverText!.textContent).toBe('Clicked 0');

    hydrate(Clicker, host);

    // Each text of the tree gets its own node, the first one the server's.
    expect(button.childNodes.length).toBe(2);
    expect(button.firstChild).toBe(serverText);
    expect(button.textContent).toBe('Clicked 0');

    button.click();
    await nextTick();
    expect(button.textContent).toBe('Clicked 1');

    button.click();
    await nextTick();
    expect(button.textContent).toBe('Clicked 2');
    expect(host.querySelector('button')).toBe(button);
    expect(button.firstChild).toBe(serverText);
    expect(warn).not.toHaveBeenCalled();
  });

  it('updates a text in the middle of a run that sits between elements', async () => {
    let update = () => {};
    let done = 1;
    const Progress = mount(renew => {
      update = renew;
      return () => (
        <p>
          <b>tasks</b>
          {done} of {3}
          <i>!</i>
        </p>
      );
    });
    const host = serverRender(Progress);
    expect(host.innerHTML).toBe('<p><b>tasks</b>1 of 3<i>!</i></p>');
    const bold = host.querySelector('b');
    const italic = host.querySelector('i');

    hydrate(Progress, host);
    done = 2;
    update();
    await nextTick();

    expect(host.innerHTML).toBe('<p><b>tasks</b>2 of 3<i>!</i></p>');
    expect(host.querySelector('b')).toBe(bold);
    expect(host.querySelector('i')).toBe(italic);
  });
});

describe('hydration — whitespace between elements in the server HTML', () => {
  it('leaves whitespace texts alone and pairs the elements around them', async () => {
    const warn = spyWarn();
    const Menu = mount(renew => {
      let picked = 'none';
      const pick = (item: string) => () => {
        picked = item;
        renew();
      };
      return () => (
        <nav>
          <p>{picked}</p>
          <ul>
            <li onClick={pick('a')}>a</li>
            <li onClick={pick('b')}>b</li>
          </ul>
        </nav>
      );
    });
    // The page template indents the markup, as a hand-written or formatted
    // server page does.
    const markup = renderToString(h(Menu, {}))
      .replace(/<(p|ul|li)>/g, '\n  <$1>')
      .replace(/<\/(ul|nav)>/g, '\n</$1>');
    expect(markup).toBe(
      '<nav>\n  <p>none</p>\n  <ul>\n  <li>a</li>\n  <li>b</li>\n</ul>\n</nav>'
    );
    const host = serverHtml(markup);
    const before = nodesOf(host);
    const spaces = before.filter(
      node => node.nodeType === Node.TEXT_NODE && !node.textContent!.trim()
    );
    expect(spaces.length).toBe(6);

    hydrate(Menu, host);
    const [, second] = Array.from(host.querySelectorAll('li'));
    second.click();
    await nextTick();

    expect(host.querySelector('p')!.textContent).toBe('b');
    expect(host.innerHTML).toBe(markup.replace('none', 'b'));
    expectSameNodes(host, before);
    expect(warn).not.toHaveBeenCalled();
  });
});

describe('hydration — Fragment roots and lists', () => {
  it.each([true, false])(
    'hydrates a Fragment root with a .map() list and adds an item (keyed = %s)',
    async keyed => {
      const warn = spyWarn();
      const Todo = mount(renew => {
        const items = ['one', 'two'];
        const add = () => {
          items.push('three');
          renew();
        };
        return () => (
          <Fragment>
            <h1>todo</h1>
            <ul>
              {items.map(item =>
                keyed ? <li key={item}>{item}</li> : <li>{item}</li>
              )}
            </ul>
            <button onClick={add}>add</button>
          </Fragment>
        );
      });
      const host = serverRender(Todo);
      expect(host.innerHTML).toBe(
        '<h1>todo</h1><ul><li>one</li><li>two</li></ul><button>add</button>'
      );
      const before = nodesOf(host);
      const [one, two] = Array.from(host.querySelectorAll('li'));

      hydrate(Todo, host);
      expectSameNodes(host, before);

      host.querySelector('button')!.click();
      await nextTick();

      expect(host.innerHTML).toBe(
        '<h1>todo</h1><ul><li>one</li><li>two</li><li>three</li></ul><button>add</button>'
      );
      // The core draws an unkeyed list whose length changed again, after
      // hydration as after render, so only a keyed list keeps its items.
      if (keyed) {
        const items = host.querySelectorAll('li');
        expect(items[0]).toBe(one);
        expect(items[1]).toBe(two);
      }
      expect(warn).not.toHaveBeenCalled();
    }
  );

  it('hydrates a root that is only a list and adds an item to it', async () => {
    let update = () => {};
    const items = ['a', 'b'];
    const clicked: string[] = [];
    const Row = mount<{ label: string }>((_renew, props) => () => (
      <p onClick={() => clicked.push(props.label)}>{props.label}</p>
    ));
    const Rows = mount(renew => {
      update = renew;
      return () => (
        <Fragment>
          {items.map(item => (
            <Row key={item} label={item} />
          ))}
        </Fragment>
      );
    });
    const host = serverRender(Rows);
    expect(host.innerHTML).toBe('<p>a</p><p>b</p>');
    const [a, b] = Array.from(host.querySelectorAll('p'));

    hydrate(Rows, host);
    b.click();
    expect(clicked).toEqual(['b']);

    items.push('c');
    update();
    await nextTick();

    expect(host.innerHTML).toBe('<p>a</p><p>b</p><p>c</p>');
    const rows = host.querySelectorAll('p');
    expect(rows[0]).toBe(a);
    expect(rows[1]).toBe(b);
    rows[2].click();
    a.click();
    expect(clicked).toEqual(['b', 'c', 'a']);
  });

  it('hydrates nested Fragments inside an element', async () => {
    let update = () => {};
    let tail = 'x';
    const Nested = mount(renew => {
      update = renew;
      return () => (
        <div>
          <Fragment>
            <span>1</span>
            <Fragment>
              <span>2</span>
              <span>{tail}</span>
            </Fragment>
          </Fragment>
          <span>end</span>
        </div>
      );
    });
    const host = serverRender(Nested);
    expect(host.innerHTML).toBe(
      '<div><span>1</span><span>2</span><span>x</span><span>end</span></div>'
    );
    const before = nodesOf(host);

    hydrate(Nested, host);
    expectSameNodes(host, before);

    tail = 'y';
    update();
    await nextTick();

    expect(host.innerHTML).toBe(
      '<div><span>1</span><span>2</span><span>y</span><span>end</span></div>'
    );
    expectSameNodes(host, before);
  });
});

describe('hydration — a root that renders <html>', () => {
  it('hydrates document.documentElement, as in the README', async () => {
    const warn = spyWarn();
    const App = mount<{ title: string }>((renew, props) => {
      let count = 0;

      return () => (
        <html lang="en">
          <head>
            <title>{props.title}</title>
          </head>
          <body>
            <button
              onClick={() => {
                count += 1;
                renew();
              }}
            >
              Clicked {count}
            </button>
          </body>
        </html>
      );
    });
    const page = `<!doctype html>${renderToString(<App title="Hello" />)}`;
    expect(page).toBe(
      '<!doctype html><html lang="en"><head><title>Hello</title></head><body><button>Clicked 0</button></body></html>'
    );

    // Load the page as the browser would have parsed it.
    const parsed = new DOMParser().parseFromString(page, 'text/html');
    document.replaceChild(
      document.importNode(parsed.documentElement, true),
      document.documentElement
    );
    const root = document.documentElement;
    const { head, body } = document;
    const button = document.querySelector('button')!;

    hydration(<App title="Hello" />, document.documentElement);

    expect(document.documentElement).toBe(root);
    expect(document.head).toBe(head);
    expect(document.body).toBe(body);
    expect(document.title).toBe('Hello');
    expect(root.getAttribute('lang')).toBe('en');

    button.click();
    await nextTick();

    expect(document.querySelector('button')).toBe(button);
    expect(button.textContent).toBe('Clicked 1');
    expect(document.querySelectorAll('html, head, body, button')).toHaveLength(
      4
    );
    expect(warn).not.toHaveBeenCalled();
  });
});
