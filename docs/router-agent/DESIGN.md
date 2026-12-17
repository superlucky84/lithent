# DESIGN — Router ↔ Agent 연결 (#176)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 상태: **설계 중** — `DC-53`~`DC-59` 모두 `TBD`. 결정은 하나씩 사용자와 확정하고, 확정한 결정과 근거를 이 문서와 영향을 받는 문서에 함께 기록한다.

## 1. 조사한 현재 동작 (2026-12-17, `2368a8c`)

설계 판단의 근거가 되는 사실만 적는다. 모두 코드에서 확인했다.

- `lithent/agent`
  - 도구와 상태는 `agentAction(options)`·`agentState(name, getter, options)`로만 등록한다. 둘 다 **컴포넌트 mounter 안에서만** 등록되고(`agent/src/hooks.tsx`의 `inMounter`), 등록은 `mountCallback`에서, 해제는 언마운트 때 자동으로 된다. mounter 밖에서 부르면 경고하고 아무것도 등록하지 않는다.
  - `AgentBridge`의 공개 메서드는 `listTools`·`getState`·`callTool`·`subscribe`·`setConfirmHandler`·`notifyStateChange`·`dispose`뿐이다. 컴포넌트 밖에서 도구나 상태를 등록하는 공개 API는 없다(내부 레지스트리는 `REG` 심볼 뒤에 숨어 있고 export되지 않는다).
  - `agentAction`은 `bridge` 옵션으로 명시한 브리지, 가장 가까운 `AgentScope`, `defaultAgentBridge` 순으로 브리지를 고른다. `confirm: true`면 `callTool`로 들어온 에이전트 호출만 승인을 거친다. 반환된 함수를 직접 부르면(사람의 UI) 묻지 않는다.
  - `connectWebMCP(bridge)`는 브리지의 `tools-changed`를 따라 WebMCP 도구를 자동으로 맞춘다. 브리지에 등록하면 WebMCP 노출은 추가 코드가 필요 없다.
  - 크기: `lithent/agent` UMD Brotli 2,387 / 2,500 B. `lithent`의 서브패스이므로 바꾸면 `lithent` 릴리스가 필요하다.
- `@lithent/router`
  - `Router` 객체: `state`(`location`, `matches`, `loaderData`, `actionData`, `searchData`, `navigation` 등), `subscribe`, `navigate`, `createHref`, `invalidate`, `routes`, `dispose`. 폼 제출은 `submit(router, target, options)`로 한다.
  - 라우트 객체에 `handle?: unknown`이 있다(앱이 자유롭게 쓰는 메타데이터).
  - 기존 선택 진입점 선례: `@lithent/router/devtools`의 `<RouterDevtools router? />`는 컴포넌트이며, `router` prop을 우선하고 없으면 현재 라우터를 쓴다. isolated 라우터는 `router` prop으로 고른다.
  - `peerDependencies.lithent`는 `^1.28.0`이다. `lithent/agent`는 1.29.0부터 있다.
  - 크기: `ROUTER_TYPICAL` 9,489 / 9,500 B.

## 2. 결정 목록

- [ ] **DC-53 (`TBD`, RQ-43·44·46·47, M-30~33) 어댑터의 형태와 위치**
  - 선택지 A — **컴포넌트** `<RouterAgent />`(가칭)를 `@lithent/router/agent` 진입점에 둔다. `RouterProvider` 안에 놓으면 mounter에서 공개 `agentAction`·`agentState`로 도구와 상태를 등록하고, 언마운트 때 자동으로 해제한다. `router` prop으로 isolated 라우터를, `bridge` prop(또는 `AgentScope`)으로 브리지를 고른다(`RouterDevtools`와 같은 방식).
    - 장점: `lithent/agent`를 바꾸지 않아 `lithent` 릴리스가 필요 없다. 정리가 컴포넌트 수명에 묶여 누락될 수 없다. 이미 있는 진입점(`devtools`)과 같은 사용법이다.
    - 단점: 컴포넌트 트리 안에서만 쓸 수 있다. 등록하는 도구 목록이 마운트 때 정해진다(라우트 설정에서 미리 만들 수 있으므로 지연 로딩 라우트의 메타데이터 처리는 `DC-56`·`DC-57`에서 다룬다).
  - 선택지 B — **함수** `connectRouterAgent(router, bridge, options) => dispose`(이슈의 예시). 컴포넌트 없이 연결하고 반환된 함수로 해제한다.
    - 장점: 컴포넌트 밖(앱 초기화 코드)에서 쓸 수 있고, 이동에 따라 도구를 동적으로 바꾸기 쉽다.
    - 단점: `lithent/agent`에 컴포넌트 밖 등록 API(예: `bridge.registerTool`·`registerState`)를 새로 공개해야 한다. `lithent` minor 릴리스와 `lithent/agent` 크기 증가(여유 113 B)가 따르고, 라우터의 `lithent` peer 범위도 그 버전 이상으로 올라간다. 해제를 앱이 직접 불러야 한다.
  - 제안: A. 근거와 측정은 확정 때 기록한다.
- [ ] **DC-54 (`TBD`, RQ-47) 라우터의 `lithent` peer 범위** — 새 진입점이 `lithent/agent`를 import하면 `lithent >=1.29.0`이 필요하다. 라우터 전체의 peer를 `^1.29.0`으로 올릴지, 진입점이 `lithent/agent`를 import하지 않게 만들지 정한다.
- [ ] **DC-55 (`TBD`, RQ-43·45, M-30) 공개 상태의 범위와 허용 방식** — 기본 공개 필드(`location`·`params`·`search`·`navigation.state`·매치된 라우트 id 등), `loaderData`·`actionData`를 허용하는 위치(라우트 `handle`, 라우트 모듈 export, 어댑터 설정)와 단위(라우트 전체/필드 목록/선택 함수), JSON으로 만들 수 없는 값의 처리.
- [ ] **DC-56 (`TBD`, RQ-44, M-31) 이동 도구의 이름과 입력** — 도구 이름(브리지 이름 규칙 `^[a-zA-Z0-9_-]+$`), 자유 경로 문자열을 받을지 등록된 라우트 패턴과 params만 받을지, 외부 URL·`basename` 밖 경로 거부, `replace` 등 옵션.
- [ ] **DC-57 (`TBD`, RQ-44·45, M-32) action 도구와 승인 정책** — 어떤 라우트 action을 도구로 만들지(허용 목록), 입력 스키마를 어디서 얻을지, 이동 제출(`submit`)과 fetcher 제출 중 무엇을 쓸지, 변경 메서드의 기본 `confirm`과 그 해제 방법, 결과(`actionData`·오류·리다이렉트)를 에이전트에 돌려주는 형태.
- [ ] **DC-58 (`TBD`, RQ-49, M-34) `agent-app` 템플릿의 범위와 시점** — 어댑터와 같은 작업에서 만들지 분리할지, 코파일럿 패널(BYOK, 공급자 호환 엔드포인트)의 범위, `create-lithent` CLI의 템플릿 목록 변경과 `create-lithent` 릴리스 여부, 키 보관 방식(브라우저 저장소 사용 여부)과 보안 안내.
- [ ] **DC-59 (`TBD`, RQ-47, M-35) 크기 예산과 릴리스** — 새 진입점의 Brotli 예산과 `pnpm size` 등재, `@lithent/router` 버전(새 공개 진입점이므로 minor 제안: 0.5.0 → 0.6.0), `verify:release`의 공개 경로 목록.

## 3. 확정 후 채울 절

- 공개 API와 타입 (`DC-53`·`DC-56`·`DC-57`)
- 상태 스냅샷 형식과 갱신 시점 (`DC-55`)
- 승인 흐름과 오류 코드 (`DC-57`, `lithent/agent`의 `ToolCallResult` 재사용)
- isolated·해제·SSR (`DC-53`)
- 템플릿 구조 (`DC-58`)
