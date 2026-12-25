import { CodeBlock } from '@/components/CodeBlock';
import { navigateTo } from '@/store';
import basicRouter from '../../../createLithent/basic/src/router.ts?raw';
import basicEntry from '../../../createLithent/basic/src/index.tsx?raw';
import basicRoot from '../../../createLithent/basic/src/root.tsx?raw';
import categoryPage from '../../../createLithent/basic/src/routes/$category.tsx?raw';

type Language = 'en' | 'ko';

const copy = {
  en: {
    title: 'Router',
    intro:
      '@lithent/router adds nested routes, data loaders, actions and forms, fetchers, head management, middleware, navigation controls, error views and code splitting to Lithent. It follows React Router 8: the same route objects, route module exports and component names, so its guides mostly carry over. It works on both cores and with server rendering and static prerendering. The create-lithent templates use it: basic in data mode, express in framework mode.',
    modes: 'Two ways to list routes',
    modesText:
      'Data mode, on this page, lists the routes as objects and needs no build plugin. Framework mode takes them from src/routes.ts or from file names, through a Vite plugin. The pages are the same in both.',
    filesLink: 'Routes from files →',
    install: 'Install',
    define: 'Data mode: the routes',
    defineText:
      "The basic template's router. Each page is a route module loaded on demand, in its own chunk. The ids are the ones framework mode would give the same files, so the template can switch with three comment changes.",
    draw: 'Drawing the router',
    drawText:
      'RouterProvider draws the matched routes. router.ready() resolves once the first page module has loaded, so the first frame already has the page.',
    module: 'Route modules',
    moduleText:
      'A route module exports a default component and, when needed, loader, action, clientLoader, clientAction, validateSearch, shouldRevalidate, middleware, clientMiddleware, meta, links, headers, handle, ErrorBoundary, HydrateFallback and Layout. The loader runs before the page is drawn, with params, validated search, context and a Request whose signal aborts when the navigation is replaced. The component gets loaderData, actionData, params, matches and search as props. RouteProps<typeof loader, typeof validateSearch, typeof action> types them from the exports.',
    moduleNotes: [
      'Throw data(null, { status: 404 }) to show the nearest ErrorBoundary as a 404; return or throw redirect("/path") to move elsewhere.',
      'A message for the visitor goes into data: throw data("This task is archived.", { status: 410 }). The ErrorBoundary gets it as error.data, in production too. The message of any other error on the server is replaced by "Unexpected Server Error" in production, and the server logs the error itself.',
      'In development the console names the loader, action, middleware or component that failed, its route file and the URL, and explains a form whose route has no action.',
      'The page instance stays when only its params change (React Router keeps it too). State that belongs to one address lives in a child keyed by it, as RecipeList below.',
      'A loader that failed leaves its route without data; the next navigation under that route runs it again. ErrorBoundary clears automatically on navigation.',
    ],
    root: 'The root: Layout and ErrorBoundary',
    rootText:
      'ErrorBoundary draws errors from loaders, actions, validateSearch and errors thrown while the route renders, for its route and the routes below it that have none. An address with no route is a 404 on the root. The root may also export Layout, as in React Router: the component, the error view and the loading fallback are drawn inside it, so the header stays when an error view replaces the page.',
    reading: 'Links and reading the router',
    readingText:
      'Link renders a real <a href> and navigates without reloading for a plain left click. NavLink adds isActive and isPending for its class. The read functions have React Router names but are called once in setup and read with .value in render:',
    navigation: 'Navigation',
    navigationText:
      'The page on screen stays until the next one has its data and modules; useNavigation().value.state is "loading" meanwhile (or "submitting" while an action runs). A newer navigation cancels the older one. Going to the address on screen replaces the history entry and runs every loader again. With <ScrollRestoration /> in the layout, new pages start at the top or at their hash, and back and forward return to where you were, after reloads too.',
    actions: 'Actions and forms',
    actionsText:
      'Export action({ params, request, context }) (and optionally clientAction) on a route to handle POST, PUT, PATCH and DELETE submissions. <Form> renders a real <form> for progressive enhancement and intercepts submissions in the browser: GET forms serialize into query parameters, and non-GET forms run the matched action (use ?index to target an index route over its layout), clear staleTime caches and revalidate active loaders.',
    actionsNotes: [
      'useNavigation().value exposes state: "submitting" with formMethod, formAction, formEncType and formData while the action runs, then transitions to "loading" while loaders revalidate.',
      'Read non-redirecting action results from props.actionData or useActionData(routeId?). Trigger programmatic submissions with useSubmit() or submit(router, target, options).',
      'Apps that do not import <Form>, useSubmit, useActionData or submit tree-shake the submission engine out completely.',
    ],
    fetchers: 'Non-navigation mutations and loads (useFetcher)',
    fetchersText:
      'Use useFetcher<T>({ key? }) to submit mutations or load route data without changing the browser URL — ideal for like buttons, inline edits, cart controls or combobox search. Call useFetcher() once in setup; live getters (fetcher.state, fetcher.data, fetcher.formMethod, fetcher.formData) stay reactive across renders and <fetcher.Form> keeps its DOM element identity.',
    fetchersNotes: [
      'Multiple independent fetchers run concurrently without aborting each other. Pass { key: "cart" } to share state and in-flight work across components.',
      'fetcher.load(href) and GET submissions run loaders without navigating; non-GET mutations invalidate staleTime caches and revalidate active route loaders.',
      'useFetchers() returns { value } with snapshots of all active fetchers. Unused fetchers tree-shake to 0B.',
    ],
    head: 'Head tags (meta and links)',
    headText:
      "Export meta({ data, params, location, matches, error }) and links() from route modules, then place <Meta /> and <Links /> inside your root Layout's <head>. Both SSR and client navigations update <head> through normal rendering: the deepest matched route with meta wins (supporting title, name/property/charSet/httpEquiv meta tags and script:ld+json), and links merges from root to leaf with deduplication.",
    searchCache: 'Search schema, loader cache and intent preload',
    searchCacheText:
      'Validate and parse query strings per route, reuse fresh loader results across navigations, and warm chunks and data before a click:',
    searchCacheNotes: [
      'validateSearch: export a plain function or any Standard Schema v1 validator (such as Zod or Valibot). Validated output is passed as search to loaders and props.search, and read elsewhere via useRouteSearch(routeId).',
      'staleTime & router.invalidate(): set staleTime (ms) on createBrowserRouter or individual routes to reuse fresh loader data; call router.invalidate(routeId?) to clear cached entries and revalidate.',
      'Preloading: pass preload="intent" | "render" | "none" on <Link> / <NavLink> (or defaultPreload / preloadDelay on router options), or call router.preloadRoute(to) manually.',
    ],
    controls: 'Navigation controls (shouldRevalidate and useBlocker)',
    controlsText:
      'Control when loaders re-run and guard unsaved changes before leaving a screen:',
    controlsNotes: [
      'shouldRevalidate(args): return false to skip revalidating a route on query changes, child param changes or post-action reloads, or return true to force revalidation even within staleTime. Explicit router.invalidate() always revalidates.',
      'useBlocker(shouldBlock): pass a boolean or predicate ({ currentLocation, nextLocation, historyAction }) => boolean to intercept <Link>, navigate(), GET <Form> and browser back/forward (POP). Read blocker.state ("unblocked" | "blocked" | "proceeding") and blocker.location, then call blocker.proceed() or blocker.reset().',
    ],
    hydrationHooks: 'Initial loading fallbacks, revalidation and beforeunload',
    hydrationHooksText:
      'Customize initial SPA / clientLoader.hydrate loading screens per route and wire manual refresh or browser-close guards directly in components:',
    hydrationHooksNotes: [
      'HydrateFallback & fallbackElement: export HydrateFallback on any route module (or pass fallbackElement on <RouterProvider> as a provider-level default). During initial SPA loading or clientLoader.hydrate = true, the deepest matching HydrateFallback renders inside root Layout while keeping ready parent layouts mounted.',
      'useRevalidator(): call once in setup to read live revalidator.state ("idle" | "loading") and call revalidator.revalidate(), bypassing staleTime and shouldRevalidate (bound version available on createRouterHooks(router)).',
      'useBeforeUnload(callback, { capture? }): registers a window beforeunload listener in mountCallback and cleans it up on unmount; safe no-op during SSR. Pair with useBlocker for tab close or reload warnings.',
    ],
    devtools: 'Dev-only Router Devtools (@lithent/router/devtools)',
    devtoolsText:
      'Mount <RouterDevtools /> inside an import.meta.env.DEV guard to inspect active route matches, validated search, loaderData, actionData, staleTime cache TTLs with per-route invalidate buttons, active fetchers, and blockers. It renders nothing on the server and tree-shakes to 0B in production builds.',
    middleware: 'Route middleware and typed context',
    middlewareText:
      'Export middleware (server) or clientMiddleware (browser) arrays to run onion-style parent → child guards, auth checks, logging and header updates around loaders and actions. Share per-navigation or per-request typed values through createContext<T>() and context.set / context.get.',
    advanced: 'View Transitions, Hash History and multiple routers',
    advancedNotes: [
      'View Transitions: pass viewTransition on <Link>, <NavLink>, <Form>, navigate() or submit() to wrap the DOM commit in document.startViewTransition (gracefully degrading when unsupported), and inspect transition status with useViewTransitionState(to).',
      'Hash History: use createHashRouter(routes) or createHashHistory() for #/path routing on static hosts, file:// or embedded apps without server URL rewrites.',
      'Multiple routers on one page: pass isolated on a secondary <RouterProvider router={widgetRouter} isolated /> so a memory router for an embedded widget coexists with the main router, and read from it via createRouterHooks(widgetRouter).',
    ],
    cores: 'On lithent-concurrent',
    coresText:
      'On the concurrent core the router builds the new screen with deferRender, so input stays responsive while it is built. Putting the built screen in place is one step on both cores, so a screen of thousands of rows still pauses once; draw such lists in parts or use virtual scrolling. The loading state is always sent at once. Pass priority: "sync" to createBrowserRouter to draw at once, or "deferred" to defer every update.',
    coresAlias:
      'Alias lithent to lithent-concurrent for the whole app, router included. If a package is linked from elsewhere (a monorepo) or the package manager keeps dependencies apart, resolve the core from the app root, or the router may get the base core:',
    differences: 'Differences from React Router',
    diff: [
      [
        'Read functions run once.',
        'useParams, useLocation, useNavigation, useMatches, useSearchParams, useRouteLoaderData, useRouteSearch, useActionData, useFetchers and useViewTransitionState are called in setup and return { value }, which stays current. Call useNavigate, useSubmit, useFetcher, useBlocker, useRevalidator and useBeforeUnload in setup too.',
      ],
      [
        'No useLoaderData or useRouteError.',
        'Lithent components run setup once, and a component mounted later does not know which route it is under when it starts. A function whose answer depends on the nearest route could be wrong there, so the router does not offer one. Route components get loaderData and actionData as props and error views get error; any other component reads a route by id with useRouteLoaderData("routes/$category") or useActionData("routes/$category").',
      ],
      [
        'One non-isolated RouterProvider per document.',
        'A component mounted later finds the router through the mounted provider, so mounting a second non-isolated provider throws until the first is unmounted (clean up between tests). For an independent widget router on the same page, mount it with <RouterProvider router={widgetRouter} isolated /> and use createRouterHooks(widgetRouter).',
      ],
      [
        'Same address, replaced.',
        'navigate() to the address on screen replaces the entry, as React Router does for Link; React Router pushes a duplicate for navigate().',
      ],
      [
        'Not yet.',
        '<Await> and streaming SSR. There is no Suspense in Lithent.',
      ],
    ],
    next: 'Next: routes from files and src/routes.ts →',
    ssrLink: 'Server rendering →',
  },
  ko: {
    title: '라우터',
    intro:
      '@lithent/router는 Lithent에 중첩 라우트, 데이터 loader, action과 form, fetcher, head 관리, 미들웨어, 이동 제어, 오류 화면, 코드 분할을 더합니다. React Router 8을 따릅니다 — 라우트 객체, 라우트 모듈 export, 컴포넌트 이름이 같아 React Router 가이드를 대부분 그대로 쓸 수 있습니다. 두 코어와 서버 렌더링·정적 프리렌더링(SSG)에서 동작하며, create-lithent 템플릿이 사용합니다(basic은 data mode, express는 framework mode).',
    modes: '라우트를 적는 두 방법',
    modesText:
      '이 페이지의 data mode는 라우트를 객체로 적고 빌드 플러그인이 필요 없습니다. framework mode는 Vite 플러그인으로 src/routes.ts나 파일 이름에서 라우트를 가져옵니다. 페이지 코드는 둘이 같습니다.',
    filesLink: '파일로 라우트 정하기 →',
    install: '설치',
    define: 'Data mode: 라우트',
    defineText:
      'basic 템플릿의 라우터입니다. 페이지마다 라우트 모듈을 처음 방문할 때 별도 chunk로 불러옵니다. id는 framework mode가 같은 파일에 주는 id와 같아서, 템플릿은 주석 세 곳만 바꿔 framework mode로 바꿀 수 있습니다.',
    draw: '라우터 그리기',
    drawText:
      'RouterProvider가 매치된 라우트를 그립니다. router.ready()는 첫 페이지 모듈을 받으면 끝나므로 첫 화면부터 페이지가 그려집니다.',
    module: '라우트 모듈',
    moduleText:
      '라우트 모듈은 기본 export로 컴포넌트를, 필요에 따라 loader, action, clientLoader, clientAction, validateSearch, shouldRevalidate, middleware, clientMiddleware, meta, links, headers, handle, ErrorBoundary, HydrateFallback, Layout을 export합니다. loader는 페이지를 그리기 전에 params, 검증된 search, context, Request(다른 이동이 대신하면 signal 중단)를 받아 실행됩니다. 컴포넌트는 props로 loaderData, actionData, params, matches, search를 받으며, RouteProps<typeof loader, typeof validateSearch, typeof action>으로 타입을 추론할 수 있습니다.',
    moduleNotes: [
      'throw data(null, { status: 404 })이면 가장 가까운 ErrorBoundary가 404로 그려지고, redirect("/path")를 반환하거나 던지면 다른 주소로 갑니다.',
      '방문자에게 보일 글은 data에 넣습니다: throw data("보관된 작업입니다.", { status: 410 }). ErrorBoundary가 error.data로 받으며, 운영에서도 그대로 옵니다. 서버에서 난 그 밖의 오류는 운영에서 메시지가 "Unexpected Server Error"로 바뀌고, 원래 오류는 서버 로그에 남습니다.',
      '개발 중에는 실패한 loader·action·middleware·컴포넌트와 라우트 파일, 주소를 콘솔에 적습니다. action이 없는 라우트로 보낸 폼은 고치는 방법도 알려 줍니다.',
      'params만 바뀌면 페이지 인스턴스는 유지됩니다(React Router도 같습니다). 주소마다 처음부터 시작할 상태는 아래 RecipeList처럼 주소로 key를 단 자식에 둡니다.',
      'loader가 실패한 라우트는 데이터가 없고, 그 라우트 아래로 다시 이동하면 loader를 다시 실행합니다. ErrorBoundary는 다른 주소로 이동하면 자동으로 초기화됩니다.',
    ],
    root: '루트: Layout과 ErrorBoundary',
    rootText:
      'ErrorBoundary는 loader·action·validateSearch의 오류와 라우트를 그리다 난 오류를 그 라우트와, 오류 화면이 없는 아래 라우트에 대해 그립니다. 맞는 라우트가 없는 주소는 루트의 404입니다. 루트는 React Router처럼 Layout도 export할 수 있습니다. 컴포넌트·오류 화면·로딩 화면이 그 안에 그려져서, 오류 화면이 페이지를 대신해도 헤더는 남습니다.',
    reading: '링크와 라우터 읽기',
    readingText:
      'Link는 진짜 <a href>를 그리고 일반 왼쪽 클릭이면 새로고침 없이 이동합니다. NavLink는 class에 isActive와 isPending을 줍니다. 읽기 함수는 React Router와 이름이 같지만 setup에서 한 번 부르고 render에서 .value로 읽습니다:',
    navigation: '이동',
    navigationText:
      '다음 페이지의 데이터와 모듈이 준비될 때까지 지금 페이지가 남고, 그동안 useNavigation().value.state는 "loading"입니다(action 실행 중에는 "submitting"). 새 이동은 이전 이동을 취소합니다. 지금 주소로 다시 가면 기록을 바꾸고(replace) loader를 모두 다시 실행합니다. 레이아웃에 <ScrollRestoration />을 두면 새 페이지는 맨 위나 hash 위치에서 시작하고, 뒤로·앞으로는 있던 위치로 돌아갑니다(새로고침 뒤에도).',
    actions: 'Action과 Form',
    actionsText:
      '라우트에서 action({ params, request, context })(및 선택적 clientAction)을 export하면 POST, PUT, PATCH, DELETE 제출을 처리할 수 있습니다. <Form>은 점진적 향상(progressive enhancement)을 위해 실제 <form>을 그리면서 브라우저 제출을 가로챕니다. GET 폼은 쿼리 파라미터로 직렬화하고, 비-GET 폼은 매치된 action을 실행한 뒤(레이아웃과 인덱스 라우트 구분은 ?index) staleTime 캐시를 비우고 활성 loader를 다시 검증합니다.',
    actionsNotes: [
      'action 실행 중 useNavigation().value는 state: "submitting"과 formMethod, formAction, formEncType, formData를 노출하고, 이어서 loader 재검증 중 "loading"으로 전환됩니다.',
      '리다이렉트하지 않는 action 결과는 props.actionData 또는 useActionData(routeId?)로 읽고, 코드로 제출할 때는 useSubmit()이나 submit(router, target, options)를 씁니다.',
      '<Form>, useSubmit, useActionData, submit을 import하지 않는 앱에서는 제출 엔진이 완전히 tree-shake됩니다.',
    ],
    fetchers: 'URL을 바꾸지 않는 변이와 조회 (useFetcher)',
    fetchersText:
      '좋아요 버튼, 인라인 수정, 장바구니 조작, 자동완성 검색처럼 브라우저 URL을 바꾸지 않고 변이(mutation)나 데이터 조회를 실행할 때는 useFetcher<T>({ key? })를 씁니다. setup에서 한 번 호출하면 live getter(fetcher.state, fetcher.data, fetcher.formMethod, fetcher.formData)가 렌더링마다 최신 값을 반영하고, <fetcher.Form>도 DOM 엘리먼트 정체성을 유지합니다.',
    fetchersNotes: [
      '독립된 여러 fetcher는 서로 취소하지 않고 동시에 실행됩니다. { key: "cart" }를 넘기면 여러 컴포넌트가 상태와 진행 중인 요청을 공유합니다.',
      'fetcher.load(href)와 GET 제출은 이동 없이 대상 라우트 loader를 실행하며, 비-GET 변이는 staleTime 캐시를 무효화하고 활성 라우트 loader를 재검증합니다.',
      'useFetchers()는 모든 활성 fetcher 스냅샷 배열을 { value }로 돌려줍니다. 사용하지 않으면 0B로 tree-shake됩니다.',
    ],
    head: 'Head 태그 (meta와 links)',
    headText:
      '라우트 모듈에서 meta({ data, params, location, matches, error })와 links()를 export하고, 루트 Layout의 <head> 안에 <Meta />와 <Links />를 둡니다. SSR과 클라이언트 이동 모두 일반 렌더링으로 <head>를 갱신합니다. meta는 가장 깊은 매치 라우트가 우선하고(title, name/property/charSet/httpEquiv, script:ld+json 지원), links는 루트에서 리프까지 병합하며 중복을 제거합니다.',
    searchCache: 'Search 스키마, loader 캐시, 의도 기반 프리로드',
    searchCacheText:
      '라우트별로 쿼리 문자열을 검증·파싱하고, 유효한 loader 결과를 재사용하며, 클릭 전에 청크와 데이터를 미리 준비할 수 있습니다:',
    searchCacheNotes: [
      'validateSearch: 일반 함수나 Zod·Valibot 같은 Standard Schema v1 검증기를 export합니다. 검증된 값은 loader의 search 인자와 props.search로 전달되며, 다른 컴포넌트에서는 useRouteSearch(routeId)로 읽습니다.',
      'staleTime과 router.invalidate(): createBrowserRouter나 개별 라우트에 staleTime(ms)을 주면 신선한 loader 데이터를 재사용하고, router.invalidate(routeId?)로 캐시를 비우고 즉시 재검증합니다.',
      '프리로드: <Link> / <NavLink>에 preload="intent" | "render" | "none"(또는 라우터 옵션 defaultPreload / preloadDelay)을 주거나 router.preloadRoute(to)를 직접 호출합니다.',
    ],
    controls: '이동 제어 (shouldRevalidate와 useBlocker)',
    controlsText:
      'loader가 언제 다시 실행될지 세밀하게 제어하고, 저장하지 않은 변경 사항이 있을 때 페이지 이탈을 막을 수 있습니다:',
    controlsNotes: [
      'shouldRevalidate(args): 쿼리 변경, 자식 param 변경, action/fetcher 이후 재로딩 때 false를 반환해 재검증을 건너뛰거나, true를 반환해 staleTime 안에서도 강제로 다시 실행합니다. 명시적 router.invalidate()는 항상 재검증합니다.',
      'useBlocker(shouldBlock): 불리언이나 ({ currentLocation, nextLocation, historyAction }) => boolean 함수로 <Link>, navigate(), GET <Form>, 브라우저 뒤로/앞으로(POP)를 가로챕니다. blocker.state("unblocked" | "blocked" | "proceeding")와 blocker.location을 읽고 blocker.proceed() 또는 blocker.reset()을 호출합니다.',
    ],
    hydrationHooks: '초기 로딩 fallback, 재검증과 페이지 이탈 훅',
    hydrationHooksText:
      '초기 SPA 로딩·clientLoader.hydrate 화면을 라우트별로 지정하고, 컴포넌트 안에서 수동 재검증이나 브라우저 이탈 경고를 연결할 수 있습니다:',
    hydrationHooksNotes: [
      'HydrateFallback과 fallbackElement: 라우트 모듈에서 HydrateFallback을 export하거나 <RouterProvider fallbackElement={...} />로 기본값을 지정합니다. 초기 SPA 로딩이나 clientLoader.hydrate = true 대기 중 준비된 부모 레이아웃을 유지한 채 가장 깊은 매치의 HydrateFallback을 루트 Layout 안에 그립니다.',
      'useRevalidator(): setup에서 한 번 호출해 live getter revalidator.state("idle" | "loading")를 읽고 revalidator.revalidate()로 staleTime과 shouldRevalidate를 우회해 재검증합니다(createRouterHooks(router) 바인딩 버전 지원).',
      'useBeforeUnload(callback, { capture? }): mountCallback에서 window beforeunload 리스너를 등록하고 언마운트 시 해제하며 SSR에서는 안전하게 아무 작업도 하지 않습니다. 앱 내부 이동은 useBlocker와 함께 쓰세요.',
    ],
    devtools: '개발 전용 Router Devtools (@lithent/router/devtools)',
    devtoolsText:
      'import.meta.env.DEV 분기 안에서 <RouterDevtools />를 마운트하면 현재 매치, 검증된 search, loaderData, actionData, staleTime 캐시 TTL과 라우트별 무효화 버튼, 활성 fetcher, blocker를 실시간으로 관찰할 수 있습니다. SSR에서는 아무것도 그리지 않고 프로덕션 빌드에서는 0B로 제거됩니다.',
    middleware: '라우트 미들웨어와 타입 안전 context',
    middlewareText:
      '서버용 middleware나 브라우저용 clientMiddleware 배열을 export하면 부모 → 자식 순서의 양파(onion) 구조로 인증 검사, 로깅, 응답 헤더 설정을 loader/action 앞뒤에서 실행합니다. createContext<T>()와 context.set / context.get으로 요청·이동 단위의 타입 안전 값을 전달합니다.',
    advanced: 'View Transitions, Hash History, 다중 라우터',
    advancedNotes: [
      'View Transitions: <Link>, <NavLink>, <Form>, navigate(), submit()에 viewTransition을 주면 DOM 커밋을 document.startViewTransition으로 감싸고(미지원 환경에서는 안전하게 폴백), useViewTransitionState(to)로 전환 상태를 읽습니다.',
      'Hash History: 서버 URL 재작성이 없는 정적 호스팅이나 file://, 임베디드 앱에서는 createHashRouter(routes) 또는 createHashHistory()로 #/path 라우팅을 씁니다.',
      '한 페이지에 라우터 여러 개: 보조 메모리 라우터를 <RouterProvider router={widgetRouter} isolated />로 마운트하면 메인 라우터와 충돌 없이 공존하며, createRouterHooks(widgetRouter)로 그 라우터를 읽습니다.',
    ],
    cores: 'lithent-concurrent에서',
    coresText:
      'concurrent 코어에서는 새 화면을 deferRender로 그려서 그리는 동안에도 입력이 막히지 않습니다. 다 그린 화면을 붙이는 단계는 두 코어 모두 한 번에 하므로, 행이 수천 개인 화면은 그때 한 번 멈춥니다. 그런 목록은 나눠 그리거나 가상 스크롤을 쓰세요. loading 상태는 늘 바로 알립니다. createBrowserRouter에 priority: "sync"를 주면 바로 그리고, "deferred"를 주면 모든 갱신을 미룹니다.',
    coresAlias:
      '앱 전체에서 lithent를 lithent-concurrent로 alias하세요(라우터 포함). 패키지를 다른 곳에서 링크하거나(모노레포) 패키지 관리자가 의존성을 따로 두면, 앱 루트에서 코어를 찾게 해야 라우터가 기본 코어를 받지 않습니다:',
    differences: 'React Router와 다른 점',
    diff: [
      [
        '읽기 함수는 한 번 부릅니다.',
        'useParams, useLocation, useNavigation, useMatches, useSearchParams, useRouteLoaderData, useRouteSearch, useActionData, useFetchers, useViewTransitionState는 setup에서 부르고 { value }를 돌려주며, value는 늘 최신입니다. useNavigate, useSubmit, useFetcher, useBlocker, useRevalidator, useBeforeUnload도 setup에서 부릅니다.',
      ],
      [
        'useLoaderData와 useRouteError가 없습니다.',
        'Lithent 컴포넌트는 setup이 한 번 돌고, 나중에 마운트된 컴포넌트는 시작할 때 자기가 어느 라우트 아래인지 모릅니다. 가장 가까운 라우트에 따라 답이 달라지는 함수는 그때 틀릴 수 있어서 두지 않습니다. 라우트 컴포넌트는 props로 loaderData와 actionData를, 오류 화면은 error를 받고, 다른 컴포넌트는 useRouteLoaderData("routes/$category")나 useActionData("routes/$category")처럼 id로 읽습니다.',
      ],
      [
        '문서당 비-격리 RouterProvider는 하나입니다.',
        '나중에 마운트된 컴포넌트는 마운트된 provider로 라우터를 찾으므로, 앞의 것을 정리하기 전에 두 번째 일반 provider를 마운트하면 오류를 냅니다(테스트마다 정리하세요). 같은 페이지의 독립 위젯에 메모리 라우터를 쓰려면 <RouterProvider router={widgetRouter} isolated />와 createRouterHooks(widgetRouter)를 쓰세요.',
      ],
      [
        '같은 주소는 replace입니다.',
        'navigate()로 지금 주소에 가면 기록을 바꿉니다. React Router는 Link만 이렇게 하고 navigate()는 같은 기록을 하나 더 쌓습니다.',
      ],
      [
        '아직 없는 것.',
        '<Await>와 스트리밍 SSR. Lithent에는 Suspense가 없습니다.',
      ],
    ],
    next: '다음: 파일과 src/routes.ts로 라우트 정하기 →',
    ssrLink: '서버 렌더링 →',
  },
};

export const GuideLink = ({ path, label }: { path: string; label: string }) => (
  <a
    href={`#${path}`}
    onClick={(event: Event) => {
      event.preventDefault();
      navigateTo(path);
    }}
  >
    {label}
  </a>
);

export const guideClass =
  'prose prose-lg dark:prose-invert max-w-none space-y-6 text-gray-700 dark:text-gray-300 [&_h1]:text-3xl [&_h1]:font-semibold [&_h2]:text-2xl [&_h2]:font-medium [&_h2]:mt-10 [&_a]:text-[#42b883] [&_ul]:list-disc [&_ul]:pl-6';

export const RouterGuide = ({ language }: { language: Language }) => {
  const t = copy[language];
  return (
    <div class={guideClass}>
      <h1>{t.title}</h1>
      <p>{t.intro}</p>
      <h2>{t.modes}</h2>
      <p>
        {t.modesText}{' '}
        <GuideLink path="/guide/router-files" label={t.filesLink} />
      </p>
      <h2>{t.install}</h2>
      <CodeBlock language="bash" code="npm install @lithent/router lithent" />
      <h2>{t.define}</h2>
      <p>{t.defineText}</p>
      <CodeBlock language="typescript" code={basicRouter} />
      <h2>{t.draw}</h2>
      <p>{t.drawText}</p>
      <CodeBlock language="tsx" code={basicEntry} />
      <h2>{t.module}</h2>
      <p>{t.moduleText}</p>
      <ul>
        {t.moduleNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <CodeBlock language="tsx" code={categoryPage} />
      <h2>{t.root}</h2>
      <p>{t.rootText}</p>
      <CodeBlock language="tsx" code={basicRoot} />
      <h2>{t.reading}</h2>
      <p>{t.readingText}</p>
      <CodeBlock
        language="tsx"
        code={`const Status = mount(() => {
  const navigation = useNavigation(); // { value }, current from the first render
  const params = useParams();
  const category = useRouteLoaderData<typeof loader>('routes/$category');
  const navigate = useNavigate();

  return () => (
    <p aria-busy={navigation.value.state === 'loading'}>
      {params.value.category}: {category.value?.recipes.length}
      <button onClick={() => navigate('/')}>Home</button>
    </p>
  );
});`}
      />
      <h2>{t.navigation}</h2>
      <p>{t.navigationText}</p>
      <h2>{t.actions}</h2>
      <p>{t.actionsText}</p>
      <ul>
        {t.actionsNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <CodeBlock
        language="tsx"
        code={`import { mount } from 'lithent';
import { Form, redirect, useActionData, useNavigation } from '@lithent/router';
import type { ActionFunctionArgs, RouteProps } from '@lithent/router';

export const action = async ({ request }: ActionFunctionArgs) => {
  const formData = await request.formData();
  const title = String(formData.get('title') || '').trim();
  if (!title) return { error: 'Title is required' };
  await saveItem(title);
  return redirect('/items');
};

export default mount<RouteProps<never, never, typeof action>>(() => {
  const nav = useNavigation();
  const latest = useActionData<{ error?: string }>();

  return ({ actionData }) => (
    <Form method="post">
      <input name="title" />
      <button disabled={nav.value.state === 'submitting'}>Save</button>
      {(actionData?.error || latest.value?.error) && (
        <p>{actionData?.error || latest.value?.error}</p>
      )}
    </Form>
  );
});`}
      />
      <h2>{t.fetchers}</h2>
      <p>{t.fetchersText}</p>
      <ul>
        {t.fetchersNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <CodeBlock
        language="tsx"
        code={`import { mount } from 'lithent';
import { useFetcher, useFetchers } from '@lithent/router';

const LikeButton = mount<{ id: string }>((_renew, props) => {
  const fetcher = useFetcher<{ likes: number }>();

  return () => (
    <fetcher.Form method="post" action={\`/items/\${props.id}/like\`}>
      <button type="submit" disabled={fetcher.state !== 'idle'}>
        {fetcher.state !== 'idle'
          ? 'Saving…'
          : \`Like (\${fetcher.data?.likes ?? 0})\`}
      </button>
    </fetcher.Form>
  );
});`}
      />
      <h2>{t.head}</h2>
      <p>{t.headText}</p>
      <CodeBlock
        language="tsx"
        code={`// Route module
export const meta = ({ data }: { data: { title: string } }) => [
  { title: \`\${data.title} · My App\` },
  { name: 'description', content: \`Details for \${data.title}\` },
];

export const links = () => [
  { rel: 'stylesheet', href: '/styles/post.css' },
];

// root.tsx Layout
export const Layout = mount((_renew, _props, children) => () => (
  <html lang="en">
    <head>
      <meta charset="utf-8" />
      <Meta />
      <Links />
    </head>
    <body>{children}</body>
  </html>
));`}
      />
      <h2>{t.searchCache}</h2>
      <p>{t.searchCacheText}</p>
      <ul>
        {t.searchCacheNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <CodeBlock
        language="tsx"
        code={`// Plain function or Standard Schema v1 (Zod, Valibot, etc.)
export const validateSearch = (raw: Record<string, string>) => ({
  page: Math.max(1, Number(raw.page ?? 1)),
  q: raw.q ?? '',
});

export const loader = async ({ search }: LoaderFunctionArgs<typeof validateSearch>) =>
  fetchList(search.page, search.q);

// Router options & intent preloading
const router = createBrowserRouter(routes, {
  staleTime: 30_000,
  defaultPreload: 'intent',
});
// <Link to="/items?page=2" preload="intent">Next</Link>
// router.invalidate('routes/items');`}
      />
      <h2>{t.controls}</h2>
      <p>{t.controlsText}</p>
      <ul>
        {t.controlsNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <CodeBlock
        language="tsx"
        code={`import { mount } from 'lithent';
import { state } from 'lithent/helper';
import { useBlocker } from '@lithent/router';
import type { ShouldRevalidateFunctionArgs } from '@lithent/router';

export const shouldRevalidate = ({
  currentUrl,
  nextUrl,
  defaultShouldRevalidate,
}: ShouldRevalidateFunctionArgs) => {
  if (currentUrl.pathname === nextUrl.pathname) return false;
  return defaultShouldRevalidate;
};

const Editor = mount(renew => {
  const dirty = state(false, renew);
  const blocker = useBlocker(() => dirty.value);

  return () => (
    <div>
      <textarea onInput={() => (dirty.value = true)} />
      {blocker.state === 'blocked' && (
        <div>
          <p>Leave without saving?</p>
          <button onClick={() => blocker.proceed()}>Leave</button>
          <button onClick={() => blocker.reset()}>Stay</button>
        </div>
      )}
    </div>
  );
});`}
      />
      <h2>{t.hydrationHooks}</h2>
      <p>{t.hydrationHooksText}</p>
      <ul>
        {t.hydrationHooksNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <CodeBlock
        language="tsx"
        code={`import { mount } from 'lithent';
import { useBeforeUnload, useRevalidator } from '@lithent/router';

// Route module initial loading fallback
export const HydrateFallback = mount(() => () => <p>Loading…</p>);

const Toolbar = mount(() => {
  const revalidator = useRevalidator();
  useBeforeUnload(event => {
    if (hasUnsavedDraft()) event.preventDefault();
  });

  return () => (
    <button
      disabled={revalidator.state === 'loading'}
      onClick={() => revalidator.revalidate()}
    >
      {revalidator.state === 'loading' ? 'Refreshing…' : 'Refresh'}
    </button>
  );
});`}
      />
      <h2>{t.devtools}</h2>
      <p>{t.devtoolsText}</p>
      <CodeBlock
        language="tsx"
        code={`import { render } from 'lithent';

if (import.meta.env.DEV) {
  const { RouterDevtools } = await import('@lithent/router/devtools');
  render(<RouterDevtools router={router} />, devtoolsHost);
}`}
      />
      <h2>{t.middleware}</h2>
      <p>{t.middlewareText}</p>
      <CodeBlock
        language="typescript"
        code={`import { createContext, redirect } from '@lithent/router';
import type { MiddlewareFunction, LoaderFunctionArgs } from '@lithent/router';

const userContext = createContext<{ id: string }>();

export const middleware: MiddlewareFunction[] = [
  async ({ request, context }, next) => {
    const user = await readSession(request);
    if (!user) return redirect('/login');
    context.set(userContext, user);
    const res = await next();
    res.headers.set('X-User', user.id);
    return res;
  },
];

export const loader = ({ context }: LoaderFunctionArgs) => ({
  user: context.get(userContext),
});`}
      />
      <h2>{t.advanced}</h2>
      <ul>
        {t.advancedNotes.map(note => (
          <li>{note}</li>
        ))}
      </ul>
      <CodeBlock
        language="tsx"
        code={`// View Transitions
<Link to="/gallery/1" viewTransition>Open photo</Link>
const isTransitioning = useViewTransitionState('/gallery/1');

// Hash History (no server rewrite required)
const hashRouter = createHashRouter(routes);

// Isolated secondary widget router
const widgetRouter = createMemoryRouter(widgetRoutes);
const { useLocation, useNavigate } = createRouterHooks(widgetRouter);
render(<RouterProvider router={widgetRouter} isolated />, widgetHost);`}
      />
      <h2>{t.cores}</h2>
      <p>{t.coresText}</p>
      <p>{t.coresAlias}</p>
      <CodeBlock
        language="typescript"
        code={`// vite.config.ts
resolve: {
  alias: [{
    find: /^lithent$/,
    replacement: 'lithent-concurrent',
    customResolver(source, _importer, options) {
      // Look it up from the app, not from the importing package.
      return this.resolve(source, resolve(import.meta.dirname, 'package.json'), {
        ...options,
        skipSelf: true,
      });
    },
  }],
},`}
      />
      <h2>{t.differences}</h2>
      <ul>
        {t.diff.map(([head, body]) => (
          <li>
            <strong>{head}</strong> {body}
          </li>
        ))}
      </ul>
      <p>
        <GuideLink path="/guide/router-files" label={t.next} />
      </p>
      <p>
        <GuideLink path="/guide/router-ssr" label={t.ssrLink} />
      </p>
    </div>
  );
};

export const Router = () => <RouterGuide language="en" />;
