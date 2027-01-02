/**
 * Lazy Shadow DOM scoped stylesheet adoption (`#226`, `RQ-8`).
 *
 * Published as `lithent/element/scoped` so `lithent/element` stays within its
 * 1,000B Brotli budget and standard Light DOM Vite builds tree-shake this
 * runtime to 0B.
 */

export type ScopedStyleEntry = readonly [scopeAttr: string, css: string];

export type ScopeRefTarget = { value?: Node | null };

interface CachedSheet {
  css: string;
  sheet: CSSStyleSheet;
}

/** Per-root set of already-adopted scope IDs (released automatically with root). */
const adoptedByRoot = new WeakMap<Document | ShadowRoot, Map<string, string>>();

/**
 * Constructed CSSStyleSheet cache keyed per `Document` so sheets are reused
 * across ShadowRoot instances in the same realm without throwing cross-document
 * `DOMException` when a component mounts inside an iframe or adopted document.
 */
const sheetsByDoc = new WeakMap<Document, Map<string, CachedSheet>>();
const fallbackSheetsById = new Map<string, CachedSheet>();

const isShadowRoot = (root: Node | null | undefined): root is ShadowRoot => {
  if (!root) return false;
  if (typeof ShadowRoot !== 'undefined' && root instanceof ShadowRoot) {
    return true;
  }
  const win = root.ownerDocument?.defaultView as
    | (Window & { ShadowRoot?: typeof ShadowRoot })
    | null
    | undefined;
  return !!(win?.ShadowRoot && root instanceof win.ShadowRoot);
};

const isDocumentNode = (root: Node | null | undefined): root is Document => {
  if (!root) return false;
  if (typeof Document !== 'undefined' && root instanceof Document) {
    return true;
  }
  return root.nodeType === 9;
};

const getSheetCache = (doc: Document | null): Map<string, CachedSheet> => {
  if (!doc) return fallbackSheetsById;
  let cache = sheetsByDoc.get(doc);
  if (!cache) {
    cache = new Map<string, CachedSheet>();
    sheetsByDoc.set(doc, cache);
  }
  return cache;
};

const findScopedStyleEl = (
  root: ShadowRoot,
  id: string
): HTMLStyleElement | null => {
  const candidates = root.querySelectorAll('style[data-lithent-scoped]');
  for (let i = 0; i < candidates.length; i++) {
    const el = candidates[i];
    if (el.getAttribute('data-lithent-scoped') === id) {
      return el as HTMLStyleElement;
    }
  }
  return null;
};

const adoptIntoShadowRoot = (
  root: ShadowRoot,
  id: string,
  css: string
): boolean => {
  let seen = adoptedByRoot.get(root);
  if (!seen) {
    seen = new Map<string, string>();
    adoptedByRoot.set(root, seen);
  }

  const prevCss = seen.get(id);
  if (prevCss === css) return false;

  const doc =
    root.ownerDocument || (typeof document !== 'undefined' ? document : null);
  const win = doc?.defaultView as
    | (Window & { CSSStyleSheet?: typeof CSSStyleSheet })
    | null
    | undefined;
  const SheetCtor =
    win?.CSSStyleSheet ??
    (typeof CSSStyleSheet !== 'undefined' ? CSSStyleSheet : undefined);
  const canAdopt =
    'adoptedStyleSheets' in root && typeof SheetCtor === 'function';

  if (canAdopt) {
    const cache = getSheetCache(doc);
    let cached = cache.get(id);
    if (!cached) {
      const sheet = new SheetCtor();
      sheet.replaceSync(css);
      cached = { css, sheet };
      cache.set(id, cached);
    } else if (cached.css !== css) {
      cached.sheet.replaceSync(css);
      cached.css = css;
    }

    if (prevCss === undefined) {
      if (!root.adoptedStyleSheets.includes(cached.sheet)) {
        root.adoptedStyleSheets = [...root.adoptedStyleSheets, cached.sheet];
      }
    }
    seen.set(id, css);
    return prevCss === undefined;
  }

  // Fallback for environments without adoptedStyleSheets (e.g. jsdom).
  let styleEl = findScopedStyleEl(root, id);
  if (!styleEl) {
    if (!doc) return false;
    styleEl = doc.createElement('style');
    styleEl.setAttribute('data-lithent-scoped', id);
    root.prepend(styleEl);
  }
  styleEl.textContent = css;
  seen.set(id, css);
  return prevCss === undefined;
};

/**
 * Lazily adopt one scoped stylesheet into the enclosing `ShadowRoot` of `node`.
 * Returns `true` when the sheet was newly adopted, `false` when already adopted
 * or when `node` is in Light DOM / detached / SSR.
 */
export const adoptScopedStyle = (
  node: Node | null | undefined,
  id: string,
  css: string
): boolean => {
  if (!node) return false;
  const root = node.getRootNode?.();
  if (!isShadowRoot(root)) return false;
  return adoptIntoShadowRoot(root, id, css);
};

const tryAdoptAll = (
  node: Node,
  entries: ReadonlyArray<ScopedStyleEntry>
): boolean => {
  const root = node.getRootNode?.();
  if (isShadowRoot(root)) {
    for (const [id, css] of entries) {
      adoptIntoShadowRoot(root, id, css);
    }
    return true;
  }
  // Connected to Light DOM Document — no ShadowRoot adoption needed.
  return isDocumentNode(root);
};

const scheduleAdopt = (
  node: Node | null | undefined,
  entries: ReadonlyArray<ScopedStyleEntry>
): void => {
  if (!node || entries.length === 0) return;
  if (!tryAdoptAll(node, entries)) {
    // Node is still detached during initial VDOM creation; recheck after
    // synchronous append into its ShadowRoot (before first paint).
    queueMicrotask(() => {
      tryAdoptAll(node, entries);
    });
  }
};

/**
 * Creates a Lithent `ref` object whose setter lazily adopts the component's
 * scoped CSS into its enclosing `ShadowRoot` on mount.
 */
export const createScopeRef = (
  entries: ReadonlyArray<ScopedStyleEntry>
): { value: Node | null } => {
  let current: Node | null = null;
  return {
    get value() {
      return current;
    },
    set value(el: Node | null) {
      current = el;
      scheduleAdopt(el, entries);
    },
  };
};

/**
 * Merges a user-supplied `ref` object with lazy Shadow DOM style adoption.
 */
export const mergeScopeRef = <T extends ScopeRefTarget>(
  userRef: T | null | undefined,
  entries: ReadonlyArray<ScopedStyleEntry>
): { value: Node | null } => {
  let current: Node | null = null;
  return {
    get value() {
      return userRef ? (userRef.value ?? null) : current;
    },
    set value(el: Node | null) {
      current = el;
      if (userRef && typeof userRef === 'object') {
        userRef.value = el;
      }
      scheduleAdopt(el, entries);
    },
  };
};

/**
 * Wraps a JSX spread object `{...props}` once without double-evaluating it,
 * preserving any `props.ref` while attaching lazy Shadow DOM style adoption.
 *
 * When `preserveExisting` is `true`, the original object is returned untouched
 * if it does not declare a `ref` key, preserving any earlier `ref` or spread
 * prop on the same element.
 */
export const withScopeRef = <T extends Record<string, unknown>>(
  props: T | null | undefined,
  entries: ReadonlyArray<ScopedStyleEntry>,
  preserveExisting = false
): Record<string, unknown> => {
  const base: Record<string, unknown> =
    props && typeof props === 'object' ? props : {};
  if (preserveExisting && !('ref' in base)) {
    return base;
  }
  const existingRef = base.ref as ScopeRefTarget | null | undefined;
  return {
    ...base,
    ref: existingRef
      ? mergeScopeRef(existingRef, entries)
      : createScopeRef(entries),
  };
};
