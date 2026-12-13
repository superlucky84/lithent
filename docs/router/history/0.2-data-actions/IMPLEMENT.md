# IMPLEMENT — 0.2.0 데이터·액션·멀티 라우터 (Phase 13~20)

[라우터 문서](../../README.md) · [요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 마일스톤: `@lithent/router` 0.2.0 · `lithent` 1.28.0 (2026-12-07 발행 완료, 태그 `@lithent/router@0.2.0`)
- 전체 구현 요약과 최신 Handoff는 [docs/router/IMPLEMENT.md](../../IMPLEMENT.md)에 있다.

| Phase | 내용 | 상태 |
|---|---|---|
| 13 | #153 라우터 바인딩 읽기 함수(`createRouterHooks`) & `isolated` `RouterProvider` | done |
| 14 | #150 라우트 모듈 `meta`·`links` 및 `<Meta />`·`<Links />` | done |
| 15 | #151 서버 전용 `loader`·`clientLoader`·`?_data=` 배치 요청·Vite AST 라우트 분할 | done |
| 16 | #152 TanStack 후보 (`validateSearch`, `staleTime`/`invalidate`, `preloadRoute`/`<Link preload />`) | done |
| 17 | Test Hardening·크기 예산(DC-28)·Integration Test·문서 동기화 | done |
| 18 | #155 `lithent/helper` `<ErrorBoundary resetKeys>` 및 라우터 `resets` 제거 | done |
| 19 | #154 `lithent/ssr`·`lithent/helper`·`lithent/test` concurrent alias 실측 및 수정 | done |
| 20 | #149 라우트 `action`·`<Form>`·`useSubmit`·`useActionData`·SSR POST·AST 분할 | done |

## Phase 13 — #153 라우터 바인딩 읽기 함수 & `isolated` `RouterProvider`: done

Refs: RQ-19, DC-29, M-10

- 진입 조건: Phase 12 완료, DC-29 확정.
- 작업:
  - [x] `RouterProvider`에 `isolated?: boolean` prop 추가 — `isolated`이면 `getMountedRouter()` 체크와 `setMountedRouter()` 등록/해제를 건너뛰고, 기본값은 기존 DC-20 동작 유지.
  - [x] `hooks.ts`에 `createRouterHooks(router)` 추가(`useParams`·`useLocation`·`useNavigation`·`useMatches`·`useRouteLoaderData`·`useRouteSearch`·`useSearchParams`·`useNavigate`). `index.ts`에서 export.
  - [x] `useRouterValueFor`가 `router`를 인자로 받게 리팩터링해 기존 unbound hook과 `createRouterHooks(router)`가 구현을 공유(중복 제거). `Link`·`NavLink`의 `useLink`가 `isolated` 단독/공존 환경의 늦은 마운트에서도 자기 라우터에 정확히 구독.
- 기본 테스트:
  - [x] 두 코어 단위 테스트(`src/tests/bound-hooks.test.tsx` 5개 통과): 메인 `RouterProvider` + `isolated` 메모리 `RouterProvider` 동시 마운트 및 독립 이동, 비-`isolated` 두 번째 마운트 오류, 늦은 마운트·`RouterProvider` 바깥 바인딩 훅 8종 동작·구독 해제, `isolated` 단독/공존 내부 늦은 `<Link>`·`<NavLink>` 구독 격리, `isolated` unmount 시 메인 유지.
- 종료 조건: `pnpm test:router` 두 코어 통과, `typecheck` 통과.

Files:
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/hooks.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/tests/bound-hooks.test.tsx` (added)

## Phase 14 — #150 라우트 모듈 `meta`·`links` 및 `<Meta />`·`<Links />`: done

Refs: RQ-20, DC-30, M-10

- 진입 조건: Phase 13 완료, DC-30 확정.
- 작업:
  - [x] `router.ts`의 `RouteObject`·`RouteModule`에 `meta?: MetaFunction`, `links?: LinksFunction` 타입 추가 (`loadLazy`가 자동 복사).
  - [x] `src/head.ts` 작성: `MetaDescriptor`, `MetaArgs`, `MetaFunction`, `LinkDescriptor`, `LinksFunction` 타입과 `<Meta />`, `<Links />` 컴포넌트 구현 (`/*#__PURE__*/`, `ROUTER_TYPICAL` +0B). `!state.initialized` 로딩 라우트 건너뛰기, 비직렬화 JSON-LD 가드, `<Links />` 활성 오류 경계 중단 포함. `index.ts`에서 export.
  - [x] `src/vite.ts`의 `ROUTE_EXPORTS`에 `'meta'`, `'links'` 추가 및 `HMR_CODE`에서 `route.meta`·`route.links` 갱신·재렌더 연결.
- 기본 테스트:
  - [x] 두 코어 + SSR + HMR 단위 테스트(`src/tests/head.test.tsx` 5개 + `src/tests/vite.test.ts` HMR 테스트 통과): `<Meta />` 가장 깊은 라우트 승리·부모 fallback·`!state.initialized` 로딩 건너뛰기·`matches` 접근·`data`/`params`/`location`/`error`·`charSet`/`httpEquiv`/`script:ld+json` 이스케이프/`tagName`, `<Links />` 루트→잎 병합·중복 제거·활성 오류 경계 중단, SSR `renderToString` + `document.documentElement` hydration + 클라이언트 이동 `<head>` 갱신, HMR `meta`/`links` 재검증.
- 종료 조건: `pnpm test:router` 두 코어 통과, `typecheck` 통과.

Files:
- `packages/router/src/head.ts` (added)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/head.test.tsx` (added)
- `packages/router/src/tests/vite.test.ts` (modified)

## Phase 15 — #151 서버 전용 `loader`·`clientLoader`·데이터 요청·Vite 라우트 모듈 분할: done

Refs: RQ-21, DC-31, M-11

- 진입 조건: Phase 14 완료, DC-31 확정.
- 작업:
  - [x] `router.ts`: `ClientLoaderFunctionArgs`, `ClientLoaderFunction` (`{ hydrate?: boolean }`), `RouteObject.clientLoader`, `RouteObject.hasServerLoader`, `RouterOptions.fetch`, 마이크로태스크 기반 `?_data=` 단일 배치 요청(`createServerBatch`, 404 등 루트 키 오류 전파 포함), `clientLoader.hydrate = true` 및 `ready()` 경합 가드 구현.
  - [x] `server.tsx`: `createStaticHandler().query(request)`에서 `?_data=` 감지 → `_data`를 제거한 클린 URL `Request`로 매칭 후 요청된 라우트 id의 `loader`만 병렬 실행 → `{ __lithentData: true, redirect }` (`Set-Cookie` 등 커스텀 헤더 보존) 또는 `{ __lithentData: true, loaderData, errors }` JSON `Response` 반환(`serializeErrors` 공유).
  - [x] `src/split-route.ts` + `src/vite.ts`: `LithentRouterOptions.serverLoaders?: boolean`(기본 `false`) 추가. 클라이언트 `transform`에서 Rollup/Vite `this.parse` AST로 렉시컬 스코프 추적 + taint/mark-and-sweep 도달성 분석을 통해 `loader` export·전용 import·상호 재귀 헬퍼까지 제거(구조분해 형제 보존·줄 번호 유지·외부 의존성 0)하고 `export const hasServerLoader = true;` 주입. DC-25 HMR/HDR(`__lithentServerLoaderHash`, `handleHotUpdate` → `lithent-router:revalidate`) 유지.
- 기본 테스트:
  - [x] 두 코어 + SSR + Vite 빌드 + HMR 테스트(`src/tests/server-loaders.test.tsx` 8개 + `src/tests/split-route.test.ts` 7개 + `src/tests/vite.test.ts` HDR 테스트 통과): `serverLoaders: true` 클라이언트 빌드에서 `node:fs`·서버 전용 코드 완전 제거 확인 및 SSR 빌드 보존 확인, `?_data=` 배치 요청·404 오류 전파·`undefined` 부모/실패 자식 오류 격리·redirect(`basename` 이중 부착 없음 + `Set-Cookie` 보존)·ErrorResponse/Error 복원, `clientLoader`·`serverLoader()`·`clientLoader.hydrate = true`(일반 `clientLoader` 부모 유지)·`ready()` 진행 중 비동기 이동 경합 가드.
- 종료 조건: `pnpm test:router` 두 코어 통과, `typecheck` 통과.

Files:
- `packages/router/src/split-route.ts` (added)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/tests/server-loaders.test.tsx` (added)
- `packages/router/src/tests/vite.test.ts` (modified)

## Phase 16 — #152 TanStack 후보 (Search 스키마·Loader 캐시·Intent preload): done

Refs: RQ-22, DC-32, M-12

- 진입 조건: Phase 15 완료, DC-32 확정.
- 작업:
  - [x] **Search params 스키마**: `StandardSchema`·`StandardSchemaResult`·`SearchValidator`·`SearchData` 타입(동기·비동기 Standard Schema v1 지원), `Object.create(null)` 기반 `parseRawSearch`·`runSearchValidator`, `RouteObject`/`RouteModule`의 `validateSearch` 및 공변 `LoaderFunction<S>`, `RouterState.searchData`, `StaticHandlerContext.searchData`, `loader`/`clientLoader`/`RouteProps`의 `search`, `useRouteSearch(id)`(`createRouterHooks` 포함), `vite.ts` HMR 연결.
  - [x] **Loader 캐시**: `RouterOptions.staleTime`(기본 0), `RouteObject.staleTime` override, 최대 100엔트리 진짜 LRU 캐시 Map + SSR `hydrationData` 시드, `router.invalidate(routeId?, { revalidate? })`(특정 `routeId`만 재검증, render `ErrorBoundary` 리셋, 진행 중 preload 중단, HMR 오프스크린 캐시 무효화).
  - [x] **Intent preload**: `RouterOptions.defaultPreload`·`preloadDelay`(기본 50ms), `router.preloadRoute(to)`(중복 dedupe·`invalidate`/`dispose` 시 중단·lazy chunk + 캐시 워밍), `<Link preload?>`·`<NavLink preload?>`(`'intent'`/`'render'`/`'none'`, 기존 이벤트 핸들러 체이닝·`preload` DOM 속성 제거).
- 기본 테스트:
  - [x] 두 코어 + SSR 단위 테스트(`src/tests/tanstack-features.test.tsx` 9개 통과): `validateSearch`(순수 함수·동기/비동기 Standard Schema v1·프로토타입 키 방어·오류 경계·SSR·props·`useRouteSearch`), `staleTime`·스코프 `invalidate(routeId)`·오류/redirect 미캐시·hydration 시드·`preloadRoute` 취소 가드, `<Link preload="intent"|"render"|"none">`.
- 종료 조건: `pnpm test:router` 두 코어 통과, `typecheck` 통과.

Files:
- `packages/router/src/router.ts` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/hooks.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/tests/tanstack-features.test.tsx` (added)
- `packages/router/src/tests/vite.test.ts` (modified)

## Phase 17 — Test Hardening·크기 예산(DC-28)·Integration Test·문서 동기화: done

Refs: RQ-19, RQ-20, RQ-21, RQ-22, DC-28, DC-29, DC-30, DC-31, DC-32, M-10, M-11, M-12

- 진입 조건: Phase 13~16 완료.
- 작업:
  - [x] **Test Hardening**: AST 분할 경계 사례 테스트(`src/tests/split-route.test.ts` 7개: `export async function loader`, `export { a as loader, b }`, `export { loader } from ...`, `loader` 없는 모듈, 렉시컬 스코프 섀도잉, 구조분해 형제 보존·re-export/`import.meta`, 상호 재귀 헬퍼·해시·줄 번호 보존), `packages/router/scripts/check-mutations.mjs`에 DC-29~DC-32 변이 5건 추가(총 18건, 두 코어 18/18 DETECTED).
  - [x] **크기 측정·압축 및 DC-28 `ROUTER_BUDGET` 확정**: `ROUTER_TYPICAL` **8,368B Brotli**(`raw 21,885 / gzip 9,115`), `<Meta />`·`<Links />`·`createRouterHooks`·`useRouteSearch` 미사용 시 0B 확인. `scripts/size-report.js`의 `ROUTER_BUDGET`을 **8,500B**(여유 132B)로 확정. 코어 크기 무변경(base 4,859B, concurrent 6,997B).
  - [x] **Integration Test**: `pnpm build:router`, `typecheck`, `pnpm test:router`(두 코어 17파일 199개), `pnpm size`, `check:mutations`(두 코어 18/18), `pnpm test:dual`, `pnpm verify:release` 통과.
  - [x] **문서 동기화**: `packages/router/README.md`, `docs/router/REQUIREMENTS.md`, `docs/router/DESIGN.md`, `docs/router/MANUAL_TEST_CHECKLIST.md`, `docs/router/IMPLEMENT.md` 갱신 및 Prettier 포맷 완료.
- 종료 조건: 모든 자동 테스트(두 코어 + SSR + Vite + mutation + size + release verify) 통과, 문서·코드 100% 일치.

Files:
- `packages/router/src/tests/split-route.test.ts` (added)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `scripts/size-report.js` (modified)
- `packages/router/README.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 18 — #155 `lithent/helper` `<ErrorBoundary resetKeys>` 및 라우터 `resets` 제거: done

Refs: RQ-23, DC-33, M-13

- 진입 조건: Batch 1(Phase 13~17) `main` 병합(`632837f`), DC-33 확정.
- 작업:
  - [x] `helper/src/component/errorBoundary.tsx`: `ErrorBoundaryProps`에 `resetKeys?: readonly unknown[]` 추가, `Object.is` 배열 비교(`sameResetKeys`)와 스냅샷으로 첫 렌더 이후 키 변경 시 `phase === 'fallback'`일 때만 오류 상태를 자동 초기화(`phase === 'catching'`은 보존). 코어(`src/`, `lithentConcurrent/src/`) 무변경 0B.
  - [x] `helper/src/tests/errorBoundary.test.tsx`: 테스트 29·30 추가(`resetKeys` 복구 시 실패 자식 재실행 없음, `Object.is(NaN, NaN)` 동등성, 배열 길이 변화, 교체된 자식의 새 오류 재포착).
  - [x] `packages/router/src/{context.ts,components.tsx,server.tsx}`: `<ErrorBoundary>`에 `resetKeys: [state.location]`을 전달하고 `RouteContext.resets`·`RouterProvider` `resets` Set·`moved` 정리 로직 제거 (`ROUTER_TYPICAL` 8,368B → 8,350B, −18B).
  - [x] `packages/router/scripts/check-mutations.mjs`: `error-reset` 변이를 `resetKeys: [state.location]` 대상으로 갱신.
- 기본 테스트:
  - [x] `pnpm build:helper`, `lithent-helper` 두 코어 테스트(17파일 81개 × 2), `pnpm build:router`, `pnpm test:router`(두 코어), `pnpm size`(코어 무변경 base 4,859B / concurrent 6,997B, 라우터 8,350B).

Files:
- `helper/src/component/errorBoundary.tsx` (modified)
- `helper/src/tests/errorBoundary.test.tsx` (modified)
- `packages/router/src/context.ts` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)

## Phase 19 — #154 `lithent/ssr`·`lithent/helper`·`lithent/test` concurrent alias 실측 및 수정: done

Refs: RQ-24, DC-34, M-13

- 진입 조건: Phase 18 완료, DC-34 확정.
- 작업:
  - [x] 실제 `node_modules` 복사본(symlink 없음)으로 `/^lithent$/` → `lithent-concurrent` alias 매트릭스 실측: 기존 `['@lithent/router']`만 있을 때는 Vite dev SSR(`ssrLoadModule`)·`vite build --ssr`·Vitest 모두에서 `lithent/ssr`·`lithent/helper`·`lithent/test`가 base 코어를 로드해 `<StaticRouterProvider>`/`<ErrorBoundary>`/`lithent/test` `mountCallback`이 깨짐을 확인. `['@lithent/router', 'lithent']` 적용 후 3개 환경 모두 단일 concurrent 코어(및 비-alias base 코어) 정상 동작 확인.
  - [x] `packages/router/src/vite.ts`: `config()` 훅을 `ssr: { noExternal: ['@lithent/router', 'lithent'] }`, `test: { server: { deps: { inline: ['@lithent/router', 'lithent'] } } }`로 확장.
  - [x] `packages/router/src/tests/vite.test.ts` + `packages/router/scripts/check-mutations.mjs`: 실제 `node_modules` 픽스처로 `ssrLoadModule`·`vite build --ssr` 회귀 테스트 및 `concurrent-subpath-alias` 변이 추가.
- 기본 테스트:
  - [x] `vite.test.ts` 17/17 통과(두 코어), `concurrent-subpath-alias` 변이 DETECTED.

Files:
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/vite.test.ts` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)

## Phase 20 — #149 라우트 `action`·`<Form>`·`useSubmit`·`useActionData`·SSR POST·AST 분할: done

Refs: RQ-25, DC-35, M-13

- 진입 조건: Phase 19 완료, DC-35 확정.
- 작업:
  - [x] `packages/router/src/action.ts`(신규, 미사용 앱 0B tree-shake): `submit(router, target, options)`, `findActionMatch`(`?index` 구분·부모 레이아웃/인덱스 우선순위), `methodNotAllowed`(405), `extractSubmission`(HTMLFormElement·button/input·FormData·URLSearchParams·객체·`null` + `submitter` 속성 오버라이드), `makeRequestBody`(`urlencoded`/`multipart`/`text/plain`), `clientAction` + `serverAction()`(body 이중 소비 방지), `hasServerAction`(`?_data=` POST), 캐시/프리로드 무효화·리다이렉트·오류 경계·재검증 구현.
  - [x] `packages/router/src/form.ts`(신규, 0B tree-shake): `<Form>` 컴포넌트(`/*#__PURE__*/`, 점진적 향상 `<form>`, `isolated` 및 늦은 마운트 context 지원, `submitter` `formaction`/`formmethod`/`formenctype` 해석).
  - [x] `packages/router/src/router.ts`·`context.ts`·`components.tsx`·`hooks.ts`·`index.ts`: `action`/`clientAction`/`hasServerAction`·`actionData`·`Navigation` `'submitting'` 상태·`routerInternals` WeakMap·`resolveActionTarget`·`RouteProps<L, S, A>.actionData`·`useSubmit()`·`useActionData(routeId?)`(RQ-17 첫 render 정확, `createRouterHooks` 포함) 구현.
  - [x] `packages/router/src/server.tsx`: `createStaticHandler().query(request)` 비-GET(POST/PUT/PATCH/DELETE) 처리(전체 SSR POST: `action` → 쿠키 보존 GET `loader`·`data(..., status)` HTTP 상태 전파·오류 시 경계 상위 loader만 실행·`actionData` 직렬화/hydration, 및 `?_data=` POST JSON 응답·`Set-Cookie` 리다이렉트 보존).
  - [x] `packages/router/src/split-route.ts`·`vite.ts`: `serverLoaders: true`에서 `action` export 및 전용/공유 서버 import·헬퍼 AST 제거(`export const hasServerAction = true;`), HMR `ROUTE_EXPORTS` 및 `HMR_CODE`에 `action`·`clientAction`·`hasServerAction` 연결.
  - [x] 테스트·변이·크기·문서: `src/tests/actions.test.tsx`(10개), `split-route.test.ts`(8개), `vite.test.ts`(`serverLoaders` action client/SSR e2e), `check-mutations.mjs` 21건(두 코어 21/21 DETECTED), `ROUTER_TYPICAL` **8,463 / 8,500B**(기존 DC-28 예산 내 37B 여유, `<Form>`/`useSubmit`/`useActionData`/`submit` 0B), README·설계 문서·공동 릴리스 메타데이터(`lithent` 1.28.0 + `@lithent/router` 0.2.0, `peerDependencies.lithent: "^1.28.0"`, `CHANGELOG.md`, `RELEASING.md`) 동기화.
- 기본 테스트:
  - [x] `pnpm build`, `typecheck`, `pnpm size`(8,463/8,500B), `pnpm test:router`(두 코어 18파일 211개 × 2), `check:mutations`(두 코어 21/21), `pnpm test:core`, `lithent-helper` 두 코어(17파일 81개 × 2), `pnpm verify:release`, `pnpm release:plan` + `verify-plan-consumers` 통과.

Files:
- `packages/router/src/action.ts` (added)
- `packages/router/src/form.ts` (added)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/context.ts` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/hooks.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/split-route.ts` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/tests/actions.test.tsx` (added)
- `packages/router/src/tests/split-route.test.ts` (modified)
- `packages/router/src/tests/vite.test.ts` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/README.md` (modified)
- `package.json` (modified)
- `packages/router/package.json` (modified)
- `CHANGELOG.md` (modified)
- `RELEASING.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
