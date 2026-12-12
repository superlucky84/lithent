import { svgNamespace } from '@/utils/domNamespace';
import { WDom, Props } from '@/types';
import {
  checkExisty,
  checkVirtualType,
  hasAccessorMethods,
  isPendingCustomElement,
  checkEventKey,
  checkPortalElement,
} from '@/utils/predicator';

import { componentMap, renderErrorHook } from '@/utils/universalRef';
import { runUnmountQueueFromWDom } from '@/hook/internal/unmount';
import { execMountedQueue, addMountedQueue } from '@/hook/mountCallback';
import { runWDomCallbacksFromWDom } from '@/hook/mountReadyCallback';
import { runUpdatedQueueFromWDom } from '@/hook/internal/useUpdate';
import {
  getParent,
  isObject,
  hasEnumerableProp,
  makeParentGetter,
} from '@/utils';
import { cloneWDom } from '@/wDom';

const DF = () => new DocumentFragment();

// The element of a fragment, list or component node drawn straight into its
// parent's element: such a node only needs one to tell that it has no
// element of its own (nodeType 11), so they all share this one. Made on first
// use: the module is also loaded where there is no DOM (SSR).
let sharedFragment: DocumentFragment | undefined;

// Into the root's wrapper: before its after element, in place of <html>, or
// at the end. A new <html> also takes the old one's place as the wrapper:
// the old one has left the document, and the next redraw of this root (an
// HMR replacement of a layout component) must reach the page.
const insertRoot = (wDom: WDom, element: Node) => {
  const { we, ae } = wDom as { we: HTMLElement; ae?: HTMLElement };
  if (ae) we.insertBefore(element, ae);
  else if (we.tagName === 'HTML') {
    wDom.we = (
      element.nodeType === 11 ? element.firstChild : element
    ) as HTMLElement;
    we.replaceWith(element);
  } else we.appendChild(element);
};

export const render = (
  wDom: WDom,
  wrapElement: HTMLElement | null,
  afterElement?: HTMLElement | null,
  isHydration?: boolean
) => {
  renderErrorHook && renderErrorHook();
  wDom.isRoot = true;
  wrapElement = wrapElement || document.body;
  wDom.we = wrapElement;

  const Dom = wDomToDom(wDom, isHydration);

  wDom.ae = afterElement as HTMLElement;
  if (afterElement || !isHydration) {
    insertRoot(wDom, Dom);
  }

  execMountedQueue();

  return () => {
    const compData = componentMap.get(wDom.compProps as Props);
    const comp = (compData && compData.vd.value) || wDom;
    runUnmountQueueFromWDom(comp);
    deleteRealDom(comp, comp.we as HTMLElement);
  };
};

export const typeDelete = (newWDom: WDom) => {
  const parentWDom = getParent(newWDom);
  deleteRealDom(
    newWDom,
    (newWDom.isRoot
      ? newWDom.we
      : parentWDom && findRealParentElement(parentWDom)) as HTMLElement
  );
};

const deleteRealDom = (newWDom: WDom, parent: HTMLElement) => {
  if (parent && newWDom.el) {
    const nt = newWDom.el.nodeType;
    // A portal's children are in its target, which itself stays.
    const isPortal = checkPortalElement(newWDom);
    if (nt === 11 || isPortal) {
      findChildWithRemoveElement(
        newWDom,
        isPortal ? (newWDom.el as HTMLElement) : parent
      );
    } else if (nt === 1 || nt === 3) {
      parent.removeChild(newWDom.el);
    }

    newWDom.el = undefined;
  }
};

const findChildWithRemoveElement = (newWDom: WDom, parent: HTMLElement) => {
  const items = newWDom.oc || newWDom.children || [];

  // Clear only when these roots, through any Fragment/component wrappers,
  // are exactly the parent's children. Stop at the first mismatch so removing
  // one part of a larger list never walks its remaining siblings.
  if (items.length > 1) {
    let next = parent.firstChild;
    const matches = (item: WDom): boolean => {
      const el = item.el;
      if (!el || checkPortalElement(item)) return !el;
      if (el.nodeType === 11) {
        return (item.oc || item.children || []).every(matches);
      }
      const same = el === next && (el as HTMLElement).tagName !== 'HTML';
      next = el.nextSibling;
      return same;
    };

    if (items.every(matches) && !next) {
      parent.textContent = '';
      items.forEach(item => (item.el = undefined));
      return;
    }
  }

  items.forEach(item => {
    const nt = item.el && item.el.nodeType;
    if (checkPortalElement(item)) {
      findChildWithRemoveElement(item, item.el as HTMLElement);
    } else if (nt === 1 || nt === 3) {
      const el = item.el as HTMLElement;
      el.tagName === 'HTML' ? (el.innerHTML = '') : el.remove();
    } else if (nt === 11) {
      findChildWithRemoveElement(item, parent);
    }
  });
};

/**
 * Unmount and remove unused keyed children. Listeners are left on the
 * discarded DOM and go away with it. The parent element is found from the
 * list they were in: a child's own parent link may have been moved on by
 * the same node being drawn in another place since.
 */
export const typeDeleteUnused = (items: WDom[], list: WDom) => {
  const parentElement = findRealParentElement(list) as HTMLElement;
  items.forEach(item => {
    runUnmountQueueFromWDom(item);
    deleteRealDom(item, parentElement);
  });
};

const typeSortedReplace = (newWDom: WDom) => {
  typeDelete(newWDom);
  typeAdd(newWDom);
};

const typeAdd = (
  newWDom: WDom,
  newElement?: HTMLElement | DocumentFragment | Text
) => {
  newElement = newElement || wDomToDom(newWDom);

  const parentWDom = getParent(newWDom);
  if (!parentWDom || !parentWDom.type) {
    if (newWDom.isRoot && newWDom.we && newWDom.tag !== 'portal') {
      insertRoot(newWDom, newElement);
      execMountedQueue();
    }
    return;
  }

  const parentEl = findRealParentElement(parentWDom);
  // Children added or moved inside a loop are placed by updateChildren, so
  // anything that reaches here (e.g. a replaced fragment or component in an
  // unkeyed loop) goes right before its own next sibling.
  const nextEl = startFindNextBrotherElement(newWDom, parentWDom);

  if (parentEl) {
    if (newWDom.tag !== 'portal') {
      parentEl.insertBefore(newElement, nextEl || null);
    }
    execMountedQueue();
  }
};

const getElementFromFragment = (newWDom: WDom) => {
  if (checkVirtualType(newWDom.type)) {
    return (newWDom.children || []).reduce((acc, item) => {
      const element = getElementFromFragment(item);

      // A portal's target does not move with its siblings.
      if (element && !checkPortalElement(item)) {
        acc.appendChild(element);
      }
      return acc;
    }, DF());
  }

  return newWDom.el;
};

const startFindNextBrotherElement = (
  wDom: WDom,
  parentWDom: WDom
): HTMLElement | DocumentFragment | Text | undefined => {
  const brothers = parentWDom.children || [];

  // After the brothers, a fragment or loop parent goes on with its own next
  // brother, up to the root's after element.
  return (
    findChildFragmentNextElement(brothers.slice(brothers.indexOf(wDom) + 1)) ||
    (checkVirtualType(parentWDom.type)
      ? parentWDom.isRoot
        ? parentWDom.ae
        : startFindNextBrotherElement(parentWDom, getParent(parentWDom))
      : undefined)
  );
};

// Children of a list being updated that move or are added: until its
// placement pass they are not where they will be, so they are no anchor for
// content inserted meanwhile. Kept here rather than as a flag on the node,
// which would give the nodes that get it another shape.
const moving = new Set<WDom>();

const findChildFragmentNextElement = (
  candidiateBrothers: WDom[]
): HTMLElement | DocumentFragment | Text | undefined =>
  candidiateBrothers.reduce<HTMLElement | DocumentFragment | Text | undefined>(
    (targetEl, bItem) => {
      // A portal's target is not in the parent: no anchor there.
      if (
        targetEl ||
        checkPortalElement(bItem) ||
        (moving.size && moving.has(bItem))
      )
        return targetEl;
      const { type, el } = bItem;
      if (type && checkVirtualType(type)) {
        const found = findChildFragmentNextElement(bItem.children || []);
        if (found) return found;
      }
      if (el && el.nodeType !== 11) return el;
      return targetEl;
    },
    undefined
  );

const typeReplace = (newWDom: WDom) => {
  const parentWDom = getParent(newWDom);
  const orignalElement = newWDom.el;

  if (orignalElement && (parentWDom ? parentWDom.type : newWDom.isRoot)) {
    // A portal being replaced, or replacing: one side is drawn in the
    // portal's target, not in the parent, so delete and add instead.
    if (
      !parentWDom ||
      orignalElement.nodeType === 11 ||
      checkPortalElement(newWDom) ||
      newWDom.tag === 'portal'
    ) {
      typeSortedReplace(newWDom);
    } else {
      const parentElement = findRealParentElement(parentWDom);
      const newElement = wDomToDom(newWDom);

      if (parentElement) {
        parentElement.replaceChild(newElement, orignalElement);
      }
      execMountedQueue();
    }
  }
};

const typeUpdate = (newWDom: WDom) => {
  if (newWDom.type === 't') {
    if (newWDom.el) {
      newWDom.el.nodeValue = String(newWDom.text);
    }
    return;
  }

  if (newWDom.el) {
    const { op: oldProps, props } = newWDom;
    updateProps(props, newWDom.el, oldProps, newWDom.tag);

    // Only an input that has (or just lost) a `value` prop is controlled:
    // the others keep what the user typed or picked (DC-24).
    if (
      newWDom.tag === 'input' &&
      ((props && 'value' in props) || (oldProps && 'value' in oldProps))
    ) {
      (newWDom.el as HTMLInputElement).value =
        props && props.value != null ? String(props.value) : '';
    }
  }

  updateChildren(newWDom);
  runUpdatedQueueFromWDom(newWDom);
};

/**
 * Process child updates. Loop parents with added/moved children are handled
 * in O(n): a left-to-right content pass (keeps lifecycle order), an LIS over
 * the matched original indices (oi, recorded by the diff phase) to pick the
 * children that can stay in place, and a right-to-left placement pass that
 * inserts only added children and non-LIS moves before a running anchor.
 */
const updateChildren = (newWDom: WDom) => {
  const children = newWDom.children || [];
  let last = -1;

  // Nothing added or replaced, and the matched children still in their
  // original order (oi rising): each is updated where it is, with no
  // placement pass. `last < (last = oi)` compares with the previous oi.
  if (
    newWDom.type !== 'l' ||
    children.every(
      ({ nr, oi }) =>
        nr !== 'A' && nr !== 'S' && (oi === undefined || last < (last = oi))
    )
  ) {
    children.forEach(item => {
      wDomUpdate(item);
      item.oi = undefined;
    });
    return;
  }

  // The matched children that keep their place: an LIS over their original
  // indexes (oi). Worked out before the content pass, because until the
  // placement pass a child that moves is still where it was, and so is the
  // old element of one replaced (S): neither may be the anchor for content
  // inserted meanwhile (moving), such as a kept row whose fragment changed.
  // An added child needs no such care: it has no element before the content
  // pass reaches it, and anchors are looked for after the child at hand.
  // Read up front: wDomUpdate clears oi on an unkeyed child matched by
  // position.
  const matchedIndexes: number[] = [];
  const oiSeq: number[] = [];

  // Replaced children, then the matched ones that move.
  const movers: WDom[] = [];
  let ordered = true;

  children.forEach((item, index) => {
    const oi = item.oi;
    const nr = item.nr;
    if (nr === 'S') {
      movers.push(item);
    } else if (nr !== 'A' && oi !== undefined) {
      if (oi < oiSeq[oiSeq.length - 1]) {
        ordered = false;
      }
      matchedIndexes.push(index);
      oiSeq.push(oi);
    }
  });

  // keep[i]: whether matched child i stays (unset when not matched).
  // Matched children still in their original order all stay, as in a redraw
  // that moves nothing: no LIS then. Only the children that move or are
  // added are flagged, so a long list's children are usually untouched.
  let keep: boolean[] | undefined;
  if (!ordered) {
    const lis: boolean[] = (keep = []);
    // Longest increasing subsequence positions (binary search, O(n log n)).
    // tails[k]: the position ending the smallest-tailed increasing run of
    // length k + 1. A value larger than the last tail just extends it.
    const tails: number[] = [];
    const prev: number[] = [];
    oiSeq.forEach((value, i) => {
      let lo = 0;
      let hi = tails.length;
      if (hi && oiSeq[tails[hi - 1]] < value) {
        lo = hi;
      } else {
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (oiSeq[tails[mid]] < value) lo = mid + 1;
          else hi = mid;
        }
      }
      prev[i] = lo ? tails[lo - 1] : -1;
      tails[lo] = i;
    });
    for (
      let last = tails[tails.length - 1];
      last !== undefined && last >= 0;
      last = prev[last]
    ) {
      lis[matchedIndexes[last]] = true;
    }
    matchedIndexes.forEach(
      i => lis[i] || ((lis[i] = false), movers.push(children[i]))
    );
  }

  // Content pass (left-to-right, keeps lifecycle order).
  // Added children are created here but inserted in the placement pass.
  const created: (HTMLElement | DocumentFragment | Text | undefined)[] = [];
  // Whether the placement pass is needed: a child moves, or one is created
  // before the trailing run.
  let place = !!keep;

  // The trailing run of added children (appended rows) is drawn into one
  // fragment, inserted in a single step after the content pass.
  let tail = children.length;
  while (
    tail > 0 &&
    (children[tail - 1].nr === 'A' || children[tail - 1].nr === 'S')
  ) {
    tail--;
  }
  const trailing = tail < children.length ? DF() : undefined;

  movers.forEach(item => moving.add(item));
  try {
    children.forEach((item, index) => {
      const nr = item.nr;

      if (nr === 'A' || nr === 'S') {
        if (nr === 'S') {
          typeDelete(item);
        }
        if (index < tail) {
          created[index] = wDomToDom(item);
          place = true;
        } else {
          const el: Node = wDomToDom(item, false, trailing);
          if (el !== trailing && item.tag !== 'portal') {
            trailing!.appendChild(el);
          }
        }
      } else {
        wDomUpdate(item);
      }
    });
  } finally {
    movers.forEach(item => moving.delete(item));
  }

  const parentEl = findRealParentElement(newWDom);
  const baseAnchor = newWDom.isRoot
    ? newWDom.ae
    : startFindNextBrotherElement(newWDom, getParent(newWDom));

  // (a null anchor makes insertBefore behave as appendChild).
  if (trailing && parentEl) {
    parentEl.insertBefore(trailing, baseAnchor || null);
  }

  if (place) {
    // Placement pass (right-to-left): insert added children and non-LIS
    // moves before a running anchor.
    let anchor =
      findChildFragmentNextElement(children.slice(tail)) || baseAnchor;

    for (let i = tail - 1; i >= 0; i--) {
      const item = children[i];
      if (parentEl && item.tag !== 'portal') {
        const el =
          created[i] ||
          (keep && keep[i] === false && getElementFromFragment(item));

        if (el) {
          parentEl.insertBefore(el, anchor || null);
        }
      }

      const first = findChildFragmentNextElement([item]);
      if (first) {
        anchor = first;
      }
    }
  }

  children.forEach(clearDiffMeta);
  execMountedQueue();
};

// Assigned, not deleted: `delete` changes the object's shape, which makes
// every later access to the node slower. nr goes back to 'N' (nothing to
// do), not undefined: a node that has it is drawn (see makeNewWDomTree).
const clearDiffMeta = (item: WDom) => {
  item.oi = item.oc = item.op = undefined;
  item.nr = 'N';
};

export const wDomUpdate = (newWDomTree: WDom) => {
  const { nr: needRerender } = newWDomTree;

  if (needRerender && needRerender !== 'N') {
    renderHandlers[needRerender](newWDomTree);
    clearDiffMeta(newWDomTree);
  }
};

const renderHandlers = {
  A: typeAdd,
  D: typeDelete,
  R: typeReplace,
  U: typeUpdate,
  S: typeSortedReplace,
  // A keyed item reaches here only as a component redrawing itself: it has
  // not moved, so it is updated in place. Re-inserting its nodes would blur a
  // focused input inside it or reload an iframe. Moves within a list are
  // placed by updateChildren.
  T: typeUpdate,
} as const;

const updateProps = (
  props?: Props,
  element?: HTMLElement | Element | DocumentFragment | Text,
  oldProps?: Props | null,
  tag?: string
) => {
  const originalProps = oldProps || {};
  // Only a tag with a dash names a custom element (a portal's element is
  // its target): the others skip reading the element for each prop set.
  const custom = !tag || tag === 'portal' || tag.includes('-');

  for (const dataKey in props) {
    const dataValue: unknown = props[dataKey];

    if (dataValue === originalProps[dataKey]) {
      continue;
    }

    // An event key starts with "on", so it is none of the keys below.
    if (checkEventKey(dataKey)) {
      updateEvent(
        element as HTMLElement,
        dataKey,
        dataValue as (e: Event) => void,
        originalProps[dataKey] as (e: Event) => void
      );
    } else {
      if (dataKey === 'key') {
        // Do nothing
      } else if (dataKey === 'portal' && isObject(dataValue)) {
        // Do nothing
      } else if (dataKey === 'innerHTML' && typeof dataValue === 'string') {
        (element as HTMLElement).innerHTML = dataValue;
      } else if (dataKey === 'style' && isObject(dataValue)) {
        updateStyle(
          dataValue as Record<string, string>,
          isObject(originalProps.style)
            ? (originalProps.style as Record<string, string>)
            : undefined,
          element
        );
      } else if (dataKey === 'ref' && isObject(dataValue)) {
        dataValue.value = element;
      } else if (dataKey) {
        if (dataKey !== 'type' && hasAccessorMethods(element, dataKey)) {
          (element as HTMLElement & Record<string, unknown>)[dataKey] =
            dataValue;
        } else {
          (element as Element).setAttribute(
            dataKey === 'className' ? 'class' : dataKey,
            dataValue as string
          );
          // Keep the real value too: once defined, the element absorbs own
          // properties through its accessors, so an object or `false` is not
          // left as the attribute string (B-3).
          // Only keys HTMLElement lacks: `textContent` or `offsetWidth` would
          // run a DOM setter or throw.
          if (
            custom &&
            isPendingCustomElement(element) &&
            !(dataKey in HTMLElement.prototype)
          ) {
            (element as HTMLElement & Record<string, unknown>)[dataKey] =
              dataValue;
          }
        }
      }
    }
  }

  // Props that are gone. The previous props object is left as it was: it may
  // be the caller's own object.
  for (const dataKey in originalProps) {
    if (props && hasEnumerableProp(props, dataKey)) {
      continue;
    }

    if (checkEventKey(dataKey)) {
      updateEvent(
        element as HTMLElement,
        dataKey,
        undefined,
        originalProps[dataKey] as (e: Event) => void
      );
      continue;
    }

    (element as HTMLElement).removeAttribute(dataKey);
    // A prop that went in as a custom element property is unset there too
    // (B-4). Not upgraded yet: drop the value kept for it (B-3); `delete`
    // never touches an inherited DOM property such as `title`. Upgraded:
    // only through the element's own accessors, never built-in ones such as
    // input.value, where `undefined` would read as "undefined".
    if (isPendingCustomElement(element)) {
      delete (element as HTMLElement & Record<string, unknown>)[dataKey];
    } else if (
      (element as Element).localName.includes('-') &&
      hasAccessorMethods(element, dataKey)
    ) {
      (element as HTMLElement & Record<string, unknown>)[dataKey] = undefined;
    }
  }
};

// `into`: the element a fragment, list or component node draws its children
// straight into (its parent's), instead of a DocumentFragment of its own.
const wDomToDom = (
  wDom: WDom,
  isHydration?: boolean,
  into?: HTMLElement | Element | DocumentFragment | Text
): HTMLElement => {
  let element: HTMLElement | Element | DocumentFragment | Text | undefined;
  const { type, tag, text, props, children = [] } = wDom;
  const isVirtualType = checkVirtualType(type);
  const direct = !isHydration && isVirtualType && into;

  runWDomCallbacksFromWDom(wDom);

  if (!isHydration) {
    if (!type || isVirtualType) {
      element = direct || DF();
    } else if (type === 'e' && tag) {
      // element
      if (tag === 'portal' && props && props.portal) {
        element = props.portal as HTMLElement;
      } else {
        const parent = (
          into && into.nodeType === 1
            ? into
            : wDom.we || findRealParentElement(getParent(wDom))
        ) as Element | undefined;
        element =
          tag === 'svg' ||
          (parent &&
            parent.namespaceURI === svgNamespace &&
            !['foreignObject', 'desc', 'title'].includes(parent.localName))
            ? document.createElementNS(svgNamespace, tag)
            : document.createElement(tag);
      }
    } else if (type === 't' && checkExisty(text)) {
      // text node
      element = document.createTextNode(String(text));
    } else {
      throw Error('Invalid wDom');
    }

    wDom.el = (
      direct ? sharedFragment || (sharedFragment = DF()) : element
    ) as HTMLElement;
  } else {
    element = wDom.el;
  }

  // The parent is not attached to the document yet, so children can be
  // appended directly (no intermediate fragment allocation).
  const getChildParent = makeParentGetter(wDom);
  children.forEach((childItem: WDom, index: number) => {
    // A child already drawn elsewhere (nr 'N': the same node twice, a
    // hoisted constant in several components) is drawn here as its own copy.
    // The children of an added subtree come from a diff, which copied those
    // already (nr 'A'). Drawn, the child gets nr 'N' (see makeNewWDomTree).
    if (childItem.nr === 'N' && !isHydration) {
      const copy = cloneWDom(childItem);
      childItem = children[index] = 'resolve' in copy ? copy.resolve() : copy;
    }
    // h() may have assigned a shared node to a later parent already. The
    // first occurrence needs its actual owner too, not only the copies.
    childItem.getParent = getChildParent;
    childItem.nr = 'N';
    if (childItem.type) {
      const childElement = wDomToDom(childItem, isHydration, element);
      if (
        childItem.tag !== 'portal' &&
        !isHydration &&
        element &&
        childElement !== element
      ) {
        element.appendChild(childElement);
      }
    }
  });

  updateProps(props, element, null, tag);

  addMountedQueue(wDom);

  return element as HTMLElement;
};

export const updateEvent = (
  element: HTMLElement,
  eventKey: string,
  newEventHandler: ((e: Event) => void) | undefined,
  oldEventHandler: (e: Event) => void
) => {
  const eventName = eventKey.slice(2).toLowerCase();

  if (oldEventHandler !== newEventHandler) {
    if (oldEventHandler) {
      element.removeEventListener(eventName, oldEventHandler);
    }

    if (newEventHandler) {
      element.addEventListener(eventName, newEventHandler);
    }
  }
};

const updateStyle = (
  style: Record<string, string>,
  oldStyle: Record<string, string> | undefined,
  element?: HTMLElement | Element | DocumentFragment | Text
) => {
  if (!(element instanceof HTMLElement)) return;

  const styleProxy = element.style as unknown as Record<string, string>;

  for (const k in oldStyle) {
    if (!(k in style)) styleProxy[k] = '';
  }

  for (const k in style) {
    styleProxy[k] = style[k];
  }
};

const findRealParentElement = (
  vDom?: WDom
): HTMLElement | DocumentFragment | Text | undefined =>
  vDom &&
  (checkVirtualType(vDom.type)
    ? vDom.isRoot
      ? vDom.we
      : findRealParentElement(getParent(vDom))
    : (vDom.el as HTMLElement));
