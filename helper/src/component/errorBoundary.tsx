import {
  Fragment,
  h,
  mount,
  mountCallback,
  getComponentKey,
  componentUpdate,
  disposeComponentEntry,
  onRenderError,
} from 'lithent';
import type {
  CompKey,
  MiddleStateWDom,
  RenderErrorHook,
  TagFunctionResolver,
  WDom,
} from 'lithent';

export type ErrorBoundaryProps = {
  fallback: (error: unknown, reset: () => void) => MiddleStateWDom;
  onError?: (error: unknown) => void;
  /** When any entry changes (Object.is), a tripped boundary resets and renders its new children. */
  resetKeys?: readonly unknown[];
};

const sameResetKeys = (
  a: readonly unknown[] | undefined,
  b: readonly unknown[] | undefined
) =>
  a === b ||
  (!!a &&
    !!b &&
    a.length === b.length &&
    a.every((value, i) => Object.is(value, b[i])));

type BoundaryPhase = 'ok' | 'catching' | 'fallback';

type BoundaryEntry = {
  getPhase: () => BoundaryPhase;
  setError: (error: unknown) => void;
};

const boundaries = new WeakMap<CompKey, BoundaryEntry>();
const failed: [WDom, unknown][] = [];
let pending: [WDom, unknown] | undefined;

const hasAncestorKey = (node: WDom | undefined, key: CompKey | undefined) => {
  if (!key) return false;
  let cur = node;
  while (cur) {
    if (cur.compKey === key) return true;
    cur = cur.getParent?.();
  }
  return false;
};

const isDescendantOfAny = (node: WDom, roots: WDom[]) => {
  let cur: WDom | undefined = node;
  while (cur) {
    if (roots.indexOf(cur) !== -1) return true;
    cur = cur.getParent?.();
  }
  return false;
};

const restorePlaceholder = (node: WDom, children: WDom[]) => {
  if (!node.rs) return;
  const directIdx = children.indexOf(node);
  if (directIdx !== -1) {
    children[directIdx] = node.rs as unknown as WDom;
    return;
  }
  const siblings = node.getParent?.()?.children;
  if (siblings) {
    const idx = siblings.indexOf(node);
    if (idx !== -1) {
      siblings[idx] = node.rs as unknown as WDom;
    }
  }
};

const claimFirstBuildError = (children: WDom[]): [unknown] | undefined => {
  if (!failed.length) return undefined;

  let firstError: [unknown] | undefined;
  let write = 0;

  for (let i = 0; i < failed.length; i++) {
    const entry = failed[i];
    if (isDescendantOfAny(entry[0], children)) {
      restorePlaceholder(entry[0], children);
      if (!firstError) {
        firstError = [entry[1]];
      }
    } else {
      failed[write++] = entry;
    }
  }

  failed.length = write;
  return firstError;
};

const findRedrawTarget = (boundaryNode: WDom, startWDom: WDom): CompKey => {
  const startKey = startWDom.compKey;
  if (startKey) {
    let cur = boundaryNode.getParent?.();
    while (cur) {
      if (cur.compKey === startKey) {
        return startKey;
      }
      cur = cur.getParent?.();
    }
  }
  return boundaryNode.compKey as CompKey;
};

const disposeSubtree = (node: WDom | undefined) => {
  if (!node) return;
  if (node.compKey) {
    node.il = true;
    boundaries.delete(node.compKey);
    disposeComponentEntry(node.compKey);
  }
  const kids = node.children;
  if (kids) {
    for (let i = 0; i < kids.length; i++) {
      disposeSubtree(kids[i]);
    }
  }
};

const resolveInChildren = (list: WDom[], rollbacks: (() => void)[]): void => {
  for (let i = 0; i < list.length; i++) {
    const item = list[i] as WDom | TagFunctionResolver | undefined;
    if (!item) continue;

    if ('resolve' in item) {
      item.rd = true;
      const resolved = item.resolve();
      resolved.rs = item;
      list[i] = resolved;
      const idx = i;
      rollbacks.push(() => {
        list[idx] = item as unknown as WDom;
        disposeSubtree(resolved);
      });
      if (resolved.children?.length) {
        resolveInChildren(resolved.children, rollbacks);
      }
    } else if (item.children?.length) {
      resolveInChildren(item.children, rollbacks);
    }
  }
};

const errorBoundaryHook: RenderErrorHook = function (
  error?: unknown,
  startWDom?: WDom,
  errParent?: () => WDom | undefined
): WDom | void {
  // Mode 3: flush unclaimed Mode 1 errors before render() / commit / SSR.
  if (arguments.length === 0) {
    pending = undefined;
    if (failed.length) {
      const flushed = failed[0];
      pending = flushed;
      failed.length = 0;
      // Release the reference if Mode 3 escaped render()/renderToString() instead
      // of landing synchronously in Mode 2 inside replaceWDom().
      Promise.resolve().then(() => {
        if (pending === flushed) pending = undefined;
      });
      throw flushed[1];
    }
    return undefined;
  }

  // Mode 1: first-build throw inside makeNode().
  if (!startWDom) {
    pending = undefined;
    const placeholder = Fragment({});
    failed.push([placeholder, error]);
    return placeholder;
  }

  // Mode 2: update failure after rollback.
  const flushedPending =
    pending && Object.is(pending[1], error) ? pending[0] : undefined;
  pending = undefined;
  failed.length = 0;

  // An orphan Mode 1 error flushed by Mode 3 does not belong to startWDom's tree:
  // rethrow immediately instead of falling back to an unrelated errParent.
  if (flushedPending && !hasAncestorKey(flushedPending, startWDom.compKey)) {
    throw error;
  }

  let cur: WDom | undefined = flushedPending
    ? flushedPending.getParent?.()
    : errParent?.();

  while (cur) {
    const entry = cur.compKey && boundaries.get(cur.compKey);
    if (entry) {
      const state = entry.getPhase();
      if (state === 'ok') {
        entry.setError(error);
        const targetKey = findRedrawTarget(cur, startWDom);
        componentUpdate(targetKey)();
        return undefined;
      }
      // Sibling component under the same boundary threw in the same flush before
      // this boundary rendered its fallback: absorb instead of leaking outward.
      if (state === 'catching') {
        return undefined;
      }
      // state === 'fallback': error came from fallback/onError, bubble outward.
    }
    cur = cur.getParent?.();
  }

  throw error;
};

const installErrorBoundaryHook = () => {
  if (onRenderError() !== errorBoundaryHook) {
    onRenderError(errorBoundaryHook);
  }
};

// Use a function declaration (not an arrow expression) so minifiers keep the
// call site and preserve the /*#__PURE__*/ annotation for consumer tree-shaking.
function createErrorBoundary() {
  installErrorBoundaryHook();

  return mount<ErrorBoundaryProps>((renew, props, children: WDom[]) => {
    installErrorBoundaryHook();

    const key = getComponentKey();
    let phase: BoundaryPhase = 'ok';
    let caughtError: unknown = undefined;
    let needsReport = false;
    let mounted = false;
    let prevResetKeys: unknown[] | undefined = props.resetKeys
      ? [...props.resetKeys]
      : undefined;

    const reset = () => {
      phase = 'ok';
      caughtError = undefined;
      needsReport = false;
      renew();
    };

    if (key) {
      boundaries.set(key, {
        getPhase: () => phase,
        setError: (error: unknown) => {
          phase = 'catching';
          caughtError = error;
          needsReport = true;
        },
      });

      mountCallback(() => () => {
        boundaries.delete(key);
      });
    }

    return () => {
      const isFirst = !mounted;
      mounted = true;

      const nextResetKeys = props.resetKeys;
      const keysChanged =
        !isFirst && !sameResetKeys(prevResetKeys, nextResetKeys);
      prevResetKeys = nextResetKeys ? [...nextResetKeys] : undefined;
      if (keysChanged && phase === 'fallback') {
        phase = 'ok';
        caughtError = undefined;
        needsReport = false;
      }

      if (phase === 'ok') {
        const claimed = claimFirstBuildError(children);
        if (claimed) {
          phase = 'catching';
          caughtError = claimed[0];
          needsReport = true;
        } else if (isFirst) {
          const rollbacks: (() => void)[] = [];
          try {
            resolveInChildren(children, rollbacks);
            // Components resolved during dynamic mount run with needDiffRef = false,
            // so throws from children they create internally land in Mode 1 `failed`.
            const innerClaimed = claimFirstBuildError(children);
            if (innerClaimed) {
              for (let i = rollbacks.length - 1; i >= 0; i--) {
                rollbacks[i]();
              }
              phase = 'catching';
              caughtError = innerClaimed[0];
              needsReport = true;
            }
          } catch (error) {
            for (let i = rollbacks.length - 1; i >= 0; i--) {
              rollbacks[i]();
            }
            phase = 'catching';
            caughtError = error;
            needsReport = true;
          }
        }
      }

      if (phase !== 'ok') {
        phase = 'fallback';
        if (needsReport) {
          needsReport = false;
          props.onError?.(caughtError);
        }
        return <Fragment>{props.fallback(caughtError, reset)}</Fragment>;
      }

      return <Fragment>{children}</Fragment>;
    };
  });
}

export const ErrorBoundary = /*#__PURE__*/ createErrorBoundary();
