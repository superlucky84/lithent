# MANUAL TEST CHECKLIST — `agent-router` (#176)

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [구현 계획](./IMPLEMENT.md)

- 이슈: [#176](https://github.com/superlucky84/lithent/issues/176)
- 상태: **자동 검증 완료 (`M-1`~`M-7` Chromium PASS) — `M-8` 사람 수동 BYOK 확인 대기**

---

## 검증 항목

| ID | 항목 | 절차 | 합격 기준 (Pass Criteria) | 상태 |
|---|---|---|---|---|
| M-1 | 기본 연결 및 0B 무영향 확인 | `@lithent/router/agent`를 사용하는 앱과 사용하지 않는 기본 라우터 앱을 각각 빌드하고 실행한다. | 사용 앱에서 `bridge.getState()`와 `bridge.listTools()`가 정상 동작한다. 미사용 앱의 `lithent`, `lithent-concurrent`, `ROUTER_TYPICAL` 크기가 기준선과 0B 동일하다. | `[x]` (자동 PASS: `pnpm size`, `e2e/agent-router.spec.ts`) |
| M-2 | 라우트 상태 반응형 발행 및 재검증 | `<Link>` 클릭, 브라우저 뒤로/앞으로 이동, `validateSearch` 쿼리 변경, 폼 제출 후 재검증을 수행하며 `bridge.getState()`를 관찰한다. | `location`, `params`, `search`, `navigation.state`, opt-in된 `loaderData`/`actionData`가 모든 이동·재검증에서 최신 상태로 반영된다. | `[x]` (자동 PASS: `agent.test.tsx`, `e2e/agent-router.spec.ts`) |
| M-3 | 시맨틱 내비게이션 및 WebMCP 동기화 | `connectWebMCP(bridge)` 활성화 상태에서 `router_navigate` 도구로 페이지 이동을 호출한다. 다른 라우트로 이동할 때 WebMCP 등록 도구 목록을 확인한다. | 실제 URL과 화면이 이동하고, 떠난 라우트의 opt-in 액션은 WebMCP에서 해제되며 새로 매칭된 라우트의 opt-in 액션이 등록된다. | `[x]` (자동 PASS: `agent.test.tsx`, `e2e/agent-router.spec.ts` base/concurrent) |
| M-4 | Opt-in 액션 제출 및 사람/에이전트 공유 | 동일한 라우트에서 사람이 `<Form>`으로 항목을 생성한 뒤, 에이전트 도구로도 항목을 생성·수정한다. | 두 경로 모두 동일한 `action`과 `loader` 재검증을 거쳐 UI와 서버 상태가 일치한다. | `[x]` (자동 PASS: `e2e/agent-router.spec.ts` base/concurrent + `agent-app`) |
| M-5 | 보안 기본값(민감 필드 비노출 & 변경 액션 승인) | (1) `exposeLoaderData`를 지정하지 않은 라우트와 지정한 라우트의 `bridge.getState()`를 비교한다. (2) `DELETE`/`PATCH` 액션을 에이전트로 호출해 확인 모달에서 거절·승인을 각각 시험한다. | (1) 미지정 라우트의 `loaderData` 및 `formData` 원본은 스냅샷에 노출되지 않는다. (2) 거절 시 `REJECTED`를 반환하고 데이터가 유지되며, 승인 시에만 변경이 반영된다. | `[x]` (자동 PASS: `agent-hardening.test.tsx`, `e2e/agent-router.spec.ts`) |
| M-6 | `isolated` 라우터 및 정리(Dispose) | 메인 라우터와 별도 `isolated` 메모리 라우터를 한 페이지에 배치한 뒤 각각 연결·이동하고 `isolated` 라우터를 언마운트/폐기한다. | 두 라우터의 상태·도구가 서로 간섭하지 않으며, 폐기 후 `isolated` 쪽 도구·상태만 제거되고 메인 라우터는 정상 유지된다. | `[x]` (자동 PASS: `agent.test.tsx`, `agent-hardening.test.tsx`, `e2e/agent-router.spec.ts`) |
| M-7 | `agent-app` 템플릿 스캐폴드 및 Local Demo 코파일럿 | `create-lithent`로 `agent-app`을 생성해 개발/프로덕션 SSR로 실행하고 `Cmd+K` 패널을 열어 Local Demo 모드로 이동·생성·삭제(확인 모달 포함)를 실행한다. | SSR 초기 HTML이 오류 없이 하이드레이션되고, API 키 없이도 Local Demo 코파일럿이 실제 도구를 호출해 화면과 데이터를 갱신한다. | `[x]` (자동 PASS: `e2e/agent-router.spec.ts` on `createLithent/agent-app` prod SSR) |
| M-8 | `agent-app` BYOK 실연동 (사람 수동 확인) | `Cmd+K` 패널에서 OpenAI 호환(또는 Ollama/Anthropic) 엔드포인트와 본인 API 키를 입력하고 자연어 명령으로 탐색·생성·삭제를 실행한다. | 외부 SDK 없이 `fetch` tool-calling 루프가 정상 동작하며, 파괴적 작업 전 확인 모달이 표시되고 API 키가 소스/네트워크 외부로 유출되지 않는다. | `[ ]` (프로토콜/UI·멀티턴 `fetch`·CORS·헤더·ConfirmModal·비영속 키는 로컬 mock HTTP 서버 E2E 자동 PASS; 실제 벤더 API 키 호출만 사람 수동 확인 대기) |

---

## 자동화·수동 실행 기록

- **자동화 검증 기록 (2026-12-13, `feat/agent-router`, Node `v24.22.1`, Google Chrome)**:
  - `pnpm test:dual`: PASS (base 코어, concurrent 코어, 전체 위성 패키지 base/concurrent, `@lithent/router` 34 files base/concurrent)
  - `pnpm test:toolchain`: PASS
  - `pnpm test:ci`: PASS (54/54)
  - `pnpm size`: PASS (`lithent` 4859/4900B, `lithent-concurrent` 6997/9000B, `lithent/agent` 2461/2500B, `ROUTER_TYPICAL` 9492/9500B raw 25359B 0B 변동, `@lithent/router/agent` 3125/3500B)
  - `pnpm verify:concurrent`: PASS
  - `pnpm verify:release`: PASS (9 prepared packages, `@lithent/router` 8 entry points ESM/CJS/Node16/NodeNext `skipLibCheck: false`)
  - `LITHENT_CHROME=/usr/bin/google-chrome pnpm exec playwright test e2e/agent-router.spec.ts`: PASS (3 passed, 1 concurrent built-template skipped; 0 console/network errors)
- **자동화 재검증 기록 — Phase 8 리뷰 반영 후 (2026-12-18, `feat/agent-router`, Node `v24.22.1`, Google Chrome)**:
  - `pnpm build:agent && pnpm build:router`: PASS
  - `pnpm size`: PASS (`lithent` 4859/4900B, `lithent-concurrent` 6997/9000B, `lithent/agent` 2473/2500B, `ROUTER_TYPICAL` 9492/9500B raw 25359B 0B 변동, `@lithent/router/agent` 3483/3500B)
  - `pnpm --filter boilerplate-agent-lithent type-check && pnpm --filter boilerplate-agent-lithent build`: PASS
  - `pnpm test:dual`: PASS (base + concurrent 전체, Phase 8 회귀 테스트 H-1/H-2/H-3/M-1/M-2/A1/L-3/W-1/W-2 포함)
  - `pnpm test:ci`: PASS (54/54, `browser-config.test.mjs` `43142` 포함)
  - `pnpm verify:concurrent`: PASS
  - `pnpm verify:release`: PASS (9 prepared packages, `lithent@1.30.0`, `@lithent/router@0.6.0`, headless `connectRouterAgent` 실행 및 `registerAgentTool` 타입 추론 포함)
  - `LITHENT_CHROME=/usr/bin/google-chrome pnpm exec playwright test e2e/agent-router.spec.ts`: PASS (4 passed, 2 skipped; 동적 task ID 추출 + 로컬 mock HTTP 서버 기반 OpenAI 호환 / Anthropic Messages 멀티턴 BYOK `fetch` 루프·CORS·헤더·프로바이더 전환 초기화·ConfirmModal·비영속 키 검증 포함)
- **수동 검증 기록**: `M-8` (실제 벤더 BYOK API 키로 외부 OpenAI/Ollama/Anthropic 엔드포인트 호출) 출하 전 사람 확인 필요.
