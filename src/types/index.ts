import { wdomSymbol } from '@/utils/universalRef';

export type UseDataStoreValue = { [key: string | symbol]: unknown };

export type Props = Partial<Record<string, unknown>>;

// Component Key type - unique object reference for each component instance
export type CompKey = Props;

export type TagFunction = (
  prop: Props,
  children?: MiddleStateWDomChildren
) =>
  | ((
      renew: Renew,
      prop: Props,
      children: WDom[]
    ) => (props: Props) => MiddleStateWDom)
  | MiddleStateWDom;

export type Renew = () => boolean;
export type Component<T> = (
  renew: Renew,
  props: T,
  childen: WDom[]
) => (props: T) => MiddleStateWDom;

/**
 * Props of the function `mount`/`lmount` return. Without a declared props
 * type, `T` is `unknown` and any props are accepted, as before
 * `JSX.IntrinsicAttributes` gained `key` and `children`.
 */
export type MountProps<T> = unknown extends T ? Props : T;

export type LComponent<T> = (
  props: T,
  childen: WDom[]
) => (props: T) => MiddleStateWDom;

export type TagFunctionResolver = {
  ctor: Function;
  props: Props;
  children: WDom[];
  resolve: (compKey?: CompKey) => WDom;
  rd?: boolean; // resolved once already
};

export type FragmentFunction = (props: Props, children: WDom[]) => WDom;

/**
 * What `h` takes as a component: a function of its props and children, as
 * `mount`, `lmount` and `Fragment` return and a function component is.
 */
export type ComponentTag = (
  props: never,
  ...children: never[]
) => MiddleStateWDom | ((...args: never[]) => unknown);

/**
 * The props `h` takes for a tag: the props a component declares, any props
 * for an element. Every tag also takes `key`, which the list diff reads, as
 * `JSX.IntrinsicAttributes` allows it in JSX.
 *
 * A tag whose props are not known takes any props, as every tag did before
 * `h` read a component's props: a component that declares none (no props
 * parameter, or `unknown`/`any`), and a tag typed `any` or `never` (a cast).
 */
export type TagProps<T> = (0 extends 1 & T
  ? Props
  : [T] extends [never]
    ? Props
    : T extends (props: infer P, ...children: never[]) => unknown
      ? unknown extends P
        ? Props
        : P
      : Props) & { key?: unknown };

export type NodePointer = { value: WDom | undefined };

export type MiddleStateWDom =
  | WDom
  | number
  | string
  | boolean
  | null
  | MiddleStateWDomChildren;

export type MiddleStateWDomChildren = MiddleStateWDom[];

// component, fragment, element, loop, text, none
export type WDomType = 'c' | 'f' | 'e' | 'l' | 't' | 'et';

// Internal metadata uses short keys to keep bundle size down.
// we: wrapElement, ae: afterElement, op: oldProps, oc: oldChildren
// nr: needRerender, il: isLegacy
export interface WDom {
  type?: string | null;
  isRoot?: boolean;
  tag?: string;
  props?: Props;
  op?: Props; // oldProps (previous props)
  ctor?: Function;
  children?: WDom[];
  oc?: WDom[]; // oldChildren (previous children)
  getParent?: () => WDom | undefined;
  text?: string | number;
  compKey?: CompKey;
  reRender?: () => WDom;
  compProps?: Props;
  compChild?: WDom[];
  we?: HTMLElement; // wrapElement (root wrapper)
  ae?: HTMLElement; // afterElement (insert before)
  el?: HTMLElement | DocumentFragment | Text;
  nr?: RenderType; // needRerender
  oi?: number; // originalIndex (matched keyed position in previous children)
  il?: boolean; // isLegacy
  rs?: TagFunctionResolver; // resolver: untouched description of a component drawn without a diff
  [wdomSymbol]?: boolean | 'provider';
}

export type RenderType =
  | 'A' // ADD
  | 'D' // DELETE
  | 'R' // REPLACE
  | 'U' // UPDATE
  | 'S' // SORTED_REPLACE (was SR)
  | 'T' // SORTED_UPDATE (was SU)
  | 'N'; // NONE

export type ComponentSubKey =
  | 'vd'
  | 'up'
  | 'upR'
  | 'upS'
  | 'upD'
  | 'upCB'
  | 'mts'
  | 'umts'
  | 'wdCB';

export type ComponentMap = WeakMap<CompKey, ComponentInfo>;

export type ComponentInfo = {
  /** Component invoked by the renderer, before its VDOM is available. */
  ctor?: TagFunction;
  vd: { value: null | WDom };
  up: () => void;
  upR: (() => void)[];
  upS: { value: number };
  upD: unknown[][];
  upCB: (() => void)[];
  mts: (() => void)[];
  umts: (() => void)[];
  wdCB: (() => void | (() => void))[];
  /** Output drawn by the running diff, until it commits (docs/render-error-recovery). */
  nv?: WDom;
};

export type Param<Updater, Member, Props> = {
  updater: Updater;
  props: Props;
  member: Member;
  children: WDom[];
};

export type RedrawQueueList = {
  compKey: CompKey;
  exec: () => void;
}[];

declare namespace JSX {
  interface IntrinsicElements {
    [name: string]: Props;
  }
}
