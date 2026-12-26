import { agentAction, agentState } from 'lithent/agent';
import type { AgentActionOptions, ParamSpec, ParamsOf } from 'lithent/agent';
import type { ActionRecord, PipelineContextBase } from './types';
import type { DraftSession } from './draft';

type Definition<S extends ParamSpec | undefined, R> = Omit<
  AgentActionOptions<S, R>,
  'name' | 'run'
> & {
  writes?: readonly string[];
  run: S extends ParamSpec ? (args: ParamsOf<S>) => R : () => R;
};

const definitions = new WeakMap<
  ActionRecord[string],
  Definition<ParamSpec, unknown>
>();
export function defineAction<const S extends ParamSpec, R>(
  options: Definition<S, R> & { params: S }
): (args: ParamsOf<S>) => R;
export function defineAction<R>(options: Definition<undefined, R>): () => R;
export function defineAction(
  options: Definition<ParamSpec, unknown> | Definition<undefined, unknown>
) {
  const handler = options.run.bind(undefined);
  definitions.set(handler, options as Definition<ParamSpec, unknown>);
  return handler;
}

interface Metadata {
  states: string[];
  stores: string[];
  actions: { name: string; writes: readonly string[]; agent: boolean }[];
  draft?: DraftSession;
  bind?: (ref: unknown) => {
    fields: Record<string, unknown>;
    actions?: ActionRecord;
  };
}
const registry = new WeakMap<PipelineContextBase['scope'], Metadata>();
export function metadata(ctx: PipelineContextBase): Metadata {
  let info = registry.get(ctx.scope);
  if (!info) {
    info = { states: [], stores: [], actions: [] };
    registry.set(ctx.scope, info);
  }
  return info;
}

/** Opt in to publishing structure, never implicit state values. */
export function withInspection<C extends PipelineContextBase>(name: string) {
  return (ctx: C): C => {
    const info = metadata(ctx);
    agentState(name, () => ({
      states: [...info.states],
      stores: [...info.stores],
      actions: info.actions.map(a => ({ ...a, writes: [...a.writes] })),
    }));
    return ctx;
  };
}

export function registerActions<
  C extends PipelineContextBase,
  A extends ActionRecord,
>(ctx: C, factory: (ctx: C) => A, actions: A) {
  const info = metadata(ctx);
  // Rebind earlier action factories too. A delegated action must not retain
  // a closure over the committed store while another action is under review.
  const previous = info.bind;
  const bind = (ref: unknown) => {
    const prior = previous?.(ref);
    const fields = prior?.fields ?? { [info.draft!.key]: ref };
    const bound = factory({
      ...ctx,
      ...fields,
      ...(prior?.actions ? { actions: prior.actions } : {}),
    });
    return { fields, actions: { ...prior?.actions, ...bound } };
  };
  if (info.draft) info.bind = bind;
  for (const [name, handler] of Object.entries(actions)) {
    const definition = definitions.get(handler);
    const writes = [...(definition?.writes ?? [])];
    info.actions.push({ name, writes, agent: !!definition });
    if (!definition) continue;
    const { params, run, ...options } = definition;
    // Only bridge calls use the transaction. UI callers retain the original function.
    const invoke = (args: ParamsOf<ParamSpec>) => {
      const draft = info.draft;
      if (!draft) return run(args);
      if (!(draft.key in ctx))
        throw new Error('Declare the draft store before withActions');
      return draft.execute(writes, ref => {
        const bound = bind(ref);
        const action = definitions.get(bound.actions[name]);
        if (!action) throw new Error('Draft action unavailable');
        return action.run(args);
      });
    };
    if (params) agentAction({ ...options, name, params, run: invoke });
    else agentAction({ ...options, name, run: () => invoke({}) });
  }
}
