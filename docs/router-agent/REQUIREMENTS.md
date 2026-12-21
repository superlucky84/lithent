# REQUIREMENTS — Router ↔ Agent 연결 (#176)

[라우터 문서](../router/README.md) · [설계](./DESIGN.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

[#176](https://github.com/superlucky84/lithent/issues/176) · [`lithent/agent` 설계](../agent-ui/DESIGN.md) · [라우터 공통 요구사항](../router/REQUIREMENTS.md)

- 브랜치: `claude/router-agent-179752876820624` / 기준 커밋 `2368a8c` (`main`, `@lithent/router@0.5.0`, `lithent@1.29.1`)
- 작성일: 2026-12-17
- 상태: **설계 중** — 요구사항은 이슈 #176의 확정 요청이다. `DC-53`(컴포넌트 `<RouterAgent />`, `@lithent/router/agent`)과 `DC-54`(라우터 peer `lithent ^1.29.0`)는 2026-12-17, `DC-55`(기본은 URL과 라우터 동작의 값만, 데이터는 라우트 `handle.agent`의 고르는 함수로만 공개)와 `DC-56`(이동 도구 `navigate`는 앱 경로 문자열 `to`와 `replace`만 받음)과 `DC-57`(action 도구는 라우트 `handle.agent.actions`로 밝히고 매치된 동안만 등록, fetcher 제출, 기본 승인)과 `DC-58`(`agent-app` 템플릿은 라우터 0.6.0 발행 뒤 별도 PR, 코파일럿 키는 서버 `.env`에만)은 2026-12-21 확정했고 `DC-59`는 `TBD`다. 코드는 아직 없다.
- 문서 위치와 코드 범위:
  - 정규 문서: `docs/router-agent/` (`docs/router/IMPLEMENT.md`의 "후속 라우터 연계 작업은 별도 기능 폴더로 시작한다"에 따름). ID는 라우터 문서 번호를 잇는다(`RQ-43`~, `DC-53`~, `M-30`~).
  - 코드 범위(`DC-53` 확정): `packages/router/src/`의 새 선택 진입점 `@lithent/router/agent`(컴포넌트 `<RouterAgent />`), `packages/router/package.json` exports, 테스트, `packages/router/README.md`, 문서 사이트 라우터 가이드, `skills/lithent/reference/router.md`. 템플릿은 라우터 0.6.0 발행 뒤 별도 PR로 `createLithent/agent`와 CLI(`createLithent/index.ts`)에 만든다(`DC-58`).
  - 바꾸지 않는 범위: `src/`, `lithentConcurrent/src/`, `@lithent/router` 기본 진입점의 일반 앱 번들(`ROUTER_TYPICAL`).

> **구분 표기**: §1의 요구사항은 이슈 #176에 적힌 **확정 요청**이다. "어떻게"에 해당하는 부분(진입점 이름, 컴포넌트/함수 형태, 공개 필드 지정 방식 등)은 [DESIGN.md](./DESIGN.md)의 `TBD` 결정이며, 확정 전에는 제안일 뿐이다.

## 1. 요구사항

| ID    | 요구사항                                                                                                                                                                                                                                                                                      | 설계와 검증                     |
| ----- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------- |
| RQ-43 | 현재 매치된 라우트의 스냅샷(`location`, `params`, 검증된 `search`, `navigation.state`)을 `lithent/agent`의 상태로 공개하고, 이동과 재검증 때 갱신한다. `loaderData`·`actionData`는 `RQ-45`에 따라 명시적으로 허용한 것만 공개한다                                                             | DC-53, DC-55, M-30              |
| RQ-44 | 의미 단위의 이동(`navigate`)과, 명시적으로 허용한 라우트 `action`·폼 제출을 `AgentBridge` 도구로 등록한다. `connectWebMCP`를 쓰면 같은 도구가 WebMCP에도 노출된다                                                                                                                             | DC-53, DC-56, DC-57, M-31, M-32 |
| RQ-45 | 보안 기본값: 라우트 메타데이터나 어댑터 설정으로 허용하지 않은 `loaderData` 필드는 노출하지 않는다. 에이전트가 부른 변경 요청(`POST`·`PUT`·`PATCH`·`DELETE`)은 기본으로 `lithent/agent`의 `confirm` 승인을 거친다                                                                             | DC-55, DC-57, M-30, M-32        |
| RQ-46 | `isolated` 라우터(한 페이지의 두 번째 라우터)를 지원하고, 연결을 해제하거나 라우터를 폐기하면 구독·도구·상태 등록을 모두 정리한다. SSR과 Node에서 import만으로 예외가 나지 않는다                                                                                                             | DC-53, M-33                     |
| RQ-47 | 비용과 의존성: 쓰지 않으면 `lithent`·`lithent-concurrent` 코어와 `ROUTER_TYPICAL`에 0B다(별도 진입점, 트리 셰이킹 가능한 opt-in). 특정 LLM 공급자 SDK에 의존하지 않는다                                                                                                                       | DC-53, DC-54, DC-59, M-35       |
| RQ-48 | 두 코어(`lithent`, `lithent-concurrent`) 단위 테스트와 Playwright E2E로 검증한다                                                                                                                                                                                                              | M-30, M-31, M-32, M-33          |
| RQ-49 | `create-lithent`용 `agent-app` 시작 템플릿: `@lithent/router` SSR 앱에 `lithent/agent`와 `connectWebMCP`를 연결하고, `Cmd+K` BYOK 코파일럿 패널(OpenAI·Anthropic·Ollama 호환 엔드포인트)과 확인 모달로 사람·브라우저 에이전트(WebMCP)·코파일럿이 같은 라우트와 액션을 공유하는 것을 보여 준다 | DC-58, M-34                     |

## 2. 제약

1. **코어 무수정**: `src/`와 `lithentConcurrent/src/`를 바꾸지 않는다. `lithent`와 `lithent/agent`의 공개 API만 쓴다. `lithent/agent`에 새 공개 API가 필요하면 `DC-53`에서 크기(현재 2,387 / 2,500 B)와 `lithent` 릴리스 영향을 측정해 결정한다.
2. **라우터 일반 번들 불변**: `ROUTER_TYPICAL`은 현재 9,489 / 9,500 B(11 B 여유)라 기본 진입점에 코드를 더할 수 없다. 연결 코드는 별도 진입점에 둔다.
3. **항상 정확한 API**: 어떤 경우에 쓰면 안 되는 API를 문서의 주의사항으로 남기지 않는다. 정확히 동작할 수 없는 형태는 처음부터 고르지 않는다.
4. **벤더 중립**: 어댑터와 템플릿 모두 공급자 SDK를 import하지 않는다. 템플릿의 코파일럿은 템플릿 서버가 `.env`에 적은 엔드포인트와 키로 HTTP 요청만 보낸다(`DC-58`). 키는 브라우저로 보내지 않는다.
5. **두 코어 호환**: base와 `LITHENT_CORE=concurrent` 양쪽에서 테스트한다.

## 3. 비목표

- 서버 쪽 에이전트 실행이나 원격 MCP 서버 제공(어댑터는 브라우저의 `AgentBridge`와 WebMCP까지만 다룬다).
- 특정 LLM 공급자에 맞춘 프롬프트·도구 호출 형식 최적화.
- `lithent/agent`의 승인 UI 자체(승인 함수는 앱이 `setConfirmHandler`로 제공한다. 템플릿은 예시 모달을 포함한다).
