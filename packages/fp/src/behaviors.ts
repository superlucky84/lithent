import { computed, state } from 'lithent/helper';
import type { Computed, State } from 'lithent/helper';
import { withEffect, withMount } from './core';
import { CACHE_DEPS_SYMBOL } from './types';
import type {
  ContextKey,
  InternalCacheCarrier,
  NoDuplicateKey,
  PipelineContextBase,
} from './types';

function assignContext<C extends object, Extra extends object>(
  ctx: C,
  extra: Extra
): C & Extra {
  const next = Object.assign({}, ctx, extra) as C &
    Extra &
    InternalCacheCarrier;
  const cacheDeps = (ctx as InternalCacheCarrier)[CACHE_DEPS_SYMBOL];
  if (cacheDeps) {
    Object.defineProperty(next, CACHE_DEPS_SYMBOL, {
      value: cacheDeps,
      enumerable: false,
      configurable: true,
    });
  }
  return next;
}

export interface PaginationOptions<C extends PipelineContextBase, T> {
  items: (ctx: C) => readonly T[];
  pageSize?: number;
  initialPage?: number;
}

export interface PaginationSlice<T> {
  readonly page: State<number>;
  readonly pageSize: State<number>;
  readonly totalItems: Computed<number>;
  readonly totalPages: Computed<number>;
  readonly pageItems: Computed<T[]>;
  readonly hasPrev: Computed<boolean>;
  readonly hasNext: Computed<boolean>;
  readonly next: () => void;
  readonly prev: () => void;
  readonly goTo: (page: number) => void;
  readonly setPageSize: (size: number) => void;
  readonly reset: () => void;
}

const normalizePositiveInt = (value: number, fallback: number): number => {
  if (!Number.isFinite(value)) return fallback;
  const int = Math.trunc(value);
  return int >= 1 ? int : fallback;
};

const clampPage = (page: number, totalPages: number): number =>
  Math.min(Math.max(1, Math.trunc(page) || 1), totalPages);

/**
 * Horizontal pagination behavior composed directly into a component's closure
 * with zero wrapper VDOM nodes.
 */
export function withPagination<C extends PipelineContextBase, T>(
  options: PaginationOptions<C, T>
): (
  ctx: C & NoDuplicateKey<'pagination'>
) => C & { readonly pagination: PaginationSlice<T> };
export function withPagination<
  K extends string,
  C extends PipelineContextBase,
  T,
>(
  key: ContextKey<K>,
  options: PaginationOptions<C, T>
): (
  ctx: C & NoDuplicateKey<K>
) => C & { readonly [P in K]: PaginationSlice<T> };
export function withPagination<
  K extends string,
  C extends PipelineContextBase,
  T,
>(
  keyOrOptions: ContextKey<K> | PaginationOptions<C, T>,
  maybeOptions?: PaginationOptions<C, T>
): (
  ctx: C & NoDuplicateKey<K>
) => C & { readonly [P in K]: PaginationSlice<T> } {
  const sliceKey = (
    typeof keyOrOptions === 'string' ? keyOrOptions : 'pagination'
  ) as K;
  const options = (
    typeof keyOrOptions === 'string' ? maybeOptions! : keyOrOptions
  ) as PaginationOptions<C, T>;
  const defaultPageSize = normalizePositiveInt(options.pageSize ?? 10, 10);
  const defaultInitialPage = normalizePositiveInt(options.initialPage ?? 1, 1);

  return ctx => {
    const rawPage = state(defaultInitialPage, ctx.renew);
    const rawPageSize = state(defaultPageSize, ctx.renew);

    const totalItems = computed(() => options.items(ctx).length);
    const totalPages = computed(() =>
      Math.max(1, Math.ceil(totalItems.v / rawPageSize.v))
    );

    const getClampedPage = () => clampPage(rawPage.v, totalPages.v);

    const page: State<number> = {
      get value() {
        return getClampedPage();
      },
      get v() {
        return getClampedPage();
      },
      set value(nextPage: number) {
        rawPage.v = clampPage(nextPage, totalPages.v);
      },
      set v(nextPage: number) {
        rawPage.v = clampPage(nextPage, totalPages.v);
      },
    };

    const pageSize: State<number> = {
      get value() {
        return rawPageSize.v;
      },
      get v() {
        return rawPageSize.v;
      },
      set value(nextSize: number) {
        rawPageSize.v = normalizePositiveInt(nextSize, 1);
      },
      set v(nextSize: number) {
        rawPageSize.v = normalizePositiveInt(nextSize, 1);
      },
    };

    const pageItems = computed(() => {
      const list = options.items(ctx);
      const start = (getClampedPage() - 1) * rawPageSize.v;
      return list.slice(start, start + rawPageSize.v);
    });

    const hasPrev = computed(() => getClampedPage() > 1);
    const hasNext = computed(() => getClampedPage() < totalPages.v);

    const goTo = (nextPage: number) => {
      page.v = nextPage;
    };
    const next = () => {
      const current = getClampedPage();
      if (current < totalPages.v) {
        rawPage.v = current + 1;
      }
    };
    const prev = () => {
      const current = getClampedPage();
      if (current > 1) {
        rawPage.v = current - 1;
      }
    };
    const setPageSize = (nextSize: number) => {
      rawPageSize.v = normalizePositiveInt(nextSize, 1);
      rawPage.v = 1;
    };
    const reset = () => {
      rawPage.v = defaultInitialPage;
    };

    const slice: PaginationSlice<T> = {
      page,
      pageSize,
      totalItems,
      totalPages,
      pageItems,
      hasPrev,
      hasNext,
      next,
      prev,
      goTo,
      setPageSize,
      reset,
    };

    return assignContext(ctx, {
      [sliceKey]: slice,
    } as { readonly [P in K]: PaginationSlice<T> });
  };
}

/**
 * Horizontal debounce behavior. Mirrors `source(ctx)` into a read-only `Computed<V>`
 * after `delayMs` milliseconds of inactivity and cancels pending timers on change or unmount.
 */
export function withDebounce<
  K extends string,
  C extends PipelineContextBase,
  V,
>(
  key: ContextKey<K>,
  source: (ctx: C) => V,
  delayMs: number
): (ctx: C & NoDuplicateKey<K>) => C & { readonly [P in K]: Computed<V> } {
  return ctx => {
    const initial = source(ctx);
    const debounced = state(initial, ctx.renew);
    let lastSeen = initial;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const clearTimer = () => {
      if (timer !== undefined) {
        clearTimeout(timer);
        timer = undefined;
      }
    };

    ctx.scope.own(clearTimer);

    withEffect(
      () => {
        const next = source(ctx);
        if (Object.is(next, lastSeen)) {
          return;
        }
        lastSeen = next;
        clearTimer();

        if (delayMs <= 0) {
          debounced.v = next;
          return;
        }

        timer = setTimeout(() => {
          timer = undefined;
          if (!ctx.scope.disposed) {
            debounced.v = next;
          }
        }, delayMs);

        return clearTimer;
      },
      () => [source(ctx)]
    )(ctx);

    const view = computed(() => debounced.v);

    return assignContext(ctx, {
      [key]: view,
    } as { readonly [P in K]: Computed<V> });
  };
}

export type ShortcutTarget = Pick<
  EventTarget,
  'addEventListener' | 'removeEventListener'
>;

export interface KeyboardShortcutOptions<C extends PipelineContextBase> {
  target?: (ctx: C) => ShortcutTarget | null | undefined;
  enabled?: (ctx: C) => boolean;
  ignoreInputs?: boolean;
  preventDefault?: boolean;
}

interface ParsedCombo {
  key: string;
  ctrl: boolean;
  meta: boolean;
  alt: boolean;
  shift: boolean;
  mod: boolean;
}

const KEY_ALIASES: Record<string, string> = {
  esc: 'escape',
  space: ' ',
  spacebar: ' ',
};

function parseCombo(combo: string): ParsedCombo {
  const parts = combo
    .toLowerCase()
    .split('+')
    .map(part => part.trim())
    .filter(Boolean);

  const parsed: ParsedCombo = {
    key: '',
    ctrl: false,
    meta: false,
    alt: false,
    shift: false,
    mod: false,
  };

  for (const part of parts) {
    if (part === 'ctrl' || part === 'control') parsed.ctrl = true;
    else if (part === 'meta' || part === 'cmd' || part === 'command')
      parsed.meta = true;
    else if (part === 'alt' || part === 'option') parsed.alt = true;
    else if (part === 'shift') parsed.shift = true;
    else if (part === 'mod') parsed.mod = true;
    else parsed.key = KEY_ALIASES[part] ?? part;
  }

  return parsed;
}

function matchesCombo(event: KeyboardEvent, combo: ParsedCombo): boolean {
  if (!combo.key) return false;
  if (event.key.toLowerCase() !== combo.key) return false;

  if (combo.mod) {
    if (!(event.metaKey || event.ctrlKey)) return false;
  } else {
    if (event.ctrlKey !== combo.ctrl) return false;
    if (event.metaKey !== combo.meta) return false;
  }

  return event.altKey === combo.alt && event.shiftKey === combo.shift;
}

function isEditableTarget(target: EventTarget | null): boolean {
  if (!target || typeof target !== 'object') return false;
  const el = target as { tagName?: string; isContentEditable?: boolean };
  if (el.isContentEditable) return true;
  const tag = el.tagName?.toUpperCase();
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
}

/**
 * Horizontal keyboard shortcut behavior. Registers a `keydown` listener on mount
 * (SSR-safe) and removes it cleanly on unmount.
 */
export function withKeyboardShortcut<C extends PipelineContextBase>(
  combo: string,
  handler: (ctx: C, event: KeyboardEvent) => void,
  options?: KeyboardShortcutOptions<C>
): (ctx: C) => C {
  const parsed = parseCombo(combo);
  const hasModifier = parsed.mod || parsed.ctrl || parsed.meta || parsed.alt;
  const defaultIgnoreInputs = !hasModifier && parsed.key !== 'escape';

  return ctx => {
    withMount(() => {
      const target =
        options?.target !== undefined
          ? options.target(ctx)
          : typeof window !== 'undefined'
            ? window
            : null;
      if (!target) return;

      const ignoreInputs = options?.ignoreInputs ?? defaultIgnoreInputs;

      const listener = (rawEvent: Event) => {
        const event = rawEvent as KeyboardEvent;
        if (options?.enabled && !options.enabled(ctx)) return;
        if (ignoreInputs && isEditableTarget(event.target)) return;
        if (!matchesCombo(event, parsed)) return;

        if (options?.preventDefault) {
          event.preventDefault();
        }
        handler(ctx, event);
      };

      target.addEventListener('keydown', listener);
      const release = ctx.scope.own(() =>
        target.removeEventListener('keydown', listener)
      );
      return release;
    })(ctx);

    return ctx;
  };
}
