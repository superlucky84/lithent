# REQUIREMENTS — `vite-agent-mcp` (`@lithent/lithent-vite` Dev-Server MCP Bridge)

[설계](./DESIGN.md) · [구현 계획](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 이슈: [#179](https://github.com/superlucky84/lithent/issues/179)
- 브랜치: `feat/vite-agent-mcp` (PR [#206](https://github.com/superlucky84/lithent/pull/206)로 병합), 후속 `claude/inspiring-mayer-aalttk` (RQ-8)
- 정본 문서 위치: `docs/vite-agent-mcp/` (연관 코드 범위: `packages/lithentVite/src/`, `packages/lithentVite/bin/`, `packages/lithentVite/package.json`, `packages/lithentVite/README.md`, `skills/lithent/`)

---

## 1. 목표 (Goal)

`@axtape/core`가 담당하는 범용 DOM/레이아웃 프로브 및 롤링 테이프 버퍼와 중복하지 않으면서, 개발 서버(`@lithent/lithent-vite`)가 실행 중인 브라우저 탭의 **`lithent/agent` `AgentBridge`**(`listTools`, `getState`, `callTool`, `subscribe`)와 **`#182`(`@lithent/router/axtape`) 인과 트레이스**를 로컬 AI 코딩 에이전트(Claude Code, Codex CLI, Cursor, Antigravity 등)에 **MCP(Streamable HTTP + stdio 브릿지)**로 직접 노출한다.

### 확정 제약 및 스코프 경계 (`#179` 2026-12-21 개정 기준)
- **제외(Dropped)**:
  - `window.__LITHENT_AGENT__` 중복 구현.
  - Lithent 전용 롤링 DOM 세션 버퍼 또는 DOM/레이아웃 프로브 MCP 도구(`layoutAudit`, `scrollMap`, `inspectStyles` 등은 `@axtape/core` 담당).
- **유지(Kept Constraints)**:
  - **엄격한 개발 전용 (`apply: 'serve'`)**: 프로덕션 `vite build` 번들에 **0 B** 포함, 미들웨어/가상 클라이언트 미주입.
  - **로컬호스트 기본 제한 (`127.0.0.1` / `::1`)**: 기본적으로 loopback 외 원격 요청·비신뢰 `Origin`/`Host`를 HTTP `403`으로 차단.
  - **코어 무변경**: `lithent` 및 `lithent-concurrent` 코어 번들 **0 B 변경(미수정)**.
  - **승인·읽기 전용 안전성**: `lithent/agent`의 `confirm` 정책을 그대로 준수하고, 선택적 `readOnly: true` 모드를 서버·클라이언트 양측에서 강제.

---

## 2. 요구사항 (`RQ-*`)

- **RQ-1 (Opt-in 개발 전용 Vite 플러그인 통합)**: `@lithent/lithent-vite`에서 `lithentVitePlugin({ agentMcp: true | LithentAgentMcpOptions })` 옵션 및 독립 Companion 플러그인 `lithentAgentMcpPlugin(options?)` 두 가지 방식으로 옵트인 활성화할 수 있어야 한다. 두 방식 모두 `apply: 'serve'`로 동작하여 `vite build` 프로덕션 출력에 0 B만 영향을 미쳐야 한다.
- **RQ-2 (`lithent/agent` MCP 노출 및 승인/읽기 전용 정책 준수)**: 로컬 MCP 엔드포인트(기본 `/__lithent_mcp`, Streamable HTTP JSON-RPC 2.0)와 얇은 stdio 브릿지(`createAgentMcpStdioHandler`, CLI `lithent-agent-mcp`)를 통해 다음 MCP 도구를 제공해야 한다:
  - `lithent_list_clients`: 연결된 브라우저 탭 목록(`clientId`, `tabId`, `url`, `title`, `hasBridge`, `hasAxtape`, `bridgeSource`, `toolCount`, `readOnly`, `connectedAt`, `lastSeenAt`)과 기본 대상 탭 반환.
  - `lithent_list_tools`: 브라우저 `AgentBridge.listTools()` 결과 반환 (`inputSchema`, `requiresConfirm` 유지).
  - `lithent_get_state`: 브라우저 `AgentBridge.getState()` 결과와 최근 `lithent/agent` `subscribe()`(`state-changed`/`tools-changed`) 이벤트 요약 반환.
  - `lithent_call_tool`: `name`, `args`, `clientId`, `timeoutMs`를 받아 브라우저에서 실행. 서버 `readOnly: true` 설정 시 브라우저 RPC 전에 즉시 `REJECTED` 반환. 일반 모드에서는 반드시 `bridge.callTool` 경로를 거쳐 `confirm` 정책(`confirm: true` / 커스텀 핸들러)을 우회하지 않아야 한다.
  - `lithent_get_routes`: 주소나 파일로 앱의 구조를 답한다. 요구사항은 [`docs/ax-dx`](../ax-dx/REQUIREMENTS.md)에 있다.
  - `lithent_get_trace`: `#182` `@lithent/router/axtape`의 최신 턴 트레이스(`getLatestTrace()`) 및 스냅샷(`adapter.captureTurnTrace()`) 반환.
- **RQ-3 (`#182` 인과 트레이스 연동 및 독립 폴백)**: 브라우저에 `window.__LITHENT_AXTAPE__` (`active === true`, `#182`)가 연결되어 있으면 `lithent_call_tool`이 `callSemanticAction(name, args, { timeoutMs, readOnly })`를 호출해 라우터 전이·blocker 차단·`actionData`·`errors`·`agentStateDiff`·`renews`가 포함된 `LithentTurnTrace`를 도구 결과와 함께 반환해야 한다. `#182`가 없는 앱에서도 `window.__lithentAgentBridge`(또는 `bridgeGlobal` 옵션, 또는 `window.__LITHENT_AGENT_MCP__.registerBridge(bridge)`)를 자동/지연 탐색해 `bridge.callTool()` 실행 및 `agentStateDiff` 폴백 트레이스를 제공해야 한다.
- **RQ-4 (Standalone Vite 및 Express `middlewareMode: true` 공용 지원)**: `createLithent/basic`(standalone Vite)과 `createLithent/agent-app` / `createLithent/express`(Express에서 `createServer({ server: { middlewareMode: true }, appType: 'custom' })`, `app.use(vite.middlewares)`, `vite.transformIndexHtml` 사용) 양쪽 모두에서 `server.js` 수정 없이 동일하게 동작해야 한다 (`server.httpServer === null` 환경에서도 완전 동작).
- **RQ-5 (멀티탭 라우팅 & HMR 재연결 복구)**: 여러 브라우저 탭을 안정적으로 식별(`sessionStorage` 기반 `tabId`)하고 `clientId`로 특정 탭을 지정할 수 있어야 하며, Vite HMR 재연결 또는 페이지 새로고침 시 동일 탭이 유령 탭 없이 교체되고 연결이 끊긴 탭의 대기 중 RPC는 즉시 에러로 정리되어야 한다.
- **RQ-6 (로컬 보안 경계)**: 기본 설정에서 loopback(`127.0.0.1`, `::1`, `::ffff:127.0.0.1`) 외 `remoteAddress` 요청, 비-loopback `Origin` 헤더, 비-loopback `Host` 헤더(DNS rebinding)를 HTTP `403`으로 거부하고, 요청 바디 크기 상한(기본 1 MiB) 초과 시 HTTP `413`을 반환해야 한다.
- **RQ-7 (릴리즈·패키징 호환 및 문서/스킬 동기화)**: `@lithent/lithent-vite` ESM/CJS/UMD 빌드와 선언 파일(`.d.ts`/`.d.cts`) 파리티 및 `pnpm size` 게이트를 유지하고, `packages/lithentVite/README.md`와 `skills/lithent/` 문서를 업데이트해 `pnpm build:skills`를 통과해야 한다.

- **RQ-8 (승인 대기와 타임아웃)**: 페이지가 시작한 `requiresConfirm` 도구는 사용자가 거부하거나, 승인한 도구가 끝나거나, 탭·개발 서버가 닫힐 때까지 서버가 타임아웃 없이 기다리고 실제 결과로 응답해야 한다. 서버가 이미 실패로 답한 호출을 페이지가 나중에 시작하는 일이 없어야 한다. 승인 창이 열려 있어도 같은 탭의 다른 호출과 HMR은 계속 동작해야 한다. `lithent_call_tool` 에러는 도구가 시작되지 않았는지, 실행됐을 수 있는지를 메시지로 알려야 한다.

---

## 3. 비목표 (Non-Goals)

- DOM/레이아웃 프로브(`layoutAudit`, `scrollMap`, `inspectStyles`) 또는 브라우저 화면 녹화/롤링 DOM 버퍼 구현 (`@axtape/core` 담당).
- `lithent` / `lithent-concurrent` / `@lithent/router` 코어 런타임 수정.
- 프로덕션 환경용 원격 MCP 노출 또는 인증 게이트웨이 제공.
