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
  let pending: ReturnType<typeof create> | undefined;
  let running = false;
  let active: ReturnType<typeof create> | undefined;
  let scope: readonly string[] = [];
  const discard = () => {
    pending?.discard();
    pending = undefined;
    if (!ctx.scope.disposed) ctx.renew();
  };
  const session: DraftSession = {
    key,
    async execute(writes, run) {
      if (running || pending) throw new Error('Review the current draft first');
      if (ctx.scope.disposed) throw new Error('Component disposed');
      const draft = create();
      running = true;
      active = draft;
      try {
        const value = await run(draft.ref);
        if (ctx.scope.disposed || isSideEffect(value))
          throw new Error('Draft cancelled');
        const changes = draft.changes();
        if (changes.some(change => !allowed(key, change, writes)))
          throw new Error('Draft exceeds declared writes');
        if (!changes.length) return value;
        scope = writes;
        pending = draft;
        ctx.renew();
        return {
          pending: true,
          paths: changes.map(change => [key, ...change.path]),
        };
      } finally {
        running = false;
        if (active && pending !== draft) draft.discard();
        active = undefined;
      }
    },
    changes: () => pending?.changes() ?? [],
    discard,
    apply(selected) {
      if (!pending) return false;
      const changes = pending.changes();
      if (changes.some(c => !allowed(key, c, scope))) {
        discard();
        return false;
      }
      if (!changes.some(c => !selected || selected.has(c.id))) return false;
      if (changes.some(c => c.conflict && (!selected || selected.has(c.id)))) {
        ctx.renew();
        return false;
      }
      // Resolve against the newest version after each edit (change handles are versioned).
      if (selected)
        for (const c of changes) {
          if (selected.has(c.id)) continue;
          const current = pending.changes().find(item => item.id === c.id);
          if (!current || !pending.resolve(current, 'source').ok) {
            ctx.renew();
            return false;
          }
        }
      if (!pending.apply().ok) {
        ctx.renew();
        return false;
      }
      discard();
      return true;
    },
  };
  info.draft = session;
  ctx.scope.own(() => {
    lifetime.abort();
    active?.discard();
    active = undefined;
    pending?.discard();
    pending = undefined;
  });
  if (options.agent) agentState(options.agent, () => source.value);
  return source;
}

export const draftSession = (ctx: PipelineContextBase) => metadata(ctx).draft;

/** Render review controls in the trusted UI. No approval tool is exposed. */
export function draftReview(ctx: PipelineContextBase) {
  const session = draftSession(ctx);
  const changes = session?.changes();
  if (!session || !changes?.length) return null;
  const selected = new Set(changes.map(c => c.id));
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
          checked: true,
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
