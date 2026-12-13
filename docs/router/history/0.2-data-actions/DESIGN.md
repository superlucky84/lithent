# DESIGN — 0.2.0 데이터·액션·멀티 라우터 (#149~#155)

[라우터 문서](../../README.md) · [요구사항](./REQUIREMENTS.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 공통 아키텍처 기준은 [docs/router/DESIGN.md](../../DESIGN.md)에 있다.

## 1. 결정 (DC-28 ~ DC-35)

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

## 2. 상세 설계 (기존 §18.1 ~ §18.7)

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
       - SSR `hydrationData`가 있더라도 초기 매치 중 `clientLoader?.hydrate === true`인 라우트가 있으면 `needsHydrateClient`가 참이 되어, [DC-48](../../../router-hydration-hooks/DESIGN.md)에 따라 초기 로딩 화면을 선택하고(`isRouteLoading`으로 일반 `clientLoader` 부모는 유지) 브라우저에서 `clientLoader`를 실행한다(이때 `serverLoader()`는 서버에서 받은 `hydrationData.loaderData[id]`를 즉시 돌려주며, 없으면 서버 데이터 요청을 수행한다).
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
