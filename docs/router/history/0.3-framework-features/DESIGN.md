# DESIGN — 0.3.0 Fetcher·타입 생성·미들웨어·SSG·Scripts (#160~#163)

[라우터 문서](../../README.md) · [요구사항](./REQUIREMENTS.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 공통 아키텍처 기준은 [docs/router/DESIGN.md](../../DESIGN.md)에 있다.

## 1. 결정 (DC-36 ~ DC-41)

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

## 2. 상세 설계 (기존 §18.8 ~ §18.12)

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
