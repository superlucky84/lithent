# IMPLEMENT — 0.3.0 Fetcher·타입 생성·미들웨어·SSG·Scripts (Phase 21~28)

[라우터 문서](../../README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 마일스톤: `@lithent/router` 0.3.0 (2026-12-11 발행 완료, 태그 `@lithent/router@0.3.0`)
- 전체 구현 요약과 최신 Handoff는 [docs/router/IMPLEMENT.md](../../IMPLEMENT.md)에 있다.

| Phase | 내용 | 상태 |
|---|---|---|
| 21 | #160 `useFetcher`·`useFetchers`·`<fetcher.Form>` (비이동 mutation·load) | done |
| 22 | #161 라우트 타입 생성 (`+types`) 및 CLI (`lithent-router typegen`) | done |
| 23 | Test Hardening·Integration Test·문서 동기화 | done |
| 24 | #162 세밀한 내비게이션 제어 (`shouldRevalidate`·`useBlocker`) | done |
| 25 | #163 라우트 `middleware`·`clientMiddleware` & `context` + AST 분할 | done |
| 26 | #163 정적 프리렌더링(SSG), View Transitions, Hash History | done |
| 27 | Test Hardening·크기 예산(DC-40)·Integration Test·문서 동기화 | done |
| 28 | `<Scripts />` 및 CSP `nonce` 전파 (RQ-33, DC-41) | done |

## Phase 21 — #160 `useFetcher`·`useFetchers`·`<fetcher.Form>` (비이동 mutation·load): done

Refs: RQ-26, DC-36, M-14

- 진입 조건: Phase 20 완료, DC-36 확정.
- 작업:
  - [x] `packages/router/src/action.ts`: `extractSubmission`, `makeRequestBody`, `hasAnyAction` 등 공통 제출 헬퍼 export(기존 `submit()` 동작 무변경).
  - [x] `packages/router/src/router.ts`: `parseRawSearch`, `runSearchValidator` export(트리셰이킹 0B).
  - [x] `packages/router/src/fetcher.ts`(신규, 미사용 앱 0B tree-shake): `FetcherStore`(`WeakMap<Router, FetcherStore>` + 최초 1회 `router.dispose` 래핑), `useFetcher<T>({ key? })`·`useFetchers()`·`fetcherFor`·`fetchersFor`, 라이브 getter 반응형 상태(`state`, `data`, `formMethod`, `formAction`, `formEncType`, `formData`), 안정적 `<fetcher.Form>` 컴포넌트, `fetcher.load(href)`(`validateSearch`·`clientLoader`·`hasServerLoader` `?_data=` GET·`?index`·`basename`), `fetcher.submit(target, options)`(GET 비이동 로드 및 비-GET `submitting`→`loading` + `staleTime` 캐시 무효화 + 활성 loader 재검증→`idle`, `clientAction`/`hasServerAction` `?_data=` POST, redirect·404·405·오류 경계, 다중 독립 동시 실행 + `{ key }` 공유 refcount, 언마운트·`dispose()` 중단/정리, SSR 안전).
  - [x] `packages/router/src/hooks.ts` & `packages/router/src/index.ts`: `createRouterHooks(router)`의 `BoundRouterHooks`에 바인딩된 `useFetcher`·`useFetchers` 추가 및 공개 export.
- 기본 테스트:
  - [x] `packages/router/src/tests/fetcher.test.tsx`(두 코어 9/9 × 2 + SSR): 독립 concurrent fetcher, `{ key }` 공유 fetcher(부분 언마운트 지속·전체 언마운트 중단·RQ-17 늦은 마운트 첫 렌더), `fetcher.load` / `fetcher.submit` GET·POST·PUT·PATCH·DELETE, `<fetcher.Form>`(DOM 유지·`submitter` 오버라이드), `submitting`→`loading`→`idle`·`staleTime` 무효화·활성 loader 재검증, redirect·404·405·throw 오류 경계, `serverLoaders: true` `?_data=` GET/POST, `clientLoader`/`clientAction`, `basename`, `isolated` + `createRouterHooks`, `useFetchers()`, unmount·`dispose()` 중단/정리, SSR `renderToString`.
- 종료 조건: `pnpm build:router`, `typecheck`, `pnpm test:router`(두 코어) 통과, `pnpm size` `ROUTER_TYPICAL` 8,480 / 8,500B(`fetcher.ts` 미사용 앱 0B 확인).

Files:
- `packages/router/src/action.ts` (modified)
- `packages/router/src/fetcher.ts` (added)
- `packages/router/src/hooks.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/tests/fetcher.test.tsx` (added)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 22 — #161 라우트 타입 생성 (`+types`) 및 CLI (`lithent-router typegen`): done

Refs: RQ-27, DC-37, M-15

- 진입 조건: Phase 21 완료, DC-37 확정.
- 작업:
  - [x] `packages/router/src/route-types.ts`(신규, pure type-only, JS 번들 0B) 및 `packages/router/src/index.ts` `export type`: `InferRouteData`, `CreateLoaderArgs`, `CreateClientLoaderArgs`, `CreateActionArgs`, `CreateClientActionArgs`, `CreateComponentProps`, `CreateErrorBoundaryProps`, `CreateMetaArgs`, `CreateRouteMatch` 등 공변/반공변 안전(`(...args: never[]) => infer R`) 헬퍼 타입 정의.
  - [x] `packages/router/src/components.tsx`: `RouteErrorBoundaryProps`에 `loaderData?: unknown`, `actionData?: unknown` 추가 및 `drawMatch`에서 `ErrorBoundary`에 `loaderData`·`actionData` 전달(`ROUTER_TYPICAL` 8,490 / 8,500B 예산 내 확인).
  - [x] `packages/router/src/typegen.ts`(신규, Node/Vite 도구 전용, 브라우저 런타임 0B): 경로 세그먼트 파서(`:param`, `:param?`, `*`, 부모 체인 상속, 다중 라우트 공유 파일 유니온), `.lithent-router/types/<rel-dir>/+types/<file>.d.ts` 생성(`Route.LoaderArgs`, `Route.ClientLoaderArgs`, `Route.ActionArgs`, `Route.ClientActionArgs`, `Route.ComponentProps`, `Route.ErrorBoundaryProps`, `Route.MetaArgs`, 부모 `matches` 튜플, `.mdx`/`.md` 안전 처리), 변경분만 쓰기 및 오래된 `.d.ts`·빈 디렉토리 자동 정리, `runTypegen`·`runTypegenCli`.
  - [x] `packages/router/src/vite.ts`: `LithentRouterOptions.typegen?: boolean | { outDir?: string }`(기본 `true`) 추가, `loadRoutes()`에서 dev 시작·`routes.ts` 수정·라우트 추가/삭제/이름변경·build 시 자동 타입 생성, `configureServer` watcher의 `outDir` 무시 보호, `generateRouteTypes`·`runTypegen`·`runTypegenCli` 재export.
  - [x] `packages/router/bin/lithent-router.mjs` + `packages/router/package.json` + `.gitignore`: `lithent-router typegen` CLI bin(`--root`, `--app-dir`, `--out-dir`, `--help`) 및 `"bin"`/`"files"` 등록, `.lithent-router` ignore 추가.
- 기본 테스트:
  - [x] `packages/router/src/tests/typegen.test.ts`(4/4 통과): 생성 단위 테스트 + 실제 `tsc --noEmit --strict` 양성/음성 검증(중첩·동적/`:opt?`/`*` params 상속, `loader`/`clientLoader`(`hydrate` 유무), `action`/`clientAction`, `validateSearch`(함수·Standard Schema), `ErrorBoundary`, `meta`, 부모 `matches`, 다중 라우트 공유 파일, `.mdx`, 잘못된 param/optional/loaderData 접근 시 `tsc` 실패 확인), Vite dev/build/add/unlink 연동 및 stale `.d.ts` 삭제, `lithent-router typegen` CLI 실행.
- 종료 조건: `pnpm build:router`, `typecheck`, `pnpm test:router`(두 코어) 통과, `pnpm size` 8,490 / 8,500B(브라우저 런타임 0B, 코어 0B).

Files:
- `.gitignore` (modified)
- `packages/router/bin/lithent-router.mjs` (added)
- `packages/router/package.json` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/route-types.ts` (added)
- `packages/router/src/typegen.ts` (added)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/typegen.test.ts` (added)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 23 — Test Hardening·Integration Test·문서 동기화: done

Refs: RQ-26, RQ-27, DC-36, DC-37, M-14, M-15

- 진입 조건: Phase 21~22 완료.
- 작업:
  - [x] **Test Hardening**: `packages/router/scripts/check-mutations.mjs`에 `#160`·`#161` 핵심 규칙 변이 4건 추가(`fetcher-cache-clear`, `fetcher-unmount-abort`, `typegen-prune-stale`, `typegen-optional-param`). 변이 검사 중 `fetcher-cache-clear`가 MISSED로 잡은 오프스크린 `staleTime` 캐시 무효화 공백을 `fetcher.test.tsx`에 보강해 두 코어 전체 **25/25 DETECTED** 통과. `ErrorBoundary` `loaderData`·`actionData` 런타임 전달 테스트도 추가.
  - [x] **크기 & Tree-shaking 검증**: `pnpm size`에서 `ROUTER_TYPICAL` **8,490 / 8,500B** Brotli(`raw 22,399 / gzip 9,267`, 10B 여유), `lithent` base(4,859B)·`lithent-concurrent`(6,997B) 코어 0B 무변경(`git diff --stat src/ lithentConcurrent/src/` 비어 있음), `useFetcher`/`useFetchers`/`+types` 미사용 앱 **0B**(`esbuild` 번들 검증) 확인.
  - [x] **Integration Test**: `pnpm build:router`, `typecheck`, `eslint`, `pnpm test:router`(두 코어 20파일 228건 × 2), `check:mutations`(두 코어 25/25), `pnpm test:core`, `lithent-concurrent`(80/81 파일 기본 통과 + 단일 `core-renderMatrix.test.ts` VM 5.5s 소요로 `--testTimeout=15000` 31/31 통과) + `lithent-concurrent-helper`(8/8), `pnpm verify:release`(9개 패키지 pack, ESM/CJS/Node16/NodeNext `skipLibCheck: false`, `bin/lithent-router.mjs` 검증 포함) 통과.
  - [x] **코드 리뷰 반영 (`doc-driven-reviewer-v1` 1차)**: Critical 2건(`pruneStaleDts`가 `+types` 내부 생성 헤더 파일만 삭제하고 `node_modules`/`.git` 건너뛰도록 보호, fetcher 재검증이 진행 중 사용자 내비게이션을 중단하지 않고 `waitForIdle` 후 목적지를 재검증) + Warning 5건(리다이렉트 중 fetcher `'loading'` 유지, CLI `--flag=value`·값 누락 검증, `extractParamsFromPath` `match.ts` 정규식 일치, `vite.ts` `inTypegenDir` `+types/*.d.ts` 한정, 테스트 기록 정정) + 언마운트 후 고아 엔트리 방지 가드 및 회귀 테스트 보강 완료.
  - [x] **문서 동기화**: `packages/router/README.md`(`useFetcher`/`useFetchers`/`<fetcher.Form>`, `+types` `tsconfig.json` `rootDirs`·`lithent-router typegen` CLI 가이드), `docs/router/{REQUIREMENTS,DESIGN,IMPLEMENT,MANUAL_TEST_CHECKLIST}.md` 최신화 완료.
- 종료 조건: 모든 자동 테스트·변이·크기·릴리스 소비자 검증 통과, 문서 4종 정렬 및 Handoff 갱신.

Files:
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/src/fetcher.ts` (modified)
- `packages/router/src/typegen.ts` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/fetcher.test.tsx` (modified)
- `packages/router/src/tests/typegen.test.ts` (modified)
- `packages/router/README.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 24 — #162 세밀한 내비게이션 제어 (`shouldRevalidate`·`useBlocker`): done

Refs: RQ-28, DC-38, M-16

- 진입 조건: Phase 23 완료 (`main` `6222b66` 병합), DC-38 확정.
- 작업:
  - [x] **`shouldRevalidate`**: `ShouldRevalidateFunctionArgs`·`ShouldRevalidateFunction` 타입 정의, `RouteObject`·`RouteModule`에 `shouldRevalidate` 추가, `action.ts`·`fetcher.ts`가 재검증 메타데이터(`actionResult`, `actionStatus`, `formMethod`, `formAction`, `formEncType`, `formData`)를 `startNavigation`으로 전달, `startNavigation`에서 `!hydrating && !explicitInvalidate && route.id in previous.loaderData`인 라우트에 `shouldRevalidate` 적용(`false` → `KEEP`, `true` 강제 opt-in 시 `staleTime` 캐시 우회, throw 시 `ErrorBoundary`), `router.invalidate()`는 `explicitInvalidate: true`로 항상 재실행. `vite.ts` HMR `ROUTE_EXPORTS`/`HMR_CODE`에 `'shouldRevalidate'` 반영, `route-types.ts`·`typegen.ts`에 `Route.ShouldRevalidateFunctionArgs` 추가.
  - [x] **`useBlocker`**: `router.ts` `routerInternals`에 최소 1필드 가드 훅 `g` 추가, `history.ts` `createMemoryHistory`에 지연 `memoryHistoryIndex` WeakMap 추가(미사용 0B). 신규 `packages/router/src/blocker.ts`(지연 `WeakMap` + 최초 1회 `router.dispose` 래핑, 미사용 앱 0B)에 `useBlocker(shouldBlock)`·`blockerFor(router, shouldBlock)`(RQ-17 라이브 getter `{ state, location, proceed(), reset() }`, `navigate`/`<Link>`/`<Form>` 및 브라우저 `POP` 차단·`history.go(delta)` 복원·`ignoreNextPop` 재귀 방지·`proceed()`/`reset()`·다중 blocker·언마운트/`dispose()` 정리·SSR no-op) 구현. `hooks.ts` `createRouterHooks(router)` 및 `index.ts` export.
- 기본 테스트:
  - [x] `packages/router/src/tests/navigation-controls.test.tsx`(두 코어 6/6 × 2 + SSR, `typecheck` 통과): `shouldRevalidate` 일반 이동/쿼리/action/fetcher opt-out & opt-in·`staleTime` 우회·`router.invalidate()` 강제 재실행·throw 오류 경계, `useBlocker` boolean/함수·`<Link>`/`navigate`/`<Form>`/`POP` 뒤로·앞으로 차단·`reset()` 히스토리 복원·`proceed()`·다중 blocker·언마운트/`dispose()` 정리·`createRouterHooks`·`basename`·SSR.
- 종료 조건: `typecheck` 및 `navigation-controls.test.tsx`(두 코어) 통과.

Files:
- `packages/router/src/action.ts` (modified)
- `packages/router/src/blocker.ts` (added)
- `packages/router/src/fetcher.ts` (modified)
- `packages/router/src/history.ts` (modified)
- `packages/router/src/hooks.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/route-types.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/typegen.ts` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/navigation-controls.test.tsx` (added)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 25 — #163 라우트 `middleware`·`clientMiddleware` & `context` + AST 분할: done

Refs: RQ-29, DC-39, M-17

- 진입 조건: Phase 24 완료, DC-39 확정.
- 작업:
  - [x] **Typed Context (`src/route-context.ts`)**: `createContext<T>(defaultValue?)`·`RouterContext<T>`·`RouterContextProvider`(`get`/`set`, 기본값 없는 미설정 키 조회 시 throw) 구현 및 `index.ts` export.
  - [x] **타입 & `+types`**: `MiddlewareFunction`·`ClientMiddlewareFunction`, `RouteObject`/`RouteModule`의 `middleware`·`clientMiddleware`, `LoaderFunctionArgs`·`ClientLoaderFunctionArgs`·`ActionFunctionArgs`·`ClientActionFunctionArgs`에 `context: RouterContextProvider` 추가, `route-types.ts`·`typegen.ts`에 `Route.MiddlewareArgs`·`Route.ClientMiddlewareArgs` 및 `context` 반영.
  - [x] **서버 `middleware` (`src/server.tsx`)**: `StaticHandlerContext.headers: Headers` 추가, `createStaticHandler().query(request)`에서 요청별 `RouterContextProvider`를 생성해 lazy 로드 후 매치된 라우트의 `middleware` 배열을 부모→자식 양파 파이프라인으로 실행(`action`·`loader`에 `context` 전달, `next()` 반환 `Response` 헤더/`Set-Cookie` 전파, `redirect()`/`Response`/throw 단락 및 오류 경계 배정, `?_data=` GET/POST 포함).
  - [x] **브라우저 `clientMiddleware` (`src/router.ts`, `src/action.ts`, `src/fetcher.ts`)**: 이동·`<Form>`/`submit`·`fetcher` 시 매치된 라우트의 `clientMiddleware`를 부모→자식 순으로 실행해 `context`를 `loader`·`clientLoader`·`action`·`clientAction`에 전달(`next()` 미호출 정상 반환 시 자동 진행, redirect/throw 시 단락·오류 경계, 초기 로드 `needsLoad` 반영).
  - [x] **AST 분할 & HMR (`src/split-route.ts`, `src/vite.ts`)**: `serverLoaders: true`에서 `middleware` export 및 전용 서버 import·헬퍼 AST 제거(`hasMiddleware`), `ROUTE_EXPORTS`·`HMR_CODE`에 `'middleware'`·`'clientMiddleware'` 추가.
- 기본 테스트:
  - [x] `packages/router/src/tests/middleware.test.tsx`(두 코어 4/4 × 2 + SSR) & `split-route.test.ts`(두 코어 9/9 × 2): `createContext`/`RouterContextProvider`, 서버 `middleware` 부모→자식 양파 순서·`context` 공유·`Set-Cookie`/헤더 전파·`?_data=`·SSR POST·redirect/Response/오류 경계 단락, 브라우저 `clientMiddleware` 초기 redirect·이동·`<Form>` action·`fetcher.load`·오류 경계, AST `middleware` 제거 및 `clientMiddleware` 보존.
- 종료 조건: `typecheck`, `middleware.test.tsx`·`split-route.test.ts`(두 코어) 통과.

Files:
- `packages/router/src/action.ts` (modified)
- `packages/router/src/fetcher.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/route-context.ts` (added)
- `packages/router/src/route-types.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/split-route.ts` (modified)
- `packages/router/src/typegen.ts` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/middleware.test.tsx` (added)
- `packages/router/src/tests/split-route.test.ts` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 26 — #163 정적 프리렌더링(SSG), View Transitions, Hash History: done

Refs: RQ-30, RQ-31, RQ-32, DC-39, M-18

- 진입 조건: Phase 25 완료, DC-39 확정.
- 작업:
  - [x] **Hash History (`src/history.ts`, `src/hash-router.ts`, `src/index.ts`)**: `createHashHistory(win?)`(`#/path` 읽기/쓰기, `file://` null origin 안전 처리, `popstate`·`hashchange` 중복 제거)와 `createHashRouter(routes, options)`(`createHref` `#` 접두사) 구현 및 export(미사용 앱 0B 확인).
  - [x] **View Transitions (`src/view-transition.ts`, `src/router.ts`, `src/components.tsx`, `src/form.ts`, `src/action.ts`, `src/hooks.ts`, `src/index.ts`)**: `NavigateOptions`·`LinkProps`·`NavLinkProps`·`FormProps`·`SubmitOptions`에 `viewTransition?: boolean` 추가, `document.startViewTransition` 지원 환경에서 최종 커밋을 `startViewTransition` 콜백 안에서 수행 + `nextTick()` 대기(미지원 환경 무오류 저하), `useViewTransitionState(to)` 및 `createRouterHooks(router).useViewTransitionState`(RQ-17 `{ readonly value: boolean }`, 미사용 0B 확인) 구현.
  - [x] **정적 프리렌더링 SSG (`src/prerender.ts`, `src/vite.ts`)**: `collectStaticPaths`·`prerenderRoutes`·`PrerenderConfig`·`PrerenderOptions`·`PrerenderRenderArgs`·`PrerenderResult`·`PrerenderRuntime` 구현 및 `@lithent/router/vite` 재export. `LithentRouterOptions.prerender`로 Vite 운영 빌드(`closeBundle`)에서 단일 Vite SSR 모듈 그래프(`@lithent/router/server`, `lithent`, `lithent/ssr`, `virtual:lithent-router/routes`)를 통해 정적/동적 경로를 렌더해 `<outDir>/<path>/index.html` 및 `<outDir>/<path>/index.data.json` 생성(브라우저 번들 0B 확인).
- 기본 테스트:
  - [x] `packages/router/src/tests/advanced-features.test.tsx`(두 코어 4/4 × 2 + SSR): `createHashHistory`·`createHashRouter`(`#/` href·`navigate`·`hashchange`/`popstate` 중복 제거·`basename`·`file://` null origin), `viewTransition`(`<Link>`/`<NavLink>`/`<Form>`/`navigate`/`submit`, 모킹된 `document.startViewTransition` 및 미지원 환경 저하, `useViewTransitionState`, `createRouterHooks`, SSR).
  - [x] `packages/router/src/tests/prerender.test.ts`(두 코어 3/3 × 2, Node): `collectStaticPaths`, `prerenderRoutes`(루트 `Layout` 풀 문서 + 커스텀 `render` + `emitData: false`), Vite 운영 빌드 `prerender: true` 자동 정적 경로·비동기 함수 동적 경로 + `index.html` 템플릿 주입 + `index.data.json`.
- 종료 조건: `typecheck`, `advanced-features.test.tsx`·`prerender.test.ts`(두 코어) 통과, `createHashRouter`·`useViewTransitionState`·`prerender` 미사용 앱 0B 확인.

Files:
- `packages/router/src/action.ts` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/form.ts` (modified)
- `packages/router/src/hash-router.ts` (added)
- `packages/router/src/history.ts` (modified)
- `packages/router/src/hooks.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/prerender.ts` (added)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/view-transition.ts` (added)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/advanced-features.test.tsx` (added)
- `packages/router/src/tests/prerender.test.ts` (added)
- `packages/router/src/tests/vite.test.ts` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 27 — Test Hardening·크기 예산(DC-40)·Integration Test·문서 동기화: done

Refs: RQ-28, RQ-29, RQ-30, RQ-31, RQ-32, DC-38, DC-39, DC-40, M-16, M-17, M-18

- 진입 조건: Phase 24~26 완료.
- 작업:
  - [x] **Test Hardening**: `packages/router/scripts/check-mutations.mjs`에 `#162`·`#163` 핵심 규칙 변이 9건 추가(`should-revalidate-skip`, `blocker-pop-restore`, `blocker-unmount-cleanup`, `middleware-strip`, `client-middleware-chain`, `server-middleware-headers`, `hash-router-prefix`, `view-transition-call`, `prerender-skip-dynamic`), 기존 이동된 패턴 정합화 포함 두 코어 전체 **34/34 DETECTED** 통과.
  - [x] **크기 측정·압축 및 DC-40 `ROUTER_BUDGET` 확정**: `RouterContextProvider`에 `declare` 필드를 적용해 es2020 `defineProperty` 헬퍼(−258B)를 제거한 뒤 `pnpm size`에서 `ROUTER_TYPICAL` **9,158 / 9,500B** Brotli(`raw 24,458 / gzip 9,987`, 여유 342B) 실측, `scripts/size-report.js` `ROUTER_BUDGET`을 `9500`으로 확정(DC-40). `esbuild` 번들 검증으로 `useBlocker`·`createContext`·`useViewTransitionState`·`createHashHistory`·`createHashRouter`·`memoryHistoryIndex`·`prerender` 미사용 앱 **0B** 확인, 코어(`src/`·`lithentConcurrent/src/`) **0B 무변경**(base 4,859B, concurrent 6,997B) 확인.
  - [x] **Integration Test**: `prettier`, `eslint`, `pnpm build:router`, `typecheck`, `pnpm size`, `pnpm test:router`(두 코어 24파일 246건 × 2), `check-mutations.mjs`(두 코어 34/34 DETECTED), `pnpm verify:release`(9개 패키지 pack, ESM/CJS 6개 진입점 패리티, Node16/NodeNext `skipLibCheck: false`, README 컴파일 검증 ALL PASS) 통과.
  - [x] **문서 동기화**: `packages/router/README.md`, `docs/router/{REQUIREMENTS,DESIGN,IMPLEMENT,MANUAL_TEST_CHECKLIST}.md` 최신화 및 Handoff 갱신 완료.
- 종료 조건: 모든 자동 테스트·변이·크기·릴리스 소비자 검증 통과, 문서 4종 정렬.

Files:
- `packages/router/src/route-context.ts` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `scripts/size-report.js` (modified)
- `packages/router/README.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 28 — `<Scripts />` 및 CSP `nonce` 전파: done

Refs: RQ-33, DC-41, M-19

- 진입 조건: Phase 27 완료, DC-41 확정.
- 작업:
  - [x] **opt-in `<Scripts />` (`src/scripts.ts`, `src/context.ts`, `src/index.ts`)**: `scriptPayloads` (`/*#__PURE__*/ WeakMap`)와 `<Scripts nonce? entry? globalName? crossOrigin? />` 구현 및 export. 서버 렌더 시 `window.__lithentRouterState` 직렬화(커스텀 `globalName` 안전 이스케이프), 매치된 라우트의 `<link rel="modulepreload">`, 엔트리 `<script type="module">` 출력; 브라우저에서는 `null` 반환으로 Lithent `hydration()` 무경고 보존.
  - [x] **`StaticRouterProvider` 확장 & `<ScrollRestoration />` 연동 (`src/server.tsx`, `src/scroll.ts`)**: `StaticRouterProviderProps`에 선택적 `entry`, `manifest`, `assetsBase`, `nonce` 추가(지연 `hydration: () => serializeHydrationData(context)` 직렬화), 기본 `nonce`를 `<Scripts />`와 `<ScrollRestoration />`로 전파(개별 prop 우선).
  - [x] **SSG 연동 (`src/prerender.ts`)**: 루트 `Layout`이 `<Scripts />`를 렌더해 hydration 스크립트가 이미 포함된 경우 `prerenderRoutes()`가 중복 `<script>` 주입을 건너뛰도록 처리.
  - [x] **테스트·변이·문서 (`scripts.test.tsx`, `prerender.test.ts`, `check-mutations.mjs`, `README.md`, `docs/router/*`)**: 두 코어 25파일 254건 × 2 통과, 변이 2건 추가(`scripts-hydration-output`, `scripts-csp-nonce`, 총 36/36 × 두 코어), `pnpm size` **9,210 / 9,500B** Brotli(여유 290B, `<Scripts />` 미사용 앱 0B, 코어 0B 무변경), `verify:release` ALL PASS.
- 종료 조건: 두 코어 테스트·변이·크기·`verify:release`·`docatlas check` 통과.

Files:
- `packages/router/src/context.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/prerender.ts` (modified)
- `packages/router/src/scripts.ts` (added)
- `packages/router/src/scroll.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/tests/prerender.test.ts` (modified)
- `packages/router/src/tests/scripts.test.tsx` (added)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/README.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
