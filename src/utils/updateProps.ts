import { Props } from '@/types';
import { hasEnumerableProp, isObject } from '@/utils';
import { checkEventKey, hasAccessorMethods } from '@/utils/predicator';

type PropTarget = HTMLElement & Record<string, unknown>;

/** Writes the props to the element and takes off those that are gone. */
export const updateProps = (
  props?: Props,
  element?: HTMLElement | Element | DocumentFragment | Text,
  oldProps?: Props | null,
  tag?: string
) => {
  const originalProps = oldProps || {};
  const target = element as PropTarget;
  // Only a tag with a dash names a custom element, except for a portal, whose
  // element is its target: the others skip reading the element.
  const custom = /-/.test(
    (tag === 'portal' ? target.localName : tag) as string
  );
  let gone = false;

  // Props that are gone. `undefined` counts as gone: the first render leaves
  // such a prop out as well. The previous props object is left as it was: it
  // may be the caller's own object.
  for (const key in originalProps) {
    if (
      originalProps[key] !== undefined &&
      !(props && props[key] !== undefined && hasEnumerableProp(props, key))
    ) {
      setProp(target, key, undefined, originalProps[key], custom);
      gone = true;
    }
  }

  for (const key in props) {
    // Two props can write one attribute: `className` and `class`, `value` and
    // `defaultValue`, `checked` and `defaultChecked`. The one that stays is
    // written again once the other has taken the attribute away.
    if (
      props[key] !== undefined &&
      (props[key] !== originalProps[key] || (gone && /class|def/.test(key)))
    ) {
      setProp(target, key, props[key], originalProps[key], custom);
    }
  }
};

/** Writes one prop, or takes it off where `value` is `undefined`. */
const setProp = (
  element: PropTarget,
  key: string,
  value: unknown,
  oldValue: unknown,
  custom: boolean
) => {
  const name = key === 'className' ? 'class' : key === 'htmlFor' ? 'for' : key;
  const accessor = key !== 'type' && hasAccessorMethods(element, key);
  // The tag's definition has not arrived, or this instance has not been
  // upgraded yet: still a plain HTMLElement, with no accessors.
  const pending = custom && element.constructor === HTMLElement;

  // An event key starts with "on", so it is none of the keys below.
  if (checkEventKey(key)) {
    updateEvent(
      element,
      key,
      value as (e: Event) => void,
      oldValue as (e: Event) => void
    );
  } else if (
    key === 'innerHTML' &&
    typeof (value === undefined ? oldValue : value) === 'string'
  ) {
    element[key] = (value as string) || '';
  } else if (value === undefined) {
    // A custom element's property is set only (B-4), never read: its getter
    // is the element's own code.
    const current = custom || element[key];

    // Before the property as well: an element that reflects its attribute
    // must end with the property at `undefined`, not at the `null` it reads
    // from a removed attribute.
    element.removeAttribute(name);

    if (pending) {
      // The value kept for the upgrade (B-3). `delete` never touches an
      // inherited DOM property such as `title`.
      delete element[key];
    } else if (
      accessor &&
      // Built-in properties that the attribute does not reach once the
      // element was used: `value` and `valueAsNumber` of a field (`type`: a
      // progress has none and throws), `checked`, `popoverTargetElement`...
      // The rest read `undefined` as text or 0, and follow the attribute.
      ((key.includes('alue') && element.type) ||
        current === true ||
        isObject(current))
    ) {
      (element as Record<string, unknown>)[key] =
        typeof current === 'string' ? '' : undefined;
    }

    // Again: a property above may have written the attribute anew.
    element.removeAttribute(!custom && key === 'defaultValue' ? 'value' : name);
  } else if (key === 'key' || (key === 'portal' && isObject(value))) {
    // Do nothing
  } else if (key === 'style' && isObject(value)) {
    updateStyle(
      value as Record<string, string>,
      isObject(oldValue) ? (oldValue as Record<string, string>) : undefined,
      element
    );
  } else if (key === 'ref' && isObject(value)) {
    value.value = element;
  } else if (accessor) {
    (element as Record<string, unknown>)[key] = value;
  } else if (key) {
    element.setAttribute(name, value as string);

    // Keep the real value too: once defined, the element absorbs own
    // properties through its accessors, so an object or `false` is not left as
    // the attribute string (B-3). Only keys HTMLElement lacks: `textContent`
    // or `offsetWidth` would run a DOM setter or throw.
    if (pending && !(key in HTMLElement.prototype)) {
      (element as Record<string, unknown>)[key] = value;
    }
  }
};

export const updateEvent = (
  element: HTMLElement,
  dataKey: string,
  newEventHandler?: (e: Event) => void,
  oldEventHandler?: (e: Event) => void
) => {
  const eventName = dataKey.slice(2).toLowerCase();

  if (oldEventHandler) {
    element.removeEventListener(eventName, oldEventHandler);
  }

  if (newEventHandler) {
    element.addEventListener(eventName, newEventHandler);
  }
};

const updateStyle = (
  style: Record<string, string>,
  oldStyle: Record<string, string> | undefined,
  element: HTMLElement
) => {
  if (!(element instanceof HTMLElement)) return;

  const styleProxy = element.style as unknown as Record<string, string>;

  // First, for a shorthand takes its longhands with it (`border` replaced by
  // `borderColor`).
  for (const k in oldStyle) {
    if (style[k] === undefined) styleProxy[k] = '';
  }

  for (const k in style) {
    styleProxy[k] = style[k];
  }
};
