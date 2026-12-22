# MANUAL TEST CHECKLIST — `ax-runtime` (`@lithent/router/axtape`)

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [구현 계획](./IMPLEMENT.md)

---

## M-1 — 원라인 `@lithent/router/axtape` 연결 & `@axtape/core` 자동 등록
- **Covers**: `RQ-1`, `DC-1`, `DC-6`
- **Steps**:
  1. Lithent + `@lithent/router` + `@axtape/core/vite` 개발 앱에서 `<LithentAxtape />` (또는 `if (import.meta.env.DEV) connectLithentAxtape({ router, bridge })`)를 1줄로 연결한다.
  2. 브라우저를 열고 `axtape_get_latest_tape`를 호출한다.
- **Pass Criteria**:
  - `adapterTraces.lithent`에 `recentRenews`, `pendingConcurrent`, `router` 상태가 자동으로 포함된다.
  - 앱 컴포넌트에 `recordRenew()` 수동 호출을 추가하지 않아도 상태 변경 시 `recentRenews`에 컴포넌트명과 원인이 기록된다.

## M-2 — Router-Aware `waitForStable` (Fetcher, Blocker, ViewTransition, ScrollRestoration)
- **Covers**: `RQ-2`, `DC-4`, `DC-5`
- **Steps**:
  1. 느린 `loader` 또는 `useFetcher`가 실행 중인 상태에서 `waitForStable()`을 호출한다.
  2. `useBlocker(true)`가 활성화된 상태에서 네비게이션을 시도하고 `waitForStable()`을 호출한다.
  3. `viewTransition` 전환 중 `waitForStable()`을 호출한다.
- **Pass Criteria**:
  - 느린 loader/fetcher/viewTransition이 모두 종료되고 `ScrollRestoration` 플러시가 끝난 뒤 `{ settled: true }`를 반환한다.
  - 타임아웃 시 미완료 항목(`navigationState`, `fetchers`, `viewTransitionActive`)이 `pending`에 정확히 보고된다.
  - Blocker 차단 시 타임아웃까지 걸리지 않고 `{ settled: true, blocked: true, pending: { blockers } }`를 즉시 반환한다.

## M-3 — 시맨틱 액션 실행 & 인과 트레이스 (`callSemanticAction`)
- **Covers**: `RQ-4`, `RQ-5`, `DC-6`
- **Steps**:
  1. `AgentBridge`에 등록된 `router_navigate` 또는 route action을 `conn.callSemanticAction(name, args)`로 실행한다.
  2. `confirm: true` 도구에 대해 거부(미승인) 케이스와 `readOnly: true` 케이스를 실행한다.
  3. `useBlocker`가 네비게이션을 가로채는 상태에서 `router_navigate`를 실행한다.
- **Pass Criteria**:
  - 정상 실행 시 `result.ok === true`와 함께 `trace.router` (`before`/`after`/`navigated`/`actionData`), `trace.agentStateDiff`, `trace.renews`가 반환된다.
  - `confirm` 미승인 및 `readOnly: true`에서는 실행이 거부되고(`REJECTED`) 상태 변경이 발생하지 않는다.
  - Blocker 차단 시 `trace.router.blockerIntercepted === true`로 원인이 명시된다.

## M-4 — 프로덕션 0 B 경계 & 듀얼 코어 호환
- **Covers**: `RQ-6`, `DC-1`, `DC-2`, `DC-3`
- **Steps**:
  1. `pnpm build:sequence && pnpm size`를 실행한다.
  2. `pnpm test:router` (base + `LITHENT_CORE=concurrent`)를 실행한다.
- **Pass Criteria**:
  - `lithent`, `lithent-concurrent`, `lithent/agent`, `@lithent/router` (`ROUTER_TYPICAL`), `@lithent/router/agent` 번들 크기가 모두 기준선 대비 변화 없이 예산을 통과한다.
  - base와 concurrent 코어 양쪽에서 전체 테스트가 통과한다.

## M-5 — `skills/lithent/` 스킬 문서 빌드 확인
- **Covers**: `RQ-7`
- **Steps**:
  1. `pnpm build:skills`를 실행하고 `dist/skills/lithent/SKILL.md`와 `dist/skills/lithent/reference/axtape.md`를 확인한다.
- **Pass Criteria**:
  - `{{VERSION}}` 미치환 오류 없이 빌드되며, `axtape` + `@lithent/router/axtape` 워크플로가 명확히 문서화되어 있다.
