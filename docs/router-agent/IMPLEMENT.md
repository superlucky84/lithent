# IMPLEMENT — Router ↔ Agent 연결 (#176)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 상태: **Phase 0 진행 중** (설계 결정). 아래 Phase 1 이후는 계획이며, `DC-53`~`DC-59`가 확정되면 범위와 파일을 고친다.
- 공통 게이트(각 구현 Phase 종료 시): `pnpm build`, 라우터 테스트 두 코어(`pnpm test:router`), `pnpm size`, 변경한 파일의 prettier·eslint. Node 22 컨테이너에서는 pnpm에 `pnpm_config_runtime_on_fail=ignore`가 필요하다.

## Phase 0 — 설계 결정: in progress

Refs: DC-53, DC-54, DC-55, DC-56, DC-57, DC-58, DC-59

- [x] 이슈 #176과 `lithent/agent`·`@lithent/router` 공개 API 조사 ([DESIGN §1](./DESIGN.md#1-조사한-현재-동작-2026-12-17-2368a8c)).
- [x] 문서 4종 초안 작성, 라우터 문서 안내에 연결.
- [x] `DC-53` 확정(2026-12-17): 컴포넌트 `<RouterAgent />`, `@lithent/router/agent`.
- [x] `DC-54` 확정(2026-12-17): 라우터 0.6.0에서 peer `lithent ^1.29.0`.
- [x] `DC-55` 확정(2026-12-21): 상태 `router`, 기본은 URL과 라우터 동작의 값만, `loaderData`·`actionData`는 라우트 `handle.agent`의 고르는 함수로만 공개.
- [x] `DC-56` 확정(2026-12-21): 도구 `navigate`, 입력 `{ to, replace? }`(앱 경로), 형식·최종 URL 두 단계 검사, 결과는 이동 뒤 상태.
- [x] `DC-57` 확정(2026-12-21): `handle.agent.actions`, 매치된 동안만 등록, fetcher 제출, 기본 `confirm: true`, 결과는 고른 `actionData`와 이후 상태.
- [x] `DC-58` 확정(2026-12-21): 템플릿은 라우터 0.6.0 발행 뒤 별도 PR(Phase 9), 코파일럿 요청은 템플릿 서버가 보내고 키는 서버 `.env`에만.
- [ ] `DC-59`를 확정하고 각 문서에 기록.

- 진입 조건: 없음.
- 종료 조건: 모든 `DC`가 확정되고 Phase 1~9의 범위·파일·검증이 결정에 맞게 갱신됨. Phase 9(템플릿)는 라우터 발행 뒤 별도 PR이다.

## Phase 1 — 진입점 골격과 상태 공개: planned

Refs: RQ-43, RQ-45, RQ-46, RQ-47, DC-53, DC-54, DC-55, M-30

- [ ] `packages/router/package.json`의 peer `lithent`를 `^1.29.0`으로 올림(`DC-54`).
- [ ] 새 진입점 `@lithent/router/agent`와 `<RouterAgent router? bridge? scopeId? />`(`DC-53`), package exports·빌드·타입 선언(`.d.ts`/`.d.cts`).
- [ ] 루트 `Layout`에 둔 `<RouterAgent />`가 SSR 렌더와 hydration에서 화면을 바꾸지 않고 서버에서는 아무것도 등록하지 않음을 테스트.
- [ ] 상태 `router`(`scopeId`가 있으면 `${scopeId}__router`)로 [DESIGN의 `RouterAgentState`](./DESIGN.md#2-결정-목록)를 공개하고 라우터 상태가 바뀔 때 알림(`DC-55`). `location`은 basename을 뺀 앱 경로, 첫 로드 전 `navigation`은 `'loading'`.
- [ ] `handle.agent.loaderData`·`actionData` 고르는 함수와 `RouterAgentHandle` 타입. 함수가 아닌 값은 무시, 결과는 라우트와 데이터 참조별로 기억, 실패한 필드만 `{ __agentStateError }`와 한 번 경고.
- [ ] 단위 테스트(두 코어): 기본 공개 필드, `location.state`·오류 내용·고르지 않은 데이터가 나오지 않음, 고르는 함수 결과만 노출, 같은 데이터로 다시 부르지 않음, 실패 격리, 갱신 시점, 해제 뒤 상태 제거.

- 진입 조건: Phase 0 완료.
- 기준 테스트: 기존 `pnpm test:router` 전부 통과(회귀 없음).
- 종료 조건: 새 테스트 통과, `ROUTER_TYPICAL` 크기 불변.

## Phase 2 — 이동 도구: planned

Refs: RQ-44, RQ-45, DC-56, M-31

- [ ] `navigate` 도구 등록(`scopeId`가 있으면 `${scopeId}__navigate`), 입력 `{ to: String(필수), replace: Boolean }`, 라우트 패턴 목록을 넣은 설명(`DC-56`).
- [ ] 경로 검사 두 단계: 형식(`/` 하나로 시작, 역슬래시·ASCII 제어 문자·`.`·`..` 세그먼트 거부)과 최종 URL(같은 origin, `basename` 안).
- [ ] 결과: 이동이 끝난 뒤의 `RouterAgentState`. 차단기로 이동이 시작되지 않으면 `EXECUTION_ERROR`.
- [ ] 단위 테스트(두 코어): 성공과 `replace`, `to` 누락·타입 오류(`INVALID_PARAMS`), 거부된 경로(`//host`, `http:`, 상대 경로, `\`, 줄바꿈·탭, `/../`, basename 밖)는 `EXECUTION_ERROR`이고 위치가 그대로, 없는 경로는 `errors`에 404, 차단기, 끼어든 이동, 설명의 패턴 목록.

- 진입 조건: Phase 1 완료.
- 종료 조건: 새 테스트 통과, 공통 게이트 통과.

## Phase 3 — action 도구와 승인: planned

Refs: RQ-44, RQ-45, DC-57, M-32

- [ ] `RouterAgentAction` 타입과 `handle.agent.actions` 읽기, 매치된 라우트마다 key 있는 자식 컴포넌트에서 `agentAction` 등록·해제(`DC-57`).
- [ ] 이름 규칙 검사, action 없음·`findActionMatch`로 닿지 않는 라우트는 경고하고 건너뜀, index 라우트의 `?index`.
- [ ] `params` → 폼 필드 변환(배열은 여러 필드, 객체 항목은 `EXECUTION_ERROR`), `fields`가 마지막에 덮어씀, `method` 기본 `'post'`.
- [ ] fetcher 제출, 기본 `confirm: true`와 `confirm: false`·함수, 결과 `{ actionData?, state }`, 오류는 status만 담은 `EXECUTION_ERROR`.
- [ ] 제출 도중 라우트가 매치에서 빠져도 호출이 결과나 `EXECUTION_ERROR`로 끝나도록 fetcher 소유 위치를 정함.
- [ ] 단위 테스트(두 코어): 매치에 따른 등록·해제, 승인·거절(`REJECTED`, 서버 action 미실행), `confirm: false`, 사람의 폼 제출은 묻지 않음, 입력 변환과 `fields` 덮어쓰기, `actionData` 고르기, action 오류, 리다이렉트, 제출 도중 이탈, 이름 충돌.

- 진입 조건: Phase 2 완료.
- 종료 조건: 새 테스트 통과, 공통 게이트 통과.

## Phase 4 — isolated·해제·SSR·배포 형식: planned

Refs: RQ-46, RQ-47, DC-53, DC-59, M-33, M-35

- [ ] isolated 라우터 두 개를 각자의 브리지에 연결, 해제·라우터 폐기 때 정리.
- [ ] SSR/Node import 안전성, 새 진입점의 크기 예산 등재(`pnpm size`), `verify:release` 공개 경로 추가.

- 진입 조건: Phase 3 완료.
- 종료 조건: `pnpm size`·`verify:release` 통과.

## Phase 5 — 문서와 스킬: planned

Refs: RQ-43, RQ-44, RQ-45, RQ-46

- [ ] `packages/router/README.md`, 문서 사이트 라우터 가이드(EN/KO), `skills/lithent/reference/router.md`, `CHANGELOG.md`.

- 진입 조건: Phase 4 완료.
- 종료 조건: 문서의 예제가 실제 API로 컴파일됨.

## Phase 6 — Test Hardening: planned

Refs: RQ-45, RQ-46, RQ-47, RQ-48

- [ ] 보안 경계(허용하지 않은 데이터 누출, 승인 우회, 경로 탈출), 경계값, 구독·등록 누수를 두 코어에서 검사.
- [ ] 핵심 분기에 대한 변이 검사(조건을 바꾸면 테스트가 실패하는지).

- 진입 조건: Phase 1~5 완료.
- 종료 조건: 하드닝 테스트 통과, 찾은 결함 수정.

## Phase 7 — Integration Test: planned

Refs: RQ-48, M-30, M-31, M-32, M-33, M-35

- [ ] Playwright E2E(base·concurrent): 상태 공개, WebMCP 도구로 이동·action 호출, 승인 모달, isolated.
- [ ] 저장소 전체 게이트: `pnpm build`, `pnpm test:dual`, `pnpm test:toolchain`, `pnpm size`, `pnpm verify:concurrent`, `pnpm verify:release`, `pnpm test:e2e`.

- 진입 조건: Phase 6 완료.
- 종료 조건: 모든 게이트 통과, 수동 검증 항목 결과 기록.

## Phase 8 — 릴리스 준비: planned

Refs: DC-54, DC-59

- [ ] 버전 반영, `CHANGELOG.md`·`RELEASING.md`, PR.

- 진입 조건: Phase 7 완료.
- 종료 조건: `@lithent/router` 0.6.0 발행과 발행 기록.

## Phase 9 — `agent-app` 템플릿 (라우터 0.6.0 발행 뒤 별도 PR): planned

Refs: RQ-49, DC-54, DC-58, M-34

- [ ] `createLithent/express`를 바탕으로 `createLithent/agent`: `@lithent/router ^0.6.0`, `lithent ^1.29.0`, 루트 `Layout`의 `<RouterAgent />`와 `connectWebMCP`, 라우트 `handle.agent`, 승인 모달.
- [ ] 코파일럿: `Cmd+K` 패널, 서버 경로 `/api/copilot`(OpenAI 호환 Chat Completions·Anthropic Messages를 `fetch`로), `.env.example`과 `.env` 무시, 키 없을 때 안내, 도구 호출 반복 상한.
- [ ] `/api/copilot` 앞의 `authorize(req)`: 개발 모드에서만 통과, 운영 모드는 `COPILOT_ALLOW_PRODUCTION=1`이 없으면 403과 안내. 주석과 README에 인증을 넣을 자리라고 적음(`DC-58`).
- [ ] 같은 PR에서 `createLithent/{basic,express}`의 `lithent ^1.29.0`, `@lithent/router ^0.6.0` 상향(`DC-54`).
- [ ] CLI: `createLithent/index.ts` 템플릿 이름 `agent`, 도움말, `cli.test.mjs`, `create-lithent` 0.6.0 발행 준비.
- [ ] 검증: `check-scaffold`(base·concurrent), 작업 공간 밖 설치·빌드·SSR 응답, 브라우저에 키가 없음(네트워크·저장소), M-34.

- 진입 조건: Phase 8 완료(`@lithent/router` 0.6.0 npm 발행).
- 종료 조건: 템플릿 PR 병합, `create-lithent` 발행 기록.

## Handoff

- 기준 커밋: `2368a8c` (`main`).
- 완료: 이슈·API 조사, 문서 4종 초안, `DC-53`~`DC-58` 확정(Phase 0 일부).
- 다음 단계: `DC-59`(크기 예산과 릴리스)를 사용자와 확정.
- 블로커: 없음.
