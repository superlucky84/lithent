# Lithent 2.0 — Pipeline-First Authoring, Unified AI/Agent Bridge & Full-Stack SSR Pipelines (#216) — 구현

요구사항은 [REQUIREMENTS.md](./REQUIREMENTS.md), 설계와 결정 목록은 [DESIGN.md](./DESIGN.md), 릴리스 수동 확인 항목은 [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)에 있다.

> **복구 주석 (2026-12-31)**: Phase 0–4의 체크리스트·검증 기록·`Files:` 블록은 GitHub 이슈 [#216](https://github.com/superlucky84/lithent/issues/216)·[#226](https://github.com/superlucky84/lithent/issues/226)과 `main`에 병합된 PR [#221](https://github.com/superlucky84/lithent/pull/221)(`0fd3cde`), [#228](https://github.com/superlucky84/lithent/pull/228)(`20382dc`), [#229](https://github.com/superlucky84/lithent/pull/229)(`434efc1`), [#230](https://github.com/superlucky84/lithent/pull/230)(`bfa2a85`)의 실제 Git 이력을 근거로 복원했다. 2026-12-31 복원 시점의 과거 PR 검증 기록을 이력으로 보존하며, 이후 Phase 5–9 및 Phase 10 자동·브라우저 게이트와 일괄 리뷰 반영이 `feat/v2-phase5`에서 완료되었고 최종 수동 승인·이슈 동기화가 남아 있다.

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

## Phase 5 — Styling Track RFC 결정 및 2.0 범위 확정 (Pillar D, `#226`): done

Refs: RQ-3, RQ-7, RQ-8, RQ-9, RQ-10, RQ-11, DC-8, DC-9, DC-10, DC-11, DC-12, DC-13, DC-14, DC-15

- 진입 조건: Phase 4 병합 완료(`bfa2a85`) 및 `#226` 오픈 결정 `DC-8`–`DC-13` 검토 준비.
- [x] `DC-14` 확정: Pillar D (`#226`, Phase 6–7 전체)를 Lithent 2.0.0 필수 출시 게이트에 포함(Phase 5 → 10 완결).
- [x] `DC-8`(`#226` D1) 확정: 명시적 파일 접미사 `*.scoped.css` 옵트인(일반 `.css` 전역 유지).
- [x] `DC-9`(`#226` D2) 확정: 속성 셀렉터 재작성(`.card:where([data-l-<hash>])`, 특이성 증가 0, 도넛 스코핑).
- [x] `DC-10`(`#226` D3) 확정: 다중 컴포넌트 `.tsx` 파일 단위 스코프 공유 + `.scoped.css` 경로 기준 결정적 해시.
- [x] `DC-11`(`#226` D4) 확정: `innerHTML`/외부 DOM 탈출구 `:global(...)` 지원 + Phase 7 `ax-dx`에서 단독 bare `:global(...)` 전역 누수 경고.
- [x] `DC-12`(`#226` D5) 확정: 소규모 Layer 2 copy-owned 레이아웃 프리미티브(`<Stack>`, `<Row>`, `<Grid>` + `ui/Layout.scoped.css`, `#173` 정렬).
- [x] `DC-13`(`#226` D6) 확정: 디자인 토큰 가드레일은 `tokens.css` 존재 시 기본 `'warn'`(미존재 시 자동 생략, `#188` RQ-8 정렬), `'error'` 빌드 차단은 옵션 옵트인 + `/* lithent-css-ignore */` 탈출구.
- [x] `DC-15` 확정: 일반 `withStore(key, source, { agent })` 읽기 노출 확장(Phase 9 하드닝에서 `{ agentDraft: false }` 방어와 함께 구현).
- [x] 확정 결정을 `docs/v2/REQUIREMENTS.md`, `docs/v2/DESIGN.md`, `docs/v2/IMPLEMENT.md`, `docs/v2/MANUAL_TEST_CHECKLIST.md` 및 GitHub 이슈 `#226`에 동기화.
- 기준 테스트 (2026-12-31 통과): `docatlas check docs/v2/IMPLEMENT.md` (`Checked 1 document: 6 Files records with 101 file entries in 1 of them; 0 errors, 0 warnings.`).
- 종료 조건: `DC-8`–`DC-15`가 모두 확정되어 Phase 6–10 구현 계약이 고정된다.

Files:

- `docs/v2/DESIGN.md` (modified)
- `docs/v2/IMPLEMENT.md` (modified)
- `docs/v2/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/v2/REQUIREMENTS.md` (modified)

## Phase 6 — `@lithent/vite` 자동 스코프 CSS 및 Shadow DOM/`lithent/live` 이식성 (Pillar D): done

Refs: RQ-2, RQ-7, RQ-8, DC-8, DC-9, DC-10, DC-11, DC-14, M-5

- 진입 조건: Phase 5 완료(`DC-8`–`DC-11`, `DC-14` 확정).
- [x] `@lithent/lithent-vite`(`packages/lithentVite/src/scopedCss.ts`)에 `*.scoped.css` 옵트인(`DC-8`), `.scoped.css` 경로 기준 해시·파일 단위 스코프 공유(`DC-10`), 내장 HTML JSX/`fTags`/`h` 태그 `data-l-<hash>=""` 태깅 + Lightning CSS `Selector` visitor `:where([data-l-<hash>])` 재작성(`DC-9`, 자식 커스텀 컴포넌트·Fragment 비전파 도넛 스코핑), `:global(...)` 탈출구(`DC-11`) 구현.
- [x] SSR/클라이언트 동일 해시 파리티, `@lithent/router` 라우트별 `*.scoped.css` 청킹 및 `screenSize()`(`#188`) 측정 연동, Light DOM 운영 빌드 0B JS 스타일 런타임 검증(`packages/lithentVite/src/tests/scoped-css.test.ts`, `packages/router/src/tests/scoped-css-router.test.ts`).
- [x] `lithent/element/scoped`(`element/src/scoped.ts`)에 `ShadowRoot` 마운트 시 지연 `adoptedStyleSheets` 채택(`WeakMap` 문서별 캐시·cross-realm `ShadowRoot` 안전성, 공유 `CSSStyleSheet`, HMR 인플레이스 교체, 안전 `<style>` 폴백, closed ShadowRoot 지원) 추가 및 `lithent/element` 1,000B 예산 유지·Light DOM 0B 트리셰이킹 검증(`element/src/tests/element-scoped.test.ts`).
- [x] `lithent/live` `{ code, styles }` 분리 및 Pillar B Source Promotion(`packages/router/examples/live-views/promote.mjs`) 간 스타일 무재작성 `<name>.scoped.css` 승격·실패 롤백 검증(`views.test.mjs`).
- 기준 테스트 (2026-12-31 통과, 코드 리뷰 피드백 반영 포함): `pnpm build:element`, `pnpm build:lithentVite`, `pnpm --filter @lithent/router typecheck`, `prettier`/`eslint` 0오류, `@lithent/lithent-vite` 5파일 68/68 통과, `lithent-element` base 14파일 102/102(concurrent 전용 3건 skip) + `LITHENT_CORE=concurrent` 14파일 105/105 통과, `@lithent/router` `scoped-css-router.test.ts` base + concurrent 통과, `lithent-live` 8파일 136/136 통과, `packages/router/examples/live-views/views.test.mjs` 6/6 통과, `node scripts/size-report.js` 전 예산 통과(`lithent` base 4894/4900B, `lithent-concurrent` 6983/9000B, `lithent/element` 1000/1000B), `node scripts/verify-release.mjs` ALL PASS(9개 패키지·18개 공개 진입점 ESM/CJS 패리티 및 Node16/NodeNext 엄격 선언 검증).
- 종료 조건: Light DOM SSR·Shadow DOM·`lithent/live` 3개 경로에서 스타일 격리 및 0B 예산 조건을 통과한다.

Files:

- `docs/v2/DESIGN.md` (modified)
- `docs/v2/IMPLEMENT.md` (modified)
- `docs/v2/REQUIREMENTS.md` (modified)
- `element/README.md` (modified)
- `element/package.json` (modified)
- `element/src/scoped.ts` (added)
- `element/src/tests/element-scoped.test.ts` (added)
- `element/vite.scoped.config.js` (added)
- `package.json` (modified)
- `packages/lithentVite/README.md` (modified)
- `packages/lithentVite/package.json` (modified)
- `packages/lithentVite/src/index.ts` (modified)
- `packages/lithentVite/src/plugin.ts` (modified)
- `packages/lithentVite/src/scopedCss.ts` (added)
- `packages/lithentVite/src/tests/agent-mcp.test.ts` (modified)
- `packages/lithentVite/src/tests/plugin-transform.test.ts` (modified)
- `packages/lithentVite/src/tests/scoped-css.test.ts` (added)
- `packages/lithentVite/vite.config.ts` (modified)
- `packages/router/examples/live-views/promote.mjs` (modified)
- `packages/router/examples/live-views/views.test.mjs` (modified)
- `packages/router/package.json` (modified)
- `packages/router/src/tests/scoped-css-router.test.ts` (added)
- `pnpm-lock.yaml` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 7 — Design System Manifest, `ax-dx` CSS 가드레일 및 `layoutAudit` 역매핑 (Pillar D): done

Refs: RQ-2, RQ-7, RQ-9, DC-11, DC-12, DC-13, DC-14, M-6

- 진입 조건: Phase 6 완료(`81a3e7d`) 및 `DC-11`, `DC-12`, `DC-13` 확정.
- [x] copy-owned Layer 1 `tokens.css`(`createLithent/shared/tokens.css`) 및 Layer 2 레이아웃 프리미티브(`<Stack>`, `<Row>`, `<Grid>` + `createLithent/shared/ui/Layout.tsx`, `Layout.scoped.css`, `DC-12`) 레퍼런스 구현, Light DOM 0B 런타임 및 Shadow DOM `adoptedStyleSheets` 자동 채택 검증.
- [x] `lithent-router routes --json`(`packages/router/src/design-system.ts`, `describe-routes.ts`, `cli.ts`) 및 Dev MCP `lithent_get_design_system`(`packages/lithentVite/src/designSystem.ts`, `agentMcp.ts`)에 컴팩트 Design System Manifest(`tokens.css` 변수 + `ui/` 컴포넌트 prop/variant 메타데이터, `lithentRouter({ appDirectory })` 자동 반영) 노출 및 Layer 2(`src/ui/Layout.tsx`, `Layout.scoped.css`) 변경 시 영향 라우트 역조회 검증(`#173`, `#188`).
- [x] `#188` RQ-8(오탐 없음)을 만족하는 `ax-dx` 정적 CSS 가드레일(`packages/lithentVite/src/cssGuardrails.ts`, `scopedCss.ts`): 전역 셀렉터 누수·단독 bare `:global(...)`, `tokens.css` 존재 시 기본 `'warn'`·미존재 시 자동 생략·`'error'` 옵트인·`/* lithent-css-ignore */` 토큰 우회, 정적 클래스 불일치(동적 클래스 표현식/spread/구조분해 `fTags`/루트 `global.css` 생략, `:is()`/`:not()`/`:has()` 재귀 수집, 문자열/`url(#...)`/상대 토큰 컬러/`*.module.css`/`?inline` 무오탐) 구현(`DC-11`, `DC-13`).
- [x] 개발 전용(`lithent:scoped-css-dev`, `apply: 'serve'`, 운영 0B) `data-l-<hash>` → `{ cssFile, componentFiles }` 역매핑(`/@lithent-scoped-css/map` GET+루프백/Origin 검증+`config.base` 대응, 파일별 진단 HMR/watcher 갱신, `window.__LITHENT_SCOPED_CSS_MAP__`, HMR `lithent:scoped-css:map`), Dev MCP `lithent_get_design_system({ scopeAttr })`, `@lithent/router/axtape` `resolveScopedCssSource`/`enrichLayoutAudit`(인라인 `NODE_ENV === 'production'` DCE 0B 검증) 구현.
- 기준 테스트 (2027-01-01 통과, 코드 리뷰 피드백 반영 포함): `pnpm build:lithentVite`, `pnpm build:router`, `pnpm --filter @lithent/router typecheck`, `prettier`/`eslint` 0오류, `@lithent/lithent-vite` 6파일 74/74 통과(`phase7-design-system.test.ts` 포함), `@lithent/router` base 5파일 73/73(`design-system-routes`, `describe-routes`, `cli`, `axtape`, `scoped-css-router`) + `LITHENT_CORE=concurrent` 2파일 14/14 통과, `node scripts/size-report.js` 9/9 예산 통과, `node scripts/verify-release.mjs` ALL PASS(9개 패키지·18개 진입점·DEV-gated 0B·Node16/NodeNext 선언).
- 종료 조건: `M-6` 기준을 충족하는 자동 테스트 통과 및 운영 번들 0B 무영향 확인.

Files:

- `createLithent/shared/tokens.css` (added)
- `createLithent/shared/ui/Layout.scoped.css` (added)
- `createLithent/shared/ui/Layout.tsx` (added)
- `createLithent/shared/ui/index.ts` (added)
- `createLithent/tsconfig.json` (modified)
- `docs/v2/DESIGN.md` (modified)
- `docs/v2/IMPLEMENT.md` (modified)
- `docs/v2/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/v2/REQUIREMENTS.md` (modified)
- `packages/lithentVite/src/agentMcp.ts` (modified)
- `packages/lithentVite/src/cssGuardrails.ts` (added)
- `packages/lithentVite/src/designSystem.ts` (added)
- `packages/lithentVite/src/index.ts` (modified)
- `packages/lithentVite/src/scopedCss.ts` (modified)
- `packages/lithentVite/src/tests/phase7-design-system.test.ts` (added)
- `packages/lithentVite/src/tests/plugin-transform.test.ts` (modified)
- `packages/router/src/axtape.tsx` (modified)
- `packages/router/src/cli.ts` (modified)
- `packages/router/src/describe-routes.ts` (modified)
- `packages/router/src/design-system.ts` (added)
- `packages/router/src/tests/design-system-routes.test.ts` (added)
- `packages/router/src/vite.ts` (modified)

## Phase 8 — Dogfooding, `create-lithent` 템플릿 및 2.0 통합 문서/스킬: done

Refs: RQ-1, RQ-2, RQ-10, DC-7, DC-12, DC-14, M-7

- 진입 조건: Phase 7 완료(`079e1bd`, `DC-14`에 따라 Pillar D 포함).
- [x] 복합 페이지 3종(Page 1 카탈로그 검색+디바운스+페이지네이션+비동기 `withLatestTask`+SSR+1.x `lmount` 파리티, Page 2 주문 폼 검증+`agentDraft`+`draftReview`+`SideEffect` 롤백+`withKeyboardShortcut`, Page 3 워크스페이스 티켓 트리아지 대시보드) dogfooding 스위트(`packages/fp/src/tests/dogfooding.test.tsx`) 듀얼 코어 통과 및 1.x 대비 비교·`DC-7` `queue` 비동기 정책 미추가 재평가 기록([`DOGFOODING.md`](./DOGFOODING.md)).
- [x] `create-lithent` 템플릿(SSR `express` / SPA `basic` / Widget `widget` / 신규 Legacy Bridge `legacy-bridge`, `#181`)을 2.0 Pipeline(`@lithent/fp` + `fp-pack`) + 3-Layer CSS(`src/tokens.css`, `src/reset.css`, `src/ui/` `<Stack>`/`<Row>`/`<Grid>`, `*.scoped.css`) Golden Path로 업데이트하고 CLI(`createLithent/index.ts`, `cli.test.mjs`, `README.md`)·워크스페이스·CI 매니페스트 연동 완료.
- [x] **Core-6 Golden Path**, UI(`withLatestTask`) vs 서버(`pipeAsyncSideEffect` + `pipeWithDeps`) 비동기 경계, 표준 Behavior 계약, 3-Layer `*.scoped.css` 스타일링 계약을 중심으로 2.0 통합 문서(`lithentDocs/src/pages/Pipeline*.tsx`, `ScopedCss*.tsx`, `Sidebar.tsx`, `Layout.tsx`), `lithent-agent-addon.md`, `skills/lithent/SKILL.md` 및 `reference/{fp,styling}.md`·`constraints/{rules,mistakes}.md` 발행 및 `node scripts/build-skills.js` 빌드 검증(`DC-7`, `DC-8`–`DC-15`).
- 기준 테스트 (2027-01-01 통과): `pnpm test:fp` base/concurrent 각 7파일 27/27 + `tsc --noEmit` 0오류, `create-lithent` CLI 테스트 4/4 통과, 5개 템플릿(`express`/`basic`/`widget`/`legacy-bridge`/`agent-app`) 타입검사·빌드·`lithent-router routes --json` Design System Manifest 검증(위젯 IIFE 12.07 KB / 13.00 KB 예산, ES 5.50 KB), `pnpm build:docs` 0오류, `scripts/check-scaffold.mjs --check` base + concurrent 통과, Playwright E2E(`templates.spec.ts` 6/6 포함 `express`/`basic`/`legacy-bridge`, `widget-template.spec.ts` 2/2, `release-docs.spec.ts` 2/2, `fp.spec.ts` 2/2 — 총 12/12 통과), `scripts/tests/*.test.mjs` 60/60 통과, `scripts/size-report.js` 9/9 통과, `scripts/verify-release.mjs` ALL PASS.
- 종료 조건: 템플릿과 2.0 문서/스킬이 최신 패키지 API와 일치하고 `M-7` 검증 준비가 끝난다.

Files:

- `createLithent/README.md` (modified)
- `createLithent/basic/index.html` (modified)
- `createLithent/basic/package.json` (modified)
- `createLithent/basic/src/components/Counters.scoped.css` (added)
- `createLithent/basic/src/components/Counters.tsx` (modified)
- `createLithent/basic/src/components/Header.scoped.css` (added)
- `createLithent/basic/src/components/Header.tsx` (modified)
- `createLithent/basic/src/components/NotFound.scoped.css` (added)
- `createLithent/basic/src/components/NotFound.tsx` (modified)
- `createLithent/basic/src/data/recipes.ts` (modified)
- `createLithent/basic/src/index.tsx` (modified)
- `createLithent/basic/src/input.css` (deleted)
- `createLithent/basic/src/reset.css` (added)
- `createLithent/basic/src/root.scoped.css` (added)
- `createLithent/basic/src/root.tsx` (modified)
- `createLithent/basic/src/routes/$category.scoped.css` (added)
- `createLithent/basic/src/routes/$category.tsx` (modified)
- `createLithent/basic/src/routes/$category_.$recipe.scoped.css` (added)
- `createLithent/basic/src/routes/$category_.$recipe.tsx` (modified)
- `createLithent/basic/src/routes/_index.scoped.css` (added)
- `createLithent/basic/src/routes/_index.tsx` (modified)
- `createLithent/basic/src/tokens.css` (added)
- `createLithent/basic/src/ui/Layout.scoped.css` (added)
- `createLithent/basic/src/ui/Layout.tsx` (added)
- `createLithent/basic/src/ui/index.ts` (added)
- `createLithent/basic/tailwind.config.js` (deleted)
- `createLithent/basic/vite.config.js` (modified)
- `createLithent/cli.test.mjs` (modified)
- `createLithent/express/package.json` (modified)
- `createLithent/express/src/components/Counters.scoped.css` (added)
- `createLithent/express/src/components/Counters.tsx` (modified)
- `createLithent/express/src/components/Header.scoped.css` (added)
- `createLithent/express/src/components/Header.tsx` (modified)
- `createLithent/express/src/components/NotFound.scoped.css` (added)
- `createLithent/express/src/components/NotFound.tsx` (modified)
- `createLithent/express/src/components/Oops.tsx` (modified)
- `createLithent/express/src/data/recipes.ts` (modified)
- `createLithent/express/src/main.css` (deleted)
- `createLithent/express/src/reset.css` (added)
- `createLithent/express/src/root.scoped.css` (added)
- `createLithent/express/src/root.tsx` (modified)
- `createLithent/express/src/routes/$category.scoped.css` (added)
- `createLithent/express/src/routes/$category.tsx` (modified)
- `createLithent/express/src/routes/$category_.$recipe.scoped.css` (added)
- `createLithent/express/src/routes/$category_.$recipe.tsx` (modified)
- `createLithent/express/src/routes/_index.scoped.css` (added)
- `createLithent/express/src/routes/_index.tsx` (modified)
- `createLithent/express/src/tokens.css` (added)
- `createLithent/express/src/ui/Layout.scoped.css` (added)
- `createLithent/express/src/ui/Layout.tsx` (added)
- `createLithent/express/src/ui/index.ts` (added)
- `createLithent/express/tailwind.config.js` (deleted)
- `createLithent/express/vite.config.js` (modified)
- `createLithent/index.ts` (modified)
- `createLithent/legacy-bridge/.gitignore` (added)
- `createLithent/legacy-bridge/.prettierrc` (added)
- `createLithent/legacy-bridge/README.md` (added)
- `createLithent/legacy-bridge/eslint.config.js` (added)
- `createLithent/legacy-bridge/index.html` (added)
- `createLithent/legacy-bridge/package.json` (added)
- `createLithent/legacy-bridge/src/CartWidget.scoped.css` (added)
- `createLithent/legacy-bridge/src/CartWidget.tsx` (added)
- `createLithent/legacy-bridge/src/main.ts` (added)
- `createLithent/legacy-bridge/src/reset.css` (added)
- `createLithent/legacy-bridge/src/store.ts` (added)
- `createLithent/legacy-bridge/src/tokens.css` (added)
- `createLithent/legacy-bridge/src/ui/Layout.scoped.css` (added)
- `createLithent/legacy-bridge/src/ui/Layout.tsx` (added)
- `createLithent/legacy-bridge/src/ui/index.ts` (added)
- `createLithent/legacy-bridge/src/vite-env.d.ts` (added)
- `createLithent/legacy-bridge/tsconfig.json` (added)
- `createLithent/legacy-bridge/vite.config.js` (added)
- `createLithent/tsconfig.json` (modified)
- `createLithent/widget/package.json` (modified)
- `createLithent/widget/scripts/size.mjs` (modified)
- `createLithent/widget/src/FeedbackWidget.scoped.css` (added)
- `createLithent/widget/src/FeedbackWidget.tsx` (modified)
- `createLithent/widget/src/feedback-widget.css` (deleted)
- `createLithent/widget/src/main.ts` (modified)
- `createLithent/widget/src/tokens.css` (added)
- `createLithent/widget/src/ui/Layout.scoped.css` (added)
- `createLithent/widget/src/ui/Layout.tsx` (added)
- `createLithent/widget/src/ui/index.ts` (added)
- `createLithent/widget/vite.config.js` (modified)
- `docs/v2/DOGFOODING.md` (added)
- `docs/v2/IMPLEMENT.md` (modified)
- `docs/v2/REQUIREMENTS.md` (modified)
- `e2e/templates.spec.ts` (modified)
- `lithent-agent-addon.md` (modified)
- `lithentDocs/src/components/Layout.tsx` (modified)
- `lithentDocs/src/components/Sidebar.tsx` (modified)
- `lithentDocs/src/pages/Pipeline.tsx` (added)
- `lithentDocs/src/pages/Pipeline_ko.tsx` (added)
- `lithentDocs/src/pages/ScopedCss.tsx` (added)
- `lithentDocs/src/pages/ScopedCss_ko.tsx` (added)
- `packages/fp/src/tests/dogfooding.test.tsx` (added)
- `pnpm-lock.yaml` (modified)
- `pnpm-workspace.yaml` (modified)
- `scripts/check-templates-fresh.mjs` (modified)
- `scripts/ci-build-artifacts.mjs` (modified)
- `skills/lithent/SKILL.md` (modified)
- `skills/lithent/constraints/mistakes.md` (modified)
- `skills/lithent/constraints/rules.md` (modified)
- `skills/lithent/reference/fp.md` (added)
- `skills/lithent/reference/styling.md` (added)

## Phase 9 — Test Hardening (듀얼 코어·번들·벤치마크·회귀 강화): done

Refs: RQ-2, RQ-3, RQ-5, RQ-11, DC-15, M-2, M-8

- 진입 조건: Phase 6–8 구현 완료(`49ad367`).
- [x] `lithent` 기본 코어(`4894/4900B` Brotli)와 `lithent-concurrent` 코어(`6983/9000B` Brotli) 번들 예산 및 0B 스타일 런타임 회귀 테스트 고정(`packages/lithentVite/src/tests/phase7-design-system.test.ts`, `scripts/size-report.js` 9/9 통과).
- [x] 코어 성능 회귀 점검: `git diff bfa2a85 -- src/ lithentConcurrent/src/` 변경 **0줄** 확인으로 1.x 대비 코어 런타임 회귀 없음을 검증(외부 `js-framework-benchmark` 저장소 실측은 릴리스 수동 체크리스트 `M-8`에 기록).
- [x] `split-route.ts` 클라이언트 번들 서버 코드 무유출 검증 강화(`packages/router/src/tests/split-route.test.ts`: `@lithent/router/fp` + `pipeAsyncSideEffect` + `pipeWithDeps` + `*.server` 무유출) 및 Phase 3 `promote.mjs --pr` 경로의 모의 경계 테스트 보강(`packages/router/examples/live-views/views.test.mjs`).
- [x] Phase 1–4 리뷰 후속 하드닝 및 `DC-15`: `packages/fp/src/core.ts`·`types.ts` 일반 `withStore(..., { agent })` 읽기 노출 지원 + `{ agentDraft: false }` 방어, `packages/fp/src/draft.ts` `Partial Apply` 격리 커밋 기반 실패 복구 정책(실패 시 기존 대기 제안 전체 보존), `packages/router/examples/live-views/promote.mjs` 어휘적 자유 변수 추출(`collectFreeIdentifiers`)·패키지 심볼 매니페스트(`LIVE_SYMBOL_MANIFEST`) 전환 및 `runPromoteCli` `--pr` `.scoped.css` 동시 스테이징 구현.
- [x] 6–15단계 Zero-annotation TS 추론 및 `@ts-expect-error` 가드, 경계 오류(충돌·취소·문서 이동·중복 스코프·동적 클래스) 회귀 테스트 강화(`packages/fp/src/tests/{agent,draft,dogfooding,types}.test.tsx` + `packages/lithentVite` 75/75).
- 기준 테스트 (2027-01-01 통과): `pnpm build:fp`, `pnpm test:core`, `pnpm test:concurrent`(83/83 460/460 + `lithent-concurrent-helper`), `pnpm test:satellites` base + concurrent, `pnpm test:router` base + concurrent, `pnpm test:fp` base + concurrent(각 7파일 29/29 + `tsc --noEmit`), `pnpm test:toolchain`, `node --test packages/router/examples/live-views/views.test.mjs`, `node scripts/size-report.js` 9/9, `node scripts/verify-release.mjs` ALL PASS.
- 종료 조건: 듀얼 코어·번들·보안/격리 경계에 미해결 회귀가 없다.

Files:

- `docs/v2/IMPLEMENT.md` (modified)
- `docs/v2/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/v2/REQUIREMENTS.md` (modified)
- `packages/fp/src/core.ts` (modified)
- `packages/fp/src/draft.ts` (modified)
- `packages/fp/src/tests/agent.test.tsx` (modified)
- `packages/fp/src/tests/draft.test.tsx` (modified)
- `packages/fp/src/types.ts` (modified)
- `packages/lithentVite/src/tests/phase7-design-system.test.ts` (modified)
- `packages/router/examples/live-views/promote.mjs` (modified)
- `packages/router/examples/live-views/views.test.mjs` (modified)
- `packages/router/src/tests/split-route.test.ts` (modified)

## Phase 10 — Integration Test & 2.0 Release Gate 검증: in_progress

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, RQ-8, RQ-9, RQ-10, RQ-11, DC-14, M-1, M-2, M-3, M-4, M-5, M-6, M-7, M-8

- 진입 조건: Phase 9 완료.
- [x] **Pillar A 실증**: WebMCP 에이전트 변경이 `state-ref/draft`에서 실행되고, 인라인 필드 diff 표시, `SideEffect`/범위 위반 시 롤백, 사용자 승인 시 커밋됨을 실제 Chrome 브라우저에서 확인(`e2e/fp.spec.ts` base+concurrent 2/2, `packages/fp` 29/29, `M-2`).
- [x] **Pillar B 실증**: `lithent/live` 위젯이 (1) `pipeWithDeps` 로직 재작성 없이 Source Promotion으로 `@lithent/router` SSR 라우트 + `*.scoped.css`로 승격되고, (2) `/views/:id` SQLite 권한 제어·영속 실행을 만족함을 확인(`views.test.mjs`, `split-route.test.ts` 14/14, `M-3`).
- [x] **Pillar C 실증**: 레거시 비-Lithent 페이지가 기존 레거시 액션 + `<legacy-cart-widget>` / `<lithent-element>` 위젯을 단일 공용 WebMCP 브리지와 `state-ref` 스토어로 연결함을 실제 Chrome 브라우저에서 확인(`e2e/templates.spec.ts` `legacy-bridge`, `e2e/element.spec.ts` 듀얼 코어 24/24, `M-4`).
- [x] **Pillar D 실증 (2.0.0 필수 게이트, `DC-14`)**: `*.scoped.css` + `tokens.css` + `ui/` 컴포넌트가 Light DOM SSR에서 0B 런타임, `lithent/element` Shadow DOM strict CSP 자동 채택, 개발 모드 `layoutAudit` `.scoped.css` 역매핑을 만족함을 실제 Chrome 브라우저·번들 검증으로 확인(`e2e/templates.spec.ts`, `e2e/widget-template.spec.ts` 2/2, `phase7-design-system.test.ts` 75/75, `design-system-routes.test.ts`, `M-5`, `M-6`).
- [x] **Phase 8–10 통합 코드 리뷰(`doc-driven-reviewer-v1`, `079e1bd..e1e8a2a`) 반영**: `H-1`(`Partial Apply` `change.before` 라이브 기준선 검증·비동결 딥클론·`commitDraft` 실패 복구 실증 테스트), `H-2`(`sandboxFpRuntimeCode`), `H-3`(`guardrails: { tokens: 'error' }`), `M-1`–`M-3`(`getSharedAgentBridge({ document })`, `promote.mjs` 스코프 분석·`--styles`/정확한 파일 스테이징, `createLithent/README.md` 2.0 갱신), `L-1`–`L-3`(`DC-15` `types.test.tsx` 가드, `docs/v2/` 동기화, 0B Light DOM 실 심볼 목), `N-1`–`N-4` 반영 및 재검증 완료.
- [ ] [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md) `M-1`–`M-8` 사람 최종 수동 승인(실 GitHub `--pr` 발행·외부 `js-framework-benchmark` 실측 여부 확정·2.0 npm 배포 컷 시 `createLithent/*/package.json` 의존성 상향 포함) 및 GitHub 이슈 `#216`·`#226` 체크리스트·Progress Log 최종 동기화.
- 기준 테스트 (2027-01-01 리뷰 반영 후 재검증 통과): `pnpm build:fp`, `pnpm test:fp` base+concurrent(각 7파일 32/32 + `tsc --noEmit`), `pnpm test:toolchain`, `node --test packages/router/examples/live-views/views.test.mjs`, `node scripts/build-skills.js`, `create-lithent` CLI/빌드, Playwright Chrome E2E(`fp`, `templates`, `widget-template`, `agent-router`, `release-docs`, `element`), `scripts/verify-release.mjs` **ALL PASS**, `scripts/size-report.js` 9/9.
- 종료 조건: 수동 승인 항목 확인 및 `#216`·`#226` 최종 동기화가 끝나면 Lithent 2.0.0 출시 준비가 완료된다.

## Current Handoff

- **완료**:
  - Phase 0(TS 추론 PoC, `DC-1`–`DC-3`) 완료.
  - Phase 1(`@lithent/fp` & `@lithent/fp/behaviors`, PR [#221](https://github.com/superlucky84/lithent/pull/221), `0fd3cde`) `main` 병합 완료.
  - Phase 2(Pillar A: `withGuard`, `defineAction`, `agentDraft`, `draftReview`, `lithent/live/runtime/fp`, PR [#228](https://github.com/superlucky84/lithent/pull/228), `20382dc`) `main` 병합 완료.
  - Phase 3(Pillar B: `@lithent/router/fp`, `requestPipeline`, `DC-4`, `examples/live-views` SQLite + `promote.mjs`, PR [#229](https://github.com/superlucky84/lithent/pull/229), `434efc1`) `main` 병합 완료.
  - Phase 4(Pillar C: `lithent/agent/shared`, `DC-5`, `defineElement` `agent` 옵션, `examples/legacy` React/Vue 공유 + `axtape` 프로토타입, PR [#230](https://github.com/superlucky84/lithent/pull/230), `bfa2a85`) `main` 병합 완료.
  - Phase 5(Styling Track RFC `DC-8`–`DC-13`, Pillar D 2.0.0 필수 게이트 포함 `DC-14`, 일반 `withStore(..., { agent })` 확장 `DC-15`) 확정 및 `docs/v2/`·GitHub 이슈 `#226` 동기화(`40984d7`) 완료.
  - Phase 6(`@lithent/lithent-vite` `*.scoped.css` + Lightning CSS `:where([data-l-<hash>])` + `:global(...)`, SSR/라우터 청킹·`screenSize()` 연동·0B 운영 런타임, `lithent/element/scoped` Shadow DOM 지연 `adoptedStyleSheets`, `lithent/live` `{ code, styles }` 승격 이식성, 리뷰 반영 및 `verify-release` 통과, `81a3e7d`) 완료.
  - Phase 7(Layer 1 `tokens.css` & Layer 2 `<Stack>`/`<Row>`/`<Grid>` + `Layout.scoped.css`, `lithent-router routes --json` & Dev MCP `lithent_get_design_system` 매니페스트 및 Layer 2 역조회, `ax-dx` 정적 CSS 가드레일, 개발 전용 `data-l-<hash>` 역매핑 및 `@lithent/router/axtape` `resolveScopedCssSource`/`enrichLayoutAudit`, 코드 리뷰 반영 및 `verify-release` 통과, `079e1bd`) 완료.
  - Phase 8(복합 페이지 3종 dogfooding 및 `DC-7` `queue` 미추가 재평가 [`DOGFOODING.md`](./DOGFOODING.md), `create-lithent` 템플릿 `express`/`basic`/`widget`/`legacy-bridge` 2.0 Pipeline + 3-Layer CSS 업그레이드 및 E2E 검증, 2.0 통합 문서 `lithentDocs`·`lithent-agent-addon.md`·`skills/lithent/` 발행, `49ad367`) 완료.
  - Phase 9(Test Hardening: `DC-15` 일반 `withStore(..., { agent })` + `{ agentDraft: false }` 방어, `draft.ts` `Partial Apply` 격리 복구, `promote.mjs` 자유 변수 추출·패키지 심볼 매니페스트·`--pr` 경계 테스트, `split-route.ts` FP 격리, Light DOM 0B 런타임 회귀, 전체 듀얼 코어·툴체인·번들 예산 검증, `e1e8a2a`) 완료.
  - Phase 10 Pillar A–D 자동/브라우저 통합 검증 및 Phase 8–10 통합 코드 리뷰(`doc-driven-reviewer-v1`) 전 항목(`H-1`–`H-3`, `M-1`–`M-3`, `L-1`–`L-3`, `N-1`–`N-4`) 반영 완료.
- **다음 순서**:
  - 사람 수동 승인 확인([MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md) `M-1`–`M-8`) 및 GitHub 이슈 `#216`·`#226` 체크리스트·Progress Log 최종 동기화, PR 오픈.
  - 2.0.0 npm 정식 배포 컷에서 `createLithent/*/package.json`의 `lithent`/`@lithent/*` 의존성 범위를 2.0 배포 버전으로 상향 후 `scripts/check-templates-fresh.mjs` 실행(`M-7`).
- **막힌 것 / 주의 사항**:
  - 자동/브라우저 검증 및 통합 코드 리뷰상 미해결 블로커는 없다.
  - 외부 환경 의존 수동 항목 2건(`promote.mjs --pr` 실제 GitHub PR 발행, 외부 `js-framework-benchmark` 실측 — 단 코어 변경 0줄 확인)과 멀티유저 운영 배포용 인증 소유자 해석기는 `MANUAL_TEST_CHECKLIST.md`에 명시했다.
- **작업 브랜치 및 기준 커밋**: `feat/v2-phase5` (Phase 5 `40984d7`, Phase 6 `81a3e7d`, Phase 7 `079e1bd`, Phase 8 `49ad367`, Phase 9+10 게이트 `e1e8a2a`, 기준 `main` 커밋 `bfa2a857019f8f077e91467427a573101b2e9bf7`).
