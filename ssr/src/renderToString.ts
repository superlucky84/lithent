import {
  defaultTreeAdapter,
  html,
  parseFragment,
  type DefaultTreeAdapterMap,
} from 'parse5';
import { onRenderError } from 'lithent';
import type { WDom, Props } from 'lithent';
import {
  isAllowSelfClose,
  checkExisty,
  checkVirtualType,
  checkStyleData,
  checkRefData,
  styleObjectToString,
} from './helper';

/**
 * Escape special HTML characters in text node content.
 * Prevents text like `<h-state>` from being parsed as HTML elements by the browser.
 */
function escapeHtml(str: string): string {
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/**
 * Escape an attribute value. The value is written inside double quotes, so a
 * `"` in it would otherwise end the attribute and let the rest be parsed as
 * markup.
 */
function escapeAttr(str: string): string {
  return escapeHtml(str).replace(/"/g, '&quot;');
}

/**
 * Characters that cannot be part of an attribute name. A prop with such a name
 * (possible when props are spread from data) is not written at all.
 */
const invalidAttrName = /[\s"'<>/=]/;

/**
 * Main function of renderToString"
 */
export function renderToString(wDom: WDom) {
  onRenderError()?.();
  return wDomToString(wDom);
}

interface SelectValue {
  value: string;
  matched: boolean;
}

// option.value falls back to its text, with HTML whitespace collapsed.
function optionText(node: WDom): string {
  if (node.type === 't') return String(node.text ?? '');
  if (node.tag === 'script') return '';
  const raw = node.props?.innerHTML;
  if (typeof raw === 'string' && raw) {
    if (!/[<&]/.test(raw)) return raw;
    const context = defaultTreeAdapter.createElement(
      node.tag ?? 'option',
      html.NS.HTML,
      []
    );
    const fragment = parseFragment(context, raw, {});
    return fragment.childNodes.map(htmlOptionText).join('');
  }
  return (node.children ?? []).map(optionText).join('');
}

function htmlOptionText(node: DefaultTreeAdapterMap['childNode']): string {
  if (defaultTreeAdapter.isTextNode(node)) return node.value;
  if (defaultTreeAdapter.isElementNode(node) && node.tagName !== 'script') {
    return node.childNodes.map(htmlOptionText).join('');
  }
  return '';
}

function wDomToString(
  wDom: WDom,
  select?: SelectValue,
  preformatted = false
): string {
  const { type, tag, text, props, children = [] } = wDom;
  // Character references inside raw-text elements are literal text.
  const childPreformatted =
    tag === 'pre' ||
    (preformatted &&
      !/^(script|style|xmp|iframe|noembed|noframes|plaintext)$/.test(
        tag ?? ''
      ));
  const renderChildren = () =>
    children
      .map(child =>
        child.type ? wDomToString(child, select, childPreformatted) : ''
      )
      .join('');
  if (checkVirtualType(type)) return renderChildren();
  if (type === 't' && checkExisty(text)) {
    const content = escapeHtml(String(text));
    return (
      (preformatted ? content.replace(/\r/g, '&#13;') : content) +
      renderChildren()
    );
  }
  if (type !== 'e' || !tag)
    throw new Error(
      'An attempt was made to render an abnormal virtual DOM object.'
    );

  let attributes = props;
  if (tag === 'select') {
    select =
      props?.value === undefined
        ? undefined
        : { value: String(props.value), matched: false };
    if (select) {
      attributes = { ...props };
      delete attributes.value;
    }
  } else if (tag === 'option' && select) {
    const value =
      props?.value === undefined
        ? optionText(wDom)
            .replace(/[\t\r\n\f ]+/g, ' ')
            .replace(/^ | $/g, '')
        : String(props.value);
    const selected = !select.matched && value === select.value;
    if (selected) select.matched = true;
    attributes = { ...props, selected };
    if (props?.value !== undefined) attributes.value = value;
  }

  let content: string;
  if (tag === 'textarea' && props?.value !== undefined) {
    content = escapeHtml(String(props.value ?? ''));
    attributes = { ...props };
    delete attributes.value;
  } else if (props?.innerHTML) {
    content = String(props.innerHTML);
  } else if (isAllowSelfClose(tag) && !children.some(child => child.type)) {
    return `<${tag}${makeProp(attributes)} />`;
  } else {
    content = renderChildren();
  }
  // The HTML parser consumes the first LF directly after these opening tags.
  if ((tag === 'pre' || tag === 'textarea') && /^[\r\n]/.test(content))
    content = '\n' + content;
  return `<${tag}${makeProp(attributes)}>${content}</${tag}>`;
}

/**
 * Creates and attaches a prop string to the tag.
 */
function makeProp(props?: Props) {
  // By name: of `class` and `className` the last one counts, as in the client.
  const attrs = new Map<string, string>();

  Object.entries(props || {}).forEach(
    ([dataKey, dataValue]: [string, unknown]) => {
      const isKey = dataKey === 'key';
      const isPortal = dataKey === 'portal' && typeof dataValue === 'object';
      const isHtml = dataKey === 'innerHTML' && typeof dataValue === 'string';
      const isRef = checkRefData(dataKey, dataValue);
      const isEvent = dataKey.match(/^on/);

      const isInvalid = invalidAttrName.test(dataKey);
      const name =
        dataKey === 'className'
          ? 'class'
          : dataKey === 'htmlFor'
            ? 'for'
            : dataKey;

      if (!(isKey || isPortal || isHtml || isRef || isEvent || isInvalid)) {
        if (checkStyleData(dataKey, dataValue)) {
          const cssString = styleObjectToString(dataValue);
          attrs.set('style', escapeAttr(cssString));
        } else if (dataKey && dataValue === true) {
          attrs.set(name, dataKey);
        } else if (
          dataKey &&
          dataValue !== undefined &&
          typeof dataValue !== 'boolean'
        ) {
          attrs.set(name, escapeAttr(String(dataValue)));
        }
      }
    }
  );

  return Array.from(attrs, ([name, value]) => ` ${name}="${value}"`).join('');
}
