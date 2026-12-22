# REQUIREMENTS — `ax-runtime` (`@lithent/router/axtape` Lithent × `@axtape/core` 통합)

[설계](./DESIGN.md) · [구현 계획](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 이슈: [#182](https://github.com/superlucky84/lithent/issues/182)
- 브랜치: `feat/ax-runtime`
- 정본 문서 위치: `docs/ax-runtime/` (연관 코드 범위: `packages/router/src/axtape.tsx`, `packages/router/package.json`, `packages/router/vite.config.ts`, `skills/lithent/`)

---

## 1. 목표 (Goal)

범용 브라우저 프로브·Live Observer·MCP 전송을 담당하는 `@axtape/core` 위에 **Lithent 전용 개발 시점 어댑터**를 올려, 앱 코드 수정 없이도 AI 코딩 에이전트가 Lithent 앱의 비동기 안정화(`waitForStable`), 자동 `renew()` 인과 추적, 그리고 `lithent/agent` 시맨틱 액션 실행 + 인과 트레이스를 바로 활용할 수 있게 한다.

### 확정 제약 및 스코프 경계 (`#182` 2026-12-21 개정 기준)
- **제외(Dropped)**: 별도 `window.__LITHENT_AGENT__` 범용 프로브 런타임, Lithent 자체 DOM 프로브·Live Observer(`@axtape/core`가 제공).
- **유지(Kept Constraints)**:
  - 프로덕션 번들 영향 **0 B** (개발 전용 서브패스 + `NODE_ENV === 'production'` 가드).
  - `lithent` 및 `lithent-concurrent` 코어 번들 **0 B 변경(미수정)**.
  - `@lithent/router` 기본 번들(`ROUTER_TYPICAL`) 및 `@lithent/router/agent` 사이즈 게이트 유지 (`pnpm size` 통과).

---

## 2. 요구사항 (`RQ-*`)

- **RQ-1 (원라인 Lithent 어댑터 자동 연결)**: 앱이 `nextTick`, `whenIdle`, `hasPending`, router 리더, `recordRenew`를 수동으로 연결하지 않고도, 단일 엔트리(`@lithent/router/axtape`의 `connectLithentAxtape()` 또는 선언형 `<LithentAxtape />`)만으로 `@axtape/core` 어댑터 계약을 자동 구성하고 `window.__AXTAPE__.registerAdapter()`에 등록할 수 있어야 한다.
- **RQ-2 (Router-Aware `waitForStable`)**: `waitForStable(timeoutMs?)`는 다음 신호가 모두 안정화될 때까지 결정적으로 대기해야 한다:
  1. 코어 스케줄러: `lithent-concurrent`의 `whenIdle()`/`hasPending()`(활성 코어 자동 감지) + `nextTick()`.
  2. 라우터 네비게이션: `router.state.navigation.state === 'idle'`.
  3. 진행 중 Fetcher: `inspectFetchers(router)` 기준 모든 fetcher의 `state === 'idle'`.
  4. 네비게이션 Blocker: `inspectBlockers(router)` 기준 `'proceeding'` 상태 완료 대기, `'blocked'` 상태인 경우 무한 대기하지 않고 차단 정보를 구조화해 반환.
  5. View Transitions: 활성 `document.startViewTransition` 완료 대기.
  6. `ScrollRestoration`: 커밋 직후 마이크로태스크(`Promise.resolve()`) 스크롤 복원 플러시 완료.
  타임아웃 시 어떤 요소가 미완료인지(`navigation`, `fetchers`, `blockers`, `viewTransition`, `concurrentPending`)를 구조화해 반환해야 한다.
- **RQ-3 (앱 코드 무수정 자동 `renew()` 인과 추적)**: 앱 컴포넌트 코드나 `lithent`/`lithent-concurrent` 코어를 수정하지 않고 개발 전용 어댑터 레이어만으로 컴포넌트 `renew()` 호출(컴포넌트명, 타임스탬프, 원인 힌트: 시맨틱 액션·라우터 전환·호출 프레임)을 유한 링 버퍼에 자동 기록하고 `dispose()` 시 원복해야 한다.
- **RQ-4 (시맨틱 액션 실행 & 인과 트레이스)**: `callSemanticAction(name, args, options?)`는 `lithent/agent` `AgentBridge.callTool()`을 통해 도구를 실행하고(기존 `confirm` 정책·파라미터 검증·선택적 `readOnly` 준수), `waitForStable()` 이후 아래 항목을 포함한 구조화된 `LithentTurnTrace`를 반환하고 `captureTurnTrace()`에 기록해야 한다:
  - 도구 실행 결과(`ok`, `value` 또는 `error`)
  - 라우터 전/후 상태(location 전이 여부, `navigationState`, `actionData`, `errors`, `blockerIntercepted`, `blockers`, `inFlightFetchers`, `viewTransitionActive`)
  - `agentState` 키 단위 diff(`added`, `removed`, `changed`)
  - 해당 턴 동안 발생한 `renew()` 목록
- **RQ-5 (`#179` MCP 브릿지 연동 계약)**: `#179`(Vite Dev-Server MCP Bridge)가 브라우저의 `AgentBridge` 도구 호출 시 `#182`의 시맨틱 액션 실행기와 턴 트레이스를 그대로 재사용할 수 있도록 개발 전용 핸들 계약(`window.__LITHENT_AXTAPE__` 및 `LithentAxtapeConnection`)을 일관되게 제공해야 한다.
- **RQ-6 (듀얼 코어 및 프로덕션 0 B 경계)**: `lithent`(base)와 `lithent-concurrent` 양쪽 코어에서 모든 테스트가 통과해야 하며, 프로덕션 환경(`NODE_ENV === 'production'`)에서는 동작하지 않는 no-op 핸들을 반환하고 코어 및 기본 라우터 번들에 0 B만 영향을 미쳐야 한다.
- **RQ-7 (에이전트 스킬 문서화)**: `skills/lithent/`에 Lithent 앱용 `axtape` + `@lithent/router/axtape` 워크플로를 문서화하고 `pnpm build:skills` 검증을 통과해야 한다.

---

## 3. 비목표 (Non-Goals)

- `window.__LITHENT_AGENT__`에 DOM 프로브(`layoutAudit`, `scrollMap`, `inspectStyles`) 재구현 (`@axtape/core` 담당).
- Vite dev-server MCP 전송 계층 구현 (`#179` 담당).
- 프로덕션 런타임에 `renew()` 트레이싱이나 라우터 내부 상태 노출 포함.
