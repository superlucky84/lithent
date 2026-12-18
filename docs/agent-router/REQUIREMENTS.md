# REQUIREMENTS — `agent-router` (`@lithent/router/agent` & `agent-app` 템플릿)

- 이슈: [#176](https://github.com/superlucky84/lithent/issues/176)
- 브랜치: `feat/agent-router` / 기준 커밋 `4c20432` (`main`)
- 작성일: 2026-12-13
- 상태: **구현·리뷰 반영 및 자동 검증 완료 (2026-12-18, Phase 0~8 완료, `doc-driven-reviewer-v1` APPROVE, `M-1`~`M-7` Chromium 자동 PASS) — 사람 수동 BYOK 확인(`M-8`) 대기**
- 문서 위치 및 코드 범위:
  - 정규 문서: `docs/agent-router/` (`REQUIREMENTS.md` → `DESIGN.md` → `IMPLEMENT.md` → `MANUAL_TEST_CHECKLIST.md`)
  - 관련 기존 문서: [../agent-ui/REQUIREMENTS.md](../agent-ui/REQUIREMENTS.md), [../router/README.md](../router/README.md), [../router/IMPLEMENT.md](../router/IMPLEMENT.md)
  - 확정 코드 범위 (`DC-1`, `DC-6`):
    - `agent/src/` (`lithent/agent`) → 독립 명령형 등록 헬퍼 `registerAgentTool`, `registerAgentState`
    - `packages/router/src/agent.tsx` → `@lithent/router/agent` 서브패스 어댑터 (`connectRouterAgent`, `RouterAgent`, `defineRouteAgent`)
    - `createLithent/agent-app/` 및 `createLithent/index.ts` → `create-lithent`용 `agent-app` 스타터 템플릿
    - `packages/router/src/tests/`, `e2e/` → 듀얼 코어 단위·하드닝 테스트 및 Playwright E2E 검증
  - 코어 불변 범위: `src/` (`lithent` 코어), `lithentConcurrent/src/` (`lithent-concurrent` 코어), `@lithent/router` 기본 `ROUTER_TYPICAL` 런타임 경로 수정 없음

> **구분 표기**: 이 문서의 요구사항(`RQ-1`~`RQ-8`)과 [DESIGN.md](./DESIGN.md)의 `DC-1`~`DC-6`은 2026-12-13 확정 설계이며, Phase 0~8 구현·리뷰 반영과 자동 검증(`M-1`~`M-7`)이 완료되었다. 실제 외부 LLM API 키를 이용한 수동 확인(`M-8`)만 남아 있다.

---

## 1. 배경 및 목표 (확정 요청)

`lithent/agent`는 컴포넌트 수준의 `agentAction`, `agentState`, `AgentBridge`, `confirm` 승인 훅, WebMCP(`document.modelContext`) 연동을 제공하고, `@lithent/router` (`0.5.0`)는 중첩 라우트, `loader`, `action`, `<Form>`, `useFetcher`, `validateSearch`, `isolated` 라우터, SSR을 제공한다.

두 계층을 공식 어댑터로 연결하면 개발자가 라우트마다 수동으로 에이전트 브릿지를 배선하거나 취약한 DOM 스크래핑에 의존하지 않고도, 표준 Lithent 풀스택 앱을 **Agent-Native Full-Stack App**으로 확장할 수 있다. 또한 `create-lithent`의 `agent-app` 템플릿으로 사람·브라우저 에이전트(WebMCP)·인앱 코파일럿이 동일한 라우트와 액션을 공유하는 레퍼런스 경험을 제공한다.

---

## 2. 요구사항

| ID | 분류 | 요구사항 (확정 요청 기준) | 설계·검증 연결 |
|---|---|---|---|
| RQ-1 | 어댑터 진입점 | `@lithent/router/agent` 선택적 서브패스(예: `connectRouterAgent(router, bridge, options)`)로 라우터와 `AgentBridge`를 연결한다. 미사용 시 코어와 기본 라우터에 0B 영향이어야 한다. | DC-1, DC-6, M-1 |
| RQ-2 | 라우트 상태 발행 | 활성 매칭 라우트의 스냅샷(`location`, `params`, 검증된 `search`, opt-in된 `loaderData`/`actionData`, `navigation.state`)을 `agentState`로 발행하고, 내비게이션·재검증(revalidation) 시 반응형으로 갱신한다. | DC-2, M-1, M-2 |
| RQ-3 | 시맨틱 내비게이션 도구 | 라우트 이동(`navigate`)을 `AgentBridge` 및 WebMCP 도구로 등록한다. 선택적으로 `+types` / 라우트 트리 스키마 정보를 활용한다. | DC-3, DC-5, M-1, M-3 |
| RQ-4 | Opt-in 라우트 액션·폼 제출 도구 | 명시적으로 opt-in된 라우트 `action` / 폼 제출 핸들러를 `AgentBridge` 및 WebMCP 도구로 등록하고, `@lithent/router`의 표준 제출 파이프라인(`submit`)으로 실행한다. | DC-3, M-3, M-4 |
| RQ-5 | 변경 액션 승인 기본값 (보안) | `POST`, `PUT`, `PATCH`, `DELETE` 변경 메서드의 에이전트 액션은 기본적으로 `lithent/agent`의 `confirm` 승인 정책을 거치도록 강제한다. 민감한 `loaderData` 필드는 명시적 opt-in 없이 노출하지 않는다. | DC-2, DC-3, M-4, M-5 |
| RQ-6 | 격리 라우터 및 수명 주기 정리 | `isolated` 라우터(다중 라우터/메모리 라우터)를 지원하며, 어댑터 dispose, 컴포넌트 unmount, 라우터 dispose 시 구독·상태·도구를 누수 없이 정리한다. | DC-1, DC-4, M-6 |
| RQ-7 | `agent-app` 스타터 템플릿 | `create-lithent`에 `agent-app` 템플릿을 추가한다. `@lithent/router` SSR 앱에 `@lithent/router/agent` + `lithent/agent` + `connectWebMCP`를 연결하고, 벤더 중립 `Cmd+K` BYOK(OpenAI/Anthropic/Ollama 호환) 코파일럿 패널과 확인 모달을 제공한다. | DC-6, M-7, M-8 |
| RQ-8 | 듀얼 코어·E2E·품질 게이트 | `lithent` 및 `lithent-concurrent` 양쪽 코어 단위·하드닝 테스트, Playwright E2E 검증, `pnpm size` 번들 게이트, SSR/Node import 안전성, `verify:release`를 통과한다. | DC-1, DC-6, M-1, M-8 |

---

## 3. 제약 및 비목표

### 3.1 지켜야 할 제약 (확정)
1. **코어 및 기본 라우터 0B 영향**: `lithent`, `lithent-concurrent`, `@lithent/router`의 `ROUTER_TYPICAL` 번들 크기에 0B 영향을 유지한다(별도 엔트리포인트 / tree-shakeable opt-in).
2. **보안 기본값(Security by default)**:
   - 민감한 `loaderData` / `actionData` / `formData` 원본을 기본으로 노출하지 않는다.
   - 파괴적/변경 액션(`POST`/`PUT`/`PATCH`/`DELETE`)은 명시적 opt-out 없이는 반드시 `confirm` 승인을 통과한다.
   - 템플릿에 LLM API 키 등 시크릿을 하드코딩하거나 git에 커밋하지 않는다.
3. **벤더 중립(Vendor-agnostic)**: 어댑터 및 `agent-app` 템플릿에 특정 LLM 공급자 SDK(OpenAI SDK, Anthropic SDK 등)를 종속시키지 않는다. 표준 `fetch` 기반으로 호환 엔드포인트를 호출한다.
4. **SSR / Node 안전성**: `window`, `document`, `navigator.modelContext`가 없는 서버 환경에서도 `@lithent/router/agent` import만으로 예외가 발생하지 않는다.
5. **기존 `AgentBridge` 계약 호환**: `lithent/live`와의 `AgentBridge` 메서드 계약(`live/src/tests/bridge-compat.test.ts`)을 깨뜨리지 않는다.

### 3.2 비목표 (Non-goals)
- DOM 스크래핑이나 임의 DOM 클릭 자동화 계층 구현.
- 특정 LLM 벤더 전용 프록시 서비스나 클라우드 계정 관리 기능 제공.
- `@lithent/router` 코어의 매칭·로더·액션 실행 의미론 변경.
- 모든 라우트의 `action`이나 `loaderData`를 opt-in 없이 자동 노출하는 기능.

---

## 4. 가정 및 환경 조건
- 전제 패키지: `lithent` (`1.29.0`, `lithent/agent` 포함) 및 `@lithent/router` (`0.5.0`)가 `main`에 병합되어 있다.
- 런타임 기준: 저장소 `package.json`의 `devEngines`는 `node 24.22.1`, `packageManager`는 `pnpm@12.15.0`이다.
- 도구 명명 제약: `lithent/agent`의 `DC-15`에 따라 등록되는 도구 이름은 벤더 호환 정규식 `^[a-zA-Z0-9_-]+$`를 준수해야 한다(`.` 대신 `_` 또는 `__` 사용).
