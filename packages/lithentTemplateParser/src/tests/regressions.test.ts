import { describe, expect, it } from 'vitest';
import { h, Fragment } from 'lithent';
import { renderToString } from '../../../../ssr/src/renderToString';
import { compile, type CompileOptions } from '../compiler';
import { transformDocument } from '../docPipe';

function evaluate(
  template: string,
  scope: Record<string, unknown> = {},
  options?: CompileOptions
) {
  const result = compile(template, options);
  expect(result.errors).toEqual([]);
  return new Function(
    'h',
    'Fragment',
    ...Object.keys(scope),
    `return (${result.code});`
  )(h, Fragment, ...Object.values(scope));
}

function render(
  template: string,
  scope: Record<string, unknown> = {},
  options?: CompileOptions
) {
  return renderToString(evaluate(template, scope, options));
}

describe('executable template regressions', () => {
  it('renders hyphenated and namespaced attributes', () => {
    expect(render('<div data-id="x" aria-label="hello" />')).toBe(
      '<div data-id="x" aria-label="hello"></div>'
    );
    expect(() => evaluate('<svg xml:lang="en" />')).not.toThrow();
  });

  it('preserves backslashes and line breaks in static properties', () => {
    expect(render(String.raw`<div title="C:\temp" />`)).toContain(
      String.raw`title="C:\temp"`
    );
    expect(render('<div title="hello\nworld" />')).toContain(
      'title="hello\nworld"'
    );
  });

  it('loops before evaluating conditions that use the loop variable', () => {
    expect(
      render(
        '<ul><li l-for={item in items} l-if={item.visible}>{item.label}</li></ul>',
        {
          items: [
            { visible: true, label: 'yes' },
            { visible: false, label: 'no' },
          ],
        }
      )
    ).toBe('<ul><li>yes</li></ul>');
  });

  it('preserves loops on each branch of a conditional chain', () => {
    const template =
      '<ul><li l-if={ok}>primary</li><li l-else l-for={other in fallback}>{other}</li></ul>';
    expect(
      render(template, { ok: true, items: ['a', 'b'], fallback: ['c'] })
    ).toBe('<ul><li>primary</li></ul>');
    expect(
      render(template, { ok: false, items: ['a', 'b'], fallback: ['c'] })
    ).toBe('<ul><li>c</li></ul>');
  });

  it('allows comments and whitespace between conditional branches', () => {
    const template =
      '<main><div l-if={ok}>yes</div>\n<!-- comment --><div l-else>no</div></main>';
    expect(render(template, { ok: true })).toBe('<main><div>yes</div></main>');
    expect(render(template, { ok: false })).toBe('<main><div>no</div></main>');
  });

  it('preserves meaningful spaces around interpolations and inline elements', () => {
    expect(render('<p>Hello {name}, welcome!</p>', { name: 'Ada' })).toBe(
      '<p>Hello Ada, welcome!</p>'
    );
    expect(render('<p><b>Hello</b> <i>world</i></p>')).toBe(
      '<p><b>Hello</b> <i>world</i></p>'
    );
    expect(
      render('<p> Hello</p>', {}, { transform: { optimize: false } })
    ).toBe('<p> Hello</p>');
  });

  it('preserves preformatted content and explicitly disabled whitespace trimming', () => {
    const host = document.createElement('div');
    host.innerHTML = render('<pre>\n  Hello {name}\n</pre>', { name: 'Ada' });
    expect(host.firstElementChild?.textContent).toBe('\n  Hello Ada\n');
    expect(
      render(
        '<p>  Hello  </p>',
        {},
        {
          transform: {
            optimizeOptions: { trimText: false, removeWhitespace: false },
          },
        }
      )
    ).toBe('<p>  Hello  </p>');
  });

  it('preserves comma-expression values in children and properties', () => {
    expect(render('<div>{a, b}</div>', { a: 'first', b: 'second' })).toBe(
      '<div>second</div>'
    );
    expect(render('<div title={a, b} />', { a: 'first', b: 'second' })).toBe(
      '<div title="second"></div>'
    );
  });

  it.each([
    ['1 /* } */ + 2', '3'],
    ['1 // }\n + 2', '3'],
    ['String(/}/.test(value))', 'true'],
    ['String(/[/{}]/.test(value))', 'true'],
    ['8 / 2 / 2', '2'],
    ['`hello ${`${value}`}`', 'hello }'],
  ])('handles JavaScript lexical contexts in %s', (expression, expected) => {
    expect(render(`<p>{${expression}}</p>`, { value: '}' })).toBe(
      `<p>${expected}</p>`
    );
  });

  it('compiles embedded templates after return', () => {
    expect(
      render(
        '<div>{items.map(item => { return <span>{item}</span>; })}</div>',
        { items: ['a', 'b'] }
      )
    ).toBe('<div><span>a</span><span>b</span></div>');
  });

  it.each([
    '<div>hello',
    '</div>',
    '<!-- unclosed',
    '<div title="unclosed',
    '<div l-else>fallback</div>',
    '<div l-else-if={ok} />',
    '<li l-for={item of items}>{item}</li>',
    '<div value={} />',
    '<div l-if={} />',
    '<div value={foo />',
    '<div l-if={ok} /><span /><div l-else />',
    '<><div /></div>',
    '<>',
  ])('reports positioned errors for malformed input %s', template => {
    const result = compile(template);
    expect(result.code).toBe('');
    expect(result.errors.length).toBeGreaterThan(0);
    expect(result.errors[0].line).toBeGreaterThan(0);
    expect(result.errors[0].column).toBeGreaterThan(0);
  });
});

describe('document scanning regressions', () => {
  it('transforms bare return templates', () => {
    const result = transformDocument('function View() { return <div />; }');
    expect(result.errors).toEqual([]);
    expect(result.transformed).toBe(true);
    expect(new Function('h', `${result.code}; return View();`)(h).tag).toBe(
      'div'
    );
  });

  it('does not interpret comment-looking template text as JavaScript', () => {
    const result = transformDocument(
      'const View=()=> <p>https://example.com /* hello */</p>;'
    );
    expect(result.transformed).toBe(true);
    expect(
      renderToString(new Function('h', `${result.code}; return View();`)(h))
    ).toBe('<p>https://example.com /* hello */</p>');
  });

  it('preserves regexes, strings, comments, comparisons and TypeScript generics', () => {
    const source = String.raw`const re = /<img \/>/; const text = '<div />'; // <a />
const less = a < b; const identity = <T>(value: T) => value;`;
    expect(transformDocument(source).code).toBe(source);
  });

  it('preserves regex expression statements after control parentheses and blocks', () => {
    const source = String.raw`if (ok) /<img \/>/.test(html); if (ok) {} /<div \/>/.test(html);`;
    expect(transformDocument(source).code).toBe(source);
  });

  it('transforms templates after division and preserves regexes elsewhere', () => {
    const source = String.raw`const re = /<img \/>/; const n = 8 / 2; const View = () => <p>{n}</p>;`;
    const result = transformDocument(source);
    expect(result.transformed).toBe(true);
    const view = new Function('h', `${result.code}; return View();`)(h);
    expect(renderToString(view)).toBe('<p>4</p>');
  });
});

describe('template and JavaScript boundaries', () => {
  it.each([
    ['<p>1 < 2 and 3 < 4</p>', '<p>1 &lt; 2 and 3 &lt; 4</p>'],
    ['<p>< 2{n}<!-- note --><i>x</i><</p>', '<p>&lt; 27<i>x</i>&lt;</p>'],
    ['<><p><</p><p>{1 < 2 ? "yes" : "no"}</p></>', '<p>&lt;</p><p>yes</p>'],
  ])(
    'preserves literal less-than signs in both entry points: %s',
    (template, html) => {
      expect(render(template, { n: 7 })).toBe(html);
      const result = transformDocument('const view = ' + template);
      expect(result.errors).toEqual([]);
      expect(result.matches.map(match => match.snippet)).toEqual([template]);
      const view = new Function(
        'h',
        'Fragment',
        'n',
        result.code + '; return view'
      )(h, Fragment, 7);
      expect(renderToString(view)).toBe(html);
    }
  );

  it('distinguishes default-exported markup from a regular expression', () => {
    expect(transformDocument('export default <p />').code).toBe(
      "export default h('p', null)"
    );
    const regex = String.raw`export default /<br\/>/`;
    expect(transformDocument(regex).code).toBe(regex);
  });

  it('preserves division after a Unicode identifier or keyword property', () => {
    const prefix = 'const 평균 = 합계 / 2; const ratio = 𠮷.return / 2; ';
    expect(transformDocument(prefix + 'const v = <p />').code).toBe(
      prefix + "const v = h('p', null)"
    );
  });

  it.each([
    'const label = <T,>(value: T) => "</T>"; ',
    'const label = <const T>(value: T) => "</T>"; ',
    'const label = <T /* generic */,>(value: T) => "</T>"; ',
    'const label = <T = string>(value: T) => "</T>"; ',
    'const label = <T extends Box<string>>(value: T) => "</T>"; ',
  ])('preserves generic declarations next to templates', prefix => {
    expect(transformDocument(prefix + 'const v = <p />').code).toBe(
      prefix + "const v = h('p', null)"
    );
  });

  it('visits substitutions in nested template literals without changing raw text', () => {
    const source =
      'const s = `<raw /> ${`<raw /> ${(<i />).tag}`} ${(<b />).tag}`';
    const result = transformDocument(source);
    expect(result.matches.map(m => m.snippet)).toEqual(['<i />', '<b />']);
    expect(new Function('h', result.code + '; return s')(h)).toBe(
      '<raw /> <raw /> i b'
    );
    expect(render('<p>{`<raw /> ${(<i />).tag}`}</p>')).toBe(
      '<p>&lt;raw /&gt; i</p>'
    );
  });
});

describe('expression generation and diagnostics', () => {
  it('preserves the enclosing expression and its short circuit in documents and children', () => {
    const src = 'const view = cached ?? <b l-if={show()}>new</b>';
    const result = transformDocument(src);
    expect(result.errors).toEqual([]);
    const view = new Function(
      'cached',
      'show',
      'h',
      result.code + '; return view'
    );
    const unexpected = () => {
      throw Error('unexpected condition evaluation');
    };
    expect(view('cached', unexpected, h)).toBe('cached');
    expect(renderToString(view(null, () => true, h))).toBe('<b>new</b>');
    expect(
      render('<p>{cached ?? <i l-if={show()} />}</p>', {
        cached: 'saved',
        show: unexpected,
      })
    ).toBe('<p>saved</p>');
  });

  it.each(['\n', '\r\n', '\r', '\u2028', '\u2029'])(
    'keeps the end of a line comment at each expression boundary',
    newline => {
      const template =
        '<i l-for={item in items // list' +
        newline +
        '} l-if={item // condition' +
        newline +
        '} title={item // title' +
        newline +
        '}>{item // child' +
        newline +
        '}</i>';
      expect(render(`<>${template}</>`, { items: [0, 2] })).toBe(
        '<i title="2">2</i>'
      );
    }
  );

  it('separates item and index bindings from element and fragment factories', () => {
    expect(
      render(
        '<ul><li l-for={(h, Fragment) in hours}><>{h}:{Fragment}</></li></ul>',
        { hours: [9, 10] }
      )
    ).toBe('<ul><li>9:0</li><li>10:1</li></ul>');
  });

  it('keeps the factory receiver, nested bindings, and caller variables', () => {
    const runtime = {
      create: function (this: unknown, ...args: Parameters<typeof h>) {
        expect(this).toBe(runtime);
        return h(...args);
      },
    };
    const t = String.raw`<><div l-for={runtime in rows}>{runtime.name}<i l-for={h in runtime.hours}>{true && <b>{h}{ $\u0066actory }</b>}</i></div></>`;
    expect(
      render(
        t,
        { runtime, rows: [{ name: 'A', hours: [9] }], $factory: '!' },
        { generate: { templateFactory: 'runtime.create' } }
      )
    ).toBe('<div>A<i><b>9!</b></i></div>');
  });

  it('passes whitespace options through multiple embedded template levels', () => {
    const t = '<p>{true && <i>{true && <b> x </b>}</i>}</p>';
    expect(render(t)).toBe('<p><i><b>x</b></i></p>');
    for (const transform of [
      { optimize: false },
      { optimizeOptions: { trimText: false } },
    ]) {
      expect(render(t, {}, { transform })).toBe('<p><i><b> x </b></i></p>');
    }
  });

  it.each([
    ['<p @click={fn} />', '@'],
    ['<p a?="v" />', '?'],
    ['<i l-if={a} l-if={b} />', 'l-if={b}'],
    ['<i l-if={a} l-else />', 'l-else'],
    ['<i l-if={a} /><b l-else={false} />', '={false}'],
  ])(
    'reports the invalid attribute or directive at its token: %s',
    (input, token) => {
      const result = compile(input);
      expect(result.code).toBe('');
      expect(result.errors).toMatchObject([
        { line: 1, column: input.indexOf(token) + 1 },
      ]);
    }
  );

  it.each([
    '<div>{ ok && <i l-else /> }</div>',
    '<div title={ true && <i l-else /> } />',
    '<div l-if={ true && <i l-else /> } />',
    '<div l-for={ (item, index) in [<i l-else />] } />',
    '<div>{ true && <b>{ true && <i l-else /> }</b> }</div>',
  ])(
    'reports an embedded diagnostic relative to its original file: %s',
    input => {
      const prefix = 'const good = <p />;\r\nconst v = ';
      const result = transformDocument(prefix + input);
      expect(result.transformed).toBe(true);
      expect(result.errors.map(entry => entry.error)).toMatchObject([
        {
          line: 2,
          column: 'const v = '.length + input.indexOf('l-else') + 1,
          message: expect.stringContaining('must follow'),
        },
      ]);
      expect(compile(input).errors).toMatchObject([
        { line: 1, column: input.indexOf('l-else') + 1 },
      ]);
    }
  );
});

describe('JavaScript bindings and operand boundaries', () => {
  it.each([
    'for (const item of /[<p/>]/.exec("h") ?? []) count++',
    'for (const of of /[<p/>]/.exec("h") ?? []) count++',
    'async function f() {} /[<p/>]/.test("h") && count++',
  ])('preserves the bytes and result of %s', statement => {
    const source = 'let count = 0; ' + statement;
    const result = transformDocument(source);
    expect(result.matches).toEqual([]);
    expect(result.code).toBe(source);
    expect(new Function(result.code + '; return count')()).toBe(0);
  });

  it.each([
    'async function read(){ for await (const of of /[<p/>]/.exec("h") ?? []) {} }',
    'const value = total! / 2;',
    'const value = function named() {} / 2;',
    'const of = 8; const value = of / 2;',
    'const ok = !/[<p/>]/.test("h");',
  ])('finds the real template after %s', source => {
    expect(transformDocument(source + ' const view = <b/>').code).toBe(
      source + " const view = h('b', null)"
    );
  });

  it('preserves spreading the results of a template loop', () => {
    const result = transformDocument(
      'const rows = [...<i l-for={x in [1,2]}>{x}</i>, <b/>]'
    );
    expect(result.errors).toEqual([]);
    expect(
      new Function('h', result.code + '; return rows.map(x => x.tag)')(h)
    ).toEqual(['i', 'i', 'b']);
  });

  it.each([
    'hours.map(h => <li>{h}</li>)',
    'hours.map(hour => <li>{hour}</li>)',
    'hours.map(function(h = 0) { return <li>{h}</li> })',
    'hours.map(hour => { const h = hour; return <li>{h}</li> })',
    'hours.map(hour => ({value: hour})).map(({value: h}) => <li>{h}</li>)',
  ])('uses the enclosing factory in both APIs for %s', expression => {
    const expected = '<ul><li>9</li><li>10</li></ul>';
    const hours = [9, 10];
    expect(render('<ul>{' + expression + '}</ul>', { hours })).toBe(expected);
    const document = transformDocument(
      'function View(h, hours) { const rows = ' +
        expression +
        '; return <ul>{rows}</ul>; }'
    );
    expect(document.errors).toEqual([]);
    expect(
      renderToString(new Function(document.code + '; return View')()(h, hours))
    ).toBe(expected);
  });

  it('captures a configured Unicode factory in a callback', () => {
    expect(
      render(
        '<p>{[1].map(생성 => <i>{생성}</i>)}</p>',
        { 생성: h },
        {
          generate: { templateFactory: '생성' },
        }
      )
    ).toBe('<p><i>1</i></p>');
  });

  it('leaves await and yield in the enclosing function', async () => {
    const expression = '<p>{(VALUE).map(h => <i>{h}</i>)}</p>';
    const run = (signature: string, operand: string) => {
      const result = transformDocument(
        signature + '{ return ' + expression.replace('VALUE', operand) + ' }'
      );
      expect(result.errors).toEqual([]);
      return new Function('h', result.code + '; return view')(h);
    };
    expect(
      renderToString(
        await run('async function view()', 'await Promise.resolve([1])')()
      )
    ).toBe('<p><i>1</i></p>');
    const generator = run('function* view()', 'yield 1')();
    expect(generator.next().value).toBe(1);
    expect(renderToString(generator.next([2]).value)).toBe('<p><i>2</i></p>');
  });

  it.each([
    ['<i id="a"\n  id="b"/>', 'id="b"'],
    ['<i l-for={(item,\n  item) in list}/>', 'item)'],
  ])(
    'reports the repeated name on the original line for %s',
    (input, token) => {
      const column = input.split('\n')[1].indexOf(token) + 1;
      expect(compile(input).errors).toMatchObject([{ line: 2, column }]);
      const document = transformDocument(
        'const ok = <p/>;\nconst bad = ' + input
      );
      expect(document.errors.map(entry => entry.error)).toMatchObject([
        { line: 3, column },
      ]);
    }
  );
});

describe('class boundaries, lexical scope and expression diagnostics', () => {
  it.each([
    'class Card {}',
    'class 𠮷 {}',
    'class Card extends (class {}) {}',
    'class Card extends mixin({}) {}',
    'class Card<T extends { id: number }> {}',
    'export default class {}',
    'let count = 0\nfunction f() {}',
    'let count = 0\nasync function f() {}',
  ])('leaves regular expressions after %s intact', declaration => {
    const source = declaration + '\n/[<p/>]/.test("h");';
    const result = transformDocument(source);
    expect(result.code).toBe(source);
    expect(result.matches).toEqual([]);
  });

  it('preserves division after a class expression before a template', () => {
    const prefix = 'const x = class extends (class {}) {} / 2; ';
    expect(transformDocument(prefix + 'const v = <p/>').code).toBe(
      prefix + "const v = h('p', null)"
    );
  });

  it.each([
    ['((h) => <b>{h}</b>)(7)', '<b>7</b>'],
    ['[7].map(false ? h => <i>{h}</i> : h => <b>{h}</b>)[0]', '<b>7</b>'],
    [
      '[0].map(() => { try { throw {n: 7} } catch ({n: h}) { return <b>{h}</b> } })[0]',
      '<b>7</b>',
    ],
  ])('executes both entry points for %s', (expr, expected) => {
    expect(render('<main>{' + expr + '}</main>')).toBe(
      '<main>' + expected + '</main>'
    );
    const result = transformDocument('function view(h) {return ' + expr + '}');
    expect(result.errors).toEqual([]);
    expect(
      renderToString(new Function(result.code + ';return view')()(h))
    ).toBe(expected);
  });

  it('keeps the function return and finally around a shadowing catch', () => {
    const doc = transformDocument(
      'function view(h, log){try {throw 7} catch(h){return <b>{h}</b>} finally {log.push(1)}}'
    );
    const log: number[] = [];
    expect(
      renderToString(new Function(doc.code + ';return view')()(h, log))
    ).toBe('<b>7</b>');
    expect(log).toEqual([1]);
  });

  it.each([
    ['<i l-for={default in list}/>', 'default'],
    ['<i l-for={(row, arguments) in list}/>', 'arguments'],
    ['<p>{/* label */}</p>', '/*'],
    ['<p title={// title\n}/>', '//'],
    ['<i l-if={/* condition */}/>', '/*'],
    ['<i l-for={item in /* list */}/>', '/*'],
  ])('rejects %s at its source position', (input, marker) => {
    const column = input.indexOf(marker) + 1;
    const diagnostic = compile(input);
    expect(diagnostic.code).toBe('');
    expect(diagnostic.errors).toMatchObject([{ line: 1, column }]);
    expect(
      transformDocument('const good = <p/>;\nconst bad = ' + input).errors.map(
        e => e.error
      )
    ).toMatchObject([{ line: 2, column: column + 'const bad = '.length }]);
  });

  it('accepts comments with real operands and a contextual binding name', () => {
    expect(
      render(
        '<p><i l-for={of in /* rows */ [7]} title={/* title */ of}>{/* label */ of}</i></p>'
      )
    ).toBe('<p><i title="7">7</i></p>');
  });
});
