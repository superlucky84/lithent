import type { WDom } from '@/types';

export const svgNamespace = 'http://www.w3.org/2000/svg';

function childNamespace(element: Element): string | null {
  return element.namespaceURI === svgNamespace &&
    !['foreignObject', 'desc', 'title'].includes(element.localName)
    ? svgNamespace
    : null;
}

// Subtrees can be created independently during an update or a concurrent
// build. Resolve the nearest real parent across virtual groups in that case.
export function parentNamespace(node: WDom): string | null {
  for (let parent = node.getParent?.(); parent; parent = parent.getParent?.()) {
    if (parent.tag === 'portal' && parent.props?.portal)
      return childNamespace(parent.props.portal as Element);
    if (parent.type === 'e') {
      if (parent.el?.nodeType === 1)
        return childNamespace(parent.el as Element);
      if (parent.tag === 'svg') return svgNamespace;
      if (['foreignObject', 'desc', 'title'].includes(parent.tag ?? ''))
        return null;
    }
    if (parent.isRoot && parent.we) return childNamespace(parent.we);
  }
  return node.we ? childNamespace(node.we) : null;
}

export function createDomElement(tag: string, namespace: string | null) {
  return tag === 'svg' || namespace === svgNamespace
    ? document.createElementNS(svgNamespace, tag)
    : document.createElement(tag);
}

export function namespaceForChildren(
  element: Node | undefined,
  inherited: string | null
) {
  return element?.nodeType === 1
    ? childNamespace(element as Element)
    : inherited;
}
