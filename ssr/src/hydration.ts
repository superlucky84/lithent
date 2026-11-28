import { render } from 'lithent';
import type { WDom } from 'lithent';

/**
 * hydration
 */
export function hydration(wDom: WDom, wrapElement: HTMLElement) {
  /**
   * Attach the el property to wDom.
   */
  addElement(wDom, wrapElement);

  /**
   * Attach events to wDom.
   */
  return render(wDom, wrapElement, null, true);
}

/**
 * Attach the el property to wDom.
 */
function addElement(wDomOrig: WDom, wrapElement: HTMLElement) {
  const isVirtualType = wDomOrig.type && ['f', 'l'].includes(wDomOrig.type);

  if (isVirtualType) {
    wDomOrig.el = new DocumentFragment();
  }
  const wDomList = flatFlagmentFromList(
    isVirtualType ? [...(wDomOrig.children || [])] : [wDomOrig]
  );

  const realDomList =
    wrapElement.tagName === 'HTML'
      ? [wrapElement]
      : Array.from(wrapElement.childNodes);

  if (wDomList) {
    addElementProcessChildren(wDomList, realDomList);
  }
}

/**
 * Attach the el property to wDom recursively.
 */
function addElementProcessChildren(wDomList: WDom[], realDomList: ChildNode[]) {
  let index = 0;
  function attach(realDomItem: ChildNode): void {
    while (index < wDomList.length && !wDomList[index].type) index++;
    const node = wDomList[index];
    if (!node) return;
    if (realDomItem.nodeType === 3) {
      if (node.type === 't') {
        const { tFragment, nIndex } = processConsecutiveTextNodes(
          wDomList,
          index
        );
        realDomItem.replaceWith(tFragment);
        index = nIndex + 1;
      }
      return;
    }
    if (realDomItem.nodeType !== 1) return;
    const element = realDomItem as Element;
    if (node.type === 't' && !String(node.text ?? '').trim()) {
      // Empty text children may have no serialized DOM counterpart.
      index++;
      attach(realDomItem);
      return;
    }
    if (node.type !== 'e') return;
    if (
      node.tag === 'tr' &&
      element.localName === 'tbody' &&
      element.parentElement?.localName === 'table'
    ) {
      // Align DOM parentage with the virtual tree so later row moves and
      // removals use the same parent as client rendering. Reuse existing rows.
      const rows = Array.from(element.childNodes);
      for (const row of rows) {
        element.before(row);
        attach(row);
      }
      element.remove();
      return;
    }
    const expected =
      element.namespaceURI === 'http://www.w3.org/1999/xhtml'
        ? node.tag?.toLowerCase()
        : node.tag;
    if (element.localName !== expected) return;
    node.el = element as HTMLElement;
    index++;
    addElementProcessChildren(
      flatFlagmentFromList(node.children || []),
      Array.from(element.childNodes)
    );
  }
  realDomList.forEach(attach);
}

/**
 * Flattens nested fragment types.
 */
function flatFlagmentFromList(wDomlist: WDom[]) {
  return wDomlist.reduce((acc: WDom[], item: WDom) => {
    if (item.type && ['f', 'l'].includes(item.type)) {
      item.el = new DocumentFragment();
      acc.push(...flatFlagmentFromList(item?.children || []));
    } else if (item.type) {
      acc.push(item);
    }
    return acc;
  }, []);
}

/**
 * Hydration is applied to consecutively rendered text node objects.
 */
function processConsecutiveTextNodes(wDomList: WDom[], cIndex: number) {
  const tFragment = new DocumentFragment();
  let index = cIndex;
  while (wDomList[index]?.type === 't') {
    const item = wDomList[index++];
    const textNode = document.createTextNode(String(item.text));
    item.el = textNode;
    tFragment.appendChild(textNode);
  }
  return { tFragment, nIndex: index - 1 };
}
