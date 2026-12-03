import {
  createDomElement,
  namespaceForChildren,
  parentNamespace,
} from '@/utils/domNamespace';
import { WDom, Props } from '@/types';
import {
  checkStyleData,
  checkRefData,
  checkExisty,
  checkVirtualType,
  hasAccessorMethods,
  isPendingCustomElement,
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

/**
 * Elements built during the BUILD phase, waiting for their commit (D7).
 *
 * Phase 8 measured where a unit's time goes: on a creation-heavy render 71% of
 * the commit is `wDomToDom`, which only allocates detached nodes. Doing it in
 * the build makes that share interruptible; the commit is then left with the
 * part that really is atomic — putting the nodes in the document.
 *
 * A WeakMap rather than a field on the node: `WDom` lives in the frozen base
 * core and cannot be widened (P1, same reason as DC-19). Abandoning a build
 * needs no cleanup — nothing takes the entry, the recorded callbacks never run,
 * and both the entry and the elements are collected.
 */
/**
 * Recorded instead of run while an element tree is built early.
 *
 * Node references, not thunks: a 10,000 row create walks ~20,000 nodes and two
 * closures each is a measurable tax the base core does not pay. Replaying keeps
 * each list's own order — the two lists do not have to interleave the way they
 * did originally, because `addMountedQueue` only appends to a queue that is
 * flushed later and nothing can observe it in between.
 */
type Prepared = { el: HTMLElement; ready: WDom[]; mounted: WDom[] };

const preparedDom = new WeakMap<WDom, Prepared>();

/** Builds a new subtree's elements ahead of time. Nothing observable happens. */
export const prepareDom = (wDom: WDom) => {
  // `wDomToDom` claims `el` for the node it builds. On a replace the OLD element
  // still has to be findable at commit — `typeReplace` reads it as the node to
  // swap out and `typeDelete` as the node to remove — so it is put back here and
  // handed over only when the commit takes the prepared one.
  const previousEl = wDom.el;
  const ready: WDom[] = [];
  const mounted: WDom[] = [];
  const record: Recorder = { ready, mounted };
  const el = wDomToDom(wDom, false, record);

  wDom.el = previousEl;
  // Portal hosts are external, so creation of a subtree containing one must
  // wait for commit. An abandoned build must not append content or listeners.
  if (!record.hasPortal) {
    preparedDom.set(wDom, { el, ready, mounted });
  }
};

/**
 * Claims a prepared subtree and runs what its creation deferred.
 *
 * Called from exactly where `wDomToDom` used to be called, so the deferred
 * callbacks land at the same point in the commit as before.
 */
/**
 * An insertion anchor is only usable if it is actually a child of the parent.
 *
 * Since elements are built during the build phase (D7), a sibling that has not
 * been committed yet already HAS an element — one that is not in the document.
 * The anchor search skips such elements (see startFindNextBrotherElement);
 * this stays as a guard so `insertBefore` never throws NotFoundError.
 */
const anchorIn = (parentEl: Node, node?: unknown) =>
  node && (node as Node).parentNode === parentEl ? (node as Node) : null;

const takeDom = (wDom: WDom) => {
  const prepared = preparedDom.get(wDom);

  if (!prepared) {
    return undefined;
  }

  preparedDom.delete(wDom);
  wDom.el = prepared.el;
  prepared.ready.forEach(runWDomCallbacksFromWDom);
  prepared.mounted.forEach(addMountedQueue);

  return prepared.el;
};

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

  if (afterElement) wDom.ae = afterElement;
  if (afterElement || !isHydration) insertRoot(wDom, Dom);

  execMountedQueue();

  return () => {
    const compData = componentMap.get(wDom.compProps || {});
    const comp = (compData && compData.vd.value) || wDom;
    runUnmountQueueFromWDom(comp);
    rootDelete(comp);
  };
};

const rootDelete = (newWDom: WDom) =>
  deleteRealDom(newWDom, newWDom.we as HTMLElement);

export const typeDelete = (newWDom: WDom) => {
  const parentWDom = getParent(newWDom);
  const parentElement = newWDom.isRoot
    ? newWDom.we
    : parentWDom
      ? findRealParentElement(parentWDom)
      : undefined;

  if (parentElement) {
    deleteRealDom(newWDom, parentElement as HTMLElement);
  }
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
  const items = (newWDom && newWDom.oc) || (newWDom && newWDom.children) || [];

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
  if (!newElement) {
    newElement = (takeDom(newWDom) || wDomToDom(newWDom)) as HTMLElement;
  }

  const parentWDom = getParent(newWDom);
  if (!parentWDom || !parentWDom.type) {
    if (
      newWDom.isRoot &&
      newWDom.we &&
      newElement &&
      newWDom.tag !== 'portal'
    ) {
      insertRoot(newWDom, newElement);
    }
    return;
  }

  const parentEl = findRealParentElement(parentWDom);
  // Children added or moved inside a loop are placed by updateChildren, so
  // anything that reaches here (e.g. a replaced fragment or component in an
  // unkeyed loop) goes right before its own next sibling.
  const nextEl = startFindNextBrotherElement(newWDom, parentWDom, parentEl);

  if (newElement && parentEl) {
    if (newWDom.tag !== 'portal') {
      parentEl.insertBefore(newElement, anchorIn(parentEl, nextEl));
    }
  }
};

const getElementFromFragment = (newWDom: WDom) => {
  if (checkVirtualType(newWDom.type)) {
    return ((newWDom && newWDom.children) || []).reduce((acc, item) => {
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

/**
 * `parentEl` limits the search to elements already in that parent. A sibling
 * added in this same update has its element built ahead (D7) but not yet
 * committed; it is skipped, so the search goes on to the next sibling that is
 * in the document, as in the base core where that element does not exist yet.
 */
const startFindNextBrotherElement = (
  wDom: WDom,
  parentWDom: WDom,
  parentEl?: Node
): HTMLElement | DocumentFragment | Text | undefined => {
  const brothers = parentWDom.children || [];
  const index = brothers.indexOf(wDom);
  const nextIndex = index + 1;
  const candidiateBrothers = brothers.slice(nextIndex);

  const finedNextEl = findChildFragmentNextElement(
    candidiateBrothers,
    parentEl
  );
  const parentType = parentWDom.type || '';

  if (finedNextEl) {
    return finedNextEl;
  }

  if (!parentWDom.isRoot && checkVirtualType(parentType)) {
    return startFindNextBrotherElement(
      parentWDom,
      getParent(parentWDom),
      parentEl
    );
  } else if (
    parentWDom.isRoot &&
    checkVirtualType(parentType) &&
    parentWDom.ae
  ) {
    return parentWDom.ae;
  }

  return undefined;
};

// Children of a list being updated that move or are added: until its
// placement pass they are not where they will be, so they are no anchor for
// content inserted meanwhile. Kept here rather than as a flag on the node,
// which would give the nodes that get it another shape.
const moving = new Set<WDom>();

const findChildFragmentNextElement = (
  candidiateBrothers: WDom[],
  parentEl?: Node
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
        const found = findChildFragmentNextElement(
          bItem.children || [],
          parentEl
        );
        if (found) return found;
      }
      if (
        el &&
        el.nodeType !== 11 &&
        (!parentEl || el.parentNode === parentEl)
      ) {
        return el;
      }
      return targetEl;
    },
    undefined
  );

const typeReplace = (newWDom: WDom) => {
  const parentWDom = getParent(newWDom);
  const orignalElement = newWDom.el;

  if (newWDom.isRoot && !parentWDom && orignalElement) {
    typeSortedReplace(newWDom);
    return;
  }

  if (parentWDom && parentWDom.type && orignalElement) {
    // A portal being replaced, or replacing: one side is drawn in the
    // portal's target, not in the parent, so delete and add instead.
    if (
      orignalElement.nodeType === 11 ||
      checkPortalElement(newWDom) ||
      newWDom.tag === 'portal'
    ) {
      typeSortedReplace(newWDom);
    } else {
      const parentElement = findRealParentElement(parentWDom);
      const newElement = takeDom(newWDom) || wDomToDom(newWDom);

      if (parentElement) {
        parentElement.replaceChild(newElement, orignalElement);
      }
    }
  }
};

const typeUpdate = (newWDom: WDom) => {
  if (newWDom.type === 't') {
    updateText(newWDom);
    return;
  }

  if (newWDom.el) {
    const { op: oldProps, props } = newWDom;
    updateProps(props, newWDom.el, oldProps);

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
  let needPlace = false;

  if (newWDom.type === 'l') {
    for (const item of children) {
      if ('ATS'.includes(item.nr as string) || item.oi !== undefined) {
        needPlace = true;
        break;
      }
    }
  }

  if (!needPlace) {
    children.forEach(childItem => wDomUpdate(childItem));
    return;
  }

  // The matched children that keep their place: an LIS over their original
  // indexes (oi). Worked out before the content pass, because until the
  // placement pass a child that moves is still where it was and an added
  // one is not in the document: neither may be the anchor for content
  // inserted meanwhile (mv), such as a kept row whose fragment changed.
  // Read up front: wDomUpdate clears oi on an unkeyed child matched by
  // position.
  const matchedIndexes: number[] = [];
  const oiSeq: number[] = [];

  // Added children, then the matched ones that move.
  const movers: WDom[] = [];
  let ordered = true;

  children.forEach((item, index) => {
    const oi = item.oi;
    if (item.nr === 'A' || item.nr === 'S') {
      movers.push(item);
    } else if (oi !== undefined) {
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
    matchedIndexes.forEach(i => (lis[i] = false));
    getLisPositions(oiSeq).forEach(pos => (lis[matchedIndexes[pos]] = true));
    matchedIndexes.forEach(i => lis[i] || movers.push(children[i]));
  }

  // Content pass (left-to-right, keeps lifecycle order).
  // Added children are created here but inserted in the placement pass.
  const created: (HTMLElement | DocumentFragment | Text | undefined)[] = [];
  let createdCount = 0;

  movers.forEach(item => moving.add(item));
  try {
    children.forEach((item, index) => {
      const nr = item.nr;

      if (nr === 'A' || nr === 'S') {
        if (nr === 'S') {
          typeDelete(item);
        }
        created[index] = takeDom(item) || wDomToDom(item);
        createdCount++;
      } else if (nr === 'T') {
        typeUpdate(item);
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
    : startFindNextBrotherElement(newWDom, getParent(newWDom), parentEl);

  // Fast-append the trailing run of added children in order
  // (a null anchor makes insertBefore behave as appendChild).
  let tail = children.length;
  while (tail > 0 && created[tail - 1] !== undefined) {
    tail--;
  }

  for (let i = tail; i < children.length; i++) {
    const el = created[i];

    if (el && parentEl && children[i].tag !== 'portal') {
      parentEl.insertBefore(el, anchorIn(parentEl, baseAnchor));
    }
  }

  if (keep || createdCount > children.length - tail) {
    // Placement pass (right-to-left): insert added children and non-LIS
    // moves before a running anchor.
    let anchor =
      findChildFragmentNextElement(children.slice(tail), parentEl) ||
      baseAnchor;

    for (let i = tail - 1; i >= 0; i--) {
      const item = children[i];
      const isNew = created[i] !== undefined;
      const needMove = !!keep && keep[i] === false;

      if ((isNew || needMove) && parentEl && item.tag !== 'portal') {
        const el = isNew ? created[i] : getElementFromFragment(item);

        if (el) {
          parentEl.insertBefore(el, anchorIn(parentEl, anchor));
        }
      }

      const first = findChildFragmentNextElement([item], parentEl);
      if (first) {
        anchor = first;
      }
    }
  }

  children.forEach(clearDiffMeta);
};

// Assigned, not deleted: `delete` changes the object's shape, which makes
// every later access to the node slower. nr goes back to 'N' (nothing to
// do), not undefined: a node that has it is drawn (see makeNewWDomTree).
const clearDiffMeta = (item: WDom) => {
  item.oi = item.oc = item.op = undefined;
  item.nr = 'N';
};

/**
 * Longest increasing subsequence positions (binary search, O(n log n)).
 * Returns the positions in seq that form the LIS.
 */
const getLisPositions = (seq: number[]) => {
  const result: number[] = [];

  if (!seq.length) {
    return result;
  }

  const prev = new Array(seq.length);
  result.push(0);

  for (let i = 1; i < seq.length; i++) {
    const value = seq[i];

    if (seq[result[result.length - 1]] < value) {
      prev[i] = result[result.length - 1];
      result.push(i);
      continue;
    }

    let lo = 0;
    let hi = result.length - 1;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (seq[result[mid]] < value) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }

    if (value < seq[result[lo]]) {
      if (lo > 0) {
        prev[i] = result[lo - 1];
      }
      result[lo] = i;
    }
  }

  let i = result.length;
  let last = result[i - 1];
  while (i-- > 0) {
    result[i] = last;
    last = prev[last];
  }

  return result;
};

export const wDomUpdate = (newWDomTree: WDom) => {
  const { nr: needRerender } = newWDomTree;

  if (needRerender !== undefined && needRerender !== 'N') {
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

const updateText = (newWDom: WDom) => {
  if (newWDom.el) {
    newWDom.el.nodeValue = String(newWDom.text);
  }
};

const updateProps = (
  props?: Props,
  element?: HTMLElement | Element | DocumentFragment | Text,
  oldProps?: Props | null,
  isHydration?: boolean
) => {
  const originalProps = oldProps || {};

  for (const dataKey in props) {
    const dataValue: unknown = props[dataKey];

    if (dataValue === originalProps[dataKey]) {
      continue;
    }

    const isEvent = dataKey[0] === 'o' && dataKey[1] === 'n';

    if (isHydration && isEvent) {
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
      } else if (checkStyleData(dataKey, dataValue)) {
        updateStyle(
          dataValue,
          checkStyleData(dataKey, originalProps.style)
            ? originalProps.style
            : {},
          element
        );
      } else if (checkRefData(dataKey, dataValue)) {
        dataValue.value = element;
      } else if (isEvent) {
        updateEvent(
          element as HTMLElement,
          dataKey,
          dataValue as (e: Event) => void,
          originalProps[dataKey] as (e: Event) => void
        );
      } else if (dataKey) {
        if (dataKey !== 'type' && hasAccessorMethods(element, dataKey)) {
          (element as HTMLElement & Record<string, unknown>)[dataKey] =
            dataValue;
        } else {
          setAttr(
            dataKey === 'className' ? 'class' : dataKey,
            element as HTMLElement,
            dataValue as string
          );
          // Keep the real value too: once defined, the element absorbs own
          // properties through its accessors, so an object or `false` is not
          // left as the attribute string (B-3).
          // Only keys HTMLElement lacks: `textContent` or `offsetWidth` would
          // run a DOM setter or throw.
          if (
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

    if (dataKey[0] === 'o' && dataKey[1] === 'n') {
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

const setAttr = (k: string, el: HTMLElement, v: string) =>
  el.setAttribute(k, v);

type Recorder = { ready: WDom[]; mounted: WDom[]; hasPortal?: boolean };

const wDomToDom = (
  wDom: WDom,
  isHydration?: boolean,
  record?: Recorder,
  namespace = parentNamespace(wDom)
): HTMLElement => {
  let element;
  const { type, tag, text, props, children = [] } = wDom;
  const isVirtualType = checkVirtualType(type);

  if (record && tag === 'portal') {
    record.hasPortal = true;
    return props?.portal as HTMLElement;
  }

  // With a collector the two observable parts — the user's `mountReadyCallback`
  // and the mount queue entry — are recorded instead of run, so that creating
  // the elements early (during the build, D7) stays unobservable. They are
  // replayed at exactly the commit point that used to call this function, which
  // is what keeps the order identical to the base core.
  // Only component nodes carry these — both callees no-op without a `compKey`.
  // A 10,000 row list of plain elements therefore records nothing at all.
  if (record) {
    if (wDom.compKey) {
      record.ready.push(wDom);
    }
  } else {
    runWDomCallbacksFromWDom(wDom);
  }

  if (!isHydration) {
    if (!type) {
      element = DF();
    } else if (isVirtualType) {
      element = DF();
    } else if (type === 'e' && tag) {
      // element
      if (tag === 'portal' && props && props.portal) {
        element = props.portal as HTMLElement;
      } else {
        element = createDomElement(tag, namespace);
      }
    } else if (type === 't' && checkExisty(text)) {
      // text node
      element = document.createTextNode(String(text));
    } else {
      throw Error('Invalid wDom');
    }

    wDom.el = element as HTMLElement;
  } else {
    element = wDom.el;
  }

  wDomChildrenToDom(
    wDom,
    children,
    element,
    isHydration,
    record,
    namespaceForChildren(element, namespace)
  );

  updateProps(props, element, null, isHydration);

  if (record) {
    if (wDom.compKey) {
      record.mounted.push(wDom);
    }
  } else {
    addMountedQueue(wDom);
  }

  return element as HTMLElement;
};

const wDomChildrenToDom = (
  wDom: WDom,
  children: WDom[],
  parentElement?: HTMLElement | Element | DocumentFragment | Text,
  isHydration?: boolean,
  record?: Recorder,
  namespace: string | null = null
) => {
  // The parent is not attached to the document yet, so children can be
  // appended directly (no intermediate fragment allocation).
  const getParent = makeParentGetter(wDom);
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
    childItem.getParent = getParent;
    childItem.nr = 'N';
    if (childItem.type) {
      const childElement = wDomToDom(childItem, isHydration, record, namespace);
      if (childItem.tag !== 'portal' && !isHydration && parentElement) {
        parentElement.appendChild(childElement);
      }
    }
  });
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
  oldStyle: Record<string, string>,
  element?: HTMLElement | Element | DocumentFragment | Text
) => {
  const orig = { ...oldStyle };
  const htmlElement = element instanceof HTMLElement ? element : null;
  const cssStyle = htmlElement?.style;

  if (!cssStyle) return;

  const styleProxy = cssStyle as unknown as Record<string, string>;

  for (const k in style) {
    styleProxy[k] = style[k];
    delete orig[k];
  }

  for (const k in orig) {
    styleProxy[k] = '';
  }
};

const findRealParentElement = (
  vDom: WDom
): HTMLElement | DocumentFragment | Text | undefined => {
  const isVirtualType = checkVirtualType(vDom.type);
  if (vDom.isRoot && isVirtualType) {
    return vDom.we;
  }

  if (!isVirtualType) {
    return vDom.el as HTMLElement;
  }

  return findRealParentElement(getParent(vDom));
};
