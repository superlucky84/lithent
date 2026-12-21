# DESIGN — Router ↔ Agent 연결 (#176)

[라우터 문서](../router/README.md) · [요구사항](./REQUIREMENTS.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 상태: **설계 중** — `DC-53`·`DC-54` 확정(2026-12-17), `DC-55`~`DC-58` 확정(2026-12-21). `DC-59`는 `TBD`. 결정은 하나씩 사용자와 확정하고, 확정한 결정과 근거를 이 문서와 영향을 받는 문서에 함께 기록한다.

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

- [x] **DC-53 (확정 — 사용자, 2026-12-17, RQ-43·44·46·47, M-30~33) 어댑터는 컴포넌트 `<RouterAgent />`, 진입점 `@lithent/router/agent`**
  - **확정안**: 공개 `agentAction`·`agentState`만으로 만든 컴포넌트다. `lithent`·`lithent/agent`는 바꾸지 않는다.
    - **배치**: `RouterProvider`는 children을 받지 않고 라우트만 그린다(`packages/router/src/components.tsx`). 그래서 `<RouterProvider>`의 자식으로 두면 마운트되지 않는다. 표준 배치는 루트 라우트의 `Layout` 안이다(`<ScrollRestoration />`·`<Scripts />` 옆). SSR 템플릿은 `<html>` 전체를 hydration하므로(`createLithent/express/src/entry.client.tsx`) 형제로 둘 자리가 없고, `Layout`에 두면 라우트 전환과 오류 화면에서도 계속 마운트되어 있다.
    - **라우터와 브리지 선택**: `router` prop을 우선하고, 없으면 현재 라우터를 쓴다(`RouterDevtools`와 같은 규칙). isolated 라우터는 `router` prop으로 넘긴다. 브리지는 `bridge` prop, 가장 가까운 `AgentScope`, `defaultAgentBridge` 순이다(`lithent/agent`의 규칙 그대로). 여러 라우터를 한 브리지에 연결할 때 이름 충돌을 막는 `scopeId` prop을 둔다.
    - **수명**: 등록은 마운트 때(`mountCallback`), 해제는 언마운트 때 자동이다. `renderToString`은 `mountCallback`을 실행하지 않으므로 서버에서는 아무것도 등록하지 않는다. 라우터 구독도 `mountCallback` 안에서만 한다.
    - **동적 도구**: 현재 매치에 따라 바뀌는 도구(예: 라우트 action)는 `<RouterAgent />`가 그리는 key 있는 자식 컴포넌트(화면에 아무것도 그리지 않음)의 mounter에서 `agentAction`으로 등록한다. 매치에서 빠지면 자식이 언마운트되며 해제된다. 구체적인 도구 목록은 `DC-56`·`DC-57`에서 정한다.
    - **렌더 비용**: 라우터 구독에 따른 다시 그리기는 `<RouterAgent />` 안에서만 일어나고 `Layout`을 다시 그리지 않는다.
  - **근거**:
    - `lithent/agent`에 컴포넌트 밖 등록 API를 공개할 필요가 없어 `lithent` 릴리스·`lithent/agent` 크기(여유 113 B)·내부 레지스트리 캡슐화에 영향이 없다.
    - 해제가 컴포넌트 수명에 묶여 누락될 수 없다.
    - 기존 선택 진입점 `RouterDevtools`와 사용법이 같다.
  - **버린 대안**:
    - B. 함수 `connectRouterAgent(router, bridge)`: `lithent/agent`에 새 공개 API, `lithent` minor 릴리스, `lithent` peer 상향이 필요하고 해제를 앱이 직접 관리해야 한다.
    - C1. 훅 `useRouterAgent()`(루트 컴포넌트 mounter에서 호출): 자식을 그릴 수 없어 매치에 따라 도구를 등록·해제할 수 없고, 구독에 따른 다시 그리기가 호출한 컴포넌트 전체에 미친다.
  - **나중 확장(C2)**: DOM 없는 연결이 실제로 필요해지면 `lithent/agent`의 minor 릴리스에서 컴포넌트 밖 등록 API를 열고 `connectRouterAgent`를 하위 호환으로 추가할 수 있다. 이번 범위에는 넣지 않는다.
  - **검증**: M-30(상태 공개), M-31·M-32(도구), M-33(isolated·해제·SSR).
- [x] **DC-54 (확정 — 사용자, 2026-12-17, RQ-47, M-35) 라우터 전체의 `lithent` peer를 `^1.29.0`으로 올린다**
  - **확정안**: 새 진입점을 담는 라우터 릴리스(`DC-59`, 0.6.0 예정)에서 `packages/router/package.json`의 `peerDependencies.lithent`를 `^1.28.0` → `^1.29.0`으로 올린다. `@lithent/router/agent`는 `lithent/agent`를 직접 import한다.
  - **근거**: `lithent/agent`는 1.29.0부터 있다. peer를 그대로 두면 `lithent` 1.28.x 앱이 새 진입점을 import할 때 빌드가 실패하는데, 이를 문서의 주의사항으로만 막는 것은 항상 정확한 API 방침에 어긋난다. 1.29.x는 1.28에서 기능만 더한 minor라 사용자가 함께 올리는 부담이 작다.
  - **영향**:
    - `lithent` 1.28.x 앱이 라우터 0.6.0으로 올리면 peer 경고가 나므로 `lithent`도 1.29 이상으로 올려야 한다(`CHANGELOG.md`에 적는다).
    - `createLithent/{basic,express}`의 `lithent ^1.28.0`은 새 설치에서 이미 1.29.x를 받는다. 라우터 0.6.0 발행 뒤(`DC-17` 순서) 템플릿의 `lithent` 범위를 `^1.29.0`, `@lithent/router`를 `^0.6.0`으로 맞춘다.
    - 발행 전 검사(`verify:release`, `verify-plan-consumers`)가 새 peer 범위로 설치되는지 확인한다.
  - **버린 대안**:
    - peer를 `^1.28.0`으로 두고 agent 진입점만 1.29 이상이 필요하다고 문서에 적기: 주의사항이 남고 어기면 빌드 오류로만 드러난다.
    - 새 진입점이 `lithent/agent`를 import하지 않고 `agentAction`·`agentState`를 prop으로 넘겨받기: 사용법이 어색하고 앱이 매번 넘겨야 한다.
- [x] **DC-55 (확정 — 사용자, 2026-12-21, RQ-43·45, M-30) 기본은 URL과 라우터 동작에서 나오는 값만, `loaderData`·`actionData`는 라우트 `handle.agent`의 고르는 함수로만 공개한다**

  - **확정안**:

    - **상태 이름**: `router` 하나로 등록한다. `scopeId`가 있으면 `lithent/agent`의 규칙대로 `${scopeId}__router`가 된다.
    - **기본 공개 필드**: 에이전트가 주소창과 화면에서 이미 알 수 있는 값만 둔다.

      ```ts
      type RouterAgentState = {
        /** 앱 경로: basename을 뺀 값. 이동 도구(DC-56)가 같은 형태를 받는다. */
        location: { pathname: string; search: string; hash: string };
        /** 가장 깊은 매치의 params. */
        params: Record<string, string | undefined>;
        /** 첫 위치의 loader가 끝나기 전(`initialized: false`)에는 'loading'. */
        navigation: 'idle' | 'loading' | 'submitting';
        /** 바깥 라우트부터 현재 매치 순서. */
        matches: Array<{
          id: string;
          /** `validateSearch` 결과. 그 함수가 있는 라우트에만 있다. */
          search?: unknown;
          /** `handle.agent.loaderData`가 고른 값. */
          loaderData?: unknown;
          /** `handle.agent.actionData`가 고른 값. */
          actionData?: unknown;
        }>;
        /** 오류 화면을 그리는 라우트. 오류 내용은 넣지 않고, `ErrorResponse`면 status만 넣는다. */
        errors: Array<{ id: string; status?: number }>;
      };
      ```

    - **공개하지 않는 값**: `location.state`(앱 내부 값이고 JSON이 아닐 수 있다), 오류 객체와 메시지(서버 정보가 섞일 수 있다), `handle.agent`가 고르지 않은 `loaderData`·`actionData`, `navigation`의 제출 데이터(`formData`).
    - **허용 방식**: 라우트의 `handle.agent`에 고르는 함수를 둔다. 프레임워크 모드에서는 라우트 모듈의 `export const handle`에 그대로 쓴다(`split-route`가 `handle`을 클라이언트 번들에 남긴다).

      ```ts
      import type { RouterAgentHandle } from '@lithent/router/agent';

      export const handle = {
        agent: {
          loaderData: d => ({ title: d.title, count: d.items.length }),
          actionData: d => ({ ok: d.ok }),
        } satisfies RouterAgentHandle<LoaderData, ActionData>,
      };
      ```

      - 함수만 받는다. `handle`이 객체가 아니거나 `agent`·각 필드가 함수가 아니면 그 값은 공개하지 않는다.
      - 함수는 현재 매치에 있는 라우트에서, 그 라우트의 데이터가 있을 때만 부른다. `undefined`를 돌려주면 필드를 넣지 않는다.
      - 결과는 라우트와 데이터 참조별로 기억한다. 같은 데이터로는 함수를 다시 부르지 않는다.
      - 고르는 함수는 에이전트에게 보이는 범위만 줄인다. 브라우저로 보내는 데이터는 지금처럼 loader가 정한다(문서에 적는다).

    - **JSON 처리**: `lithent/agent`와 같은 JSON 규칙을 쓴다(`bigint`는 문자열, `undefined`·함수는 빠지고 `Date`는 문자열). 고르는 함수가 예외를 던지거나 결과를 JSON으로 만들 수 없으면 그 필드만 `{ __agentStateError: message }`로 바꾸고 라우트·필드마다 한 번 경고한다. 나머지 필드와 다른 라우트는 그대로 공개한다(`lithent/agent` DC-12와 같은 형태를 필드 단위로 적용).
    - **갱신 시점**: 라우터 상태가 바뀔 때(이동 시작·완료, 재검증, action 결과, 오류)마다 `<RouterAgent />`가 변경을 알린다. JSON이 같으면 `lithent/agent`가 변경으로 치지 않는다.

  - **근거**:
    - 공개 여부를 데이터를 만드는 라우트 옆에서 정하므로, 라우트를 옮기거나 이름을 바꿔도 설정이 어긋나지 않는다.
    - 고르는 함수는 이름 바꾸기, 개수만 보이기, 중첩 값 일부 고르기를 모두 표현하고, 라우트의 데이터 타입으로 검사된다.
    - 기본 공개 필드는 URL과 라우터 동작에서만 나오므로 앱이 아무것도 설정하지 않아도 데이터가 새지 않는다(RQ-45).
    - 이미 있는 `handle`을 쓰므로 라우트 타입, vite 플러그인, `split-route`를 바꾸지 않는다.
  - **버린 대안**:
    - B. `<RouterAgent data={{ 'routes/recipes': d => ... }} />`처럼 라우트 id를 키로 한 중앙 설정: 프레임워크 모드의 id는 파일 이름에서 만들어져 파일을 옮기면 키가 조용히 어긋난다.
    - C. 공개할 필드 이름 목록: 계산한 값이나 중첩 값 일부를 표현할 수 없고, 상위 필드 이름 하나로 그 아래 전체가 공개되기 쉽다.
    - 라우트 모듈의 별도 export(`export const agent`): vite 플러그인과 `split-route`가 그 export를 라우트 객체와 클라이언트 번들에 옮기도록 바꿔야 한다.
  - **검증**: M-30.

- [x] **DC-56 (확정 — 사용자, 2026-12-21, RQ-44·45, M-31) 이동 도구 `navigate`는 앱 경로 문자열 `to`와 `replace`만 받는다**
  - **확정안**:
    - **이름**: `navigate`. `scopeId`가 있으면 `${scopeId}__navigate`(`lithent/agent` 규칙, 이름 규칙 `^[a-zA-Z0-9_-]+$` 안).
    - **입력**: `{ to: string; replace?: boolean }`. `to`는 `/`로 시작하는 앱 경로(`basename`을 뺀 경로, search·hash 포함)로, `DC-55` 상태의 `location`과 같은 형태다. `state`·`preventScrollReset`·`viewTransition` 같은 화면용 옵션은 받지 않는다. `confirm`은 걸지 않는다(이동은 데이터를 바꾸지 않는다, RQ-45).
    - **설명**: 도구 설명(영어)에 입력 형태와, `router.routes`에서 만든 라우트 패턴 목록(예: `/`, `/recipes`, `/recipes/:id`)을 넣는다. 경로 없는 레이아웃 라우트는 빼고, index 라우트는 부모 경로로 적는다. 라우트 트리는 처음부터 정해져 있으므로(`lazy`는 자식을 더하지 않는다) 마운트 때 한 번 만든다.
    - **경로 검사**: 두 단계 모두 통과해야 이동한다.
      1. 형식: `/` 하나로 시작해야 한다(`//`·상대 경로·`http:` 등은 거부). 역슬래시, ASCII 제어 문자(줄바꿈·탭 포함, 브라우저가 URL에서 지워 `/\n/evil.com`이 `//evil.com`이 된다), 경로의 `.`·`..` 세그먼트(`basename`이 `/app`일 때 `/../other`가 브라우저에서 `/other`가 된다)는 거부한다.
      2. 최종 URL: `router.createHref(to)`를 현재 origin 기준으로 해석한 URL이 같은 origin이고 `basename` 안인지 확인한다.
    - **오류 코드**: `to`가 없거나 문자열이 아니면 브리지가 `INVALID_PARAMS`를 돌려준다. 경로 검사 실패는 `EXECUTION_ERROR`이고 메시지에 이유를 적는다. `lithent/agent`는 도구 함수가 `INVALID_PARAMS`를 돌려주는 공개 방법이 없고, 그 방법을 열려면 코어 무수정 제약(REQUIREMENTS §2-1)을 깨고 `lithent`를 릴리스해야 한다.
    - **결과**: `router.navigate`가 끝난 뒤(loader 완료)의 `RouterAgentState`(`DC-55`와 같은 공개 규칙)를 돌려준다. 404 같은 오류 화면은 그 안의 `errors`로 알 수 있다. 다른 이동이 끼어들면 라우터가 실제로 도착한 위치를 그대로 돌려준다.
    - **차단기**: `useBlocker`가 이동을 막으면 라우터는 이동 없이 조용히 끝난다. 이동이 시작되지 않았으면(위치가 그대로) `EXECUTION_ERROR`로 막혔다고 돌려준다.
  - **근거**:
    - 에이전트가 상태에서 읽은 경로를 그대로 넘길 수 있고, 언어 모델이 다루기 쉬운 형태다.
    - 보안 경계는 외부 주소와 앱 밖 경로이고, 두 단계 검사로 막는다. 등록되지 않은 경로는 404 화면으로 끝나 보안 문제가 아니며 결과의 `errors`로 드러난다.
    - 코드가 가장 작다(`DC-59` 예산).
  - **버린 대안**:
    - B. 라우트 패턴과 params(`{ route: '/recipes/:id', params }`): 등록된 라우트로만 가지만, 에이전트가 상태의 경로를 패턴과 params로 나눠야 하고 `*`·선택 세그먼트와 패턴 목록 스키마 때문에 코드가 늘어난다.
    - C. A와 B를 모두 받기: 같은 일을 하는 방법이 둘이 되고 코드가 가장 크다.
  - **검증**: M-31.
- [x] **DC-57 (확정 — 사용자, 2026-12-21, RQ-44·45, M-32) action 도구는 라우트 `handle.agent.actions`로 밝히고, 매치된 동안만 등록하고, fetcher로 제출하고, 기본으로 승인을 거친다**

  - **확정안**:

    - **선언**: 라우트의 `handle.agent.actions`에 도구 이름을 키로 적는다(`DC-55`의 `handle.agent`와 같은 자리).

      ```ts
      import type { RouterAgentHandle } from '@lithent/router/agent';

      export const handle = {
        agent: {
          actions: {
            add_recipe: {
              description: 'Add a recipe',
              params: { title: { type: String, required: true } },
            },
            delete_recipe: {
              description: 'Delete this recipe',
              method: 'delete',
              fields: { intent: 'delete' },
            },
          },
          actionData: d => ({ ok: d.ok }),
        } satisfies RouterAgentHandle<LoaderData, ActionData>,
      };
      ```

      ```ts
      type RouterAgentAction = {
        description: string;
        /** `lithent/agent`의 ParamSpec. Object 타입은 받지 않는다(폼 필드로 정확히 옮길 수 없다). */
        params?: ParamSpec;
        /** 고정 폼 필드. 한 action이 여러 일을 `intent` 같은 필드로 나누는 패턴용. */
        fields?: Record<string, string>;
        /** 기본 'post'. 'get'은 받지 않는다(GET 제출은 이동이다). */
        method?: 'post' | 'put' | 'patch' | 'delete';
        /** 기본 true. `false`를 적어야만 승인 없이 실행된다. 함수면 그 함수가 결정한다. */
        confirm?: boolean | ActionConfirmHandler;
      };
      ```

    - **이름**: 키가 도구 이름이다. `scopeId`가 있으면 `${scopeId}__이름`이다. 프레임워크 모드의 라우트 id(`routes/recipes.$id`)는 도구 이름 규칙(`^[a-zA-Z0-9_-]+$`)에 맞지 않아 자동 이름은 만들지 않는다. 규칙에 맞지 않는 이름은 경고하고 등록하지 않는다. 함께 매치되는 라우트끼리나 `navigate`와 이름이 겹치면 `lithent/agent`의 이름 충돌 규칙(`onConflict`)을 따른다.
    - **등록 시점**: 그 라우트가 현재 매치에 있는 동안만 도구로 둔다. `<RouterAgent />`가 그리는 key 있는 자식 컴포넌트(화면에 아무것도 그리지 않음)의 mounter에서 `agentAction`으로 등록하고, 매치에서 빠지면 해제된다(`DC-53`). 프레임워크 모드의 라우트 모듈은 `lazy: () => import()`라 매치되지 않은 라우트의 `handle`은 아직 없으므로, 매치와 상관없이 늘 등록하는 방식은 모든 모듈을 미리 불러오지 않고는 정확할 수 없다.
    - **제출 대상**: 그 매치의 `pathname`(index 라우트면 `?index`를 붙임)으로 보낸다. 라우트 params는 현재 URL에서 오므로 에이전트가 넘기지 않는다. 라우트에 action(`action`·`clientAction`·`hasServerAction`)이 없거나, 라우터의 action 선택 규칙(`findActionMatch`)으로 그 주소가 이 라우트의 action에 닿지 않으면 경고하고 등록하지 않는다.
    - **입력 변환**: 브리지가 `params`를 검사한 값을 폼 필드로 바꾼다(라우터 제출은 폼 데이터만 보낸다). 문자열은 그대로, 숫자·불리언은 `String()`, 배열은 같은 이름의 필드 여러 개로 바꾼다. 배열 항목이 문자열·숫자·불리언이 아니면 `EXECUTION_ERROR`다. `fields`는 마지막에 덮어써서 에이전트가 바꿀 수 없다.
    - **제출 방식**: fetcher로 제출한다. 화면을 이동하지 않고 action을 부르며, 끝나면 라우터가 페이지 데이터를 다시 읽는다. action이 리다이렉트하면 라우터가 이동한다.
    - **승인**: 모든 action 도구는 데이터를 바꾸는 요청이므로 기본 `confirm: true`다(RQ-45). 승인은 `lithent/agent`의 흐름 그대로 에이전트의 `callTool`에만 적용되고, 사람의 폼 제출은 지금처럼 묻지 않는다. 거절하면 제출하지 않고 `REJECTED`가 돌아온다.
    - **결과**: 성공하면 `{ actionData?, state }`를 돌려준다. `actionData`는 `DC-55`의 `handle.agent.actionData`가 고른 값이고, 고르는 함수가 없으면 넣지 않는다. `state`는 재검증과 리다이렉트 이동이 끝난 뒤의 `RouterAgentState`다. action이 오류를 던져 오류 화면이 뜨면 `EXECUTION_ERROR`이고, 메시지에는 오류 내용 대신 실패했다는 것과 `ErrorResponse`의 status만 적는다(`DC-55`와 같은 이유).
    - **정확한 끝맺음**: 도구 호출은 결과나 `EXECUTION_ERROR` 중 하나로 반드시 끝난다. 제출 도중 라우트가 매치에서 빠져도 끝나지 않고 남지 않게 한다(fetcher를 어느 컴포넌트가 가질지는 Phase 3에서 정하고 테스트한다. 지금 fetcher는 가진 컴포넌트가 언마운트되면 요청을 중단한다).

  - **근거**:
    - 도구가 사람이 지금 화면에서 할 수 있는 일과 같고, 라우트 params를 에이전트가 넘길 필요가 없다.
    - 공개 여부를 action을 가진 라우트 옆에서 정한다(`DC-55`와 같은 이유).
    - fetcher 제출이면 action의 반환값을 도구 결과로 바로 돌려줄 수 있다.
    - 승인을 끄려면 라우트마다 `confirm: false`를 적어야 해서 기본값이 안전하다.
  - **버린 대안**:
    - B. 화면을 이동하는 제출(`submit`): action의 반환값이 이동한 페이지의 상태로만 남고, 리다이렉트하면 에이전트가 결과를 직접 받지 못한다.
    - C. 매치와 상관없이 모든 라우트의 action을 늘 등록: 프레임워크 모드에서는 매치되지 않은 라우트의 `handle`이 없어 정확할 수 없고, 에이전트가 URL params까지 넘겨야 한다.
    - 메서드에 따라 승인 기본값을 다르게(예: `DELETE`만): action 요청은 모두 데이터를 바꾸므로 나눌 근거가 없다.
  - **검증**: M-32.

- [x] **DC-58 (확정 — 사용자, 2026-12-21, RQ-49, M-34) `agent-app` 템플릿은 라우터 0.6.0 발행 뒤 별도 PR로 만들고, 코파일럿의 모델 요청은 템플릿 서버가 보내며 키는 서버 `.env`에만 둔다**
  - **확정안**:
    - **시점**: 어댑터(Phase 1~8)를 `@lithent/router` 0.6.0으로 먼저 발행한다. 템플릿은 그 뒤 별도 PR(IMPLEMENT Phase 9)로 만든다. 템플릿은 GitHub `main`에서 바로 내려받으므로 라우터 `DC-17`의 순서(라우터 npm 발행 → 템플릿 병합)를 따른다.
    - **기반**: `createLithent/express`(SSR)를 바탕으로 새 폴더 `createLithent/agent`를 만든다. 의존성은 `@lithent/router ^0.6.0`, `lithent ^1.29.0`(`DC-54`)이다. 기존 레시피 화면에 다음을 더한다.
      - 루트 `Layout`의 `<RouterAgent />`와 `connectWebMCP`
      - 라우트마다 `handle.agent`(`DC-55`의 고르는 함수, `DC-57`의 `actions`)
      - `setConfirmHandler`로 띄우는 승인 모달
    - **코파일럿**: `Cmd+K` 패널. 모델 요청은 템플릿의 Express 서버 경로(`/api/copilot`)가 보낸다.
      - 공급자 형식·주소·모델·키는 서버의 `.env`에서 읽는다. `.env.example`만 저장소에 두고 `.env`는 무시 목록에 넣는다. 브라우저에는 키가 가지 않는다(브라우저 저장소도 쓰지 않는다).
      - 지원 형식은 OpenAI 호환 Chat Completions(OpenAI, Ollama `/v1` 등)와 Anthropic Messages 두 가지다. 공급자 SDK 없이 `fetch`로 보낸다(REQUIREMENTS §2-4).
      - 도구 목록은 `bridge.listTools()`, 현재 상태는 `bridge.getState()`에서 만들어 서버로 보낸다. 모델이 돌려준 도구 호출은 브라우저가 `bridge.callTool`로 실행하므로 승인 모달이 사람 앞에서 뜬다. 결과를 다시 서버로 보내는 반복에는 횟수 상한을 둔다.
      - 키가 없으면 패널이 설정 방법을 보여 준다.
    - **CLI**: `createLithent/index.ts`의 템플릿 이름에 `agent`를 더하고 `create-lithent`를 minor(0.5.0 → 0.6.0)로 발행한다. 이름 목록이 CLI 코드에 있어 발행 없이는 고르는 목록에 나오지 않는다.
    - **엔드포인트 보호**(사용자 확정, 2026-12-21): 공개 배포에서 `/api/copilot`을 누구나 부르면 템플릿 주인의 키로 요금이 나간다. 배포한 앱의 인증은 앱 개발자의 몫이므로 템플릿은 로그인을 만들지 않는다.
      - `/api/copilot` 앞에 `authorize(req)` 함수 하나를 두고, 주석과 README에 "배포하려면 여기에 앱의 인증을 넣는다"고 적는다(CopilotKit 런타임의 `onRequest` 훅과 같은 방식).
      - 기본 `authorize`는 개발 모드에서만 통과시킨다. 운영 모드(`NODE_ENV=production`)에서는 `.env`에 `COPILOT_ALLOW_PRODUCTION=1`이 없으면 모델을 부르지 않고 403과 README 안내를 돌려준다. 그대로 배포해도 요금이 나가지 않게 막는 안전장치다.
      - 버린 대안: 라우터 쿠키 세션으로 만든 로그인(앱마다 인증 방식이 달라 결국 바꿔야 하고, 템플릿이 커진다), 보호 없이 문서로만 안내(그대로 배포하면 요금이 나간다).
  - **근거**:
    - DC-17 순서 때문에 템플릿은 어차피 라우터 발행 뒤에야 병합할 수 있다. 같은 PR에 넣으면 PR만 커지고 병합은 나눠야 한다.
    - 키를 서버에 두면 XSS로 키가 새지 않고, 공급자마다 다른 브라우저 직접 호출 조건(CORS, Anthropic의 별도 헤더, Ollama의 `OLLAMA_ORIGINS`)을 피한다. SSR 템플릿이라 서버가 이미 있다.
    - 도구 실행을 브라우저에 두면 승인 흐름과 사람·브라우저 에이전트(WebMCP)·코파일럿이 같은 도구를 쓰는 구조(RQ-49)가 그대로 유지된다.
  - **버린 대안**:
    - B. 어댑터와 같은 PR: DC-17 순서를 지키려면 템플릿만 따로 늦게 병합해야 한다.
    - C. 브라우저에서 공급자를 바로 부르고 키를 `localStorage`에 저장: XSS 한 번에 키가 새고, 공급자마다 브라우저 호출 조건이 다르다.
  - **검증**: M-34.
- [ ] **DC-59 (`TBD`, RQ-47, M-35) 크기 예산과 릴리스** — 새 진입점의 Brotli 예산과 `pnpm size` 등재, `@lithent/router` 버전(새 공개 진입점이므로 minor 제안: 0.5.0 → 0.6.0), `verify:release`의 공개 경로 목록.

## 3. 확정 후 채울 절

- 공개 API와 타입 (`DC-53`·`DC-56`·`DC-57`)
- 상태 스냅샷 형식과 갱신 시점 (`DC-55`)
- 승인 흐름과 오류 코드 (`DC-57`, `lithent/agent`의 `ToolCallResult` 재사용)
- isolated·해제·SSR (`DC-53`)
- 템플릿 구조 (`DC-58`)
