# DESIGN — `ax-runtime` (`@lithent/router/axtape`)

[요구사항](./REQUIREMENTS.md) · [구현 계획](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

---

## 1. 아키텍처 개요

`@lithent/router/axtape`는 `@axtape/core`의 Tier-2 어댑터 계약(`AxTapeAdapter`: `name`, `waitForStable`, `captureTurnTrace`)을 구현하는 **개발 전용 서브패스 엔트리**입니다.

```mermaid
flowchart LR
  subgraph App["Lithent App (Dev Only)"]
    CORE["lithent / lithent-concurrent\n(componentMap, nextTick, whenIdle, hasPending)"]
    RTR["@lithent/router\n(state, subscribe, inspectFetchers,\ninspectBlockers, routerInternals.v)"]
    AG["lithent/agent\n(AgentBridge: listTools, getState, callTool)"]
    ADP["@lithent/router/axtape\n(connectLithentAxtape / <LithentAxtape />)"]
  end

  subgraph AxTape["@axtape/core Runtime"]
    WIN["window.__AXTAPE__.registerAdapter(adapter)"]
    OBS["LiveObserver & axtape_act_and_trace / axtape_get_latest_tape"]
  end

  subgraph Bridge179["#179 Dev MCP Bridge (Next Issue)"]
    MCP["window.__LITHENT_AXTAPE__\n(callSemanticAction / getLatestTrace)"]
  end

  CORE -. "componentMap.set wrap\n(0B core change)" .-> ADP
  RTR -. "inspectFetchers / inspectBlockers\n+ internals.v chain" .-> ADP
  AG --> ADP
  ADP --> WIN --> OBS
  ADP --> MCP
```

---

## 2. 공개 API 계약 (`@lithent/router/axtape`)

```ts
export interface LithentAxtapeOptions {
  router?: Router;
  bridge?: AgentBridge;
  /** Auto-register into window.__AXTAPE__ if present (default: true). */
  autoRegister?: boolean;
  /** Expose dev handle on window.__LITHENT_AXTAPE__ for #179 bridge (default: true). */
  exposeGlobalHandle?: boolean;
  /** Enable automatic componentMap renew() tracing (default: true). */
  traceRenews?: boolean;
  /** Default settle timeout for waitForStable in ms (default: 2000). */
  defaultTimeoutMs?: number;
  /** Max renew records retained in ring buffer (default: 60). */
  maxRenews?: number;
  /** Block tool execution when true (default: false). */
  readOnly?: boolean;
  /** Force enable even if NODE_ENV === 'production' (for internal tests only; default: false). */
  allowInProd?: boolean;
}

export interface LithentStableResult {
  settled: boolean;
  blocked?: boolean;
  reason?: string;
  pending?: {
    navigationState?: string;
    fetchers?: Array<{ key: string; state: string; formAction?: string }>;
    blockers?: Array<{ state: string; destination?: string }>;
    viewTransitionActive?: boolean;
    concurrentPending?: boolean;
  };
}

export interface LithentRenewRecord {
  t: number; // 테이프 사건의 t와 같은 시계(ms). axtape가 없으면 어댑터가 연결된 때부터
  component: string;
  reason: string;
}

export interface LithentAgentStateDiff {
  added: string[];
  removed: string[];
  changed: Record<string, { before: unknown; after: unknown }>;
}

export interface LithentTurnTrace {
  tool?: { name: string; ok: boolean; value?: unknown; error?: unknown };
  durationMs: number;
  settled: boolean;
  blocked?: boolean;
  reason?: string;
  pending?: LithentStableResult['pending'];
  router?: {
    before: string;
    after: string;
    navigated: boolean;
    navigationState: string;
    blockerIntercepted: boolean;
    blockers: Array<{ state: string; destination?: string }>;
    inFlightFetchers: Array<{
      key: string;
      state: string;
      formAction?: string;
    }>;
    viewTransitionActive: boolean;
    actionData: Record<string, unknown> | null;
    errors: Record<string, unknown> | null;
  };
  agentStateDiff?: LithentAgentStateDiff;
  renews: LithentRenewRecord[];
}

export interface LithentAxtapeAdapter {
  name: 'lithent';
  waitForStable: (timeoutMs?: number) => Promise<LithentStableResult>;
  captureTurnTrace: () => {
    recentRenews: LithentRenewRecord[];
    pendingConcurrent: boolean;
    router?: {
      location: string;
      navigationState: string;
      inFlightFetchers: Array<{
        key: string;
        state: string;
        formAction?: string;
      }>;
      blockers: Array<{ state: string; destination?: string }>;
      viewTransitionActive: boolean;
    };
    lastTurnTrace?: LithentTurnTrace;
  };
}

export interface LithentAxtapeConnection {
  readonly active: boolean;
  readonly adapter: LithentAxtapeAdapter;
  readonly router?: Router;
  readonly bridge?: AgentBridge;
  waitForStable: (timeoutMs?: number) => Promise<LithentStableResult>;
  callSemanticAction: (
    name: string,
    args?: Record<string, unknown>,
    options?: { timeoutMs?: number; readOnly?: boolean }
  ) => Promise<{ result: ToolCallResult; trace: LithentTurnTrace }>;
  getLatestTrace: () => LithentTurnTrace | null;
  clear: () => void;
  dispose: () => void;
}
```

선언형 컴포넌트 `<LithentAxtape />`도 함께 제공하여, `RouterProvider`와 `AgentScope` 내부에 배치하면 `router`와 `bridge`를 자동 해석하고 언마운트 시 `dispose()`한다.

---

## 3. 세부 동작 설계

### 3.1 무수정 자동 `renew()` 추적 (`componentMap.set` 인스턴스 래핑)

- `lithent`와 `lithent-concurrent` 모두 `componentMap: WeakMap<CompKey, ComponentInfo>` 싱글턴을 export하며, 마운트 시 `componentMap.set(compKey, info)` 직후 `bindRedraw`/`setRedrawAction`이 `info.up = fn`을 대입한다.
- 개발 전용 트레이서는 전역 `WeakMap.prototype`을 건드리지 않고, `componentMap` 인스턴스의 own `set` 프로퍼티만 래핑한다(참조 카운트 관리, 마지막 연결 `dispose()` 시 `delete (componentMap as any).set`으로 완전 복원).
- 각 `info`에 대해 `up` 프로퍼티를 accessor로 감싸 `bindRedraw`/`setRedrawAction`이 할당한 실제 redraw 함수를 래핑한다.
- `info.up()` 호출 시:
  - 컴포넌트명: `info.ctor?.name || info.vd?.value?.ctor?.name || 'Anonymous'`
  - 원인(`reason`): 활성 시맨틱 액션 컨텍스트(`agent:<name>`) > 라우터 전환 중(`router:<state>:<path>`) > 호출 스택 첫 사용자 프레임 순으로 간결하게 기록.
    - 2026-12-24에 고침([ax-demo DC-6](../ax-demo/DESIGN.md)): 사용자 프레임은 `update (/src/data/cart.ts)`처럼 함수와 파일이고, 이름이 없으면 파일만 적는다. lithent와 라우터의 프레임(Vite가 미리 묶은 파일 포함)은 건너뛴다. 스택 형식이 다른 Firefox와 WebKit에서는 `renew()`다.
    - `mount(renew => …)`의 함수에는 이름이 없으므로, 이름은 `@lithent/lithent-vite`의 HMR 변환이 붙인 `displayName`에서 온다.

### 3.2 Router-Aware `waitForStable(timeoutMs)`

- `routerInternals.get(router)`의 `v` 훅을 체이닝(기존 `useViewTransitionState` 핸들러 보존, `dispose()` 시 복원)하여 활성 ViewTransition 여부를 실시간 추적한다.
- 안정화 판정 루프(구독 + 짧은 폴링 폴백 16ms, 타임아웃 보장):
  1. `whenIdle()`(concurrent 코어에 존재 시) + `nextTick()` 실행.
  2. 아래 조건이 모두 참인지 확인:
     - `!hasPending?.()` (concurrent 코어)
     - `router.state.navigation.state === 'idle'`
     - `inspectFetchers(router).every(f => f.state === 'idle')`
     - `inspectBlockers(router).every(b => b.state !== 'proceeding')`
     - `!viewTransitionActive`
  3. 모두 참이면 `ScrollRestoration`의 `updateCallback -> Promise.resolve().then(...)` 플러시를 위해 `nextTick()` + microtask(`Promise.resolve()`)를 1회 더 흘린 뒤 재확인하여 진정한 안정 상태일 때 반환한다.
  4. `'blocked'` 상태의 blocker가 존재하면 무한 대기하지 않고 `{ settled: true, blocked: true, pending: { blockers } }`를 즉시 반환한다.
  5. `timeoutMs` 초과 시 `{ settled: false, reason, pending }`에 미완료 항목을 정확히 보고한다.

### 3.3 시맨틱 액션 + 인과 트레이스 (`callSemanticAction`)

1. `readOnly`가 켜져 있으면 `bridge.callTool`을 실행하지 않고 `{ ok: false, error: { code: 'REJECTED', message: 'Read-only mode enabled.' } }`와 빈 트레이스를 반환한다.
2. 실행 전 `beforeLocation`, `beforeBlockers`, `beforeState = bridge.getState()`, `renewStartIdx`를 캡처하고 활성 액션 컨텍스트(`agent:${name}`)를 설정한다.
3. `const result = await bridge.callTool(name, args)` (기존 `lithent/agent`의 파라미터 검증 및 `confirm` 승인 정책을 100% 그대로 통과).
4. `const stable = await waitForStable(timeoutMs)`로 라우터·fetcher·viewTransition·`ScrollRestoration`·concurrent 렌더를 모두 안정화한다.
5. `afterState = bridge.getState()`와 `beforeState`를 키 단위로 비교해 `added` / `removed` / `changed` diff를 계산하고(순환/접근자 안전 JSON 스냅샷), `blockerIntercepted`(실행 후 새로 `'blocked'` 상태가 된 blocker 존재 여부), `actionData`, `errors`, 해당 턴 `renews`를 묶어 `LithentTurnTrace`를 생성한다.

---

## 4. 의사결정 체크리스트 (`DC-*`)

- [x] **DC-1 (확정): 통합 모듈 위치 — `@lithent/router/axtape` 개발 전용 서브패스 엔트리.**
  - _결정_: `@lithent/router` 패키지의 별도 서브패스 `@lithent/router/axtape` (`packages/router/src/axtape.tsx`)로 제공한다. `router` 인자는 선택 사항이므로 라우터 없는 Lithent 앱에서도 동일 엔트리를 쓸 수 있다.
  - _근거_: `inspectFetchers`, `inspectBlockers`, `routerInternals`, `currentContext`, `componentRouter` 등 `@lithent/router` 내부 읽기 훅에 직접 접근하면서도 `@lithent/router` 기본 번들(`ROUTER_TYPICAL`, 11B 여유)과 `lithent`/`lithent-concurrent` 코어를 **0 B**도 늘리지 않는다.
  - _검증_: `pnpm size` (`ROUTER_TYPICAL`, `lithent`, `lithent-concurrent` 0B 변화) + `axtape.test.tsx`.
- [x] **DC-2 (확정): 프로덕션 0 B 경계 — 별도 서브패스 + 인라인 `NODE_ENV === 'production'` no-op 가드.**
  - _결정_: `@lithent/router/axtape`는 별도 엔트리로 트리쉐이킹되며, 실수로 프로덕션에 import되더라도 `process.env.NODE_ENV === 'production'`이면 리스너/래퍼/글로벌을 전혀 등록하지 않는 경량 no-op 연결을 반환한다.
  - _근거_: 프로덕션 번들 0 B 제약을 유지하면서 오용 시에도 런타임 오버헤드나 정보 노출을 방지한다.
  - _검증_: 프로덕션 가드 단위 테스트 + `pnpm size`.
- [x] **DC-3 (확정): 코어 무수정 자동 `renew()` 추적 — `componentMap` 싱글턴 `set`/`get` 래핑.**
  - _결정_: `lithent`/`lithent-concurrent` 코어에 훅을 추가하지 않고, 개발 전용 어댑터가 `componentMap.set`과 `componentMap.get` 인스턴스 메서드(기존 디스크립터 보존) 및 `ComponentInfo.up` 프로퍼티를 참조 카운트로 안전하게 래핑한다.
  - _근거_: 코어 0 B 변경 제약을 엄격히 지키면서 `<LithentAxtape />` 마운트 이전 초기 트리에 이미 마운트된 컴포넌트까지 포함해 `mount`, `lmount`, `useRenew`, base/concurrent 코어 전체의 `renew()`를 앱 코드 변경 없이 자동 수집한다.
  - _검증_: base 및 `LITHENT_CORE=concurrent` 양쪽에서 `<LithentAxtape />` 초기 마운트 컴포넌트·`mount`/`lmount`/`dispose` 복원 단위 테스트.
- [x] **DC-4 (확정): Blocker `'blocked'` 상태의 `waitForStable` 처리.**
  - _결정_: `'proceeding'`은 진행 중 전환으로 대기하고, `'blocked'`는 사용자/에이전트 결정(`proceed`/`reset`)을 기다리는 정지 상태이므로 타임아웃까지 걸리지 않고 `{ settled: true, blocked: true, pending: { blockers } }`로 즉시 반환한다.
  - _근거_: `useBlocker`가 네비게이션을 차단했을 때 에이전트가 2초씩 타임아웃을 기다리지 않고 차단 원인과 목적지를 즉각 파악할 수 있다.
  - _검증_: `useBlocker` 차단 + `blocker.proceed()` 비동기 대기 + `callSemanticAction` 인과 트레이스(`blockerIntercepted`) 테스트.
- [x] **DC-5 (확정): ViewTransition 감지를 `routerInternals.v` 체이닝으로 구현 (코어/라우터 기본 번들 0 B).**
  - _결정_: `router.ts`를 수정하지 않고 기존 `routerInternals.get(router).v` 훅을 체이닝하여 `useViewTransitionState`와 공존하면서 진행 중 ViewTransition을 감지한다.
  - _근거_: `ROUTER_TYPICAL` 사이즈 예산(11 B 여유)을 건드리지 않고도 `document.startViewTransition` 완료 대기를 완벽히 지원한다.
  - _검증_: mock `document.startViewTransition` + `useViewTransitionState` `data-vt` 공존 및 언마운트/해제 순서 테스트.
- [x] **DC-6 (확정): `#179` 연동을 위한 `window.__LITHENT_AXTAPE__` 개발 핸들 계약.**
  - _결정_: `connectLithentAxtape`가 `window.__AXTAPE__.registerAdapter(adapter)` 등록과 함께(아직 `__AXTAPE__`가 늦게 로드된 경우 지연 체크 지원) `window.__LITHENT_AXTAPE__`에 활성 연결 핸들(`callSemanticAction`, `waitForStable`, `getLatestTrace`, `bridge`, `router`, `adapter`)을 노출하고 다중 연결 해제 시 이전 활성 핸들을 복원한다.
  - _근거_: 범용 프로브(`window.__LITHENT_AGENT__`)를 중복하지 않으면서 `#179` MCP 브릿지가 브라우저의 `AgentBridge` + `#182` 인과 트레이스를 단일 계약으로 호출할 수 있다.
  - _검증_: `window.__AXTAPE__` 지연 등록 및 `window.__LITHENT_AXTAPE__` 다중 연결/역순 해제 통합 테스트.
