import type { WDom } from 'lithent';
import { attributeName, attributesOf } from './helper';

/**
 * What the page had and the components drew differently, for the console in
 * development (docs/ax-dx DC-3). `hydration` calls it behind an inline
 * `NODE_ENV` check, so a production build drops this module.
 *
 * It says "the page had", not "the server sent": a script or a browser
 * extension can have changed the page before. What they change as a rule is
 * left out.
 */

const LINES = 10;

/** Not markup to compare: raw text, or content that the browser owns. */
const OPAQUE =
  /^(script|style|link|noscript|textarea|template|iframe|xmp|noembed|noframes|plaintext|portal)$/;

/** Scripts and extensions add to these, and themes set their attributes. */
const SHARED = /^(html|head|body)$/;

let root: Node;
let lines: string[] = [];
/** Elements with `innerHTML`: the components do not draw what is in them. */
const raw = /*#__PURE__*/ new WeakSet<Node>();

export function startMismatches(wrapElement: HTMLElement) {
  root = wrapElement;
  lines = [];
}

const oneLine = (value: string) => value.replace(/\r\n?/g, '\n');

const quote = (value: string) =>
  JSON.stringify(value.length > 80 ? `${value.slice(0, 80)}…` : value);

const describe = (element: Element) => {
  const { localName, id, classList } = element;
  return (
    localName +
    (id && typeof id === 'string' ? `#${id}` : '') +
    (classList.length ? `.${classList[0]}` : '')
  );
};

/** `main > ul.tasks > li`, at most four elements. */
const pathOf = (element: Node) => {
  const path: string[] = [];
  let node: Node | null = element;
  while (
    node &&
    node.nodeType === 1 &&
    path.length < 4 &&
    (node !== root || !path.length)
  ) {
    path.unshift(describe(node as Element));
    node = node.parentNode;
  }
  return path.join(' > ');
};

const compareAttributes = ({ tag, props }: WDom, element: Element) => {
  const { localName } = element;
  // A custom element may set its own attributes when it starts.
  if (OPAQUE.test(localName) || SHARED.test(localName)) return;
  if (localName.includes('-') || element.hasAttribute('is')) return;

  const drawn = attributesOf(props);
  const names = new Set([
    ...drawn.keys(),
    // Drawn without it, as in `disabled={false}`.
    ...Object.keys(props || {})
      .filter(key => props![key] === undefined || props![key] === false)
      .map(attributeName),
  ]);

  names.forEach(name => {
    if (
      /^(on|key$|ref$|innerHTML$)/.test(name) ||
      typeof props![name] === 'function' ||
      // The browser hides a nonce, and a visitor opens a <details>.
      /^(nonce|open)$/i.test(name) ||
      // The server writes these on the options, for the value of the select.
      (tag === 'select' && name === 'value') ||
      (tag === 'option' && name === 'selected')
    )
      return;
    const had =
      element.getAttribute(name) ?? element.getAttribute(name.toLowerCase());
    const drew = drawn.get(name);
    if (had === (drew ?? null)) return;
    if (had !== null && drew !== undefined && oneLine(had) === oneLine(drew))
      return;
    lines.push(
      `${pathOf(element)}: the page had ${had === null ? `no ${name}` : `${name}=${quote(had)}`}, the component drew ${drew === undefined ? 'none' : `${name}=${quote(drew)}`}.`
    );
  });
};

/** One child list, after its units are paired with the nodes of the page. */
export function compareChildren(
  units: { w: WDom[]; tag?: string; text?: string; real?: ChildNode }[],
  nodes: ChildNode[],
  parent: Node
) {
  const { localName = '' } = parent as Element;
  if (OPAQUE.test(localName) || raw.has(parent)) return;

  const paired = new Set<ChildNode>();
  units.forEach(({ w, tag, text, real }) => {
    if (!real) return;
    paired.add(real);
    if (tag) {
      if (w[0].props?.innerHTML) raw.add(real);
      compareAttributes(w[0], real as Element);
    } else if (oneLine((real as Text).data) !== oneLine(text as string)) {
      lines.push(
        `${pathOf(parent)}: the page had the text ${quote((real as Text).data)}, the component drew ${quote(text as string)}.`
      );
    }
  });

  if (
    parent === root ||
    parent.nodeType !== 1 ||
    SHARED.test(localName) ||
    localName.includes('-')
  )
    return;
  nodes.forEach(node => {
    const text = (node.textContent || '').trim();
    if (paired.has(node)) return;
    if (node.nodeType === 3 ? !text : OPAQUE.test((node as Element).localName))
      return;
    lines.push(
      `${pathOf(parent)}: the page had ${
        node.nodeType === 3 ? 'the text' : `<${describe(node as Element)}>`
      }${text ? ` ${quote(text)}` : ''}, the component drew nothing for it.`
    );
  });
}

export function reportMismatches() {
  if (!lines.length) return;
  const more = lines.length - LINES;
  console.warn(
    `[lithent/ssr] Hydration mismatch: the page and what the components drew in the browser differ.\n${lines
      .slice(0, LINES)
      .map(line => `- ${line}\n`)
      .join(
        ''
      )}${more > 0 ? `- … and ${more} more\n` : ''}Draw the same from the same props on the server and in the browser. What only the browser knows, such as the time, the window or localStorage, belongs in mountCallback. A browser extension can also change the page.`
  );
}
