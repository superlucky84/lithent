import {
  ComponentMap,
  ComponentSubKey,
  CompKey,
  ComponentInfo,
  TagFunction,
  WDom,
} from '@/types';

export const wdomSymbol = Symbol.for('lithentWDomSymbol');
export const xmlnsRef: { value: string } = { value: '' };
export const compKeyRef: { value: CompKey | null } = { value: null };
export const needDiffRef: { value: boolean } = { value: false };
export const componentMap: ComponentMap = new WeakMap();
export const lmountComponentSet: WeakSet<Function> = new WeakSet();
// Read where it is needed (a live binding), set through
// setComponentMapManualMode.
export let componentMapManualMode = false;

export const initMountHookState = (
  compKey: CompKey,
  ctor?: TagFunction
): void => {
  compKeyRef.value = compKey;
  componentMap.set(compKey, {
    ctor,
    vd: { value: null },
    up: () => {},
    upR: [],
    upS: { value: 0 },
    upD: [],
    upCB: [],
    mts: [],
    umts: [],
    wdCB: [], // WDom creation callback queue
  });
};

export const getComponentKey = (): CompKey | null => compKeyRef.value;

/** The component whose setup or render is running (a WeakMap misses null). */
export const getCurrentComponent = () =>
  componentMap.get(compKeyRef.value as CompKey);

export const getComponentSubInfo = <K extends ComponentSubKey>(
  compKey: CompKey,
  subKey: K
): ComponentInfo[K] | null => {
  const component = componentMap.get(compKey);
  if (component) {
    return component[subKey];
  }
  return null;
};

export const initUpdateHookState = (compKey: CompKey): void => {
  compKeyRef.value = compKey;
};

export const setComponentMapManualMode = (enabled: boolean): void => {
  componentMapManualMode = enabled;
};

/**
 * Low-level 3-mode render error hook for boundary integrations such as
 * `lithent/helper`'s `<ErrorBoundary>` and `@lithent/router` (docs/error-boundary):
 * - Mode 1 `(error)`: component threw during first build (`makeNode`).
 * - Mode 2 `(error, startWDom, errParent)`: redraw failed and rolled back.
 * - Mode 3 `()`: flush unclaimed first-build errors before commit / render.
 */
export type RenderErrorHook = (
  error?: unknown,
  wDom?: WDom,
  parent?: () => WDom | undefined
) => WDom | void;

export let renderErrorHook: RenderErrorHook | undefined;

export function onRenderError(
  handler?: RenderErrorHook
): RenderErrorHook | undefined {
  return arguments.length ? (renderErrorHook = handler) : renderErrorHook;
}

export const runUnmountEffects = (compKey: CompKey): void => {
  const subInfo = componentMap.get(compKey);
  if (subInfo) {
    // Clear first so reentrant disposal cannot run these registrations again.
    const effects = subInfo.umts;
    subInfo.umts = [];
    effects.forEach(effect => {
      try {
        effect();
      } catch (error) {
        // Finish teardown before the host error handler can reenter it.
        queueMicrotask(() => {
          try {
            reportError(error);
          } catch {
            throw error;
          }
        });
      }
    });
  }
};

export const disposeComponentEntry = (compKey: CompKey): void => {
  runUnmountEffects(compKey);
  componentMap.delete(compKey);
};
