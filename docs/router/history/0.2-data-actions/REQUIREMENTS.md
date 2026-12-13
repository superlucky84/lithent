# REQUIREMENTS — 0.2.0 데이터·액션·멀티 라우터 (#149~#155)

[라우터 문서](../../README.md) · [설계](./DESIGN.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 마일스톤: `@lithent/router` 0.2.0 · `lithent` 1.28.0 (PR [#158](https://github.com/superlucky84/lithent/pull/158), 2026-12-07 발행 완료)
- 공통 요구사항과 제약은 [docs/router/REQUIREMENTS.md](../../REQUIREMENTS.md)에서 확인한다.

## 1. 사용자 요청·결정 (2026-12-06~07)

- 2026-12-06 (후속 이슈 #150·#151·#152·#153):
  - 크기 예산은 tree-shaking 우선으로 `ROUTER_TYPICAL` 증가를 최소화하되, 구현·압축 후 실측 기반으로 `ROUTER_BUDGET`을 상향 확정한다(DC-28, DC-15 방식).
  - `#153`: 별도 export `createRouterHooks(router)` + `<RouterProvider router={widgetRouter} isolated />` opt-in으로 기존 DC-20 안전성을 유지하면서 멀티 메모리 라우터를 지원한다(DC-29, RQ-19).
  - `#150`: 루트 `Layout`의 `<head>`에 넣는 `<Meta />`·`<Links />` 컴포넌트를 추가하고, `meta`는 RR 8.x처럼 `meta`를 export한 가장 깊은 라우트가 승리하며 `links`는 루트→잎 병합·중복 제거한다(DC-30, RQ-20).
  - `#151`: `lithentRouter({ serverLoaders: true })` opt-in으로 클라이언트 번들에서 서버 `loader`와 서버 전용 import를 AST 분할 제거하고, 같은 URL의 `?_data=` 배치 요청을 `createStaticHandler().query(request)`가 직접 처리하며 `clientLoader({ params, request, serverLoader })`·`clientLoader.hydrate`·HMR/HDR을 지원한다(DC-31, RQ-21).
  - `#152`: TanStack Router 후보 3건 모두 구현한다 — `validateSearch`(search params 스키마), `staleTime`·`router.invalidate`(loader 캐시), `router.preloadRoute`·`<Link preload="intent" | "render" | "none" />`(intent preload)(DC-32, RQ-22).

- 2026-12-07 (후속 이슈 #155·#154·#149):
  - `#155`: `lithent/helper` `<ErrorBoundary>`에 `resetKeys` prop을 추가하고 라우터의 내부 `resets` Set을 제거한다(DC-33, RQ-23).
  - `#154`: `@lithent/router/vite`의 `ssr.noExternal`과 Vitest `test.server.deps.inline`에 `'lithent'`를 추가해 `node_modules` 설치본에서도 concurrent alias가 도달하게 한다(DC-34, RQ-24).
  - `#149`: 라우트 `action`·`clientAction`·`<Form>`·`useSubmit`·`useActionData`·SSR POST·`serverLoaders` `action` AST 분할을 tree-shakeable 모듈로 구현한다(DC-35, RQ-25).

## 2. 요구사항 (RQ-19 ~ RQ-25)

| ID | 요구사항 | 검증 |
|---|---|---|
| RQ-19 | 멀티 라우터(#153, DC-29): `createRouterHooks(router)`가 특정 라우터에 묶인 읽기 함수(`useParams`·`useLocation`·`useNavigation`·`useMatches`·`useRouteLoaderData`·`useSearchParams`·`useNavigate`·`useRouteSearch`·`useActionData`·`useSubmit`·`useFetcher`·`useFetchers`·`useBlocker`·`useViewTransitionState`)를 돌려준다. `<RouterProvider router={widgetRouter} isolated />`는 문서 전역 슬롯을 건드리지 않고 기존 `RouterProvider`와 공존하며, `isolated`가 없는 두 번째 `RouterProvider`는 DC-20대로 즉시 오류를 낸다 | 단위 테스트(두 코어), M-10 |
| RQ-20 | `meta`·`links`(#150, DC-30): 라우트 객체·라우트 모듈이 `meta({ data, params, location, matches, error })`와 `links()`를 export할 수 있다. 루트 `Layout`의 `<head>` 안에 둔 `<Meta />`·`<Links />`가 SSR·hydration·클라이언트 이동에서 태그를 그린다. `meta`는 `meta`를 export한 가장 깊은 매치가 승리(RR 8.x)하고, `links`는 루트→잎 병합·중복 제거한다. 개발 HMR에서 `meta`·`links` 수정이 페이지를 유지한다 | 단위 테스트(두 코어 + SSR + Vite HMR), M-10 |
| RQ-21 | 서버 전용 `loader`·`clientLoader`·모듈 분할(#151, DC-31): `lithentRouter({ serverLoaders: true })`를 켠 앱에서 클라이언트 빌드·개발은 라우트 모듈의 `loader`와 그 전용 import를 제거하고, 클라이언트 이동 시 같은 URL의 `?_data=` 배치 요청으로 서버 loader를 실행한다. `createStaticHandler().query(request)`가 `?_data=` 요청을 감지해 `{ loaderData, errors }` 또는 `{ redirect }` JSON `Response`를 반환한다. `clientLoader({ params, request, serverLoader })`와 `clientLoader.hydrate = true`를 지원한다. 0.1.0 기본 동작(`serverLoaders` 미설정)은 그대로 유지되고, 분할 모듈에서도 DC-25 HMR/HDR이 동작한다 | 단위 테스트(두 코어 + SSR + Vite 빌드/HMR), M-11 |
| RQ-22 | TanStack 후보 3건(#152, DC-32): ① `validateSearch` 라우트 스키마 검증(`loader` 인자 `search`, 라우트 props `search`, `useRouteSearch(id)`, 순수 함수·Standard Schema 호환, 런타임 의존 0) ② loader 캐시(`staleTime` 라우터 기본 0·라우트별 override, `router.invalidate(routeId?)`, 같은 URL·HMR·`invalidate`는 캐시 우회) ③ intent preload(`router.preloadRoute(to)`, `<Link preload="intent" \| "render" \| "none" />`, `defaultPreload`·`preloadDelay`, chunk 프리로드 및 `staleTime > 0` 시 loader 워밍) | 단위 테스트(두 코어 + SSR), M-12 |
| RQ-23 | `ErrorBoundary` `resetKeys`(#155, DC-33): `lithent/helper`의 `<ErrorBoundary>`가 `resetKeys?: readonly unknown[]` prop을 받아 `Object.is` 비교로 변경 시 fallback 오류 상태를 자동 초기화한다(코어 0B). 라우터는 `resetKeys: [state.location]`을 전달해 내부 `resets` Set을 제거한다 | `lithent-helper`·`@lithent/router` 두 코어 단위 테스트, `pnpm size` |
| RQ-24 | `lithent/*` concurrent alias 도달(#154, DC-34): `@lithent/router/vite`가 `ssr.noExternal`과 Vitest `test.server.deps.inline`에 `@lithent/router`와 함께 `'lithent'`를 포함해, `node_modules`에 설치된 `lithent/ssr`·`lithent/helper`·`lithent/test`가 Vite dev SSR(`ssrLoadModule`)·`vite build --ssr`·Vitest 모두에서 사용자의 `/^lithent$/` → `lithent-concurrent` alias를 따른다 | `vite.test.ts` 실제 `node_modules` SSR dev·build 회귀 테스트 + 실측 매트릭스 |
| RQ-25 | 라우트 `action`·폼 제출(#149, DC-35): 라우트 객체·모듈의 `action`·`clientAction`·`hasServerAction`, `<Form>`, `useSubmit()`, `useActionData(routeId?)`, `submit(router, ...)`, `RouteProps.actionData`, `useNavigation().state === 'submitting'`(`formMethod`·`formAction`·`formEncType`·`formData`), `?index` 구분·405 오류·`staleTime` 캐시 무효화·loader 재검증, SSR POST(`action` → GET `loader`·`actionData` 직렬화/hydration) 및 `?_data=` POST, `serverLoaders: true`의 `action` AST 제거. 미사용 앱은 `<Form>`·`useSubmit`·`useActionData`·`submit`이 0B로 tree-shake된다 | `actions.test.tsx`·`split-route.test.ts`·`vite.test.ts`(두 코어 + SSR + Vite 빌드), `pnpm size`, M-13 |
