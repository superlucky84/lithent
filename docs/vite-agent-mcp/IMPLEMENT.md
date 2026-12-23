# IMPLEMENT — `vite-agent-mcp` (`@lithent/lithent-vite` Dev-Server MCP Bridge)

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

---

## Phase 0 — 설계 정본 확정 & 기존 계약 점검
Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, DC-1, DC-2, DC-3, DC-4, DC-5, DC-6, DC-7

- **Entry Criteria**:
  - `main`에 `#182`(`@lithent/router/axtape`) 병합 완료, `feat/vite-agent-mcp` 브랜치 준비.
- **Tasks**:
  - [x] `packages/lithentVite`, `packages/router/src/axtape.tsx`, `agent/src/types.ts`, `createLithent/agent-app/server.js`, `scripts/verify-release.mjs` 계약 확인.
  - [x] `docs/vite-agent-mcp/{REQUIREMENTS,DESIGN,IMPLEMENT,MANUAL_TEST_CHECKLIST}.md` 작성.
- **Files**:
  - added: `docs/vite-agent-mcp/DESIGN.md`
  - added: `docs/vite-agent-mcp/IMPLEMENT.md`
  - added: `docs/vite-agent-mcp/MANUAL_TEST_CHECKLIST.md`
  - added: `docs/vite-agent-mcp/REQUIREMENTS.md`
- **Exit Criteria**:
  - 요구사항(`RQ-1`..`RQ-7`)과 설계 결정(`DC-1`..`DC-7`)이 확정되고 구현 페이즈가 정의됨.

---

## Phase 1 — `@lithent/lithent-vite` Dev-Server MCP 브릿지 코어 구현
Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, DC-1, DC-2, DC-3, DC-4, DC-5, DC-6

- **Entry Criteria**: Phase 0 완료.
- **Tasks**:
  - [x] `packages/lithentVite/src/agentMcp.ts` 구현:
    - `createAgentMcpHub`: 멀티탭 `ClientRegistry`, `hello`/`event`/`result`/`bye` 및 소켓 `close` 처리, RPC 상관관계/타임아웃, MCP JSON-RPC 2.0 디스패처(`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call` 5개 도구), loopback/`Origin`/`Host`/body 상한/선행 Express `req.body`/서버 `readOnly` 가드.
    - 가상 브라우저 클라이언트 모듈 코드 생성기(`virtual:lithent-agent-mcp/client`): `sessionStorage` 기반 `tabId`, `import.meta.hot` 리스너 및 HMR dispose 정리, `window.__LITHENT_AXTAPE__` 우선 연동 + `window.__lithentAgentBridge` / `bridgeGlobal` / `window.__LITHENT_AGENT_MCP__.registerBridge()` 동적·지연 탐색, `bridge.subscribe()` 이벤트 푸시, `callSemanticAction` / `bridge.callTool` 실행 및 `agentStateDiff` 폴백 트레이스, 순환 참조/`BigInt` 안전 직렬화.
    - `lithentAgentMcpPlugin(options?)`: `apply: 'serve'`, `resolveId`, `load`, `transformIndexHtml`, `configureServer` (`server.ws` + `server.middlewares` + `server.close` 정리).
  - [x] `packages/lithentVite/src/plugin.ts`에 `agentMcp?: boolean | LithentAgentMcpOptions` 옵트인 통합.
- **Files**:
  - added: `packages/lithentVite/src/agentMcp.ts`
  - modified: `packages/lithentVite/src/plugin.ts`
- **Exit Criteria**:
  - `lithentVitePlugin({ agentMcp: true })`와 `lithentAgentMcpPlugin()` 모두 dev 서버에서 `/__lithent_mcp`와 가상 클라이언트를 정상 등록하고, `vite build`에는 미적용.

---

## Phase 2 — stdio MCP 브릿지 핸들러, CLI 및 패키지 내보내기
Refs: RQ-2, RQ-7, DC-7

- **Entry Criteria**: Phase 1 완료.
- **Tasks**:
  - [x] `packages/lithentVite/src/mcpStdio.ts` 구현: `createAgentMcpStdioHandler` (줄 단위 JSON-RPC stdin/stdout 파싱, `/__lithent_mcp` HTTP 포워딩, malformed JSON 복구, notification 처리, stdin 종료 시 진행 중 요청 abort).
  - [x] `packages/lithentVite/bin/lithent-agent-mcp.mjs` CLI 엔트리 추가 (`--url`, `--port`, `--host`, `--path`, `--help`).
  - [x] `packages/lithentVite/src/index.ts`에 `lithentAgentMcpPlugin`, `createAgentMcpHub`, `createAgentMcpStdioHandler` 및 관련 상수/타입 export.
  - [x] `packages/lithentVite/package.json`에 `bin` 및 `files: ["dist", "src", "bin"]` 등록.
- **Files**:
  - added: `packages/lithentVite/bin/lithent-agent-mcp.mjs`
  - added: `packages/lithentVite/src/mcpStdio.ts`
  - modified: `packages/lithentVite/package.json`
  - modified: `packages/lithentVite/src/index.ts`
- **Exit Criteria**:
  - `pnpm_config_runtime_on_fail=ignore pnpm build:lithentVite`가 `es`/`umd`/`cjs`/`.d.ts`/`.d.cts` 및 `tsc`/`eslint` 체크를 경고/오류 없이 통과.

---

## Phase 3 — 단위·보안·멀티탭·실제 Vite 통합 테스트
Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, DC-1, DC-2, DC-3, DC-4, DC-5, DC-6, DC-7

- **Entry Criteria**: Phase 2 완료.
- **Tasks**:
  - [x] `packages/lithentVite/src/tests/agent-mcp.test.ts` 작성 (`@lithent/lithent-vite` 총 24/24 PASS — `plugin-transform` 7 + `agent-mcp` 17):
    - MCP 프로토콜(`initialize`, `notifications/initialized`, `ping`, `tools/list`, `tools/call`, batch, 잘못된 JSON/메서드/미등록 도구).
    - 보안 하드닝: 비-loopback `remoteAddress` `403`, 비신뢰/빈 문자열/중복 충돌 `Origin`/`Host`(userinfo/path smuggling 포함) `403`, body 상한 초과 `413`, 중단된 요청 스트림 `400`, `GET Accept: text/event-stream` `405`, `readOnly: true` 시 브라우저 RPC 미호출 + `REJECTED`.
    - 멀티탭/HMR 수명주기: 다중 탭 `clientId` 라우팅, 메모이제이션된 `HELLO` 변경 감지, `pageshow` bfcache 재등록, 동일 `tabId` 재연결 시 교체 및 구 RPC `CLIENT_RECONNECTED`, 소켓 close / `bye` 시 대기 RPC 즉시 `CLIENT_DISCONNECTED`, `TIMEOUT`, `BRIDGE_DISPOSED`.
    - 생성된 브라우저 클라이언트 실행 검증: `window.__lithentAgentBridge` 폴백 + `confirm` 정책(`REJECTED`/승인) + `agentStateDiff` + `bridge.subscribe` 이벤트 전파; `#182` `window.__LITHENT_AXTAPE__` 연동 시 `callSemanticAction` 결과 + `LithentTurnTrace` 및 `lithent_get_trace` 반환(`<LithentAxtape readOnly />` 보존 및 `bridge` 없는 axtape 폴백 포함); `registerBridge()` + 조상 스택 기반 공유 DAG 참조 보존·순환 참조·`BigInt`·`Invalid Date`·예외 getter 안전 직렬화.
    - 실제 Vite 8 통합 테스트: Standalone Vite + stdio 브릿지(실제 Node `PassThrough` `end`→`close` 및 403/413/500 `id` 보존 포함), Express 스타일 `middlewareMode: true` (`server.httpServer === null`) + 선행 `req.body` 호환, 프로덕션 `vite build` 0 B 검증, CLI 플래그 검증.
- **Files**:
  - added: `packages/lithentVite/src/tests/agent-mcp.test.ts`
- **Exit Criteria**:
  - `pnpm_config_runtime_on_fail=ignore pnpm test:lithentVite` 및 `pnpm_config_runtime_on_fail=ignore pnpm test:toolchain` 100% PASS.

---

## Phase 4 — 문서/스킬 동기화, 리뷰 반영 및 최종 게이트 검증
Refs: RQ-7, DC-2, DC-7

- **Entry Criteria**: Phase 3 완료.
- **Tasks**:
  - [x] `packages/lithentVite/README.md`에 `agentMcp` / `lithentAgentMcpPlugin`, standalone + Express `middlewareMode` 설정, Streamable HTTP / stdio MCP 설정 문서화.
  - [x] `skills/lithent/reference/axtape.md`에 `@lithent/lithent-vite` `agentMcp` 브릿지 연동 가이드 추가.
  - [x] `doc-driven-reviewer-v1` 리뷰 지적 사항 반영 완료 (Critical 4건: `mcpStdio` `end`→`close` 레이스, `safeClone`/`safeJsonStringify` 공유 DAG 참조 보존, `<LithentAxtape readOnly />` 보존, `bridge` 없는 `#182` axtape 폴백; Warning 7건 및 Suggestion 5건 반영).
  - [x] 최종 검증 실행:
    - `./node_modules/.bin/eslint packages/lithentVite/src/` (0 errors, 0 warnings)
    - `pnpm_config_runtime_on_fail=ignore pnpm build:lithentVite` (PASS, 6 ESM/CJS declaration pairs)
    - `pnpm_config_runtime_on_fail=ignore pnpm build:skills` (PASS)
    - `pnpm_config_runtime_on_fail=ignore pnpm test:toolchain` (PASS — `@lithent/lithent-vite` 24/24 포함 전체 툴체인 통과)
    - `pnpm_config_runtime_on_fail=ignore pnpm size` (PASS — `lithent` 4859/4900B, `lithent-concurrent` 6997/9000B, `lithent/agent` 2473/2500B, `@lithent/router` 9492/9500B, `@lithent/router/agent` 3483/3500B 변동 0 B)
    - `validatePackedPackage` (`pnpm pack` + unpack 검증 PASS — `@lithent/lithent-vite@0.5.0`)
    - ESM/CJS export 파리티 및 CLI 검증 (PASS)
- **Files**:
  - modified: `packages/lithentVite/README.md`
  - modified: `skills/lithent/reference/axtape.md`
- **Exit Criteria**: 모든 빌드/테스트/린트/사이즈/스킬/패키징 게이트 및 코드 리뷰 통과.

---

## Phase 5 — 승인 대기를 타임아웃에서 제외 (`@lithent/lithent-vite` 0.6.0)
Refs: RQ-8, DC-8

- **Entry Criteria**: Phase 4 완료, PR [#206](https://github.com/superlucky84/lithent/pull/206) 병합 (`5cd95ef`).
- **Tasks**:
  - [x] 브라우저 클라이언트가 도구를 시작하기 전에 서버의 허가를 받고(`start` / `start-reply`), 서버는 `requiresConfirm` 도구를 허가할 때 그 RPC의 타이머를 끈다.
  - [x] RPC 리스너가 Promise를 돌려주지 않게 해, 승인 창이 다른 호출과 HMR을 막지 않게 한다.
  - [x] 결과를 기다리는 HTTP 응답에 15초마다 줄바꿈을 보내 Node `fetch`의 5분 제한을 피한다(`no-transform`으로 압축 미들웨어의 버퍼링 방지).
  - [x] `lithent_call_tool` 에러에 도구가 시작되지 않았는지, 실행됐을 수 있는지를 적는다.
  - [x] Vite 종료·재시작 전에 대기 중인 호출에 답하고, 서버마다 허브를 따로 둔다.
  - [x] stdio CLI: 응답 없이 끊긴 `lithent_call_tool`에 같은 안내를 붙이고, stdin이 닫힌 뒤에는 130초까지만 기다린다.
  - [x] `doc-driven-reviewer-v1` 리뷰(2026-12-23, Critical 1, Warning 4, Suggestion 5) 반영. 복제한 탭의 `tabId` 충돌은 고치지 않고 DC-8의 한계로 적었다.
  - [x] `MANUAL_TEST_CHECKLIST.md` M-2의 없는 도구 이름(`router_back`) 수정, M-6 추가.
  - [x] 버전 `0.6.0`(`package.json`, MCP `serverInfo`)과 CHANGELOG. 템플릿의 `^0.5.0` 범위는 발행 뒤 올린다(라우터 DC-17).
- **Files**:
  - modified: `CHANGELOG.md`
  - modified: `docs/vite-agent-mcp/DESIGN.md`
  - modified: `docs/vite-agent-mcp/IMPLEMENT.md`
  - modified: `docs/vite-agent-mcp/MANUAL_TEST_CHECKLIST.md`
  - modified: `docs/vite-agent-mcp/REQUIREMENTS.md`
  - modified: `packages/lithentVite/README.md`
  - modified: `packages/lithentVite/package.json`
  - modified: `packages/lithentVite/src/agentMcp.ts`
  - modified: `packages/lithentVite/src/mcpStdio.ts`
  - modified: `packages/lithentVite/src/tests/agent-mcp.test.ts`
  - modified: `skills/lithent/reference/axtape.md`
- **Exit Criteria**: `test:toolchain`, `size`, 린트, 빌드 통과와 실제 브라우저에서 5분을 넘긴 승인 확인 (M-6).

---

## Current Handoff
- **Status**: Phase 0–4는 PR #206(`5cd95ef`), Phase 5는 PR [#207](https://github.com/superlucky84/lithent/pull/207)(`7bda011`)로 `main`에 병합, `#179` 종료. 2026-12-23 `@lithent/lithent-vite@0.6.0` 발행([RELEASING](../../RELEASING.md)), 템플릿 의존성 `^0.6.0` 상향.
- **Next Action**: 없음. 남는 한계는 DC-8에 있다.
