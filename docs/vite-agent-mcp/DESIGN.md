# DESIGN — `vite-agent-mcp` (`@lithent/lithent-vite` Dev-Server MCP Bridge)

[요구사항](./REQUIREMENTS.md) · [구현 계획](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

---

## 1. 아키텍처 개요

```text
Local AI Agent (Claude Code / Codex / Cursor / Antigravity)
   │  (A) Streamable HTTP: POST http://127.0.0.1:<port>/__lithent_mcp
   │  (B) stdio CLI: npx lithent-agent-mcp --url http://127.0.0.1:<port>/__lithent_mcp
   ▼
┌────────────────────────────────────────────────────────────────────┐
│  @lithent/lithent-vite (apply: 'serve' — dev-only, 0 B in prod)    │
│  ┌──────────────────────────────────────────────────────────────┐  │
│  │ server.middlewares: /__lithent_mcp (JSON-RPC 2.0 MCP Server) │  │
│  │  • Loopback remoteAddress + Origin + Host + 1 MiB body guard │  │
│  │  • Server-side readOnly enforcement                          │  │
│  │  • Multi-tab ClientRegistry + RPC correlation + timeout      │  │
│  └──────────────────────────┬───────────────────────────────────┘  │
│                             │ server.ws (Vite HMR WebSocket)       │
│                             │ works in standalone & middlewareMode │
└─────────────────────────────┼──────────────────────────────────────┘
                              ▼
┌────────────────────────────────────────────────────────────────────┐
│  Browser Tab (virtual module injected via transformIndexHtml)      │
│  • import.meta.hot.on('lithent:agent-mcp:rpc', ...)                │
│  • hot.send('lithent:agent-mcp:hello|event|start|result|bye')      │
│  • Dynamic bridge discovery (supports async router.ready() init):  │
│      1. window.__LITHENT_AXTAPE__ (#182: bridge + callSemanticAction│
│         + getLatestTrace + adapter.captureTurnTrace)               │
│      2. window.__lithentAgentBridge (or configured bridgeGlobal)   │
│      3. window.__LITHENT_AGENT_MCP__.registerBridge(bridge)        │
└────────────────────────────────────────────────────────────────────┘
```

---

## 2. 설계 결정 (`DC-*`)

### DC-1 (Standalone Vite & Express `middlewareMode: true` 단일 전송 계층)
- **배경**: `createLithent/agent-app/server.js`와 `createLithent/express/server.js`는 `createServer({ server: { middlewareMode: true }, appType: 'custom' })`로 Vite를 생성해 `app.use(vite.middlewares)`와 `vite.transformIndexHtml(req.originalUrl, html)`만 호출한다. 이 모드에서 `server.httpServer`는 `null`이다.
- **결정**:
  - `server.httpServer.on('upgrade', ...)` 같은 자체 WebSocket 업그레이드를 사용하지 않는다.
  - 대신 Vite가 두 모드 모두에서 제공하는 `server.ws` (`NormalizedHotChannel` / `WebSocketServer`) + 브라우저 `import.meta.hot` 커스텀 이벤트를 RPC 전송 계층으로 사용한다.
  - HTTP MCP 엔드포인트는 `server.middlewares.use(endpointPath, ...)`에 등록해 standalone Vite 서버와 Express `app.use(vite.middlewares)` 양쪽에서 `server.js` 수정 없이 동일하게 서빙한다.
  - 브라우저 개발 클라이언트는 `transformIndexHtml` 훅이 `<script type="module" src="/@lithent-agent-mcp/client"></script>` 태그를 주입하고, `resolveId`/`load` 훅이 가상 모듈(`\0virtual:lithent-agent-mcp/client`)을 반환한다.

### DC-2 (엄격한 개발 전용 `apply: 'serve'` 및 0 B 프로덕션 보장)
- **결정**:
  - `lithentAgentMcpPlugin(options?)`는 `apply: 'serve'`를 선언한다.
  - `lithentVitePlugin({ agentMcp })`에서 `agentMcp`가 `true` 또는 옵션 객체일 때만 `lithentAgentMcpPlugin(...)`을 플러그인 배열에 추가한다. 기본값은 `false`(opt-in)이다.
  - `vite build` 실행 시 `apply: 'serve'` 플러그인은 Vite 파이프라인에서 제외되므로 가상 모듈 코드·미들웨어·브릿지 코드가 프로덕션 번들에 0 B 포함된다.
  - `lithent` 및 `lithent-concurrent` 코어 패키지는 일절 수정하지 않는다.

### DC-3 (`#182` 인과 트레이스 우선 연동 + `AgentBridge` 독립 폴백)
- **결정**: 브라우저 개발 클라이언트는 매 RPC 및 주기적/지연 어태치먼트 시점에 아래 우선순위로 브릿지와 `#182` 핸들을 동적 탐색한다 (`agent-app`처럼 `router.ready().then(() => initRouterAgent(router))`가 비동기로 실행되는 경우에도 자동 연결):
  1. `window.__LITHENT_AXTAPE__` (`active === true`):
     - `bridge`는 `axtape.bridge ?? fallbackBridge`.
     - `callTool` 실행 시 `axtape.callSemanticAction(name, args, { timeoutMs, readOnly })`를 호출하여 `{ result, trace }` (`traceSource: 'axtape'`)를 반환한다.
     - `getTrace` 요청 시 `axtape.getLatestTrace()`와 `axtape.adapter.captureTurnTrace()`를 반환한다.
  2. 명시적 등록 브릿지(`window.__LITHENT_AGENT_MCP__.registerBridge(bridge)`) 또는 전역 변수(`window[bridgeGlobal]`, 기본 `'__lithentAgentBridge'`).
     - `callTool` 실행 시 `readOnly`를 먼저 검사한 뒤 `bridge.callTool(name, args)`를 직접 호출하여 `confirm` 정책과 파라미터 검증을 그대로 거친다.
     - 실행 전/후 `bridge.getState()`의 키 단위 diff(`added`, `removed`, `changed`)와 `durationMs`를 계산해 경량 폴백 `trace` (`traceSource: 'bridge'`)를 반환한다.
- **라이브 구독 (`bridge.subscribe`)**: 브릿지가 탐색되면 `bridge.subscribe(event)`를 등록해 `tools-changed`/`state-changed` 발생 시 `lithent:agent-mcp:event` 메시지로 메타데이터(도구 개수, 변경된 상태 키, 타임스탬프)를 서버의 탭별 유한 링 버퍼(최대 20건)에 동기화한다. 브릿지 교체 또는 HMR dispose 시 기존 구독을 해제한다.

### DC-4 (MCP 프로토콜 및 도구 스키마 — `lithent/agent` 집중)
- **프로토콜**: JSON-RPC 2.0 기반 MCP (`protocolVersion: '2025-03-26'`, 요청 버전 협상 지원). 지원 메서드:
  - `initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`
- **HTTP 전송 (`/__lithent_mcp`)**:
  - `POST`: JSON-RPC 요청은 `200 application/json` 응답, `id`가 없는 notification은 `202` 빈 응답, JSON 파싱 오류는 `-32700` Parse Error 반환.
  - `GET`: `Accept`에 `text/event-stream`이 포함되면 `405 Method Not Allowed`(무상태 Streamable HTTP 규약), 일반 `GET`이면 `{ ok: true, name, version, path, readOnly, clients }` 상태 JSON 반환.
  - 그 외 HTTP 메서드는 `405`.
- **5개 MCP 도구 (DOM 프로브 제외)**:
  1. `lithent_list_clients` (`{}`)
  2. `lithent_list_tools` (`{ clientId?: string }`)
  3. `lithent_get_state` (`{ clientId?: string; includeEvents?: boolean }`)
  4. `lithent_call_tool` (`{ name: string; args?: Record<string, unknown>; clientId?: string; timeoutMs?: number }`)
  5. `lithent_get_trace` (`{ clientId?: string }`)
- **앱 구조 도구** (2026-12-25, [`docs/ax-dx` DC-5](../ax-dx/DESIGN.md)): `lithent_get_routes` (`{ target?: string }`). 브라우저 탭이 아니라 디스크의 파일을 읽으므로 탭이 없어도 답한다. 앱에 이 기능이 있는 `@lithent/router`가 있을 때만 `tools/list`에 나온다. 오류 코드는 `ROUTES_ERROR`다.
- **결과 직렬화**: 모든 도구 응답은 `content: [{ type: 'text', text: JSON.stringify(payload, null, 2) }]`와 함께 MCP `structuredContent: payload`를 포함하며, 도구 실행이 실패/거부되면 `isError: true`를 설정한다. 직렬화 시 순환 참조나 `BigInt`/`Error`가 있어도 안전하게 JSON 변환한다.

### DC-5 (보안 경계: Loopback-Only + Origin/Host 검증 + `readOnly` + Body 상한)
- **Loopback 검증**: `req.socket?.remoteAddress`만 검사한다 (`X-Forwarded-For`나 Express `trust proxy`는 무시). 허용 주소는 `127.0.0.1`, `::1`, `::ffff:127.0.0.1`뿐이며, `allowNonLocalhost: true`가 명시되지 않은 한 그 외 주소는 HTTP `403`으로 차단한다.
- **`Origin` 검증**: `Origin` 헤더가 존재하면 URL 파싱 후 hostname이 `localhost`, `127.0.0.1`, `[::1]`/`::1`인 경우만 허용하고 그 외(브라우저 cross-origin CSRF)는 HTTP `403`으로 차단한다. (`Origin` 헤더가 없는 로컬 CLI/stdio 요청은 loopback TCP 검증으로 보호.)
- **`Host` 검증 (DNS rebinding 차단)**: `Host` 헤더가 존재하면 hostname이 `localhost`, `127.0.0.1`, `[::1]`/`::1`인 경우만 허용하고 그 외는 HTTP `403`으로 차단한다.
- **요청 크기 제한**: `maxBodyBytes`(기본 `1_048_576` = 1 MiB) 초과 시 스트림 읽기를 중단하고 HTTP `413` 반환.
- **`readOnly` 강제**: `options.readOnly === true`이면 `lithent_call_tool` 호출 시 브라우저로 RPC를 전송하지 않고 즉시 `{ ok: false, readOnly: true, result: { ok: false, error: { code: 'REJECTED', message: '...' } }, trace: null }` (`isError: true`) 반환.

### DC-6 (멀티탭 식별·HMR 재연결·대기 RPC 정리)
- 브라우저 탭은 `sessionStorage.getItem('__lithent_agent_mcp_tab_id__')`로 탭 고유 `tabId`를 유지한다.
- 서버는 `tabId`를 `clientId`로 사용하여 동일 탭의 HMR 재연결이나 페이지 리로드 시 기존 레코드의 `wsClient`를 교체한다. 이전 소켓에 묶여 있던 미완료 RPC는 즉시 `CLIENT_RECONNECTED` 에러로 정리하여 타임아웃 대기를 방지한다.
- 소켓 `close` 이벤트 및 브라우저 `pagehide`/`import.meta.hot.dispose` 시 전송하는 `lithent:agent-mcp:bye`를 수신하면 해당 소켓이 현재 활성 소켓과 일치할 때만 레코드를 제거하고 대기 중인 RPC를 `CLIENT_DISCONNECTED`로 즉시 reject한다. 타이머를 끈 승인 대기 호출도 이 규칙으로 정리된다.
- `clientId`가 생략되면 가장 최근에 활동(`lastSeenAt`)한 브릿지 보유 탭을 우선 선택하고, 브릿지 보유 탭이 없으면 가장 최근 연결 탭을 선택한다. 연결된 탭이 없으면 명확한 `NO_CLIENT` 에러를 반환한다.

### DC-7 (얇은 stdio MCP 브릿지 & 무-Node-내장 코어 빌드 호환)
- `packages/lithentVite/vite.config.ts`는 `src/index.ts`를 `es`, `umd`, `cjs` 3개 포맷으로 단일 엔트리 빌드한다 (`scripts/verify-release.mjs`가 ESM/CJS export 키 파리티와 타입 선언을 검증).
- 따라서 `src/agentMcp.ts`와 `src/mcpStdio.ts`는 런타임 `node:*` import를 사용하지 않고(타입만 `import type` 사용, UUID는 `globalThis.crypto?.randomUUID?.()` + fallback, stdio 라인 파싱은 순수 버퍼링, HTTP 전송은 표준 `fetch` 주입 가능), 모든 포맷과 `.d.ts`/`.d.cts`가 경고 없이 빌드되도록 한다.
- 앱의 `@lithent/router`를 찾는 코드는 `src/appRoutes.ts`에 따로 둔다. 이 파일은 `plugin.ts`처럼 `node:*`를 쓴다. Vite는 도구를 처음 물을 때 `import()`로 불러온다. 맨 위에서 가져오면 이 패키지를 `require()`할 때 ES 모듈인 Vite까지 불러온다.
- 별도 실행 가능한 CLI `packages/lithentVite/bin/lithent-agent-mcp.mjs`는 `../dist/index.mjs`에서 `createAgentMcpStdioHandler`를 가져와 `process.stdin`/`process.stdout`과 `--url`/`--port`/`--path` 인자를 연결한다 (`package.json`의 `bin` 및 `files`에 등록).

### DC-8 (승인 대기는 타임아웃에서 제외)
- **배경** (2026-12-23, 실제 Chromium 확인): 승인 창이 떠 있는 동안에도 RPC 타이머(기본 15초 + 여유 2초)가 돌아 에이전트는 `TIMEOUT`을 받았고, 그 뒤 사용자가 승인하면 액션이 실행됐다. 에이전트가 실패로 알고 다시 호출하면 같은 작업이 두 번 실행될 수 있다.
- **결정 1 (시작 허가)**: 브라우저 클라이언트는 도구를 시작하기 전에 `lithent:agent-mcp:start`(`requestId`, `awaitsApproval`)를 보내고, 서버의 `lithent:agent-mcp:start-reply`가 `ok: true`일 때만 시작한다. 서버는 같은 소켓의 대기 중인 `call_tool` RPC에만 허가한다. 페이지가 멈춰 있다가(네이티브 `confirm()`, 디버거, 긴 작업) 늦게 받은 호출은 이미 `TIMEOUT`으로 끝났으므로 시작되지 않는다. 답을 받기 전에 연결이 끊기면 재연결 때 시작하지 않은 것으로 정리한다.
- **결정 2 (타이머)**: `requiresConfirm` 도구를 허가하면 서버는 그 타이머를 끈다. 이 호출은 브라우저의 결과, 탭 종료·재연결, 서버 종료·재시작 중 하나로 끝난다. 그 밖의 도구는 기존 타임아웃을 유지한다.
- **결정 3 (메시지 순서)**: Vite 클라이언트는 메시지를 하나씩 처리하고 리스너가 돌려준 Promise를 기다린다. RPC 리스너는 Promise를 돌려주지 않는다. 돌려주면 승인 창 하나가 같은 탭의 다른 호출과 HMR을 모두 막는다.
- **HTTP 연결 유지**: Node `fetch`(stdio CLI와 대부분의 MCP 클라이언트)는 응답이 5분 동안 조용하면 끊는다. 서버는 결과를 기다리는 `POST` 응답에 15초마다 줄바꿈을 보낸다. JSON 파서는 앞쪽 공백을 무시하므로 본문은 그대로 유효한 JSON이다. 압축 미들웨어가 이 바이트를 모아 두지 않도록 `Cache-Control`에 `no-transform`을 넣는다.
- **에러 메시지**: 허가 전에 끝난 호출은 "시작되지 않았다", 허가 뒤에 끝난 호출은 "실행됐거나 나중에 실행될 수 있으니 `lithent_get_state`를 먼저 확인하라"고 적는다. 에러 코드가 아니라 허가 여부로 나눈다.
- **서버 종료·재시작**: Vite는 닫을 때 열린 연결을 바로 끊는다. 플러그인은 `server.close()`와 `server.restart()`를 감싸 대기 중인 호출에 먼저 답하고, 전송이 끝나기를 최대 1초 기다린다. 재시작은 새 서버를 먼저 만들므로 허브는 플러그인이 아니라 서버마다 하나씩 둔다. 답을 받지 못하고 연결이 끊기면 stdio CLI가 같은 안내를 붙인다(연결 자체가 거부된 경우는 제외).
- **stdio CLI 수명**: stdin이 닫히면 진행 중인 호출을 130초까지만 기다린다. 최대 호출 타임아웃(120초)보다 길어서 `echo ... | lithent-agent-mcp`의 응답은 잘리지 않는다.
- **남는 한계**:
  - MCP 클라이언트가 자체 타임아웃으로 먼저 포기하면 서버는 승인 창을 취소할 수 없다. README에 클라이언트 타임아웃을 늘리도록 안내한다.
  - `AgentBridge`는 승인 시점을 알려주지 않으므로 승인 뒤의 실행 시간에도 제한이 없다. `lithent/agent`에 취소 API를 추가하는 안은 크기 여유(2473/2500 B)와 코어 무변경 원칙 때문에 택하지 않았다.
  - 탭을 복제하거나 `window.open`으로 열면 `sessionStorage`가 복사돼 두 탭의 `tabId`가 같다. 나중에 연결한 탭이 앞 탭의 대기 중인 호출을 `CLIENT_RECONNECTED`로 끝내고, 앞 탭의 승인 창은 그대로 남는다. 에러에는 실행됐을 수 있다는 안내가 붙는다.

---

## 3. 공개 API 표면

```ts
export interface LithentAgentMcpOptions {
  /** MCP Streamable HTTP endpoint path (default: '/__lithent_mcp') */
  path?: string;
  /** Reject all `lithent_call_tool` mutations at the bridge layer (default: false) */
  readOnly?: boolean;
  /** Default timeout in ms for browser RPC calls (default: 15000); none for `requiresConfirm` tools once started (DC-8) */
  callTimeoutMs?: number;
  /** Window global fallback property name for AgentBridge (default: '__lithentAgentBridge') */
  bridgeGlobal?: string;
  /** Allow non-loopback HTTP access (default: false — loopback only) */
  allowNonLocalhost?: boolean;
  /** Max JSON-RPC HTTP body bytes (default: 1048576) */
  maxBodyBytes?: number;
}

// 1) Opt-in option on existing plugin
lithentVitePlugin({ agentMcp: true | LithentAgentMcpOptions })

// 2) Standalone dev-only companion plugin
lithentAgentMcpPlugin(options?: LithentAgentMcpOptions): Plugin

// 3) Programmatic hub & stdio bridge helpers (also used by CLI & tests)
createAgentMcpHub(options?: LithentAgentMcpOptions): AgentMcpHub
createAgentMcpStdioHandler(options?: AgentMcpStdioOptions): AgentMcpStdioController
```
