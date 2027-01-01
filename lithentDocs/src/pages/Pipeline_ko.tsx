import { CodeBlock } from '@/components/CodeBlock';
import { navigateTo } from '@/store';

export const PipelineKo = () => (
  <div class="prose prose-lg dark:prose-invert max-w-none">
    <h1 class="text-3xl md:text-4xl font-semibold text-gray-900 dark:text-white mb-6">
      파이프라인 작성 모델 (@lithent/fp)
    </h1>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-6">
      Lithent 2.0은 <code>@lithent/fp</code>와 <code>fp-pack</code> 기반의 단일
      수직 파이프라인 작성 모델을 제공합니다. 컴포넌트는 위에서 아래로{' '}
      <em>State → Behaviors → Derived → Effects → Actions → Guards → Render</em>{' '}
      순서로 읽히며, 6–15단계 이상에서도 수동 파라미터 타입 표기 없이 추론되고
      기존 1.x <code>mount</code> / <code>lmount</code>와 그대로 공존합니다.
    </p>

    <hr class="border-t border-gray-200 dark:border-gray-700 my-10" />

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      Core-6 Golden Path
    </h2>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
      대부분의 UI 컴포넌트는 여섯 개 프리미티브(<code>component</code>,{' '}
      <code>withState</code>, <code>withDerived</code>, <code>withActions</code>
      , <code>withEffect</code>, <code>render</code>)만으로 작성합니다. 셋업
      스텝 안에서 최신 props는 <code>c.props()</code> 게터로 읽고,{' '}
      <code>withState</code>에는 초기값을 직접 전달합니다.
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
      UI vs 서버 비동기 경계 (DC-7)
    </h2>

    <ul class="list-disc pl-6 space-y-2 text-sm md:text-base text-gray-700 dark:text-gray-300 mb-6">
      <li>
        <strong>UI 비동기 (클라이언트)</strong>:{' '}
        <code>withLatestTask(&apos;search&apos;)</code>와{' '}
        <code>c.search.run(signal =&gt; fetch(..., {'{ signal }'}), ...)</code>
        를 사용합니다. 중복 요청과 언마운트 시 이전 작업이 자동 취소되며,{' '}
        <code>@lithent/fp</code>는 UI에 FIFO <code>queue</code> 스케줄러를 두지
        않습니다.
      </li>
      <li>
        <strong>서버 / 라우트 비동기</strong>: 라우트 <code>loader</code>,{' '}
        <code>action</code>, <code>middleware</code> 내부에서{' '}
        <code>fp-pack</code>(<code>pipeAsyncSideEffect</code>,{' '}
        <code>pipeWithDeps</code>, <code>runPipeResult</code>)과{' '}
        <code>@lithent/router/fp</code>(<code>guardRedirect</code>,{' '}
        <code>guardStatus</code>, <code>parseSearchStep</code>,{' '}
        <code>requestPipeline</code>)를 조합합니다.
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
      표준 수평 Behavior (@lithent/fp/behaviors)
    </h2>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
      래퍼 DOM 노드 없이 클로저 수준으로 합성되고 언마운트 시 자동 정리됩니다.
    </p>

    <ul class="list-disc pl-6 space-y-2 text-sm md:text-base text-gray-700 dark:text-gray-300 mb-6">
      <li>
        <code>withPagination({'{ items, pageSize }'})</code>: <code>page</code>,{' '}
        <code>totalPages</code>, <code>pageItems</code>, <code>next</code>,{' '}
        <code>prev</code>를 제공하며 필터로 목록이 줄어들면 페이지를 자동
        보정합니다.
      </li>
      <li>
        <code>
          withDebounce(&apos;debouncedQuery&apos;, c =&gt; c.query.v, 150)
        </code>
        : 입력 지연을 적용하고 언마운트 시 타이머를 해제합니다.
      </li>
      <li>
        <code>
          withKeyboardShortcut(&apos;mod+k&apos;, c =&gt; c.actions.open(),{' '}
          {'{ preventDefault: true }'})
        </code>
        : 기본으로 입력 필드를 보호하며 언마운트 시 리스너를 제거합니다.
      </li>
    </ul>

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      AI 트랜잭션 드래프트 및 레거시 브리지
    </h2>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
      <code>withStore(store, {'{ agentDraft: true }'})</code>와{' '}
      <code>defineAction({'{ writes, params, run }'})</code>를 사용하면 사람
      클릭은 라이브 스토어에 즉시 반영되고, AI 에이전트 호출은 컴포넌트별{' '}
      <code>state-ref/draft</code> 트랜잭션에서 격리 실행되어 범위 밖 쓰기나{' '}
      <code>SideEffect</code> 반환 시 자동 롤백되며 <code>draftReview(c)</code>
      로 인라인 diff 승인을 제공합니다. 레거시 호스트 페이지에서는{' '}
      <code>lithent/agent/shared</code>의{' '}
      <code>getSharedAgentBridge({'{ document }'})</code>와{' '}
      <code>
        defineElement(..., {'{ agent: { webmcp: true, exposeBridge: true } }'})
      </code>
      로 단일 WebMCP 카탈로그를 공유합니다.
    </p>

    <div class="mt-10 flex flex-wrap gap-4">
      <a
        href="/ko/guide/scoped-css"
        onClick={(e: Event) => {
          e.preventDefault();
          navigateTo('/ko/guide/scoped-css');
        }}
        class="text-sm font-medium text-[#42b883] hover:underline"
      >
        다음: 3-Layer 스코프 CSS →
      </a>
    </div>
  </div>
);
