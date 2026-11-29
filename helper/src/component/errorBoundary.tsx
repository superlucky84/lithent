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
};

type BoundaryEntry = {
  hasError: () => boolean;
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
        if (resolved.compKey) {
          boundaries.delete(resolved.compKey);
          disposeComponentEntry(resolved.compKey);
        }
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
      pending = failed[0];
      failed.length = 0;
      throw pending[1];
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
  const fromPending =
    pending &&
    Object.is(pending[1], error) &&
    hasAncestorKey(pending[0], startWDom.compKey)
      ? pending[0]
      : undefined;
  pending = undefined;
  failed.length = 0;

  let cur: WDom | undefined = fromPending
    ? fromPending.getParent?.()
    : errParent?.();

  while (cur) {
    const entry = cur.compKey && boundaries.get(cur.compKey);
    if (entry && !entry.hasError()) {
      entry.setError(error);
      const targetKey = findRedrawTarget(cur, startWDom);
      componentUpdate(targetKey)();
      return undefined;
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
    let hasError = false;
    let caughtError: unknown = undefined;
    let needsReport = false;
    let mounted = false;

    const reset = () => {
      hasError = false;
      caughtError = undefined;
      needsReport = false;
      renew();
    };

    if (key) {
      boundaries.set(key, {
        hasError: () => hasError,
        setError: (error: unknown) => {
          hasError = true;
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

      if (!hasError) {
        const claimed = claimFirstBuildError(children);
        if (claimed) {
          hasError = true;
          caughtError = claimed[0];
          needsReport = true;
        } else if (isFirst) {
          const rollbacks: (() => void)[] = [];
          try {
            resolveInChildren(children, rollbacks);
          } catch (error) {
            for (let i = rollbacks.length - 1; i >= 0; i--) {
              rollbacks[i]();
            }
            hasError = true;
            caughtError = error;
            needsReport = true;
          }
        }
      }

      if (hasError) {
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
