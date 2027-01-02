import { CodeBlock } from '@/components/CodeBlock';
import { navigateTo } from '@/store';

export const Pipeline = () => (
  <div class="prose prose-lg dark:prose-invert max-w-none">
    <h1 class="text-3xl md:text-4xl font-semibold text-gray-900 dark:text-white mb-6">
      Pipeline Authoring (@lithent/fp)
    </h1>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-6">
      Lithent 2.0 introduces a single vertical authoring model powered by{' '}
      <code>@lithent/fp</code> and <code>fp-pack</code>: components read top to
      bottom as{' '}
      <em>State → Behaviors → Derived → Effects → Actions → Guards → Render</em>
      , with zero manual parameter type annotations across 6–15+ steps and full
      interoperability with 1.x <code>mount</code> / <code>lmount</code>.
    </p>

    <hr class="border-t border-gray-200 dark:border-gray-700 my-10" />

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      Core-6 Golden Path
    </h2>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
      Most interactive components need only six primitives:{' '}
      <code>component</code>, <code>withState</code>, <code>withDerived</code>,{' '}
      <code>withActions</code>, <code>withEffect</code>, and <code>render</code>
      . Inside setup steps, read live props through the getter{' '}
      <code>c.props()</code>, and pass direct initial values to{' '}
      <code>withState</code>.
    </p>

    <CodeBlock
      language="tsx"
      code={`import { pipe } from 'fp-pack';
import {
  component,
  withState,
  withDerived,
  withActions,
  withEffect,
  withGuard,
  render,
} from '@lithent/fp';

export const Counter = component<{ initial?: number }>(init =>
  pipe(
    init,
    withState('count', init.props().initial ?? 0),
    withDerived('doubled', c => c.count.v * 2),
    withActions(c => ({
      inc: () => {
        c.count.v += 1;
      },
      reset: () => {
        c.count.v = c.props().initial ?? 0;
      },
    })),
    withEffect(
      c => {
        document.title = \`Count: \${c.count.v}\`;
      },
      c => [c.count.v]
    ),
    withGuard(
      c => c.count.v < 0,
      () => <p role="alert">Count cannot be negative.</p>
    ),
    render((c, props) => (
      <section>
        <p>
          {c.count.v} (x2 = {c.doubled.v})
        </p>
        <button onClick={c.actions.inc}>+1</button>
        <button onClick={c.actions.reset}>Reset ({props.initial ?? 0})</button>
      </section>
    ))
  )
);`}
    />

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      UI vs Server Async Boundary
    </h2>

    <ul class="list-disc pl-6 space-y-2 text-sm md:text-base text-gray-700 dark:text-gray-300 mb-6">
      <li>
        <strong>UI async (client)</strong>: Use{' '}
        <code>withLatestTask(&apos;search&apos;)</code> and{' '}
        <code>c.search.run(signal =&gt; fetch(..., {'{ signal }'}), ...)</code>.
        Superseded calls and unmounts abort automatically.{' '}
        <code>@lithent/fp</code> intentionally does not add a FIFO{' '}
        <code>queue</code> scheduler to UI components.
      </li>
      <li>
        <strong>Server / Route async</strong>: Compose route <code>loader</code>
        , <code>action</code>, and <code>middleware</code> with{' '}
        <code>fp-pack</code> (<code>pipeAsyncSideEffect</code>,{' '}
        <code>pipeWithDeps</code>, <code>runPipeResult</code>) and{' '}
        <code>@lithent/router/fp</code> (<code>guardRedirect</code>,{' '}
        <code>guardStatus</code>, <code>parseSearchStep</code>,{' '}
        <code>requestPipeline</code>).
      </li>
    </ul>

    <CodeBlock
      language="ts"
      code={`import { pipeAsyncSideEffect, runPipeResult } from 'fp-pack';
import { guardStatus, parseSearchStep } from '@lithent/router/fp';
import type { LoaderFunctionArgs } from '@lithent/router';

export const loader = (args: LoaderFunctionArgs) =>
  pipeAsyncSideEffect(
    args,
    parseSearchStep(raw => ({ q: String(raw.q ?? '') })),
    guardStatus(ctx => !ctx.params.id, 400),
    async ctx => ({ id: ctx.params.id!, query: ctx.search.q })
  ).then(runPipeResult);`}
    />

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      Standard Horizontal Behaviors (@lithent/fp/behaviors)
    </h2>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
      Compose reusable closure slices directly into the pipeline with zero
      wrapper DOM nodes and automatic unmount cleanup:
    </p>

    <ul class="list-disc pl-6 space-y-2 text-sm md:text-base text-gray-700 dark:text-gray-300 mb-6">
      <li>
        <code>withPagination({'{ items, pageSize }'})</code>: exposes{' '}
        <code>page</code>, <code>totalPages</code>, <code>pageItems</code>,{' '}
        <code>next</code>, <code>prev</code>, and automatically clamps when
        filters shrink the item list.
      </li>
      <li>
        <code>
          withDebounce(&apos;debouncedQuery&apos;, c =&gt; c.query.v, 150)
        </code>
        : delays updates and clears pending timers on unmount.
      </li>
      <li>
        <code>
          withKeyboardShortcut(&apos;mod+k&apos;, c =&gt; c.actions.open(),{' '}
          {'{ preventDefault: true }'})
        </code>
        : ignores editable inputs by default and removes listeners on unmount.
      </li>
    </ul>

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      Transactional AI Drafts &amp; Legacy Bridge
    </h2>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
      Bind a <code>state-ref</code> store with{' '}
      <code>withStore(store, {'{ agentDraft: true }'})</code> and declare write
      boundaries via <code>defineAction({'{ writes, params, run }'})</code>.
      Human UI clicks write directly to the live store, while AI agent tool
      calls run inside an isolated <code>state-ref/draft</code> transaction with
      automatic rollback on out-of-scope writes or returned{' '}
      <code>SideEffect</code> values and inline approval via{' '}
      <code>draftReview(c)</code>. For legacy host pages, use{' '}
      <code>getSharedAgentBridge({'{ document }'})</code> from{' '}
      <code>lithent/agent/shared</code> and{' '}
      <code>
        defineElement(..., {'{ agent: { webmcp: true, exposeBridge: true } }'})
      </code>
      .
    </p>

    <div class="mt-10 flex flex-wrap gap-4">
      <a
        href="/guide/scoped-css"
        onClick={(e: Event) => {
          e.preventDefault();
          navigateTo('/guide/scoped-css');
        }}
        class="text-sm font-medium text-[#42b883] hover:underline"
      >
        Next: 3-Layer Scoped CSS →
      </a>
    </div>
  </div>
);
