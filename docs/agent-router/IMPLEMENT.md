# IMPLEMENT — `agent-router` (`@lithent/router/agent` & `agent-app` 템플릿)

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 이슈: [#176](https://github.com/superlucky84/lithent/issues/176)
- 브랜치: `feat/agent-router`
- 상태: **Phase 0~7 전체 구현 및 자동 검증 완료 — 리뷰·커밋 대기**

---

## Phase 0 — 설계 확정 및 베이스라인 환경 검증: done

Refs: RQ-1, RQ-8, DC-1, DC-2, DC-3, DC-4, DC-5, DC-6

### 진입 기준 (Entry Criteria)
- `feat/agent-router` 브랜치가 `main` (`4c20432`)에서 생성되어 있다.
- [DESIGN.md](./DESIGN.md)의 `DC-1`~`DC-6`가 사용자 결정으로 모두 확정된다.

### 구현 체크리스트
- [x] `DC-1`~`DC-6` 결정 및 근거를 `REQUIREMENTS.md`, `DESIGN.md`, `IMPLEMENT.md`, `MANUAL_TEST_CHECKLIST.md`에 반영한다.
- [x] 로컬 환경에서 Node `24.22.1` / `pnpm install --frozen-lockfile` 의존성을 준비한다.
- [x] 변경 전 기준선 빌드 및 테스트 결과를 기록한다 (`lithent` 4859/4900B, `lithent-concurrent` 6997/9000B, `lithent/agent` 2387/2500B, `ROUTER_TYPICAL` 9489/9500B; `@lithent/router` base·concurrent 32 files / 332 tests PASS).

### 베이스라인 테스트
- `pnpm build:sequence` (PASS)
- `pnpm --filter lithent-agent test` (PASS)
- `pnpm test:router` (PASS, 32 files / 332 tests × 2 cores)
- `pnpm size` (PASS)

### 종료 기준 (Exit Criteria)
- 미결 `TBD` 항목이 0개이고 기준선 빌드·테스트·사이즈 게이트가 모두 통과한다.

Files:
- `docs/agent-router/REQUIREMENTS.md` (added)
- `docs/agent-router/DESIGN.md` (added)
- `docs/agent-router/IMPLEMENT.md` (added)
- `docs/agent-router/MANUAL_TEST_CHECKLIST.md` (added)

---

## Phase 1 — `lithent/agent` 명령형 등록 헬퍼 (`DC-1` 확정 시): done

Refs: RQ-1, RQ-6, RQ-8, DC-1

### 진입 기준 (Entry Criteria)
- Phase 0 완료 및 `DC-1`에서 `lithent/agent` 명령형 헬퍼(후보 A) 확정.

### 구현 체크리스트
- [x] `agent/src/`에 `registerAgentTool`, `registerAgentState` 구현 및 `agent/src/index.ts` export 추가.
- [x] `AgentBridge` 공개 메서드 목록이 변경되지 않음을 검증한다(`live/src/tests/bridge-compat.test.ts` 유지).
- [x] `agent/src/tests/imperative.test.ts`에 명령형 등록·해제·충돌(`onConflict`)·`scopeId`·`confirm`·WebMCP·비정상 브릿지 경고 단위 테스트 추가.
- [x] `lithent/agent` 빌드 및 brotli 크기 확인 (`2461 / 2500 B`, 39 B 여유).

### 베이스라인 테스트
- `pnpm build:agent` (PASS)
- `pnpm --filter lithent-agent test && LITHENT_CORE=concurrent pnpm --filter lithent-agent test` (PASS)
- `pnpm --filter lithent-live test` (PASS, 8 files / 136 tests)
- `pnpm size` (PASS, `lithent/agent` 2461/2500B, `lithent` 4859/4900B, `ROUTER_TYPICAL` 9489/9500B)

### 종료 기준 (Exit Criteria)
- base/concurrent 양쪽에서 `lithent-agent`·`lithent-live` 테스트 통과 및 `lithent/agent` ≤ 2,500B 유지.

Files:
- `agent/src/types.ts` (modified)
- `agent/src/hooks.tsx` (modified)
- `agent/src/index.ts` (modified)
- `agent/src/tests/imperative.test.ts` (added)
- `docs/agent-router/DESIGN.md` (modified)
- `docs/agent-router/IMPLEMENT.md` (modified)

---

## Phase 2 — `@lithent/router/agent` 코어 어댑터 및 상태 스냅샷: done

Refs: RQ-1, RQ-2, RQ-5, RQ-6, DC-1, DC-2, DC-4, M-1, M-2, M-6

### 진입 기준 (Entry Criteria)
- Phase 1 완료.

### 구현 체크리스트
- [x] `packages/router/src/agent.tsx` 생성: `connectRouterAgent`, `RouterAgent`, `defineRouteAgent` 구현.
- [x] `packages/router/vite.config.ts`와 `packages/router/package.json`에 `./agent` 서브패스 엔트리 및 exports 추가.
- [x] 안전 스냅샷 직렬화기 구현(깊이/항목/문자열 제한, 순환 참조·getter 미실행).
- [x] 라우트 상태 발행(`location`, `params`, `matches`, `search`, `navigation`, 정제된 `errors`, `availableRoutes`) 및 `router.subscribe` 반응형 갱신 구현.
- [x] `loaderData` / `actionData` 기본 비노출 + `exposeLoaderData` / `exposeActionData`(`boolean | string[] | fn`) opt-in 필터 구현.
- [x] `isolated` 라우터, `scopeId` 네임스페이스, 컴포넌트 unmount 및 `router.dispose()` 시 완전 정리 구현.
- [x] 단위 테스트(`packages/router/src/tests/agent.test.tsx`) 작성.

### 베이스라인 테스트
- `pnpm build:router` (PASS)
- `pnpm test:router` (agent.test.tsx base & concurrent 5/5 PASS)
- `pnpm --filter @lithent/router typecheck` (PASS)
- `pnpm size` (PASS, `ROUTER_TYPICAL` raw 25359B 0B 변동)

### 종료 기준 (Exit Criteria)
- 상태 스냅샷 발행·재검증 갱신·기본 비노출·opt-in·정리 테스트가 base/concurrent 모두 통과하고 `ROUTER_TYPICAL` 0B 변동.

Files:
- `packages/router/package.json` (modified)
- `packages/router/vite.config.ts` (modified)
- `packages/router/src/agent.tsx` (added)
- `packages/router/src/tests/agent.test.tsx` (added)
- `docs/agent-router/IMPLEMENT.md` (modified)

---

## Phase 3 — 시맨틱 `navigate` 및 opt-in 라우트 `action` 도구 + Confirm/WebMCP 연동: done

Refs: RQ-3, RQ-4, RQ-5, RQ-6, DC-3, DC-4, DC-5, M-1, M-3, M-4, M-5

### 진입 기준 (Entry Criteria)
- Phase 2 완료.

### 구현 체크리스트
- [x] `router_navigate` 도구 등록 구현(`to`, `replace`, 외부 URL 차단, `allowRoutes` 화이트리스트, `router.routes` 패턴 인트로스펙션 및 `Register['routes']` 타입 지원).
- [x] 활성 매칭 라우트의 `handle.agent.actions` 동적 등록/해제(`lazy` 로드 완료 반영) 및 어댑터 전역 `options.actions` 등록 구현.
- [x] `@lithent/router`의 `submit(router, ...)` 파이프라인 호출 연결(`FormData`/인자 변환, 리다이렉트·재검증·허용된 `actionData` 결과 반환).
- [x] 변경 메서드(`POST`/`PUT`/`PATCH`/`DELETE`) 기본 `confirm: true` 강제 및 `confirm: false` 명시 opt-out 구현.
- [x] `connectWebMCP(bridge)`와 연동해 라우트 이동 시 WebMCP 도구 등록·해제가 동기화됨을 검증하는 테스트 추가.

### 베이스라인 테스트
- `pnpm build:router` (PASS)
- `pnpm test:router` (`agent.test.tsx` base & concurrent 9/9 PASS)
- `pnpm --filter @lithent/router typecheck` (PASS)

### 종료 기준 (Exit Criteria)
- 시맨틱 내비게이션, opt-in 액션 제출, 변경 액션 승인 강제, WebMCP 동기화 단위 테스트가 base/concurrent 양쪽 통과.

Files:
- `packages/router/src/agent.tsx` (modified)
- `packages/router/src/tests/agent.test.tsx` (modified)
- `docs/agent-router/IMPLEMENT.md` (modified)

---

## Phase 4 — `create-lithent` `agent-app` 스타터 템플릿 구현: done

Refs: RQ-7, DC-6, M-7, M-8

### 진입 기준 (Entry Criteria)
- Phase 3 완료.

### 구현 체크리스트
- [x] `createLithent/agent-app/` 생성 (Express + Vite + `@lithent/router` `serverLoaders: true` SSR 기반).
- [x] Task/Workspace 풀스택 라우트(`/`, `/tasks/:id`) 구현: `validateSearch`, `loader`, `action` (`POST`/`PATCH`/`DELETE`), `<Form>`, `defineRouteAgent(...)` (민감 필드 기본 비노출).
- [x] 클라이언트 엔트리에서 `createAgentBridge()` + `connectRouterAgent()` + `connectWebMCP()` 연결.
- [x] `Cmd+K` BYOK 코파일럿 패널(`CopilotPanel.tsx`): Local Demo 모드 + OpenAI 호환(Ollama 포함) + Anthropic `fetch` 어댑터(외부 SDK 0개), 현재 도구/상태 인스펙터 포함.
- [x] `bridge.setConfirmHandler(...)` 기반 `ConfirmModal.tsx` 구현.
- [x] `createLithent/index.ts`, `createLithent/README.md`, `pnpm-workspace.yaml`에 `agent-app` 템플릿 등록 및 안내 추가.

### 베이스라인 테스트
- `pnpm --filter create-lithent build` (PASS)
- `pnpm --filter boilerplate-agent-lithent type-check` (PASS, 4 route type files generated)
- `pnpm --filter boilerplate-agent-lithent build` (PASS, client + SSR + ESLint/Prettier)
- SSR 스모크 테스트 (`/` 200 OK, `/tasks/2` 200 OK)

### 종료 기준 (Exit Criteria)
- `agent-app` 템플릿이 클라이언트·SSR 빌드 및 서버 기동에 성공하고, 사람 UI·Local Demo 코파일럿·확인 모달·WebMCP 등록이 동작한다.

Files:
- `pnpm-workspace.yaml` (modified)
- `pnpm-lock.yaml` (modified)
- `createLithent/index.ts` (modified)
- `createLithent/README.md` (modified)
- `createLithent/agent-app/.gitignore` (added)
- `createLithent/agent-app/.prettierrc` (added)
- `createLithent/agent-app/README.md` (added)
- `createLithent/agent-app/eslint.config.js` (added)
- `createLithent/agent-app/package.json` (added)
- `createLithent/agent-app/server.js` (added)
- `createLithent/agent-app/tailwind.config.js` (added)
- `createLithent/agent-app/tsconfig.json` (added)
- `createLithent/agent-app/vite.config.js` (added)
- `createLithent/agent-app/src/main.css` (added)
- `createLithent/agent-app/src/vite-env.d.ts` (added)
- `createLithent/agent-app/src/routes.ts` (added)
- `createLithent/agent-app/src/root.tsx` (added)
- `createLithent/agent-app/src/entry.client.tsx` (added)
- `createLithent/agent-app/src/entry.server.tsx` (added)
- `createLithent/agent-app/src/data/tasks.ts` (added)
- `createLithent/agent-app/src/agent/bridge.ts` (added)
- `createLithent/agent-app/src/agent/copilot.ts` (added)
- `createLithent/agent-app/src/components/ConfirmModal.tsx` (added)
- `createLithent/agent-app/src/components/CopilotPanel.tsx` (added)
- `createLithent/agent-app/src/routes/_index.tsx` (added)
- `createLithent/agent-app/src/routes/tasks.$id.tsx` (added)
- `docs/agent-router/IMPLEMENT.md` (modified)

---

## Phase 5 — 번들 게이트·문서·스킬·배포 정합성 정비: done

Refs: RQ-1, RQ-7, RQ-8, DC-6

### 진입 기준 (Entry Criteria)
- Phase 4 완료.

### 구현 체크리스트
- [x] `scripts/size-report.js`에 `@lithent/router/agent` (≤ 3,500B, 실측 3,113B) 리포트/게이트 추가 및 0B 무영향(`lithent`, `lithent-concurrent`, `ROUTER_TYPICAL`) 확인.
- [x] `packages/router/README.md`, `agent/README.md`, `skills/lithent/reference/{agent,router}.md`에 `@lithent/router/agent` 및 `registerAgentTool`/`registerAgentState` 문서 추가.
- [x] `scripts/verify-release.mjs`에 `lithent/agent` 명령형 헬퍼와 `@lithent/router/agent` ESM/CJS/Node16/NodeNext(`skipLibCheck: false`) 검증 추가 및 통과.

### 베이스라인 테스트
- `pnpm build:skills` (PASS)
- `pnpm size` (PASS — `lithent` 4859/4900B, `lithent/agent` 2461/2500B, `ROUTER_TYPICAL` 9492/9500B raw 25359B 0B 변동, `@lithent/router/agent` 3113/3500B)
- `pnpm verify:release` (PASS — ALL PASS 9 prepared packages, 8 router entry points ESM/CJS/d.ts/d.cts)
- `pnpm test:ci` (PASS — 54/54)

### 종료 기준 (Exit Criteria)
- 모든 번들 크기 예산, 패키지 선언 검증, 릴리즈 검증 스크립트가 통과한다.

Files:
- `scripts/size-report.js` (modified)
- `scripts/verify-release.mjs` (modified)
- `agent/README.md` (modified)
- `packages/router/README.md` (modified)
- `skills/lithent/reference/agent.md` (modified)
- `skills/lithent/reference/router.md` (modified)
- `docs/agent-router/DESIGN.md` (modified)
- `docs/agent-router/IMPLEMENT.md` (modified)

---

## Phase 6 — Test Hardening (보안·경계값·레이스·누수 하드닝): done

Refs: RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-8, DC-2, DC-3, DC-4, M-5, M-6

### 진입 기준 (Entry Criteria)
- Phase 5 완료.

### 구현 체크리스트
- [x] `packages/router/src/tests/agent-hardening.test.tsx` 작성 (base + concurrent):
  - 외부 URL(`https://evil.example`, `//evil.example`, `javascript:alert(1)`, `data:`, 제어 문자) `router_navigate` 및 동적 `action` 대상 차단.
  - `confirm` 핸들러 미설정/거절/예외/비불리언 반환 시 변경 액션이 `REJECTED`로 중단되고 `action` 미실행.
  - 승인 대기(`confirm` Promise pending) 중 라우트 이탈 또는 `router.dispose()` 시 액션 미실행.
  - 순환 참조, 예외 getter, `toJSON`, `BigInt`, 깊은 중첩, 대형 배열(150항목), 긴 문자열이 포함된 `loaderData`에서 안전 직렬화 및 접근자 미실행 검증.
  - 잘못된 `scopeId`/도구 이름 방어 및 다중 연결 역순 `dispose()` 후 원본 `router.dispose` 복원 검증.
  - 15회 반복 `<RouterAgent />` mount/unmount 시 도구·상태·리스너 누수 없음 검증.
- [x] 발견된 결함 1건 수정 및 회귀 고정: `sanitize`에서 대형 배열이 전역 항목 한도를 모두 소진해 형제 필드를 굶기는 결함을 컨테이너별 상한(50) + 전역 상한(250)으로 수정.

### 베이스라인 테스트
- `pnpm build:router` (PASS)
- `pnpm --filter @lithent/router exec vitest run src/tests/agent.test.tsx src/tests/agent-hardening.test.tsx` (base & concurrent 15/15 PASS)
- `pnpm size` (PASS — `@lithent/router/agent` 3125/3500B, `ROUTER_TYPICAL` raw 25359B 0B 변동)

### 종료 기준 (Exit Criteria)
- 모든 하드닝 시나리오가 base 및 concurrent 코어에서 통과한다.

Files:
- `packages/router/src/agent.tsx` (modified)
- `packages/router/src/tests/agent-hardening.test.tsx` (added)
- `docs/agent-router/IMPLEMENT.md` (modified)

---

## Phase 7 — Integration Test (Playwright E2E & 전체 저장소 게이트): done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, RQ-8, M-1, M-2, M-3, M-4, M-5, M-6, M-7, M-8

### 진입 기준 (Entry Criteria)
- Phase 6 완료.

### 구현 체크리스트
- [x] `e2e/agent-router.spec.ts` + `e2e/fixtures/agent-router/{index.html,app.tsx}` 작성 및 `e2e/server.mjs`, `playwright.config.ts` 연결:
  - 듀얼 코어(`base` + `concurrent`) 브라우저에서 `RouterAgent`, `connectRouterAgent`, `connectWebMCP`, `confirm` 정책, `isolated` 사이드바 라우터(`scopeId: 'sidebar'`) 및 정리 검증 (`M-1`~`M-6`).
  - `createLithent/agent-app` 프로덕션 SSR 서버(포트 `43142`)에서 SSR 하이드레이션, 민감 필드 비노출, WebMCP 동적 도구 교체, `Cmd+K` Local Demo 코파일럿 + `ConfirmModal` 거절/승인 + `POST`/`PATCH`/`DELETE` 리다이렉트 검증 (`M-1`~`M-5`, `M-7`).
  - E2E 실행 중 발견된 `agent-app` `/favicon.ico` 404 콘솔 오류를 `createLithent/agent-app/src/root.tsx`의 `<link rel="icon" href="data:," />`로 수정.
- [x] 전체 저장소 게이트 실행 및 결과를 `MANUAL_TEST_CHECKLIST.md`에 기록.

### 베이스라인 테스트
- `pnpm build:parallel` (PASS)
- `pnpm test:dual` (PASS)
- `pnpm test:toolchain` (PASS)
- `pnpm size` (PASS)
- `pnpm verify:concurrent` (PASS)
- `pnpm verify:release` (PASS)
- `LITHENT_CHROME=/usr/bin/google-chrome pnpm exec playwright test e2e/agent-router.spec.ts` (PASS, 3 passed / 1 concurrent built-template skipped, 0 console/network errors)

### 종료 기준 (Exit Criteria)
- 모든 자동화 통합/E2E 테스트와 저장소 전체 게이트가 통과하고, 사람이 수행할 수동 확인 항목(`M-8`)만 `MANUAL_TEST_CHECKLIST.md`에 명확히 남는다.

Files:
- `e2e/server.mjs` (modified)
- `playwright.config.ts` (modified)
- `e2e/fixtures/agent-router/index.html` (added)
- `e2e/fixtures/agent-router/app.tsx` (added)
- `e2e/agent-router.spec.ts` (added)
- `createLithent/agent-app/src/root.tsx` (modified)
- `docs/agent-router/REQUIREMENTS.md` (modified)
- `docs/agent-router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/agent-router/IMPLEMENT.md` (modified)

---

## Phase 8 — 코드 리뷰 반영 (`doc-driven-reviewer-v1`): pending

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, RQ-8, DC-1, DC-4, DC-5, DC-6

### 진입 기준 (Entry Criteria)
- Phase 7 완료 및 `doc-driven-reviewer-v1` 리뷰 완료(`REQUEST_CHANGES`).
- 사용자 범위 결정 확정:
  - **A1**: `ErrorResponse.data`는 기본 비노출(`errors[id]`에 `{ status, statusText }`만 발행) — `DESIGN.md` §4.2 #4 엄격 준수.
  - **A2**: 본 브랜치에서 `packages/router/package.json` `peerDependencies.lithent` → `^1.30.0`, `createLithent/agent-app/package.json` → `lithent ^1.30.0`, `@lithent/router ^0.6.0` 상향.
  - **A3**: High + Medium + Low / Nit 전체 수정 후 재검증.

### 구현 체크리스트
- [ ] **High**:
  - [ ] H-1: `checkTarget`/`allowRoutes` 경로 정규화 및 우회 차단(`[\x00-\x1f\x7f\\]` 거부, `new URL(createPath(resolved), 'http://a.invalid')` 기반 origin/pathname 검증 및 정규화 경로로 `navigate`·`allowRoutes` 매칭, Path 객체 `search`/`hash` 검증 포함).
  - [ ] H-2: 동일 `route.id`에서 파라미터 변경(`/tasks/1` → `/tasks/2`) 중 pending confirm 시 잘못된 리소스 실행 방지(`active` 키에 `pathnameBase` 포함 또는 실행 시점 스냅샷 검증).
  - [ ] H-3: `buildSnapshot` 에러 메시지 추출(`String(e)`, `e.message` getter 예외)을 `try/catch`로 안전하게 보호.
  - [ ] H-4: `packages/router/package.json` `peerDependencies.lithent` (`^1.30.0`) 및 `createLithent/agent-app/package.json` (`lithent ^1.30.0`, `@lithent/router ^0.6.0`) 상향.
- [ ] **Medium**:
  - [ ] M-1: `sanitize`/`expose`에서 `Object.create(null)` 처리, 배열 명시 인덱스 루프, `Error` own name 및 프로토타입 체인 안전 처리 + **A1** (`ErrorResponse.data` 비노출 및 관련 테스트 갱신).
  - [ ] M-2: `RouterAgent` `updateCallback(() => () => attach(), deps)` post-commit 정리 및 옵션 prop deps 확장.
  - [ ] M-3: `createLithent/agent-app/src/agent/copilot.ts` 턴별 state 갱신, 잘못된 JSON 인자 시 `INVALID_PARAMS` 반환, provider 전환 시 설정 초기화, `http(s)` URL 검증, Anthropic API key 빈값 체크, 에러 텍스트 300자 제한.
  - [ ] M-4: `DESIGN.md` 문서 동기화 (§6 예산 `3,500 B`, §4.2 #4/#7, §5.1 실제 파일/액션명, §2/§3 "(제안)" 제거).
- [ ] **Low / Nit**:
  - [ ] L-1: `copilot.ts` Local Demo 모드에서 `errors`/`actionData.error` 보고.
  - [ ] L-2: `ConfirmModal` FIFO 큐, `Escape` 키 처리(전파 차단), 대상 컨텍스트 표시.
  - [ ] L-3: loader 직렬화 보안 주석 추가 및 `registryOf` null 가드.
  - [ ] Nit: OpenAI 빈 `tools` 생략, E2E `'open task 4'` 하드코딩 제거, `verify-release.mjs`에 headless `connectRouterAgent` 실행 및 `registerAgentTool` 타입 검증 추가, `createLithent/README.md`에 Agent App Template 섹션 보강, `agent/src/hooks.tsx`에서 `RegisterAgentToolOptions` 재사용.
- [ ] **회귀 테스트**: `packages/router/src/tests/agent-hardening.test.tsx`에 H-1/H-2/H-3 회귀 케이스 추가 및 `agent.test.tsx` A1 반영.

### 베이스라인 테스트
- `pnpm build:agent && pnpm build:router`
- `pnpm test:dual`, `pnpm test:ci`, `pnpm size`, `pnpm verify:release`
- `pnpm --filter boilerplate-agent-lithent type-check && pnpm --filter boilerplate-agent-lithent build`
- `LITHENT_CHROME=/usr/bin/google-chrome pnpm exec playwright test e2e/agent-router.spec.ts`

### 종료 기준 (Exit Criteria)
- 모든 High/Medium/Low/Nit 리뷰 항목 수정, 회귀 테스트 통과, 전체 저장소 게이트 통과 및 `DESIGN.md`/`IMPLEMENT.md`/`MANUAL_TEST_CHECKLIST.md` 동기화 완료.

---

## Handoff

- **완료 기준 커밋**: `feat/agent-router` 브랜치 (base `main` `4c20432`), Phase 0~7 구현·검증 체크포인트 커밋/푸시 대상
- **완료 항목**:
  - Phase 0: `DC-1`~`DC-6` 확정 및 문서 동기화, Node `24.22.1` + `pnpm install` 환경 기준선 검증
  - Phase 1: `lithent/agent` 명령형 헬퍼 `registerAgentTool`·`registerAgentState` 추가 (`2461 / 2500 B`, `AgentBridge` 계약 유지)
  - Phase 2–3: `@lithent/router/agent` (`connectRouterAgent`, `RouterAgent`, `defineRouteAgent`) 구현 — deny-by-default 스냅샷, `router_navigate` + `allowRoutes`, 동적 opt-in 라우트 액션, 변경 메서드 기본 `confirm: true`, `isolated`/`scopeId`, 자동 dispose, WebMCP 동기화 (`3125 / 3500 B`, `ROUTER_TYPICAL` raw `25359 B` 0B 변동)
  - Phase 4: `createLithent/agent-app/` SSR 풀스택 템플릿(`serverLoaders: true`, Task Board, `ConfirmModal`, `Cmd+K` 벤더 중립 BYOK/Local Demo 코파일럿) 및 `create-lithent --template agent-app` CLI 등록
  - Phase 5: `scripts/size-report.js`, `scripts/verify-release.mjs`(8개 라우터 엔트리포인트 ESM/CJS/d.ts/d.cts), README·스킬 문서 정비
  - Phase 6: `agent-hardening.test.tsx` 하드닝 및 대형 배열 형제 필드 굶김 결함 수정
  - Phase 7: `e2e/agent-router.spec.ts` 듀얼 코어 + `agent-app` 프로덕션 SSR Playwright E2E 및 전체 저장소 게이트 통과
  - 리뷰: `doc-driven-reviewer-v1` 리뷰 완료(`REQUEST_CHANGES`), 사용자 수정 범위 결정 확정(A1/A2/A3)
- **남은 사항 / 블로커**:
  - Phase 8 리뷰 반영 (H-1~H-4, M-1~M-4, L-1~L-3, Nit 전체 수정 + 회귀 테스트 + 재검증)
  - `M-8` (실제 BYOK API 키로 OpenAI/Ollama/Anthropic 엔드포인트 호출) 사람 수동 확인
- **다음 단계**: Phase 8 리뷰 항목(H-1~H-4, M-1~M-4, L/Nit) 구현 및 회귀 테스트/전체 게이트 재검증 후 재리뷰·PR 생성.

