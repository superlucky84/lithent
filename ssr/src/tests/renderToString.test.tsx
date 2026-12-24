import { describe, it, expect } from 'vitest';
import { h, mount, Fragment, nextTick } from 'lithent';
import { hydration } from '../hydration';
import { renderToString } from '../renderToString';

// ── helpers ──

/** Render a no-arg component to string */
function render(Comp: ReturnType<typeof mount>): string {
  return renderToString(h(Comp, {}));
}

it('self-closes a void element with an empty child slot', () => {
  expect(renderToString(h('br', {}, null))).toBe('<br />');
});

// ── Text node HTML escaping ──

describe('renderToString — text node HTML escaping', () => {
  it('escapes < and > in text node content', () => {
    const Comp = mount(_r => () => (
      <p>{'Page shell with <h-state> anchors'}</p>
    ));
    expect(render(Comp)).toBe('<p>Page shell with &lt;h-state&gt; anchors</p>');
  });

  it('escapes & in text node content', () => {
    const Comp = mount(_r => () => <p>{'foo & bar'}</p>);
    expect(render(Comp)).toBe('<p>foo &amp; bar</p>');
  });

  it('escapes multiple occurrences', () => {
    const Comp = mount(_r => () => <p>{'<b>bold</b> & <i>italic</i>'}</p>);
    expect(render(Comp)).toBe(
      '<p>&lt;b&gt;bold&lt;/b&gt; &amp; &lt;i&gt;italic&lt;/i&gt;</p>'
    );
  });

  it('does not escape plain text', () => {
    const Comp = mount(_r => () => <p>{'hello world'}</p>);
    expect(render(Comp)).toBe('<p>hello world</p>');
  });

  it('does not escape innerHTML prop (raw HTML passthrough)', () => {
    const Comp = mount(_r => () => (
      <section innerHTML="<article>raw content</article>" />
    ));
    expect(render(Comp)).toBe(
      '<section><article>raw content</article></section>'
    );
  });

  it('escapes text nodes inside nested elements', () => {
    const Comp = mount(_r => () => (
      <div>
        <span>{'<script>alert(1)</script>'}</span>
      </div>
    ));
    expect(render(Comp)).toBe(
      '<div><span>&lt;script&gt;alert(1)&lt;/script&gt;</span></div>'
    );
  });

  it('escapes text nodes mixed with other children', () => {
    const Comp = mount(_r => () => (
      <p>
        {'prefix <tag> '}
        <strong>bold</strong>
        {' suffix'}
      </p>
    ));
    expect(render(Comp)).toBe(
      '<p>prefix &lt;tag&gt; <strong>bold</strong> suffix</p>'
    );
  });

  it('escapes text nodes inside Fragment', () => {
    const Comp = mount(_r => () => (
      <Fragment>
        <p>{'<h-state> anchor'}</p>
        <p>{'A & B'}</p>
      </Fragment>
    ));
    expect(render(Comp)).toBe('<p>&lt;h-state&gt; anchor</p><p>A &amp; B</p>');
  });
});

// ── Attribute value escaping ──

describe('renderToString — attribute escaping', () => {
  it('escapes " in an attribute value so it cannot close the attribute', () => {
    const value = '"><script>alert(1)</script>';
    const Comp = mount(_r => () => <input value={value} />);
    expect(render(Comp)).toBe(
      '<input value="&quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;" />'
    );
  });

  it('escapes & in an attribute value', () => {
    const Comp = mount(_r => () => <a href="/search?a=1&b=2">go</a>);
    expect(render(Comp)).toBe('<a href="/search?a=1&amp;b=2">go</a>');
  });

  it('escapes " in a style value', () => {
    const Comp = mount(_r => () => (
      <div style={{ fontFamily: '"Fira Code", monospace' }} />
    ));
    expect(render(Comp)).toBe(
      '<div style="font-family: &quot;Fira Code&quot;, monospace;"></div>'
    );
  });

  it('does not change a plain attribute value', () => {
    const Comp = mount(_r => () => <div class="a b" data-id={3} />);
    expect(render(Comp)).toBe('<div class="a b" data-id="3"></div>');
  });

  it('leaves out a prop that is undefined, as the client does', () => {
    const Comp = mount(_r => () => (
      <a aria-current={undefined} title="x">
        y
      </a>
    ));
    expect(render(Comp)).toBe('<a title="x">y</a>');
  });

  it('leaves out a style property that is undefined', () => {
    const style = { color: undefined, borderTop: '1px solid' };
    const Comp = mount(_r => () => h('p', { style }));
    expect(render(Comp)).toBe('<p style="border-top: 1px solid;"></p>');
  });

  it('writes className and htmlFor as class and for', () => {
    const Comp = mount(_r => () => (
      <label class="base" className="a" htmlFor="b">
        c
      </label>
    ));
    expect(render(Comp)).toBe('<label class="a" for="b">c</label>');
  });

  it('drops a prop whose name could not be an attribute name', () => {
    const props = { 'x onmouseover="alert(1)"': 'y', id: 'ok' };
    const Comp = mount(_r => () => <div {...props} />);
    expect(render(Comp)).toBe('<div id="ok"></div>');
  });

  it('round-trips through the HTML parser', () => {
    const value = `a"b'c<d>e&f`;
    const Comp = mount(_r => () => <div title={value} />);
    const wrap = document.createElement('div');
    wrap.innerHTML = render(Comp);
    expect(wrap.children.length).toBe(1);
    expect(wrap.firstElementChild!.getAttribute('title')).toBe(value);
  });
});

describe('browser parsing and hydration', () => {
  it.each([true, false])(
    'updates existing rows and buttons (explicit tbody = %s)',
    async explicit => {
      let rows = [1, 2];
      let update = () => {};
      let clicks = 0;
      const Table = mount(renew => {
        update = renew;
        return () => {
          const children = rows.map(id =>
            h(
              'tr',
              { key: id },
              h('td', {}, h('button', { onClick: () => clicks++ }, id))
            )
          );
          return h('table', {}, explicit ? h('tbody', {}, children) : children);
        };
      });
      const host = document.createElement('div');
      host.innerHTML = render(Table);
      const section = host.querySelector('tbody');
      expect(section).toBeTruthy();
      const [one, two] = host.querySelectorAll('tr');
      const button = two.querySelector('button')!;
      hydration(h(Table, {}), host);
      expect(host.querySelector('tbody')).toBe(explicit ? section : null);
      rows = [2, 3];
      update();
      await nextTick();
      expect(host.querySelector('tr')).toBe(two);
      expect(host.contains(one)).toBe(false);
      expect(two.querySelector('button')).toBe(button);
      button.click();
      expect(clicks).toBe(1);
      expect(host.textContent).toBe('23');
    }
  );

  it('keeps form values and the first newline through HTML parsing and hydration', () => {
    const value = '\n<&';
    const make = () =>
      h(
        'div',
        {},
        h('textarea', { value }),
        h('textarea', {}, '\ntext'),
        h('pre', {}, '\n', 'formatted'),
        h(
          'select',
          { value: 'b c' },
          h('option', { selected: true }, 'a'),
          h(
            'optgroup',
            { label: 'group' },
            h('option', {}, ' b  c '),
            h('option', { value: 'b c' }, 'last')
          )
        )
      );
    const host = document.createElement('div');
    const read = () => [
      ...Array.from(host.querySelectorAll('textarea'), el => el.value),
      host.querySelector('pre')?.textContent,
      host.querySelector('select')?.selectedIndex,
    ];
    host.innerHTML = renderToString(make());
    expect(read()).toEqual([value, '\ntext', '\nformatted', 1]);
    hydration(make(), host);
    expect(read()).toEqual([value, '\ntext', '\nformatted', 1]);
  });

  it('reuses mixed-case SVG elements and attaches events across foreignObject', () => {
    let clicks = 0;
    const make = () =>
      h(
        'svg',
        {},
        h('linearGradient', { id: 'gradient' }),
        h(
          'foreignObject',
          {},
          h('button', { onClick: () => clicks++ }, 'click')
        )
      );
    const host = document.createElement('div');
    host.innerHTML = renderToString(make());
    const gradient = host.querySelector('linearGradient');
    const button = host.querySelector('button')!;
    const tree = make();
    hydration(tree, host);
    expect(tree.children?.[0].el).toBe(gradient);
    expect(button).toBeInstanceOf(HTMLButtonElement);
    button.click();
    expect(clicks).toBe(1);
  });
});

describe('restoring SSR child nodes and values', () => {
  it.each(['only', 'first', 'last'])(
    'restores an empty %s text node for later updates',
    async position => {
      let value = '';
      let update = () => {};
      const Widget = mount(renew => {
        update = renew;
        return () => {
          const children =
            position === 'only'
              ? [value]
              : position === 'first'
                ? [value, h('b', {}, '!')]
                : [h('b', {}, '!'), value];
          return h('p', {}, ...children);
        };
      });
      const host = document.createElement('div');
      host.innerHTML = render(Widget);
      const sibling = host.querySelector('b');
      hydration(h(Widget, {}), host);
      const parent = host.firstElementChild!;
      const text = position === 'last' ? parent.lastChild : parent.firstChild;
      expect(text?.nodeType).toBe(Node.TEXT_NODE);
      for (const next of ['ready', '', 'again']) {
        value = next;
        update();
        await nextTick();
        expect(text?.textContent).toBe(next);
        expect(parent.contains(text)).toBe(true);
        expect(host.querySelector('b')).toBe(sibling);
      }
    }
  );

  it.each([true, false])(
    'preserves columns and the following button (explicit group %s)',
    explicit => {
      let clicks = 0;
      const make = () =>
        h(
          'table',
          {},
          explicit
            ? h('colgroup', {}, h('col', {}), h('col', {}))
            : [h('col', {}), h('col', {})],
          h(
            'tbody',
            {},
            h(
              'tr',
              {},
              h('td', {}, h('button', { onClick: () => clicks++ }, 'ok'))
            )
          )
        );
      const host = document.createElement('div');
      host.innerHTML = renderToString(make());
      const columns = [...host.querySelectorAll('col')];
      const group = host.querySelector('colgroup');
      const button = host.querySelector('button')!;
      hydration(make(), host);
      expect(host.querySelector('colgroup')).toBe(explicit ? group : null);
      columns.forEach((column, index) =>
        expect(host.querySelectorAll('col')[index]).toBe(column)
      );
      expect(host.querySelector('button')).toBe(button);
      button.click();
      expect(clicks).toBe(1);
    }
  );

  it.each([
    ['B', 'B'],
    ['  B &amp;  C  ', 'B & C'],
    ['<b>B</b><!-- omit --> C', 'B C'],
  ])('matches option innerHTML %s on the first paint', (innerHTML, value) => {
    const host = document.createElement('div');
    const make = () =>
      h(
        'select',
        { value },
        h('option', {}, 'A'),
        h('option', { innerHTML }),
        h('option', { value }, 'duplicate')
      );
    host.innerHTML = renderToString(make());
    const select = host.querySelector('select')!;
    expect(select.value).toBe(value);
    expect(select.selectedIndex).toBe(1);
    hydration(make(), host);
    expect(select.selectedIndex).toBe(1);
  });

  it.each(['\r', '\r\n', '\n', 'A\rB\nC'])('round-trips pre text %j', value => {
    const host = document.createElement('div');
    const make = () => h('pre', {}, value, h('b', {}, value));
    host.innerHTML = renderToString(make());
    expect(host.textContent).toBe(value + value);
    hydration(make(), host);
    expect(host.textContent).toBe(value + value);
  });
});
