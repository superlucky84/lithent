# DESIGN — 공식 라우터 (`@lithent/router`)

- 작성일: 2026-11-26
- 공통 설계와 Phase 0~35의 결정을 유지한다. #171·#172의 설계는 [주제별 문서와 이전 단계 번호](./README.md)에서 확인한다.
- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [IMPLEMENT.md](./IMPLEMENT.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 표기: **확정**은 사용자가 결정했거나 사실에서 나온 것, **제안**은 아직 결정 대기(`TBD`)인 설계다

## 1. 위치 잡기 (DC-1)

RR(8.x)의 **계층, 용어, 데이터 모델**을 따른다. 컴포넌트에서 값을 읽는 쪽만 lithent의 클로저 모델에 맞춘다.
RR의 hook은 렌더할 때마다 다시 호출돼 그 시점의 값을 돌려준다. lithent 컴포넌트는 setup이 한 번만 돌기 때문에, 이름을
같게 두되 setup에서 한 번 호출해 render에서 `.value`로 읽는 반응형 참조를 돌려준다(DC-6).

| RR | lithent | 비고 |
|---|---|---|
| Data mode: `createBrowserRouter`, 라우트 객체 | `createBrowserRouter`, 라우트 객체 | core. 플러그인 없이 동작 |
| Framework mode: `app/routes.ts`, `route`·`index`·`layout`·`prefix` | 같음 (`@lithent/router/routes`) | Vite 플러그인 필요 |
| `@react-router/fs-routes`의 `flatRoutes()` | `@lithent/router/fs-routes`의 `flatRoutes()` | 규칙 동일 (RQ-12) |
| 라우트 모듈 `default`·`loader`·`clientLoader`·`action`·`clientAction`·`ErrorBoundary`·`handle`·`meta`·`links` | 같음 (DC-11·DC-30·DC-31·DC-35 확정, render 오류도 잡음 — §7.4·§18) | |
| 라우트 컴포넌트 props `loaderData`·`actionData`·`params`·`matches`·`search` | 같음 (DC-5·DC-32·DC-35) | RR framework mode의 `Route.ComponentProps` |
| `useParams()`·`useLocation()`·`useActionData()`·`useSubmit()` 등 hook | 같은 이름, setup에서 호출하고 `.value`로 읽음 (DC-6·DC-35) | 이름은 같고 호출 시점이 다르다 |
| `useLoaderData()`·`useRouteError()` | **두지 않는다** — props `loaderData`·`error`, 다른 컴포넌트는 `useRouteLoaderData(id)` (DC-6, RQ-17) | 가장 가까운 라우트를 알아야 하는 읽기 함수는 늦게 마운트될 때 정확할 수 없다 |
| `useNavigation().state` | 같음 | `idle`·`loading`·`submitting` (`formMethod`·`formAction`·`formEncType`·`formData`, DC-35) |
| `redirect()`·`data()`·`isRouteErrorResponse()` | 같음 | |
| `createStaticHandler`·`StaticRouterProvider` | 같음 (`@lithent/router/server`) | SSR GET/POST + `?_data=` 배치/액션 요청(§18.3·§18.7) |
| `<Await>`·`defer`·스트리밍 | 없음 | Suspense 없음 (비목표) |
| `startTransition` 기반 전환 | concurrent 코어의 `deferRender` (DC-9) | base 코어에서는 동기 |

TanStack Router에서는 기능 단위로만 가져온다 — `validateSearch`(search 스키마), `staleTime`/`invalidate()`(loader 캐시), `preloadRoute`/`<Link preload />`(intent preload) 모두 구현됨(DC-32, §18.4).

## 2. 패키지와 진입점 (DC-3 확정)

`packages/router/`, 패키지 이름 `@lithent/router`. 하위 경로:

| 진입점 | 실행 위치 | 내용 |
|---|---|---|
| `@lithent/router` | 브라우저·서버 | `createBrowserRouter`, `createMemoryRouter`, `RouterProvider`, `Outlet`, `Link`, `NavLink`, `use*`, `redirect`, `data`, `isRouteErrorResponse`, 타입 |
| `@lithent/router/server` | 서버 | `createStaticHandler`, `StaticRouterProvider`, `serializeHydrationData`, `routeAssets` |
| `@lithent/router/routes` | Node(빌드) | `route`, `index`, `layout`, `prefix`, `RouteConfig` 타입 |
| `@lithent/router/fs-routes` | Node(빌드) | `flatRoutes()` |
| `@lithent/router/vite` | Node(빌드) | Vite 플러그인 |
| `@lithent/router/node` | 서버(Node) | `toRequest`, `sendResponse` — Node `req`/`res`와 웹 `Request`/`Response` 사이 (DC-16) |
| `@lithent/router/virtual` | 타입만 | `virtual:lithent-router/routes`의 선언 |

- peer: `lithent`(필수), `vite`(선택 — `/vite` 진입점만 사용).
- 별도 패키지로 두는 이유: 0.x로 코어와 따로 버전을 올린다. Node 전용 코드(fs 스캔, Vite 플러그인)를 `lithent` 패키지에
  넣지 않는다. 선례는 `@lithent/lithent-vite`다. 비용은 새 패키지의 신뢰 발행 설정이다(test-utils DC-1이 하위 경로를 고른 이유).

## 3. 라우트 정의

### 3.1 라우트 객체 (data mode)

```ts
type RouteObject = {
  id?: string;                 // 없으면 위치로 만든다 ("0-1-2"). config에서는 파일 경로로 만든다 (§10)
  path?: string;               // 없으면 pathless layout
  index?: boolean;             // children을 가질 수 없다
  caseSensitive?: boolean;     // 기본 false (RR과 같음)
  children?: RouteObject[];
  Component?: TagFunction;
  loader?: LoaderFunction;
  ErrorBoundary?: TagFunction; // 라우트의 오류 화면, props RouteErrorBoundaryProps (DC-11)
  HydrateFallback?: TagFunction; // 첫 로드에서 loader를 기다리는 동안 (DC-21)
  Layout?: TagFunction;        // 루트만: Component·ErrorBoundary·HydrateFallback을 children으로 감싸는 문서 (RR 루트 Layout)
  handle?: unknown;
  lazy?: () => Promise<RouteModule>;
};
```

- 루트 `Layout`(2026-12-02, Phase 9에서 더함): 루트 컴포넌트가 `<html>`을 그리면, 오류 화면으로 바뀔 때 다른 컴포넌트가 새
  `<html>`을 만들어 hydration한 문서 안에 `<html>`이 겹친다(jsdom에서 확인 — `<html>` 안에 `<html>`). RR framework mode의 루트
  `Layout` export처럼 문서(`html`·`head`·`body`)를 `Layout`이 그리고 Component·ErrorBoundary·HydrateFallback은 그 children으로 그려,
  바뀌는 것은 `<body>` 안뿐이다. 루트가 아닌 라우트의 `Layout`은 쓰지 않는다(RR과 같음). 크기 +수 B(보통 앱 조합 5,968B, 같은 작업에서
  matchRoutes의 오류 문구를 라우터의 같은 오류 문구와 맞춰 줄임). 테스트 `src/tests/layout.test.tsx`, 음성 대조 `root-layout`.

```ts
type LoaderFunctionArgs = { params: Params; request: Request };
type LoaderFunction = (args: LoaderFunctionArgs) => unknown | Promise<unknown>;
type Params = Readonly<Record<string, string | undefined>>;
```

### 3.2 라우트 모듈 계약

```ts
// routes/category.tsx
import { mount } from 'lithent';
import { data } from '@lithent/router';
import type { RouteProps, LoaderFunctionArgs } from '@lithent/router';

export const loader = async ({ params }: LoaderFunctionArgs) => {
  const category = getCategory(params.category!);
  if (!category) throw data(null, { status: 404 });
  return { category, recipes: getRecipes(category.id) };
};

export const handle = { title: (d: Awaited<ReturnType<typeof loader>>) => d.category.name };

export default mount<RouteProps<typeof loader>>(() => ({ loaderData, params }) => (
  <section>
    <h1>{loaderData.category.name}</h1>
    {/* … */}
  </section>
));

// 오류 화면은 props { error, params }를 받는다 (useRouteError()는 두지 않는다, DC-6).
// loader·lazy·404 오류와 이 라우트(와 그 아래)의 render 오류가 모두 여기로 온다 (§7, §7.4).
// props 타입 이름은 lithent/helper의 ErrorBoundaryProps({ fallback, onError })와 겹치지 않게 RouteErrorBoundaryProps.
export const ErrorBoundary = mount<RouteErrorBoundaryProps>(() => ({ error }) =>
  isRouteErrorResponse(error) && error.status === 404 ? <NotFound /> : <Oops />
);
```

- `lazy`로 받은 모듈의 `default`는 `Component`로, 나머지 export는 같은 이름의 라우트 필드로 들어간다.
- `RouteProps<typeof loader>`는 `loaderData`를 `Awaited<ReturnType<typeof loader>>`로 추론한다(throw한 값은 제외).

## 4. 매칭

RR의 `flattenRoutes`·`rankRouteBranches` 규칙을 그대로 옮긴다(DC-1). 서버와 클라이언트가 같은 함수를 쓴다(RQ-2).

- 트리를 잎까지의 가지로 펼친 뒤 점수로 정렬한다: 세그먼트 수를 기본으로 하고 세그먼트마다 정적 +10, 동적 +3,
  빈 세그먼트 +1을 더한다. index는 +2, splat이 있으면 −2. 점수가 같으면 선언 순서로 정한다.
- 선택 세그먼트 `:x?`는 있는 경로와 없는 경로로 펼친다.
- 끝 `/`는 무시한다. 대소문자는 기본으로 구분하지 않는다. params는 `decodeURIComponent`로 풀고, 잘못된 인코딩이면 원문을 쓴다.
- 지금 템플릿 규칙("처음 다른 자리에서 고정 세그먼트가 파라미터를 이긴다")은 이 점수 규칙에 포함된다.
- 검증: RR 소스·문서의 순위 사례와 지금 템플릿의 `blog._slug` 대 `index._category._recipe` 사례를 단위 테스트로 옮긴다.

## 5. 라우터 상태와 이동

### 5.1 상태

```ts
type RouterState = {
  location: Location;                        // { pathname, search, hash, state, key }
  matches: RouteMatch[];                     // { route, params, pathname }[]
  loaderData: Record<string, unknown>;       // 라우트 id → 데이터
  errors: Record<string, unknown> | null;    // 오류 화면을 그릴 라우트 id → 오류
  navigation: { state: 'idle' } | { state: 'loading'; location: Location };
  historyAction: 'PUSH' | 'REPLACE' | 'POP';
};

type Router = {
  readonly state: RouterState;
  subscribe(fn: (state: RouterState) => void): () => void;
  navigate(to: To, opts?: { replace?: boolean; state?: unknown; preventScrollReset?: boolean }): Promise<void>;
  ready(): Promise<void>;   // 첫 매치의 lazy 모듈을 받았을 때 풀린다 (hydration 전, §9)
  dispose(): void;
};
```

### 5.2 이동 순서 (DC-8 확정: RR과 같음)

```
navigate(to) / popstate:
  next = resolve(to, 현재 위치, basename)
  이전 이동의 AbortController.abort(); 새 controller
  matches' = match(routes, next.pathname)          // 없으면 루트에 404 오류 (§7)
  hash만 다르면: loader 없이 바로 커밋 (스크롤만). RR isHashChangeOnly와 같이 pathname·search가 같고 새 주소에 hash가 있을 때다 —
    같은 hash로 다시 가도 loader 없이, hash를 지우는 이동(/a#x → /a)은 같은 URL이라 loader 전부 (2026-12-01 Phase 8에서 맞춤)
  navigation = { state: 'loading', location: next } → 알림 (sync)
  매치된 라우트의 lazy 모듈을 병렬로 받는다 (signal)
  실행할 loader = 데이터가 없는 라우트(새 라우트·첫 로드·전에 loader가 실패한 라우트 — RR isNewLoader) | 그 라우트의 pathname이
    바뀐 라우트 | search가 바뀌었으면 전부 | 같은 URL이면 전부 (2026-12-01 Phase 8: 전에는 "새 라우트"만 보아, loader가 실패한 라우트
    아래 다른 자식으로 가면 그 라우트를 다시 부르지 않고 데이터 없이 그렸다)
  같은 URL로 가는 이동은 REPLACE다(`replace`를 주지 않았을 때). RR의 `Link`와 같고, RR의 `navigate()`는 PUSH해 같은 기록이 하나 더
    생긴다 — 여기서는 `navigate()`도 REPLACE로 둔다(RR과 다른 점, 기록이 늘지 않는 쪽)
  Promise.allSettled(loader들)
  signal이 중단됐으면 버린다
  redirect가 있으면: 그 주소로 이동 — PUSH였으면 push, 첫 로드·POP·REPLACE면 replace (RR과 같음). 연쇄 20회를 넘으면 오류
    (2026-12-01 고침: 처음엔 늘 replace라고 적었는데, 그러면 /a에서 /b를 눌러 /c로 redirect될 때 /a가 기록에서 사라진다. 보여 준 적 없는
    /b만 기록에 남지 않으면 되므로 RR처럼 원래 동작을 따른다)
  오류 → 그 라우트와 위쪽에서 가장 가까운 오류 화면에 배정 (§7)
  PUSH·REPLACE면 history.pushState / replaceState  (POP은 이미 바뀌어 있음)
  state 갱신, navigation = idle → 알림 (DC-9의 우선순위)
  스크롤: 마운트된 <ScrollRestoration>이 있을 때만, 새 화면이 커밋된 뒤 (DC-18, §6.4)
```

- 커밋 전까지 이전 화면이 그대로 있다. 표시기는 `useNavigation()`으로 그린다(RQ-6).
- 대기 중 로딩 화면으로 바꾸고 싶은 앱은 직접 만든다:
  `{navigation.value.state === 'loading' ? <Loading /> : <Outlet />}`. 반대(교체가 기본일 때 이전 화면 유지)는 만들 수 없어서
  유지를 기본으로 둔다(DC-8).
- 커밋 때 그대로 남는 라우트의 `loaderData`는 이전 값을 유지한다.

## 6. 컴포넌트 API

### 6.1 그리기

```tsx
const router = createBrowserRouter(routes, { basename?, hydrationData? });
render(<RouterProvider router={router} />, document.getElementById('app'));
```

- `RouterProvider`는 라우터 상태를 구독하고 `matches[0]`부터 그린다. 매치마다 내부 `RouteRenderer`가 라우트 context
  (라우터와 몇 번째 매치인지)를 내려주고, `Outlet`은 그 context를 읽어 다음 매치를 그린다.
- context 전달 방식(Phase 1 스파이크, §17): `RouteRenderer`는 **라우트 id를 key로** 그려서 라우트가 바뀌면 새 인스턴스가
  된다. render 안에서 context를 라우터 스택에 넣고 라우트 컴포넌트를 `h()`한 뒤 뺀다. 새 인스턴스는 render 안에서 바로 풀리므로
  그 아래 첫 빌드 전체(서버 렌더 포함)가 setup에서 정확한 context를 받는다.
- 이 context를 쓰는 것은 **라우터 내부(`Outlet`)뿐**이다. 공개 읽기 함수는 context가 필요 없게 만들어서(§6.2, RQ-17) 어디서
  불러도 첫 render부터 정확하다. 업데이트 중에 늦게 마운트된 `Outlet`(`{open && <Outlet />}`)만 스택이 비어 있어
  `mountReadyCallback`에서 부모 사슬로 위치를 찾고 renew한다. 그 첫 내부 render는 아무것도 그리지 않고, 화면에 그려지기 전
  마이크로태스크에서 채워진다. 사용자 코드는 이 과정을 보지 않는다(DC-19).
- 라우트 컴포넌트에는 props `{ loaderData, params, matches }`를 넘긴다(DC-5). 데이터가 바뀌면 같은 인스턴스가 새 props로
  다시 그려진다. 같은 라우트에서 params만 바뀌어도(`/pasta` → `/soups`) **인스턴스를 유지한다**(DC-7, RR과 같음).
- DC-7의 결과: setup은 처음 한 번만 돌기 때문에, setup에서 `props.loaderData`를 지역 변수로 옮겨 두면 다음 이동 때 낡은 값이
  남는다. 문서와 템플릿은 **데이터를 render 함수의 props에서 읽는** 형태만 보여 준다.
- 상태를 주소마다 초기화해야 하는 라우트는 keyed 자식으로 감싼다(RR에서 `key`를 주는 것과 같은 역할):

```tsx
export default mount<RouteProps<typeof loader>>(() => props => [
  <CategoryBody key={props.params.category} {...props} />,
]);
```

### 6.2 읽기 함수 (DC-6 확정)

```ts
// setup에서 한 번 호출, render에서 .value로 읽는다. 어디서 불러도 첫 render부터 정확하다 (RQ-17)
const params = useParams();          // { value: Params } — 현재 주소의 전체 params
const location = useLocation();      // { value: Location }
const navigation = useNavigation();  // { value: RouterState['navigation'] }
const matches = useMatches();        // { value: UIMatch[] }  — { id, pathname, params, data, handle }
const data = useRouteLoaderData<typeof loader>('routes/category'); // { value } — 라우트 id로 찾는다
const [search, setSearch] = useSearchParams();
const navigate = useNavigate();      // 함수. 구독하지 않는다
// 라우트 데이터: 라우트 컴포넌트 props { loaderData, params, matches }, 오류 화면 props { error, params }
```

- **원칙 (RQ-17, 2026-11-29 사용자 결정)**: 공개 읽기 함수는 첫 빌드·늦은 마운트·서버 렌더·hydration 어디서 불러도 첫 render부터
  정확해야 한다. 컴포넌트가 트리의 어디에 있는지(가장 가까운 라우트)에 따라 답이 달라지는 함수는 두지 않는다. 사용자가 "이
  경우엔 쓰지 말 것"을 외워야 하는 API를 만들지 않고, 항상 정확한 API로 바꾼다.
  - `useParams()`: 한 주소의 모든 매치가 params 객체 하나를 같이 쓴다(RR과 같음, Phase 2 매칭). 그래서 어느 라우트에서 불러도
    "현재 주소의 전체 params"이고, 라우터 상태의 마지막 매치에서 바로 읽는다. 위치가 필요 없다.
  - `useLoaderData()` → 두지 않는다. 라우트 컴포넌트는 props `loaderData`(DC-5), 다른 컴포넌트는 `useRouteLoaderData(id)`.
  - `useRouteError()` → 두지 않는다. `ErrorBoundary`가 props `error`로 받는다(RR framework mode의 `Route.ErrorBoundaryProps`와 같음).
- 라우터 인스턴스: 첫 빌드·서버 렌더는 스택에서, 브라우저의 늦은 마운트는 마운트된 `RouterProvider`에서 받는다. 브라우저에서
  `RouterProvider`는 문서당 하나만 마운트할 수 있고, 하나가 살아 있는 동안 두 번째를 마운트하면 오류를 낸다 — 어느 라우터인지
  애매해지는 경우를 남기지 않는다(DC-20).
  - 이유: 늦게 마운트된 컴포넌트는 setup 때 자기 트리 위치를 모른다(§17). 마운트된 라우터가 하나면 답이 하나라 늘 정확하고,
    둘이면 추측해야 해서 조용히 틀릴 수 있다. 추측 대신 분명한 오류를 낸다.
  - 영향: 앱 하나에 라우터 하나인 보통 구조는 영향이 없다. 테스트에서 테스트마다 마운트·정리하는 것도 된다(정리된 뒤 다음 것이
    마운트된다). 한 페이지에 주소창을 쓰는 라우터 둘은 규칙이 없어도 history를 서로 덮어써서 원래 함께 쓸 수 없다.
  - 막히는 경우: 같은 페이지의 다른 앱이나 위젯이 주소와 상관없는 메모리 라우터를 따로 쓰는 경우. 필요해지면 라우터에 묶인
    함수(`const { useLocation } = widgetRouter`)를 더한다 — 어느 라우터인지 코드에 적혀 있어 찾을 필요가 없다(후속).
  - 오류 문구는 원인과 대안을 함께 말한다: "이미 마운트된 RouterProvider가 있다. 문서당 하나만 쓸 수 있다. 앞의 것을 정리했는지 확인하라."

- 인자 없이 호출한다. 안에서 `useRenew()`로 현재 컴포넌트의 renew를 얻는다. `mount`와 `lmount` 모두에서 동작한다
  (Phase 1 확인, §17).
- 구독은 **`mountCallback`에서 시작**하고 그 정리 함수로 해제한다. 서버 렌더에서는 `mountCallback`이 돌지 않으므로 서버에 구독이
  남지 않는다(Phase 1: 서버 렌더 뒤 구독 0개). setup과 마운트 사이에 바뀐 상태는 구독을 시작할 때 한 번 비교해 반영한다.
- 상태가 바뀔 때 그 함수가 읽는 조각을 이전 값과 비교해 달라졌을 때만 renew한다.
- 이름은 RR과 같지만 **호출 시점이 다르다**는 점, 그리고 `useLoaderData`·`useRouteError`가 없는 이유와 대신 쓸 것을 문서
  첫머리에 적는다.

### 6.3 Link·NavLink

- `<Link to replace? state? preventScrollReset?>`: `<a href>`를 그린다(`basename` 포함). 왼쪽 클릭이고 보조키·`target`
  (`_self` 외)·`download`가 없고 같은 origin이며 기본 동작이 막히지 않았을 때만 `preventDefault` 후 `navigate`한다.
- 상대 `to`는 RR 기본값(`relative="route"`)처럼 그 라우트의 경로를 기준으로 푼다.
- `<NavLink end?>`: `location.pathname`이 `to`와 같거나 세그먼트 경계로 시작하면 활성이다. `end`면 같을 때만.
  `class`는 문자열 또는 `({ isActive, isPending }) => string`. 활성이면 `aria-current="page"`.

### 6.4 ScrollRestoration (DC-18 확정: RR과 같음)

```tsx
// src/root.tsx — 루트 레이아웃에 한 번
<ScrollRestoration getKey={(location, matches) => location.pathname} />  // getKey는 선택, 기본은 location.key
```

- **넣었을 때만** 라우터가 스크롤을 다룬다. 넣지 않으면 라우터는 스크롤을 건드리지 않는다(브라우저 기본). 스크롤을 직접 관리하는
  앱(가상 스크롤, 따로 있는 스크롤 컨테이너)은 넣지 않으면 된다.
- 동작 (RR과 같음):
  - 마운트되면 `history.scrollRestoration = 'manual'`, 정리되면 원래 값으로.
  - 이동하기 직전과 `pagehide` 때 현재 `scrollX/scrollY`를 `getKey(location, matches)`(기본 `location.key`) 아래 저장한다.
    저장소는 `sessionStorage`(새로고침 뒤에도 복원, 탭마다 따로). 쓸 수 없으면(사파리 개인 모드 등) 메모리로.
  - 새 화면이 커밋된 뒤: PUSH·REPLACE는 `preventScrollReset`이 아니면 hash가 가리키는 요소로, 없으면 맨 위로. POP은 저장한 위치로,
    없으면 hash 요소 / 맨 위. hash만 바뀐 이동은 그 요소로. concurrent `deferRender`로 그리면 그 커밋 뒤.
  - 첫 로드(새로고침 포함): 저장한 위치가 있으면 마운트 때 복원한다.
- **서버 렌더 (2026-12-01 확정, 사용자 "A로 진행해줘")**: RR처럼 짧은 인라인 `<script>`를 그려, HTML을 받자마자 hydration 전에 저장한
  위치로 복원한다(새로고침 때 맨 위에 보였다가 튀지 않게). CSP를 쓰는 사이트는 `<ScrollRestoration nonce={…} />`로 nonce를 붙인다.
  서버 데이터로 시작한 라우터(`StaticRouterProvider`, `hydrationData`가 있는 브라우저 라우터)일 때만 그려서 서버 HTML과 hydration이
  같은 요소를 가진다. SSR 없이 쓰는 앱에는 스크립트가 없다. 스크립트 내용은 처음 그릴 때 정해 바뀌지 않는다(다시 실행되지 않는다).
  버린 대안: 마운트 때만 복원(새로고침 때 한 번 튈 수 있다).
- 템플릿(express·basic)은 루트에 기본으로 넣는다(§13).

## 7. 오류·리다이렉트

- `redirect(url, status = 302)`와 `data(value, { status, headers? })`는 표식이 있는 객체를 만든다. loader가 반환하거나
  throw할 수 있다. 서버에서는 redirect가 3xx 응답이 된다.
- 오류 배정: 실패한 라우트부터 위로 올라가며 `ErrorBoundary`가 있는 첫 라우트. 그 라우트는 자기 컴포넌트 대신
  `ErrorBoundary`를 props `{ error, params }`로 그리고, 그 아래 매치는 그리지 않는다. 어디에도 없으면 라우터의 기본 오류
  화면(텍스트)을 그린다.
- 매치가 없으면 루트 라우트에 `{ status: 404 }` 오류를 배정한다(RR과 같음).
- 상태 코드: 배정된 오류가 `data()`·404면 그 status, 그 밖의 throw면 500.
- 범위 (2026-12-01, DC-11): loader·lazy·매치 실패는 라우터 상태로 배정하고, 라우트 컴포넌트와 그 아래의 setup·render·갱신 오류는
  `Outlet`이 라우트 요소를 감싼 `lithent/helper`의 `<ErrorBoundary>`가 받는다(`lithent` 1.27.0, §7.4). 배정 규칙은 둘 다 같다 — 오류 난
  라우트부터 위로 `ErrorBoundary`가 있는 첫 라우트. `Outlet`은 라우트에 `ErrorBoundary`가 있을 때만 감싸므로 없으면 바깥 라우트의
  경계로 올라간다. 루트는 라우터의 기본 오류 화면으로 감싼다. 이동하면 라우트 오류를 지운다(경계의 `reset`은 새 라우트 요소를 넘긴 뒤).
  이벤트 핸들러·타이머·`mountCallback` 오류는 범위 밖(React와 같음).
- (1.27.0 전의 기록) 컴포넌트 렌더 중 throw는 잡지 않았다(코어에 오류 경계가 없었다). 라우터는 render 오류를 감지할 수도 없다: 다시 그리기는 코어가
  마이크로태스크에서 실행하고 오류는 라우터 코드를 거치지 않고 밖으로 나간다. 커밋 뒤 콜백이 안 불리는 것으로 짐작하거나
  `window`의 `error` 이벤트를 듣는 방법은 기다릴 시간·어느 라우트인지·오류의 출처를 정확히 알 수 없어 쓰지 않는다.
- 코어의 render 오류 동작 확인 (2026-11-29, Chromium, 빌드된 UMD, 두 코어 — 라우터와 별개인 기존 동작):
  - 첫 `render()`에서 컴포넌트가 throw하면 `render()`가 그 오류를 던지고 아무것도 그리지 않는다(오류 없는 형제도 안 그려짐).
  - 다시 그리다(`renew`) throw하면 오류가 처리되지 않은 오류로 보고되고 화면은 직전 상태로 남는다. 조용히 사라지지는 않는다.
  - **base 코어는 그 뒤 앱 전체가 갱신되지 않는다.** 다른 상태 변경마다 내부 오류 `Cannot read properties of undefined (reading
    'type')`가 나고, 오류 원인을 없앤 뒤에도 회복하지 않는다(새로고침 필요). concurrent 코어는 원인이 남아 있는 동안만 그 갱신이
    실패하고, 원인을 없애면 회복한다.
  - 라우터 영향: base 코어에서 라우트 컴포넌트 하나의 render 오류가 앱 전체를 멈추고 이동도 막는다(이동도 다시 그리기다).
    라우터가 고칠 수 있는 문제가 아니라 코어 신뢰성 과제다(REQUIREMENTS §3).
  - **고침 (2026-11-29, `lithent` 1.26.2, [../render-error-recovery/](../render-error-recovery/REQUIREMENTS.md))**: base도 concurrent처럼
    실패한 갱신만 버리고 화면을 직전 상태로 두며, 원인이 사라지면 다음 갱신부터 정상이다. 다른 링크로의 이동도 계속 된다.
    이동 중 새 페이지가 render에서 throw하면 주소는 새 페이지, 화면은 이전 페이지로 남는다(§5.2 순서) — Phase 3에서 테스트하고 문서에 적는다.

### 7.1 코어 오류 경계 측정 (2026-11-29, 사용자 요청 "2번 측정부터 해봐")

render 오류까지 오류 화면으로 그리려면 코어가 오류를 잡아 대신 그릴 수 있어야 한다. base 코어에 시제품을 만들어 쟀다
([../../experiments/error-boundary/](../../experiments/error-boundary/README.md), `src`에는 넣지 않음).

- 시제품 API: setup에서 `catchError(handler)`. 그 **아래** 컴포넌트의 setup·render·갱신 중 오류를 받아, 실패한 작업을 버리고
  handler를 부른 뒤 같은 갱신에서 다시 그린다. 경계 자신의 render 오류와 대신 화면의 오류는 바깥 경계로(React와 같음).
  SSR(`renderToString`)도 대신 화면을 그린다. 경계가 없으면 1.26.2와 같다.
- 첫 빌드의 어려움: `h(Child)`는 바로 실행되고 JSX는 인자부터 평가하므로 `<Boundary><Bad /></Boundary>`의 `Bad`는 `Boundary`보다
  먼저 실행된다. 경계가 자기 render에서 만든 내용만 보호하면(라우터 `Outlet`에는 충분) 넘겨받은 children이 첫 렌더에서는 안
  잡히고 갱신에서는 잡혀 일관되지 않다. 그래서 첫 빌드에서 실패한 컴포넌트를 빈 노드로 두고 기록했다가, 그 노드를 출력에 품은
  경계가 받게 했다. 아무도 받지 않으면 `render()`·다시 그리기 끝·`renderToString`이 던진다.
- 경계가 없는 앱의 동작 변화 하나: 실패한 컴포넌트의 `h()` 호출이 그 자리에서 던지지 않고 `render()` 때 던진다. 렌더 밖에서 미리
  만든 JSX(모듈 맨 위 `const node = <Bad />`)는 다음 렌더 때 오류가 난다.
- 크기 (base UMD brotli, 1.26.2는 4,880B): 경계가 직접 만든 내용만 보호 5,051B(+171B), **children까지 항상 보호 + SSR 5,147B(+267B)**.
  guard 4,900B를 넘으므로 넣으면 guard를 약 5,200B로, 문구를 "~5.1KB"로 바꿔야 한다. concurrent 코어는 구조가 달라 따로
  구현해야 한다(크기 여유 2,310B, 측정 안 함).
- 성능 (이 컨테이너, Chromium, `experiments/memo-free-rows`, 기준 = 1.26.2 코어):
  - 공식 시나리오 10표본: 가중 script a-cache 1.025·r-row 1.004, 가중 total a-cache 0.992·r-row 0.990, GC 뒤 heap 차이 0.006MB 이하.
    항목별로는 a-cache create 10k script +10.6%가 가장 컸다(잡음 범위 ±15% 안).
  - 반복 측정(동작 40회 × 3페이지, 앱 순서를 바꿔 두 번): 비율 대부분이 순서에 따라 1을 오간다(잡음). r-row create(1.11 / 1.03)와
    clear(1.15 / 1.04)만 두 번 다 1보다 컸다 — 행 컴포넌트마다 생긴 확인 비용일 수 있다. 몇 % 판단은 Mac 공식 러너가 필요하다.
- 크기의 구성(부분을 하나씩 빼서 잼): 첫 빌드 실패 기록 115B(넘겨받은 children이 경계보다 먼저 실행되기 때문), 노드별 diff catch 36B,
  스스로 다시 그리는 자식의 경계 찾기 33B, export 21B, 공통 회복 62B. **가벼운 형태**: 경계가 children을 함수로 받으면
  (`{() => <Widget />}`) children이 경계 안에서 만들어져 실패 기록이 필요 없다 — 5,037B(+157B), 같은 테스트 통과, 경계 없는 앱의 동작
  변화도 없다. 일반 children을 넘기면 첫 렌더에서 다시 안 잡히므로 함수 children만 받는 `ErrorBoundary` 컴포넌트로만 쓰게 해야 한다:
  코어에 두면 5,104B(+224B), `lithent/helper`에 두면 코어 +157B. 패치 `catch-error-lite.patch`.
- 다른 곳을 줄여 메우기: 작은 코드 다듬기는 한 자릿수 B, 기능을 통째로 뺄 때의 상한은 hydration 분기 −24B·portal −41B·custom
  element 속성 −73B(합 −138B, 옮기는 비용 전). A를 메우려면 기능을 빼야 하고 그래도 모자란다.
- 테스트: 시제품 9개(첫 렌더 render·setup 오류, 위에서 온 갱신, 스스로 다시 그리기, 갱신 중 새 자식 setup 오류와 남는 컴포넌트의
  효과 유지, 중첩, 경계 자신의 render 오류, keyed 행, 경계 없음) + SSR 2개. 기존 base 520개 통과.
- 함께 찾은 기존 버그(두 코어, 경계와 별개): 갱신이 실패하면 다음 갱신에서 의존성이 바뀌어도 `updateCallback`이 한 번 건너뛰어진다
  (의존성 비교 위치 `upS`가 커밋 때만 0으로 돌아간다). render-error-recovery Phase 3에 기록했다.
- DC-11과의 관계: 경계를 넣으면 라우터 `Outlet`이 이것으로 라우트의 render 오류도 오류 화면으로 그릴 수 있고, 그때는 RR 이름
  `ErrorBoundary`가 동작과 맞는다. 넣지 않으면 범위가 loader·lazy·404(와 아래 §7.2)라 `ErrorView`가 맞다.

### 7.2 코어 없이 라우터가 잡을 수 있는 범위 (2026-11-29, 사용자 질문 "hydration 시점에는 잡을 수 있지 않을까?")

새로 만드는 라우트 컴포넌트는 잡을 수 있다. 첫 빌드에서 `h(RouteComponent)`는 그 컴포넌트와 그 아래 전부를 그 자리에서 실행하므로,
`Outlet`이 **새 라우트 컴포넌트**를 try/catch 안에서 만들면 throw가 라우터 코드에 떨어진다. 갱신 중에는 `h()`가 설명(resolver)만
돌려주므로 `Outlet`이 그 자리에서 `resolve()`해 만든다. 컴포넌트 노드는 일반 Fragment로 갱신되지 않으므로(`checkSameFragment`)
만든 노드가 이전 페이지를 교체하고 이전 페이지는 평소처럼 정리된다. 실험: [../../experiments/error-boundary/outlet-probe.test.tsx](../../experiments/error-boundary/outlet-probe.test.tsx)
(1.26.2 코어 그대로, 두 코어 6개 통과).

| 경우 | 오류 화면 |
|---|---|
| 첫 렌더(CSR), 서버 렌더, hydration — 라우트 컴포넌트와 그 아래의 setup·render 오류 | 그린다. SSR과 hydration이 같은 화면을 그리고 hydration은 서버 요소를 재사용한다 |
| 다른 라우트로 이동해 새 라우트 컴포넌트를 만들 때 | 그린다. 이전 페이지는 정리된다(한 번) |
| 이미 화면에 있는 라우트의 이후 갱신(자기 renew, 인스턴스를 유지하는 params 변경) | 그리지 않는다 — 1.26.2 동작(오류 보고, 화면 유지) |

- 비용: 라우터 코드만(코어 크기·성능 그대로).
- 서버에서 오류를 잡으면 응답 status를 500으로 할 수 있다(Phase 4).
- 남은 확인: 서버는 정상인데 브라우저에서만 throw해 hydration 트리가 서버 HTML과 달라지는 경우(Phase 4), throw 전에 만들어진
  컴포넌트의 정리(실험에서는 나중에 renew해도 오류 없음).

### 7.3 중간안: 실패한 다시 그리기를 넘겨받는 코어 hook (2026-11-29, 사용자 "중간안을 테스트해보자")

오류 자체는 지금도 정확히 보고된다(원래 오류 객체와 스택). 라우터에 없는 것은 그것을 받을 자리다. 그래서 코어는 실패한 다시
그리기를 밖으로 던지는 대신 넘겨주기만 하고, 오류 화면은 라우터가 찾는다. 시제품: [../../experiments/error-boundary/render-error-hook.patch](../../experiments/error-boundary/render-error-hook.patch)
(`src`에 넣지 않음).

- 코어(두 코어): `onRenderError(handler)`. 설정돼 있으면 다시 그리기가 throw할 때 `handler(error, wDom)`(다시 그리기를 시작한 노드)를
  부르고, 없으면 지금과 같다. base는 실패한 diff를 정리한 **뒤에** 부른다(catch 안에서 부르면 handler의 renew가 버려진 출력을 잡아
  건너뛰어졌다). concurrent는 pass 전체(`startPass`의 루트 그리기 포함)와 `resumePass`(나눠 그리기)를 감싼다. 시제품은 등록을 공유
  모듈 `src/utils/universalRef.ts`에 두었지만 각 코어의 `wDom.ts`에 따로 둘 수도 있다(라우터는 `lithent`에서 가져오므로 alias를 따른다).
- 라우터: §7.2의 `Outlet`(새로 만드는 라우트) + handler. handler는 이미 보이는 가장 얕은 오류보다 아래에서 오류 화면이 있는 가장 깊은
  라우트에 오류를 두고, 실패한 컴포넌트와 그 라우트의 `Outlet` 중 높은 쪽을 다시 그린다. 그래도 throw하면 오류 낸 쪽이 그 위에 있다는
  뜻이므로 다음 호출에서 한 단계 올라간다(더 깊은 임시 배정은 지운다). 처음 그려지는 단계가 오류 낸 라우트에서 가장 가까운 오류
  화면이다 — RR의 배정 규칙. 실패한 시도는 1.26.2대로 아무것도 커밋하지 않는다.
- 범위:

  | 언제 | 방법 |
  |---|---|
  | 브라우저 첫 렌더, 서버 렌더, hydration | `Outlet`이 라우트 컴포넌트를 try/catch 안에서 만든다(§7.2) |
  | 다른 라우트로 이동(새 라우트 컴포넌트) | 같음 |
  | 화면에 있는 페이지의 갱신 — 자기 renew, 자식의 renew, 인스턴스를 유지하는 params 변경, 레이아웃에서 온 갱신, 나눠 그린 갱신 | hook, 이후 단계별로 위로 |
  | 모든 라우트 밖의 오류 | 라우터 몫이 아니다 — 지금처럼 보고 |

- 크기: base 4,880 → 4,925B(+45B, guard 4,900B를 25B 넘음, 문구 "~4.9KB"는 그대로), concurrent 6,690 → 6,735B(+45B).
- 성능: 노드마다가 아니라 다시 그리기마다 한 번 실행된다. 반복 측정(앱 순서를 바꿔 두 번)에서 모든 비율이 순서에 따라 1의 양쪽을
  오갔다 — 차이가 보이지 않는다(예: r-row create 1.05 / 0.95, update 0.99 / 0.97).
- 테스트(두 코어 각 11개): 페이지 자기 갱신, 페이지 오류 화면 없음(레이아웃이 받음), 인스턴스를 유지하는 위에서 온 갱신(§7.2의 구멍),
  레이아웃 자신의 오류(페이지에 배정 안 됨), 오류 화면이 throw(한 단계 위), 라우트 밖 오류(지금처럼 보고), 첫 렌더, 이동과 오류 지움,
  나눠 그린 갱신이 뒤 조각에서 실패(concurrent), handler 없음(변화 없음). 기존 base 520·concurrent 398 통과.
- 코어 없이 헬퍼·컨텍스트로는 안 된다(사용자 질문, 같은 날): 오류가 지나가는 길(renew → 코어 다시 그리기 → diff → 자식 render)의
  바깥쪽 호출자가 전부 코어라, 헬퍼·컨텍스트 코드는 throw를 감쌀 위치에 없다. 라우트 컴포넌트를 감싸면 그 자신의 render 오류까지는
  잡히지만 자식의 갱신 오류는 남는다.
- DC-11과의 관계: 이 범위면 라우트의 오류 화면이 RR의 `ErrorBoundary`와 같은 오류를 같은 곳에 그린다.

### 7.4 `lithent` 1.27.0의 오류 경계로 확인 (2026-12-01, 사용자 "이 코어면 제대로 된 방식으로 경계 처리할 수 있을 것 같은데 파악해봐")

main `6e16815`(PR #143 `feat/error-boundary-hook`, `lithent` 1.27.0 / `lithent-concurrent` 0.3.0, 문서 `docs/error-boundary/`):
코어에는 3-모드 `onRenderError`와 `errParent`만 있다 — diff가 자식을 비교하기 **전에** 부모 연결을 붙이고 컴포넌트 실행 직전에 부모
getter를 한 줄 기록하므로, 노드별 try/catch 없이 실패 위치를 정확히 안다. 경계 상태 머신은 `lithent/helper`의
`<ErrorBoundary fallback onError>{children}</ErrorBoundary>`(일반 JSX children, 안 쓰면 tree-shake)에 있다. 코어 정리(−147B)로
base 4,845B(guard 4,900B 안, "~4.9KB" 그대로, SVG 네임스페이스 수정 포함), concurrent 6,974B.

- 이 컨테이너 확인: main 빌드와 `pnpm test:dual` 전부 통과(base 616, concurrent 406, 위성 두 코어).
- 라우터 패턴 시험: 각 `Outlet`이 라우트 요소를 `<ErrorBoundary>`로 감싸고 라우트의 오류 화면을 fallback으로 그린다 —
  [../../experiments/error-boundary/router-pattern-1.27.test.tsx](../../experiments/error-boundary/router-pattern-1.27.test.tsx), 두 코어 각 10개 통과:
  페이지 자기 갱신, 페이지 오류 화면 없음(레이아웃이 받음), 인스턴스를 유지하는 위에서 온 갱신(params 변경), 레이아웃 자신의 render
  오류(레이아웃 오류 화면, RR과 같음), 오류 화면이 throw(한 단계 위), 첫 렌더(페이지·레이아웃), 이동 뒤 오류 해제, 나눠 그린 갱신
  (concurrent), 라우트 밖 오류(지금처럼 보고). 라우터는 hook을 직접 등록하지 않는다(docs/error-boundary RQ-5의 합성).
- 라우터가 할 일과 주의:
  - 오류 해제: RR처럼 이동하면 라우트 오류를 지운다. `<ErrorBoundary>`의 `reset`은 fallback 인자로만 받으므로 라우터가 보관했다가
    **새 라우트 요소를 넘긴 뒤** 부른다. 먼저 부르면 경계가 이전 children을 다시 그려 또 실패한다(시험에서 확인). helper에
    `resetKeys` 같은 prop이 생기면 더 간단하다(코어 0B, helper 후속 제안).
  - loader·lazy·404 오류는 지금 설계대로 라우터 상태에 배정하고 같은 오류 화면 컴포넌트를 `{ error, params }`로 직접 그린다.
    render 오류는 `<ErrorBoundary>`가 같은 컴포넌트를 fallback으로 그린다 — 두 경로가 같은 화면이다.
  - 서버 렌더에서 render 오류는 `onError`로 알 수 있으므로 응답 status를 500으로 할 수 있다(Phase 4).
  - 경계를 쓰는 앱에서는 모듈 최상위 JSX가 그 줄이 아니라 다음 render에서 throw한다(docs/error-boundary DESIGN §3.3). 라우트는
    `Component`(함수)로 받으므로 라우트 정의에는 영향이 없다.
  - 이름 겹침: 라우트 모듈의 `ErrorBoundary` export와 props 타입(`{ error, params }`)이 helper의 `ErrorBoundary`·`ErrorBoundaryProps`
    (`{ fallback, onError }`)와 같은 이름이다. 라우터 타입은 다른 이름(예: `RouteErrorBoundaryProps`)으로 하고 문서에 alias import 예를 둔다.
  - 라우터는 `lithent` ≥ 1.27.0(`lithent/helper` 포함)을 peer로 요구한다.
- 결론: 1.27.0이면 라우터가 코어·hook을 건드리지 않고 RR과 같은 범위(라우트 안 모든 render 오류 + 데이터 오류)를 정확하게 처리한다.
  §7.1~7.3의 대안(B+·중간안·A)은 필요 없어졌다(실험 기록으로 남긴다).

## 8. 두 코어 (DC-9 확정)

- `import * as core from 'lithent'`로 받은 뒤 `core.deferRender`가 있으면 concurrent로 본다. `lithent/test`가 `whenIdle`을
  찾는 방식과 같다. 사용자가 `lithent`를 `lithent-concurrent`로 alias하면 라우터도 concurrent 네임스페이스를 받는다는 가정은
  Phase 1에서 확인한다(REQUIREMENTS §4).
- `createBrowserRouter(routes, { priority: 'auto' | 'sync' | 'deferred' })`, 기본 `'auto'`:
  - `navigation = loading` 알림은 sync — 표시기가 바로 뜬다.
  - 최종 커밋 알림은 `deferRender(() => notify())` — 새 화면 빌드가 입력 사이에 쪼개진다.
  - base 코어에서는 모두 sync다.
- 한계: 커밋은 쪼갤 수 없다(RC-10). 이득은 새 화면의 **빌드** 구간에만 있다. 화면이 작으면 차이가 없다.
- Phase 1 확인(§17): `deferRender`로 감싼 커밋과 sync 커밋의 최종 DOM이 두 코어에서 같다.
- **alias가 닿는 범위**(Phase 1, §17): 사용자의 `/^lithent$/` → `lithent-concurrent` alias는 브라우저 쪽(Vite 개발 서버의 의존성
  사전 번들, `vite build`)에서는 `node_modules` 안 라우터에도 닿는다. **Vite SSR(`ssrLoadModule`)과 Vitest는 기본으로 의존성을
  외부 모듈로 실행해서 닿지 않는다** — 앱 코드는 concurrent, 라우터는 base가 되어 두 코어가 섞인다. 대응:
  - `@lithent/router/vite` 플러그인이 `ssr.noExternal`과 Vitest `test.server.deps.inline`에 `@lithent/router`와 함께 `'lithent'`를 넣는다(§10.2, DC-34, #154).
  - **#154 실측 결과 (2026-12-07, 실제 `node_modules` 복사본, symlink 없음)**:
    - 기존 `['@lithent/router']`만 있을 때 `/^lithent$/` → `lithent-concurrent` alias를 쓰면 **Vite dev SSR(`ssrLoadModule`)·`vite build --ssr`·Vitest 3곳 모두에서** 설치된 `lithent/ssr`·`lithent/helper`·`lithent/test`가 외부 모듈로 실행되어 base `lithent`를 로드한다 — 그 결과 `renderToString`의 `onRenderError` 연결이 끊어지고 `<ErrorBoundary>`/`<StaticRouterProvider>` render 오류 포착 및 `lithent/test`의 `mountCallback`이 깨진다.
    - `ssr.noExternal`과 `test.server.deps.inline`에 `'lithent'`(Vite가 패키지 이름 기준으로 매칭하므로 `/^lithent\//`는 매칭되지 않으며 `'lithent'`가 모든 `lithent/*` 하위 경로에 적용됨)를 추가하면 3개 환경 모두에서 `lithent/ssr`·`lithent/helper`·`lithent/test`·`@lithent/router`가 단일 `lithent-concurrent` 코어를 공유하며, alias가 없는 base 코어 앱도 동일하게 정상 동작한다.
    - 플러그인을 쓰지 않는 data mode 앱에서 `lithent-concurrent`를 쓸 때는 `ssr.noExternal` / `test.server.deps.inline`에 `['@lithent/router', 'lithent']`를 직접 넣는다.

## 9. SSR·hydration (DC-4·DC-10 확정)

### 9.1 서버

```ts
import { createStaticHandler, StaticRouterProvider, serializeHydrationData, routeAssets } from '@lithent/router/server';
import { renderToString } from 'lithent/ssr';

const handler = createStaticHandler(routes, { basename });
const context = await handler.query(request);        // Fetch Request
if (context instanceof Response) return sendRedirect(context);   // 3xx
const html = renderToString(<StaticRouterProvider context={context} />);   // 동기
const script = `window.__lithentRouterState = ${serializeHydrationData(context)}`;
// status: context.statusCode
const { modules, styles } = routeAssets(manifest, context);   // 운영: 플러그인 manifest로 preload·CSS (§10.2)
```

- loader를 모두 끝낸 뒤 동기 렌더를 한다. 데이터는 `context`를 통해 props·라우트 context로만 전달하므로
  **전역(`globalThis.pagedata`)이 없다**(DC-10). `getPreloadData()` 같은 전역 호환 함수도 두지 않는다. 동시 요청이 서로의 데이터를 볼 수 없다(RQ-9). create-lithent-templates DC-12
  ("렌더가 동기라 전역으로 충분")를 이 기능 범위에서 다시 열어 바꾼다.
- 구현(2026-12-01, Phase 4): `@lithent/router/server`(`src/server.tsx`). `query()`는 redirect를 `Response`로(앱 안 경로는 basename을 붙인
  `Location`, RR과 같음 — 브라우저 라우터도 같다), 그 밖에는 context(`statusCode`: 200 / 배정된 오류의 status / 500, 매치 없음 404).
  서버 렌더 중 라우트의 render 오류는 오류 화면을 그리고 `context.statusCode`를 500으로 올리므로, 응답 status는 렌더한 **뒤에** 읽는다.
- `serializeHydrationData`는 템플릿 `serializeForScript`와 같은 이스케이프(`<` `>` `&` U+2028 U+2029)를 쓴다.
  `Error`는 운영 빌드에서 메시지를 숨기고, `data()` 오류는 `{ status, statusText, data }`를 보낸다.
- loader 실행 위치(DC-4 확정): 1차는 **같은 loader가 SSR에서는 서버, 클라이언트 이동에서는 브라우저**에서 돈다.
  RR data mode + `createStaticHandler` 구성과 같고, 지금 템플릿 `preload`와도 같다. RR framework mode식 서버 전용
  `loader` + `clientLoader` + 데이터 요청은 후속이며, 그때 라우트 모듈 계약이 넓어질 뿐 1차 계약은 바뀌지 않는다.

### 9.2 클라이언트

```ts
const router = createBrowserRouter(routes, { hydrationData: window.__lithentRouterState });
await router.ready();   // 첫 매치의 lazy 모듈. loader는 실행하지 않는다
hydration(<RouterProvider router={router} />, document.documentElement);
```

- `hydrationData`에 있는 라우트의 loader는 실행하지 않는다(RQ-9). 없는 라우트(데이터가 없는 라우트)는 그대로 둔다.
- 오류는 `serializeHydrationData`가 남긴 종류대로 `ErrorResponse`·`Error`로 되살린다(`isRouteErrorResponse`가 그대로 맞는다).

### 9.3 서버 연결 (DC-16 확정: `@lithent/router/node`)

- 라우터의 서버 API는 웹 표준 `Request`/`Response`만 안다. Fetch를 쓰는 서버(Hono, Bun, Deno, Workers)는 변환이 필요 없다.
  Node `http` 위의 서버(Express, Fastify `request.raw`, Koa `ctx.req`, `node:http`)는 프레임워크와 무관한 진입점 하나를 쓴다:

  ```ts
  import { toRequest, sendResponse } from '@lithent/router/node';
  const context = await handler.query(toRequest(req, res, { origin }));
  if (context instanceof Response) return sendResponse(res, context);        // redirect
  return sendResponse(res, new Response(html, { status: context.statusCode, headers }));
  ```
- `toRequest(req, res?, { origin? })`: URL(origin + Express `originalUrl` 또는 `url`), method, 모든 header(`rawHeaders`, 같은 이름도
  유지, HTTP/2 의사 header 제외), GET·HEAD가 아니면 body(스트림, `duplex: 'half'`). `res`를 주면 응답을 다 보내기 전에 클라이언트가
  떠날 때 `request.signal`을 중단한다(loader가 멈출 수 있게). origin 기본값은 소켓(https 여부)과 Host header — 프록시 뒤에서는 서버가
  믿는 값을 넘긴다(Express: `trust proxy` + `req.protocol`·`req.get('host')`).
- `sendResponse(res, response)`: status·statusText, header(`Set-Cookie`는 하나씩), body를 스트림으로(backpressure, 클라이언트가
  떠나면 읽기 취소).
- Node 내장만 쓴다(express 의존 없음, RQ-15). 브라우저 번들과 무관해 크기 예산 밖.
- 개발 서버에서는 `vite.middlewares`를 먼저 걸고 그 뒤에 catch-all 처리기를 건다. 지금의 `excludeRoutePath` 목록이 필요 없어진다.
- 구현(2026-12-02): `src/node.ts`, 테스트 `src/tests/node.test.tsx` 5개(`node:http` 서버로 URL·method·반복 header·body, 프록시
  origin과 `originalUrl`, 클라이언트가 떠날 때만 중단, status·header·Set-Cookie 둘·스트림 body, 라우터와 함께 페이지·redirect·404).
  설치 소비자 검사에 진입점 6개와 `node:http` 서버 렌더, `@lithent/router/virtual` 타입을 더했다.

## 10. config 헬퍼·Vite 플러그인

### 10.1 `routes.ts` (DC-12 확정: `src/`)

```ts
// src/routes.ts — 빌드·개발 시 Node에서 실행된다
import { route, index, layout, prefix } from '@lithent/router/routes';
import type { RouteConfig } from '@lithent/router/routes';

export default [
  index('routes/home.tsx'),
  route(':category', 'routes/category.tsx'),
  route(':category/:recipe', 'routes/recipe.tsx'),
] satisfies RouteConfig;
```

- 루트 라우트는 `src/root.tsx`다(RR의 `app/root.tsx`와 같은 역할). `routes.ts`의 항목은 루트의 children이 된다.
- 파일 경로는 `appDirectory` 기준이다. 라우트 id는 확장자를 뺀 파일 경로(`routes/category`)다.
- `routes.ts`는 그냥 코드다. 직접 만든 규칙을 섞을 수 있다: `[...(await flatRoutes()), ...(await myRoutes())]`.
- 헬퍼 결과 형식(`RouteConfigEntry`): `{ id?, path?, index?, file, caseSensitive?, children? }`.

### 10.2 플러그인

```ts
// vite.config.ts
import lithentRouter from '@lithent/router/vite';
plugins: [lithentRouter({ appDirectory: 'src' }), lithentVitePlugin(), ...]
```

- Vite의 모듈 러너로 `routes.ts`를 Node에서 실행해 `RouteConfigEntry[]`를 얻는다.
- 가상 모듈 `virtual:lithent-router/routes`: `{ id, path, index, lazy: () => import('/src/routes/category.tsx'), children }`
  트리를 export한다. 서버(`ssrLoadModule`·운영 빌드)와 클라이언트가 같은 모듈을 쓴다(RQ-2·RQ-11).
- 운영 빌드: 플러그인이 클라이언트 빌드의 `generateBundle`에서 `lithent-router-manifest.json`을 직접 쓴다(Vite `build.manifest`
  설정이 필요 없다). 형식은 라우트 id → `{ file, imports[], css[] }`이고, `imports`는 그 chunk가 정적으로 가져오는 chunk 전부
  (전이), `css`는 그 chunk들의 CSS 전부다. 서버는 `routeAssets(manifest, context, base)`(`@lithent/router/server`)로 매치된
  라우트의 `{ modules, styles }`를 받아 `<link rel="modulepreload">`와 `<link rel="stylesheet">`로 넣는다. 지금의 `getScriptPath`
  검색과 페이지별 lib entry가 없어진다.
- 가상 모듈의 라우트 id: `routes.ts` 항목의 `id`, 없으면 `appDirectory` 기준 파일 경로에서 확장자를 뺀 값. 루트는 `root`.
  모든 모듈은 `lazy`로 가져오므로 라우트마다 chunk가 따로 생긴다(루트 포함).
- 개발: `routes.ts`·라우트 파일 추가·삭제는 전체 새로고침. 라우트 모듈 수정은 페이지를 유지한다(DC-25): 컴포넌트는
  `@lithent/lithent-vite`의 HMR, `loader`·`handle`은 이 플러그인이 살아 있는 라우터의 route 객체에 넣고, 화면에 있는 라우트의
  `loader`(소스)·`handle`이나 그 모듈이 가져오는 파일이 바뀌면 지금 화면의 loader를 다시 돌린다. 연결 방법:
  - `api.lithentHmr.module(id, code, ssr)`(lithent-vite의 `LithentHmrApi`): 개발 서버의 브라우저 변환에서 라우트 파일이면
    `ignoredExports: ['loader', 'handle']`과 덧붙일 코드를 준다. lithent-vite는 그 이름을 accept의 export 비교에서 빼고, accept가
    있는(컴포넌트가 있는) 모듈에만 코드를 붙인다. 코드는 `virtual:lithent-router/hmr`의 `routeModuleUpdated(ids, mod, ownSource,
    reload)`를 부르는 accept 콜백이고, 소스 해시를 `import.meta.hot.data`에 두어 이 파일의 수정과 가져오는 파일의 수정을 구분한다
  - 개발 서버의 브라우저에서 앱의 `@lithent/router` import는 `\0lithent-router:dev-entry`로 간다(`resolveId`를 `order: 'pre'`로 —
    Vite resolver보다 먼저). 같은 export에 `createBrowserRouter`만 감싸 라우터를 등록한다. 운영 번들·라우터 런타임 0B
  - 다시 돌리기: 같은 URL로 replace 이동(`preventScrollReset`, 기록 state 유지), 진행 중인 이동이 있으면 끝난 뒤. 등록된 라우터가
    없거나(다른 방법으로 만든 라우터) URL에 hash가 있으면 새로고침. 컴포넌트가 없는 라우트 모듈은 accept가 없어 예전처럼 새로고침
  - 같은 파일을 두 라우트가 쓰면 두 id 모두 갱신하고, 매니페스트에도 두 id를 쓴다
- `config` 훅에서 `ssr.noExternal`과 Vitest `test.server.deps.inline`에 `@lithent/router`와 `lithent`를 더한다. 그래야 Vite SSR과 Vitest에서도
  라우터와 `lithent/ssr`·`lithent/helper`·`lithent/test` 서브패스 모두 사용자 alias를 따라 앱과 같은 코어를 쓴다(§8, DC-34, #154).
- 구현(2026-12-01, Phase 5): `@lithent/router/routes`(`src/routes.ts`), `@lithent/router/vite`(`src/vite.ts`, 기본 export가
  플러그인, `ROUTES_MODULE`·`MANIFEST_FILE` 상수). `routes.ts`는 Vite `runnerImport`로 실행하고 앱의 `resolve.alias`를 넘긴다.
  개발 서버: `routes.ts` 변경, 또는 루트·`routes.ts`에 적힌 라우트 파일의 추가·삭제 → 가상 모듈 무효화 + 전체 새로고침.
  Phase 6에서 보강: `routes.ts`가 가져오는 파일(`runnerImport`의 `dependencies`) 변경도 새로고침, 앱 디렉토리 안 다른 파일의
  추가·삭제는 `routes.ts`를 다시 실행해 라우트가 바뀌었을 때만 새로고침(`flatRoutes()`가 새 파일을 잡는다). 편집 중 `routes.ts`
  오류는 개발 서버를 멈추지 않고 오류 화면으로 보낸다(전에는 처리되지 않은 reject였다). 다시 실행은 한 번에 하나씩 순서대로.
  `vite`는 선택 peer 의존성(`^8.0.0`)이다 — data mode만 쓰는 앱은 설치하지 않아도 된다. 브라우저 번들 크기는 그대로(5,999B).
- 1차(0.1.0) 비목표였던 라우트 모듈 분리(클라이언트 번들에서 서버 `loader` 제거)는 Phase 15에서 `serverLoaders: true` opt-in으로 구현됨(DC-31, §18.3).

## 11. `flatRoutes()`

- 구조: 순수 함수 `flatRoutesFromFiles(files, opts) → RouteConfigEntry[]`와 fs를 읽는 `flatRoutes({ rootDirectory = 'routes',
  ignoredRouteFiles })`. 테스트는 순수 함수에 파일 목록을 넣는다.
- 규칙(RR 8.5.3 문서):

| 파일 (`routes/` 아래) | URL | 비고 |
|---|---|---|
| `_index.tsx` | `/` | 루트의 index |
| `about.tsx` | `/about` | |
| `concerts.tsx` | `/concerts` | `concerts.*`의 레이아웃 (`<Outlet />`) |
| `concerts._index.tsx` | `/concerts` | `concerts` 안의 index |
| `concerts.$city.tsx` | `/concerts/:city` | `concerts` 안에 중첩 |
| `concerts_.mine.tsx` | `/concerts/mine` | 끝 `_`: `concerts` 레이아웃 밖 |
| `_auth.tsx` | — | pathless 레이아웃 |
| `_auth.login.tsx` | `/login` | `_auth` 안 |
| `($lang).about.tsx` | `/:lang?/about` | 선택 세그먼트 |
| `files.$.tsx` | `/files/*` | splat |
| `sitemap[.]xml.tsx` | `/sitemap.xml` | 이스케이프 |
| `concerts.$city/route.tsx` | `/concerts/:city` | 폴더 = 라우트 하나. 폴더 안 다른 파일은 라우트가 아니다 |

- 지금 템플릿 규칙과 다른 점: lithent 템플릿의 `_`는 파라미터였지만 RR에서 `_`는 pathless다. `flatRoutes()`는 RR 규칙만 따른다.
- 구현(2026-12-01, Phase 6): `@lithent/router/fs-routes`의 `flatRoutes({ ignoredRouteFiles, rootDirectory })`(`src/fs-routes.ts`, RR과 같은
  인자). 규칙은 순수 함수 `flatRoutesFromFiles(files, { prefix, ignoredRouteFiles, warn })`(`src/flat-routes.ts`, 공개 API 아님)에 있고,
  RR 8.5.3 `@react-router/fs-routes` 구현의 단계와 순서를 그대로 따른다.
  - 라우트 id: 파일은 확장자를 뺀 경로(`routes/concerts.$city`), 폴더는 폴더 경로. 폴더는 `route` 모듈, 없으면 `index` 모듈(확장자
    순서 `.js .jsx .ts .tsx .md .mdx`, 둘 다 있으면 `route`를 쓰고 경고). 부모는 자기 id로 시작하고 다음 글자가 `.`·`/`인 가장 긴
    다른 id. config 순서도 RR과 같다(id가 긴 것부터).
  - 충돌: 같은 id, 또는 같은 URL(끝 부분이 pathless인 라우트는 제외)이면 앞의 것만 쓰고 `console.error`로 알린다(RR과 같음).
  - 앱 디렉토리: 플러그인이 `routes.ts`를 실행하기 전에 `globalThis.__lithentRouterAppDirectory`에 넣는다(RR의
    `__reactRouterAppDirectory`와 같은 방식). 플러그인 밖에서 부르면 어디서 써야 하는지 알리는 오류를 낸다. routes 폴더가 없으면 `[]`.
  - `ignoredRouteFiles`: RR은 `minimatch` 패키지를 쓰지만 런타임 의존성을 두지 않으려고(RQ-15) Node 내장 `path.matchesGlob`(Node
    안의 minimatch)을 쓴다. 기본으로 점 파일(`**/.*`)을 뺀다. 차이: macOS·Windows에서 Node는 대소문자를 구분하지 않는다.
  - RR과 같은 결과인지: RR 8.5.3 구현과 무작위 라우트 폴더 40,000개에서 config·충돌 경고 수·오류 메시지가 모두 같았다(RR 쪽은
    DC-22대로 모듈이 아닌 파일을 뺀 폴더에서 실행)
    ([experiments/flat-routes-diff](../../experiments/flat-routes-diff/README.md)). 매칭도 RR `matchRoutes`와 같다 — 예: `/about`은
    `about.tsx`와 `($lang).about.tsx`의 점수가 같아 앞에 있는 `($lang).about`이 잡힌다(RR도 같다).
  - **RR과 다른 점 하나(DC-22)**: routes 폴더 바로 아래 파일은 라우트 모듈(`.js .jsx .ts .tsx .md .mdx`, 폴더 라우트와 같은 목록)만
    라우트다. RR은 확장자와 관계없이 라우트로 본다 — `styles.css`가 라우트가 되고, `about.css`는 `about.tsx`와 id가 겹쳐 정렬 순서상
    이겨 페이지가 빈다. 확장자 없는 파일(`LICENSE`)도 라우트가 아니다(RR은 빈 id로 내부 오류). RR에서 동작하는 프로젝트의 결과는 같다.

## 12. 디렉토리 규칙 예제 (문서용, DC-2)

- 공식 생성기는 만들지 않는다. 가이드에 `src/features/**/page.tsx`를 라우트로 바꾸는 30줄 안팎의 함수 예제를 싣고,
  `routes.ts`에서 펼쳐 쓰는 방법을 보여 준다. 폴더 깊이가 곧 중첩인 방식(TanStack식)과 RR 폴더 규칙의 차이도 적는다.
- 예제 코드는 문서 빌드 테스트에서 실행해 결과 config를 확인한다.
- 구현(2026-12-02, Phase 10): `packages/router/examples/feature-routes.ts`(`features/**/page.tsx`, `[name]` 폴더는 param,
  `layout.tsx`는 그 폴더 아래를 감싼다, 폴더 깊이가 곧 중첩). 가이드(`/guide/router-files`)는 이 파일을 `?raw`로 보여 주고
  `src/tests/feature-routes.test.ts`가 같은 파일을 실행한다(결과 config, 매칭, `routes.ts`에서 Vite 플러그인으로).

## 13. 템플릿 이전 (DC-13·DC-14 확정)

### 13.1 express

| 지금 | 이후 |
|---|---|
| `src/layout.tsx` | `src/root.tsx` — html·head·body, Header, `<Outlet />`, `<ScrollRestoration />`(DC-18), 즐겨찾기 로드, 이동 표시기 |
| `src/pages/index.tsx` | `src/routes/_index.tsx` (`/`) |
| `src/pages/index._category.tsx` | `src/routes/$category.tsx` (`/:category`) |
| `src/pages/index._category._recipe.tsx` | `src/routes/$category_.$recipe.tsx` (`/:category/:recipe` — 끝 `_`로 category 레이아웃 밖, 지금처럼 따로 그리는 페이지) |
| `preload` + `getPreloadData()` | `loader` + props `loaderData` |
| `{ notFound: true }` + 페이지 안 `NotFound` | `throw data(null, { status: 404 })` + 루트 `ErrorBoundary` |
| `preload.layout.title` | `handle.title(data)`를 루트가 `useMatches()`로 읽는다 |
| `routeRef.loading`으로 페이지 교체 | 이전 화면 유지 + `useNavigation()` 표시기 (DC-8) |
| `<div key={page}>`로 페이지 초기화 (create-lithent-templates DC-6) | 인스턴스 유지(DC-7). 주소마다 초기화가 필요한 상태(카테고리 페이지의 정렬 등)는 §6.1의 keyed 자식으로 옮긴다 |
| `src/base/load.ts` | `src/entry.client.tsx` (§9.2) |
| `server.js` + `sortFiles.js` + 페이지별 express 라우트 | catch-all 처리기 하나 (§9.1·§9.3) |
| `serverHelper/*`의 `getEntries`·`getScriptPath`·`excludeRoutePath` | 플러그인 manifest. `serializeForScript`는 `serializeHydrationData`로 |
| `src/base/route.ts`, `routeStore.ts`, `data.ts` | 삭제 |
| `vite.config.js` 페이지별 lib entry | 앱 빌드 + 라우터 플러그인(manifest는 플러그인이 쓴다) |

- URL·상태 코드·마크업은 지금과 같게 유지한다(RQ-13). `check:scaffold` 검사는 그대로 통과해야 한다.
- 라우트 정의는 `flatRoutes()`(DC-13 확정). `src/routes.ts`는 아래 모양이고, 손으로 적는 방식은 같은 파일에 주석으로 두어 주석만
  바꾸면 그대로 쓸 수 있게 한다. 두 방식의 라우트 id가 같아(`routes/$category` 등, 파일 경로에서 확장자를 뺀 값) 바꿔도
  `useRouteLoaderData(id)` 같은 코드는 그대로다. 다른 설정(Vite 플러그인, 서버)은 바꿀 것이 없다.

  ```ts
  // src/routes.ts
  import { flatRoutes } from '@lithent/router/fs-routes';
  import type { RouteConfig } from '@lithent/router/routes';

  // URLs come from the file names in src/routes (React Router's flat routes):
  //   _index.tsx               /
  //   $category.tsx            /:category
  //   $category_.$recipe.tsx   /:category/:recipe   (`_` after a segment: not inside $category's layout)
  // Add a page by adding a file. `.` nests a route in the one before it,
  // `$name` is a param, `_name` is a layout without a path.
  export default flatRoutes() satisfies Promise<RouteConfig>;

  // Prefer listing every route by hand? Delete the export above and
  // uncomment this one. The files may keep their names or take any name.
  //
  // import { index, route } from '@lithent/router/routes';
  // export default [
  //   index('routes/_index.tsx'),
  //   route(':category', 'routes/$category.tsx'),
  //   route(':category/:recipe', 'routes/$category_.$recipe.tsx'),
  // ] satisfies RouteConfig;
  ```

  템플릿 README에 "라우트 추가·바꾸기" 절: 파일 이름 규칙 표, 손으로 적는 방식으로 바꾸는 법(위 주석), 둘을 섞는 법
  (`[...(await flatRoutes()), route('about', 'pages/about.tsx')]`).

- 구현(2026-12-02, Phase 9): 위 대응표대로 옮겼다. 루트는 `Layout`(문서·`handle.title`로 제목·`useNavigation()` 로딩 막대·
  `ScrollRestoration`), 기본 컴포넌트(`<Outlet />`), `ErrorBoundary`(404 → Not Found, 그 밖 → Oops)를 export한다. 검색·정렬과
  인분 수는 카테고리·레시피 id로 key를 단 자식에 둔다(DC-7). `server.js`는 처리기 하나(`@lithent/router/node`), 개발은 Vite
  미들웨어 + `ssrLoadModule('/src/entry.server.tsx')`, 운영은 `dist/client`(Vite manifest로 브라우저 entry, 플러그인 manifest로
  페이지별 modulepreload·CSS)와 `dist/server/entry.server.js`. `PORT` 환경 변수. 빌드는 `vite build && vite build --ssr ...`.
  `state-ref`·`chokidar`·`vite-plugin-dts`·`serverHelper/`·`src/base/`·`sortFiles.js`·`watch-serve.js`가 빠졌다(개발 서버 재시작은
  `node --watch-path=./server.js`). 마크업은 같다(`<main><div>…</div></main>`, 제목 규칙 포함). 손으로 적는 `routes.ts`로 바꿔도
  같은 id·같은 상태 코드임을 확인했다.

### 13.2 basic (DC-14 확정: data mode, 프레임워크 모드는 주석)

- `src/router.ts`를 data mode 라우터(라우트 객체 + `lazy`, 플러그인 없음)로 바꾼다. SPA에서 플러그인 없는 경로를 보여 준다.
- 파일은 express와 같은 이름을 쓴다: `src/root.tsx`(Header, `<Outlet />`, `<ScrollRestoration />`, 이동 표시기, 404 `ErrorBoundary`),
  `src/routes/_index.tsx`, `src/routes/$category.tsx`, `src/routes/$category_.$recipe.tsx`. data mode의 라우트 id는 프레임워크 모드가
  만드는 id(`root`, `routes/$category` …)와 같게 적어, 어느 쪽으로 바꿔도 페이지 코드는 그대로다.
- 프레임워크 모드(express처럼 파일 이름으로 라우트)는 주석으로 넣어, 설정 두 곳과 주석만 풀면 쓸 수 있게 한다:

  ```ts
  // src/router.ts
  import { createBrowserRouter } from '@lithent/router';
  import Root, { ErrorBoundary } from './root';

  // Data mode: the routes as objects, every page loaded on demand.
  export const router = createBrowserRouter([
    {
      id: 'root',
      path: '/',
      Component: Root,
      ErrorBoundary,
      children: [
        { id: 'routes/_index', index: true, lazy: () => import('./routes/_index') },
        { id: 'routes/$category', path: ':category', lazy: () => import('./routes/$category') },
        {
          id: 'routes/$category_.$recipe',
          path: ':category/:recipe',
          lazy: () => import('./routes/$category_.$recipe'),
        },
      ],
    },
  ]);

  // Framework mode, routes from the file names in src/routes (as in the
  // express template). The page files stay as they are:
  //   1. vite.config.js: uncomment the two lithentRouter lines.
  //   2. src/routes.ts: uncomment the export.
  //   3. Here: delete the router above and uncomment these lines.
  //
  // import routes from 'virtual:lithent-router/routes';
  // export const router = createBrowserRouter(routes);
  ```

  ```js
  // vite.config.js
  // import lithentRouter from '@lithent/router/vite'; // framework mode: see src/router.ts
  plugins: [
    // lithentRouter(),
    lithentVitePlugin(),
    ...
  ]
  ```

  ```ts
  // src/routes.ts — read only in framework mode (see src/router.ts)
  export {};
  // import { flatRoutes } from '@lithent/router/fs-routes';
  // export default flatRoutes();
  ```

  가상 모듈 타입은 Phase 9에 넣는 선언(`@lithent/router/virtual`)을 `src/vite-env.d.ts`에서 참조한다(data mode에서도 무해).
  템플릿 README에 "프레임워크 모드로 바꾸기" 절(위 세 단계)을 둔다. Phase 9 검사에서 두 모드 모두 빌드·이동을 확인한다.
- 구현(2026-12-02, Phase 9): 위대로. 루트는 express처럼 `Layout`(헤더·로딩 막대·`ScrollRestoration`)·`ErrorBoundary`를 export해
  오류 화면에서도 헤더가 남는다. 첫 페이지 모듈을 받은 뒤 그린다(`router.ready().then(render)`). 페이지 파일은 express와 같다
  (제목 `handle`만 뺌). 세 주석을 푼 사본을 빌드해 두 모드 모두 Chromium에서 이동·404·상태 초기화가 같음을 확인했다.

### 13.3 Phase 9에서 알게 된 것

- **루트 `Layout`**(§3.1): `<html>`을 그리는 루트가 오류 화면으로 바뀔 때 문서가 겹치는 문제로 RR의 루트 `Layout` export를 더했다.
- **`nonce="undefined"`**: `ScrollRestoration`에 nonce가 없을 때 서버 스크립트에 붙던 속성을 고쳤다.
- **개발 서버 + 워크스페이스 링크**(남은 문제): 이 저장소처럼 라우터를 워크스페이스에서 링크하면, `@lithent/lithent-vite`의 HMR 변환이
  라우터의 빌드 파일(`packages/router/dist`)까지 바꾼다. 이름이 대문자로 시작하고 요소를 돌려주는 함수를 컴포넌트로 보고 감싸기
  때문이다 — minify된 이름(`Ye` 같은 도우미)도 걸려 `(props, children)`로만 불려 깨지고, 라우터 컴포넌트를 감싸면 hydration이
  화면을 두 벌 그린다. npm으로 설치한 앱에서는 Vite가 라우터를 미리 묶고 그 파일은 변환하지 않는다(설치본으로 확인, 감싼 곳 0).
  그래서 템플릿을 받은 사용자는 영향이 없고, 이 저장소에서 템플릿을 `dev`로 띄울 때만 생긴다(운영 빌드·`check:scaffold`·e2e는
  영향 없음). → **DC-23 확정 A**(아래): `@lithent/lithent-vite`가 `node_modules`와 프로젝트 루트 밖 파일을 변환하지 않는다.
  고친 뒤 저장소 안 express 템플릿 `dev`에서 hydration이 한 벌로 맞고 HMR e2e 22개가 통과한다.
- **concurrent alias가 닿는 범위**(§8 보강): 워크스페이스에서 링크한 패키지(`lithent/helper`, `@lithent/router`)는 실제 경로에서
  `lithent-concurrent`를 찾지 못해 기본 코어로 돌아가, 한 번들에 두 코어가 섞였다(`check:scaffold`에서 발견). alias의
  `customResolver`가 앱 루트에서 찾게 고쳤다. pnpm의 엄격한 node_modules에서도 같은 일이 생길 수 있으므로, 문서(Phase 10)의
  concurrent 설정 예는 앱 루트에서 찾는 형태로 보여 준다.

## 14. 크기·시험

### 14.1 크기 (DC-15 제안)

- `@lithent/router` 런타임: 0.1.0 기준 **보통 앱 조합 brotli ≤ 6,000B (DC-15 확정)** → 후속 이슈(#150~#153) 반영 후 **≤ 8,500B (DC-28 확정, 실측 8,368B)**. 처음 제안은 ≤ 4.0KB gzip이었다. 서버·빌드 entry는 예산을 두지 않는다.
- 검사(Phase 7): `pnpm size`(`scripts/size-report.js`)가 `dist/lithentRouter.mjs`에서 보통 앱 조합을 esbuild(루트 dev 의존성)로 묶고
  minify(`lithent`·`lithent/*` 외부)해 brotli를 잰다. 넘으면 CI "Runtime size budgets"가 실패한다. 2026-12-01: 5,999B → Phase 8에서
  loader 재실행 규칙을 RR isNewLoader로 고치며 조건이 줄어 **5,978B**(여유 22B).
- Phase 3 측정과 크기 작업 (2026-12-01, 사용자 DC-15 "B: 크기 작업을 먼저 하고 그 결과로 예산"): esbuild 0.17.6 minify,
  `lithent`·`lithent/helper` 외부, 배포 파일(`dist/lithentRouter.mjs`)에서 앱이 가져오는 조합별로 잰다.

  | 조합 | 작업 전 gzip | 작업 뒤 min / gzip / brotli |
  |---|---|---|
  | 매칭만 (`matchRoutes`, `matchPath`) | 4,098B | 3,751 / 1,748 / 1,613B |
  | 라우터 핵심 (`createBrowserRouter`, `redirect`, `data`, `isRouteErrorResponse`) | 6,606B | 9,695 / 4,288 / 3,921B |
  | 보통 앱 (위 + `RouterProvider`·`Outlet`·`Link`·`NavLink`·`useParams`·`useNavigation`·`useRouteLoaderData`·`ScrollRestoration`) | 6,752B | 14,926 / **6,337** / 5,804B |
  | 전부 | 7,197B | 16,269 / 6,781 / 6,189B |

  - Phase 4 뒤(2026-12-01): 보통 앱 brotli **5,999B**(예산 6,000B, 여유 1B), 전부 6,408B, 핵심만 4,096B, 매칭만 1,630B. 브라우저 번들에
    hydration 오류 되살리기·redirect basename·스크롤 스크립트 hydration 처리·서버 render 오류 연결이 들어갔고(약 +195B), 스크롤 스크립트
    본문은 서버에서만 만들어 브라우저 번들에서 뺐다. 오류 메시지 넷을 더 줄였다.

  - 한 일(기능·결정은 그대로): 최상위 `mount()`에 `/*#__PURE__*/`(안 쓰는 부분이 빠진다 — 매칭만·핵심만이 크게 준 이유),
    `errors.ts` 클래스를 `declare` 필드로(es2020 대상의 `defineProperty`·`Symbol.toPrimitive` 도우미 약 500B 제거), `Link`·`NavLink`의
    `<a>` 코드 하나로, 긴 오류 메시지 줄이기(원인과 대안은 남김).
  - 모듈별 min(작업 전): router 4,073 · match 3,117 · components 2,826 · hooks 1,323 · scroll 1,176 · history 1,058 · path 1,022 ·
    context 906 · errors 810. 남은 줄일 곳은 수십 B 단위다. 4.0KB는 순위 매칭·lazy·응답 처리·스크롤 같은 정한 기능을 빼야 닿는다.
- 런타임 의존성 없음(RQ-15).

### 14.2 시험

- 패키지 단위 테스트: Vitest + jsdom. `LITHENT_CORE=concurrent`로 alias해 두 코어에서 같은 테스트를 돌린다(element·test 패키지와 같음).
- 컴포넌트 테스트는 `lithent/test`의 `render`·`act`를 쓴다.
- 플러그인: 임시 디렉토리의 픽스처 프로젝트를 `vite build`해 chunk와 manifest를 확인한다.
- 템플릿: `scripts/check-scaffold.mjs`(두 코어)와 Playwright e2e(이동, 뒤로·앞으로, 대기 표시기, 404·500).
- 음성 대조: 핵심 규칙(순위, 중단, hydration에서 loader 미실행, 요청별 데이터)을 일부러 깨뜨린 사본에서 테스트가 실패하는지 확인한다.
  Phase 8: `packages/router/scripts/check-mutations.mjs`(`pnpm --filter @lithent/router check:mutations`, `LITHENT_CORE=concurrent`로
  concurrent 코어)가 12개 규칙을 하나씩 깨뜨리고 해당 테스트가 실패하는지 본 뒤 `src/`를 되돌린다(깨끗한 `src/`에서만 실행).
  `flatRoutes()`는 RR 구현과의 차등 검사도 있다([experiments/flat-routes-diff](../../experiments/flat-routes-diff/README.md)).

## 15. 결정

후속 이슈(#150·#151·#152·#153) 결정 (2026-12-06):

- [x] **DC-28 후속 기능 크기 예산은 tree-shaking 우선으로 최소화하고, 구현·압축 후 실측 기반으로 `ROUTER_BUDGET`을 상향 확정한다.** (사용자, 2026-12-06 — DC-15와 같은 절차)
  - 근거: `ROUTER_TYPICAL`은 0.1.0에서 5,981B/6,000B(여유 19B)였다. `<Meta />`·`<Links />`(#150), `createRouterHooks(router)`(#153), `useRouteSearch`(#152)는 별도 export로 분리해 안 쓰는 앱에 **0B**로 tree-shake됨을 esbuild로 확인했다. `createRouter`·`Link` 본체에 들어가는 `clientLoader`·`?_data=` 배치 요청·`validateSearch`(동기/비동기 Standard Schema v1)·`staleTime` LRU 캐시·`invalidate()`·`preloadRoute`·`<Link preload>`·`isolated`는 중복 정리·압축 후 `ROUTER_TYPICAL` 실측 **8,368B Brotli**(`raw 21,885B / gzip 9,115B`), `scripts/size-report.js`의 `ROUTER_BUDGET`을 **8,500B**(여유 132B)로 확정했다.
  - 버린 대안: 6,000B 엄격 고정(모든 신규 기능을 래퍼로만 강제).
- [x] **DC-29 (#153) 라우터 바인딩 읽기 함수는 별도 export `createRouterHooks(router)`로 제공하고, 두 번째 `RouterProvider`는 `isolated` prop으로 opt-in한다.** (사용자, 2026-12-06)
  - 근거: `createRouterHooks(router)`는 `{ useParams, useLocation, useNavigation, useMatches, useRouteLoaderData, useSearchParams, useNavigate, useRouteSearch }`를 돌려주며, 안 쓰는 앱의 `ROUTER_TYPICAL`에 0B다. `<RouterProvider router={widgetRouter} isolated />`는 문서 전역 `mounted` 슬롯을 건드리지 않아 기존 DC-20(실수로 두 번째 기본 `RouterProvider`를 마운트하면 즉시 오류) 안전성을 그대로 유지한다.
  - 버린 대안: `router` 인스턴스에 직접 훅 부착(`ROUTER_TYPICAL` 증가), 여러 `RouterProvider` 기본 허용(DC-20 안전성 약화).
- [x] **DC-30 (#150) `meta`·`links`는 루트 `Layout`의 `<head>` 안에 두는 `<Meta />`·`<Links />` 컴포넌트로 그리고, `meta`는 RR 8.x처럼 `meta`를 export한 가장 깊은 매치가 승리한다.** (사용자, 2026-12-06)
  - 근거: lithent는 `<html>` 전체를 `renderToString`하고 `document.documentElement`에 hydration하므로, `<Meta />`·`<Links />`가 SSR·hydration·클라이언트 이동 모두 lithent VDOM diff 하나로 동작한다. `ROUTER_TYPICAL` +0B. `meta({ data, params, location, matches, error })`는 부모 `matches`를 받아 확장할 수 있으며, `links()`는 루트→잎 전부 병합하고 동일 디스크립터를 중복 제거한다.
  - 버린 대안: `meta` 자동 병합, `document.head` 명령형 동기화 전용.
- [x] **DC-31 (#151) 서버 전용 `loader`·라우트 모듈 분할은 `lithentRouter({ serverLoaders: true })` opt-in으로 켜고, 데이터 요청은 같은 URL의 `?_data=<ids>` 배치 요청을 `createStaticHandler().query(request)`가 직접 처리한다.** (사용자, 2026-12-06)
  - 근거: 0.1.0 기본값(`serverLoaders: false`)은 그대로 유지해 기존 앱 호환을 깨지 않는다(DC-4). `serverLoaders: true`일 때 Vite 플러그인이 클라이언트 빌드·개발 변환에서 라우트 모듈의 `loader` export와 `loader`만 쓰는 import/선언을 AST로 제거(외부 의존성 0)하고, `virtual:lithent-router/routes`가 서버 데이터 요청(`?_data=id1,id2`)과 `clientLoader`를 연결한다. `createStaticHandler().query(request)`가 `?_data=` 요청을 감지해 `{ loaderData, errors }` 또는 `{ redirect }` JSON `Response`를 반환하므로 기존 Express `server.js`·`entry.server.tsx`·Fetch 서버 코드 수정 없이 동작한다. `clientLoader({ params, request, serverLoader })`와 `clientLoader.hydrate = true`를 지원하며, 분할 모듈에서도 DC-25 HMR/HDR이 유지된다.
  - 버린 대안: `.data` 경로 접미사(정적 파일·확장자 경로 충돌), `clientLoader` 존재 여부 기반 자동 분할.
- [x] **DC-32 (#152) TanStack Router 후보 3건(search params 스키마, loader 캐시, intent preload)을 모두 구현한다.** (사용자, 2026-12-06)
  - ① Search params 스키마: 라우트 객체·모듈의 `validateSearch?: (raw: Record<string, unknown>) => T` (순수 함수 또는 Standard Schema `~standard.validate` 객체 지원, 런타임 의존 0). 검증 결과는 `loader({ params, request, search })`, 라우트 컴포넌트 props `search`, `useRouteSearch(id)`로 노출한다.
  - ② Loader 캐시: `createRouter` 옵션 `staleTime?: number`(기본 `0` = 비활성) 및 라우트별 `staleTime?: number`, `router.invalidate(routeId?)`. 키는 `(routeId, pathname, search)`. 같은 URL 재방문·HMR·`router.invalidate()`는 캐시를 우회한다.
  - ③ Intent preload: `router.preloadRoute(to)`, `<Link preload="intent" | "render" | "none" />`, 라우터 옵션 `defaultPreload?: 'intent' | 'render' | 'none'`·`preloadDelay?: number`(기본 `50`ms). 매치된 라우트의 `lazy()` 모듈을 병렬 프리로드하고, `staleTime > 0`인 라우트는 loader를 미리 실행해 캐시를 워밍한다.

후속 이슈(#155·#154·#149) 결정 (2026-12-07):

- [x] **DC-33 (#155) `lithent/helper` `<ErrorBoundary>`에 `resetKeys?: readonly unknown[]` prop을 추가하고, 라우터의 `resets` Set을 제거한다.** (사용자, 2026-12-07)
  - 근거: `ErrorBoundary`가 첫 렌더 이후 `resetKeys` 배열을 `Object.is`로 비교해 값이 달라지고 현재 `phase === 'fallback'`일 때 오류 상태를 자동 초기화한다(`phase === 'catching'`은 같은 갱신 틱의 오류를 잃지 않도록 유지). 코어(`src/`, `lithentConcurrent/src/`)는 0B 무변경이며, 라우터는 `resetKeys: [state.location]` 한 줄로 `resets` Set과 `moved` 정리 코드를 제거해 크기가 18B 줄었다(8,368B → 8,350B).
- [x] **DC-34 (#154) `@lithent/router/vite`가 `ssr.noExternal`과 `test.server.deps.inline`에 `@lithent/router`와 함께 `'lithent'`를 추가한다.** (사용자, 2026-12-07)
  - 근거: 실제 `node_modules` 복사본 실측에서 `/^lithent$/` → `lithent-concurrent` alias는 외부 모듈로 실행되는 `lithent/ssr`·`lithent/helper`·`lithent/test`에 닿지 않아 Vite dev SSR·`vite build --ssr`·Vitest 모두에서 두 코어가 섞이는 문제를 확인했다(§8). Vite/Vitest는 패키지 이름(`'lithent'`)으로 매칭하므로 `'lithent'`를 추가해 3개 환경 모두 단일 코어를 보장한다.
- [x] **DC-35 (#149) 라우트 `action`·`clientAction`·`<Form>`·`useSubmit`·`useActionData`·`submit`·SSR POST·`serverLoaders` `action` 분할을 구현하되, 제출 엔진(`action.ts`·`form.ts`)은 tree-shakeable하게 분리해 기존 8,500B 예산을 유지한다.** (사용자, 2026-12-07)
  - 근거: 제출 로직을 `src/action.ts`(`submit(router, target, options)`)와 `src/form.ts`(`<Form>`)에 분리하고 `router.ts`에는 최소 `routerInternals` WeakMap만 둠으로써, 폼/액션을 쓰지 않는 앱(`ROUTER_TYPICAL`)이 **8,463 / 8,500B**(37B 여유, 기존 DC-28 예산 유지, `<Form>`·`useSubmit`·`useActionData`·`submit` 0B)에 머문다. `actionData`는 라우트 props(`RouteProps<L, S, A>.actionData`)와 `useActionData(routeId?)`(RQ-17 첫 render 정확) 양쪽으로 제공한다.

후속 이슈(#160·#161) 결정 (2026-12-08):

- [x] **DC-36 (#160) `useFetcher`·`useFetchers`·`<fetcher.Form>`은 전용 tree-shakeable 모듈(`src/fetcher.ts`)에 구현하고, `WeakMap<Router, FetcherStore>` + 최초 1회 `router.dispose` 래핑으로 `router.ts` 크기 증가를 0B로 유지한다.** (2026-12-08)
  - 근거: `ROUTER_TYPICAL` 여유가 37B(8,463/8,500B)뿐이므로 fetcher 레지스트리를 `router.ts` 본체에 넣지 않는다. `src/fetcher.ts`가 `WeakMap<Router, FetcherStore>`로 라우터별 fetcher 상태를 보관하고 최초 접근 시 `router.dispose`를 래핑(`vite.ts` HMR 등록과 동일 패턴)해 dispose 시 진행 중 fetcher를 모두 중단·정리한다. `useFetcher<T>({ key? })`는 Lithent의 setup-once 계약(RQ-17 / DC-6)에 맞춰 반응형 라이브 getter(`state`, `data`, `formMethod`, `formAction`, `formEncType`, `formData`), 안정적 `load`/`submit`/`Form` 참조를 반환하고 `mountCallback`에서 구독·catch-up·refcount를 관리한다(SSR 안전). `createRouterHooks(router)`에도 바인딩된 `useFetcher`·`useFetchers`를 노출한다.
  - 버린 대안: `router.state.fetchers`를 `createRouter` 핵심 상태에 상시 포함(`ROUTER_TYPICAL` 예산 초과), 매 렌더마다 새 `Form` 컴포넌트 생성(DOM `<form>` 언마운트·포커스 유실).
- [x] **DC-37 (#161) 라우트 타입 생성(`+types`)은 `@lithent/router/vite`에 기본 활성(`typegen?: boolean | { outDir?: string }`, 기본 `true`)으로 통합하고, CI용 `lithent-router typegen` CLI를 함께 제공한다.** (2026-12-08)
  - 근거: `.lithent-router/types/<rel-dir>/+types/<file>.d.ts`에 per-route `Route` 네임스페이스를 생성하면 사용자가 `tsconfig.json`에 `"rootDirs": [".", "./.lithent-router/types"]`만 추가해 React Router 7과 동일한 `import type { Route } from './+types/<file>'` DX를 얻는다. 타입 헬퍼(`src/route-types.ts`)는 순수 `export type`이고 생성기(`src/typegen.ts`)는 Node/Vite 전용이므로 브라우저 런타임 0B·코어 0B다. `Route.ErrorBoundaryProps`와 런타임을 일치시키기 위해 `drawMatch`가 `ErrorBoundary`에 `loaderData`·`actionData`도 전달한다. 반환 데이터 추론은 `(...args: never[]) => infer R`을 써서 좁혀진 `Route.LoaderArgs`의 `params`와 반공변 충돌을 피하며, 변경된 `.d.ts`만 쓰고 삭제/이름변경된 라우트의 오래된 `.d.ts`는 자동 정리한다. 기존 `RouteProps<L, S, A>` 앱은 `tsconfig.json` 변경 없이 그대로 동작한다(`typegen: false`로 비활성화 가능).
  - 버린 대안: `LoaderData<typeof loader>`에 직접 의존(`Route.LoaderArgs`의 필수 `params`가 `LoaderFunction<never>`와 반공변 충돌), 수동 CLI 전용(개발 중 라우트 변경 시 stale 타입).

후속 이슈(#162·#163) 결정 (2026-12-09):

- [x] **DC-38 (#162) `shouldRevalidate`는 `startNavigation`에서 기존 매치 라우트별로 평가하고, `useBlocker`는 전용 tree-shakeable 모듈(`src/blocker.ts`)과 `routerInternals` 1필드 가드 훅으로 분리한다.** (2026-12-09)
  - 근거: `useBlocker`를 `src/blocker.ts`에 분리하고 `WeakMap<Router, BlockerStore>` + `routerInternals.g` 선택적 가드 훅 + `router.dispose` 지연 래핑으로 연결하면, `useBlocker`를 쓰지 않는 앱은 차단기 상태 머신·히스토리 복원 코드를 0B로 tree-shake한다. `shouldRevalidate`는 `route.id in previous.loaderData`인 기존 매치에서만 호출되며 일반 이동·`action`/`fetcher` 재검증(`actionResult`·`actionStatus` 전달)에 모두 적용되고, 명시적 `router.invalidate()`는 재검증을 강제한다.
- [x] **DC-39 (#163) `middleware`/`clientMiddleware` + 요청별 `context`, SSG(`prerender`), View Transitions(`viewTransition`·`useViewTransitionState`), Hash History(`createHashHistory`·`createHashRouter`)는 모두 opt-in 모듈 분리로 구현한다.** (2026-12-09)
  - 근거: ① `createContext`/`RouterContextProvider`(`src/route-context.ts`)와 서버 `middleware`(`src/server.tsx`·`src/split-route.ts` AST 제거)는 미사용 브라우저 앱에 0B이며, `clientMiddleware`는 매치 라우트에 정의된 경우에만 부모→자식 순으로 실행한다. ② `prerender`(`src/prerender.ts`)는 `@lithent/router/vite` 전용으로 브라우저 런타임 0B다. ③ `useViewTransitionState`(`src/view-transition.ts`)는 미사용 시 0B이며 `viewTransition` 커밋 훅은 `document.startViewTransition` 미지원 환경에서 무오류 일반 커밋으로 저하한다. ④ `createHashHistory`·`createHashRouter`(`src/hash-router.ts`)는 미사용 시 0B로 tree-shake된다.
- [x] **DC-40 (#162·#163) `ROUTER_TYPICAL` 크기 예산은 brotli 9,500B로 확정한다 (실측 9,158B, 여유 342B).** (2026-12-09, DC-15 6,000B → DC-28 8,500B와 동일 절차)
  - 근거: `RouterContextProvider`에 `declare` 필드를 적용해 es2020 `defineProperty` 헬퍼(−258B)를 제거한 뒤 `pnpm size` 실측 **9,158 / 9,500B Brotli**(`raw 24,458 / gzip 9,987`, 여유 342B). `esbuild` 번들 검증으로 `useBlocker`·`createContext`·`useViewTransitionState`·`createHashHistory`·`createHashRouter`·`memoryHistoryIndex`·`prerender` 모두 미사용 앱에서 **0B**로 제거됨을 확인했고, `lithent` base(4,859B)·`lithent-concurrent`(6,997B) 코어(`src/`, `lithentConcurrent/src/`)는 **0B 무변경**을 유지했다. `scripts/size-report.js`의 `ROUTER_BUDGET`을 `9500`으로 확정했다.
- [x] **DC-41 `<Scripts />`와 CSP `nonce` 전파는 전용 opt-in 모듈(`src/scripts.ts`)과 `/*#__PURE__*/` `scriptPayloads` WeakMap으로 구현해 미사용 앱 0B 및 무경고 hydration을 보장한다.** (사용자, 2026-12-11)
  - 근거: `StaticRouterProvider`가 선택적 `entry`·`manifest`·`assetsBase`·`nonce`를 받아 `scriptPayloads.set(router, ...)`에 기록하면, 서버 렌더 시 `<Scripts />`가 hydration 데이터 `<script>`, 매치된 라우트의 `<link rel="modulepreload">`, 엔트리 `<script type="module">`을 선언적으로 출력한다. 브라우저에서는 `scriptPayloads`가 비어 있어 `<Scripts />`가 `null`을 반환하며, Lithent `hydration()`(`ssr/src/hydration.ts`)은 매칭 대상이 없는 서버 스크립트 노드를 경고·재실행 없이 그대로 보존하므로 hydration mismatch와 이중 실행이 없다. `StaticRouterProvider`의 `nonce`는 `<Scripts />`와 `<ScrollRestoration />`의 기본값으로 전파(개별 prop 우선)되고, SSG `prerenderRoutes()`는 `<Scripts />`가 이미 hydration 스크립트를 출력한 경우 중복 주입을 생략한다.

Phase 12 진입 결정(2026-12-03):

- [x] **DC-27 `@lithent/router` 첫 발행은 자리 표시 `0.0.0`을 손으로 한 번 발행한 뒤 0.1.0을 CI로 발행한다(B).** (사용자,
  2026-12-03 — "B로 진행해줘") 사실: 이 저장소는 main에서 Validate를 수동 실행할 때 CI가 OIDC Trusted Publishing으로 발행한다
  (장기 토큰 없음, 검증한 tarball 그대로, provenance). npm은 이미 있는 패키지에만 Trusted Publisher를 설정할 수 있고("Package must
  exist"), 새 설정은 2일 안에 첫 발행을 해야 하며 그렇지 않으면 만료된다. 릴리스 계획은 PR·main push마다 돌고, baseline 버전이 npm에
  없으면 "Published baseline is missing"으로 멈춘다.
  - 순서: ① 관리자가 `node scripts/npm-placeholder.mjs @lithent/router <dir>`로 만든 `0.0.0`(README와 package.json만)을
    `npm publish --access public`, `npm deprecate`로 표시 ② npm에 보인 뒤 release-policy의 baseline을 `0.0.0`으로(그 전에
    내리면 모든 CI가 실패) ③ 라우터 PR 병합 직전 npmjs.com에서 Trusted Publisher 설정(superlucky84 / lithent / `ci.yml` /
    environment `npm`, 직접 publish 허용 — 2026-09-03 뒤 만든 설정은 기본이 staged publish) ④ 2일 안에 main에서 Validate를 실행해
    0.1.0을 다른 패키지처럼 발행
  - 근거: 실제 첫 버전부터 다른 패키지와 같은 검증·증명 경로로 나간다. 비용은 npm에 남는 `0.0.0`(deprecate로 표시) 하나
  - 진행(2026-12-03): 사용자가 `0.0.0`을 발행·deprecate했고 baseline을 `0.0.0`으로 내렸다. 라우터가 처음 발행 후보가 되면서 CI의
    계획 소비자 검사(`scripts/verify-plan-consumers.mjs`)가 후보 자신의 선택 peer(`vite`)를 설치하고 타입만 있는 진입점(`/virtual`)은
    import하지 않게 고쳤다
  - 버린 안: (A) 0.1.0을 손으로 발행 — 첫 버전만 provenance가 없다. (C) npm staged publishing(2026-10)으로 CI에서 새 패키지 생성 —
    stage 전용 토큰을 CI에 둬야 해 "장기 npm 토큰을 두지 않는다"는 발행 원칙과 부딪히고 워크플로를 고쳐야 한다

Phase 11 수동 확인(2026-12-03)에서 찾은 결정(맨 위 셋, 모두 확정). 근거와 측정은 [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
"Phase 11 실행 기록". 하나씩 사용자에게 물어 정했다.

- [x] **DC-24 코어는 `value` prop이 있는(또는 직전 렌더에 있던) `<input>`만 다시 그릴 때 값을 맞춘다 (F-1).** (사용자, 2026-12-03, A)
  사실: 두 코어의 `typeUpdate`가 `<input>`을 다시 그릴 때마다 `el.value = String(props.value || '')`를 해서, `value` 없는
  입력란·파일 선택·checkbox가 부모가 다시 그려질 때마다 바뀌고 `value={0}`은 빈칸이었다. 라우터가 이동마다 루트 Layout을 다시 그려
  자주 드러났고, 라우터 쪽에서 막을 방법은 없었다.
  - 바꾼 것: 이번 또는 직전 렌더에 `value` prop이 있을 때만 맞춘다. `null`·`undefined`는 `''`, `0`은 `"0"`. `value`를 뺀 입력은 한
    번 `''`(기존 테스트 B-4). 제어 입력은 지금처럼 매 갱신마다 값으로 되돌린다. 두 코어 같은 코드(`src/render.ts`,
    `lithentConcurrent/src/render.ts`), 테스트 `src/tests/core-inputValue.test.tsx`(두 코어에서 실행, 고치기 전 7개 중 5개 실패)
  - 크기: base 4,845 → 4,859B(+14B, 예산 4,900B), concurrent 6,974 → 6,997B(+23B). `'value' in props`만 보는 첫 안(+12B/+15B)은
    B-4를 깨서 버렸다
  - 영향: lithent·lithent-concurrent 패치 릴리스가 필요하고, 라우터의 `lithent` peer 하한을 그 패치 버전으로 올린다(Phase 12, DC-17)
  - 버린 안: (B) "입력란에는 늘 `value`를 준다"고 문서화 — 파일 입력은 값을 넣을 수 없어 피할 방법이 없고, 피해야 하는 사용법을 남긴다
- [x] **DC-25 개발 서버에서 라우트 모듈 수정은 페이지를 유지한다 — React Router처럼 (F-2).** (사용자, 2026-12-03, A) 사실:
  lithent-vite의 accept는 컴포넌트가 아닌 export의 값이 바뀌면(`Object.is`) 무효화한다. 라우트 모듈의 `mount` 컴포넌트
  (`default`, `ErrorBoundary` 등)는 안정된 proxy로 감싸져 문제없고, 다시 실행할 때마다 새 값이 되는 `loader`·`handle` 때문에
  라우트 파일은 무엇을 고쳐도 새로고침됐다. RR은 라우트 export를 무효화 대상에서 빼고, 라우터가 새 모듈을 쓰며, loader가 바뀌면 지금
  화면의 loader를 다시 돌린다(HDR).
  - 바꾼 것(§10.2): hmr-parser `ignoredExports`, lithent-vite `api.lithentHmr`(`LithentHmrApi`), 라우터 플러그인의 라우트 모듈
    accept·`virtual:lithent-router/hmr`·개발 전용 `createBrowserRouter` 등록. 라우터 런타임 0B(5,981B 그대로, 전역 등록안은 +12B였다)
  - 결과: 화면 수정은 그 모듈의 컴포넌트만 다시 마운트(lithent HMR의 동작, 다른 상태·스크롤 유지, loader 안 돎), loader 수정·
    가져오는 파일 수정·handle 수정은 새로고침 없이 새 데이터. data mode는 RR처럼 대상이 아니다
  - 발행: `@lithent/hmr-parser`·`@lithent/lithent-vite` 다음 버전이 필요하다(lithent-vite는 DC-23으로 이미 예정). 옛 lithent-vite와
    쓰면 예전처럼 새로고침된다(코드를 붙이지 않음)
  - 버린 안: (B) 새로고침 문서화와 화면 컴포넌트 분리 — 알아야 피하는 구조. (C) 소스 문자열 비교 — 가져오는 파일이 바뀌면 옛
    loader가 조용히 남는다
- [x] **DC-26 M-4는 코어가 약속하는 것을 확인한다: 글자 손실 없음, base보다 빠른 키 처리, 같은 최종 화면 (F-3).** (사용자,
  2026-12-03, A) 사실: 행 6,000개를 새로 그리면 두 코어 모두 commit 한 번에 100~380ms 멈춘다. lithent-concurrent는 build만
  나누고 commit은 나누지 못한다(RC-10, 그 README에 적힘). React의 commit도 나누지 않고, 멈춤의 큰 부분은 DOM을 넣은 뒤의 배치·그리기라
  commit을 나눠도 50ms 아래를 보장하지 못한다. 글자는 잃지 않고, 키 이벤트는 concurrent가 base의 절반 이하 시간에 처리한다.
  - 바꾼 것: M-4 통과 기준을 "빠진 글자 없음(두 코어), concurrent의 키 처리 지연 최대가 base보다 작음, 두 코어 같은 최종 화면"으로
    고쳤다. 프레임 간격·long task는 기록만 한다(`manual-checks/m4.cjs`). RQ-10의 "입력이 막히지 않는다"는 build 동안의 약속이다
  - 문서: 라우터 가이드의 두 코어 절(영어·한국어)과 skills `reference/router.md`에 "다 만든 화면을 붙이는 commit은 두 코어 모두 한
    번에 해서, 행이 수천 개인 화면은 그때 한 번 멈춘다 — 나눠 그리거나 가상 스크롤"을 적었다
  - 버린 안: (B) 기준을 유지하고 lithent-concurrent의 commit 분할을 먼저 한다 — 라우터와 별개인 큰 코어 작업이고(반쯤 붙은 화면을
    감춰야 함, 코어 크기 증가), 배치·그리기 비용 때문에 그래도 기준을 못 맞출 수 있으며, 라우터 발행이 그 뒤로 밀린다

- [x] **DC-1 기준 모델은 RR(8.x)의 data·framework mode다.** (사용자, 2026-11-26) 계층·용어·데이터 모델을 RR과 같게 둬서
  RR framework mode 기능을 나중에 옮기기 쉽게 한다. TanStack은 기능 단위로만 후속 후보로 둔다.
- [x] **DC-2 라우트 정의는 4계층.** (사용자, 2026-11-26 — 이 범위로 문서 설계를 요청) ① data mode 라우트 객체
  ② `routes.ts` config + Vite 플러그인 ③ RR 호환 `flatRoutes()` ④ 디렉토리 중첩 규칙은 공식 기능이 아니라 문서 예제.
  근거: RR도 파일 규칙을 "config를 만드는 함수"로 두고, config에서는 사용자가 파일 위치를 정한다. 모든 규칙이 같은 config를
  만들므로 core는 하나다.
- [x] **DC-3 패키지는 `@lithent/router`.** (사용자, 2026-11-26) `packages/router`, 하위 경로 진입점 5개(§2). 근거: 0.x로 코어와
  따로 버전을 올리고, Node 전용 플러그인 코드를 `lithent` 패키지에 넣지 않는다. 비용: 새 패키지의 신뢰 발행 설정(Phase 7·12).
  버린 대안: `lithent/router` 하위 경로.
- [x] **DC-4 1차 loader는 서버·브라우저 둘 다에서 실행.** (사용자, 2026-11-26) 같은 loader가 SSR은 서버, 클라이언트 이동은
  브라우저에서 돈다. 근거: RR data mode + `createStaticHandler` 구성과 같고 지금 `preload`와 같아 1차 범위가 작다. RR framework
  mode식 서버 전용 `loader` + `clientLoader` + 데이터 요청은 후속이며, 라우트 모듈 계약이 넓어질 뿐 1차 계약은 바뀌지 않는다.
  버린 대안: 처음부터 서버 전용 loader.
- [x] **DC-5 라우트 컴포넌트 데이터는 props `{ loaderData, params, matches }`.** (사용자, 2026-11-26) 근거: RR framework mode의
  `Route.ComponentProps`와 같은 이름이고, lithent render 함수가 props를 매번 새로 받는다.
- [x] **DC-6 읽기 함수는 RR 이름, setup에서 인자 없이 호출, `.value`로 읽는다.** (사용자, 2026-11-26) `useParams` 등(§6.2),
  안에서 `useRenew()`. 근거: RR 코드를 옮길 때 이름을 바꾸지 않는다. 호출 시점이 다르다는 점은 문서 첫머리에 적는다.
  버린 대안: lithent식 이름(`routeParams(renew)` 등).
  **고침 (사용자, 2026-11-29)**: 공개 읽기 함수는 어디서 불러도 첫 render부터 정확해야 한다(RQ-17). 가장 가까운 라우트를 알아야
  하는 `useLoaderData()`·`useRouteError()`는 두지 않고 props(`loaderData`·`error`)와 `useRouteLoaderData(id)`로 대신한다.
  `useParams()`는 전체 params를 라우터 상태에서 읽어 위치가 필요 없게 한다. 근거: 늦게 마운트된 컴포넌트에서 이 함수들이 첫
  render에 `undefined`를 주는 문제를, 코어를 바꾸지 않고(DC-19) 사용자가 피해 다닐 규칙도 남기지 않고 없앤다. RR v7 이후
  framework mode도 props(`loaderData`·`error`)를 권한다. 대가: RR 코드의 `useLoaderData`·`useRouteError`는 옮길 때 props로 바꾼다.
- [x] **DC-7 같은 라우트에서 params만 바뀌면 인스턴스를 유지한다.** (사용자, 2026-11-26 — 설계자 제안 "다시 마운트"와 다르게 결정)
  RR과 같은 동작이라 DC-1과 맞는다. 결과: setup에서 읽어 둔 값이 낡을 수 있으므로 문서·템플릿은 render props에서 읽는 형태만
  보여 주고, 주소마다 초기화할 상태는 keyed 자식 패턴(§6.1)을 쓴다. 템플릿의 페이지별 키 초기화(create-lithent-templates DC-6)는
  이 패턴으로 옮긴다(§13.1). 버린 대안: 그 라우트의 params가 바뀌면 다시 마운트.
- [x] **DC-8 대기 UI는 RR과 같다: 커밋 전까지 이전 화면을 유지한다.** (사용자, 2026-11-29) push URL은 커밋 때 바뀌고 표시기는
  `useNavigation()`으로 그린다(§5.2). 근거: 유지가 기본이면 교체 화면은 사용자가 만들 수 있지만 반대는 안 된다. loader가 빠르면
  깜빡임이 없다. RR과 같아 DC-1과 맞는다. 템플릿은 상단 표시기를 쓴다(§13.1). 버린 대안: 지금 템플릿처럼 즉시 로딩 화면으로 교체.
- [x] **DC-9 concurrent 우선순위는 `priority: 'auto'` 기본.** (사용자, 2026-11-29 — 설계자 추천 채택) concurrent 코어면 이동 후 새 화면
  빌드(최종 커밋 알림)를 `deferRender`로, base 코어면 sync로 그린다. `loading` 알림은 항상 sync라 표시기가 바로 뜬다. `'sync'`·
  `'deferred'`로 바꿀 수 있다(§8). 근거: concurrent 코어를 고르는 이유가 무거운 화면에서 입력이 막히지 않는 것이고(README 10,000행
  입력 지연 sync 275ms → deferred 35ms), RR v7도 이동 상태 갱신을 기본으로 `startTransition`으로 감싼다. 한계: 총 시간은 줄지 않고
  커밋은 나눌 수 없다(RC-10). Phase 1에서 sync와 최종 DOM이 같음을 확인했다. 버린 대안: `'sync'` 기본, 옵션 없이 항상 `'auto'`.
- [x] **DC-10 SSR 데이터는 요청별로 전달하고 전역을 쓰지 않는다.** (사용자, 2026-11-29) `createStaticHandler`가 요청 하나의
  결과를 `context`로 만들고 `StaticRouterProvider`가 props·라우트 context로만 넘긴다(§9.1). 근거: 전역 하나를 요청들이 나눠 쓰면
  설정과 렌더 사이에 `await` 하나만 들어가도 다른 요청의 데이터가 렌더된다. 중첩 라우트에서는 데이터가 라우트 id별 맵이 되고,
  비동기·스트리밍 렌더로 가면 전역 방식은 쓸 수 없다. DC-5로 컴포넌트가 이미 props에서 읽으므로 추가 비용이 거의 없다.
  create-lithent-templates DC-12("렌더가 동기라 전역으로 충분")를 이 기능 범위에서 다시 열어 바꾼다. 버린 대안: 이전용으로
  `getPreloadData()` 전역 호환을 남기기.
- [x] **DC-11 라우트 오류 화면 export 이름은 `ErrorBoundary`.** (사용자, 2026-12-01 — "메인 병합하고 ErrorBoundary로 진행해줘")
  근거: `lithent` 1.27.0의 helper `<ErrorBoundary>`로 라우트 안 render 오류까지 RR과 같은 곳에 그리므로(§7.4) 이름과 동작이 같다.
  RR 라우트 모듈을 옮길 때 export 이름을 바꾸지 않는다. props 타입은 helper의 `ErrorBoundaryProps`와 겹치지 않게
  `RouteErrorBoundaryProps`(설계자 정리). 버린 대안: `ErrorView`(render 오류를 잡지 못할 때를 위한 이름이었다).
  아래는 결정 전 기록:
  코어 오류 경계(§7.1, +267B)를 넣을지에 달렸다. 넣지 않으면 추천 `ErrorView`
  (이름이 render 오류까지 잡는다고 약속하지 않는다, 경계가 생겨도 맞는 이름). 넣으면 `ErrorBoundary`(RR 이름, 동작도 같아진다).
  넣지 않아도 라우터가 새로 만드는 라우트의 오류는 그릴 수 있다(§7.2). 중간안(§7.3, 코어 +45B)이면 라우트 안 render 오류를 모두
  그리므로 `ErrorBoundary`도 동작과 맞는다. **2026-12-01: `lithent` 1.27.0의 helper `<ErrorBoundary>`로 라우트 안 모든 render 오류를
  그릴 수 있음을 확인(§7.4) → 설계자 추천 `ErrorBoundary`(RR 이름).**
- [x] **DC-12 앱 디렉토리 기본값은 `src`.** (사용자, 2026-12-01 — "좋아 추천안으로") `appDirectory: 'src'`, `src/root.tsx`, `src/routes.ts`,
  라우트 파일은 `src/routes/…`. 근거: create-lithent 템플릿과 lithent 프로젝트의 `src/` 관례와 같아 템플릿 이전 때 폴더 구조가 덜 바뀐다.
  RR에서 오는 프로젝트는 `lithentRouter({ appDirectory: 'app' })` 한 줄이면 된다. 버린 대안: RR 기본값 `app/`.
- [x] **DC-13 express 템플릿의 라우트 정의는 `flatRoutes()`(B), 손으로 적는 `routes.ts`는 같은 파일에 주석으로.** (사용자, 2026-12-02 —
  "B로 하고.. A는 그래도 템플릿에 주석으로 넣어주고 주석이랑 설정 변경하면 바로 쓸수 있게.. 가이드 해줘") 페이지는 파일을 더해 만든다:
  `routes/_index.tsx`, `routes/$category.tsx`, `routes/$category_.$recipe.tsx`(§13.1). `src/routes.ts`의 주석을 바꾸면 손으로 적는
  방식(`index`·`route`)으로 바로 바뀌고, 라우트 id가 같아 다른 코드·설정은 그대로다. 템플릿 README에 바꾸는 법과 섞는 법을 적는다.
  근거(사용자 선택): 지금 템플릿처럼 파일을 더하면 페이지가 생긴다. 설계자 추천이었던 A(`routes.ts`에 직접 적기)는 주석으로 남겨
  한 줄 바꿔 고를 수 있게 한다. 주의: 지금 템플릿의 `_`(param)와 RR 규칙의 `_`(경로 없는 레이아웃)가 뜻이 달라 주석과 README에 표로 적는다.
- [x] **DC-14 basic 템플릿은 data mode(A), 프레임워크 모드는 주석으로.** (사용자, 2026-12-02 — "그래 여기는 a로 하고 b도 주석처리해서
  설정이랑 주석 풀면 사용 가능하도록 해놔") `src/router.ts`에 `createBrowserRouter`와 라우트 객체(`lazy`), 플러그인 없음. 프레임워크
  모드는 `vite.config.js`·`src/routes.ts`·`src/router.ts`의 주석을 풀면 바로 동작하게 두고, 파일 이름과 라우트 id를 express·프레임워크
  모드와 같게 해 페이지 코드는 바꿀 것이 없다(§13.2). 근거: basic은 가장 단순한 시작점이고, 두 템플릿이 프레임워크 모드(express)와
  data mode(basic)를 하나씩 보여 준다. 버린 대안: (C) 지금 손으로 쓴 라우터 유지.
- [x] **DC-15 런타임 크기 예산은 보통 앱 조합 brotli 6,000B.** (사용자, 2026-12-01 — 크기 작업을 먼저 하고 결과로 정하기(B), 이어서
  "brotli 6,000B로 진행해줘") 보통 앱 조합(`createBrowserRouter`·`RouterProvider`·`Outlet`·`Link`·`NavLink`·`useParams`·`useNavigation`·
  `useRouteLoaderData`·`ScrollRestoration`·`redirect`·`data`·`isRouteErrorResponse`)을 esbuild로 minify(`lithent` 외부)한 brotli. 크기 작업 뒤
  5,804B(gzip 6,337B), 여유 약 3%. 단위는 코어·`lithent/element` 검사와 같은 brotli. 검사는 Phase 7에서 `scripts/size-report.js`에 넣었다(§14.1, CI `pnpm size`).
  버린 대안: 처음 제안 ≤ 4.0KB gzip(순위 매칭·lazy·응답 처리·스크롤 같은 정한 기능을 빼야 닿는다).
- [x] **DC-16 서버 요청 변환은 프레임워크와 무관한 `@lithent/router/node`(C).** (사용자, 2026-12-02 — express 말고 다른 서버도 지원할
  경우 어느 쪽이 확장에 좋은지 물은 뒤 "그래 C로 하고 phase 9 진행해줘") `toRequest(req, res?, { origin? })`와
  `sendResponse(res, response)`, Node 내장만 사용(§9.3). 근거: Express·Fastify·Koa·`node:http`가 모두 같은 Node 요청·응답 위에 있어
  변환 하나로 덮이고, Fetch 서버는 변환이 필요 없다. 연결 끊김 중단·header·Set-Cookie·body 스트림 같은 까다로운 부분을 한 곳에서
  고치고 시험한다(RR의 `@react-router/node` + 얇은 `@react-router/express`와 같은 구성). 버린 대안: (A) 템플릿 안 함수(템플릿마다
  복사, 고친 내용이 배포된 프로젝트에 닿지 않음), (B) `@lithent/router/express`(서버마다 진입점과 의존이 는다).
- [x] **DC-17 배포 순서는 라우터 npm 발행 → 템플릿 병합.** (사실 기반, 2026-11-26) 템플릿은 GitHub main에서 바로 배포되므로,
  발행 전에 병합하면 새 프로젝트가 없는 패키지를 설치하려다 실패한다.
- [x] **DC-18 스크롤은 RR처럼 `<ScrollRestoration />`을 넣었을 때만 다룬다(B).** (사용자, 2026-12-01 — "그래 B로 진행해줘")
  동작은 RR과 같다: PUSH·REPLACE는 맨 위(`preventScrollReset`으로 끔), hash는 그 요소, POP은 저장한 위치. 위치는 `getKey`(기본
  `location.key`)로 `sessionStorage`에 저장해 새로고침 뒤에도 복원한다. 템플릿은 루트에 기본으로 넣는다. §6.4.
  근거: RR에서 옮기는 코드의 루트 `<ScrollRestoration />`이 그대로 동작하고, 새로고침 뒤 복원까지 되며, 스크롤을 직접 관리하는
  앱은 넣지 않으면 되어 끄는 방법을 찾을 필요가 없다. 안 쓰면 번들에서 빠진다. 버린 대안: (A) 라우터가 기본으로 처리하고 위치는
  메모리에만 저장(처음 제안 — 새로고침하면 위치를 잃고, 직접 관리하는 앱은 끄는 옵션을 찾아야 한다).
- [x] **DC-21 첫 로드에서 loader를 기다리는 동안 그릴 것은 RR처럼 라우트 모듈의 `HydrateFallback` export(A).** (사용자, 2026-12-01 —
  "그래 A로 진행해줘") SSR 데이터 없이 처음 열 때(라우터 `initialized: false`), loader가 있는데 데이터가 아직 없는 첫 매치에서 그 라우트의
  `HydrateFallback`을 그리고 그 아래는 그리지 않는다. loader 없는 위쪽 라우트는 평소대로 그린다(RR과 같음). `HydrateFallback`이 없으면
  아무것도 그리지 않는다. loader가 끝나기 전에 라우트 컴포넌트를 `loaderData` 없이 그리는 일은 없다(RQ-17의 원칙). 근거: RR 라우트
  모듈이 그대로 옮겨지고, SPA(basic 템플릿)에서 로딩 화면을 보여 줄 방법이 분명하다. 버린 대안: (B) 아무것도 그리지 않고 앱이
  `index.html`에 정적 표시를 둔다. SSR(`hydrationData`)에서는 이 상황이 생기지 않는다.
  #171에서 중첩·lazy·middleware 대기와 provider 기본값을 추가했다. 현재 선택 규칙은 [DC-48](../router-hydration-hooks/DESIGN.md)을 따른다.
- [x] **DC-22 routes 폴더 바로 아래 파일은 라우트 모듈만 라우트다(B).** (사용자, 2026-12-01 — "추천안으로 해줘") 라우트 모듈 확장자
  (`.js .jsx .ts .tsx .md .mdx`, 폴더 라우트와 같은 목록)가 아닌 파일(`styles.css`, `data.json`, `LICENSE`)은 라우트가 아니다(§11).
  근거: RR은 이런 파일도 라우트로 보아 `routes/about.css`가 `about.tsx`와 id가 겹치면 정렬 순서상 이겨 페이지가 비고 경고 한 줄만
  남는다. 사용자가 `ignoredRouteFiles`를 알아야 피하는 동작이라 두지 않는다. RR에서 동작하는 프로젝트의 결과는 같다. RQ-12에 예외
  한 줄, 차등 검사는 RR 쪽에서 그 파일들을 빼고 비교한다. 버린 대안: (A) RR과 같게(어떤 파일이든 라우트).
- [x] **DC-23 `@lithent/lithent-vite`는 앱 파일만 HMR로 변환한다(A).** (사용자, 2026-12-02 — "A로 하고 phase 10 진행해줘")
  `node_modules`(Vite가 미리 묶은 의존성 포함)는 늘 빼고, `include`를 주지 않으면 프로젝트 루트 밖 파일도 뺀다. `include`를 주면
  루트 밖 파일(모노레포의 옆 패키지 소스)도 변환한다. 근거: 라이브러리 코드는 HMR 경계가 아니며, 링크된 라우터 빌드를 감싸 개발
  서버 hydration이 깨졌다(§13.3). React의 Vite 플러그인도 `node_modules`를 변환하지 않는다. 비용: 옆 패키지 컴포넌트를 HMR로
  고치던 모노레포 사용자는 `include`가 필요하다(README·CHANGELOG에 적음). `@lithent/lithent-vite` 다음 버전으로 발행한다.
  버린 대안: (B) 그대로 두기, (C) 라우터 빌드에 건너뛰기 표시.
- [x] **DC-20 브라우저 문서당 `RouterProvider`는 하나.** (사용자, 2026-11-29 — "앱 하나에서 프로바이더가 2개 생길 가능성은 없어
  보인다, 문서에 잘 설명해 두면 된다") 두 번째 마운트는 오류. 근거·영향·막히는 경우는 §6.2. 여러 라우터가 실제로 필요해지면
  라우터에 묶인 함수를 후속으로 더한다. 사용자 문서(Phase 10)에 이유와 영향을 설명한다.
- [x] **DC-19 라우트 context 전달은 후보 A(라우터만, 코어 무변경).** (사용자, 2026-11-29 — 설계자 추천 채택, 같은 날 B를 측정한
  뒤 다시 확인) 근거: 첫 빌드·이동·서버 렌더·hydration이 정확하고, context를 공개 읽기 함수가 아니라 라우터 내부(`Outlet`)만
  쓰게 하면(DC-6 고침, RQ-17) 늦은 마운트 문제가 사용자에게 드러나지 않는다. RQ-14(코어 무변경)를 지킨다.
  **후보 B는 채택하지 않는다** (사용자, 2026-11-29): 측정한 이득(늦은 마운트의 render 2 → 1번, 서버에서 쓸 수 있는 owner 정보)이
  작고, 모든 앱의 컴포넌트 생성 경로에 비용이 붙는다. 사용자는 성능을 더 중요하게 본다. 문제의 원인은 React식 위치 의존 hook을
  따라 한 데 있으므로 API 쪽에서 없앤다. Phase 1과 측정에서 비교한 내용:
  - 탈락: `lithent/helper`의 `createContext` — Provider를 `mountReadyCallback`에서 찾는데, 서버 렌더에서는 이 콜백이 돌지 않아
    `Outlet`이 서버 HTML에서 빈다.
  - 탈락: setup·render 시점에 부모 사슬 찾기 — 두 코어 모두 그 시점에는 컴포넌트 WDom(`vd`)이 아직 없다.
  - 탈락: 라우트 컴포넌트의 render를 감싸기 — 업데이트 중에는 `h()`가 resolver를 돌려주고 render가 끝난 뒤 풀리므로 효과가 없다.
  - 후보 A (라우터만, 코어 무변경): 라우트 id key + render 스택(첫 빌드·이동·서버 렌더·hydration 정확) + 늦은 마운트는
    `mountReadyCallback`에서 부모 사슬로 찾고 renew. 늦게 마운트된 컴포넌트의 **첫 render는 context 없이** 돈다(DC-6을 고치기
    전 API 기준: `useParams()`·`useLoaderData()`가 그 한 번은 `undefined`). 화면에는 보이지 않지만(그리기 전 마이크로태스크에서
    다시 그림) 사용자 코드가 `undefined`를 견뎌야 했다. DC-6 고침(RQ-17) 뒤에는 이 fallback을 라우터 내부의 `Outlet`만 쓴다.
  - 후보 B (작은 코어 추가): 컴포넌트를 **만든 컴포넌트(owner)**를 코어가 기록한다. 늦은 마운트까지 setup에서 정확해진다.
    비용: 두 코어 수정, 코어 크기, RQ-14("코어 무변경") 변경. 측정 결과는 바로 아래.
  - 후보 B 측정 (2026-11-29, 패치는 scratch에만 두고 저장소에 넣지 않음):
    - 방식 B2: `h()`가 resolver를 만들 때 그 순간의 `compKeyRef`(지금 render 중인 컴포넌트 = 만든 쪽)를 `ow`로 싣고,
      `initMountHookState`가 컴포넌트 정보에 `ow`로 기록한다. `copyResolver`는 원래 `ow`를 넘긴다. 라우터는 이미 export된
      `getComponentSubInfo(key, 'ow')`로 사슬을 오른다(새 export 없음). 수정: `src/types/index.ts`, `src/utils/universalRef.ts`
      (두 코어 공유), `src/wDom.ts`, `lithentConcurrent/src/wDom.ts` — 39줄 추가, 11줄 삭제.
    - setup 시점의 `compKeyRef`를 기록하는 방식(B1)은 쓰지 않는다: 두 코어 모두 다시 그린 뒤 `compKeyRef`를 되돌리므로, diff
      단계에서 풀리는 늦은 마운트는 엉뚱한 키를 본다(코드 확인).
    - 크기(`scripts/size-report.js`, brotli): base **4,774B → 4,793B (+19B)**, 예산 4,800B의 여유 26B → **7B**.
      concurrent 6,690B → 6,703B (+13B), 예산 여유 2,297B.
    - 정확도(스파이크 E2, 두 코어): fallback 10회 → **0회**. 늦게 마운트된 `Details`와, 이미 있는 하위 라우트가 같은 diff에서
      먼저 다시 그려지는 순서의 `Details2` 모두 **첫 render부터** `{ depth: 1, category: 'soups' }`. 서버 렌더·hydration 결과 같음.
    - 기존 테스트: 패치를 넣은 채 `pnpm test:dual` 통과 — base 511, concurrent 390 + helper 8, 위성 두 코어 모두 패치 전과 같은 수.
      측정 뒤 코어를 되돌리고 dist를 다시 빌드했다(base 4,774B, concurrent 6,690B로 복귀).
    - 더 작은 변형: `copyResolver`가 `ow`를 넘기지 않으면 +13B(4,787B)지만, 다른 자리에서 다시 쓰는 복사 노드에 그 순간의
      엉뚱한 키가 붙을 수 있다. `ow`가 없으면 fallback으로 가서 안전하지만 틀린 `ow`는 조용히 틀린 context를 주므로 쓰지 않는다.
    - 자리 만들기 조사 (base, 같은 측정, 코드를 통째로 뺐을 때의 **상한** — 코어 밖으로 옮기는 연결 비용과 호환성 작업은 빠져 있다):
      hydration 분기 −24B(4,750B), portal 처리 −41B(4,733B), custom element 속성 처리 −73B(4,701B). 기존 남은 후보
      bundle-size DC-5(Terser 플러그인 제거)는 −2B. 작은 정리는 [bundle-size](../bundle-size/REQUIREMENTS.md) 작업에서 이미
      적용됐다. 결론: B를 위해 다른 곳을 지금 줄일 필요는 없다(4,793B는 4,800B guard 안). "~4.8KB" 문구는 4,849B까지 유지된다.
    - 크기 밖의 이득: 늦게 마운트된 context 사용 컴포넌트의 render가 2번 → 1번(스파이크, 두 코어), fallback의 부모 사슬 탐색과
      추가 renew가 없어진다. setup에서 "누가 만들었나"를 서버·브라우저 모두 동기적으로 알 수 있어, 자식을 직접 만드는 구조의
      범위 기능(라우터, i18n·테마 같은 하위 트리 범위)이 `mountReadyCallback` 없이 서버 렌더에서도 동작한다. Provider가 받은 자식을
      감싸는 패턴(`lithent/helper` context)은 이것만으로 풀리지 않는다.
    - 크기 밖의 비용(미측정, B를 진행하면 코어 단계에서 확인): 컴포넌트 생성마다 필드 하나 — 기존 성능 절차(로컬 선별 + Mac 공식
      러너)로 확인. 오래 보관한 노드가 만든 쪽 props를 붙잡을 수 있음 — 기존 retained-tree heap 검사로 확인.
    - 한계: 기록하는 것은 트리 위치가 아니라 **만든 쪽**이다. 라우터는 `RouteRenderer`가 라우트 컴포넌트를 직접 만들어 정확하지만,
      `<Provider><Panel /></Provider>`처럼 같은 render에서 감싸는 `lithent/helper` context의 서버 렌더 공백은 이것만으로 메워지지
      않는다. 모듈 최상위에서 만든 노드(hoisted)는 `ow`가 `null`이라 지금의 fallback으로 간다.
  - 처음 설계자 추천(같은 날): A로 시작하고 B는 후속 후보로 둔다. 이후 B를 측정하고 DC-6을 고쳐 B는 기각했다(위).

## 16. 결정 → 검증

| 결정 | 검증 |
|---|---|
| DC-1 | 매칭 순위·이동 순서 단위 테스트가 RR 사례를 그대로 옮긴다 (Phase 2·3) |
| DC-2 | `routes.ts` 헬퍼, `flatRoutes()`, 직접 만든 규칙이 같은 config 형식을 내고 섞어 쓸 수 있다 (Phase 5·6, M-5·M-6) |
| DC-3 | 설치 소비자 검사 (Phase 7) |
| DC-4 | hydration에서 loader 미실행, 이동 시 브라우저 실행 테스트 (Phase 4), M-3 |
| DC-5·DC-6 | `mount`·`lmount` 컴포넌트 테스트, 구독 해제 테스트 (Phase 1·3). RQ-17: 읽기 함수마다 첫 빌드·늦은 마운트·서버 렌더·hydration에서 **첫 render 값**이 정확한지 (Phase 3·4), M-1 |
| DC-7 | params만 바뀔 때 setup이 다시 돌지 않고 props가 갱신되는지, keyed 자식 패턴이 초기화하는지 테스트 (Phase 1·3), M-1 |
| DC-8 | 대기 중 이전 화면 유지·중단 테스트 (Phase 3), M-1 |
| DC-9 | 두 코어 테스트(`auto`·`sync`·`deferred` 각각, `loading` 알림이 sync인지), M-4 |
| DC-10 | 동시 요청 테스트 (Phase 4) |
| DC-11 | 오류 배정 테스트 — loader 오류와 render 오류가 같은 `ErrorBoundary`로, 이동 뒤 해제, 두 코어 (Phase 3), SSR·hydration (Phase 4) |
| DC-12·DC-13·DC-16 | `check:scaffold` 두 코어 (Phase 9) |
| DC-14 | basic 빌드·e2e (Phase 9) |
| DC-15 | 크기 측정 (Phase 7) |
| DC-17 | 릴리스 순서 (Phase 12) |
| DC-18 | 스크롤 테스트 — `<ScrollRestoration>` 없을 때 스크롤 불변, 있을 때 PUSH·REPLACE·POP·hash·`preventScrollReset`·`getKey`·저장소 없음, 두 코어 (Phase 3), M-2 |
| DC-19 | 스파이크 결과 (Phase 1, §17). 늦게 마운트된 `Outlet`이 같은 갱신 안에서(그리기 전) 채워지는지 테스트 (Phase 3) |
| DC-20 | 두 번째 `RouterProvider` 마운트가 오류를 내고, 앞의 것을 정리한 뒤에는 마운트되는지 테스트 (Phase 3), 문서 설명 (Phase 10, M-7) |
| DC-22 | `flatRoutes` 단위 테스트(모듈이 아닌 파일은 라우트 아님, `about.css` + `about.tsx`), 차등 검사 (Phase 6), M-6 |
| DC-23 | lithent-vite 변환 테스트(루트 안·`node_modules`·루트 밖·`include`), 저장소 안 템플릿 `dev` hydration, HMR e2e |
| DC-24 | `src/tests/core-inputValue.test.tsx`(두 코어): `value` 없는 input·checkbox가 부모 갱신 뒤 그대로, 파일 input에 값을 쓰지 않음, `value={0}` → `"0"`, `null`·`undefined` → `''`, 제어 입력은 갱신마다 값으로, `value`를 빼면 한 번 `''`. M-4 사본의 헤더 비제어 입력란(`manual-checks/m4.cjs` 관찰) |
| DC-25 | hmr-parser: 무시할 export를 비교에서 뺌·없으면 예전처럼 무효화. lithent-vite: `api.lithentHmr`의 이름·코드를 받고 컴포넌트 없는 모듈·SSR 구분. 라우터(`vite.test.ts`): loader 변경→같은 URL replace로 다시 실행, 같은 소스면 안 돎, 가져오는 파일 변경→다시 실행, handle 변경, 화면 밖 라우트, 라우터 없음·dispose·hash→새로고침, 진행 중 이동 뒤·basename, 개발 서버 연결(설치된 패키지보다 먼저 resolve)·빌드·Vitest에서 꺼짐. M-5(`manual-checks/m5.cjs`) |
| DC-26 | M-4(`manual-checks/m4.cjs`): 경우 4가지(새 화면·같은 라우트 갱신 × 요소·컴포넌트)마다 두 코어 빠진 글자 없음, concurrent 키 지연 최대 < base, 두 코어·매 실행 같은 최종 화면, 페이지 오류 없음. 프레임 간격·long task는 기록 |
| DC-27 | `scripts/tests/npm-placeholder.test.mjs`: README·package.json만 있는 `0.0.0`(저장소·디렉토리 메타데이터, 코드·스크립트 없음), npm에 이미 있는 패키지·정책 밖 패키지·비어 있지 않은 출력 디렉토리·`0.0.0` 이하 버전 거절(registry 확인을 빼면 실패). baseline 순서는 릴리스 계획의 "Published baseline is missing" 검사(기존). `scripts/tests/release-consumers.test.mjs`: 후보의 선택 peer를 설치해 그것을 쓰는 진입점이 로드되고, 타입 전용 진입점은 건너뜀(각각 고치기 전 실패). 실제 라우터 0.1.0 계획 소비자 통과 |
| DC-28 | `pnpm size`(`scripts/size-report.js`)로 `ROUTER_TYPICAL` 실측·압축 검증, tree-shaking 확인(미사용 export 0B) (Phase 17) |
| DC-29 | `createRouterHooks(router)` 바인딩 읽기 함수 8종 + `<RouterProvider isolated />` 공존·비isolated 중복 마운트 오류·늦은 마운트·구독 해제 테스트(두 코어) (Phase 13, M-10) |
| DC-30 | `<Meta />`·`<Links />` SSR·hydration·클라이언트 이동·가장 깊은 `meta` 승리·`links` 병합/중복 제거·오류 화면 `error` 인자·HMR `meta`/`links` 갱신 테스트(두 코어 + SSR + Vite) (Phase 14, M-10) |
| DC-31 | `serverLoaders: true` 클라이언트 빌드에서 서버 `loader`·전용 import 제거 검증, `?_data=` 배치 요청(성공·redirect·ErrorResponse·Error·basename·`_data` 스트립), `clientLoader`·`serverLoader()`·`clientLoader.hydrate = true`, 0.1.0 호환(`serverLoaders: false`), 분할 모듈 HMR/HDR 테스트(두 코어 + SSR + Vite) (Phase 15, M-11) |
| DC-32 | `validateSearch`(순수 함수·Standard Schema·오류 경계·loader/props/`useRouteSearch`), `staleTime` 캐시·라우트 override·`invalidate`·같은 URL 우회, `preloadRoute`·`<Link preload="intent"|"render"|"none">`·`preloadDelay`·캐시 워밍 테스트(두 코어 + SSR) (Phase 16, M-12) |
| DC-33 | `helper/src/tests/errorBoundary.test.tsx` 29·30(`resetKeys` 복구·`Object.is(NaN, NaN)`·새 오류 재포착, 두 코어), `@lithent/router` `components.test.tsx` render 오류 리셋 + `error-reset` 변이 (Phase 18, M-13) |
| DC-34 | `packages/router/src/tests/vite.test.ts` 실제 `node_modules` 픽스처의 `ssrLoadModule`·`vite build --ssr` alias 회귀 테스트 + `concurrent-subpath-alias` 변이 + 실측 매트릭스(§8) (Phase 19, M-13) |
| DC-35 | `actions.test.tsx` 7개(GET/POST `<Form>`, `submitting`→`loading`→`idle`, `actionData`/`useActionData`/`createRouterHooks`, PUT/PATCH/DELETE·redirect·405·`?index`, `clientAction`+`serverAction()`, `?_data=` POST/`Set-Cookie`, SSR POST+hydration), `split-route.test.ts` action 분할, `vite.test.ts` `serverLoaders` action SSR 실행 e2e, 변이 `action-cache-clear`/`action-index-target`, `pnpm size`(8,442/8,500B, 0B tree-shake) (Phase 20, M-13) |
| DC-36 | `fetcher.test.tsx`(두 코어 + SSR: 다중 독립 concurrent fetcher, `{ key }` 공유 fetcher, `fetcher.load` / `fetcher.submit` GET·POST·PUT·PATCH·DELETE, `<fetcher.Form>`, `submitting`→`loading`→`idle` & `staleTime` 캐시 무효화·loader 재검증, redirect·404·405·throw 오류 경계, `serverLoaders: true` `?_data=` GET/POST, `clientLoader`/`clientAction`, `basename`, `isolated` + `createRouterHooks`, unmount·`dispose()` 중단/정리, `useFetchers()`), 변이 검사, `pnpm size`(≤ 8,500B, 미사용 앱 0B) (Phase 21·23, M-14) |
| DC-37 | `typegen.test.ts`(생성 단위 테스트 + 실제 `tsc --noEmit --strict` 양성/음성 검증: 중첩·동적/`:opt?`/`*` params 상속, `loader`/`clientLoader`(`hydrate` 유무), `action`/`clientAction`, `validateSearch`, `ErrorBoundary`, `meta`, 부모 `matches` 튜플, 다중 라우트 공유 파일, Vite dev/build/add/unlink·stale `.d.ts` 정리, `lithent-router typegen` CLI), 변이 검사, `pnpm size`(브라우저 런타임 0B, 코어 0B) (Phase 22·23, M-15) |
| DC-38 | `navigation-controls.test.tsx`(두 코어 + SSR: `shouldRevalidate` 일반 이동/쿼리/action/fetcher opt-out & opt-in, `router.invalidate()` 강제 재실행, Vite HMR `shouldRevalidate`, `useBlocker` boolean/함수·`<Link>`/`navigate`/`<Form>`/브라우저 `POP` 차단·`reset()` 히스토리 복원·`proceed()` 진행·다중 blocker·언마운트/`dispose()` 정리·`createRouterHooks`), 변이 검사, `pnpm size` (`useBlocker` 0B) (Phase 24·27, M-16) |
| DC-39 | `middleware.test.tsx`·`split-route.test.ts`(서버 `middleware`·브라우저 `clientMiddleware` 부모→자식 순서·`createContext`/`RouterContextProvider` 공유·redirect/오류 단락·응답 헤더 전파·`serverLoaders: true` `middleware` AST 제거), `prerender.test.ts`(Vite 빌드 SSG 정적/동적 경로 HTML+데이터 생성), `advanced-features.test.tsx`(`viewTransition` 커밋·저하·`useViewTransitionState`, `createHashHistory`·`createHashRouter` `#/` href·hashchange/popstate), 변이 검사 (Phase 25~27, M-17·M-18) |
| DC-40 | `pnpm size`(`scripts/size-report.js`)로 `ROUTER_TYPICAL` 실측·`ROUTER_BUDGET` 확정, `esbuild` 번들 검증으로 `useBlocker`·`createHashRouter`·`useViewTransitionState`·`createContext`·`prerender` 미사용 시 0B 및 코어 0B 무변경 확인 (Phase 27) |
| DC-41 | `scripts.test.tsx`·`prerender.test.ts`(두 코어 + SSR + `document.documentElement` hydration 무경고 검증: `<Scripts />` hydration 상태/`modulepreload`/entry script, `StaticRouterProvider` `nonce` → `<Scripts />`·`<ScrollRestoration />` 전파·개별 prop 우선, `globalName`·`crossOrigin`, SSG 중복 주입 방지), 변이 검사, `pnpm size`(`<Scripts />` 미사용 앱 0B) (Phase 28, M-19) |

## 17. Phase 1 스파이크 결과 (2026-11-29)

- 환경: Node 22.23.5, 이 브랜치에서 빌드한 `lithent`·`lithent-concurrent` dist, Vitest 4.1.12 + jsdom, Vite 8, Chromium(Playwright).
  스파이크 코드는 scratch에만 두었다(저장소 밖). 재현 방법: 아래 각 항목의 구성대로 작은 테스트를 만들면 된다.
- 프로토타입: 매칭, `subscribe`·`navigate`(sync/`deferRender`), `RouterProvider`·`RouteRenderer`(라우트 id key + render 스택)·
  `Outlet`, `useParams()`(`useRenew`, `mountCallback` 구독, 조각 비교), 늦은 마운트 fallback(`mountReadyCallback` + 부모 사슬).

| 항목 | 결과 (두 코어 같음) |
|---|---|
| E1 setup·render 시점의 부모 사슬 | 없음(`vd` 없음). `mountReadyCallback`에서는 있음. 서버 렌더에서는 `mountReadyCallback`이 돌지 않음 |
| E1 render 스택 | 첫 빌드·새 라우트 마운트·서버 렌더에서 정확. 기존 컴포넌트가 다시 그릴 때 새로 생긴 자식은 스택이 빔 |
| S1 중첩 라우트 `/pasta/carbonara` 첫 빌드 | 세 단계 모두 정확, fallback 0회 |
| S4 DC-7 `/pasta/carbonara` → `/soups/minestrone` | `Cat` setup 1회 유지, keyed 자식만 다시 마운트, `lmount` `Recipe`도 인스턴스 유지·새 params |
| S1 늦게 마운트된 `Details`·`Outlet` | 최종 DOM 정확. `Details` 첫 render는 `{ depth: undefined, category: undefined }`, ready 뒤 `{ 1, soups }` |
| S3 구독 해제 | 라우트가 빠질 때 구독 8 → 6 → 4개 |
| 서버 렌더 | HTML 정확, 구독 0개, fallback 0회 |
| hydration | 서버 노드 그대로 사용, 구독 8개, 이동 뒤 DOM 갱신·`section` 1개 |
| S5 sync 대 `deferRender` 커밋 | 모든 단계의 최종 DOM이 같음 |
| S2 alias 도달 (`node_modules` 안 가짜 패키지) | Vite 개발 서버 브라우저 ✅, `vite build` 브라우저 ✅, `ssrLoadModule` 기본 ❌ base / `ssr.noExternal` ✅, Vitest 기본 ❌ base / `server.deps.inline` ✅ |

- 스파이크 안에서 `lithent/ssr`의 hydration이 concurrent에서 `mountCallback`을 돌리지 않은 것은 symlink 배치 때문이었다:
  `lithent/ssr`의 실제 경로에서 `lithent-concurrent`를 찾지 못해 alias가 base로 돌아갔다. 코어 `render(…, true)`를 직접 부르면
  concurrent에서도 `mountCallback`이 돈다. alias를 파일 경로로 바꾼 뒤 hydration 시나리오가 concurrent에서도 통과했다.

## 18. 후속 기능 상세 설계 (#153·#150·#151·#152)

### 18.1 라우터 바인딩 읽기 함수와 `isolated` `RouterProvider` (#153, DC-29)

- `RouterProvider` props: `{ router: Router; isolated?: boolean }`.
  - `isolated`가 거짓(기본): 기존 DC-20 그대로. 이미 마운트된 기본 `RouterProvider`가 있으면 즉시 throw하고, 마운트 시 문서 전역 `mounted` 슬롯에 등록한다.
  - `isolated: true`: `getMountedRouter()` 검사 및 `setMountedRouter()` 등록을 건너뛴다. 따라서 메인 앱의 `RouterProvider`와 동시에 마운트할 수 있고, 정리(unmount) 시에도 메인 앱의 `mounted`를 지우지 않는다.
  - 내부 `RouteRenderer`·`Outlet`·`Link`·`NavLink`는 `currentContext()` 스택과 `mountReadyCallback` → `findContext(key)` 부모 사슬로 자기 `RouterProvider`의 `router`를 찾는다. `Link`·`NavLink`의 공통 `useLink`는 `isolated` 단독 환경에서도 늦은 마운트 시 초기 렌더에서 `routerOf` 예외를 던지지 않고 `findContext(key)`로 해소되며, 메인과 `isolated`가 공존할 때도 `findContext(key)`로 찾은 자기 라우터에 구독을 전환한다. 바인딩 훅이 필요하면 `createRouterHooks(router)`가 반환하는 훅을 사용한다.
- `createRouterHooks(router: Router)`:
  - 별도 export(`packages/router/src/hooks.ts` → `index.ts`). `ROUTER_TYPICAL`에 포함되지 않아 미사용 앱 +0B.
  - 반환 객체(`BoundRouterHooks`): `{ useParams, useLocation, useNavigation, useMatches, useRouteLoaderData, useSearchParams, useNavigate, useRouteSearch }`.
  - 각 함수는 `routerOf()` 대신 전달받은 `router`에 직접 구독한다(첫 빌드·늦은 마운트·서버 렌더·`RouterProvider` 바깥에서도 항상 해당 `router`를 읽음).

### 18.2 라우트 모듈 `meta`·`links` 및 `<Meta />`·`<Links />` (#150, DC-30)

- 라우트 객체·모듈 확장:
  ```ts
  type MetaDescriptor =
    | { title: string }
    | { charSet: 'utf-8' }
    | { name: string; content: string }
    | { property: string; content: string }
    | { httpEquiv: string; content: string }
    | { tagName: 'meta' | 'link'; [key: string]: unknown }
    | { 'script:ld+json': Record<string, unknown> }
    | Record<string, unknown>;

  type MetaArgs<L = unknown> = {
    data: LoaderData<L>;
    params: Params;
    location: Location;
    matches: UIMatch[];
    error?: unknown;
  };
  type MetaFunction<L = unknown> = (args: MetaArgs<L>) => MetaDescriptor[];

  type LinkDescriptor = { rel: string; href?: string; [key: string]: unknown };
  type LinksFunction = () => LinkDescriptor[];
  ```
- `<Meta />` (`packages/router/src/head.ts` → `index.ts`, `ROUTER_TYPICAL` +0B):
  - `router` 상태를 구독해 현재 `matches` 중 **`meta`를 가진 가장 깊은 매치**를 찾는다(RR 8.x 규칙, `!state.initialized` 로딩 라우트는 건너뛰어 초기 `data` 미준비 크래시 방지).
  - 해당 매치의 `meta({ data, params, location, matches, error })`가 돌려준 `MetaDescriptor[]`를 `<title>`, `<meta ... />`, `<link ... />`, `<script type="application/ld+json">` 요소 배열(Fragment)로 그린다.
  - `charSet`은 HTML 속성 `charset`으로, `httpEquiv`는 `http-equiv`로 매핑한다.
- `<Links />` (`packages/router/src/head.ts` → `index.ts`, `ROUTER_TYPICAL` +0B):
  - 현재 `matches`를 루트 → 잎(활성 오류 경계까지) 순서로 순회하며 `route.links()`의 결과를 병합한다.
  - 속성 키/값 조합이 동일한 디스크립터는 중복 제거(앞선 항목 유지)한 뒤 `<link ... />` 요소 배열로 그린다.
- SSR·hydration·클라이언트 이동:
  - 루트 `Layout`의 `<head>` 안에 `<Meta />`·`<Links />`를 두면, `renderToString(<StaticRouterProvider />)`가 `<head>`에 실제 태그를 출력하고, 클라이언트 hydration과 라우트 이동 시 lithent VDOM diff가 `<head>` 태그를 직접 갱신한다.
- HMR (DC-25): `src/vite.ts`의 `ROUTE_EXPORTS`에 `'meta'`, `'links'`를 추가하고, `HMR_CODE`에서 `route.meta`·`route.links`를 갱신하며 변경 시 화면을 재평가(리렌더)한다.

### 18.3 서버 전용 `loader`·`clientLoader`·데이터 요청·Vite 라우트 모듈 분할 (#151, DC-31)

- **라우트 모듈 계약 확장** (0.1.0 완전 호환):
  ```ts
  type ClientLoaderFunctionArgs<L = unknown, S = unknown> = {
    params: Params;
    request: Request;
    serverLoader: () => Promise<LoaderData<L>>;
    search?: SearchData<S>;
  };
  type ClientLoaderFunction<L = unknown, S = unknown> = ((
    args: ClientLoaderFunctionArgs<L, S>
  ) => unknown) & { hydrate?: boolean };
  ```
  - `RouteObject`·`RouteModule`에 `clientLoader?: ClientLoaderFunction<never, never>` 및 내부 메타 필드 `hasServerLoader?: boolean`을 추가한다.
  - `serverLoaders: false`(기본, 0.1.0): `loader`가 서버와 브라우저 모두에서 실행된다. 만약 라우트에 `clientLoader`가 있으면 브라우저 이동에서는 `clientLoader`가 실행되고, 그 안의 `serverLoader()`는 같은 모듈의 `loader`를 호출한다.
  - `serverLoaders: true`(opt-in):
    1. **서버(SSR·`createStaticHandler`)**: `loader`가 정상 실행된다. `clientLoader`는 서버에서 실행하지 않는다.
    2. **클라이언트 빌드·개발(`@lithent/router/vite`)**:
       - `transform` 훅(브라우저 측, `!options?.ssr`)에서 라우트 파일의 `loader` export와 `loader`에서만 참조되는 import·최상위 선언을 AST(`this.parse`) 기반 렉시컬 스코프 추적 + taint/mark-and-sweep 도달성 분석으로 제거한다(외부 파서 의존성 0, 구조분해 형제·줄 번호 보존).
       - `virtual:lithent-router/routes`가 클라이언트용으로 각 라우트에 `hasServerLoader: true`(파일에 `loader` export가 있을 때) 또는 배치 데이터 fetcher를 연결한다.
    3. **데이터 요청 프로토콜 (`?_data=`)**:
       - 클라이언트 이동에서 `hasServerLoader`가 참이고(그리고 `clientLoader`가 없거나 `clientLoader`가 `serverLoader()`를 호출할 때) 서버 loader 실행이 필요한 라우트 id들을 모아, 대상 URL에 내부 쿼리 `_data=<comma-separated route ids>`를 붙여 한 번의 `fetch(url, { signal, headers: { Accept: 'application/json' } })`로 요청한다(Single Fetch 배치).
       - `createStaticHandler().query(request)`는 URL에 `_data` 파라미터가 있으면 데이터 요청으로 처리한다:
         - `_data`를 제거한 클린 URL `Request`를 만들어 매칭하고, 요청된 라우트 id의 `loader`만 병렬 실행한다.
         - redirect가 나오면 `Set-Cookie` 등 커스텀 응답 헤더를 유지한 채 `{ __lithentData: true, redirect: { location, status } }` JSON(HTTP 200, `X-Lithent-Router-Data: 1`)을 반환한다(`fetch`의 자동 3xx HTML 리다이렉트 추적 방지).
         - 일반 결과/오류는 `serializeHydrationData`와 같은 오류 직렬화 규칙으로 `{ __lithentData: true, loaderData, errors }` JSON을 반환한다.
       - 클라이언트는 응답의 `redirect`를 `redirect()` `Response`로, `errors`를 기존 `revive()`로 복원해 기존 이동·오류 경계·리다이렉트 파이프라인에 그대로 합류시킨다(배치 밖 키의 오류 예: 404만 fallback으로 전파해 정상 `undefined` 부모로 자식 오류가 새지 않도록 격리).
    4. **`clientLoader.hydrate = true`**:
       - SSR `hydrationData`가 있더라도 초기 매치 중 `clientLoader?.hydrate === true`인 라우트가 있으면 `needsHydrateClient`가 참이 되어, [DC-48](../router-hydration-hooks/DESIGN.md)에 따라 초기 로딩 화면을 선택하고(`isRouteLoading`으로 일반 `clientLoader` 부모는 유지) 브라우저에서 `clientLoader`를 실행한다(이때 `serverLoader()`는 서버에서 받은 `hydrationData.loaderData[id]`를 즉시 돌려주며, 없으면 서버 데이터 요청을 수행한다).
    5. **HMR/HDR (DC-25)**:
       - `ROUTE_EXPORTS`에 `'clientLoader'`, `'hasServerLoader'`, `'__lithentServerLoaderHash'`를 추가한다.
       - 개발 서버에서 `serverLoaders: true`일 때 라우트 파일(또는 서버 전용 import)이 수정되면, `handleHotUpdate` / `api.lithentHmr`가 서버 loader 해시(제거된 헬퍼·import 경로 포함) 변화를 감지해 클라이언트 `routeModuleUpdated` / `revalidateRoutes`로 서버 재검증(revalidate) 및 오프스크린 캐시 무효화를 트리거한다.

### 18.4 TanStack Router 후보 3건 (#152, DC-32)

1. **Search params 스키마 (`validateSearch`)**:
   - `SearchValidator<T> = ((search: Record<string, unknown>) => T | PromiseLike<T>) | StandardSchema<T>` (Standard Schema v1 덕 타이핑: 동기·비동기 `~standard.validate(input)` 모두 지원 — Zod v3.24+/v4, Valibot, ArkType, 순수 함수 모두 런타임 의존성 0으로 호환).
   - 원시 `URLSearchParams`를 `Object.create(null)` 기반 null-prototype 객체(`Record<string, unknown>`: 중복 키는 `string[]`, 단일 키는 `string`, 프로토타입 키 충돌 차단)로 변환해 각 매치의 `validateSearch`에 넘긴다.
   - 검증 결과는 `state.searchData: Record<string, unknown>`에 저장하고:
     - `loader({ params, request, search })` 및 `clientLoader({ params, request, serverLoader, search })`의 `search` 인자로 전달.
     - 라우트 컴포넌트 props `{ loaderData, params, matches, search }`로 전달.
     - `useRouteSearch<T>(id)` 훅(및 `createRouterHooks(router).useRouteSearch`)으로 다른 컴포넌트에서도 첫 render부터 정확하게 읽기(RQ-17 준수).
   - `validateSearch`가 throw하거나 Standard Schema가 `issues`를 돌려주면 라우트 오류(`ErrorBoundary`)로 배정하고 해당 라우트의 loader를 건너뛴다.
   - `UIMatch`에도 `search`를 포함하지 않아도 기존 구조 유지(필요 시 `useRouteSearch(id)`로 접근).
2. **Loader 캐시 (`staleTime`, `router.invalidate`)**:
   - 옵션: `RouterOptions.staleTime?: number`(기본 `0` = 비활성, 0.1.0 동작 유지), `RouteObject.staleTime?: number`(라우트별 override; `Infinity` 지원).
   - 캐시 키: `${routeId}\0${match.pathname}\0${location.search}` (최대 100엔트리 LRU 캐시로 메모리 누수 방지).
   - 이동 시 loader 재실행 조건: 기존 조건(새 라우트/pathname 변경/search 변경)이더라도 `staleTime > 0`이고 캐시 엔트리가 신선(`Date.now() - entry.at < staleTime`)하며 **같은 URL 재방문(`sameUrl`)이나 강제 무효화(`invalidate`)가 아닐 때** 캐시 값을 재사용한다(오류·redirect는 캐시하지 않는다).
   - `router.invalidate(routeId?, { revalidate?: boolean })`: 진행 중 `preloadRoute`를 중단하고 해당 라우트(또는 전체) 캐시를 비운다. 기본(`revalidate !== false`)은 현재 매치된 대상 라우트만 재검증한다(특정 `routeId`를 넘기면 다른 라우트의 신선한 `staleTime` 캐시는 유지하며, 새 `Location` 객체로 render `ErrorBoundary`도 리셋한다).
   - SSR `hydrationData`로 초기화된 라우트도 `staleTime > 0`이면 초기 엔트리를 캐시에 시드한다.
3. **Intent preload (`router.preloadRoute`, `<Link preload />`)**:
   - `RouterOptions`: `defaultPreload?: PreloadStrategy` (`'none' | 'intent' | 'render'`, 기본 `'none'`), `preloadDelay?: number` (기본 `50`ms).
   - `LinkProps` / `NavLinkProps`: `preload?: PreloadStrategy` (지정 시 `defaultPreload` 덮어씀).
   - `router.preloadRoute(to: To): Promise<void>`:
     - `to`를 resolve + `matchRoutes`해 매치된 라우트들의 `loadLazy(route)`를 병렬 실행한다.
     - 추가로 `staleTime > 0`인 라우트에 신선한 캐시가 없으면 loader를 백그라운드 실행해 캐시에 채운다(진행 중 중복 preload는 dedupe, `invalidate()`/`dispose()` 시 중단 및 캐시 쓰기 차단, 오류는 삼켜서 실제 이동 시 정상 오류 경계로 처리).
   - `<Link>` / `<NavLink>`:
     - `preload === 'intent'`: `onMouseEnter`/`onFocus`에서 `preloadDelay`ms 타이머 뒤 `router.preloadRoute(target)` 호출, `onMouseLeave`/`onBlur` 및 unmount 시 타이머 정리.
     - `preload === 'render'`: 마운트 시(`mountCallback`) 한 번 `router.preloadRoute(target)` 호출.
     - 기존 사용자의 `onMouseEnter`/`onMouseLeave`/`onFocus`/`onBlur` 핸들러는 그대로 체이닝한다.

### 18.5 `lithent/helper` `<ErrorBoundary resetKeys>` 및 라우터 정리 (#155, DC-33)

- `helper/src/component/errorBoundary.tsx`의 `ErrorBoundaryProps`에 `resetKeys?: readonly unknown[]`를 추가한다(코어 0B).
- 각 렌더에서 이전 `resetKeys` 스냅샷과 현재 `props.resetKeys`를 `Object.is`로 길이·요소 비교(`sameResetKeys`)한다.
  - 첫 렌더가 아니고 키가 달라졌으며 현재 `phase === 'fallback'`이면 `phase = 'ok'`, `caughtError = undefined`, `needsReport = false`로 초기화한 뒤 새 children을 그린다(`phase === 'catching'`은 같은 갱신 틱의 오류를 유지).
- 라우터(`packages/router/src/components.tsx`)는 `<ErrorBoundary>`에 `resetKeys: [state.location]`을 넘겨 이동마다 render 오류를 자동 해제하고, 기존 `RouteContext.resets`·`RouterProvider` `resets` Set·`moved` 정리 코드를 삭제한다.

### 18.6 `lithent/*` 하위 경로 concurrent alias 도달 (#154, DC-34)

- 실측 결과와 설정 근거는 §8에 기록했다.
- `@lithent/router/vite`의 `config()` 훅이 `ssr: { noExternal: ['@lithent/router', 'lithent'] }`와 `test: { server: { deps: { inline: ['@lithent/router', 'lithent'] } } }`를 반환해 `node_modules`에 설치된 `lithent/ssr`·`lithent/helper`·`lithent/test`·`@lithent/router` 모두가 앱의 `/^lithent$/` → `lithent-concurrent` alias를 따르도록 한다.

### 18.7 라우트 `action`·`<Form>`·`useSubmit`·`useActionData`·SSR POST (#149, DC-35)

- **라우트 계약 확장**:
  - `RouteObject`·`RouteModule`에 `action?: ActionFunction`, `clientAction?: ClientActionFunction<never>`, `hasServerAction?: boolean` 추가.
  - `RouteProps<L, S, A>`에 `actionData?: ActionData<A>` 추가(`drawMatch`가 `state.actionData?.[route.id]` 전달).
  - `Navigation`에 `'submitting'` 상태(`{ state: 'submitting', location, formMethod, formAction, formEncType, formData }`) 추가, 재검증 `'loading'` 상태에서도 제출 메타데이터를 유지.
- **Tree-shaking 분리 (`src/action.ts`, `src/form.ts`, `src/hooks.ts`)**:
  - `submit(router, target, options)`·`extractSubmission`·`makeRequestBody`·`findActionMatch`·`methodNotAllowed`를 별도 모듈 `src/action.ts`에 두고, `router.ts`는 `routerInternals` WeakMap으로 최소 내부 훅만 노출한다.
  - `<Form>`(`src/form.ts`, `/*#__PURE__*/`), `useSubmit()`, `useActionData(routeId?)`, `submit(router, ...)` 모두 `ROUTER_TYPICAL`에 포함되지 않아 미사용 앱에서 **0B**로 제거된다(`ROUTER_TYPICAL` 실측 **8,442 / 8,500B**, 기존 DC-28 예산 내 유지).
- **제출·재검증·오류 흐름**:
  - GET 제출: `FormData`를 쿼리스트링으로 직렬화해 `router.navigate(...)`로 위임.
  - 비-GET(`POST`·`PUT`·`PATCH`·`DELETE`) 제출: 진행 중 이동/제출 중단 → `'submitting'` emit → 대상 매치 및 lazy 로드 → `findActionMatch`로 대상 라우트 선택(`?index`는 인덱스 라우트 우선, 미지정 시 동일 경로의 `action` 있는 부모 레이아웃이 인덱스보다 우선, 없으면 가장 깊은 `action` 라우트, 전무하면 405 `ErrorResponse`) → `clientAction`(body 이중 소비를 막기 위해 `serverAction()` 호출마다 새 `Request` 생성) / `hasServerAction`(`?_data=<id>` POST) / 로컬 `action` 실행.
  - 성공 시 `router.invalidate(undefined, { revalidate: false })`로 `staleTime` 캐시와 진행 중 preload를 비운 뒤, redirect면 대상 URL로 `'loading'` 이동(`forceRevalidate: true`, `actionData: null`), 값이면 현재 URL의 loader를 재검증(`forceRevalidate: true`)하고 `actionData: { [id]: value }`를 함께 커밋한다.
  - 일반 GET 이동 시 `actionData`는 `null`로 초기화되며, hash 전용 이동과 SSR hydration(`clientLoader.hydrate`)에서는 유지된다.
- **SSR & `?_data=` POST (`src/server.tsx`) 및 AST 분할 (`src/split-route.ts`·`src/vite.ts`)**:
  - `createStaticHandler().query(request)`가 비-GET 요청을 감지해 `?_data=` 요청에는 body를 포워딩해 JSON(`{ __lithentData: true, actionData | redirect | errors }`, `Set-Cookie` 보존)을 반환하고, 전체 문서 SSR POST에서는 `action` 실행 후 쿠키·인증 헤더를 보존한 새 GET `Request`로 loader를 실행한다(`data(val, status)`의 HTTP 상태 코드 전파, action throw 시 오류 경계 위쪽 loader만 실행, `serializeHydrationData`가 `actionData`를 직렬화).
  - `lithentRouter({ serverLoaders: true })`에서 `stripServerLoader`가 `loader`와 함께 `action` export 및 전용/공유 서버 import·헬퍼를 AST로 제거하고 `export const hasServerAction = true;`를 주입한다. `vite.ts` HMR `ROUTE_EXPORTS` 및 `HMR_CODE`에 `action`·`clientAction`·`hasServerAction`을 반영한다.

### 18.8 비이동 mutation·load: `useFetcher`·`useFetchers`·`<fetcher.Form>` (#160, DC-36)

- **모듈 배치 & Tree-shaking (`src/fetcher.ts`)**:
  - 모든 fetcher 저장소·실행 엔진·`<fetcher.Form>`·`useFetcher`·`useFetchers`는 전용 모듈 `packages/router/src/fetcher.ts`에 두고, `action.ts`의 공통 헬퍼(`extractSubmission`, `makeRequestBody`, `findActionMatch`, `methodNotAllowed`, `hasAnyAction`)와 `router.ts`의 `routerInternals`·`parseRawSearch`·`runSearchValidator`·`settle` 등을 재사용한다.
  - `WeakMap<Router, FetcherStore>`에 라우터별 fetcher 상태를 보관하고, 스토어 최초 생성 시 `router.dispose`를 한 번 래핑해 dispose 시 모든 진행 중 fetcher `AbortController`를 중단하고 리스너·엔트리를 정리한다(`router.ts` 크기 증가 0B, `ROUTER_TYPICAL` 0B).
- **Lithent 셋업 1회 읽기 계약 (RQ-17 / DC-6)**:
  ```ts
  type FetcherState = 'idle' | 'submitting' | 'loading';
  type FetcherSnapshot<T = unknown> = {
    readonly key: string;
    readonly state: FetcherState;
    readonly data: T | undefined;
    readonly formMethod?: Uppercase<FormMethod>;
    readonly formAction?: string;
    readonly formEncType?: FormEncType;
    readonly formData?: FormData;
  };
  type Fetcher<T = unknown> = FetcherSnapshot<T> & {
    load(href: string): Promise<void>;
    submit(target: SubmitTarget, options?: FetcherSubmitOptions): Promise<void>;
    Form: TagFunction; // FetcherFormProps
  };
  ```
  - `useFetcher<T>({ key?: string } = {})`는 setup에서 1회 호출되어 **라이브 getter**를 가진 `Fetcher<T>` 객체를 반환한다. 첫 render부터 현재 스토어 값(keyed fetcher가 이미 진행 중이거나 데이터를 갖고 있으면 즉시 그 값)을 정확히 읽는다.
  - `mountCallback`에서 스토어에 구독·catch-up(`renew()`)하고 키별 `refs` 카운터를 1 증가시킨다. 컴포넌트 언마운트 시 구독을 해제하고 `refs`를 1 감소시키며, `refs <= 0`이면 해당 키의 진행 중 요청을 `abort()`하고 스토어에서 삭제한다(다중 컴포넌트가 같은 `{ key }`를 공유하면 남은 구독자가 있는 동안 중단되지 않는다). SSR에서는 `mountCallback`이 돌지 않으므로 서버 메모리에 아무것도 남지 않는다.
  - `fetcher.Form`은 `useFetcher` 호출 시 1회 생성되는 안정적 `mount<FetcherFormProps>` 컴포넌트로, 재렌더 시 `<form>` DOM 노드를 유지한다.
  - `useFetchers()`는 `{ readonly value: FetcherSnapshot[] }` 반응형 박스를 반환하며, 스토어의 모든 활성 fetcher 변경 시 스냅샷을 갱신한다.
  - `createRouterHooks(router)`의 `BoundRouterHooks`에 바인딩된 `useFetcher`·`useFetchers`를 포함한다(`isolated` 멀티 라우터 지원).
- **실행 의미론**:
  - **독립 동시성**: 각 fetcher 키는 자체 `AbortController`를 갖는다. 같은 fetcher에 새 `load`/`submit`을 호출하면 자기 이전 요청만 중단하고, 다른 fetcher나 라우터 내비게이션은 중단하지 않는다.
  - **`fetcher.load(href)` & GET `fetcher.submit`**: URL을 변경하지 않고 대상 경로를 매칭(상대 경로·`basename`·`?index`·레이아웃/인덱스 우선순위 지원) → lazy 로드 → `validateSearch` → `clientLoader` / `hasServerLoader`(`?_data=<id>` GET) / 로컬 `loader` 실행. GET `submit`은 `FormData`를 쿼리스트링으로 직렬화하고 로딩 중 `formMethod: 'GET'`·`formAction`·`formEncType`·`formData`를 노출한다. 완료 시 `data`를 갱신하고 `state: 'idle'`로 돌아간다.
  - **비-GET `fetcher.submit` (`POST`·`PUT`·`PATCH`·`DELETE`)**:
    1. `state: 'submitting'` + 제출 메타데이터 노출(`router.state.navigation`은 건드리지 않음).
    2. 대상 매칭·lazy 로드·`findActionMatch`(없으면 404/405 오류 경계) → `clientAction`(호출마다 새 `Request` 생성) / `hasServerAction`(`?_data=<id>` POST) / 로컬 `action` 실행.
    3. 성공 시 `router.invalidate(undefined, { revalidate: false })`로 `staleTime` 캐시와 진행 중 preload를 비운다.
    4. **redirect 응답**: fetcher를 `'idle'`로 초기화하고 라우터가 대상 URL로 이동한다(외부 origin은 `window.location.replace`, 내부는 `startNavigation(..., { redirects: 1, forceRevalidate: true })`).
    5. **일반 데이터 응답(`data()` 포함)**: `fetcher.data`를 갱신하고 `state: 'loading'`(제출 메타데이터 유지)으로 전환한 뒤 현재 URL의 활성 route loader들을 재검증(`startNavigation(..., 'REPLACE', { preventScrollReset: true, forceRevalidate: true, actionData: router.state.actionData })`)한다. 재검증이 끝나면 `state: 'idle'`로 전환하고 제출 메타데이터를 비운다.
  - **오류 처리**: lazy/404/405/`validateSearch`/loader/action throw는 fetcher를 `'idle'`로 되돌린 뒤 현재 화면의 가장 가까운 `ErrorBoundary`로 전파한다.

### 18.9 라우트 타입 생성 (`+types`) 및 CLI (#161, DC-37)

- **생성 경로와 `tsconfig.json` `rootDirs`**:
  - 프로젝트 루트 `<root>`와 라우트 파일의 상대 경로 `<rel-dir>/<name>.<ext>`에 대해 `.lithent-router/types/<rel-dir>/+types/<name>.d.ts`를 생성한다(`root.tsx` 포함).
  - 사용자가 `tsconfig.json`에 `"rootDirs": [".", "./.lithent-router/types"]`와 `"include": ["src/**/*", ".lithent-router/types/**/*"]`를 추가하면 각 라우트 파일에서 `import type { Route } from './+types/<name>'`로 자동 타입을 가져올 수 있다.
- **생성되는 `Route` 네임스페이스와 순환/반공변 방지**:
  - 순수 타입 전용 헬퍼(`packages/router/src/route-types.ts`, `index.ts`에서 `export type`, JS 번들 **0B**)가 다음을 정의한다:
    - `Route.LoaderArgs`: `{ params: Params; request: Request; search: Search }` (`validateSearch` export가 있으면 필수 `Search`, 없으면 `search?: unknown`)
    - `Route.ClientLoaderArgs`: `Route.LoaderArgs & { serverLoader: () => Promise<ServerLoaderData> }`
    - `Route.ActionArgs`: `{ params: Params; request: Request }`
    - `Route.ClientActionArgs`: `Route.ActionArgs & { serverAction: () => Promise<ServerActionData> }`
    - `Route.ComponentProps`: `{ loaderData: LoaderData; actionData?: ActionData; search: Search; params: Params; matches: Matches }`
    - `Route.ErrorBoundaryProps`: `{ error: unknown; params: Params; loaderData?: LoaderData; actionData?: ActionData }` (런타임 `drawMatch`에서도 `loaderData`·`actionData` 전달)
    - `Route.MetaArgs`: `{ data: LoaderData; params: Params; location: Location; matches: Matches; error?: unknown }`
  - `loader`/`clientLoader`/`action`/`clientAction` 반환 데이터 추론은 `F extends (...args: never[]) => infer R`을 사용해 좁혀진 `Route.LoaderArgs`의 `params`와 `LoaderFunction<never>` 간 반공변 충돌을 방지하고, `Response` 제외 및 `DataWithResponseInit<T>` 언래핑을 수행한다.
  - `loader`와 `clientLoader`가 함께 있을 때 `clientLoader`가 `{ hydrate: true }`이면 `ClientLoaderData`, 아니면 `ServerLoaderData | ClientLoaderData`로 추론한다.
  - `Params`는 `root`→현재 라우트까지의 경로 세그먼트(`:param` → `string`, `:param?` → `string | undefined`, `*` → `'*': string`)를 상속해 타입 별칭으로 생성한다(같은 파일을 여러 라우트가 공유하면 각 라우트 `Params`의 유니온).
  - `Matches`는 `[RootMatch, ..., SelfMatch, ...UIMatch[]]` 튜플로 생성해 부모 매치의 `data`·`id`를 타입 안전하게 읽으면서 `UIMatch[]`에도 할당 가능하다.
  - `.mdx`/`.md` 등 TS 모듈이 아닌 라우트 파일은 `type RouteModule = {}`로 안전 처리한다.
- **Vite 플러그인 통합 & CLI (`src/typegen.ts`, `src/vite.ts`, `bin/lithent-router.mjs`)**:
  - `LithentRouterOptions.typegen?: boolean | { outDir?: string }` (기본값 `true`, `outDir` 기본값 `.lithent-router/types`).
  - `loadRoutes()` 완료 시(`buildStart`의 dev 시작·production build 및 `configureServer`의 `routes.ts` 변경·라우트 파일 추가/삭제/이름변경) `generateRouteTypes()`를 실행한다.
  - 내용이 바뀐 `.d.ts`만 디스크에 쓰고, 더 이상 존재하지 않는 라우트의 오래된 `.d.ts` 및 빈 디렉토리를 정리한다. `configureServer` watcher는 `outDir` 내부 변경을 무시해 재귀 리로드를 막는다.
  - CLI `lithent-router typegen [--root <dir>] [--app-dir <dir>] [--out-dir <dir>]`는 Vite `runnerImport`로 `routes.ts`(`flatRoutes()` 포함)를 해석해 CI에서 Vite 서버 없이 `tsc --noEmit` 전에 타입을 생성한다.

### 18.10 세밀한 내비게이션 제어: `shouldRevalidate`·`useBlocker` (#162, DC-38)

- **`shouldRevalidate(args)`**:
  - `RouteObject`·`RouteModule`에 `shouldRevalidate?: ShouldRevalidateFunction` 추가.
  - 인자: `{ currentUrl: URL, nextUrl: URL, currentParams: Params, nextParams: Params, formMethod?, formAction?, formEncType?, formData?, actionResult?, actionStatus?, defaultShouldRevalidate: boolean }`.
  - `startNavigation`에서 `!hydrating && !explicitInvalidate && route.id in previous.loaderData`인 매치에 `route.shouldRevalidate`가 있으면 그 반환값으로 loader 재실행 여부를 결정한다(`action.ts`·`fetcher.ts`가 `revalidation` 메타데이터로 `actionResult`/`actionStatus`/`form*`를 전달; `shouldRevalidate`가 `defaultShouldRevalidate === false`를 `true`로 뒤집으면 `staleTime` 캐시를 우회).
  - Vite HMR `ROUTE_EXPORTS` 및 `HMR_CODE`에 `'shouldRevalidate'` 추가, `+types`에 `Route.ShouldRevalidateFunctionArgs` 추가.
- **`useBlocker(shouldBlock)` (`src/blocker.ts`, 미사용 앱 0B)**:
  - `useBlocker(shouldBlock: boolean | BlockerFunction): Blocker` (및 `createRouterHooks(router).useBlocker`).
  - RQ-17 셋업 1회 계약: 라이브 getter `{ state: 'unblocked' | 'blocked' | 'proceeding', location?: Location, proceed(), reset() }`.
  - `WeakMap<Router, BlockerStore>` + `routerInternals.g` 가드 훅 + `router.dispose` 지연 래핑으로 명령형 이동(`navigate`·`<Link>`·`<Form>`)과 `POP`(뒤로/앞으로) 전환을 가로챈다.
  - `POP` 차단 시 히스토리 인덱스 차이(`delta`)만큼 즉시 `history.go(delta)`로 URL을 복원(내부 `ignoreNextPop` 플래그로 재귀 차단 방지)해 `reset()` 시 깨끗한 히스토리를 유지하고, `proceed()` 시 `bypass` 플래그로 실제 이동을 진행한다. 언마운트·`dispose()` 시 차단기를 자동 해제한다. SSR에서는 항상 `'unblocked'` no-op을 반환한다.

### 18.11 Middleware, SSG 프리렌더링, View Transitions, Hash History (#163, DC-39)

- **라우트 `middleware`·`clientMiddleware` & `context` (`src/route-context.ts`, `src/server.tsx`, `src/router.ts`, `src/split-route.ts`)**:
  - `createContext<T>(defaultValue?)`와 `RouterContextProvider`(`get`/`set`, 기본값 없는 미설정 키 조회 시 오류)를 제공한다.
  - 서버(`createStaticHandler().query(request)`): 매치된 라우트의 `middleware` 배열을 부모→자식 순으로 양파(onion) 파이프라인 실행해 요청별 `RouterContextProvider`를 `action`·`loader`에 전달한다. `next()` 반환 `Response`의 헤더를 `StaticHandlerContext.headers`로 보존하고, `redirect()`/Response 반환 또는 throw 시 단락·오류 경계로 처리한다.
  - 브라우저(`createRouter`·`submit`·`fetcher`): 매치된 라우트의 `clientMiddleware` 배열을 부모→자식 순으로 실행해 이동별 `RouterContextProvider`를 `loader`·`clientLoader`·`action`·`clientAction`에 전달한다(`next()` 미호출 정상 반환 시 자동 진행, redirect/throw 시 단락).
  - `serverLoaders: true`에서 `stripServerLoader`가 `middleware` export와 전용 import/헬퍼를 AST 분할 제거하고, HMR `ROUTE_EXPORTS`에 `'middleware'`·`'clientMiddleware'`를 포함한다.
- **정적 프리렌더링(SSG, `src/prerender.ts`, `@lithent/router/vite`, 브라우저 0B)**:
  - `LithentRouterOptions.prerender?: boolean | string[] | (() => string[] | Promise<string[]>) | PrerenderOptions`와 프로그래밍 API `prerenderRoutes()`.
  - `true`이면 `routes.ts`/`flatRoutes()` 트리에서 동적(`:param`)·splat(`*`) 없는 정적 경로를 자동 수집하고, 배열/함수이면 지정 경로 목록을 사용한다.
  - 운영 빌드(`closeBundle`)에서 `createStaticHandler` + `renderToString(<StaticRouterProvider />)`로 각 경로를 렌더해 `<outDir>/<path>/index.html`(루트 `Layout` 문서 또는 `index.html` 템플릿 주입 + `hydrationData`)과 `<outDir>/<path>/index.data.json`을 생성한다.
- **View Transitions (`src/view-transition.ts`, 미사용 훅 0B)**:
  - `NavigateOptions`, `LinkProps`, `NavLinkProps`, `FormProps`, `SubmitOptions`에 `viewTransition?: boolean` 추가.
  - 지원 환경(`document.startViewTransition`)에서 최종 커밋 DOM 갱신을 `startViewTransition` 콜백 안에서 수행하고 `nextTick()`을 기다린다(미지원 환경은 일반 커밋으로 무오류 저하).
  - `useViewTransitionState(to)`(및 `createRouterHooks` 바인딩)는 RQ-17 계약 `{ readonly value: boolean }`으로 대상 경로로의 트랜지션 진행 여부를 노출한다.
- **Hash History (`src/history.ts`, `src/hash-router.ts`, 미사용 앱 0B)**:
  - `createHashHistory(win?)`가 `location.hash`(`#/path`)를 읽고 쓰며 `popstate`·`hashchange`를 중복 없이 구독한다.
  - `createHashRouter(routes, options)`가 `createRouter` 엔진을 공유하고 `createHref(to)`에 `#` 접두사를 붙여 `<Link>`·`<Form>`이 `#/…` 링크를 생성하도록 한다.

### 18.12 `<Scripts />` 및 CSP `nonce` 전파 (RQ-33, DC-41)

- **`<Scripts />` (`src/scripts.ts`, `index.ts` 재export, 미사용 앱 0B)**:
  - Props: `{ nonce?: string; entry?: string; globalName?: string; crossOrigin?: 'anonymous' | 'use-credentials' | '' }`.
  - 서버(`StaticRouterProvider`가 `scriptPayloads` WeakMap에 등록):
    1. `<script [nonce]>window.__lithentRouterState=<serialized>;</script>` (커스텀 `globalName` 시 `window["..."]=...`로 안전 직렬화).
    2. `StaticRouterProvider`에 `manifest`가 전달되면 `routeAssets(manifest, context, assetsBase)`의 `modules`마다 `<link rel="modulepreload" href="..." [crossOrigin] />` 출력.
    3. `props.entry ?? payload.entry`가 있으면 `<script type="module" src="..." [nonce] [crossOrigin]></script>` 출력.
  - 브라우저(`scriptPayloads.get(router)` 없음): `null` 반환. Lithent `hydration()`은 매칭 대상이 없는 서버 `<script>`/`<link>` 노드를 경고·재실행 없이 보존한다.
- **`StaticRouterProvider` 확장 및 `<ScrollRestoration />` 연동**:
  - `StaticRouterProviderProps`에 선택적 `entry`, `manifest`, `assetsBase`, `nonce` 추가.
  - `nonce`는 `<Scripts />`와 `<ScrollRestoration />`의 기본값으로 전파되며 컴포넌트 개별 `nonce` prop이 우선한다.
- **SSG `prerenderRoutes()` 연동**:
  - 루트 `Layout`이 이미 `<Scripts />`를 렌더해 hydration 스크립트를 포함했다면(`bodyHtml`에 `window.__lithentRouterState` 존재), `prerenderRoutes()`는 중복 `<script>` 주입을 건너뛴다.




### 18.13 리소스와 문서 헤더 (#169, RQ-34, DC-42)

- [x] DC-42 (M-20) 일반 요청에서 leaf loader나 대상 action이 반환한 비리다이렉트 Response는 본문을 읽기 전에 반환한다. UI 없는 leaf는 먼저 실행해 다운로드에 부모 페이지 loader가 끼어들지 않게 한다. 일반 값과 data()는 기존 문서 경로를 유지한다. UI가 있는 leaf에서 Response를 페이지 데이터로 쓰려면 data()를 사용한다. throw는 오류 경계, redirect는 basename 처리, ?_data=는 기존 JSON 프로토콜을 유지한다.
- [x] headers({ loaderHeaders, actionHeaders, parentHeaders, errorHeaders })는 HeadersInit을 반환한다. 요청별로 최상위부터 렌더할 경계까지 계산한다. 미지정 시 하위 필드가 상위의 같은 이름을 덮고 같은 라우트는 loader → action → 오류 순으로 적용한다. Set-Cookie는 개별 보존한다. 명시적 함수는 부모 헤더 상속을 선택한다. middleware가 마지막으로 수정한다. 한 경계로 여러 오류가 모이면 기존 collect와 같이 경로 순서상 첫 오류의 헤더를 사용한다. 응답 본문을 HTML로 바꿀 때 원문의 Content-Type, Content-Length, Content-Encoding은 자동 상속하지 않는다.
- [x] serverLoaders 사용 시 headers 및 전용 의존성도 AST에서 제거한다. reloadDocument는 실제 href/action과 사용자 이벤트를 유지하고 SPA 개입과 미리 읽기를 생략한다. 코어 및 서버 전송 어댑터는 변경하지 않는다.

### 18.14 경로 레지스트리와 href (#170, RQ-35, DC-43)

- [x] DC-43 (M-21) Vite와 CLI의 공통 typegen 순회에서 전체 패턴을 모아 출력 루트 +register.d.ts로 모듈을 보강한다. 경로 없는 레이아웃과 index는 부모 경로를 공유하며 공유 파일의 서로 다른 패턴은 각각 기록한다. 런타임 레지스트리를 만들지 않는다.
- [x] href는 독립 함수다. 등록된 경로와 기존 Params 규칙을 사용하고 미등록 환경에서는 문자열과 매개변수 사전을 받는다. :name은 한 세그먼트, *는 슬래시로 나눈 각 세그먼트를 인코딩하고 누락된 필수 값은 오류로 알린다. 없는 :name?은 생략하며 정적 선택 세그먼트는 포함한다. 브라우저가 경로를 바꾸는 매개변수의 . 및 .. 세그먼트는 거부한다. basename은 기존 라우터가 적용한다.

### 18.15 #169·170 리뷰 보완 (RQ-36, DC-44·45)

다음 결정은 DC-42·43의 예외 경로를 구체화한다.

- [x] DC-44 (M-22, C-1~6·W-2) 서버 전용 분할 시 대상 이름을 정적으로 알 수 없는 라우트의 `export *`는 빌드 오류로 안내한다. 명시적 재수출은 지원한다.
- [x] 실행된 상위 loader 오류는 leaf Response보다 우선한다. 리소스 단락은 문서 GET/HEAD의 leaf 또는 직접 반환한 action Response에 한한다. POST 후 loader는 데이터로 해석해 action 상태·쿠키를 유지한다. 사용하지 않는 리소스 스트림은 취소한다.
- [x] 렌더 경계 아래에서 완료된 action 쿠키도 전달한다. middleware가 next 이후 실패하면 이전 성공 헤더를 폐기하고 완료된 action 쿠키와 오류 헤더만 보존해 경계 응답을 다시 구성한다. fetch Response의 읽기 전용 헤더는 middleware에 전달할 때 본문 스트림을 공유하는 응답으로 바꾼다. 미매칭 404와 lazy 실패에도 사용 가능한 상위 headers 함수를 적용한다.
- [x] DC-45 (M-23, W-1·3) URL 디코딩 시 리터럴 %2F와 인코딩된 슬래시를 구별한다. splat의 연속·끝 슬래시를 보존하고 루트에서 //로 시작하는 외부 주소를 만들지 않는다. reloadDocument 폼은 HTML이 전송할 수 있는 GET·POST만 허용하고 다른 메서드는 타입 및 실행 시 거부한다. SPA 폼에는 기존 메서드를 유지한다.

### 18.16 PR #192 리뷰 반영 (RQ-37)

- [x] DC-46 (M-24) 정상 재검증과 오류 경계의 loader 리다이렉트가 동일한 쿠키 전달 로직을 사용한다. middleware가 next() 응답을 리다이렉트로 대체하거나 SSG가 리소스를 건너뛰면 사용하지 않는 본문을 취소한다. 원 응답을 그대로 반환하면 취소하지 않는다.
- [x] 클라이언트 분할 시 이름 없는 export *는 계속 거부한다. 명시적 namespace와 문자열 이름은 공개 이름으로 판정해 서버 전용 export만 제거한다.

## #171·#172 공통 배포 기준

- [x] DC-52 (M-29) 훅과 패널은 미사용 시 제거하고 서버 API는 서버 진입점에만 둔다. HydrateFallback 단독 변경과 전체 변경의 일반 앱 크기를 비교해 선택 기능의 추가 비용을 분리한다. 패키지 설치 후 ESM·CommonJS 양쪽 실행과 Node16·NodeNext strict 소비자 검사를 확장한다.
  - 설치한 패키지의 일곱 진입점을 ESM·CommonJS에서 불러온다. 초기 fallback과 재검증, SSR에서의 이탈 훅과 패널, 서명 쿠키와 flash의 저장·소비·파기를 실행한다. 서버 전용 API와 패널이 기본 진입점에 노출되지 않는지 확인한다.
  - 두 모듈 형식의 타입을 Node16·NodeNext strict 모드에서 검사한다. 프로덕션에서는 패널 미사용과 DEV 조건의 정적·동적 import가 같은 번들을 내는지 비교한다.
