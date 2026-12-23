# MANUAL_TEST_CHECKLIST — `vite-agent-mcp` (`@lithent/lithent-vite`)

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [구현 계획](./IMPLEMENT.md)

---

## M-1. Standalone Vite (`createLithent/basic`) 연결 확인
1. `vite.config.js`에 `lithentVitePlugin({ agentMcp: true })` 설정 후 `pnpm dev` 실행.
2. 브라우저로 앱 접속 후 DevTools Network에서 `/@lithent-agent-mcp/client` 모듈 로드 확인.
3. 로컬 터미널에서 `curl -s http://127.0.0.1:5173/__lithent_mcp` 호출 시 `clients >= 1` 확인.
4. MCP `tools/call`로 `lithent_list_clients`, `lithent_list_tools`, `lithent_get_state` 호출 시 활성 탭의 도구와 상태가 반환되는지 확인.

## M-2. Express SSR `middlewareMode: true` (`createLithent/agent-app`) 확인
1. `createLithent/agent-app/vite.config.js`에 `lithentVitePlugin({ agentMcp: true })` 설정 (`server.js` 무수정).
2. `pnpm dev` 실행 후 `http://localhost:3000` 접속.
3. `curl -s http://127.0.0.1:3000/__lithent_mcp`가 응답하고 `lithent_list_tools`가 `@lithent/router/agent` 도구(`router_navigate`)와 현재 라우트의 액션(`create_task` 등)을 반환하는지 확인.
4. `confirm: true` 도구 호출 시 앱의 ConfirmModal이 표시되고, 거부하면 `{ ok: false, error: { code: 'REJECTED' } }`, 승인하면 `{ ok: true, ... }`가 반환되는지 확인.

## M-3. `#182` (`@lithent/router/axtape`) 인과 트레이스 연동 확인
1. 앱에 `<LithentAxtape />` 또는 `connectLithentAxtape({ router, bridge })` 연결.
2. `lithent_call_tool`로 라우트 전환 또는 상태 변경 도구 실행.
3. 응답에 `traceSource: "axtape"` 및 `trace.router` (`before`, `after`, `navigated`, `blockerIntercepted`, `actionData`), `trace.agentStateDiff`, `trace.renews`가 포함되는지 확인.
4. `lithent_get_trace` 호출 시 최신 턴 트레이스와 스냅샷이 반환되는지 확인.

## M-4. 보안 및 `readOnly` 가드 확인
1. `lithentVitePlugin({ agentMcp: { readOnly: true } })` 설정 후 `lithent_call_tool` 호출 시 브라우저 액션이 실행되지 않고 `REJECTED` 에러를 반환하는지 확인.
2. 비신뢰 `Origin: https://evil.example` 헤더로 `POST /__lithent_mcp` 호출 시 HTTP `403` 반환 확인.

## M-5. 프로덕션 빌드 0 B & stdio 브릿지 확인
1. `pnpm build` 실행 후 `dist/` 산출물에서 `__lithent_mcp` / `lithent-agent-mcp` 문자열 검색 시 0건 확인.
2. `npx lithent-agent-mcp --url http://127.0.0.1:3000/__lithent_mcp`에 JSON-RPC `initialize` 및 `tools/list`를 stdin으로 전달 시 stdout에 정상 JSON-RPC 응답 출력 확인.

## M-6. 늦은 승인 확인 (RQ-8)
1. M-2 구성에서 `lithent-agent-mcp` CLI로 `confirm: true` 도구를 `timeoutMs: 1000`과 함께 호출한다.
2. 승인 창을 5분 넘게 그대로 두고, 그동안 CLI가 아무 응답도 출력하지 않는지 확인한다.
3. 승인하면 `{ ok: true, ... }`가 한 번 출력되고 액션도 한 번만 실행되는지 확인한다.
4. 승인 창이 떠 있을 때 탭을 닫으면 `CLIENT_DISCONNECTED`와 함께 `lithent_get_state`를 먼저 확인하라는 안내가 오는지 확인한다.

---

## 실행 기록

- **2026-12-23, M-1~M-5** (`f4055f9`, Chromium, Node 22): 모두 통과. `createLithent/basic`에는 `AgentBridge`가 없어 M-1은 임시 도구를 등록해 확인했다. 이때 승인 대기 중 `TIMEOUT` 응답 뒤에도 액션이 실행되는 문제를 찾아 RQ-8·DC-8을 추가했다.
- **2026-12-23, M-6 1~3** (Phase 5, Chromium, Node 22, 실제 CLI): 25초와 330초 뒤 승인 모두 통과. 같은 CLI로 330초 동안 응답하지 않는 서버를 호출하면 301초에 `fetch failed`로 끊겼다. 4번은 단위 테스트로만 확인했다.
