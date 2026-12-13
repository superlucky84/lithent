# MANUAL TEST CHECKLIST — 공식 라우터 (`@lithent/router`)

- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [IMPLEMENT.md](./IMPLEMENT.md)
- #171·#172의 M-25~28은 [주제별 문서와 이전 단계 번호](./README.md)에서 확인한다.
- 대상: 별도 표기가 없으면 Phase 9의 express 템플릿 사본(packed `@lithent/router`와 이 브랜치의 `lithent`), Chromium
- 실행 스크립트: [manual-checks/](./manual-checks/README.md) — 템플릿을 사용자처럼 설치(tarball → `npm install`)하고 각 항목을 Chromium에서 확인한다. 발행 뒤 M-8도 `PUBLISHED=1`로 같은 스크립트를 쓴다

| ID | 확인 | 통과 기준 | 시점 | 결과 |
|---|---|---|---|---|
| M-1 | 이동 중 화면 | 카테고리 loader에 1초 지연을 넣고 홈 → 카테고리를 누르면, 1초 동안 홈 화면이 그대로 있고 이동 표시기가 보인다. URL은 새 화면이 나올 때 바뀐다. 지연 중 다른 카테고리를 누르면 마지막 것만 나온다. 같은 라우트에서 params만 바꾸면(`/pasta` → `/soups`) 인스턴스가 유지되고 새 데이터가 보이며, keyed 자식으로 옮긴 상태(정렬 선택)만 초기화된다(DC-7). 버튼으로 나중에 여는 패널이 `useParams()`·`useRouteLoaderData(id)`를 setup과 첫 render에서 `console.log`하면 처음부터 맞는 값이 찍힌다(RQ-17) | 병합 전 | 통과(2026-12-03, 두 코어 13/13): 지연 중 홈 화면·표시기 유지, URL은 새 화면과 함께, 마지막 클릭만, `/pasta`→`/soups` setup 1회·정렬·검색 초기화, 나중에 연 패널이 setup·첫 render부터 맞는 값(이동 뒤·hydration 뒤) |
| M-2 | 뒤로·앞으로·스크롤·링크 | 레시피까지 들어간 뒤 뒤로·앞으로가 맞는 화면과 스크롤 위치(DC-18, 템플릿 루트의 `<ScrollRestoration />`)를 보여 준다. 목록 중간에서 새로고침해도 그 위치로 돌아온다. 새 이동은 맨 위에서 시작한다. Cmd/Ctrl+클릭과 가운데 클릭은 새 탭을 연다. `NavLink`는 현재 위치에서 `aria-current="page"`를 가진다 | 병합 전 | 통과(2026-12-03, 두 코어): 뒤로·앞으로 화면·스크롤 위치, 새로고침 복원, 새 이동 맨 위, Ctrl+클릭·가운데 클릭 새 탭, `NavLink` `aria-current`. Cmd+클릭은 Linux에서 라우터가 막지 않음(`defaultPrevented` 거짓)을 확인했고, macOS 사람 확인도 통과(2026-12-03, 사용자: 로컬에서 템플릿을 띄워 확인, 문제 없음) |
| M-3 | SSR·hydration | 페이지 소스에 loader 데이터로 그린 마크업과 직렬화된 상태가 있다. 첫 로드 때 loader가 브라우저에서 다시 돌지 않는다(loader에 `console.log`). 없는 경로·없는 카테고리는 HTTP 404, loader throw는 500. 쿼리 `?q=</script><script>alert(1)</script>`의 응답 HTML에 `</script><script>alert(1)`이 없다 | 병합 전 | 통과(2026-12-03, 두 코어): 소스에 loader 마크업·직렬화 상태, 첫 로드에 브라우저 loader 0회(대조: 다음 이동은 실행), 없는 경로·카테고리·레시피 404, loader throw 500, `</script>` 쿼리 이스케이프·dialog 없음 |
| M-4 | concurrent 코어 | 템플릿 사본에서 `lithent`를 `lithent-concurrent`로 alias한다. 행 수천 개를 그리는 라우트로 이동하는 동안(새 화면, 같은 라우트 갱신) 헤더 입력란에 입력한 글자가 하나도 빠지지 않고, concurrent의 키 처리 지연 최대가 base보다 작다. base 코어 사본에서도 글자가 빠지지 않고 같은 최종 화면이 나온다. 다 그린 화면을 붙이는 commit 동안의 한 번 멈춤은 두 코어 공통이라 기록만 한다(DC-26) | 병합 전 | **통과**(2026-12-03, DC-26 기준으로 고친 뒤 20/20): 4가지 경우 모두 두 코어 글자 손실 없음, 같은 최종 화면, 키 지연 최대 concurrent 8~19ms / base 22~56ms. 멈춤 최대 concurrent 133~350ms / base 154~400ms(기록). 처음 기준("끊기지 않고")으로는 두 코어 모두 실패였다(F-3). 측정 중 찾은 코어 문제 → DC-24 |
| M-5 | 개발 서버 | 라우트 컴포넌트를 고치면 HMR로 바뀐다. `routes.ts`에 라우트를 추가하면 새로고침 뒤 새 URL이 열린다. 운영 빌드에서 라우트마다 chunk가 따로 있고 처음 로드에는 매치된 라우트 chunk만 받는다(Network 탭) | 병합 전 | **통과**(2026-12-03, DC-25 반영 뒤 15/15): 운영 빌드 라우트별 chunk·첫 로드는 매치된 chunk만, 컴포넌트 파일 HMR, 라우트 모듈의 컴포넌트 수정은 새로고침 없이(스크롤 유지, loader 안 돎), loader·loader가 쓰는 데이터 파일·handle 수정은 새로고침 없이 새 데이터·제목, `routes.ts` 추가 뒤 새로고침·새 URL, 운영 번들에 개발 코드 없음. 처음 실행(DC-25 전)은 라우트 모듈 수정이 새로고침이라 일부 실패였다 |
| M-6 | `flatRoutes()` | RR 문서의 flat routes 예시 파일 구조를 그대로 만든 사본에서 `routes.ts`를 `flatRoutes()`로 바꾸면 문서 표의 URL이 모두 열린다. 직접 만든 디렉토리 규칙 함수(문서 예제)를 섞어도 함께 동작한다 | 병합 전 | 통과(2026-12-03, 66/66): RR 문서 예시 12개 앱(기본·점·동적·중첩·레이아웃 없는 중첩·경로 없는 레이아웃·선택·splat·catch-all·이스케이프 2·폴더)의 표 URL 전부 SSR·hydration·클라이언트 이동에서 표와 같은 라우트·params, 폴더의 다른 파일은 라우트 아님, 폴더 규칙 예제 + `flatRoutes({ rootDirectory })` + `route('legal', 'legal.mdx')` 혼합. 음성 대조(틀린 기대값 2개)는 실패 |
| M-7 | 문서 사이트 | 라우터 가이드(영어·한국어)가 사이드바에서 열리고, 예시 코드가 템플릿 코드와 같으며, 390px에서 가로 넘침이 없다. RR과 다른 점(`useLoaderData`·`useRouteError` 대체, 문서당 `RouterProvider` 하나의 이유·영향)이 설명돼 있다 | 병합 전 | Chromium 자동 확인 통과(2026-12-02: 사이드바·링크, `?raw`로 템플릿 파일을 그대로 보여 줌, 390px 가로 넘침 없음, 콘솔 오류 0). 사람 확인 통과(2026-12-03, 사용자: DC-25·DC-26으로 가이드 문장을 고친 브랜치를 로컬에서 띄워 확인, 문제 없음) |
| M-9 | render 오류 화면 | 레시피 라우트 컴포넌트에 버튼을 눌러 render에서 throw하게 만들면 레시피의 `ErrorBoundary`가 나오고 헤더·레이아웃은 그대로다. 다른 링크로 이동하면 오류 화면이 사라지고, 다시 돌아오면 정상 화면이다. 첫 로드부터 throw하는 라우트는 SSR 응답이 500이고 hydration 뒤 같은 오류 화면이 유지된다(DC-11) | 병합 전 | 통과(2026-12-03, 두 코어): 버튼 throw → 레시피 `ErrorBoundary`, 헤더·레이아웃 유지, 다른 링크로 해제, 돌아오면 정상, 첫 로드 throw는 SSR 500 + hydration 뒤 같은 화면(이후 이동도 됨), 페이지 오류 0 |
| M-8 | 발행 뒤 | `npx create-lithent`로 만든 새 express 프로젝트가 npm의 `@lithent/router`로 설치·빌드·실행되고 M-1·M-3을 다시 통과한다 | 발행 후 | **통과**(2026-12-03, 두 코어): 템플릿 PR #147 병합(`16b0b8e`) 뒤 `npx create-lithent@0.5.0 app --template ssr`가 받은 프로젝트는 main의 `createLithent/express`와 package 이름만 다르다. 그 프로젝트를 `$MANUAL_DIR/app`으로 두고 `lithent-concurrent`만 더해 npm으로 설치 — `@lithent/router` 0.1.0·`lithent` 1.27.1·`lithent-concurrent` 0.3.1·`@lithent/lithent-vite` 0.5.0·`@lithent/hmr-parser` 0.3.0·Vite 8.4.1 모두 registry. 빌드 뒤 M-5 15/15, M-1 13/13, M-2·M-3·M-9(m239) 29/29. 배포된 문서 사이트에서 라우터 가이드 3개가 영어·한국어로 열린다 |
| M-10 | 멀티 메모리 라우터(#153) & `meta`/`links`(#150) | 메인 `RouterProvider`와 `isolated` 메모리 `RouterProvider`가 같은 페이지에서 독립 이동하고 `createRouterHooks(widgetRouter)`가 늦은 마운트에서도 정확한 값을 준다. 루트 `Layout` `<head>`의 `<Meta />`·`<Links />`가 SSR HTML과 클라이언트 전환 모두에서 가장 깊은 `meta`와 병합된 `links`를 정확히 그린다 | 병합 전 | 자동 확인 통과(2026-12-06, 두 코어): `bound-hooks.test.tsx`(5/5, `isolated` 단독/공존 늦은 `<Link>`·`<NavLink>` 포함)·`head.test.tsx`(5/5, SSR + `document.documentElement` hydration + `!state.initialized` 로딩 건너뛰기 + 오류 경계 + 클라이언트 이동) |
| M-11 | 서버 전용 `loader`·`clientLoader`·분할(#151) | `lithentRouter({ serverLoaders: true })` 앱의 클라이언트 빌드 번들에 서버 `loader`와 서버 전용 import가 없다. 클라이언트 이동 시 `?_data=` 요청으로 서버 데이터를 받아 렌더링하고, `clientLoader`와 `clientLoader.hydrate = true`가 동작하며, 개발 서버에서 라우트 모듈 수정 시 HMR/HDR이 유지된다 | 병합 전 | 자동 확인 통과(2026-12-06, 두 코어): `server-loaders.test.tsx`(8/8, 실제 Vite client/SSR 빌드 `node:fs` 제거 검증 + `?_data=` 404/격리/`Set-Cookie` + `clientLoader.hydrate` + `ready()` 경합 가드)·`split-route.test.ts`(7/7)·`vite.test.ts` HMR/HDR |
| M-12 | TanStack 후보(#152) | `validateSearch`가 쿼리를 검증·파싱해 loader·props·`useRouteSearch`에 전달한다. `staleTime` 내 재방문은 loader를 다시 부르지 않고 `router.invalidate()`는 재실행한다. `<Link preload="intent" />` hover/focus 시 chunk와 캐시가 미리 채워진다 | 병합 전 | 자동 확인 통과(2026-12-06, 두 코어): `tanstack-features.test.tsx`(9/9, 순수 함수·동기/비동기 Standard Schema v1·프로토타입 키 방어·SSR·`staleTime` LRU·스코프 `invalidate`·`preloadRoute` 취소·`<Link preload="intent"|"render"|"none">`) |
| M-13 | `action`·`<Form>`(#149), concurrent alias(#154), `ErrorBoundary` `resetKeys`(#155) | `<Form>` GET/POST·`useSubmit`·`submit`이 `submitting`→`loading`→`idle`을 거쳐 loader를 재검증하고 `actionData`/`useActionData`를 갱신한다. SSR POST(`data(..., 400)`·redirect·오류 경계)·hydration·`?_data=` POST·`serverLoaders: true` `action` 제거가 동작한다. `node_modules` 설치본에서 `lithent/ssr`·`lithent/helper`·`lithent/test`가 `lithent-concurrent` alias를 따른다. `ErrorBoundary` `resetKeys`가 이동 시 render 오류를 초기화한다 | 병합 전 | 자동 확인 통과(2026-12-07, 두 코어): `actions.test.tsx`(10/10)·`split-route.test.ts`(8/8)·`vite.test.ts`(17/17, `node_modules` SSR dev/build alias + `serverLoaders` action e2e 포함)·`lithent-helper` `errorBoundary.test.tsx`(30/30 × 두 코어) |
| M-14 | `useFetcher`·`useFetchers`·`<fetcher.Form>`(#160) | URL을 바꾸지 않고 다중 `<fetcher.Form>`/`fetcher.submit`/`fetcher.load`가 독립 동시 실행되고, `{ key }` 공유 fetcher가 여러 컴포넌트 간 상태를 공유한다. 비-GET 완료 뒤 `staleTime` 캐시가 무효화되고 활성 route loader가 재검증되며, redirect·404/405/throw 오류 경계·`serverLoaders: true`(`?_data=` GET/POST)·`clientLoader`/`clientAction`·`basename`·`createRouterHooks(router)`·unmount/`dispose()` 중단 및 SSR `renderToString`이 동작한다 | 병합 전 | 자동 확인 통과(2026-12-08, 두 코어): `fetcher.test.tsx`(12/12 × 두 코어, 다중 독립 동시성·`{ key }` 공유·RQ-17 늦은 마운트·부분/전체 언마운트·언마운트 후 호출 가드·`dispose()`·오프스크린 `staleTime` 무효화/재검증·진행 중 내비게이션 보호·redirect `'loading'` 유지·404/405/throw·`?_data=` GET/POST·`basename`·`isolated`+`createRouterHooks`·SSR·`ErrorBoundary` props 포함) |
| M-15 | 라우트 타입 생성 `+types`(#161) | `routes.ts`/`flatRoutes()` 기반 앱에서 `@lithent/router/vite`(dev 시작·라우트 추가/삭제/이름변경·build)와 `lithent-router typegen` CLI가 `.lithent-router/types/<rel-dir>/+types/<file>.d.ts`를 생성·정리하고, `tsconfig.json` `rootDirs` 설정 아래 `Route.LoaderArgs`·`ClientLoaderArgs`·`ActionArgs`·`ClientActionArgs`·`ComponentProps`·`ErrorBoundaryProps`·`MetaArgs`·부모 `matches`가 `tsc --noEmit --strict`를 통과(잘못된 타입은 실패)하며 기존 `RouteProps` 앱이 무변경으로 동작한다 | 병합 전 | 자동 확인 통과(2026-12-08): `typegen.test.ts`(5/5, 실제 `tsc --noEmit --strict` 양성/음성 3건·중첩/`:param`/`:opt?`/`*` 정규식 일치·`loader`/`clientLoader`/`action`/`clientAction`/`validateSearch`/Standard Schema/`ErrorBoundary`/`meta`/부모 `matches`/공유 파일/유휴 idempotency/`.mdx`·`outDir` 겹침 시 사용자 `.d.ts`/`node_modules` 보호·Vite build/`typegen: false`/dev add·unlink stale 삭제·`lithent-router typegen` CLI `--flag=value` 및 값 누락 검증 포함) |
| M-16 | `shouldRevalidate`·`useBlocker`(#162) | `shouldRevalidate`가 일반 이동·쿼리·action·fetcher 재검증을 선택적으로 건너뛰거나(`false`) 강제 재실행(`true`, `staleTime` 우회)하며 `router.invalidate()`는 항상 재실행된다. `useBlocker`가 미저장 폼 상태에서 `<Link>`/`navigate`/`<Form>`/뒤로·앞으로(`POP`)를 차단하고, `reset()` 시 히스토리가 오염 없이 복원되며, `proceed()` 시 이동이 완료되고 언마운트/`dispose()` 시 자동 해제된다 | 병합 전 | 자동 확인 통과(2026-12-11, 두 코어): `navigation-controls.test.tsx`(7/7 × 두 코어, 일반 이동·쿼리·`<Form>` action·`fetcher.submit` `actionResult`/`actionStatus`·`staleTime` 우회·`router.invalidate()` 강제 재실행·throw 오류 경계, `useBlocker` `<Link>`/`navigate`/GET `<Form>`/`POP` 뒤로·앞으로 복원·비-memory `Back→Push→Back`·마운트 이전 키 `POP`·`proceed()`/`reset()`·다중 blocker·언마운트/`dispose()`·`createRouterHooks`·`basename`·SSR) |
| M-17 | 라우트 `middleware`·`clientMiddleware` & `context`(#163) | 서버 `middleware`와 브라우저 `clientMiddleware`가 부모→자식 순으로 양파(onion) 실행되어 요청/이동별 `RouterContextProvider`(`createContext`) 값을 `action`·`loader`에 전달하고, 응답 헤더 전파 및 `redirect()`/오류 경계 단락이 동작한다. `serverLoaders: true` 클라이언트 빌드에서 `middleware`와 전용 서버 import가 완전히 제거된다 | 병합 전 | 자동 확인 통과(2026-12-11, 두 코어): `middleware.test.tsx`(5/5 × 두 코어, `createContext`/`RouterContextProvider`, 서버 `middleware` 부모→자식 양파·SSR GET/POST·`?_data=`·`Set-Cookie`/헤더 전파·non-root `basename` redirect·오류 경계 `validateSearch` 격리·redirect/Response/오류 경계 단락, 브라우저 `clientMiddleware` 초기 redirect·이동·`<Form>` action·`fetcher.load`·오류 경계)·`split-route.test.ts`(9/9 × 두 코어, 서버 `middleware` AST 제거·`clientMiddleware` 보존) |
| M-18 | SSG `prerender`·View Transitions·Hash History(#163) | `lithentRouter({ prerender })` 운영 빌드가 정적·동적 경로의 `<path>/index.html`(SSR + hydration data)과 `index.data.json`을 생성한다. `viewTransition`이 `document.startViewTransition` 지원 환경에서 트랜지션 커밋과 `useViewTransitionState(to)`를 동작시키고 미지원 환경에서 오류 없이 저하된다. `createHashRouter`가 `#/` 링크·탐색·`hashchange`/`popstate`를 처리한다 | 병합 전 | 자동 확인 통과(2026-12-11, 두 코어): `prerender.test.ts`(4/4 × 두 코어, `collectStaticPaths`·선택적 정적 세그먼트·경로 순회 차단·`$`-패턴 보존·`basename`·`prerenderRoutes` 루트 `Layout`/커스텀 `render`/`emitData: false`·Vite 운영 빌드 `prerender: true` 및 비동기 동적 경로 SSG)·`advanced-features.test.tsx`(6/6 × 두 코어, `createHashHistory`·`createHashRouter` `#/` href·`useSubmit(formEl)`·`hashchange`/`popstate` 중복 제거·`basename`·`file://` null origin, `viewTransition` `<Link>`/`<NavLink>`/`<Form>`/`navigate`·겹침/reject 안전 처리·`useViewTransitionState`·미지원 환경 저하·`createRouterHooks`·SSR) |
| M-19 | `<Scripts />` & CSP `nonce` | 루트 `Layout`에서 `<Scripts />`가 SSR 시 hydration 스크립트(`window.__lithentRouterState`), 매치된 라우트의 `<link rel="modulepreload">`, 엔트리 `<script type="module">`을 출력하고 `nonce`를 `<Scripts />`와 `<ScrollRestoration />`에 전파한다. 브라우저 `hydration()`이 경고·재실행 없이 서버 스크립트를 보존하며, SSG `prerenderRoutes()`에서 `<Scripts />`와 중복 주입되지 않는다 | 병합 전 | 자동 확인 통과(2026-12-11, 두 코어): `scripts.test.tsx`(3/3 × 두 코어, SSR hydration 상태·XSS 이스케이프·매치된 라우트 `modulepreload`·엔트리 `<script type="module">`·`StaticRouterProvider` `nonce` → `<Scripts />`/`<ScrollRestoration />` 전파·개별 prop override(`nonce`/`entry`/`globalName`/`crossOrigin`)·`document.documentElement` 무경고 hydration 및 클라이언트 이동·SPA 무출력)·`prerender.test.ts` SSG `<Scripts />` 중복 주입 방지 |
| M-20 | #169 리소스와 헤더 | reloadDocument 링크로 파일을 내려받고 폼으로 POST한다. 본문·상태·헤더와 middleware 쿠키를 확인한다. 중첩 SSR 성공·오류 헤더와 redirect, ?_data=를 비교하고 serverLoaders 클라이언트 산출물에 전용 코드가 없으면 통과 | 병합 전 | 통과(2026-12-12). 양쪽 코어에서 headless Chromium과 로컬 Node 서버로 /report/a%20b CSV 파일명·바이트, POST 201 본문, 쿠키, 403 오류 헤더, 리다이렉트, ?_data= JSON 확인. resources·split-route·server-loaders에서 중첩 헤더·분할 확인 |
| M-21 | #170 href | Vite와 CLI로 타입을 생성한다. 중첩·선택·splat 호출이 올바른 URL을 만들고 경로 오타와 필수 값 누락이 tsc에서 실패하며 경로 삭제 후 선언이 갱신되면 통과 | 병합 전 | 통과(2026-12-12). 양쪽 코어의 href·typegen 테스트에서 strict tsc --noEmit 정상/오류 사례, Vite flatRoutes .ts 추가·삭제, CLI, 경로 보간·인코딩 확인. 설치한 ESM/CJS 패키지에서도 URL과 응답 확인 |
| M-22 | 서버 리뷰 회귀 | serverLoaders의 export * 차단과 명시적 재수출, 부모 오류 우선, POST 재검증, 쿠키와 캐시 분리, fetch 스트림, 404·lazy 헤더를 확인한다 | 병합 전 | 통과(2026-12-12). 두 코어의 resources·split-route 테스트에서 응답 우선순위, 스트림 취소, 오류 헤더와 서버 전용 분할을 확인했다. Chromium과 Node 서버에서도 fetch 본문과 쿠키, POST 202와 저장 쿠키, 403·404 헤더를 확인했다 |
| M-23 | 경로·폼 리뷰 회귀 | %2F 리터럴과 슬래시, splat의 빈 세그먼트 왕복 및 reloadDocument GET·POST 전용 계약과 SPA 메서드 호환을 확인한다 | 병합 전 | 통과(2026-12-12). href·resources·typegen에서 basename과 splat, 네이티브 DELETE의 타입·실행 오류와 SPA 허용을 확인했다. 경로 5,184건 왕복 및 두 코어 Chromium에서 /report/a%252Fb 다운로드·POST 본문의 a%2Fb 보존을 확인했다 |
| M-24 | PR #192 회귀 | 부모 redirect의 개별 쿠키, middleware의 반환·throw 및 SSG의 스트림 취소, namespace 분할을 두 코어에서 확인한다 | 병합 전 | 통과(2026-12-12). 두 코어에서 resources·prerender·split-route 테스트로 개별 쿠키 3개와 basename, 스트림 취소 3경로, 공개 namespace 보존 및 서버 전용 이름 제거를 확인했다 |

## Phase 11 실행 기록 (2026-12-03)

- 환경: Node 22.23.5, Chromium(Playwright), npm으로 설치한 express 템플릿 사본 — 이 브랜치에서 pack한 `lithent` 1.27.0,
  `lithent-concurrent` 0.3.0, `@lithent/lithent-vite` 0.4.2, `@lithent/router` 0.1.0, 나머지는 npm(Vite 8.4.1). Firefox·WebKit은
  이 환경에 없어 돌리지 않았다
- 체크리스트가 시키는 수정(loader 1초 지연·로그·`?boom`, 나중에 여는 패널, NavLink, 레시피 render throw와 `ErrorBoundary`, 헤더
  입력란, 행 6,000개 라우트)은 `manual-checks/make-probe.cjs`가 사본에 넣는다. 저장소 밖에서 처음부터 다시 돌려 같은 결과를 확인했다

### M-4 측정 (코어마다 3~5회, 헤더 입력란은 `value` + `onInput`에서 `renew()`)

| 경우 | 화면 멈춤 최대(프레임 간격) concurrent / base | 키 지연 최대 concurrent / base | 글자 손실 |
|---|---|---|---|
| 새 화면, 행 6,000개(요소) | 267ms / 300ms | 9ms / 22ms | 없음 / 없음 |
| 새 화면, 행 컴포넌트 6,000개 | 300ms / 333ms | 8ms / 22ms | 없음 / 없음 |
| 같은 라우트 갱신, 요소(`?offset=1`) | 117ms / 124ms | 22ms / 51ms | 없음 / 없음 |
| 같은 라우트 갱신, 컴포넌트 | 200ms / 184ms | 11ms / 50ms | 없음 / 없음 |

새 디렉토리에서 다시 돌린 결과(코어마다 3회)도 같은 양상이다: 글자 손실 없음, 두 코어 같은 최종 화면, 멈춤 최대 concurrent
283·383·133·150ms / base 333·350·145·181ms(위 표 순서).

DC-26 기준으로 `m4.cjs`를 고친 뒤 새로 설치한 사본(DC-24·DC-25가 든 tarball)에서 다시 돌린 결과(코어마다 3회, 20/20 통과): 키 지연
최대 concurrent 13·8·19·15ms / base 22·22·56·47ms, 멈춤 최대 concurrent 350·283·133·217ms / base 367·400·154·206ms(위 표 순서),
글자 손실 없음, 두 코어 같은 최종 화면, 헤더의 비제어 입력란은 이동 뒤에도 `"kept?"`.

- 두 코어 모두 새 화면을 commit하는 동안 한 번 멈춘다. lithent-concurrent는 build만 나누고 commit은 나누지 못한다(README RC-10:
  "for a single update the longest block is the same as base"). concurrent는 키 이벤트를 더 빨리 처리하지만 그려지는 것은 commit 뒤다
- 같은 입력란을 `renew()` 없이 클로저 변수만 바꾸게 하면 concurrent에서 글자가 빠진다(예: "the quick" + "er the lazy dog"). 지연된
  render가 build할 때의 값으로 나중에 commit해 그 사이 입력을 덮는다. React에서 setState 없이 ref만 바꾸는 것과 같은 사용법이라
  결정 대상은 아니고, 문서의 입력란 예시는 모두 `renew()`를 부른다

### 찾은 문제

- **F-1 (코어, 두 코어 공통) → DC-24**: `src/render.ts`의 `typeUpdate`가 `<input>`을 다시 그릴 때마다
  `el.value = String(props.value || '')`를 한다. `value`를 주지 않은 입력란(비제어 입력, 파일 선택, `value` 없는 checkbox)은
  그 컴포넌트가 다시 그려질 때마다 비워지고(checkbox는 `"on"` → `""`), `value={0}`은 빈칸이 된다. 라우터는 이동이 시작되고 끝날
  때 루트 Layout을 다시 그리므로, 헤더의 비제어 검색창은 이동할 때마다 비워진다(재현: "kept?" 입력 → 이동 시작 직후 `""`). **DC-24 A로 고침(2026-12-03)**: `value` prop이 있거나 직전에 있던 input만 맞춘다. 코어 패치가 든 tarball로 새로 설치한
  사본에서 `m4.cjs 1`을 다시 돌려 이동 뒤에도 `"kept?"`가 남는 것을 확인(M-4의 나머지 결과는 위 표와 같은 경향, 실패는 DC-26의 두 항목뿐)
- **F-2 (lithent-vite + 라우터 플러그인) → DC-25**: 라우트 모듈은 컴포넌트 말고도 `loader`·`handle` 같은 export가 있어, 고칠 때마다
  lithent-vite의 accept가 "module exports changed"로 무효화하고 페이지를 새로고침한다(상태를 잃음). 컴포넌트만 있는 파일은 HMR로 바뀐다. **DC-25 A로 고침(2026-12-03)**: 라우트 export를 lithent-vite 비교에서 빼고 라우터 플러그인이 새 loader·handle을
  넣고 필요하면 지금 화면의 loader를 다시 돌린다. 패키지를 새로 설치한 사본에서 `m5.cjs` 15/15
- **F-3 (기준) → DC-26**: M-4의 "끊기지 않고"는 두 코어 모두 못 맞춘다(위 표). 라우터가 아니라 commit을 나누지 못하는 코어의 성질이다. **DC-26 A로 정함(2026-12-03)**: M-4 기준을 코어가 약속하는 것(글자 손실 없음, base보다 빠른 키 처리, 같은 최종 화면)으로 고치고, 라우터 가이드의 두 코어 절에 commit 한 번의 멈춤을 적었다. 고친 기준으로 20/20
- **O-1 (관찰)**: Vite 8.4(rolldown)로 base 코어 앱을 빌드하면 `IMPORT_IS_UNDEFINED` 경고가 나온다 — 라우터의 `deferRender`
  하나, 기존 `lithent/helper`의 `notifyStoreWrite` 둘. 선택적 코어 기능을 namespace에서 읽는 같은 방식이라 동작은 맞다(경고만)

<a id="release-checks"></a>

## #171·#172 공통 검증

| ID | 확인 | 통과 기준 | 시점 | 결과 |
|---|---|---|---|---|
| M-29 | 설치와 크기 | RQ-42·DC-52에 따라 두 코어에서 기능별 변이 검사를 통과하고, 설치한 패키지에서 ESM·CommonJS 실행과 strict Node16·NodeNext 타입을 확인한다. 미사용·DEV 조건의 추가 비용은 0B, 일반 앱은 Brotli 9,500B 이내다 | 병합 전 | 통과(2026-12-13). Phase 3 전체 변이와 Phase 4 설치 검증 완료. 이후 변경은 아래 Phase 5 결과 참조 |

2026-12-12에 Node 24.22.1과 pnpm 12.15.0으로 임시 사본을 검증했다. 개별 모듈을 두 형식으로 실행하고 두 strict 타입 검사를 통과했다.

| 함께 빌드한 시점 | 기본·concurrent 각각 | 일반 앱 Brotli |
|---|---|---|
| `4b9b1def` | 27파일 281건 | 9,237B |
| 훅과 서명 쿠키 | 29파일 287건 | 9,234B |
| 초기 로딩과 세션 | 31파일 303건 | 9,412B |
| 초기 로딩 리뷰 보완 | 집중 7파일 68건 | 9,473B |
| 개발 패널 | 32파일 311건 | 9,450B |

2026-12-13에 같은 도구 버전으로 Devtools 리뷰 보완 후 두 코어에서 `pnpm test:router`가 각각 32파일 314건 통과했다. Phase 3에서 라우터 교체 도중의 클릭 테스트를 추가한 뒤 각각 315건 통과했다. 빌드한 패키지에서 패널 미사용과 DEV 조건의 정적·동적 import를 대조했다. 세 번들 모두 압축 전 25,250B, Brotli 9,450B로 바이트 단위까지 일치했다.

각 코어의 임시 사본에서 `node scripts/check-mutations.mjs`를 실행했다. 변이 전 28개 대상 테스트 파일이 통과했고 기존 48건과 신규 10건을 모두 검출했다. 신규 항목은 훅·초기 로딩 4건, 쿠키·세션 2건, 개발 패널 4건이다.

- [x] [M-25·26](../router-hydration-hooks/MANUAL_TEST_CHECKLIST.md), [M-27](../router-cookie-session/MANUAL_TEST_CHECKLIST.md), [M-28](../router-devtools/MANUAL_TEST_CHECKLIST.md)의 후속 검증과 각 기능의 Phase 3 변이 결과를 확인한다.
- [x] 세 기능을 포함한 `verify:release` 소비자 검사를 실행한다. 설치한 패키지에서 진입점별 실행과 타입을 확인한다.
- [x] 브라우저·번들 크기를 재확인하고 README, 변경 기록과 수동 검증 결과를 동기화한다.

### Phase 4 설치 검증 (2026-12-13)

- `4b9b1def`에 미커밋 변경을 적용한 임시 사본에서 Node 24.22.1과 pnpm 12.15.0으로 `pnpm build:sequence`, `pnpm size`, `pnpm verify:release`를 통과했다. 로컬 압축 파일 9개를 별도 소비자에 설치했다. manifest는 `dirty: true`이며 발행하지 않았다.
- 라우터 런타임 진입점 7개의 ESM·CommonJS export와 실행을 확인했다. Node16·NodeNext 각각에서 두 형식의 선언을 `strict: true`, `skipLibCheck: false`로 검사했다. 기본 README 예제와 가상 모듈 외에 초기 표시, 훅, 패널, 쿠키, 세션 예제 5개도 별도로 타입 검사했다.
- 설치한 패키지를 Chromium에서 기본·concurrent, 일반·isolated, 개발·프로덕션의 8개 조합으로 검사했다. 초기 화면 전환, 재검증, 이탈 이벤트 정리, 패널 표시 조건 및 서버 모듈 분리를 확인했다. 패널의 큰 응답과 라우터 교체 시점 두 가지도 양쪽 코어에서 재검증했다.
- 일반 앱은 Brotli 9,450/9,500B다. 설치한 패키지의 프로덕션 빌드에서 DEV 조건의 정적·동적 패널 import가 모두 미사용 빌드와 일치했다. 검사 스크립트의 ESLint와 변경한 README·변경 기록·스크립트의 Prettier 검사도 통과했다.

### Phase 5 종합 리뷰 보완 (2026-12-13)

- 수정 전 집중 검사에서 7건이 실패했다. 검색 검증 동기·비동기, loader 없는 lazy middleware, SSR 오류 보존, 자식·부모 경계에서의 선택적 무효화, blocker 검색 조건·해시 표시를 확인했다.
- 두 코어에서 새 변이 3건과 기존 hydration 검사 1건을 먼저 검출했다. 이후 커밋 `b9781928`의 독립 사본 두 곳에서 기본·concurrent 코어별로 `node scripts/check-mutations.mjs`를 실행했다. 각 코어에서 변이 적용 전 대상 28파일 295건이 통과했고 전체 61개 변이를 모두 검출했다.
- 122회 실행 로그를 대조했다. 양쪽의 `resource-stream` 변이에서 일부 테스트가 시간 초과됐으며, 응답이 원래 Response와 일치하지 않는다는 단언도 실패했다. 검사 후 두 사본의 작업 트리가 깨끗함을 확인했다.
- 임시 사본에서 라우터 빌드와 타입 검사, 변경 소스 ESLint와 Prettier, 크기 검사 및 설치 패키지 9개의 배포 검증을 통과했다. 일반 앱은 Brotli 9,456/9,500B다. DEV 조건의 정적·동적 패널 import 비용은 0B다.
- 새로 설치한 패키지를 두 코어에서 jsdom으로 재검증했다. 자식 대기 중 부모 검색 조건 표시, middleware 대기 중 라우트 fallback 선택, 부모 hydration과 Devtools 무효화 후 자식 오류 유지를 확인했다.
- 전체 라우터 테스트는 기본·concurrent 코어 각각 32파일 321건을 통과했다.

### PR #192 후속 리뷰 검증 (2026-12-13)

- `b9781928` 이후 로컬 변경을 검사했다. 수정 전 실패한 4건을 포함해 기본·concurrent 코어에서 각각 32파일 327건이 통과했다. 변경 소스의 타입 검사, ESLint와 Prettier도 통과했다.
- 변이 62건의 치환 대상을 확인했다. 이번 변경에서 추가한 `error-source`와 수정한 `hydration-no-loader`를 두 코어에서 각각 검출했다. 나머지 60건은 이번에 다시 실행하지 않았다.
- 일반 앱은 Brotli 9,489/9,500B다. 로컬 패키지 9개의 설치 검증에서 DEV 조건의 정적·동적 import는 모두 추가 비용 0B였다. 설치한 ESM과 CommonJS에서 SSR 오류 출처 전달, 부모 복구, 해시 이동 후 자식 오류 유지, 쿠키 만료일 검증도 확인했다.
