import { WDom, TagFunctionResolver, RenderType } from '@/types';
import {
  getKey,
  checkExistyKey,
  checkExisty,
  checkKeyedChildren,
} from '@/utils/predicator';
import { getParent, makeParentGetter, keys, isEnumerableProp } from '@/utils';
import { typeDeleteUnused } from '@/render';
import { cloneWDom, copyResolver } from '@/wDom';
import { runUnmountQueueFromWDom } from '@/hook/internal/unmount';

/**
 * Changes to the previous tree and to the screen wait until the whole diff
 * has succeeded (docs/render-error-recovery O1): a component that throws
 * leaves both as they were, so the next redraw starts from a sound tree.
 * `ops` (unmounts and removed keyed rows, rare) keeps the walk order; the
 * retired originals are marked after them.
 */
export const ops: (() => void)[] = [];
const retired: WDom[] = [];

export const commitDiff = () => {
  ops.forEach(op => op());
  retired.forEach(wDom => {
    wDom.il = true;
    if (wDom.ctor) wDom.children = undefined;
  });
};

export const abandonDiff = () => {
  ops.length = retired.length = 0;
};

export let errParent: (() => WDom | undefined) | undefined;

const isSameWDom = (n: WDom | TagFunctionResolver, o?: WDom): boolean => {
  if (!o) return false;
  if ('resolve' in n) return n.ctor === o.ctor;
  const type = n.type;
  if (type !== o.type) return false;
  if (!type || type === 't') return true;
  if (type === 'l' && checkKeyedChildren(n) && checkKeyedChildren(o)) {
    return true;
  }
  return (
    // A component's node is a one-child fragment too: never update it in
    // place as a plain fragment, or the component is never unmounted, nor
    // update a plain fragment with one, or it is never mounted.
    (type === 'e' ? o.tag === n.tag : type !== 'f' || (!o.ctor && !n.ctor)) &&
    !!o.children &&
    o.children.length === (n.children && n.children.length)
  );
};

/**
 * The starting point of the diffing process between the original virtual DOM and the new virtual DOM for re-rendering.
 */
export const makeNewWDomTree = (
  newWDom: WDom | TagFunctionResolver,
  originalWDom?: WDom,
  parentGetter?: () => WDom | undefined
) => {
  // The same drawn node in the same place (a row a cache handed back):
  // nothing to compare or update. An empty one still goes to deletion.
  if (newWDom === originalWDom && originalWDom!.type) {
    originalWDom!.nr = 'N';
    originalWDom!.getParent = parentGetter;
    return originalWDom!;
  }

  // Already drawn or taken by a diff (it has nr, 'N' once drawn): the node
  // belongs to another place, so this place draws a copy. The same node in the same place is still left
  // alone as unchanged. A component made without a diff and not drawn yet
  // (in a new component's output, or a hoisted <Comp />) is drawn as it is:
  // a copy would be a second instance, leaving the one already set up behind.
  if (newWDom !== originalWDom && (newWDom as WDom).nr) {
    newWDom = cloneWDom(newWDom as WDom);
  }

  return remakeNewWDom(
    newWDom,
    isSameWDom(newWDom, originalWDom),
    originalWDom,
    parentGetter
  );
};

/**
 * Create a new virtual DOM after comparing with the previous virtual DOM
 */
const remakeNewWDom = (
  newWDom: WDom | TagFunctionResolver,
  isSameType: boolean,
  originalWDom?: WDom,
  parentGetter?: () => WDom | undefined
) => {
  errParent = parentGetter;
  // A component description is run against its instance, or resolved into a
  // new one; a plain node is taken as it is.
  let remakeWDom: WDom;
  if ('resolve' in newWDom) {
    if (isSameType && originalWDom) {
      // Keep the existing component node while syncing props/children in place
      // so shared closure/slot references stay stable across updates.
      const { compProps: props, compChild: children } = originalWDom;
      const { props: infoProps, children: infoChidren } = newWDom;
      if (props && infoProps !== props) {
        // Only the keys that are gone: deleting and re-adding every key on every
        // render changes the object's shape each time.
        const next = infoProps || {};
        keys(props).forEach(
          key => isEnumerableProp(next, key) || delete props[key]
        );
        keys(next).forEach(key => (props[key] = next[key]));
      }
      if (children && infoChidren && children !== infoChidren) {
        children.splice(0, children.length, ...infoChidren);
      }
      remakeWDom = (originalWDom.reRender && originalWDom.reRender()) as WDom;
    } else {
      // Resolved before (children a component draws again somewhere else):
      // the first instance owns its props, which are also its key, so the
      // new instance is made from a copy.
      remakeWDom = (
        newWDom.rd ? copyResolver(newWDom) : ((newWDom.rd = true), newWDom)
      ).resolve();
    }
  } else {
    remakeWDom = newWDom;
  }
  remakeWDom.getParent = parentGetter;

  const parent = originalWDom && getParent(originalWDom);
  const isKeyChecked =
    !remakeWDom.isRoot &&
    parent &&
    parent.type === 'l' &&
    checkExistyKey(remakeWDom);
  const needRerender: RenderType = !remakeWDom.type
    ? 'D'
    : remakeWDom === originalWDom ||
        (isSameType &&
          remakeWDom.type === 't' &&
          remakeWDom.text === (originalWDom as WDom).text)
      ? 'N'
      : !(originalWDom && originalWDom.type)
        ? 'A'
        : isSameType
          ? isKeyChecked
            ? 'T'
            : 'U'
          : isKeyChecked
            ? 'S'
            : 'R';
  const isNoting = needRerender === 'N';

  if (!isNoting) {
    remakeWDom.children =
      isSameType && originalWDom
        ? remakeChildrenForUpdate(remakeWDom, originalWDom)
        : remakeChildrenForAdd(remakeWDom);
  }

  // NOTE: short-key metadata (nr = needRerender) keeps bundle size down
  remakeWDom.nr = needRerender;

  // What the new node takes over from the original.
  if (needRerender !== 'A' && originalWDom) {
    remakeWDom.el = originalWDom.el;
  }

  if (needRerender === 'D' || needRerender === 'R' || needRerender === 'S') {
    if (originalWDom) {
      ops.push(runUnmountQueueFromWDom.bind(0, originalWDom));
    }
    remakeWDom.oc = originalWDom && originalWDom.children;
  }

  remakeWDom.op = originalWDom && originalWDom.props;

  // A retired node keeps its children: it may be a hoisted constant the
  // caller draws again later, which is then copied from them. A component's
  // node is copied from its description instead (cloneWDom), so it lets go
  // of its previous output: otherwise every row a list redraws keeps its old
  // subtree reachable, for the GC to copy, until the whole redraw is done.
  if (!isNoting && originalWDom) {
    retired.push(originalWDom);
  }
  return remakeWDom;
};

/**
 * Recursive handling for the creation of a new virtual DOM. Kept apart from
 * the update below: one function for both made creating 1,000 rows 6% slower.
 */
const remakeChildrenForAdd = (newWDom: WDom) => {
  const getParent = makeParentGetter(newWDom);

  return (newWDom.children || []).map((item: WDom) =>
    makeNewWDomTree(item, undefined, getParent)
  );
};

/**
 * A list whose keys were proved unique (all its children matched ones of a
 * unique list) pairs children by position while their keys agree, as in a
 * redraw that moves nothing: only the first mismatch builds the key map, of
 * the originals not taken yet. With unique keys that is the same pairing as
 * the map's (the first original with the key wins).
 */
const uniqueKeys = new WeakSet<WDom>();

/**
 * Recursive handling for updates, not additions.
 * Uses key-based diffing for loops (recording original index `oi` for LIS
 * placement), index-based for others.
 */
const remakeChildrenForUpdate = (newWDom: WDom, originalWDom: WDom) => {
  const origChildren = originalWDom.children || [];
  const getParent = makeParentGetter(newWDom);

  if (newWDom.type !== 'l' || !checkKeyedChildren(newWDom)) {
    return (newWDom.children || []).map((item: WDom, index: number) =>
      makeNewWDomTree(item, origChildren[index], getParent)
    );
  }

  const used: boolean[] = [];
  let unique = uniqueKeys.has(originalWDom);
  let keyMap: Map<unknown, number> | undefined;
  let matched = 0;
  const makeKeyMap = () => {
    keyMap = new Map<unknown, number>();
    origChildren.forEach((item, index) => {
      const key = getKey(item);
      if (!used[index] && checkExisty(key)) {
        keyMap!.has(key) ? (unique = false) : keyMap!.set(key, index);
      }
    });
  };

  if (!unique) {
    unique = true;
    makeKeyMap();
  }

  const remaked = (newWDom.children || []).map((item, index) => {
    const key = getKey(item);
    const atIndex = origChildren[index];
    let origIndex: number | undefined;

    if (!checkExisty(key)) {
      // Unkeyed items among keyed ones (a hidden row's null, a nested array)
      // pair with the unkeyed original at the same index, as in React.
      if (!checkExistyKey(atIndex)) {
        origIndex = index;
      }
    } else if (!keyMap && atIndex && getKey(atIndex) === key) {
      origIndex = index;
    } else {
      keyMap || makeKeyMap();
      origIndex = keyMap!.get(key);
      keyMap!.delete(key);
    }

    const original = origChildren[origIndex!];
    const child = makeNewWDomTree(item, original, getParent);
    if (original) {
      used[origIndex!] = true;
      matched++;
      child.oi = origIndex;
    }

    return child;
  });

  if (unique && matched === remaked.length) {
    uniqueKeys.add(newWDom);
  }

  // Originals left unmatched, including ones whose key was already taken
  // (no key, or a duplicate) and so never made it into keyMap.
  if (matched < origChildren.length) {
    const unused = origChildren.filter((_item, index) => !used[index]);
    ops.push(typeDeleteUnused.bind(0, unused, originalWDom));
  }

  return remaked;
};
