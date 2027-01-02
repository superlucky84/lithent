import { h } from 'lithent';
import { agentState } from 'lithent/agent';
import { isSideEffect } from 'fp-pack';
import { createDraft } from 'state-ref/draft';
import type { DraftChange } from 'state-ref/draft';
import type { Watch } from 'state-ref';
import { metadata } from './agent';
import type { PipelineContextBase } from './types';

export interface DraftSession {
  key: string;
  execute(
    writes: readonly string[],
    run: (ref: unknown) => unknown
  ): Promise<unknown>;
  changes(): readonly DraftChange[];
  apply(selected?: ReadonlySet<number>): boolean;
  discard(): void;
}

export interface DraftOptions {
  agentDraft: true;
  agent?: string;
}

function allowed(key: string, change: DraftChange, writes: readonly string[]) {
  const path = [key, ...change.path];
  return writes.some(write => {
    const parts = write.split('.');
    return (
      parts.length <= path.length &&
      parts.every((part, i) => part.length > 0 && part === path[i])
    );
  });
}

const hasOwn = (obj: object, key: PropertyKey) =>
  Object.prototype.hasOwnProperty.call(obj, key);

function readPath(
  root: unknown,
  path: readonly PropertyKey[]
): { exists: boolean; value: unknown } {
  let cursor = root;
  for (const segment of path) {
    if (
      cursor === null ||
      typeof cursor !== 'object' ||
      !hasOwn(cursor, segment)
    ) {
      return { exists: false, value: undefined };
    }
    cursor = Reflect.get(cursor, segment);
  }
  return { exists: true, value: cursor };
}

function sameValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (
    a === null ||
    b === null ||
    typeof a !== 'object' ||
    typeof b !== 'object' ||
    Array.isArray(a) !== Array.isArray(b)
  ) {
    return false;
  }
  const aKeys = Reflect.ownKeys(a);
  const bKeys = Reflect.ownKeys(b);
  return (
    aKeys.length === bKeys.length &&
    aKeys.every(
      key =>
        hasOwn(b, key) && sameValue(Reflect.get(a, key), Reflect.get(b, key))
    )
  );
}

function sameDraftValue(
  a: { exists: boolean; value: unknown },
  b: { exists: boolean; value: unknown }
): boolean {
  return a.exists === b.exists && (!a.exists || sameValue(a.value, b.value));
}

function cloneDraftValue(value: unknown): unknown {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(cloneDraftValue);
  const proto = Object.getPrototypeOf(value);
  const copy: Record<PropertyKey, unknown> =
    proto === null ? Object.create(null) : {};
  for (const key of Reflect.ownKeys(value)) {
    copy[key] = cloneDraftValue(Reflect.get(value, key));
  }
  return copy;
}

function replaySelectedChange(
  rootRef: { value: unknown },
  change: DraftChange
): boolean {
  if (!change.after.exists) return false;
  const nextValue = cloneDraftValue(change.after.value);
  const path = change.path;
  if (path.length === 0) {
    rootRef.value = nextValue;
    return true;
  }
  let cursor: unknown = rootRef;
  for (let i = 0; i < path.length - 1; i++) {
    if (cursor == null || typeof cursor !== 'object') return false;
    cursor = Reflect.get(cursor, path[i]);
  }
  if (cursor == null || typeof cursor !== 'object') return false;
  const leafRef = Reflect.get(cursor, path[path.length - 1]) as
    | { value: unknown }
    | undefined;
  if (!leafRef || typeof leafRef !== 'object' || !('value' in leafRef)) {
    return false;
  }
  leafRef.value = nextValue;
  return true;
}

export function bindDraft<T>(
  ctx: PipelineContextBase,
  key: string,
  watch: Watch<T>,
  options: DraftOptions
) {
  const info = metadata(ctx);
  if (info.draft) throw new Error('Only one draft root per pipeline');
  const lifetime = new AbortController();
  const source = watch((ref, first) => {
    // Subscribe at the root so changes outside the rendered fields also refresh conflicts.
    void ref.value;
    if (first) return lifetime.signal;
    ctx.renew();
    return undefined;
  });
  const create = () => createDraft<T>(source);
  type Transaction = ReturnType<typeof create>;
  type Proposal = {
    phase: 'review';
    draft: Transaction;
    writes: readonly string[];
  };
  let current: { phase: 'running'; draft: Transaction } | Proposal | undefined;
  const renew = () => {
    if (!ctx.scope.disposed) ctx.renew();
  };
  function clear() {
    const previous = current;
    current = undefined;
    previous?.draft.discard();
  }
  // A source update can satisfy every edit without a click. Reconcile before
  // both reading and starting, even if no review UI is currently mounted.
  function proposal(): Proposal | undefined {
    if (current?.phase !== 'review') return;
    if (current.draft.changes().length) return current;
    clear();
    return undefined;
  }
  const discard = () => {
    if (current?.phase !== 'review') return;
    clear();
    renew();
  };
  const session: DraftSession = {
    key,
    async execute(writes, run) {
      if (ctx.scope.disposed) throw new Error('Component disposed');
      if (current?.phase === 'running' || proposal())
        throw new Error('Review the current draft first');
      const draft = create();
      current = { phase: 'running', draft };
      try {
        const value = await run(draft.ref);
        if (ctx.scope.disposed || isSideEffect(value))
          throw new Error('Draft cancelled');
        const changes = draft.changes();
        if (changes.some(change => !allowed(key, change, writes)))
          throw new Error('Draft exceeds declared writes');
        if (!changes.length) return value;
        current = { phase: 'review', draft, writes };
        renew();
        return {
          pending: true,
          paths: changes.map(change => [key, ...change.path]),
        };
      } finally {
        if (current?.phase === 'running' && current.draft === draft) clear();
      }
    },
    changes: () => proposal()?.draft.changes() ?? [],
    discard,
    apply(selected) {
      const review = proposal();
      if (!review) return false;
      const pending = review.draft;
      const changes = pending.changes();
      if (changes.some(c => !allowed(key, c, review.writes))) {
        discard();
        return false;
      }
      const chosen = selected
        ? changes.filter(c => selected.has(c.id))
        : changes;
      if (!chosen.length) return false;
      if (chosen.some(c => c.conflict)) {
        renew();
        return false;
      }
      if (!selected || chosen.length === changes.length) {
        if (!pending.apply().ok) {
          renew();
          return false;
        }
        discard();
        return true;
      }
      // Verify live baseline still matches each selected change's original `before`
      // (catches unsynced live edits on manual-sync stores before opening commitDraft).
      const liveSnapshot = source.value;
      if (
        chosen.some(
          c => !sameDraftValue(readPath(liveSnapshot, c.path), c.before)
        )
      ) {
        renew();
        return false;
      }
      // Partial Apply: replay only selected changes into an isolated transaction
      // so any mid-apply failure leaves `review.draft` completely untouched.
      const commitDraft = create();
      try {
        for (const change of chosen) {
          if (
            !replaySelectedChange(
              commitDraft.ref as Record<string | number, unknown> & {
                value: unknown;
              },
              change
            )
          ) {
            renew();
            return false;
          }
        }
        const commitChanges = commitDraft.changes();
        if (
          commitChanges.some(
            c => c.conflict || !allowed(key, c, review.writes)
          ) ||
          !commitDraft.apply().ok
        ) {
          renew();
          return false;
        }
      } catch {
        renew();
        return false;
      } finally {
        commitDraft.discard();
      }
      discard();
      return true;
    },
  };
  info.draft = session;
  ctx.scope.own(() => {
    lifetime.abort();
    clear();
  });
  if (options.agent) agentState(options.agent, () => source.value);
  return source;
}

export const draftSession = (ctx: PipelineContextBase) => metadata(ctx).draft;

const selections = new WeakMap<object, Set<number>>();

/** Render review controls in the trusted UI. No approval tool is exposed. */
export function draftReview(ctx: PipelineContextBase) {
  const session = draftSession(ctx);
  const changes = session?.changes();
  if (!session || !changes?.length) return null;
  const owner = changes[0].owner;
  const selected = selections.get(owner) ?? new Set(changes.map(c => c.id));
  selections.set(owner, selected);
  const approve = (ids?: ReadonlySet<number>) => {
    const latest = session.changes();
    if (
      latest[0]?.owner !== changes[0].owner ||
      latest[0]?.version !== changes[0].version
    ) {
      ctx.renew();
      return;
    }
    session.apply(ids);
  };
  return h(
    'section',
    { 'aria-label': 'Proposed changes' },
    ...changes.map(c =>
      h(
        'label',
        { key: String(c.id) },
        h('input', {
          type: 'checkbox',
          checked: selected.has(c.id),
          onClick: (event: Event) => {
            if ((event.target as HTMLInputElement).checked) selected.add(c.id);
            else selected.delete(c.id);
          },
        }),
        [session.key, ...c.path].map(String).join('.') +
          ' ' +
          JSON.stringify(c.before.value) +
          ' → ' +
          JSON.stringify(c.after.value) +
          (c.conflict
            ? ' (conflict: ' + JSON.stringify(c.source.value) + ')'
            : '')
      )
    ),
    h('button', { type: 'button', onClick: () => approve() }, 'Apply'),
    h(
      'button',
      { type: 'button', onClick: () => approve(selected) },
      'Partial Apply'
    ),
    h('button', { type: 'button', onClick: () => session.discard() }, 'Discard')
  );
}
