import { hasAccessorMethods, isPendingCustomElement } from '@/utils/predicator';

/** Puts an element back to how it is without the prop `key` (no event). */
export const unsetProp = (target: Element, key: string) => {
  const element = target as Element & Record<string, unknown>;

  // A prop that went in as a custom element property is unset there too
  // (B-4). Not upgraded yet: drop the value kept for it (B-3); `delete`
  // never touches an inherited DOM property such as `title`. Upgraded: only
  // through the element's own accessors.
  if (key === 'innerHTML') {
    element.innerHTML = '';
  } else if (isPendingCustomElement(element)) {
    delete element[key];
  } else if (hasAccessorMethods(element, key)) {
    // A built-in property reads `undefined` as text ("undefined"). Those the
    // attribute does not reach once the element was used go back by hand:
    // `checked`, `selected` and `indeterminate`, where `undefined` is false,
    // and the text of a textarea.
    if (element[key] === true || element.localName.includes('-')) {
      element[key] = undefined;
    } else if (key === 'value' && 'defaultValue' in element) {
      element[key] = element.defaultValue;
    }
  }

  element.removeAttribute(
    key === 'className'
      ? 'class'
      : key === 'htmlFor'
        ? 'for'
        : key === 'defaultValue'
          ? 'value'
          : key
  );
};
