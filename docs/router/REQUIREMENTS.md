# REQUIREMENTS — 공식 라우터 (`@lithent/router`)

- 작성일: 2026-11-26 (갱신: 2026-12-13)
- 공통 요구사항과 Phase 0~35의 이력을 유지한다. #171·#172의 기능별 범위는 [주제별 문서와 이전 단계 번호](./README.md)에서 확인한다.
- 관련 문서: [DESIGN.md](./DESIGN.md) → [IMPLEMENT.md](./IMPLEMENT.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 출처: 사용자 대화 (2026-11-26, 후속 2026-12-06). 처음 제시된 과제: "공식 라우터 (`@lithent/router`) — express 템플릿이 state-ref로
  routeStore를 직접 만들어 쓴다. 중첩 라우트, 데이터 로더, 코드 스플리팅을 갖추고 concurrent 렌더링과 맞물리게 한다"
- 문서 위치: `docs/router/` — 새 패키지, 두 템플릿, 문서 사이트, 릴리스 스크립트에 걸친 작업이라 저장소 `docs/` 아래에
  둔다(기존 `docs/<feature>/` 관례).
- 코드 범위: `packages/router/`(새 패키지 `@lithent/router`, DESIGN DC-3), `createLithent/express/`,
  `createLithent/basic/`(DC-14), 루트 `package.json`·`pnpm-workspace.yaml`, `.github/release-policy.json`,
  `scripts/check-scaffold.mjs`·`scripts/verify-release.mjs`·`scripts/size-report.js`(필요 시), `e2e/`, `lithentDocs/`, `skills/`
- 참고 기준: React Router 문서 (최신 8.5.3, 2026-11-26 확인) — Modes, Framework Routing, File Route Conventions

## 1. 배경

### 1.1 출발 상태 (2026-11-26 확인)

| 구분 | 현재 |
|---|---|
| express 클라이언트 라우팅 | `src/base/route.ts`가 직접 매칭한다. 파일 이름의 `.`은 경로 구분자이고 `_`는 파라미터다. 중첩 레이아웃은 없다(모든 페이지가 `layout.tsx` 하나 아래). state-ref store `src/base/routeStore.ts`에 `page`·`renew`·`rVDom`·`loading`을 담고, 레이아웃 WDom의 `compProps`를 직접 고친 뒤 `renew`한다 |
| express 서버 라우팅 | `server.js`가 `src/pages` 파일마다 express 라우트를 등록하고, 등록 순서는 `sortFiles.js`가 정한다. 같은 순위 규칙이 `route.ts`에 한 번 더 구현돼 있다(주석 "Same order as the server") |
| 데이터 | 페이지 모듈의 `preload(props)`. 서버는 렌더 직전 같은 동기 구간에서 `globalThis.pagedata`를 설정한다(create-lithent-templates DC-12). 컴포넌트는 `getPreloadData()`로 전역을 읽는다 |
| 로딩 UI | `layout.tsx`가 `loading` 동안 페이지 대신 `<LoadingText />`를 그린다. 이동하는 동안 이전 화면이 사라진다 |
| 코드 스플리팅 | 클라이언트는 `import.meta.glob('../pages/*.{tsx,mdx}')`. 빌드는 페이지마다 lib entry를 만들고, 운영 서버는 `getScriptPath`가 `dist`를 뒤져 파일을 찾는다 |
| basic(SPA) | `src/router.ts`: `lithent/helper` store와 손으로 쓴 `matchRoute` |
| concurrent | `deferRender`·`whenIdle`·`hasPending`은 `lithent-concurrent`에만 있다. 사용자는 bundler alias로 코어를 바꾼다. 커밋은 쪼갤 수 없다(concurrent-rendering RC-10) |
| 템플릿 배포 | CLI가 템플릿을 GitHub main에서 바로 받는다(create-lithent-templates §1.1). main 병합이 곧 배포다 |

### 1.2 목적

벤치마크로 관심을 가진 사용자가 실제 앱을 만들 때 먼저 부딪히는 공백 — 중첩 라우트, 데이터 로딩, 코드 스플리팅,
SSR과의 연결 — 을 공식 패키지로 메운다. 템플릿마다 라우터를 손으로 짜는 상태를 끝낸다.

### 1.3 사용자 요청·결정 (2026-11-26 대화)

- react-router와 비슷하게 만들어, 나중에 react-router **프레임워크 모드**의 기능을 참고해 가져오기 쉽게 한다.
  TanStack Router도 비교 대상으로 언급했다. → DESIGN DC-1
- 파일 규칙·디렉토리 단위 라우팅도 되어야 한다. → DC-2
- framework 모드의 config 방식은 사용자가 디렉토리를 임의로 정하고 config에서 연결만 하면 된다는 점을 확인했다. → DC-2
- 대화에서 제안한 범위(① data mode core ② `routes.ts` config + Vite 플러그인 ③ `flatRoutes()` ④ 디렉토리 규칙은 문서 예제)로
  문서 설계를 시작하라고 요청했다. → DC-2

- 결정 질문에 답했다: 패키지는 `@lithent/router`(DC-3), loader는 서버·브라우저 둘 다에서 실행(DC-4), 라우트 데이터는
  props `{ loaderData, params, matches }`와 RR 이름의 읽기 함수(DC-5·DC-6), 같은 라우트에서 params만 바뀌면 RR처럼
  인스턴스를 유지(DC-7). DC-7은 설계자 제안(다시 마운트)과 다르게 정했다.
- 2026-11-29: 이동 대기 중에는 RR처럼 이전 화면을 유지한다(DC-8). SSR에서 loader 데이터는 요청별로 전달하고 전역을 쓰지 않는다(DC-10).
  라우트 context는 코어를 바꾸지 않고 라우터만으로 전달한다(DC-19 후보 A, 설계자 추천 채택).
- 2026-11-29: 코어에 owner를 기록하는 방식(DC-19 후보 B, base +19B)을 측정한 뒤 채택하지 않았다. 이득이 작고 성능이 더 중요하다.
  대신 API 쪽에서 해결한다: 코어는 그대로 두고, 어디서 불러도 정확하지 않은 읽기 함수는 사용자가 피해 다니게 두지 말고 항상
  정확한 API로 바꾼다(RQ-17, DC-6 고침 — `useLoaderData`·`useRouteError` 대신 props와 `useRouteLoaderData(id)`).
- 2026-11-29: 브라우저 문서당 `RouterProvider`는 하나로 하고 두 번째는 오류를 낸다. 앱 하나에 둘이 생길 가능성은 없어 보이니,
  이유와 영향을 문서에 잘 설명한다(DC-20).
- 2026-11-29: concurrent 코어에서는 이동 후 새 화면을 기본으로 `deferRender`로 그린다(`priority: 'auto'`, DC-9).
- 2026-12-01: 라우트의 오류 화면 export 이름은 RR과 같은 `ErrorBoundary`다(DC-11). 사용자가 코어에 오류 경계 지원을 넣어
  `lithent` 1.27.0으로 발행했으므로, 라우트 컴포넌트의 render 오류도 이 오류 화면으로 그린다(RQ-7 범위 확장).
- 2026-12-01: 파일 기반 설정의 앱 디렉토리 기본값은 `src`다(`src/root.tsx`, `src/routes.ts`, DC-12). `appDirectory`로 바꿀 수 있다.
- 2026-12-02: Node 서버(Express 등)는 `@lithent/router/node`의 `toRequest`·`sendResponse`로 연결한다(DC-16). 프레임워크 의존 없이
  Node 내장만 쓰며, Fetch 표준 서버는 변환 없이 쓴다.
- 2026-12-02: basic 템플릿은 data mode 라우터를 쓴다(DC-14). 프레임워크 모드는 주석으로 두어 설정과 주석만 풀면 쓸 수 있다.
- 2026-12-02: express 템플릿은 `flatRoutes()`로 라우트를 정한다(DC-13). 손으로 적는 `routes.ts`는 같은 파일에 주석으로 두어 주석만 바꾸면
  쓸 수 있고, 템플릿 README에 바꾸는 법을 적는다.
- 2026-12-01: `flatRoutes()`는 routes 폴더 바로 아래의 라우트 모듈(`.js .jsx .ts .tsx .md .mdx`)만 라우트로 본다(DC-22). RR은 CSS 같은
  파일도 라우트로 보아 `about.css`가 `about.tsx` 자리를 차지할 수 있다. RR에서 동작하는 프로젝트의 결과는 같다(RQ-12 예외).
- 2026-12-01: 라우터 런타임 크기 예산은 보통 앱 조합 brotli 6,000B다(DC-15, 기능을 빼지 않는 크기 작업 뒤 결과로 정함).
- 2026-12-01: SSR 데이터 없이 처음 열 때 loader를 기다리는 동안은 RR처럼 라우트 모듈의 `HydrateFallback`을 그린다(DC-21).
- 2026-12-01: 스크롤은 RR처럼 `<ScrollRestoration />`을 넣었을 때만 다루고, 위치는 새로고침 뒤에도 복원한다. 템플릿에는 기본으로
  넣는다(DC-18, RQ-18).
- 2026-12-06 (후속 이슈 #150·#151·#152·#153):
  - 크기 예산은 tree-shaking 우선으로 `ROUTER_TYPICAL` 증가를 최소화하되, 구현·압축 후 실측 기반으로 `ROUTER_BUDGET`을 상향 확정한다(DC-28, DC-15 방식).
  - `#153`: 별도 export `createRouterHooks(router)` + `<RouterProvider router={widgetRouter} isolated />` opt-in으로 기존 DC-20 안전성을 유지하면서 멀티 메모리 라우터를 지원한다(DC-29, RQ-19).
  - `#150`: 루트 `Layout`의 `<head>`에 넣는 `<Meta />`·`<Links />` 컴포넌트를 추가하고, `meta`는 RR 8.x처럼 `meta`를 export한 가장 깊은 라우트가 승리하며 `links`는 루트→잎 병합·중복 제거한다(DC-30, RQ-20).
  - `#151`: `lithentRouter({ serverLoaders: true })` opt-in으로 클라이언트 번들에서 서버 `loader`와 서버 전용 import를 AST 분할 제거하고, 같은 URL의 `?_data=` 배치 요청을 `createStaticHandler().query(request)`가 직접 처리하며 `clientLoader({ params, request, serverLoader })`·`clientLoader.hydrate`·HMR/HDR을 지원한다(DC-31, RQ-21).
  - `#152`: TanStack Router 후보 3건 모두 구현한다 — `validateSearch`(search params 스키마), `staleTime`·`router.invalidate`(loader 캐시), `router.preloadRoute`·`<Link preload="intent" | "render" | "none" />`(intent preload)(DC-32, RQ-22).

- 2026-12-08 (후속 이슈 #160·#161):
  - `#160`: `useFetcher<T>({ key? })`·`useFetchers()`·`<fetcher.Form>`으로 URL을 바꾸지 않는 비이동 mutation·load를 지원한다. 독립 다중 fetcher 동시 실행, `{ key }` 공유 fetcher, 비-GET mutation 뒤 `staleTime` 캐시 무효화·활성 loader 재검증, `serverLoaders: true`(`?_data=` GET/POST), `clientLoader`/`clientAction`, `basename`, `createRouterHooks(router)` 바인딩, unmount/`dispose()` 정리를 포함하며 미사용 앱 `ROUTER_TYPICAL`은 +0B로 tree-shake한다(DC-36, RQ-26).
  - `#161`: `routes.ts` / `flatRoutes()` 결과로부터 `.lithent-router/types/<rel-dir>/+types/<file>.d.ts`를 생성해 `Route.LoaderArgs`·`Route.ClientLoaderArgs`·`Route.ActionArgs`·`Route.ClientActionArgs`·`Route.ComponentProps`·`Route.ErrorBoundaryProps`·`Route.MetaArgs`와 부모 `matches` 타입을 자동 추론한다. `@lithent/router/vite` 연동(dev 시작·`routes.ts`/라우트 파일 추가/삭제/이름변경·build)과 `lithent-router typegen` CLI를 제공하며 브라우저 런타임 0B·기존 `RouteProps<L, S, A>` 완전 호환을 유지한다(DC-37, RQ-27).

- 2026-12-09 (후속 이슈 #162·#163):
  - `#162`: `shouldRevalidate(args)`(라우트별 loader 재검증 정밀 제어, HMR·`+types` 포함)와 `useBlocker(shouldBlock)`(RQ-17 셋업 1회 계약, 명령형 이동 및 브라우저 `popstate` 차단·히스토리 복원·언마운트 자동 정리, `createRouterHooks(router)` 바인딩, 미사용 0B tree-shake)를 구현한다(DC-38, RQ-28).
  - `#163`: opt-in 아키텍처·UX 기능 4종을 구현한다 — ① `middleware`(서버)·`clientMiddleware`(브라우저) 파이프라인 + 타입 지정 요청별 `context`(`createContext`·`RouterContextProvider`) + `serverLoaders: true` 서버 `middleware` AST 제거(RQ-29), ② `@lithent/router/vite` 정적 프리렌더링(SSG, `prerender` 옵션 및 `prerenderRoutes` API)(RQ-30), ③ `viewTransition` 옵션(`<Link>`·`<NavLink>`·`<Form>`·`navigate`·`submit`) 및 `useViewTransitionState(to)`(RQ-31), ④ `createHashHistory`·`createHashRouter`(RQ-32). 미사용 opt-in 모듈은 0B로 tree-shake하고 코어 0B 무변경을 유지하며, `router.ts` 최소 훅 증가분은 실측 후 `DC-40`으로 예산을 확정한다(DC-39, DC-40).

나머지 항목은 **제안**이며 DESIGN §15에서 `TBD`로 관리한다.

## 2. 요구사항

| ID | 요구사항 | 검증 |
|---|---|---|
| RQ-1 | 라우트 트리: `path`, `index`, path 없는 layout 라우트, `children`. 경로 문법은 `:param`, `:param?`(선택), `*`(splat) | 단위 테스트 |
| RQ-2 | 매칭 순위는 선언 순서와 무관하게 RR 규칙을 따른다(DESIGN §4). 서버와 클라이언트가 **같은 matcher**를 쓴다 | RR 순위 사례를 옮긴 단위 테스트, 템플릿에서 서버·클라이언트가 같은 모듈을 import |
| RQ-3 | `<Outlet />`이 부모 라우트 안에 자식 매치를 그린다. index 라우트는 부모 URL에서 그려진다 | 단위 테스트(두 코어) |
| RQ-4 | 이동: `<Link to>`(보조키·`target`·다른 origin·`download`는 브라우저에 맡김), `<NavLink>`(활성 class·`aria-current="page"`), `navigate(to, { replace, state })`, 뒤로·앞으로(popstate), `basename` | 단위 테스트, M-2 |
| RQ-5 | 데이터: 라우트 `loader({ params, request })`. 매치된 라우트들의 loader를 병렬 실행한다. 이동할 때 다시 실행하는 기준은 RR 기본값(새 라우트, 그 라우트의 경로 변경, search 변경, 같은 URL로 이동. hash만 바뀌면 실행하지 않음) | 단위 테스트 |
| RQ-6 | 대기 상태: loader가 끝날 때까지 **이전 화면을 유지**하고 `navigation.state`(`idle`·`loading`)와 대상 location을 노출한다. push 이동의 URL은 커밋할 때 바뀐다. 연속 이동은 마지막 것만 커밋하고 앞선 loader는 `request.signal`로 중단한다 | 단위 테스트, M-1 |
| RQ-7 | 리다이렉트·오류: loader가 `redirect()`를 반환하거나 throw하면 그 주소로 replace 이동한다(연쇄 상한 있음). loader·lazy 오류, 매치 없음(404), **라우트 컴포넌트와 그 아래의 setup·render·갱신 오류**는 가장 가까운 라우트의 `ErrorBoundary` export로 그린다(render 오류는 `lithent` 1.27.0 `lithent/helper`의 `<ErrorBoundary>`, DC-11). 이동하면 라우트 오류는 지워진다. 이벤트 핸들러·타이머·`mountCallback` 오류는 범위 밖(React와 같음) | 단위 테스트(두 코어 + SSR) |
| RQ-8 | 코드 스플리팅: 라우트 `lazy: () => import()`. 라우트 모듈은 `default`(컴포넌트), `loader`, `ErrorBoundary`, `HydrateFallback`(DC-21), `handle`을 export한다. 매치된 라우트들의 lazy 모듈은 병렬로 받는다 | 단위 테스트, 빌드 결과에서 라우트별 chunk 확인 |
| RQ-9 | SSR: 서버가 요청 하나로 매칭·loader·렌더를 한다. loader 데이터는 **요청별로** 전달한다(전역 없음). 상태 코드 200·404·500과 3xx 리다이렉트. 응답 HTML에 라우트별 loader 데이터를 안전하게 직렬화하고(`</script>` 차단), 클라이언트 hydration은 loader를 다시 실행하지 않는다 | 단위 테스트(동시 요청 두 개가 서로의 데이터를 보지 않음 포함), M-3 |
| RQ-10 | 두 코어: base와 `lithent-concurrent`에서 같은 API로 동작한다. concurrent에서는 이동 뒤 새 화면을 빌드하는 동안 입력이 막히지 않는다(DC-9) | 두 코어 테스트 실행, M-4 |
| RQ-11 | config: `routes.ts`에서 `route`·`index`·`layout`·`prefix`로 URL과 파일을 연결한다. 파일 위치는 사용자가 정한다. Vite 플러그인이 라우트마다 chunk를 만들고, 서버와 클라이언트가 같이 쓰는 라우트 모듈과 manifest를 만든다 | 픽스처 프로젝트 빌드 테스트, M-5 |
| RQ-12 | `flatRoutes()`: RR `@react-router/fs-routes`와 같은 결과를 낸다 — 점(`.`) 중첩, `$param`, `_index`, `_` pathless, 세그먼트 끝 `_` 중첩 탈출, `$` splat, `($opt)`, `[ ]` 이스케이프, 폴더 + `route.tsx`(폴더 안 다른 파일은 라우트 아님), `ignoredRouteFiles`, `rootDirectory`. 예외 하나(DC-22): routes 폴더 바로 아래 파일은 라우트 모듈(`.js .jsx .ts .tsx .md .mdx`)만 라우트다 — RR은 `styles.css` 같은 파일도 라우트로 본다 | RR 문서 예시를 옮긴 단위 테스트, M-6 |
| RQ-13 | 템플릿: express 템플릿이 라우터로 옮겨 간다. URL, 404·500 응답, 쿼리 직렬화 안전성(create-lithent-templates M-4), 즐겨찾기, `<title>`이 지금과 같게 동작하고 `.mdx` 라우트 파일도 쓸 수 있다. `route.ts`·`routeStore.ts`·`sortFiles.js`·`getScriptPath` 검색은 없어진다. basic은 DC-14 | `check:scaffold`(두 코어), e2e, M-3 |
| RQ-14 | 코어 무변경: `lithent` 코어의 크기·API를 바꾸지 않는다. 라우터 런타임 크기 예산은 DC-15·DC-28·DC-40 | `pnpm size`, 코어 소스 diff 없음, 라우터 크기 측정 |
| RQ-15 | 배포: ESM·CommonJS, `.d.ts`·`.d.cts`. 런타임 의존성 없음(peer: `lithent`, 플러그인 entry만 `vite`) | 설치 소비자 검사(ESM·CJS·타입) |
| RQ-16 | 문서: 문서 사이트 가이드(영어·한국어), 패키지 README, 에이전트 스킬 참고 문서, **디렉토리 규칙을 직접 만드는 예제**(§1.3) | 문서 빌드, M-7 |
| RQ-18 | 스크롤: `<ScrollRestoration getKey? nonce?>`를 넣으면 RR과 같이 새 이동은 맨 위(`preventScrollReset`이면 그대로), hash는 그 요소, 뒤로·앞으로는 보던 위치로 간다. 위치는 새로고침 뒤에도 복원되고, SSR 페이지는 hydration 전에 복원된다(인라인 스크립트, CSP `nonce`). 넣지 않으면 라우터는 스크롤을 건드리지 않는다(DC-18) | 단위 테스트(두 코어), M-2 |
| RQ-17 | 공개 읽기 API는 첫 빌드·업데이트 중 늦은 마운트·서버 렌더·hydration 어디서 불러도 **첫 render부터 정확한 값**을 준다. 트리 위치에 따라 늦게 맞춰지는 읽기 함수는 두지 않고, 사용자가 피해서 써야 하는 경우를 남기지 않는다(DESIGN §6.2, DC-6) | 읽기 함수마다 네 경우의 첫 render 값 테스트, M-1 |
| RQ-19 | 멀티 라우터(#153, DC-29): `createRouterHooks(router)`가 특정 라우터에 묶인 읽기 함수(`useParams`·`useLocation`·`useNavigation`·`useMatches`·`useRouteLoaderData`·`useSearchParams`·`useNavigate`·`useRouteSearch`·`useActionData`·`useSubmit`·`useFetcher`·`useFetchers`·`useBlocker`·`useViewTransitionState`)를 돌려준다. `<RouterProvider router={widgetRouter} isolated />`는 문서 전역 슬롯을 건드리지 않고 기존 `RouterProvider`와 공존하며, `isolated`가 없는 두 번째 `RouterProvider`는 DC-20대로 즉시 오류를 낸다 | 단위 테스트(두 코어), M-10 |
| RQ-20 | `meta`·`links`(#150, DC-30): 라우트 객체·라우트 모듈이 `meta({ data, params, location, matches, error })`와 `links()`를 export할 수 있다. 루트 `Layout`의 `<head>` 안에 둔 `<Meta />`·`<Links />`가 SSR·hydration·클라이언트 이동에서 태그를 그린다. `meta`는 `meta`를 export한 가장 깊은 매치가 승리(RR 8.x)하고, `links`는 루트→잎 병합·중복 제거한다. 개발 HMR에서 `meta`·`links` 수정이 페이지를 유지한다 | 단위 테스트(두 코어 + SSR + Vite HMR), M-10 |
| RQ-21 | 서버 전용 `loader`·`clientLoader`·모듈 분할(#151, DC-31): `lithentRouter({ serverLoaders: true })`를 켠 앱에서 클라이언트 빌드·개발은 라우트 모듈의 `loader`와 그 전용 import를 제거하고, 클라이언트 이동 시 같은 URL의 `?_data=` 배치 요청으로 서버 loader를 실행한다. `createStaticHandler().query(request)`가 `?_data=` 요청을 감지해 `{ loaderData, errors }` 또는 `{ redirect }` JSON `Response`를 반환한다. `clientLoader({ params, request, serverLoader })`와 `clientLoader.hydrate = true`를 지원한다. 0.1.0 기본 동작(`serverLoaders` 미설정)은 그대로 유지되고, 분할 모듈에서도 DC-25 HMR/HDR이 동작한다 | 단위 테스트(두 코어 + SSR + Vite 빌드/HMR), M-11 |
| RQ-22 | TanStack 후보 3건(#152, DC-32): ① `validateSearch` 라우트 스키마 검증(`loader` 인자 `search`, 라우트 props `search`, `useRouteSearch(id)`, 순수 함수·Standard Schema 호환, 런타임 의존 0) ② loader 캐시(`staleTime` 라우터 기본 0·라우트별 override, `router.invalidate(routeId?)`, 같은 URL·HMR·`invalidate`는 캐시 우회) ③ intent preload(`router.preloadRoute(to)`, `<Link preload="intent" \| "render" \| "none" />`, `defaultPreload`·`preloadDelay`, chunk 프리로드 및 `staleTime > 0` 시 loader 워밍) | 단위 테스트(두 코어 + SSR), M-12 |
| RQ-23 | `ErrorBoundary` `resetKeys`(#155, DC-33): `lithent/helper`의 `<ErrorBoundary>`가 `resetKeys?: readonly unknown[]` prop을 받아 `Object.is` 비교로 변경 시 fallback 오류 상태를 자동 초기화한다(코어 0B). 라우터는 `resetKeys: [state.location]`을 전달해 내부 `resets` Set을 제거한다 | `lithent-helper`·`@lithent/router` 두 코어 단위 테스트, `pnpm size` |
| RQ-24 | `lithent/*` concurrent alias 도달(#154, DC-34): `@lithent/router/vite`가 `ssr.noExternal`과 Vitest `test.server.deps.inline`에 `@lithent/router`와 함께 `'lithent'`를 포함해, `node_modules`에 설치된 `lithent/ssr`·`lithent/helper`·`lithent/test`가 Vite dev SSR(`ssrLoadModule`)·`vite build --ssr`·Vitest 모두에서 사용자의 `/^lithent$/` → `lithent-concurrent` alias를 따른다 | `vite.test.ts` 실제 `node_modules` SSR dev·build 회귀 테스트 + 실측 매트릭스 |
| RQ-25 | 라우트 `action`·폼 제출(#149, DC-35): 라우트 객체·모듈의 `action`·`clientAction`·`hasServerAction`, `<Form>`, `useSubmit()`, `useActionData(routeId?)`, `submit(router, ...)`, `RouteProps.actionData`, `useNavigation().state === 'submitting'`(`formMethod`·`formAction`·`formEncType`·`formData`), `?index` 구분·405 오류·`staleTime` 캐시 무효화·loader 재검증, SSR POST(`action` → GET `loader`·`actionData` 직렬화/hydration) 및 `?_data=` POST, `serverLoaders: true`의 `action` AST 제거. 미사용 앱은 `<Form>`·`useSubmit`·`useActionData`·`submit`이 0B로 tree-shake된다 | `actions.test.tsx`·`split-route.test.ts`·`vite.test.ts`(두 코어 + SSR + Vite 빌드), `pnpm size`, M-13 |
| RQ-26 | 비이동 mutation·load(`useFetcher`·`useFetchers`·`<fetcher.Form>`, #160, DC-36): `useFetcher<T>({ key? })`가 RQ-17 셋업 1회 계약에 맞춰 반응형 상태(`state: 'idle' \| 'submitting' \| 'loading'`, `data`, `formMethod`, `formAction`, `formEncType`, `formData`), `load(href)`, `submit(target, options)`, `<fetcher.Form>`을 노출한다. 다중 독립 fetcher 동시 실행, `{ key }` 공유 fetcher, 비-GET 완료 후 `staleTime` 캐시 무효화 및 활성 loader 재검증, redirect·오류 경계 처리, `serverLoaders: true`(`?_data=` GET/POST)·`clientLoader`·`clientAction`·`basename` 호환, 컴포넌트 언마운트·`router.dispose()` 시 구독 해제 및 진행 중 요청 중단, `createRouterHooks(router)` 바인딩(`useFetcher`·`useFetchers`) 및 SSR 안전성을 제공한다. 미사용 앱 `ROUTER_TYPICAL`은 **0B**로 tree-shake된다 | `fetcher.test.tsx`(두 코어 + SSR), 변이 검사, `pnpm size`, M-14 |
| RQ-27 | 라우트 타입 생성(`+types`, #161, DC-37): 해석된 라우트 설정(`routes.ts`·`flatRoutes()`)으로부터 `.lithent-router/types/<rel-dir>/+types/<file>.d.ts`를 생성해 `Route.LoaderArgs`·`Route.ClientLoaderArgs`·`Route.ActionArgs`·`Route.ClientActionArgs`·`Route.ComponentProps`·`Route.ErrorBoundaryProps`·`Route.MetaArgs`(동적/`:opt?`/`*` params 상속, `validateSearch` search, `loader`/`clientLoader`·`action`/`clientAction` 추론, 부모 `matches` 튜플)를 제공한다. `@lithent/router/vite` 연동(dev 시작·`routes.ts`/라우트 추가/삭제/이름변경·build, 오래된 `.d.ts` 정리)과 `lithent-router typegen` CLI를 제공하며 브라우저 런타임 0B·코어 0B·기존 `RouteProps<L, S, A>` 완전 호환을 유지한다 | `typegen.test.ts`(`tsc --noEmit --strict` 양성/음성 검증 + Vite dev/build + CLI), 변이 검사, `pnpm size`, M-15 |
| RQ-28 | 세밀한 내비게이션 제어(`shouldRevalidate`·`useBlocker`, #162, DC-38): ① `RouteObject`/`RouteModule`의 `shouldRevalidate({ currentUrl, nextUrl, currentParams, nextParams, formMethod, formAction, formData, actionResult, actionStatus, defaultShouldRevalidate })`가 일반 이동 및 action/fetcher 재검증 시 라우트별 loader 재실행 여부를 결정한다(Vite HMR `ROUTE_EXPORTS` 및 `+types` 포함). ② `useBlocker(shouldBlock)`(및 `createRouterHooks(router).useBlocker`)가 RQ-17 셋업 1회 계약으로 `{ state: 'unblocked' \| 'blocked' \| 'proceeding', location, proceed(), reset() }`를 노출하고 명령형 이동·`<Link>`·`<Form>`·브라우저 `popstate`(뒤로/앞으로)를 차단·히스토리 복원하며 언마운트·`dispose()` 시 자동 해제한다(`useBlocker` 미사용 앱 0B) | `navigation-controls.test.tsx`(두 코어 + SSR), 변이 검사, `pnpm size`, M-16 |
| RQ-29 | 라우트 `middleware`·`clientMiddleware` & 요청별 `context`(#163, DC-39): `createContext<T>(defaultValue?)`·`RouterContextProvider`로 타입 지정된 요청별/이동별 `context` 맵을 제공하고, `RouteObject`/`RouteModule`의 `middleware`(서버)·`clientMiddleware`(브라우저) 배열이 부모→자식 순으로 실행되어 `loader`/`clientLoader`/`action`/`clientAction`에 `context`를 전달하며 redirect·오류 단락 및 서버 응답 헤더(`StaticHandlerContext.headers`) 조작을 지원한다. `serverLoaders: true`에서 서버 `middleware`와 전용 import/헬퍼가 AST 분할 제거되고 HMR `ROUTE_EXPORTS`에 반영된다 | `middleware.test.tsx`·`split-route.test.ts`(두 코어 + SSR + Vite 빌드), 변이 검사, M-17 |
| RQ-30 | 정적 프리렌더링(SSG, #163, DC-39): `lithentRouter({ prerender?: boolean \| string[] \| (() => string[] \| Promise<string[]>) \| PrerenderOptions })` 및 `prerenderRoutes()` API가 운영 빌드 시 정적 라우트(또는 지정 경로)를 `createStaticHandler` + `renderToString(<StaticRouterProvider />)`로 렌더해 `<outDir>/<path>/index.html`(및 데이터 JSON)을 생성한다. 브라우저 런타임 0B | `prerender.test.ts`(Vite 빌드 SSG 검증), 변이 검사, M-18 |
| RQ-31 | View Transitions(#163, DC-39): `<Link>`·`<NavLink>`·`<Form>`·`navigate()`·`submit()`의 `viewTransition?: boolean` 옵션이 `document.startViewTransition` 지원 브라우저에서 커밋을 트랜지션으로 감싸고 미지원 환경에서는 무오류로 일반 커밋한다. `useViewTransitionState(to)`(및 `createRouterHooks` 바인딩)가 대상 경로로 전환 중인 동안 `{ value: true }`를 노출하며 미사용 앱은 0B로 tree-shake된다 | `advanced-features.test.tsx`(두 코어 + SSR), 변이 검사, M-18 |
| RQ-32 | Hash History(#163, DC-39): `createHashHistory()` 및 `createHashRouter(routes, options)`가 코어 라우터 엔진을 공유하면서 URL hash(`#/path`) 기반 라우팅과 `<Link>`/`<Form>`의 `#/` href 생성을 지원한다. 미사용 앱은 0B로 tree-shake된다 | `advanced-features.test.tsx`(두 코어), 변이 검사, `pnpm size`, M-18 |
| RQ-33 | `<Scripts />` & CSP `nonce`(DC-41): 루트 `Layout`에서 `<Scripts nonce? entry? globalName? crossOrigin? />`가 SSR 시 직렬화된 hydration 데이터(`window.__lithentRouterState`), 매치된 라우트의 `<link rel="modulepreload">`(`StaticRouterProvider` `manifest`·`assetsBase`), 클라이언트 엔트리 `<script type="module">`을 선언적으로 출력하고 `StaticRouterProvider`의 기본 `nonce`를 `<Scripts />`·`<ScrollRestoration />`로 전파한다. 브라우저 hydration에서는 서버 스크립트 노드를 경고·재실행 없이 보존하며, SSG `prerenderRoutes()`가 `<Scripts />`가 이미 삽입한 hydration 스크립트를 중복 주입하지 않는다. 미사용 앱은 0B로 tree-shake된다 | `scripts.test.tsx`·`prerender.test.ts`(두 코어 + SSR + hydration), 변이 검사, `pnpm size`, M-19 |
| RQ-34 | #169 리소스 라우트와 문서 헤더. UI 없는 모듈의 GET/HEAD loader, 변경 요청 action 및 명시적으로 반환한 Response를 스트림 그대로 전달한다. 라우트 headers()로 문서 응답을 구성하고 기존 middleware·redirect·데이터 요청 계약을 유지한다. Link/Form의 reloadDocument, 서버 전용 분할, Route.HeadersArgs 포함 | DC-42, M-20 |
| RQ-35 | #170 타입 안전한 href(). routes.ts·flatRoutes()의 전체 경로와 필수·선택·splat 매개변수를 +types로 검사하고 URI를 인코딩한다. 타입 생성 없는 앱과 기존 문자열 API를 유지한다. 두 이슈 모두 코어 변경·의존성 추가·데이터 이전 없이 구현하며 서버 로직과 미사용 href는 클라이언트 0B, ROUTER_TYPICAL ≤ 9,500B | DC-43, M-21 |
| RQ-36 | #169·170 리뷰 보완. 서버 전용 재수출 차단(C-1), 부모 오류·POST 응답 우선순위(C-2·3), 오류 시 쿠키·캐시 분리와 수정 가능한 middleware 헤더(C-4~6), 경로 왕복·초기 오류 헤더·네이티브 폼 메서드(W-1~3)를 보장한다 | DC-44, DC-45, M-22, M-23 |
| RQ-37 | PR #192 후속. 오류 경계 재실행 중 부모 redirect에도 action 쿠키를 보존하고, middleware redirect와 SSG가 버리는 스트림을 취소한다. 서버 전용 분할은 이름이 있는 namespace 재수출을 구별한다 | DC-46, M-24 |
| RQ-42 | #171·#172에서 두 코어 소스를 수정하거나 런타임 의존성을 추가하지 않는다. 미사용 훅·서버 도구·개발 패널 비용은 0B다. 일반 앱은 Brotli 9,500B 이내다. 두 코어 테스트·변이와 배포 형식·타입 검사를 통과한다 | DC-52, M-29 |

## 3. 비목표 (1차 · 후속 현황)

후속 단계 후보 — RR·TanStack에서 가져올 것:

- ~~action·`<Form>` (RR) — 이슈 #149~~ → **완료 (RQ-25, DC-35)**; ~~`useFetcher`·`useFetchers`·`<fetcher.Form>` — 이슈 #160~~ → **완료 (RQ-26, DC-36)**
- ~~서버 전용 `loader` + `clientLoader` + 데이터 요청 (RR framework mode) — DC-4~~ → **완료 (이슈 #151, RQ-21, DC-31)**
- ~~`shouldRevalidate`·`useBlocker` (이슈 #162)~~ → **완료 (RQ-28, DC-38)**; ~~route middleware·SSG·view transitions·hash history (이슈 #163)~~ → **완료 (RQ-29~32, DC-39)**; ~~`<Scripts />` (RR)~~ → **완료 (RQ-33, DC-41)**. ~~`meta`·`links` export, `<Meta />`·`<Links />`~~ → **완료 (이슈 #150, RQ-20, DC-30)**
- ~~search param 스키마 검증, loader 캐시(`staleTime`), intent preload (TanStack)~~ → **완료 (이슈 #152, RQ-22, DC-32)**
- ~~타입 생성(RR `+types`) — 이슈 #161~~ → **완료 (RQ-27, DC-37)**
- ~~코어가 컴포넌트를 만든 쪽(owner)을 기록하는 작은 기능(DESIGN DC-19 후보 B)~~ — 기각(2026-11-29). 측정: base +19B, concurrent
  +13B, 늦은 마운트 render 2 → 1번. 이득이 작고 모든 앱에 비용이 붙어, API 설계(RQ-17)로 대신 해결한다
- ~~설치된 `lithent/ssr`·`lithent/test`가 Vite SSR·Vitest에서 사용자의 concurrent alias를 받는지 확인(DESIGN §8, 이슈 #154)~~ → **완료 (RQ-24, DC-34)**
- ~~helper `<ErrorBoundary>`의 `resetKeys`(DESIGN §7.4, 이슈 #155)~~ → **완료 (RQ-23, DC-33)**
- **base 코어의 render 오류 뒤 회복** (코어 신뢰성, 라우터와 별개, 2026-11-29 발견): 다시 그리다 오류가 한 번 나면 원인을 없애도
  앱 전체가 갱신되지 않는다. concurrent 코어는 회복한다. 최소한 "원인이 사라지면 다시 동작"을 base에도 맞춘다(DESIGN §7).
  → 고침: `lithent` 1.26.2 (2026-11-29 발행, [../render-error-recovery/](../render-error-recovery/REQUIREMENTS.md))
- 코어 render 오류 경계(대신 그릴 화면) — 코어 기능이라 크기 예산·두 코어·서버 렌더를 함께 설계해야 한다. 생기면 라우터의 오류 화면이
  render 오류까지 넓힐 수 있다(DC-11). 2026-11-29 base 시제품 측정: +267B, 성능 차이는 컨테이너 잡음 안([DESIGN.md](./DESIGN.md) §7.1)
  → **해결: `lithent` 1.27.0**(main `6e16815`, [../error-boundary/](../error-boundary/REQUIREMENTS.md)) — 코어 hook + `lithent/helper`
  `<ErrorBoundary>`, base는 오히려 4,845B. 라우터가 사용한다(DESIGN §7.4)

1차에 하지 않는 것:

- 스트리밍 SSR, `defer`·`<Await>` — lithent에 Suspense가 없다
- 렌더 오류 경계 — 코어에 없다
- Declarative mode(JSX 안의 `<Routes><Route>`) — data mode로 대신한다
- 디렉토리 중첩 규칙을 공식 생성기로 제공하기 — 문서 예제로 대신한다(§1.3, DC-2)
- hash history, view transitions, prerender·SSG
- 한 페이지에 `RouterProvider` 여럿을 동시에 마운트하기 — 문서당 하나(DESIGN DC-20). 필요해지면 라우터에 묶인 함수를 후속으로 더한다
- Vite 밖의 번들러용 플러그인 — data mode는 번들러와 무관하게 쓸 수 있다
- `lithent` 코어 수정

## 4. 제약·가정

- 템플릿은 GitHub main에서 바로 배포되므로, 템플릿 이전은 라우터를 npm에 발행한 **뒤에** 병합한다(DC-17).
- 새 npm 패키지는 신뢰 발행(trusted publishing) 설정을 따로 해야 한다(test-utils DC-1). 설정은 저장소 관리자가 한다.
- concurrent 감지는 `lithent/test`와 같은 방식(`import * as core from 'lithent'`로 받은 뒤 기능 확인)으로 한다.
  사용자의 alias가 `node_modules` 안 패키지에도 적용된다는 가정은 Phase 1에서 **일부만 맞았다**: 브라우저 쪽(Vite 개발 서버,
  `vite build`)은 닿고, Vite SSR과 Vitest는 기본 설정으로 닿지 않는다. 대응은 DESIGN §8·§10.2.
- 개발 환경: 저장소는 Node 24.22.1을 요구하고 이 컨테이너는 22.23.5다. 저장소 안에서 `npx`가 `EBADDEVENGINES`로 멈추므로,
  pnpm은 `pnpm_config_runtime_on_fail=ignore`로 실행한다(test-utils Phase 4 기록과 같음).
- RR 기준 버전은 8.5.3 문서다. RR 규칙과 다르게 하는 곳은 DESIGN에 이유와 함께 적는다.
- `lithent` ≥ 1.28.0을 peer로 요구한다(`lithent/helper`의 `<ErrorBoundary resetKeys>`, `onRenderError`, #155). concurrent는 `lithent-concurrent` ≥ 0.3.0.

## 5. 이전(migration)

- #171·#172 도입 시 기존 설정과 저장 데이터의 이전은 필요 없다. 여러 로딩 화면 중 하나를 선택하는 규칙은 [DC-48](../router-hydration-hooks/DESIGN.md)에서 설명한다.
- 이미 생성된 express·basic 프로젝트는 스캐폴드 복사본이라 영향이 없다. 새로 만든 프로젝트부터 새 구조를 받는다.
- 페이지 모듈 계약이 바뀐다(템플릿 사용자용 안내를 문서에 넣는다): `preload` → `loader`, `getPreloadData()` → 라우트 컴포넌트
  props `loaderData`(DC-5) 또는 다른 컴포넌트에서 `useRouteLoaderData(id)`(RQ-17), `{ notFound: true }` → `throw data(null, { status: 404 })`, 파일 이름의 `_param` → `routes.ts` 경로
  `:param`(DC-13). 대응표는 DESIGN §13.
