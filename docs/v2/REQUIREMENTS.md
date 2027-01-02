# Lithent 2.0 — Pipeline-First Authoring, Unified AI/Agent Bridge & Full-Stack SSR Pipelines (#216) — 요구사항

이슈: [#216](https://github.com/superlucky84/lithent/issues/216) (마스터 로드맵), [#226](https://github.com/superlucky84/lithent/issues/226) (Styling Track / Pillar D).
관련 이슈: [#173](https://github.com/superlucky84/lithent/issues/173), [#177](https://github.com/superlucky84/lithent/issues/177), [#178](https://github.com/superlucky84/lithent/issues/178), [#180](https://github.com/superlucky84/lithent/issues/180), [#181](https://github.com/superlucky84/lithent/issues/181), [#185](https://github.com/superlucky84/lithent/issues/185), [#186](https://github.com/superlucky84/lithent/issues/186), [#188](https://github.com/superlucky84/lithent/issues/188), [#204](https://github.com/superlucky84/lithent/issues/204).

- **문서 위치**: `docs/v2/`. 설계와 결정 목록은 [DESIGN.md](./DESIGN.md), 단계별 계획과 변경 파일 이력은 [IMPLEMENT.md](./IMPLEMENT.md), 릴리스 수동 확인 항목은 [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)에 둔다.
- **코드 범위**:
  - 구현 완료(Phase 1–4): `packages/fp/`(`@lithent/fp`, `@lithent/fp/behaviors`, `examples/legacy/`), `live/src/runtime/fpSymbols.ts`, `packages/router/src/fp.ts`, `packages/router/src/server.tsx`, `packages/router/examples/live-views/`, `agent/src/shared.ts`, `agent/src/bridge.ts`, `element/src/index.ts`, `e2e/fp.spec.ts`, `scripts/verify-release.mjs`.
  - 예정 범위(Phase 6–10): `packages/lithentVite/`, `packages/router/`(라우트 CSS 분할·`screenSize()` 연동), `element/`, `live/`, `packages/fp/`(`DC-15` 일반 `withStore(..., { agent })` 및 Phase 9 하드닝), `createLithent/`, `lithent-agent-addon.md`, `skills/lithent/`, `lithentDocs/`.
- **현황** (2027-01-01, 기준 `main` 커밋 `bfa2a85`, 작업 브랜치 `feat/v2-phase5`):
  - **구현 완료**: Phase 0(PoC) 및 Phase 1–4(PR [#221](https://github.com/superlucky84/lithent/pull/221), [#228](https://github.com/superlucky84/lithent/pull/228), [#229](https://github.com/superlucky84/lithent/pull/229), [#230](https://github.com/superlucky84/lithent/pull/230))는 `main`에 병합되었다. `feat/v2-phase5`에 Phase 5(`40984d7`), Phase 6(`81a3e7d`), Phase 7(`079e1bd`), Phase 8(`49ad367`), 그리고 **Phase 9**(Test Hardening: `DC-15` 일반 `withStore(..., { agent })` + `{ agentDraft: false }` 방어, `Partial Apply` 실패 복구, `promote.mjs` 자유 변수 추출·패키지 심볼 매니페스트·`--pr` 경계 테스트, `split-route.ts` FP 격리, Light DOM 0B 런타임 회귀, 전체 듀얼 코어·툴체인 검증)와 **Phase 10** 자동/브라우저 통합 검증(Pillar A–D E2E 40/40, `verify-release.mjs` ALL PASS, `size-report.js` 9/9)까지 완료되었다.
  - **릴리스 수동 승인 대기**: Phase 10의 외부/수동 게이트(`M-3` 실제 GitHub `--pr` 발행, `M-8` 외부 `js-framework-benchmark` 측정 — 단 `src/`·`lithentConcurrent/src/` 변경 0줄 확인 완료, 사람 최종 수동 승인 및 `#216`/`#226` 이슈 최종 동기화)만 남아 있다.

## 1. 목적

Lithent 1.x의 이중 모드 드리프트(`mount` vs `lmount`, 여러 템플릿 스타일, UI 상태와 `agentState`/`agentAction`의 이중 배선 — `#204`)를 해소하고, **`lithent` + `state-ref` + `fp-pack` + `axtape` + WebMCP** 5대 생태계 자산을 하나의 파이프라인 우선(Pipeline-First) 작성·런타임 모델로 통합한다.

사람은 위에서 아래로 읽히는 단일 수직 구조(*State → Derived → Actions → Effects → Guards → View*)로 코드를 빠르게 검토할 수 있어야 하며, AI 에이전트는 국소적인 단일 스텝 편집과 안전한 트랜잭션 경계 안에서 UI를 조작·생성·승격할 수 있어야 한다.

## 2. 요구사항

### 구현 완료 범위 (Phase 0–9)

- **RQ-1 (제로 애너테이션 파이프라인 작성 — `@lithent/fp`)**:
  - `fp-pack`의 `pipe` 위에서 6–15단계 컴포넌트 설정/렌더 파이프라인이 수동 파라미터 타입 애너테이션 없이 타입 추론되어야 한다.
  - 핵심 프리미티브(`component`, `withState`, `withStore`, `withDerived`, `withActions`, `withMount`, `withEffect`, `withLatestTask`, `withCache`, `render`, `guard`)와 수평 합성 헬퍼(`@lithent/fp/behaviors`: `withPagination`, `withDebounce`, `withKeyboardShortcut`)를 제공한다.
  - 컨텍스트 키 중복·예약 키 침범·액션 키 중복을 컴파일 타임에 차단하고, 기존 `mount`/`lmount` 및 무상태 함수 컴포넌트와 호환되어야 한다.
- **RQ-2 (코어 순수성, 듀얼 코어 및 성능 보전)**:
  - 제로 의존성 `lithent` 기본 코어(~5KB Brotli)와 `lithent-concurrent` 코어에 파이프라인/에이전트/스타일 런타임 의존성을 강제 추가하지 않는다.
  - 모든 2.0 기능은 기본 코어와 `lithent-concurrent` 두 코어에서 모두 동작해야 하며, `js-framework-benchmark`에서 성능 회귀가 없어야 한다. (Phase 1–9 전체 듀얼 코어 테스트 및 번들 예산 9/9 통과, `src/`·`lithentConcurrent/src/` 변경 0줄 확인; 외부 `js-framework-benchmark` 실측은 릴리스 게이트에서 최종 확인)
- **RQ-3 (UI 렌더 가드 및 통합 AI/Agent 브리지)**:
  - `withGuard((c, props) => cond, fallback)`로 `render()`가 UI 단락 렌더를 자동 처리하여 컴포넌트 작성자가 `pipeSideEffect`/`runPipeResult` 보일러플레이트를 직접 다루지 않게 한다(`DC-6`).
  - `withState(..., { agent })`, `withStore(..., { agentDraft: true, agent })`, `defineAction`, `withInspection`으로 선언한 상태·액션·구조 정보를 사람 UI와 `lithent/agent`(WebMCP, `confirm`)가 동일 클로저 위에서 공유한다.
  - *(Phase 9 구현 완료 — `DC-15`)* 일반 `withStore(key, source, { agent })`도 `<AgentScope>` 읽기 노출을 지원하며 `{ agentDraft: false }` 시 드래프트를 생성하지 않아 `agent`(읽기 노출)와 `agentDraft: true`(쓰기 트랜잭션 격리)가 직교하게 동작한다.
- **RQ-4 (Pillar A — AI 트랜잭션 드래프트 및 시각적 Diff 승인 UI, `#178`)**:
  - `withStore(..., { agentDraft: true })`가 에이전트 호출을 라이브 상태에 바로 쓰지 않고 컴포넌트당 단일 `state-ref/draft` 트랜잭션에서 격리 실행한다.
  - `defineAction({ writes })` 선언 경로를 실제 렌즈 경로와 대조해 범위 밖 쓰기·예외·반환된 `SideEffect` 시 자동 롤백(`discard`)한다(`DC-7`).
  - 인라인 필드 diff, 동시 편집 충돌 마커, 1-클릭 `Apply` / `Partial Apply` / `Discard` UI 프리미티브(`draftReview`)를 제공한다.
- **RQ-5 (Pillar B — SSR 라우터 파이프라인 및 `lithent/live` 영속화/승격, `#177`)**:
  - `@lithent/router/fp`(`guardRedirect`, `guardStatus`, `parseSearchStep`, `requestPipeline`)로 Stage A named export(`loader`/`action`/`middleware`/`default`) 내부 파이프라인과 선택적 SSR 요청 파이프라인을 제공하며, 기존 병렬 로더 실행 및 `split-route.ts` 클라이언트 번들 안전성을 유지한다(`DC-4`).
  - `lithent/live/runtime/fp` 옵트인 샌드박스에서 동일한 파이프라인 문법을 제공하고, 영속화를 ① **Source Promotion**(검토된 Live 소스 → 타입 안전 SSR 라우트, 선택적 `--pr`)과 ② **DB-Backed Live Route**(`/views/:id`, SQLite + 호스트 권한 제어) 두 경로로 실증한다.
- **RQ-6 (Pillar C — 레거시→WebMCP 공용 브리지 및 드롭인 AI 마이크로 위젯, `#180`, `#185`)**:
  - `defineElement`의 `agent: { webmcp, exposeBridge, scopeId }` 옵션으로 마운트/언마운트·문서 이동 시 자동 등록/해제 및 확인 다이얼로그를 연결한다.
  - `lithent/agent/shared`의 `getSharedAgentBridge()`로 레거시 페이지 어댑터와 `<lithent-element>` 위젯이 문서 단위 단일 WebMCP 카탈로그를 공유한다(SSR 싱글턴 금지, `DC-5`).
  - React/Vue 레거시 호스트와 Lithent 위젯이 `state-ref` 스토어 및 `state-ref/draft` 승인 흐름을 공유하고, `axtape` 기록/핀에서 사람 검토용 `fp-pack` 어댑터를 생성하는 프로토타입을 검증한다.
- **RQ-7 (Pillar D — AI-First 자동 스코프 CSS 및 3-Layer 디자인 시스템, `#226`, Phase 6–7 구현 완료)**:
  - Layer 1 `tokens.css`(전역 시맨틱 CSS 변수, `createLithent/shared/tokens.css`), Layer 2 타입 기반 copy-owned `ui/` 컴포넌트(`#173` 정렬, `<Stack>`/`<Row>`/`<Grid>` + `Layout.scoped.css` — `DC-12`, Phase 7 완료), Layer 3 컴포넌트 격리 `*.scoped.css`(`DC-8`) 계약을 도입한다.
  - `@lithent/lithent-vite` + Lightning CSS로 파일 단위 스코프 공유(`DC-10`, `.scoped.css` 경로 기준 해시)와 내장 HTML JSX/`fTags`/`h` 태그 `data-l-<hash>` 태깅·`:where([data-l-<hash>])` 속성 셀렉터 재작성(`DC-9`), `innerHTML`/외부 위젯용 `:global(...)` 탈출구(`DC-11`), SSR 파리티, `@lithent/router` 라우트별 CSS 분할 및 `screenSize()`(`#188`) 연동을 제공하며, Light DOM 운영 빌드에서 스타일 JS 런타임은 0B다(Phase 6 완료).
- **RQ-8 (Pillar D — Shadow DOM & `lithent/live` 스타일 이식성, `#226`, Phase 6 구현 완료)**:
  - `lithent/element/scoped`로 `ShadowRoot` 마운트 시 누락된 `CSSStyleSheet`를 `adoptedStyleSheets`에 지연 채택한다(`lithent/element` 1,000B 예산 유지, Light DOM 빌드에서는 0B로 트리셰이킹).
  - `lithent/live`의 `{ code, styles }` 분리 구조와 호환되어 Pillar B 승격(`promote.mjs`) 시 스타일 재작성 없이 `<name>.scoped.css`로 그대로 승격된다.
- **RQ-9 (Pillar D — 디자인 시스템 매니페스트, `ax-dx` CSS 가드레일 및 `layoutAudit` 역매핑, `#226`, `#188`, Phase 7 구현 완료)**:
  - `lithent-router routes --json`(`describeRoutes`)과 Dev MCP(`lithent_get_design_system`)에서 `tokens.css` 변수 및 `ui/` 컴포넌트 prop/variant 메타데이터(`<Stack>`/`<Row>`/`<Grid>` 포함)를 단일 컴팩트 JSON으로 노출하고, Layer 2 파일 변경 시 영향 라우트 역조회를 지원한다.
  - `#188` RQ-8(오탐 없음)을 만족하는 정적 CSS 가드레일(전역 셀렉터 누수·단독 bare `:global(...)`, 토큰 우회 하드코딩 색상, 정적 클래스 불일치 — 동적 클래스 표현식 파일 제외)을 제공한다. 토큰 가드레일은 `tokens.css`가 존재할 때 기본 `'warn'`으로 동작하며(`tokens.css` 미존재 시 자동 생략), `'error'` 빌드 차단은 플러그인 옵션으로 옵트인하고 국소 예외는 `/* lithent-css-ignore */` 주석을 지원한다(`DC-11`, `DC-13`).
  - 개발 전용(`apply: 'serve'`, 운영 0B) `data-l-<hash>` → `{ cssFile, componentFiles }` 역매핑(`/@lithent-scoped-css/map`, `window.__LITHENT_SCOPED_CSS_MAP__`, `@lithent/router/axtape` `resolveScopedCssSource`/`enrichLayoutAudit`)을 제공한다.

- **RQ-10 (Dogfooding, 템플릿 및 2.0 통합 문서/스킬, Phase 8 구현 완료)**:
  - 검색·페이지네이션·폼 검증·비동기 로딩·`agentDraft`·SSR·3-Layer 레이아웃을 포함한 복합 페이지 3종(`packages/fp/src/tests/dogfooding.test.tsx`)을 dogfooding해 1.x `lmount` 대비 AI 생성 및 사람 검토 품질을 비교하고 `DC-7`(`queue` 미추가)을 재확인했다([`DOGFOODING.md`](./DOGFOODING.md)).
  - `create-lithent` 템플릿(SSR `express` / SPA `basic` / Widget `widget` / Legacy Bridge `legacy-bridge`, `#181`)을 2.0 Pipeline + 3-Layer CSS(`tokens.css`, `ui/` `<Stack>`/`<Row>`/`<Grid>`, `*.scoped.css`) Golden Path로 갱신했다(`DC-12`, `DC-14`).
  - **Core-6 Golden Path**(`component`, `withState`, `withDerived`, `withActions`, `withEffect`, `render`), UI(`withLatestTask`) vs 서버(`pipeAsyncSideEffect` + `pipeWithDeps`) 비동기 경계, 표준 Behavior 계약, 3-Layer 스타일링 계약을 중심으로 2.0 통합 문서(`lithentDocs/src/pages/Pipeline*.tsx`, `ScopedCss*.tsx`), `lithent-agent-addon.md`, `skills/lithent/SKILL.md` 및 `reference/{fp,styling}.md`를 발행했다(`DC-7`, `DC-8`–`DC-15`).

### 계약 확정 / 최종 수동 게이트 범위 (Phase 10)
- **RQ-11 (2.0 출시 게이트 검증, 진행 중 — `DC-14`)**:
  - Zero-annotation TS 추론, 코어 ~5KB Brotli 및 `js-framework-benchmark` 0 회귀, `split-route.ts` 서버 코드 무유출, **Pillar A–D 4대 실증 조건 전부**를 2.0.0 필수 출시 게이트로 충족해야 2.0.0을 출시한다(`DC-14`). (자동·브라우저 게이트 통과 완료, 최종 수동 승인 및 `#216`·`#226` 동기화 대기)

## 3. 제약 및 가정

- **호환성**: `@lithent/fp`는 `lithent`와 `fp-pack`을 `peerDependencies`로 두어 기존 1.x 앱이 점진적으로 도입할 수 있어야 한다.
- **보안 및 권한 경계**:
  - `state-ref/draft` 트랜잭션 롤백은 바인딩된 `state-ref` 트리에만 적용되며, 로컬 변수·네트워크 호출·외부 부수효과는 롤백되지 않는다.
  - `defineAction({ writes })`, `confirm`, `getSharedAgentBridge`는 클라이언트 안전장치이며, 서버 인가·CSRF 방어·멀티유저 세션 검증은 애플리케이션 서버가 별도로 강제해야 한다.
  - `packages/router/examples/live-views`는 로컬 단일 사용자 예제이며, 운영 다중 사용자 배포에는 인증된 세션 기반 소유자 해석기가 필요하다.
  - `packages/fp/examples/legacy`의 어댑터 생성 프로토타입은 호스티드 모델 호출이나 생성 코드 자동 실행을 하지 않는다.
- **이식성**: Node 24(SQLite 예제 포함), Vite 8, TypeScript 5.6+, Chromium/Firefox/WebKit 브라우저 매트릭스 기준.

## 4. 하지 않는 것 (Non-Goals)

- **개발 모드 Proxy 읽기 의존성 추적기** (`DC-7`): 분기 의존적 읽기가 정적 의존성과 괴리되고 `axtape`와 중복되므로 구현하지 않는다.
- **전용 AST 기반 GitHub PR 요약 봇** (`DC-7`): 파서 유지비가 높고 선형 `pipe(...)` diff 자체가 이미 사람과 LLM이 읽기 쉽다.
- **다중 정책 비동기 스케줄러(`latest` / `queue` / `parallel`)** (`DC-7`): `@lithent/fp`에 RxJS-lite 복잡도를 넣지 않는다. `queue`는 Phase 5 dogfooding에서 반복 수요가 증명될 때만 재검토한다.
- **임의 `.css` → Atomic CSS JSX 로워링 컴파일러** (`#226`): 라우트별 CSS 분할 + Lightning CSS 최소화 + Brotli 압축으로 대체한다.
- **템플릿 문자열 CSS-in-JS 기본화 및 런타임 CSS 직렬화 엔진** (`#226`): 표준 `.css` 도구 생태계와 코어 0B 예산을 지킨다.
