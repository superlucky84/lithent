# Lithent 2.0 — Pipeline-First Authoring, Unified AI/Agent Bridge & Full-Stack SSR Pipelines (#216) — 설계

요구사항은 [REQUIREMENTS.md](./REQUIREMENTS.md), 단계별 구현 및 검증 이력은 [IMPLEMENT.md](./IMPLEMENT.md), 수동 확인 절차는 [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)에 있다.

> 이 문서는 **구현 완료된 동작(Phase 0–4, `main` `bfa2a85`)**과 **제안/미확정 설계(Styling Track `#226`, Phase 5)**를 명시적으로 구분한다.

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

### 1.2 Layer 2: 통합 AI/Agent 브리지, 트랜잭션 드래프트 & Live 런타임 (구현 완료 — Phase 2, Pillar A)

- **모듈**: `packages/fp/src/agent.ts`, `packages/fp/src/draft.ts`, `live/src/runtime/fpSymbols.ts`.
- **통합 선언**:
  - `withState(key, init, { agent })`와 `withStore(key, watch, { agentDraft: true, agent })`(단축형 `withStore(watch, { agentDraft: true, agent })`)가 가장 가까운 `<AgentScope>`의 브리지에 상태를 노출한다. (일반 `WithStoreOptions`에는 현재 `agent` 옵션이 없다.)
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

### 1.5 AI-First 자동 스코프 CSS & 3-Layer 디자인 시스템 (제안 / 미착수 — Pillar D, `#226`)

> 아래 내용은 `#226`의 제안 설계이며, `DC-8`–`DC-13` 결정 완료 후 구현에 착수한다.

- **3-Layer 계약**:
  - **Layer 1 (`tokens.css`)**: `@layer tokens` 아래 ~50개 시맨틱 CSS 변수(색상·간격·타이포·반경·그림자). Shadow DOM과 `lithent/live`를 자연스럽게 관통.
  - **Layer 2 (`ui/` 컴포넌트, `#173`)**: 각 컴포넌트가 자체 스코프 `.css`를 소유하고 타입이 지정된 TS props만 노출(전역 CSS 클래스 비노출).
  - **Layer 3 (기능/화면 컴포넌트)**: `OrderPage.tsx` + `OrderPage.css` 쌍으로 화면 고유 레이아웃을 100% 격리.
- **빌드·런타임 파이프라인**:
  - `@lithent/vite` + Lightning CSS가 내장 HTML JSX 태그에 결정적 스코프 속성(`data-l-<hash>`)을 부여하고 CSS 셀렉터를 재작성(또는 `@scope` — `DC-9`). 자식 커스텀 컴포넌트에는 부여하지 않는 도넛 스코핑.
  - Light DOM Vite/Router 빌드: 라우트별 정적 CSS 분할 + `screenSize()`(`#188`) 측정, **운영 JS 스타일 런타임 0B**, SSR FOUC 없음.
  - Shadow DOM(`lithent/element`): 컴파일 시 부착된 지연 시트 참조를 마운트 시 `el.getRootNode()` 기준 `WeakSet<Document | ShadowRoot>` 캐시로 `adoptedStyleSheets`에 1회 등록(Light DOM 빌드에서는 0B 트리셰이킹).
  - `lithent/live`: 기존 `{ code, styles }` 분리 구조와 일치시켜 Pillar B 승격 호환 유지.
- **개발/CLI 전용 도구 (운영 0B)**:
  - Design System Manifest(`lithent graph --json`, Dev MCP): `tokens.css` 변수 + `ui/` prop/variant 스키마 JSON, Layer 2 변경 시 영향 라우트 역조회(`#188` RQ-4).
  - `ax-dx` 정적 CSS 가드레일(`#188` RQ-8 준수): 전역 셀렉터 누수, 하드코딩 색상 토큰 우회, 정적 `class="..."` ↔ `.css` 불일치 검사(동적 클래스 표현식 파일은 오탐 방지를 위해 미사용 경고 생략).
  - `@axtape/core` `layoutAudit` 역매핑: 개발 전용 `data-l-<hash> → { cssFile, componentFile }` 맵.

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

### 미확정 결정 (Styling Track `#226` D1–D6 — `TBD`)

- [ ] **DC-8 (`TBD`, `#226` D1): 스코프 CSS 옵트인 규칙** (`RQ-7`).
  - _후보_: 형제 `import './Card.css'` 자동 스코핑 vs 명시적 `import './Card.scoped.css'`(또는 `?scoped`)로 서드파티·레거시 비스코프 CSS 호환 유지.
  - _검증 예정_: Phase 5 결정 후 Phase 6 단위/통합 테스트 및 `M-5`.
- [ ] **DC-9 (`TBD`, `#226` D2): CSS 스코핑 메커니즘** (`RQ-7`, `RQ-8`).
  - _후보_: 속성 셀렉터 재작성(`.card[data-l-<hash>]`) vs 네이티브 CSS `@scope` (브라우저 지원 및 Shadow DOM 상호운용 비교).
  - _검증 예정_: Phase 6 듀얼 코어·브라우저 테스트 및 `M-5`.
- [ ] **DC-10 (`TBD`, `#226` D3): 다중 컴포넌트 `.tsx` 파일 스코프 단위** (`RQ-7`).
  - _후보_: 파일 단위 스코프 공유(CSS Modules 파리티) vs 컴포넌트별 AST 스코핑.
  - _검증 예정_: Phase 6 테스트 및 `M-5`.
- [ ] **DC-11 (`TBD`, `#226` D4): `innerHTML` 탈출구 문법** (`RQ-7`).
  - _후보_: `:global(...)` 지원 vs `@scope` 기반 처리.
  - _검증 예정_: Phase 6 테스트 및 `M-5`.
- [ ] **DC-12 (`TBD`, `#226` D5): 반복 레이아웃 패턴 작성성** (`RQ-7`, `RQ-9`).
  - _후보_: 소규모 Layer 2 프리미티브(`<Stack>`, `<Row>`, `<Grid>`) vs 소수의 선별된 레이아웃 유틸리티 허용.
  - _검증 예정_: Phase 7–8 dogfooding 및 `M-6`, `M-7`.
- [ ] **DC-13 (`TBD`, `#226` D6): 디자인 토큰 가드레일 기본 강도** (`RQ-9`).
  - _후보_: 개발 경고(warning) 기본 vs `ax-dx` 옵트인 빌드 오류.
  - _검증 예정_: Phase 7 가드레일 테스트 및 `M-6`.
