# Lithent 2.0 — Pipeline-First Authoring, Unified AI/Agent Bridge & Full-Stack SSR Pipelines (#216) — 구현

요구사항은 [REQUIREMENTS.md](./REQUIREMENTS.md), 설계와 결정 목록은 [DESIGN.md](./DESIGN.md), 릴리스 수동 확인 항목은 [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)에 있다.

> **복구 주석 (2026-12-31)**: Phase 0–4의 체크리스트·검증 기록·`Files:` 블록은 GitHub 이슈 [#216](https://github.com/superlucky84/lithent/issues/216)·[#226](https://github.com/superlucky84/lithent/issues/226)과 `main`에 병합된 PR [#221](https://github.com/superlucky84/lithent/pull/221)(`0fd3cde`), [#228](https://github.com/superlucky84/lithent/pull/228)(`20382dc`), [#229](https://github.com/superlucky84/lithent/pull/229)(`434efc1`), [#230](https://github.com/superlucky84/lithent/pull/230)(`bfa2a85`)의 실제 Git 이력을 근거로 복원했다. Phase 5–10은 미착수 계획이며, 2026-12-31 기준 새로 테스트를 재실행하지 않았으므로 과거 PR의 검증 기록을 이력으로 보존한다.

## Phase 0 — TS 추론 및 에르고노믹스 PoC: done

Refs: RQ-1, RQ-2, DC-1, DC-2, DC-3

- 진입 조건: `#216` 로드맵과 핵심 결정 후보(D1–D3)가 정리되어 있다.
- [x] `fp-pack` `pipe` 기반 15연속 스텝 0-annotation TS 5.6.3 추론 및 10개 `@ts-expect-error` 가드 검증.
- [x] 듀얼 코어(base / `lithent-concurrent`) 런타임 PoC 테스트 7/7 통과 및 결합 번들 크기(~956 B Brotli) 확인.
- [x] `DC-1`(`#216` D1(a)), `DC-2`(`#216` D2(a)), `DC-3`(`#216` D3(a)) 확정.
- 기준 테스트 (이력 — `#216` 기록): 0-annotation TS 추론 PoC, `@ts-expect-error` 10건, 듀얼 코어 런타임 7/7 통과.
- 종료 조건: D1–D3 결정 확정 및 Phase 1 착수 가능.

Files: none

## Phase 1 — Core Pipeline Primitives (`@lithent/fp`): done

Refs: RQ-1, RQ-2, DC-1, DC-2, DC-3, M-1

- 진입 조건: Phase 0 완료 및 `DC-1`, `DC-2`, `DC-3` 확정.
- [x] `@lithent/fp` 워크스페이스 패키지(`packages/fp`)와 `lithent`/`fp-pack` peerDependencies 구성(기본 코어 무변경).
- [x] 코어 파이프라인 프리미티브 구현(`component`, `withState`, `withStore`, `withDerived`, `withActions`, `withMount`, `withEffect`, `withLatestTask`, `withCache`, `render`, `guard`) 및 구조적 키 충돌 타입 가드(`NoDuplicateKey`, `ReservedContextKey`, `NoDuplicateActionKeys`).
- [x] 수평 합성 헬퍼(`@lithent/fp/behaviors`: `withPagination`, `withDebounce`, `withKeyboardShortcut`) 구현.
- [x] 기존 `mount`/`lmount` 및 무상태 함수 컴포넌트 상호운용 확인.
- [x] 워크스페이스 빌드·CI 연동(`build:fp`, `test:fp`, `build:sequence`, `test:dual`, `scripts/ci-build-artifacts.mjs`).
- 기준 테스트 (이력 — PR `#221`, `0fd3cde`): `pnpm build:fp`(ESM/CJS + `.d.ts`/`.d.cts` 패리티), `pnpm test:fp` base 코어 4파일 17개 + `LITHENT_CORE=concurrent` 4파일 17개 통과, `tsc --noEmit` 0오류(15+ 스텝 0-annotation + 12개 `@ts-expect-error`), `eslint` 0오류, 번들 크기 측정(`@lithent/fp` 코어 739 B Brotli / `fp-pack` 포함 1,088 B Brotli / behaviors 1,376 B Brotli).
- 종료 조건: PR `#221` `main` 병합 완료.

Files:

- `package.json` (modified)
- `packages/fp/README.md` (added)
- `packages/fp/package.json` (added)
- `packages/fp/src/behaviors.ts` (added)
- `packages/fp/src/core.ts` (added)
- `packages/fp/src/index.ts` (added)
- `packages/fp/src/tests/behaviors.test.tsx` (added)
- `packages/fp/src/tests/core.test.tsx` (added)
- `packages/fp/src/tests/interop.test.tsx` (added)
- `packages/fp/src/tests/types.test.tsx` (added)
- `packages/fp/src/types.ts` (added)
- `packages/fp/tsconfig.json` (added)
- `packages/fp/vite.config.ts` (added)
- `pnpm-lock.yaml` (modified)
- `pnpm-workspace.yaml` (modified)
- `scripts/ci-build-artifacts.mjs` (modified)
- `vite.config.js` (modified)

## Phase 2 — Unified AI/Agent, AI Draft Diff & Live Runtime (Pillar A): done

Refs: RQ-2, RQ-3, RQ-4, RQ-5, DC-6, DC-7, M-2

- 진입 조건: Phase 1 완료 및 `DC-6`, `DC-7` 확정.
- [x] `withGuard((c, props) => cond, fallback)`를 `@lithent/fp`에 추가해 `render()`가 UI 단락 렌더를 자동 처리(`DC-6`).
- [x] `withState(..., { agent })`, `withStore(..., { agentDraft: true, agent })`, `defineAction`을 `lithent/agent`(`agentState`, `agentAction`, WebMCP, `confirm`)와 연결.
- [x] `withStore(store, { agentDraft: true })` 구현: 컴포넌트당 단일 `state-ref/draft` 트랜잭션, 렌즈 경로 diff, 충돌 마커, `defineAction({ writes })` 범위 검증 및 오류/`SideEffect` 자동 롤백(`#178`, `DC-7`).
- [x] `withInspection`으로 상태/스토어 키·액션·`writes` 스키마 JSON 구조 검사 노출(`DC-7`).
- [x] 승인/diff UI 프리미티브 `draftReview`(`Apply` / `Partial Apply` / `Discard`, 리렌더 간 체크 보존, 수렴 시 자동 종료) 구현.
- [x] 옵트인 샌드박스 런타임 `lithent/live/runtime/fp`(`sandboxFpRuntimeCode`) 노출 및 `fp-pack` 0.25.0 업데이트.
- [x] 사람 UI 조작과 `AgentBridge.callTool()`/`getState()`가 동일 클로저·드래프트 상태에서 동작함을 증명하는 E2E 테스트(`e2e/fp.spec.ts`) 추가.
- 기준 테스트 (이력 — PR `#228`, `20382dc`): FP 스위트 base/concurrent 각 24개 테스트 통과(리뷰 지적 4건 회귀 테스트 포함), TypeScript·ESLint 통과, Chromium 2개 프로젝트 Playwright E2E(`e2e/fp.spec.ts`) 통과, `live` 스위트 136/136 통과, ESM/CJS 릴리스 검증(`scripts/verify-release.mjs`) 통과.
- 종료 조건: PR `#228` `main` 병합 완료.

Files:

- `e2e/fp.spec.ts` (added)
- `live/README.md` (modified)
- `live/package.json` (modified)
- `live/scripts/build-runtime-module.mjs` (modified)
- `live/src/runtime/fpSymbols.ts` (added)
- `live/vite.runtime.config.js` (modified)
- `package.json` (modified)
- `packages/fp/README.md` (modified)
- `packages/fp/e2e/app.js` (added)
- `packages/fp/e2e/index.html` (added)
- `packages/fp/package.json` (modified)
- `packages/fp/src/agent.ts` (added)
- `packages/fp/src/core.ts` (modified)
- `packages/fp/src/draft.ts` (added)
- `packages/fp/src/index.ts` (modified)
- `packages/fp/src/tests/agent.test.tsx` (added)
- `packages/fp/src/tests/draft.test.tsx` (added)
- `packages/fp/vite.config.ts` (modified)
- `pnpm-lock.yaml` (modified)
- `pnpm-workspace.yaml` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 3 — SSR Router Pipelines & Live Persistence (Pillar B): done

Refs: RQ-2, RQ-5, DC-4, M-3

- 진입 조건: Phase 2 완료(`lithent/live/runtime/fp` 및 `fp-pack@^0.25.0` 가용).
- [x] Stage A 라우트 파이프라인 헬퍼(`guardRedirect`, `guardStatus`, `parseSearchStep`)를 `@lithent/router/fp`에 추가.
- [x] `packages/router/src/server.tsx`에 선택적 `requestPipeline` 옵션을 추가하면서 기존 미들웨어·액션·병렬 로더 실행을 유지.
- [x] `packages/router/examples/live-views/`에서 **DB-Backed Live Routes**(`/views/:id`, SQLite + 호스트 `grants` 제어, 로컬 단일 사용자 예제) 실증(`#177`).
- [x] `promote.mjs`로 **Source Promotion**(검토된 Live 소스 → 타입 안전 SSR 라우트 생성, 타입 재생성·실패 시 롤백, 선택적 `--pr` 경로 구현 — 실제 원격 `--pr` 발행은 미실행) 구축(`#177`).
- [x] Stage B(`definePage` 단일 파이프 DSL) 평가 후 `DC-4`(`#216` D4(a): Stage A named export 유지) 확정.
- 기준 테스트 (이력 — PR `#229`, `434efc1`): `@lithent/router` 스위트 base/concurrent 각 790개 테스트 통과, `live` 136개 통과, SQLite·승격 체크(`views.test.mjs`) 5개 + Playwright E2E(`views.spec.mjs`, 3개 브라우저 잡) 통과, `typegen`/`tsc`/`vite build` 통과 및 클라이언트 번들 내 SQLite 코드 무유출 확인.
- 종료 조건: PR `#229` `main` 병합 완료. (후속 주의: `--pr` 원격 발행 검증 및 멀티유저 세션 예제는 릴리스/운영 배포 전 별도 확인 필요)

Files:

- `.github/workflows/ci.yml` (modified)
- `live/README.md` (modified)
- `live/src/runtime/fpSymbols.ts` (modified)
- `live/src/tests/hardening.test.ts` (modified)
- `packages/router/README.md` (modified)
- `packages/router/examples/live-views/.gitignore` (added)
- `packages/router/examples/live-views/README.md` (added)
- `packages/router/examples/live-views/app/entry.client.tsx` (added)
- `packages/router/examples/live-views/app/entry.server.tsx` (added)
- `packages/router/examples/live-views/app/root.tsx` (added)
- `packages/router/examples/live-views/app/routes.ts` (added)
- `packages/router/examples/live-views/app/routes/summary.tsx` (added)
- `packages/router/examples/live-views/app/routes/views.$id.tsx` (added)
- `packages/router/examples/live-views/app/storage.server.mjs` (added)
- `packages/router/examples/live-views/check-route.mjs` (added)
- `packages/router/examples/live-views/orders.js.txt` (added)
- `packages/router/examples/live-views/playwright.config.mjs` (added)
- `packages/router/examples/live-views/promote.mjs` (added)
- `packages/router/examples/live-views/seed.mjs` (added)
- `packages/router/examples/live-views/server.mjs` (added)
- `packages/router/examples/live-views/test-server.mjs` (added)
- `packages/router/examples/live-views/tsconfig.json` (added)
- `packages/router/examples/live-views/views.spec.mjs` (added)
- `packages/router/examples/live-views/views.test.mjs` (added)
- `packages/router/examples/live-views/vite.config.mjs` (added)
- `packages/router/package.json` (modified)
- `packages/router/src/fp.ts` (added)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/tests/fp.test.ts` (added)
- `packages/router/vite.config.ts` (modified)
- `pnpm-lock.yaml` (modified)

## Phase 4 — Legacy-to-WebMCP Bridge & Drop-in AI Micro-Widgets (Pillar C): done

Refs: RQ-2, RQ-6, DC-5, M-4

- 진입 조건: Phase 2 완료(`lithent/agent` 및 `@lithent/fp` 드래프트 가용).
- [x] `defineElement`에 `agent: { webmcp, exposeBridge, scopeId }` 생명주기 연동 추가(자동 등록/해제, 문서 이동 처리, `agent-error` 충돌 보고, 확인 다이얼로그 — `#180`).
- [x] `lithent/agent/shared`의 `getSharedAgentBridge` 구현 및 `DC-5`(`#216` D5(a): 문서 단위 버전드 `Symbol.for`, SSR 싱글턴 없음) 확정.
- [x] React(`@stateref/connect-react`)·Vue(`@stateref/connect-vue`) 레거시 호스트 + Lithent AI 마이크로 위젯 간 `state-ref` 스토어 공유 및 `state-ref/draft` diff/승인/취소 검증(`#185`).
- [x] `packages/fp/examples/legacy/`에서 `axtape` 기록/핀 기반 허용 목록 어댑터 생성 프로토타입 구현(호스티드 모델 호출·자동 실행 없음).
- 기준 테스트 (이력 — PR `#230`, `bfa2a85`): `agent`/`element`/`fp` 듀얼 코어 스위트 통과(`element/src/tests/agent.test.ts` 포함), `packages/fp/examples/legacy/cart.spec.mjs` 브라우저 CI 매트릭스 및 어댑터 선택 테스트 통과, `scripts/verify-release.mjs` ESM/CJS 검증 통과, 기준 위젯 IIFE 빌드 9.03 KB Brotli 측정.
- 종료 조건: PR `#230` `main` 병합 완료.

Files:

- `.github/workflows/ci.yml` (modified)
- `agent/README.md` (modified)
- `agent/package.json` (modified)
- `agent/src/bridge.ts` (modified)
- `agent/src/shared.ts` (added)
- `agent/tsconfig.json` (modified)
- `agent/vite.config.js` (modified)
- `agent/vite.shared.config.js` (added)
- `element/README.md` (modified)
- `element/src/index.ts` (modified)
- `element/src/tests/agent.test.ts` (added)
- `element/vite.config.js` (modified)
- `package.json` (modified)
- `packages/fp/examples/legacy/.gitignore` (added)
- `packages/fp/examples/legacy/README.md` (added)
- `packages/fp/examples/legacy/adapter.mjs` (added)
- `packages/fp/examples/legacy/app.js` (added)
- `packages/fp/examples/legacy/cart.spec.mjs` (added)
- `packages/fp/examples/legacy/click.json` (added)
- `packages/fp/examples/legacy/generate.mjs` (added)
- `packages/fp/examples/legacy/generated.mjs` (added)
- `packages/fp/examples/legacy/index.html` (added)
- `packages/fp/examples/legacy/playwright.config.mjs` (added)
- `packages/fp/examples/legacy/proposal.json` (added)
- `packages/fp/examples/legacy/vite.config.mjs` (added)
- `packages/fp/package.json` (modified)
- `pnpm-lock.yaml` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 5 — Styling Track RFC 결정 (Pillar D, `#226`): pending

Refs: RQ-7, RQ-8, RQ-9, DC-8, DC-9, DC-10, DC-11, DC-12, DC-13

- 진입 조건: Phase 4 병합 완료(`bfa2a85`) 및 `#226` 오픈 결정 `DC-8`–`DC-13` 검토 준비.
- [ ] `DC-8`(`#226` D1: 옵트인 규칙) 결정 및 근거 기록.
- [ ] `DC-9`(`#226` D2: 속성 셀렉터 vs `@scope`) 결정 및 브라우저/Shadow DOM 호환 검증.
- [ ] `DC-10`(`#226` D3: 다중 컴포넌트 `.tsx` 파일 스코프 단위) 결정.
- [ ] `DC-11`(`#226` D4: `innerHTML` `:global()` 탈출구) 결정.
- [ ] `DC-12`(`#226` D5: 레이아웃 프리미티브 vs 유틸리티) 결정(`#173`과 정렬).
- [ ] `DC-13`(`#226` D6: 토큰 가드레일 기본 강도) 결정(`#188` RQ-8과 정렬).
- [ ] 확정 결정을 `docs/v2/REQUIREMENTS.md`, `docs/v2/DESIGN.md`, `docs/v2/IMPLEMENT.md`, `#226`에 동기화.
- 기준 테스트: 문서 일관성 검사(`docatlas check docs/v2/IMPLEMENT.md`) 및 필요 시 소규모 Vite + Lightning CSS PoC.
- 종료 조건: `DC-8`–`DC-13`의 `TBD`가 모두 해소되어 Phase 6 구현 계약이 고정된다.

## Phase 6 — `@lithent/vite` 자동 스코프 CSS 및 Shadow DOM/`lithent/live` 이식성 (Pillar D): pending

Refs: RQ-2, RQ-7, RQ-8, DC-8, DC-9, DC-10, DC-11, M-5

- 진입 조건: Phase 5 완료(`DC-8`–`DC-11` 확정).
- [ ] `@lithent/vite`에 내장 HTML JSX 태그 스코프 태깅 + Lightning CSS 셀렉터 스코핑 구현(자식 컴포넌트 비전파 도넛 스코핑).
- [ ] SSR 파리티, `@lithent/router` 라우트별 CSS 청킹 및 `screenSize()`(`#188`) 측정 연동, Light DOM 운영 빌드 0B JS 스타일 런타임 검증.
- [ ] `lithent/element`에 `ShadowRoot` 마운트 시 지연 `adoptedStyleSheets` 채택(`WeakSet` 캐시) 추가 및 Light DOM 빌드 0B 트리셰이킹 검증.
- [ ] `lithent/live`의 `{ code, styles }` 분리 및 Pillar B Source Promotion 간 스타일 무재작성 호환 검증(`#177`).
- 기준 테스트: `packages/lithentVite`, `packages/router`, `element`, `live` 단위/빌드 테스트(base + `lithent-concurrent`) 및 번들 0B 검증.
- 종료 조건: Light DOM SSR·Shadow DOM·`lithent/live` 3개 경로에서 스타일 격리 및 0B 예산 조건을 통과한다.

## Phase 7 — Design System Manifest, `ax-dx` CSS 가드레일 및 `layoutAudit` 역매핑 (Pillar D): pending

Refs: RQ-7, RQ-9, DC-12, DC-13, M-6

- 진입 조건: Phase 6 완료 및 `DC-12`, `DC-13` 확정.
- [ ] `lithent graph --json` 및 Dev MCP에 컴팩트 Design System Manifest(`tokens.css` 변수 + `ui/` 컴포넌트 prop/variant 메타데이터, Layer 2 역조회) 노출(`#173`, `#188`).
- [ ] `#188` RQ-8(오탐 없음)을 만족하는 `ax-dx` 정적 CSS 가드레일(전역 누수, 토큰 우회, 정적 클래스 불일치 — 동적 클래스 표현식 파일 제외) 구현.
- [ ] 개발 전용 `data-l-<hash>` → `{ cssFile, componentFile }` 역매핑을 생성해 `@axtape/core` `layoutAudit` 및 Dev MCP가 원인 `.css` 파일을 보고하도록 연동(운영 0B).
- 기준 테스트: 가드레일 정탐/무오탐 테스트, MCP/CLI JSON 스키마 테스트, 운영 빌드 0B 확인.
- 종료 조건: `M-6` 기준을 충족하는 자동 테스트 통과 및 운영 번들 무영향 확인.

## Phase 8 — Dogfooding, `create-lithent` 템플릿 및 2.0 통합 문서/스킬: pending

Refs: RQ-1, RQ-2, RQ-10, DC-7, M-7

- 진입 조건: Phase 4 완료(Styling Track 통합 시 Phase 7 완료 포함).
- [ ] 복합 페이지 2–3개(검색 + 페이지네이션 + 폼 검증 + 비동기 로딩 + `agentDraft` + SSR) dogfooding 수행 및 1.x `lmount` 대비 AI 생성/사람 검토 비교 기록(`queue` 비동기 정책 필요 여부 재평가 포함).
- [ ] `create-lithent` 템플릿(SSR / SPA / Widget / Legacy Bridge, `#181`)을 2.0 Pipeline Golden Path(및 3-Layer CSS 적용 시 포함)로 업데이트.
- [ ] **Core-6 Golden Path**, UI(`withLatestTask`) vs 서버(`pipeAsyncSideEffect` + `pipeWithDeps`) 비동기 경계, 표준 Behavior 작성 계약을 중심으로 2.0 통합 문서(`lithentDocs`), `lithent-agent-addon.md`, `skills/lithent/SKILL.md` 발행(`DC-7`).
- 기준 테스트: 생성된 `create-lithent` 템플릿별 설치·타입검사·빌드·E2E 통과.
- 종료 조건: 템플릿과 2.0 문서/스킬이 최신 패키지 API와 일치하고 `M-7` 검증 준비가 끝난다.

## Phase 9 — Test Hardening (듀얼 코어·번들·벤치마크·회귀 강화): pending

Refs: RQ-2, RQ-5, RQ-11, M-8

- 진입 조건: Phase 6–8 구현 완료.
- [ ] `lithent` 기본 코어(~5KB Brotli)와 `lithent-concurrent` 코어 번들 예산 및 0B 스타일 런타임 회귀 테스트 고정.
- [ ] `js-framework-benchmark` 측정으로 1.x 대비 0 회귀 검증 및 결과 기록.
- [ ] `split-route.ts` 클라이언트 번들 서버 코드 무유출 검증 강화 및 Phase 3 `promote.mjs --pr` 경로의 실환경/모의 경계 테스트 보강.
- [ ] Phase 1–4 리뷰 후속 하드닝: `withStore`의 `{ agentDraft: false }` 방어(`packages/fp/src/core.ts`), `Partial Apply` 실패 시 복구 정책(`packages/fp/src/draft.ts`), `promote.mjs` `viewImports` 자유 변수 추출·패키지 심볼 매니페스트 전환.
- [ ] 6–15단계 Zero-annotation TS 추론 및 `@ts-expect-error` 가드, 경계 오류(충돌·취소·문서 이동·중복 스코프·동적 클래스) 회귀 테스트 강화.
- 기준 테스트: `pnpm test:dual`, `pnpm test:fp`, `pnpm verify:release`, `pnpm size`, `pnpm bench:units`.
- 종료 조건: 듀얼 코어·번들·벤치마크·보안/격리 경계에 미해결 회귀가 없다.

## Phase 10 — Integration Test & 2.0 Release Gate 검증: pending

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, RQ-8, RQ-9, RQ-10, RQ-11, M-1, M-2, M-3, M-4, M-5, M-6, M-7, M-8

- 진입 조건: Phase 9 완료.
- [ ] **Pillar A 실증**: WebMCP 에이전트 변경이 `state-ref/draft`에서 실행되고, 인라인 필드 diff 표시, `SideEffect`/범위 위반 시 롤백, 사용자 승인 시 커밋됨을 실제 브라우저에서 확인(`M-2`).
- [ ] **Pillar B 실증**: `lithent/live` 위젯이 (1) `pipeWithDeps` 로직 재작성 없이 Dev/PR Source Promotion으로 `@lithent/router` SSR 라우트에 승격되고, (2) `/views/:id`에서 DB 기반으로 영속 실행됨을 확인(`M-3`).
- [ ] **Pillar C 실증**: 레거시 비-Lithent 페이지가 기존 레거시 액션 + `<lithent-element>` 위젯을 단일 공용 WebMCP 브리지와 `state-ref` 스토어로 연결함을 확인(`M-4`).
- [ ] **Pillar D 실증**: 자동 스코프 `.css` + `tokens.css` 컴포넌트가 Light DOM SSR에서 0B 런타임, `lithent/element` Shadow DOM 자동 채택, 개발 모드 `layoutAudit` `.css` 역매핑을 만족함을 확인(`M-5`, `M-6`). *(Pillar D를 2.0.0 필수 게이트로 포함할지 2.1 트랙으로 분리할지는 Phase 5 진입 시 확정 — TBD)*
- [ ] [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md) `M-1`–`M-8` 전체 수행 및 결과 기록, GitHub 이슈 `#216`·`#226` 체크리스트 및 Progress Log 최종 동기화.
- 기준 테스트: 전체 CI 스위트(듀얼 코어 단위/타입/릴리스/브라우저 매트릭스) + `M-1`–`M-8` 통과.
- 종료 조건: `#216` Exit Criteria 게이트 전부 통과 및 Lithent 2.0 릴리스 준비 완료.

## Current Handoff

- **완료**:
  - Phase 0(TS 추론 PoC, `DC-1`–`DC-3`) 완료.
  - Phase 1(`@lithent/fp` & `@lithent/fp/behaviors`, PR [#221](https://github.com/superlucky84/lithent/pull/221), `0fd3cde`) `main` 병합 완료.
  - Phase 2(Pillar A: `withGuard`, `defineAction`, `agentDraft`, `draftReview`, `lithent/live/runtime/fp`, PR [#228](https://github.com/superlucky84/lithent/pull/228), `20382dc`) `main` 병합 완료.
  - Phase 3(Pillar B: `@lithent/router/fp`, `requestPipeline`, `DC-4`, `examples/live-views` SQLite + `promote.mjs`, PR [#229](https://github.com/superlucky84/lithent/pull/229), `434efc1`) `main` 병합 완료.
  - Phase 4(Pillar C: `lithent/agent/shared`, `DC-5`, `defineElement` `agent` 옵션, `examples/legacy` React/Vue 공유 + `axtape` 프로토타입, PR [#230](https://github.com/superlucky84/lithent/pull/230), `bfa2a85`) `main` 병합 완료.
  - `docs/v2/` 4종 문서(`REQUIREMENTS.md`, `DESIGN.md`, `IMPLEMENT.md`, `MANUAL_TEST_CHECKLIST.md`) 복구 작성 및 리뷰 보정 완료.
- **다음 순서**:
  - **Phase 5**: Styling Track([`#226`](https://github.com/superlucky84/lithent/issues/226))의 미확정 결정 `DC-8`–`DC-13`(D1–D6)과 Pillar D의 2.0.0 필수 게이트 포함 여부를 확정하고 구현으로 진입한다.
- **막힌 것 / 주의 사항**:
  - `DC-8`–`DC-13` (`#226` D1–D6) 및 Pillar D의 2.0.0 필수 게이트 포함 여부가 `TBD` 상태다.
  - Phase 3 `packages/router/examples/live-views/promote.mjs --pr`의 실제 GitHub PR 생성 경로는 아직 미실행 상태이며, 멀티유저 운영 배포에는 인증 세션 기반 소유자 해석기가 필요하다.
  - Phase 1–4 코드 리뷰 경계 케이스 3건(`withStore` `agentDraft: false`, `Partial Apply` 실패 복구, `promote.mjs` `viewImports` 범위)을 Phase 9 하드닝 체크리스트에 기록해 두었다.
  - GitHub 이슈 `#216`의 하단 `Progress Log` 테이블에는 Phase 2–4 병합 기록이 아직 반영되지 않았다(체크박스는 완료 표시됨).
- **작업 브랜치 및 기준 커밋**: `feat/v2-phase5` (기준 `main` 커밋 `bfa2a857019f8f077e91467427a573101b2e9bf7`).
