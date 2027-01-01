import { CodeBlock } from '@/components/CodeBlock';
import { navigateTo } from '@/store';

export const ScopedCssKo = () => (
  <div class="prose prose-lg dark:prose-invert max-w-none">
    <h1 class="text-3xl md:text-4xl font-semibold text-gray-900 dark:text-white mb-6">
      3-Layer 스코프 CSS (Pillar D)
    </h1>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-6">
      Lithent 2.0은 표준 CSS 파일과 <code>@lithent/lithent-vite</code>의
      Lightning CSS 기반 자동 스코핑을 결합합니다. Light DOM 운영 빌드에서
      스타일 JS 런타임은 <strong>0 B</strong>이며, Shadow DOM 위젯과{' '}
      <code>lithent/live</code>도 동일한 작성 모델을 공유합니다.
    </p>

    <hr class="border-t border-gray-200 dark:border-gray-700 my-10" />

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      3-Layer 스타일 아키텍처
    </h2>

    <ol class="list-decimal pl-6 space-y-2 text-sm md:text-base text-gray-700 dark:text-gray-300 mb-6">
      <li>
        <strong>Layer 1 — 디자인 토큰</strong> (<code>src/tokens.css</code>,{' '}
        <code>src/reset.css</code>):{' '}
        <code>
          @layer tokens {'{ :root, :host { --color-*, --space-*, ... } }'}
        </code>
        에 시맨틱 변수를 선언해 Light DOM, Shadow DOM, <code>lithent/live</code>{' '}
        전체로 상속합니다.
      </li>
      <li>
        <strong>Layer 2 — 프로젝트 소유 레이아웃 프리미티브</strong> (
        <code>src/ui/</code>): <code>Layout.scoped.css</code>와 엄격한
        TypeScript 유니온 prop을 갖춘 <code>&lt;Stack&gt;</code>,{' '}
        <code>&lt;Row&gt;</code>, <code>&lt;Grid&gt;</code>를 제공합니다.
      </li>
      <li>
        <strong>Layer 3 — 컴포넌트 스코프 CSS</strong> (
        <code>*.scoped.css</code>):{' '}
        <code>import &apos;./Card.scoped.css&apos;</code>로 가져오면 셀렉터가
        특이도 0의 <code>:where([data-l-&lt;hash&gt;])</code>로 재작성되고, 해당
        파일의 내장 HTML 요소에 빌드 타임 <code>data-l-&lt;hash&gt;</code>{' '}
        속성이 주입됩니다.
      </li>
    </ol>

    <CodeBlock
      language="tsx"
      code={`import { Stack } from '@/ui';
import './Card.scoped.css';

// 스코프 클래스는 커스텀 컴포넌트가 아니라 해당 파일의 내장 HTML 요소에 부여합니다.
export const Card = (props: { title: string }) => (
  <article class="card">
    <Stack gap="3">
      <h3 class="heading">{props.title}</h3>
      <div class="prose" innerHTML="<p>.prose :global(p)로 안전하게 스타일링</p>" />
    </Stack>
  </article>
);`}
    />

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      Shadow DOM 및 lithent/live 이식성
    </h2>

    <p class="text-sm md:text-base text-gray-700 dark:text-gray-300 leading-relaxed mb-4">
      커스텀 엘리먼트 위젯에서는{' '}
      <code>lithentVitePlugin({'{ scopedCss: { shadow: "only" } }'})</code>(혼합
      앱은 <code>shadow: true</code>)를 설정합니다.{' '}
      <code>lithent/element/scoped</code>가 <code>CSSStyleSheet</code>를{' '}
      <code>ShadowRoot.adoptedStyleSheets</code>에 지연 채택해 엄격한 CSP에서도{' '}
      <code>&apos;unsafe-inline&apos;</code> 없이 동작합니다.{' '}
      <code>lithent/live</code>의 <code>{'{ code, styles }'}</code> 역시 승격 시
      스타일 재작성 없이 <code>&lt;name&gt;.scoped.css</code>로 이식됩니다.
    </p>

    <h2 class="text-2xl md:text-3xl font-medium text-gray-900 dark:text-white mt-10 mb-4">
      Design System Manifest, 정적 가드레일 및 layoutAudit 역매핑
    </h2>

    <ul class="list-disc pl-6 space-y-2 text-sm md:text-base text-gray-700 dark:text-gray-300 mb-6">
      <li>
        <strong>매니페스트 및 역조회</strong>:{' '}
        <code>npx lithent-router routes --json</code> 또는 Dev MCP{' '}
        <code>lithent_get_design_system</code>으로 <code>tokens.css</code>{' '}
        변수와 <code>src/ui/</code> 컴포넌트 prop 변형을 단일 JSON으로 조회하고,{' '}
        <code>npx lithent-router routes src/ui/Layout.tsx</code>로 영향받는 모든
        라우트를 역조회할 수 있습니다.
      </li>
      <li>
        <strong>정적 CSS 가드레일</strong>: 일반 CSS 전역 누수, 단독{' '}
        <code>:global(...)</code>, <code>tokens.css</code> 우회 하드코딩
        색상(기본 <code>&apos;warn&apos;</code>, <code>&apos;error&apos;</code>{' '}
        옵트인, 국소 예외 <code>/* lithent-css-ignore */</code>), 정적 클래스
        불일치를 동적 표현식 오탐 없이 검출합니다.
      </li>
      <li>
        <strong>개발 전용 역매핑</strong>: <code>@lithent/router/axtape</code>의{' '}
        <code>resolveScopedCssSource</code> / <code>enrichLayoutAudit</code>가
        개발 모드에서 <code>data-l-&lt;hash&gt;</code>를 원인{' '}
        <code>.scoped.css</code> 경로로 역매핑하며 운영 번들에서는 0 B로
        제거됩니다.
      </li>
    </ul>

    <div class="mt-10 flex flex-wrap gap-4">
      <a
        href="/ko/guide/pipeline"
        onClick={(e: Event) => {
          e.preventDefault();
          navigateTo('/ko/guide/pipeline');
        }}
        class="text-sm font-medium text-[#42b883] hover:underline"
      >
        ← 이전: 파이프라인 작성 모델 (@lithent/fp)
      </a>
    </div>
  </div>
);
