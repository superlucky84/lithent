# DESIGN — `agent-router` (`@lithent/router/agent` & `agent-app` 템플릿)

[요구사항](./REQUIREMENTS.md) · [구현 계획](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 이슈: [#176](https://github.com/superlucky84/lithent/issues/176)
- 상태: **설계 확정 (2026-12-13, `DC-1`~`DC-6` 확정)**

> **구분 표기**: 아래 아키텍처, `DC-1`~`DC-6` 결정, 공개 API 계약은 2026-12-13 사용자 결정으로 **확정된 설계**다. 실제 구현 상태는 [IMPLEMENT.md](./IMPLEMENT.md)의 Phase 상태를 따른다.

---

## 1. 결정 체크리스트 (`DC-*`)

- [x] **DC-1 (RQ-1, RQ-6, RQ-8)**: `connectRouterAgent`가 `AgentBridge`에 도구·상태를 등록하는 메커니즘
  - **결정 (후보 A 확정, 2026-12-13)**: `lithent/agent`에 `AgentBridge` 메서드 표면을 변경하지 않는 독립 명령형 헬퍼 `registerAgentTool(bridge, options)` / `registerAgentState(bridge, name, getter, options?)`를 추가한다(기존 2,500B brotli 예산 내 유지). `@lithent/router/agent`는 이를 통해 headless/`createMemoryRouter` 환경의 `connectRouterAgent`와 JSX 컴포넌트 `<RouterAgent />`를 모두 지원한다.
  - **근거**: `AgentBridge` 공개 메서드를 건드리지 않아 `lithent/live` 계약(`bridge-compat.test.ts`)을 깨지 않으면서도, DOM 없이 동적 라우트 액션 등록·해제를 깔끔하게 처리할 수 있다.

- [x] **DC-2 (RQ-2, RQ-5)**: 라우트 스냅샷(`agentState`)의 `loaderData` / `actionData` / `search` 기본 노출 정책
  - **결정 (후보 A 확정, 2026-12-13)**:
    - 기본 발행 필드: `location` (`pathname`, `search`, `hash`), `params`, `matches` (`id`, `pathname`, `params`, `title`/`description`), `search` (`validateSearch` 결과 — URL 쿼리 파생, `exposeSearch: false`로 비활성화 가능), `navigation` (`state`, `location?.pathname`, `formMethod`, `formAction` — `formData` 원본 제외), 정제된 `errors`, `availableRoutes`.
    - `loaderData`·`actionData`는 **기본 비노출**. 라우트 `handle.agent.exposeLoaderData` / `exposeActionData` (`true | string[] | (data, ctx) => unknown`) 또는 어댑터 옵션으로 명시 허용한 라우트·필드만 안전 스냅샷(깊이·크기 제한, 순환/접근자 미실행)으로 발행한다.
  - **근거**: 민감 필드의 의도치 않은 노출을 기본 차단(deny-by-default)해 이슈 #176의 보안 제약을 가장 안전하게 충족한다.

- [x] **DC-3 (RQ-3, RQ-4, RQ-5)**: 라우트 액션 등록 범위 및 메타데이터 선언 방식
  - **결정 (후보 A 확정, 2026-12-13)**: `RouteObject.handle`의 `handle.agent` (`defineRouteAgent` 헬퍼 제공)와 어댑터 `options.actions`를 병행 지원한다. 라우트별 `handle.agent.actions`는 해당 라우트가 현재 매칭(활성)되어 있는 동안 동적 등록·해제되며(`lazy` 로드 완료 시 반영), 전역 `options.actions`는 연결 수명 동안 유지한다. `GET` 이외의 변경 메서드(`POST`/`PUT`/`PATCH`/`DELETE`)는 `confirm` 미지정 시 기본 `confirm: true`를 강제한다(`confirm: false` 명시 시에만 생략).
  - **근거**: 현재 활성 화면 문맥과 에이전트 도구 목록이 일치하고 `lazy` 라우트와 자연스럽게 동작하며, 코어 라우터 런타임에 0B 영향이다.

- [x] **DC-4 (RQ-6)**: `isolated` 라우터 및 다중 인스턴스 이름 충돌·격리 전략
  - **결정 (후보 A 확정, 2026-12-13)**: `connectRouterAgent(router, bridge = defaultAgentBridge, options?)`는 `scopeId` 네임스페이스(`${scopeId}__router`, `${scopeId}__<tool>`, `^[a-zA-Z0-9_-]+$` 준수)를 지원한다. `<RouterAgent />`는 `router` 생략 시 가장 가까운 `RouterProvider`, `bridge` 생략 시 가장 가까운 `AgentScope` → `defaultAgentBridge`를 해석한다. `dispose()` 호출, 컴포넌트 unmount, 또는 `router.dispose()` 시 구독·상태·도구를 모두 자동 정리한다.
  - **근거**: 메인 라우터와 `isolated` 메모리 라우터가 한 페이지에서 충돌·누수 없이 공존할 수 있다.

- [x] **DC-5 (RQ-3)**: `+types` 및 라우트 스키마 연동 수준
  - **결정 (후보 A 확정, 2026-12-13)**: `@lithent/router/vite` 변경 없이(0B) 타입 레벨에서 `Register['routes']` 기반 경로 타입을 지원하고, 런타임에서는 `router.routes` 트리에서 경로 패턴과 `handle.agent.description`을 자동 수집해 `router_navigate` 도구 설명 및 `agentState.availableRoutes`에 반영한다(`allowRoutes` 화이트리스트 검증 포함).
  - **근거**: 빌드 파이프라인 복잡도 증가 없이 `+types` 타입 안전성과 런타임 경로 안내를 동시에 달성한다.

- [x] **DC-6 (RQ-7, RQ-8)**: `create-lithent` `agent-app` 템플릿 구성 및 번들 예산
  - **결정 (후보 A 확정, 2026-12-13; 예산 실측 보정)**: `createLithent/agent-app/` (`--template agent-app`, `Agent App (SSR + Router + WebMCP + Copilot)`)에 인메모리 풀스택 SSR Task/Workspace 보드 + `Cmd+K` BYOK 코파일럿 패널(OpenAI 호환/Ollama + Anthropic `fetch` 어댑터, 외부 LLM SDK 0개, API 키 없이 동작하는 Local Demo 모드 내장) + `ConfirmModal`을 구현한다. `@lithent/router/agent` 단독 어댑터 번들 예산은 초기 추정 2,500 B에서 안전 스냅샷 직렬화기·동적 라우트 액션 동기화·승인 정책·자동 dispose 정리 실측치(3,087 B)와 Phase 6 하드닝 여유를 반영해 **3,500 B** brotli로 보정하며, `lithent`·`lithent-concurrent`·`lithent/agent`(≤ 2,500 B)·`ROUTER_TYPICAL`(0 B 변동)의 기존 예산은 변경하지 않는다.
  - **근거**: API 키 없이도 템플릿 즉시 실행과 Playwright E2E 자동 검증이 가능하면서, 실제 BYOK 실사용 흐름도 벤더 종속 없이 시연한다.

---

## 2. 아키텍처 개요

```
┌───────────────────────────────────────────────────────────────────┐
│  Human (DOM / <Link> / <Form>)                                    │
│  Browser Agent (WebMCP: document.modelContext)                    │
│  In-App Copilot (Cmd+K BYOK Panel)                                │
└───────────────┬───────────────────────────────┬───────────────────┘
                │                               │
                │ UI events / <Form>            │ callTool / getState / subscribe
                ▼                               ▼
┌───────────────────────────────┐   ┌───────────────────────────────┐
│        @lithent/router        │   │         lithent/agent         │
│  createBrowserRouter / Memory │◄──┼── AgentBridge + confirm       │
│  loader / action / submit()   │   │   connectWebMCP(bridge)       │
│  validateSearch / isolated    │   └───────────────▲───────────────┘
└───────────────▲───────────────┘                   │
                │ subscribe / navigate / submit     │ registerTool / registerState
                └───────────────┬───────────────────┘
                                │
                 ┌──────────────┴──────────────┐
                 │    @lithent/router/agent    │
                 │  connectRouterAgent(...)    │
                 │  <RouterAgent ... />        │
                 │  defineRouteAgent(...)      │
                 └─────────────────────────────┘
```

### 2.1 패키지 경계 및 번들 영향
- `@lithent/router/agent`는 `packages/router/vite.config.ts`의 별도 entry(`agent`)와 `packages/router/package.json`의 `./agent` export로 분리한다.
- `packages/router/package.json`의 `peerDependencies.lithent`는 명령형 헬퍼(`registerAgentTool`, `registerAgentState`)를 포함하는 `^1.30.0`으로 정렬한다.
- `@lithent/router` 메인 엔트리(`src/index.ts`, `src/router.ts`)에는 어댑터 코드를 import하지 않는다. `router.dispose()` 알림은 어댑터 내부 `WeakMap` 래핑으로 관찰해 `ROUTER_TYPICAL` 0B 원칙을 지킨다.

---

## 3. 공개 API 계약

### 3.1 `lithent/agent` 명령형 등록 헬퍼 (`DC-1` 확정)
```ts
export type RegisterAgentToolOptions<S extends ParamSpec | undefined, R> = Omit<
  AgentActionOptions<S, R>,
  'bridge'
>;

export function registerAgentTool<R>(
  bridge: AgentBridge,
  options: RegisterAgentToolOptions<undefined, R>
): () => void;
export function registerAgentTool<S extends ParamSpec, R>(
  bridge: AgentBridge,
  options: RegisterAgentToolOptions<S, R> & { params: S }
): () => void;

export function registerAgentState<T>(
  bridge: AgentBridge,
  name: string,
  getter: () => T,
  options?: Pick<AgentStateOptions, 'scopeId'>
): () => void;
```
- `bridge`가 `createAgentBridge()` 산출물이 아니거나 null/비객체이면 기존 `agentAction`/`agentState`와 동일하게 1회 경고 후 no-op cleanup을 반환한다.
- `AgentBridge` 인터페이스의 공개 메서드는 변경하지 않아 `lithent/live` 호환 테스트(`bridge-compat.test.ts`)가 그대로 유지된다.

### 3.2 `@lithent/router/agent` 공개 API
```ts
export type RouterDataExposure =
  | boolean
  | readonly string[]
  | ((data: unknown, ctx: { routeId: string; params: Params; pathname: string }) => unknown);

export type RouteAgentActionSpec<S extends ParamSpec | undefined = ParamSpec | undefined> = {
  /** 도구 이름 (^[a-zA-Z0-9_-]+$). scopeId 지정 시 `${scopeId}__${name}`으로 등록. */
  name: string;
  description: string;
  /** 기본값: 'POST' */
  method?: FormMethod;
  encType?: FormEncType;
  /** 제출 대상 경로. 생략 시 해당 매칭 라우트의 pathnameBase(인덱스 라우트는 ?index 포함). */
  action?: To | ((args: Record<string, unknown>, ctx: { params: Params; pathname: string }) => To);
  params?: S;
  /** FormData로 직렬화하기 전 인자 변환(생략 시 params 값을 문자열/배열로 매핑). */
  toFormData?: (args: Record<string, unknown>) => Record<string, string | string[]> | FormData;
  /**
   * GET 이외 메서드는 기본값 true (lithent/agent confirm 정책 강제).
   * false를 명시해야만 승인 단계를 건너뛴다.
   */
  confirm?: boolean | ActionConfirmHandler;
  /** 제출 완료 후 에이전트에게 반환할 요약 생성(생략 시 상태/경로/허용된 actionData 반환). */
  selectResult?: (state: RouterState, routeId: string) => unknown;
};

export type RouteAgentHandle = {
  title?: string;
  description?: string;
  /** 기본값: false (비노출) */
  exposeLoaderData?: RouterDataExposure;
  /** 기본값: false (비노출) */
  exposeActionData?: RouterDataExposure;
  /** 기본값: true (URL 쿼리 기반 검증 결과) */
  exposeSearch?: boolean;
  /** 이 라우트가 매칭(활성)될 때 자동 등록할 opt-in 액션 목록 */
  actions?: readonly RouteAgentActionSpec[];
};

export type ConnectRouterAgentOptions = {
  /** 다중/isolated 라우터 격리용 네임스페이스 접두사 */
  scopeId?: string;
  /** agentState 키 이름 (기본값: 'router') */
  stateName?: string;
  /** 내비게이션 도구 설정 (false로 비활성화 가능) */
  navigate?:
    | boolean
    | {
        name?: string;
        description?: string;
        /** 허용 경로 패턴 화이트리스트 (생략 시 라우터에 등록된 경로) */
        allowRoutes?: readonly RegisteredRoutePattern[];
        confirm?: boolean | ActionConfirmHandler;
      };
  /** 라우트별 handle.agent 없이 외부에서 선언할 opt-in 액션 목록 */
  actions?: readonly (RouteAgentActionSpec & { routeId?: string })[];
  /** 라우트별 loaderData 노출 정책 오버라이드 (routeId -> exposure) */
  exposeLoaderData?: Record<string, RouterDataExposure>;
  /** 라우트별 actionData 노출 정책 오버라이드 (routeId -> exposure) */
  exposeActionData?: Record<string, RouterDataExposure>;
  /** 검증된 search 노출 여부 (기본값: true) */
  exposeSearch?: boolean;
  /** agentState에 이용 가능한 라우트 목록 포함 여부 (기본값: true) */
  exposeRoutes?: boolean;
};

export type RouterAgentConnection = {
  /** 구독, 상태, 등록된 모든 도구를 정리한다 (idempotent). */
  dispose: () => void;
  /** 현재 스냅샷을 즉시 강제 동기화한다. */
  sync: () => void;
};

export function connectRouterAgent(
  router: Router,
  bridge?: AgentBridge,
  options?: ConnectRouterAgentOptions
): RouterAgentConnection;

export const RouterAgent: Component<
  ConnectRouterAgentOptions & { router?: Router; bridge?: AgentBridge }
>;

export function defineRouteAgent(handle: RouteAgentHandle): { agent: RouteAgentHandle };
```

---

## 4. 스냅샷 구조 및 보안 정책

### 4.1 `agentState` 스냅샷 형태 (키: `router` 또는 `${scopeId}__router`)
```json
{
  "location": {
    "pathname": "/tasks/42",
    "search": "?status=open",
    "hash": ""
  },
  "params": { "id": "42" },
  "navigation": {
    "state": "idle"
  },
  "matches": [
    { "id": "root", "pathname": "/", "title": "Workspace" },
    { "id": "routes/tasks.$id", "pathname": "/tasks/42", "description": "Task detail" }
  ],
  "search": {
    "routes/_index": { "status": "open" }
  },
  "loaderData": {
    "routes/tasks.$id": { "id": "42", "title": "Ship agent-router", "status": "open" }
  },
  "actionData": {},
  "errors": null,
  "availableRoutes": [
    { "id": "routes/_index", "path": "/", "description": "Task board" },
    { "id": "routes/tasks.$id", "path": "/tasks/:id", "description": "Task detail" }
  ]
}
```

### 4.2 보안 경계
1. **기본 비노출(Deny-by-default)**: `exposeLoaderData` / `exposeActionData`가 설정되지 않은 라우트의 데이터는 스냅샷에 포함하지 않는다.
2. **필드 필터링 및 안전 직렬화**:
   - `string[]`로 허용 키를 지정하면 최상위 객체(`Object.create(null)` 포함)에서 해당 own data 키만 선별한다(배열·원시값이면 생략).
   - 커스텀 `getter`/접근자 부작용, 순환 참조, `Object.create(null)`, 희소 배열, 과도한 깊이(최대 6단계) 및 문자열/항목 수(컨테이너별 50, 전역 250)를 제한하는 안전 복제기를 거쳐 JSON 직렬화 실패나 메모리 폭주를 방지한다(`devtools.tsx`의 안전 스냅샷 원칙 계승).
3. **`navigation` 정제**: `navigation.state === 'submitting'`일 때 `formMethod`, `formAction`, `location.pathname`, `location.search`만 포함하고 `formData` 원본은 절대 발행하지 않는다.
4. **오류 정제**: `errors`에는 스택 트레이스나 내부 객체, `ErrorResponse.data`를 노출하지 않고 `{ status, statusText }` (`ErrorResponse`) 또는 안전 추출된 `{ message }` 요약만 발행한다(A1 확정).
5. **변경 액션 승인 강제**: `POST`/`PUT`/`PATCH`/`DELETE` 액션은 `confirm !== false`이면 무조건 `confirm: true`(또는 사용자 지정 핸들러)로 등록된다. `bridge.setConfirmHandler`가 미설정이면 `lithent/agent`가 `REJECTED`를 반환해 무승인 실행을 원천 차단한다.
6. **도구 이름 검증**: 등록 시 `^[a-zA-Z0-9_-]+$` 정규식을 위반하는 이름은 경고를 남기고 등록을 건너뛰어 WebMCP/LLM 도구 호환성을 보장한다.
7. **Navigation / Submit 레이스 및 경로 정규화 안전성**:
   - `router_navigate`와 액션 `action` 대상은 C0 제어문자(`[\x00-\x1f\x7f]`)·역슬래시(`\`)·외부 프로토콜(`https://`, `javascript:` 등)·프로토콜 상대(`//`, `.//`)를 거부하고 `new URL(..., 'http://a.invalid')`로 정규화한 `pathname`으로 `allowRoutes` 화이트리스트(`matchPath`)와 실제 `navigate`/`submit`을 일치시킨다. 미허용 이동 및 안전하지 않은 대상은 `EXECUTION_ERROR`로 차단한다.
   - 동적 라우트 액션은 `route.id`뿐 아니라 `pathnameBase`까지 키에 포함해 파라미터 변경(`/tasks/1` → `/tasks/2`) 시 이전 리소스용 도구를 즉시 해제·무효화한다. 승인 대기 중 라우트 이탈 또는 리소스 전환이 일어나면 구 요청은 `NOT_FOUND` 또는 `EXECUTION_ERROR`로 차단된다.

---

## 5. `agent-app` 스타터 템플릿 설계 (`createLithent/agent-app/`)

### 5.1 앱 구조 (Express + Vite + `@lithent/router` SSR 기반)
`createLithent/express/` 구조를 기반으로 다음을 추가한다:
- `src/data/tasks.ts`: 서버 인메모리 Task 저장소 (목록 조회·필터, 단건 조회, 생성, 상태 토글, 삭제 — 외부 DB 불필요).
- `src/routes/_index.tsx`: `validateSearch` (상태/검색어 필터) + `loader` + `action` (`POST` 생성) + `handle: defineRouteAgent(...)` (노출할 안전 필드와 `create_task` 액션 opt-in).
- `src/routes/tasks.$id.tsx`: `/tasks/:id` `loader` + `action` (`PATCH` 상태 변경, `DELETE` 삭제) + `handle: defineRouteAgent(...)` (`set_task_status`, `delete_task` — 둘 다 기본 `confirm: true`).
- `src/agent/bridge.ts`: `appAgentBridge = createAgentBridge()`, `connectWebMCP(appAgentBridge)` 클라이언트 전용 연결(SSR no-op).
- `src/agent/copilot.ts`: Local Demo / OpenAI 호환(Ollama 포함) / Anthropic Messages tool-calling 루프(`http(s)` URL 검증, 턴별 state 갱신, 잘못된 JSON 인자 `INVALID_PARAMS` 차단, 에러 텍스트 300자 제한).
- `src/components/CopilotPanel.tsx`:
  - `Cmd+K` / `Ctrl+K` 단축키 및 플로팅 버튼으로 여닫는 경량 코파일럿 패널.
  - 현재 `bridge.getState()`와 `bridge.listTools()`를 실시간 표시(개발자/사용자가 에이전트 시야를 즉시 확인).
  - **BYOK 공급자 선택** (전환 시 `baseUrl`/`model`/`apiKey` 자동 초기화):
    1. **Local Demo (No API key)**: 자연어/명령 예시("open task 2", "filter open", "create task ...", "mark done", "delete task")를 실제 `bridge.callTool(...)`로 실행하고 라우트/액션 오류를 보고.
    2. **OpenAI Compatible** (`https://api.openai.com/v1/chat/completions`, Ollama `http://localhost:11434/v1/chat/completions` 등): `tools` 스펙으로 `bridge.listTools()`를 전달하는 tool-calling 루프(도구 0개일 때 `tools` 생략).
    3. **Anthropic** (`https://api.anthropic.com/v1/messages`): API 키 필수 검증, `tools` 스펙 변환 및 `tool_use` / `tool_result` 루프.
  - API 키는 브라우저 메모리 상태에만 보관(영속 스토리지나 `sessionStorage` 미사용, git/서버 로그에 남기지 않음).
- `src/components/ConfirmModal.tsx`:
  - `bridge.setConfirmHandler(...)`에 연결된 FIFO 대기열 기반 모달. 도구 이름, 설명, 대상 라우트 컨텍스트, 검증된 인자(`args`)를 보여주고 **승인(Approve)** / **거절(Reject)** 및 `Escape`(전파 차단)을 처리.
  - WebMCP 브라우저 에이전트 호출과 `Cmd+K` 코파일럿 호출 모두 동일한 확인 모달을 거침.

### 5.2 `create-lithent` CLI 통합
- `createLithent/index.ts`의 `TemplateName`에 `'agent-app'` 추가.
- `TEMPLATE_URLS['agent-app']`: `https://github.com/superlucky84/lithent/tree/main/createLithent/agent-app`.
- `TEMPLATE_LABELS['agent-app']`: `'Agent App (SSR + Router + WebMCP + Copilot)'`.
- 도움말 출력(`printHelp`) 및 `createLithent/README.md` 업데이트.

---

## 6. 검증 전략 매핑

| 검증 계층 | 대상 | 확인 항목 |
|---|---|---|
| 단위 테스트 (base + concurrent) | `agent/` + `packages/router/src/tests/agent.test.tsx` | 스냅샷 발행·갱신, `loaderData`/`actionData` 기본 비노출·opt-in, `router_navigate`, opt-in `action` 제출, `confirm` 강제, `isolated` 라우터, `dispose` 정리, `connectWebMCP` 동기화 |
| 하드닝 테스트 (base + concurrent) | `packages/router/src/tests/agent-hardening.test.tsx` | 외부 URL/프로토콜/정규화 우회·제어문자·역슬래시 차단, 미승인/핸들러 부재 시 `REJECTED`, 승인 대기 중 라우트 이탈 및 동일 `route.id` 파라미터 전환 레이스 차단, 순환 참조/접근자/null 프로토타입/희소 배열/적대적 Error/대용량 payload 방어, 잘못된 도구 이름 거부, `RouterAgent` 옵션 prop 갱신, SSR/Node import 안전성, 이중 dispose, 메모리/리스너 누수 없음 |
| 번들 크기 게이트 | `scripts/size-report.js` | `lithent`, `lithent-concurrent`, `ROUTER_TYPICAL` 0B 변동; `lithent/agent` ≤ 2,500B; `@lithent/router/agent` ≤ 3,500B (DC-6 보정) |
| 통합·E2E 테스트 | `e2e/agent-router.spec.ts` + 스캐폴드 검증 | 실제 Chromium에서 SSR 하이드레이션, 사람 `<Form>` + WebMCP mock + `Cmd+K` 코파일럿이 동일 라우트/액션 공유, 파괴적 액션 확인 모달 승인/거절, `agent-app` 빌드·SSR 응답 |
