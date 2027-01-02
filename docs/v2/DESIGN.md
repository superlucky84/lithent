# Lithent 2.0 — Pipeline-First Authoring, Unified AI/Agent Bridge & Full-Stack SSR Pipelines (#216) — 설계

요구사항은 [REQUIREMENTS.md](./REQUIREMENTS.md), 단계별 구현 및 검증 이력은 [IMPLEMENT.md](./IMPLEMENT.md), 수동 확인 절차는 [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)에 있다.

> 이 문서는 **구현 완료된 동작(Phase 0–4 `main` `bfa2a85`, Phase 6–9 및 `DC-15` `feat/v2-phase5`)**과 **최종 수동 승인·출시 게이트 범위(Phase 10)**를 명시적으로 구분한다.

## 1. 아키텍처 개요

Lithent 컴포넌트는 원래 2단계 클로저 함수 `(renew, props, children) => (props) => WDom`이다. Lithent 2.0은 이 구조를 `fp-pack` 파이프라인으로 승격하여 **3개 핵심 레이어**와 **4개 생태계 Pillar(A–D)**를 하나의 문법으로 연결한다.

### 1.1 Layer 1: 컴포넌트 설정·렌더 파이프라인 (구현 완료 — Phase 1–2)

- **패키지**: `packages/fp/` (`@lithent/fp`, `@lithent/fp/behaviors`).
- **핵심 API** ([packages/fp/src/index.ts](../../packages/fp/src/index.ts)):
  - 코어 프리미티브: `component`, `withState`, `withStore`, `withDerived`, `withActions`, `withMount`, `withEffect`, `withLatestTask`, `withCache`, `withGuard`, `render`, `guard`.
  - 에이전트/드래프트 프리미티브: `defineAction`, `withInspection`, `draftSession`, `draftReview`.
  - 수평 합성 헬퍼([packages/fp/src/behaviors.ts](../../packages/fp/src/behaviors.ts)): `withPagination`, `withDebounce`, `withKeyboardShortcut`.
- **설계 계약**:
  - `component(setup, options?)`는 Lithent `mount`를 감싸며, 최신 `props`를 읽는 `c.props()`와 자동 정리되는 `c.scope`(`useOwnerScope`)를 초기화 컨텍스트에 주입한다.
  - `withCache`는 `Object.is` 기반으로 falsy 값·`NaN`까지 캐시하고, `withGuard`는 캐시 히트 여부와 무관하게 `render` 앞에서 선언 순서대로 첫 일치 fallback을 반환한다.
  - 구조적 타입 가드(`NoDuplicateKey<K>`, `ReservedContextKey`, `NoDuplicateActionKeys<C, A>`)로 평탄 컨텍스트의 키 충돌을 컴파일 타임에 막는다(`DC-3`).
  - **Core-6 Golden Path**(`DC-7`): 문서와 AI 스킬은 `component`, `withState`, `withDerived`, `withActions`, `withEffect`, `render` 6개를 기본 경로로 삼고, 나머지는 집중 확장으로 안내한다.

### 1.2 Layer 2: 통합 AI/Agent 브리지, 트랜잭션 드래프트 & Live 런타임 (구현 완료 — Phase 2·9, Pillar A)

- **모듈**: `packages/fp/src/agent.ts`, `packages/fp/src/draft.ts`, `live/src/runtime/fpSymbols.ts`.
- **통합 선언**:
  - `withState(key, init, { agent })`, 일반 `withStore(key, source, { agent })`(`DC-15`, Phase 9 구현 완료), 그리고 드래프트용 `withStore(key, watch, { agentDraft: true, agent })`(단축형 `withStore(watch, { agentDraft: true, agent })`)가 가장 가까운 `<AgentScope>`의 브리지에 상태를 노출한다. `{ agentDraft: false }`는 일반 읽기 경로로 안전 분기하며 2-인자 단축형에서 `agentDraft: true` 누락 시 `TypeError`를 던진다.
  - `defineAction({ description, params?, writes?, confirm?, run })`으로 감싼 액션만 도구로 등록된다. 사람 UI 클릭은 확인 다이얼로그 없이 동일 핸들러를 호출하고, 에이전트 호출은 `confirm` 및 `writes` 정책을 거친다.
  - `withInspection(name)`은 상태 키·스토어 키·액션 이름·선언된 `writes` 스키마를 `bridge.getState()` JSON으로 노출한다(`DC-7`).
- **트랜잭션 드래프트 (`state-ref/draft`)**:
  - `withStore(store, { agentDraft: true })` (단축형은 `store` 키 사용)를 선언하면 컴포넌트당 하나의 드래프트 루트를 바인딩한다.
  - 에이전트 도구 실행 시 드래프트 스토어 이후에 선언된 파생값(`withDerived`)과 액션 팩토리가 동일한 격리 드래프트 ref에 바인딩된다.
  - 실제 변경된 렌즈 경로가 `writes` 허용 경로(세그먼트 단위 일치 및 하위 경로)를 벗어나거나 예외/`SideEffect`가 발생하면 드래프트를 즉시 폐기한다.
  - `draftReview(c)`는 `Apply` / `Partial Apply` / `Discard` UI를 제공하며, 리렌더 간 체크 선택 유지·라이브 상태와 수렴 시 자동 종료·충돌 필드 승인 차단을 처리한다. 컴포넌트당 동시에 하나의 제안만 실행/검토 대기할 수 있다.
- **Live 파이프라인 샌드박스**:
  - `lithent/live/runtime/fp`의 `sandboxFpRuntimeCode`가 기본 런타임과 분리된 옵트인 심볼 테이블(`pipe`, `pipeWithDeps`, `component`, `withState`, `withDerived`, `withActions`, `withEffect`, `withGuard`, `defineAction`, `render`)을 제공한다.

### 1.3 Layer 3: 풀스택 SSR 라우터 파이프라인 & Live 영속화 (구현 완료 — Phase 3, Pillar B)

- **모듈**: `packages/router/src/fp.ts`, `packages/router/src/server.tsx`, `packages/router/examples/live-views/`.
- **Stage A 라우트 파이프라인 (`@lithent/router/fp`)**:
  - `guardRedirect(predicate, location, status?)`: 조건 참 시 `SideEffect`로 라우터 리다이렉트를 반환.
  - `guardStatus(predicate, status)`: 400–599 범위 검증 후 라우트 경계(`runPipeResult`)에서 `Response`를 throw.
  - `parseSearchStep(validator)`: `validateSearch`와 동일한 쿼리 파싱/검증(Standard Schema 또는 함수), 검증 실패 시 내부 메시지 비노출 400 `SideEffect`.
  - `requestPipeline(stages)`: `createStaticHandler(routes, { pipeline: requestPipeline })`에 옵트인으로 연결되는 `pipeAsyncSideEffect` 요청 러너. 기존 미들웨어·오류 보고·병렬 로더 실행을 그대로 유지하며 `fp-pack` 미설치 앱에도 영향이 없다.
- **Live 영속화 2경로 (`packages/router/examples/live-views/`)**:
  1. **DB-Backed Live Route (`/views/:id`)**: SQLite(`app/storage.server.mjs`)에 파이프라인 소스와 `grants`(`readCount`, `increment`)를 저장하고, 네트워크 차단 iframe 샌드박스에서 `pipeWithDeps`로 호스트 승인 의존성만 주입해 실행한다.
  2. **Source Promotion (`promote.mjs`)**: 검토된 로컬 소스를 저장소 소스와 대조해 `fTags`를 유지한 타입 안전 SSR 라우트 파일로 생성하고 `+types` 재생성·`tsc`/`vite build` 검증을 수행한다(실패 시 생성 파일 롤백 및 타입 복원). `--pr` 옵션은 Git 브랜치/커밋/푸시 및 `gh pr create` 경로를 구현했으나 실제 원격 PR 발행은 아직 미실행 상태다.

### 1.4 레거시 WebMCP 공용 브리지 & AI 마이크로 위젯 (구현 완료 — Phase 4, Pillar C)

- **모듈**: `agent/src/shared.ts`, `agent/src/bridge.ts`, `element/src/index.ts`, `packages/fp/examples/legacy/`.
- **문서 단위 공용 브리지 (`lithent/agent/shared`)**:
  - `getSharedAgentBridge({ document?, webmcp?, target? })`가 버전이 붙은 `Symbol.for` 키로 `Document`당 단일 브리지를 공유한다(`DC-5`). 프레임별 `Document`는 격리되며, `Document` 없는 서버(SSR) 호출은 예외를 던진다.
  - `registerAction` / `registerState`는 첫 등록을 유지하고 중복 명령형 등록은 예외를 던진다. 위젯 게시 충돌은 `agent-error` 이벤트로 보고하며 로컬 브리지에는 보존한다.
  - `confirm: true` 호출 시 기본 모달 다이얼로그(이름·설명·검증된 인자)를 표시하며, 호스트의 `setConfirmHandler`나 도구별 확인 함수로 덮어쓸 수 있다.
- **에이전트 내장 Custom Element (`defineElement`)**:
  - `agent: { webmcp, exposeBridge, scopeId }` 옵션 지정 시 `lithent/agent/shared`를 비동기 로드해 `<AgentScope>` 내부에 마운트한다(`agent` 미지정 시 기존 동기 마운트 유지).
  - 동일 문서 이동 시 스코프를 유지하고, 제거 시 마이크로태스크 뒤 도구·상태·대기 중 다이얼로그·`element.agentBridge`를 해제한다. 다른 문서로 이동 시 기존 스코프를 즉시 해제하고 새 문서에 재마운트한다.
- **크로스 프레임워크 공유 및 `axtape` 어댑터 프로토타입 (`packages/fp/examples/legacy/`)**:
  - React(`@stateref/connect-react`)·Vue(`@stateref/connect-vue`) 호스트와 Lithent Custom Element 위젯이 동일 `state-ref` 스토어 및 `state-ref/draft` 리뷰를 공유한다.
  - `adapter.mjs` / `generate.mjs`는 `axtape@1` 클릭/핀 기록에서 허용 목록(allowlist) 내 액션만 선택·검증해 확인 게이트가 붙은 `fp-pack` 어댑터 모듈을 미리보기로 생성한다(호스티드 LLM 호출·자동 실행 없음).

### 1.5 AI-First 자동 스코프 CSS & 3-Layer 디자인 시스템 (구현 완료 — Phase 6–7, Pillar D, `#226`)

> Phase 5(`40984d7`)에서 `DC-8`–`DC-14`가 확정되었고, Phase 6(`81a3e7d`)에서 자동 스코프 CSS·Shadow DOM·`lithent/live` 이식성이, Phase 7에서 Layer 2 레이아웃 프리미티브, Design System Manifest, `ax-dx` 정적 CSS 가드레일, 개발 전용 `layoutAudit` 역매핑이 구현되었다. Lithent 2.0.0 필수 출시 게이트에 포함된다(`DC-14`).

- **3-Layer 계약 (구현 완료 — Phase 6–7)**:
  - **Layer 1 (`createLithent/shared/tokens.css`)**: `@layer tokens` 아래 시맨틱 CSS 변수(색상·간격·타이포·반경·그림자). `:root, :host` 선언으로 Light DOM·Shadow DOM·`lithent/live`를 자연스럽게 관통.
  - **Layer 2 (`createLithent/shared/ui/`, `#173`, `DC-12`)**: copy-owned 무상태 레이아웃 프리미티브 `<Stack>`, `<Row>`, `<Grid>`(`Layout.tsx` + `Layout.scoped.css`). 전역 CSS 클래스 0개, 토큰 기반 TS props(`SpaceToken`, `AlignValue`, `JustifyValue`, `GridCols`, `GridMinWidth`) 노출, Light DOM 0B 런타임 및 Shadow DOM `adoptedStyleSheets` 자동 채택 검증.
  - **Layer 3 (기능/화면 컴포넌트)**: `OrderPage.tsx` + `OrderPage.scoped.css` 쌍으로 화면 고유 레이아웃·반응형 `@container` 스타일을 100% 격리(`DC-8`).
- **빌드·런타임 파이프라인 (구현 완료 — Phase 6)**:
  - **모듈**: `packages/lithentVite/src/scopedCss.ts`, `element/src/scoped.ts`(`lithent/element/scoped`), `packages/router/examples/live-views/promote.mjs`.
  - 옵트인(`DC-8`): side-effect `*.scoped.css` import만 자동 스코핑한다(value import 및 `?inline`/`?raw`/`?url` 쿼리, 일반 `.css`는 비대상).
  - 스코핑(`DC-9`, `DC-10`): `@lithent/lithent-vite` + Lightning CSS `Selector` visitor가 `.scoped.css` 파일 경로 기준 결정적 해시(`data-l-<hash>`)를 생성하고, 내장 HTML JSX/`fTags`/`h` 태그에 `data-l-<hash>=""`를 부착한다(자식 커스텀 컴포넌트·Fragment 미부착 도넛 스코핑). CSS 셀렉터는 `:where([data-l-<hash>])` 형태로 재작성하고 단독 pseudo-element(`::slotted()`, `::part()`, `::backdrop`)는 보존한다.
  - 탈출구(`DC-11`): `.prose :global(h2)`, `:global(h2, h3)` → `:is(h2, h3)`, `:global([data-density="compact"]) .card` 지원.
  - Light DOM Vite/Router 빌드: 라우트별 정적 CSS 분할 + `screenSize()`(`#188`) 측정, **운영 JS 스타일 런타임 0B**, SSR/클라이언트 동일 해시 파리티.
  - Shadow DOM(`lithent/element/scoped`): `scopedCss: { shadow: true | 'only' }` 설정 시 컴파일된 지연 `ref`(`createScopeRef` / `mergeScopeRef` / `withScopeRef`)가 문서별 `WeakMap` + `doc.defaultView.CSSStyleSheet`로 `adoptedStyleSheets`에 1회 등록(HMR 인플레이스 교체·안전 `<style data-lithent-scoped>` 폴백·다중 spread/혼합 `ref` 보존). `lithent/element`(1,000B Brotli)에 0B 추가, Light DOM 0B 트리셰이킹.
  - `lithent/live`: `promote.mjs`가 `styles` 배열을 재작성 없이 `<name>.scoped.css`로 기록하고 `import './<name>.scoped.css'`를 추가한다(실패 시 `.tsx`와 `.scoped.css` 모두 안전 롤백).
- **개발/CLI 전용 도구 (운영 0B, 구현 완료 — Phase 7)**:
  - **Design System Manifest** (`packages/lithentVite/src/designSystem.ts`, `packages/router/src/design-system.ts`): `lithent-router routes --json`(`describeRoutes`)과 Dev MCP `lithent_get_design_system`에서 `tokens.css` 변수/카테고리 + `ui/` 컴포넌트(`<Stack>`/`<Row>`/`<Grid>` 포함) prop/variant 스키마를 컴팩트 JSON으로 노출(`tokens.css`/`ui/` 미존재 앱에서는 생략). Layer 2 파일(`src/ui/Layout.tsx`, `src/ui/Layout.scoped.css`) 변경 시 `describeRoutes({ target })`로 영향 라우트 역조회(`#188` RQ-4).
  - **`ax-dx` 정적 CSS 가드레일** (`packages/lithentVite/src/cssGuardrails.ts`, `#188` RQ-8, `DC-11`, `DC-13`):
    - `global-leak`: `*.scoped.css`의 단독 bare `:global(...)` 감지 + `tokens.css` 존재 앱에서 비허용 일반 `.css` 누수 감지(`tokens.css`/`reset.css`/`normalize.css`/`fonts.css`/`global.css` 허용, `tokens.css` 미존재 1.x 앱 오탐 0).
    - `token-bypass`: `*.scoped.css` 내 하드코딩 색상(`#hex`, `rgb/hsl/oklch/...`) 감지(`tokens.css` 존재 시 기본 `'warn'`, 미존재 시 자동 생략, `guardrails: { tokens: 'error' }` 옵트인 빌드 차단, `var(--*, fallback)`·`--local`·`/* lithent-css-ignore */`·`/* lithent-css-ignore-file */` 지원).
    - `class-mismatch`: 정적 `class="..."` ↔ `*.scoped.css` 오타/미사용 클래스 감지(동적 class 표현식·spread가 있는 파일은 생략해 오탐 0).
  - **개발 전용 `data-l-<hash>` 역매핑 & `layoutAudit` 연동** (`lithent:scoped-css-dev` `apply: 'serve'`, `packages/router/src/axtape.tsx`): `/@lithent-scoped-css/map` HTTP 엔드포인트, `/@lithent-scoped-css/client`(`window.__LITHENT_SCOPED_CSS_MAP__` + HMR `lithent:scoped-css:map`), Dev MCP `lithent_get_design_system({ scopeAttr })`, 그리고 `@lithent/router/axtape`의 `resolveScopedCssSource` / `enrichLayoutAudit`(운영 `NODE_ENV=production` no-op, 운영 번들 0B).

## 2. 결정 체크리스트

### 확정된 결정 (`#216` D1–D7)

- [x] **DC-1 (확정 2026-12-25, `#216` D1): `ctx` 의존 스텝에 커링 콜백을 `fp-pack` `pipe` 안에서 직접 사용한다** (`RQ-1`).
  - _선택_: (a) 커링 콜백 직접 사용 (`withDerived('k', c => ...)`, `withActions(c => ({ ... }))`).
  - _근거_: TS 5.6.3 PoC에서 15연속 스텝을 0-annotation으로 추론하고 10개 `@ts-expect-error` 가드를 통과했다.
  - _버린 대안_: (b) 직접 `(c) => addDerived(...)` 형태, (c) 전용 `pipeComponent` 오버로드.
  - _검증_: `packages/fp/src/tests/types.test.tsx`, `M-1`.
- [x] **DC-2 (확정 2026-12-25, `#216` D2): 제로 의존성 `lithent` 코어를 유지하고 `@lithent/fp` + `fp-pack`을 기본 스택으로 분리한다** (`RQ-1`, `RQ-2`).
  - _선택_: (a) `lithent` 코어 변경 없음 + 워크스페이스 패키지 `@lithent/fp`(`packages/fp`) + `fp-pack` peerDependency.
  - _근거_: `@lithent/fp` 코어 739B Brotli(`fp-pack` 포함 1,088B Brotli)로 작게 유지하면서 단일 `SideEffect` 인스턴스를 공유하고 1.x 코어 순수성을 지킨다.
  - _버린 대안_: (b) `lithent` 코어에 경량 자체 `pipe` 내장.
  - _검증_: `pnpm build:fp`, `pnpm test:fp`, `M-1`, `M-8`.
- [x] **DC-3 (확정 2026-12-25, `#216` D3): 평탄 컨텍스트 + 구조적 컴파일 타임 키 충돌 가드를 사용한다** (`RQ-1`).
  - _선택_: (a) `c.count`, `c.actions` 평탄 접근 + `NoDuplicateKey<K>`, `ReservedContextKey`, `NoDuplicateActionKeys<C, A>`.
  - _근거_: 보일러플레이트를 최소화하면서도 키 덮어쓰기 실수를 타입 단계에서 즉시 차단한다.
  - _버린 대안_: (b) `c.state.count`, `c.derived.*` 네임스페이스 분리.
  - _검증_: `packages/fp/src/tests/types.test.tsx`, `M-1`.
- [x] **DC-4 (확정 2026-12-26, `#216` D4): SSR 라우트는 Stage A named export를 유지하고 Stage B(`definePage`)는 보류한다** (`RQ-5`).
  - _선택_: (a) 최상위 `loader`, `action`, `middleware`, `default` export 유지 + 내부 본문에서 `pipeAsyncSideEffect` / `@lithent/router/fp` 사용.
  - _근거_: 현재 `split-route.ts` 클라이언트 분할기와 `+types` 생성기가 named export에 의존하며, 단일 `definePage(pipe(...))`는 서버 의존성이 클라이언트 컴포넌트 클로저로 캡처될 위험이 있다. 제한된 문법으로 스텝 제거와 타입 추론을 보장할 수 있을 때만 Stage B를 재검토한다.
  - _버린 대안_: (b) Stage B `definePage(pipe(...))` 단일 파이프 DSL + AST 스트리핑.
  - _검증_: `packages/router/src/tests/fp.test.ts`, `packages/router/examples/live-views/views.test.mjs`, `M-3`.
- [x] **DC-5 (확정 2026-12-27, `#216` D5): 문서 단위 버전드 `Symbol.for` 레지스트리로 공용 `AgentBridge`를 발견한다** (`RQ-6`).
  - _선택_: (a) `lithent/agent/shared`가 소유 `Document` 위의 버전드 `Symbol.for` 심볼을 사용하며 SSR 싱글턴을 두지 않는다.
  - _근거_: 별도 번들로 로드된 레거시 어댑터와 `<lithent-element>` 위젯이 동기적으로 같은 카탈로그를 찾고, iframe·SSR 간 격리를 보장한다.
  - _버린 대안_: (b) DOM 커스텀 이벤트(`lithent:agent-bridge`) 핸드셰이크.
  - _검증_: `element/src/tests/agent.test.ts`, `packages/fp/examples/legacy/cart.spec.mjs`, `M-4`.
- [x] **DC-6 (확정 2026-12-25, `#216` D6): UI 렌더 가드는 `withGuard`로 자동 단락하고, 서버/액션 파이프라인은 명시적 `SideEffect`를 유지한다** (`RQ-3`).
  - _선택_: (b) `withGuard((c, props) => cond, fallback)`를 `render()`가 자동 처리하고, 명시적 `guard`/`SideEffect`는 서버·액션 파이프라인용으로 보존한다.
  - _근거_: UI 컴포넌트마다 `runPipeResult(pipeSideEffect(...))` 보일러플레이트를 노출하지 않으면서도 서버 경계의 명시적 단락 모델을 지킨다.
  - _버린 대안_: (a) 모든 컴포넌트 렌더에서 명시적 `pipeSideEffect` + `runPipeResult` 요구.
  - _검증_: `packages/fp/src/tests/core.test.tsx`, `M-2`.
- [x] **DC-7 (확정 2026-12-25, `#216` D7): 기존 5-스택 기반의 경량 검토 가능성(Reviewability)과 Core-6 Golden Path를 채택한다** (`RQ-3`, `RQ-4`, `RQ-10`).
  - _선택_: (b) `defineAction({ writes })` + `state-ref/draft` 렌즈 경로 검증, `withInspection` JSON 구조 노출 + `axtape` 인과 추적, Core-6 중심 문서·스킬 및 소수 범용 Behavior(3–5개).
  - _근거_: ~1KB 클라이언트 예산을 유지하면서 AI 수정의 안전 경계와 검토 가능성을 확보한다.
  - _버린 대안_: (a) 개발 모드 Proxy 읽기 추적기 + AST PR 요약 봇 + 3-정책 비동기 스케줄러(`latest`/`queue`/`parallel`).
  - _검증_: `packages/fp/src/tests/agent.test.tsx`, `packages/fp/src/tests/draft.test.tsx`, `e2e/fp.spec.ts`, `M-2`, `M-7`.

### 확정된 결정 (Phase 5 — Styling Track `#226` D1–D6, 2.0 범위 및 `withStore` 확장)

- [x] **DC-8 (확정 2026-12-31, `#226` D1): 스코프 CSS 옵트인에 명시적 파일 접미사 `*.scoped.css`를 사용한다** (`RQ-7`).
  - _선택_: (a) `import './Card.scoped.css'` 명시적 접미사 규칙. 일반 `.css`(`tokens.css`, `reset.css`, 서드파티, 1.x 앱 CSS)는 전역 유지.
  - _근거_: 1.x 앱(`App.tsx` + `App.css`) 점진적 도입 시 브레이킹 체인지가 없고, 파일명 자체로 스코프 여부가 확정되어 `ax-dx` 무오탐 정적 분석(`#188` RQ-8)·1:N import·Shadow DOM 지연 시트 매핑이 모두 결정적으로 동작한다.
  - _버린 대안_: (b) 형제 `Card.css` 자동 스코핑(1.x 호환성 깨짐 및 이름 불일치 시 조용한 전역 누수 위험), (c) `?scoped` import 쿼리(TS/IDE 및 파일 단독 판별 불편).
  - _검증_: `packages/lithentVite/src/tests/scoped-css.test.ts`, `phase7-design-system.test.ts`, `e2e/templates.spec.ts` 통과 (`M-5` 수동 확인 예정).
- [x] **DC-9 (확정 2026-12-31, `#226` D2): 속성 셀렉터 재작성(`.card:where([data-l-<hash>])`)으로 CSS를 스코핑한다** (`RQ-7`, `RQ-8`).
  - _선택_: (a) 내장 HTML JSX 태그에만 `data-l-<hash>`를 부착하고, Lightning CSS로 셀렉터를 특이성 증가 0의 `:where([data-l-<hash>])` 형태로 재작성한다.
  - _근거_: Fragment/다중 루트에서도 완벽한 도넛 스코핑을 보장하고, 전 브라우저·Shadow DOM에서 100% 동일하게 동작하며, DOM 요소의 `data-l-<hash>` 속성에서 `@axtape/core` `layoutAudit`의 `.scoped.css` 역매핑으로 1:1 직결된다. `:where(...)`로 요소 셀렉터 특이성 상승 문제도 차단한다.
  - _버린 대안_: (b) 네이티브 CSS `@scope`(Fragment/다중 루트에서 도넛 경계 붕괴, 구형 브라우저 호환성 위험, `layoutAudit` 역매핑 모호성).
  - _검증_: `packages/lithentVite/src/tests/scoped-css.test.ts`, `element/src/tests/element-scoped.test.ts`, `packages/router/src/tests/scoped-css-router.test.ts` 통과 (`M-5` 수동 확인 예정).
- [x] **DC-10 (확정 2026-12-31, `#226` D3): 다중 컴포넌트 `.tsx` 파일은 파일 단위로 스코프를 공유하며, 해시는 `.scoped.css` 경로 기준으로 생성한다** (`RQ-7`).
  - _선택_: (a) 파일 단위 스코프 공유(CSS Modules 패리티) + `.scoped.css` 파일 경로 기반 결정적 해시.
  - _근거_: 한 파일 내 복합 컴포넌트(`Tabs`+`TabList`+`Tab`)와 일반 JSX 헬퍼 함수(`renderRow()`)를 AST 휴리스틱 없이 100% 결정적으로 스코핑한다. 해시를 `.scoped.css` 경로 기준으로 생성해 여러 `.tsx`가 같은 `.scoped.css`를 공유 import해도 CSS 중복 출력이 없고 `layoutAudit` 역매핑이 1:1을 유지한다.
  - _버린 대안_: (b) 컴포넌트별 AST 스코핑(단일 `.scoped.css` ↔ 다중 컴포넌트 매핑 불가, JSX 헬퍼 판별 실패 및 복잡도 급증).
  - _검증_: `packages/lithentVite/src/tests/scoped-css.test.ts` 통과 (`M-5` 수동 확인 예정).
- [x] **DC-11 (확정 2026-12-31, `#226` D4): `innerHTML` 및 외부 DOM 탈출구로 `:global(...)`을 지원하고, 단독 bare `:global(...)`은 `ax-dx`에서 경고한다** (`RQ-7`, `RQ-9`).
  - _선택_: (a) `:global(...)` 문법 지원(`.prose :global(h2)` → `.prose:where([data-l-<hash>]) h2`, `:global([data-density="compact"]) .card` 조상 매칭 포함) + Phase 7 `ax-dx`에서 스코프 셀렉터 없는 단독 bare `:global(...)` 전역 누수 경고.
  - _근거_: `DC-9`(속성 셀렉터)와 단일 모델로 브라우저/Shadow DOM 호환성을 100% 유지하면서, `innerHTML`·서드파티 DOM 위젯과 외부 조상 매칭을 익숙한 문법 하나로 해결한다.
  - _버린 대안_: (b) `innerHTML` 전용 `@scope` 병행(브라우저 호환성 위험 재발 및 이중 모델), (c) `:deep(...)` 전용(외부 조상 컨텍스트 매칭 불가).
  - _검증_: `packages/lithentVite/src/tests/scoped-css.test.ts`, `phase7-design-system.test.ts` 통과 (`M-5`, `M-6` 수동 확인 예정).
- [x] **DC-12 (확정 2026-12-31, `#226` D5): 반복 레이아웃 패턴은 소규모 Layer 2 프리미티브(`<Stack>`, `<Row>`, `<Grid>`)로 제공한다** (`RQ-7`, `RQ-9`, `RQ-10`).
  - _선택_: (a) `#173` copy-owned `ui/` 구조에 맞춘 얇은 무상태 Layer 2 컴포넌트 `<Stack>`, `<Row>`, `<Grid>` + `ui/Layout.scoped.css`.
  - _근거_: 전역 CSS 클래스 0개 원칙을 지키면서 `ShadowRoot` 내부에서도 `adoptedStyleSheets`로 자동 동작하고, 토큰 기반 TS props 검증 및 Design System Manifest(`lithent-router routes --json`) 자동 노출을 얻는다. 복잡한 레이아웃은 Layer 3 `*.scoped.css`에 작성한다.
  - _버린 대안_: (b) 전역 레이아웃 유틸리티 클래스(`.l-row` 등 — Shadow DOM 비호환, TS 미검증, 미니 Tailwind 비대화 위험), (c) 프리미티브 없음(매 화면 보일러플레이트 래퍼 클래스 반복).
  - _검증_: `phase7-design-system.test.ts`, `design-system-routes.test.ts`, `dogfooding.test.tsx`, `e2e/templates.spec.ts` 통과 (`M-6`, `M-7` 수동 확인 예정).
- [x] **DC-13 (확정 2026-12-31, `#226` D6): 디자인 토큰 가드레일은 `tokens.css` 존재 시 기본 `'warn'`, 빌드 차단은 옵션 옵트인으로 둔다** (`RQ-9`).
  - _선택_: (a) `'off' | 'warn' | 'error'` 구성. `tokens.css`가 존재하는 프로젝트에서 기본 `'warn'`(미존재 시 자동 생략), 빌드 차단(`'error'`)은 Vite 플러그인 옵션으로 옵트인, 국소 예외는 `/* lithent-css-ignore */` 주석 지원.
  - _근거_: `#188` RQ-5("켠 앱에서만 빌드 차단") 및 RQ-8("정상 앱 오탐 0") 원칙과 완전히 일치하며, 개발 콘솔/Dev MCP 경고로 AI 자가 복구 루프를 유지하면서 CI 강제 옵션도 제공한다.
  - _버린 대안_: (b) 기본부터 `'error'` 빌드 차단(프로토타이핑·기존 앱 마찰로 가드레일 비활성화 유도), (c) 기본 `'off'`(3-Layer 신규 프로젝트에서 AI 토큰 우회 피드백 누락).
  - _검증_: `packages/lithentVite/src/tests/phase7-design-system.test.ts` 정탐/무오탐 테스트 통과 (`M-6` 수동 확인 예정).
- [x] **DC-14 (확정 2026-12-31): Pillar D (`#226`, Phase 6–7 전체)를 Lithent 2.0.0 필수 출시 게이트에 포함한다** (`RQ-7`, `RQ-8`, `RQ-9`, `RQ-10`, `RQ-11`).
  - _선택_: (a) Phase 5 → 6 → 7 → 8 → 9 → 10 순서로 Pillar A–D 4대 축을 모두 포함한 Lithent 2.0.0 완결 출시.
  - _근거_: `create-lithent` 템플릿 4종, 2.0 통합 문서, `SKILL.md`, Dogfooding을 3-Layer `*.scoped.css`까지 포함해 한 번에 완성하여 2.0→2.1 이중 개편을 방지하고 AI-First 2.0 모델을 완결한다.
  - _버린 대안_: (b) Pillar D 전체를 2.1 트랙으로 분리, (c) Phase 6만 2.0.0 포함하고 Phase 7을 2.1로 분리.
  - _검증_: Phase 6–10 자동·브라우저 게이트 통과 (`M-5`–`M-8` 수동 확인 예정).
- [x] **DC-15 (확정 2026-12-31, 구현 완료 — Phase 9): 일반 `withStore(key, source, { agent })`에도 `<AgentScope>` 읽기 노출을 확장 지원한다** (`RQ-3`).
  - _선택_: (a) `WithStoreOptions<T>`에 `agent?: string; agentDraft?: false`를 추가해 일반 `store()`/`lstore()`도 `agentState(options.agent, () => storeValue)`로 노출한다. `packages/fp/src/core.ts`에서 `{ agentDraft: false }` 분기 및 2-인자 단축형 `TypeError` 방어를 함께 구현했다.
  - _근거_: `withState(..., { agent })`와의 API 비대칭을 2.0.0 공개 API 고정 전에 제거하고, `agent`(읽기 노출)와 `agentDraft: true`(쓰기 트랜잭션 격리)를 직교 옵션으로 정리한다.
  - _버린 대안_: (b) `agentDraft: true` 전용 유지(일반 읽기 전용 공용 스토어 노출 시 수동 `withMount`+`agentState` 보일러플레이트 필요).
  - _검증_: `packages/fp/src/tests/agent.test.tsx`, `packages/fp/src/tests/types.test.tsx` 듀얼 코어·타입 검증 통과 (`M-2` 수동 확인 예정).
