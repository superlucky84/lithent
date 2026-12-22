# IMPLEMENT — `ax-runtime` (`@lithent/router/axtape`)

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 이슈: [#182](https://github.com/superlucky84/lithent/issues/182)
- 브랜치: `feat/ax-runtime`
- 상태: **Phase 0~6 전체 구현·리뷰 반영 및 듀얼 코어·사이즈 검증 완료**

---

## Phase 0 — 설계 확정 및 베이스라인 검증: done

Refs: RQ-1, RQ-6, DC-1, DC-2, DC-3, DC-4, DC-5, DC-6

### 진입 기준 (Entry Criteria)
- `feat/ax-runtime` 브랜치가 `main` (`edaa17b`)에서 생성되어 있다.
- `docs/ax-runtime/`의 `REQUIREMENTS.md`, `DESIGN.md`, `IMPLEMENT.md`, `MANUAL_TEST_CHECKLIST.md`가 정합성을 갖춘다.

### 구현 체크리스트
- [x] `DC-1`~`DC-6` 설계 결정 및 근거를 `REQUIREMENTS.md`, `DESIGN.md`, `IMPLEMENT.md`, `MANUAL_TEST_CHECKLIST.md`에 기록한다.
- [x] 워크스페이스 의존성 설치 및 베이스라인 `pnpm build:sequence` + `pnpm size`를 확인한다.

### 베이스라인 테스트
- [x] `pnpm build:sequence && pnpm size` 베이스라인 확인.

### 종료 기준 (Exit Criteria)
- 미결 `TBD` 0개, 4개 정본 문서 정합성 확보.

Files:
- `docs/ax-runtime/DESIGN.md` (added)
- `docs/ax-runtime/IMPLEMENT.md` (added)
- `docs/ax-runtime/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/ax-runtime/REQUIREMENTS.md` (added)

---

## Phase 1 — `@lithent/router/axtape` 코어 어댑터, 자동 `renew()` 추적, Router-Aware `waitForStable`: done

Refs: RQ-1, RQ-2, RQ-3, RQ-6, DC-1, DC-2, DC-3, DC-4, DC-5, M-1, M-2

### 진입 기준 (Entry Criteria)
- Phase 0 완료.

### 구현 체크리스트
- [x] `packages/router/src/axtape.tsx`에 `connectLithentAxtape()` 및 선언형 `<LithentAxtape />` 구현.
- [x] `componentMap.set` 인스턴스 래핑(참조 카운트 + `dispose()` 완전 원복) 및 익명 `mount`/`lmount` 래퍼 thunk에서 실제 컴포넌트명 추출로 `mount`/`lmount`/`useRenew`의 `renew()` 자동 수집 구현 (코어 0 B 수정).
- [x] `waitForStable(timeoutMs?)` 구현: `whenIdle()`/`hasPending()` 자동 감지 + `nextTick()` + `navigation.state` + `inspectFetchers` + `inspectBlockers` (`'proceeding'` 대기 / `'blocked'` 즉시 구조화 반환) + `routerInternals.v` 체이닝(ViewTransition) + `ScrollRestoration` 마이크로태스크 플러시.
- [x] `packages/router/vite.config.ts` 및 `packages/router/package.json`에 `./axtape` 서브패스 엔트리 추가.

### 베이스라인 테스트
- [x] `packages/router/src/tests/axtape.test.tsx`: `waitForStable` (async loader, in-flight fetcher, blocker blocked/proceeding, viewTransition + `useViewTransitionState` 공존, ScrollRestoration, timeout diagnostics) 및 자동 `renew()` 추적/원복 테스트.
- [x] base 및 `LITHENT_CORE=concurrent` 양쪽에서 `@lithent/router` 테스트 통과.

### 종료 기준 (Exit Criteria)
- `pnpm build:router`, `pnpm size` (코어 및 `ROUTER_TYPICAL` 0 B 변화), base/concurrent 테스트 모두 통과.

Files:
- `docs/ax-runtime/IMPLEMENT.md` (modified)
- `packages/router/package.json` (modified)
- `packages/router/src/axtape.tsx` (added)
- `packages/router/src/tests/axtape.test.tsx` (added)
- `packages/router/vite.config.ts` (modified)

---

## Phase 2 — 시맨틱 액션 실행기 & 인과 트레이스 (`callSemanticAction`, `#179` 핸들 계약): done

Refs: RQ-4, RQ-5, RQ-6, DC-4, DC-6, M-3

### 진입 기준 (Entry Criteria)
- Phase 1 구현 및 테스트 통과.

### 구현 체크리스트
- [x] `callSemanticAction(name, args, options?)` 구현: `AgentBridge.callTool()` (`confirm` 정책/검증 준수) + 선택적 `readOnly` 가드 + `waitForStable()` + `LithentTurnTrace` (router before/after, `blockerIntercepted`, `actionData`, `errors`, `agentStateDiff`, turn `renews`).
- [x] `window.__AXTAPE__.registerAdapter(adapter)` 자동 등록(지연 로드 포함) 및 `window.__LITHENT_AXTAPE__` 개발 핸들 노출 (`#179` 연동 계약).
- [x] `NODE_ENV === 'production'` no-op 가드 검증.

### 베이스라인 테스트
- [x] `packages/router/src/tests/axtape.test.tsx`에 시맨틱 액션(`router_navigate`, route action + `actionData`, `confirm` 거부, `readOnly` 거부, `useBlocker` 차단 인과 트레이스, `agentStateDiff`, `window.__AXTAPE__`/`__LITHENT_AXTAPE__` 등록·해제) 테스트 추가.

### 종료 기준 (Exit Criteria)
- base/concurrent 양쪽 테스트 및 `packages/router` typecheck 통과.

Files:
- `docs/ax-runtime/IMPLEMENT.md` (modified)
- `packages/router/src/axtape.tsx` (modified)
- `packages/router/src/tests/axtape.test.tsx` (modified)

---

## Phase 3 — 에이전트 스킬 문서화 (`skills/lithent/`): done

Refs: RQ-7, M-5

### 진입 기준 (Entry Criteria)
- Phase 2 공개 API 확정.

### 구현 체크리스트
- [x] `skills/lithent/reference/axtape.md` 작성 (`@axtape/core` + `@lithent/router/axtape` 설치, `<LithentAxtape />` / `connectLithentAxtape`, `waitForStable`, 시맨틱 액션 인과 트레이스 워크플로).
- [x] `skills/lithent/SKILL.md`에 `reference/axtape.md` 인덱스 링크 및 요약 추가.
- [x] `pnpm build:skills` 실행하여 `{{VERSION}}` 치환 및 산출물 검증 (`Built skills/ with version 1.30.0`).

### 베이스라인 테스트
- [x] `pnpm build:skills` 및 `dist/skills/lithent/reference/axtape.md` 생성 확인.

### 종료 기준 (Exit Criteria)
- 스킬 문서가 정확하고 `pnpm build:skills`가 에러 없이 완료된다.

Files:
- `docs/ax-runtime/IMPLEMENT.md` (modified)
- `skills/lithent/SKILL.md` (modified)
- `skills/lithent/reference/axtape.md` (added)

---

## Phase 4 — 테스트 하드닝 (경계 케이스, 프로덕션 가드, 동시성, 누수 방지): done

Refs: RQ-2, RQ-3, RQ-4, RQ-6, DC-2, DC-3, DC-5, M-1, M-2, M-3, M-4

### 진입 기준 (Entry Criteria)
- Phases 1–3 완료.

### 구현 체크리스트
- [x] 다중 `connectLithentAxtape` 동시 연결/순서 무관 `dispose()` 후 `componentMap.set`·`routerInternals.v`·`window.__LITHENT_AXTAPE__` 완전 원복 검증.
- [x] `router.dispose()` 후 `waitForStable` / `callSemanticAction` 안전 처리 및 `NODE_ENV === 'production'` no-op 검증.
- [x] 순환 참조/BigInt/throwing getter가 포함된 `agentState` 또는 `actionData`에서도 `agentStateDiff` / `captureTurnTrace`가 크래시하지 않음을 검증.
- [x] `useViewTransitionState`와 `@lithent/router/axtape`가 함께 마운트·언마운트될 때 `internals.v` 체인이 손상되지 않음을 검증.

### 베이스라인 테스트
- [x] `packages/router/src/tests/axtape.test.tsx` 하드닝 케이스 전체 통과 (base + concurrent, 5/5 × 2 cores).

### 종료 기준 (Exit Criteria)
- P0/P1 결함 0건, 모든 경계·누수 테스트 통과.

Files:
- `docs/ax-runtime/IMPLEMENT.md` (modified)
- `packages/router/src/tests/axtape.test.tsx` (modified)

---

## Phase 5 — 통합 검증 (`pnpm size`, 듀얼 코어 전체 테스트, 타입체크): done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, M-1, M-2, M-3, M-4, M-5

### 진입 기준 (Entry Criteria)
- Phase 4 하드닝 완료.

### 구현 체크리스트
- [x] `pnpm build:router` 및 `pnpm size` 실행하여 `lithent` (`4859/4900B`), `lithent-concurrent` (`6997/9000B`), `lithent/agent` (`2473/2500B`), `@lithent/router` (`ROUTER_TYPICAL` `9492/9500B`), `@lithent/router/agent` (`3483/3500B`) 모두 예산 통과 및 0 B 영향 확인.
- [x] `pnpm test:router` (base + concurrent), `pnpm --filter @lithent/router typecheck`, `pnpm --filter lithent-agent test`, `pnpm build:skills` 전체 통과 확인.

### 베이스라인 테스트
- [x] 전체 빌드·사이즈·타입체크·듀얼 코어 테스트 통과.

### 종료 기준 (Exit Criteria)
- 모든 자동 게이트 통과, Phases 1–5 `Files:` 및 `Current Handoff` 업데이트 완료.

Files:
- `docs/ax-runtime/IMPLEMENT.md` (modified)

---

## Phase 6 — 코드 리뷰 반영 (`doc-driven-reviewer-v1` Critical 1건·Warning 8건·Suggestion 5건): done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, DC-3, DC-4, DC-5, DC-6, M-1, M-2, M-3, M-4, M-5

### 진입 기준 (Entry Criteria)
- `doc-driven-reviewer-v1` 리뷰 리포트 완료 (Critical 1건, Warning 8건, Suggestion 5건).

### 구현 체크리스트
- [x] **Critical #1**: `retainRenewTracer`가 `componentMap.get`도 함께 래핑(기존 own descriptor 보존·복원)하여 `<LithentAxtape />` 마운트 이전 초기 트리에 이미 마운트된 컴포넌트의 `renew()`도 누락 없이 추적.
- [x] **Warning #1**: `blockerIntercepted`를 턴 전/후 blocked signature 비교로 정밀화하여 기존 blocked 상태에서 실행된 무관한 도구 호출의 오탐 제거.
- [x] **Warning #2**: `resolveComponentName`에 `isSafeMountThunk` 가드 및 `inner.displayName` 확인 추가.
- [x] **Warning #3**: `activeActionStack`을 고유 토큰 기반(`lastIndexOf`+`splice`)으로 변경하고 `waitForStable()` 완료까지 유지.
- [x] **Warning #4**: `dispose()`에서 `notifyStableCheck()` 선행 호출 및 `while` 루프 직후 `if (disposed) return { settled: true }` 반환으로 진행 중 `waitForStable` 즉시 정리.
- [x] **Warning #5**: `retainRouterDisposeObserver` 참조 카운트 래퍼로 `NODE_ENV` 미설정/`allowInProd` 환경에서도 `router.dispose()` 및 `vtTracker` 리셋 보장.
- [x] **Warning #6 & Suggestion #5**: `skills/lithent/reference/axtape.md` YAML front matter 추가 및 `mount` + `Outlet` import 수정.
- [x] **Warning #7**: `<LithentAxtape />` 초기 형제 컴포넌트 `renew()` 추적, 무관 도구 `blockerIntercepted: false`, `blocker.proceed()` 비동기 대기, `internals.v` 체인 보존, 지연 `window.__AXTAPE__` 등록, `window.__LITHENT_AXTAPE__` 스택 복원, `dispose()` 중 `waitForStable`, `NODE_ENV` 미설정 `router.dispose()`, raw 순환/BigInt/NaN/throwing getter `diffAgentState`, `maxRenews` 링버퍼, `deferRender` 회귀 테스트 보강.
- [x] **Warning #8 & Suggestions #1–#4**: `DESIGN.md` `DC-3`/`DC-6` 동기화, `safeSnapshot` 비유한 숫자/`Date`/`Error` 안전 처리, `upstream?.(loc)` `try/finally` 격리, `globalHandleStack` 이전 핸들 복원.

### 베이스라인 테스트
- [x] `eslint`, `pnpm build:router`, `pnpm build:skills`, `pnpm --filter @lithent/router typecheck`, `pnpm size`, `pnpm test:router` (base + `LITHENT_CORE=concurrent`), `pnpm --filter lithent-agent test` 전체 통과.

### 종료 기준 (Exit Criteria)
- Critical/Warning 전건 해소, 전체 자동 게이트 통과, `feat/ax-runtime` 커밋 및 PR 생성 완료.

Files:
- `docs/ax-runtime/DESIGN.md` (modified)
- `docs/ax-runtime/IMPLEMENT.md` (modified)
- `packages/router/src/axtape.tsx` (modified)
- `packages/router/src/tests/axtape.test.tsx` (modified)
- `skills/lithent/reference/axtape.md` (modified)

---

## Current Handoff

- **Completed**: Phases 0–6 완료 (`#182`) — `@lithent/router/axtape` 구현 및 `doc-driven-reviewer-v1` 전건(Critical 1, Warning 8, Suggestion 5) 반영·재검증 완료.
- **Next step**: `feat/ax-runtime` PR 머지 후 `lithent #179` (`@lithent/lithent-vite` Dev-Server MCP Bridge) 착수.
- **Blockers**: None.
- **Latest commit**: Committed on `feat/ax-runtime` (see `git log -1`).
