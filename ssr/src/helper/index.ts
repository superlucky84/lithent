import type { Props } from 'lithent';

const SELF_CLOSE_ALLLOW = [
  'area',
  'base',
  'br',
  'col',
  'embed',
  'hr',
  'img',
  'input',
  'keygen',
  'link',
  'meta',
  'param',
  'source',
  'track',
  'wbr',
];

export function isAllowSelfClose(tagname: string) {
  return SELF_CLOSE_ALLLOW.includes(tagname);
}

export function checkExisty(value: unknown) {
  return value !== null && value !== undefined;
}

export function checkVirtualType(type?: string | null) {
  return type && ['f', 'l'].includes(type);
}

export function checkStyleData(
  dataKey: string,
  dataValue: unknown
): dataValue is Record<string, string> {
  return dataKey === 'style' && typeof dataValue === 'object';
}

export function checkRefData(
  dataKey: string,
  dataValue: unknown
): dataValue is {
  value: HTMLElement | Element | DocumentFragment | Text | undefined;
} {
  return dataKey === 'ref' && typeof dataValue === 'object';
}

export function styleObjectToString(styleObj: Record<string, string>) {
  return Object.entries(styleObj)
    .filter(([, value]) => value !== undefined)
    .map(([key, value]) => {
      // camelCase를 kebab-case로 변환 (예: borderTop -> border-top)
      const kebabKey = key.replace(/([A-Z])/g, '-$1').toLowerCase();
      return `${kebabKey}: ${value};`;
    })
    .join(' ');
}

/**
 * Characters that cannot be part of an attribute name. A prop with such a name
 * (possible when props are spread from data) is not written at all.
 */
const invalidAttrName = /[\s"'<>/=]/;

/** The attribute that a prop is written as. */
export function attributeName(dataKey: string) {
  return dataKey === 'className'
    ? 'class'
    : dataKey === 'htmlFor'
      ? 'for'
      : dataKey;
}

/** The attributes that an element is written with, not escaped. */
export function attributesOf(props?: Props) {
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

      if (!(isKey || isPortal || isHtml || isRef || isEvent || isInvalid)) {
        if (checkStyleData(dataKey, dataValue)) {
          attrs.set('style', styleObjectToString(dataValue));
        } else if (dataKey && dataValue === true) {
          attrs.set(attributeName(dataKey), dataKey);
        } else if (
          dataKey &&
          dataValue !== undefined &&
          typeof dataValue !== 'boolean'
        ) {
          attrs.set(attributeName(dataKey), String(dataValue));
        }
      }
    }
  );

  return attrs;
}
