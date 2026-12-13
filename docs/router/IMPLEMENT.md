# IMPLEMENT — 공식 라우터 (`@lithent/router`)

- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- #171·#172는 [주제별 문서와 이전 단계 번호](./README.md)에서 이어간다.
- 실행 환경 메모: 저장소 안에서는 `pnpm_config_runtime_on_fail=ignore`를 붙여 pnpm을 실행한다(REQUIREMENTS §4). 두 코어 실행은
  `LITHENT_CORE=concurrent`.

| Phase | 내용 | 상태 |
|---|---|---|
| 0 | 문서 작성, 열린 결정 정리 | done |
| 1 | 스파이크: 위험한 가정 확인 | done |
| 2 | 패키지 골격, 경로·매칭 | done |
| 3 | 브라우저 라우터 (이동, loader, 오류, 컴포넌트, 읽기 함수) | done |
| 4 | SSR·hydration | done |
| 5 | config 헬퍼 + Vite 플러그인 | done |
| 6 | `flatRoutes()` | done |
| 7 | 배포 연결 (workspace, 빌드, exports, 릴리스 검사, 크기) | done |
| 8 | Test Hardening | done |
| 9 | 템플릿 이전 (express, basic) — 병합은 Phase 12 뒤 | done |
| 10 | 문서 (사이트, README, 에이전트 스킬, 디렉토리 규칙 예제) | done |
| 11 | Integration Test | done |
| 12 | 릴리스 (`@lithent/router` 0.1.0 발행 → 템플릿 병합) | done — 2026-12-03: 패키지 수정 #144, 라우터 0.1.0 #146, 템플릿·가이드 #147, M-8 통과 |
| 13 | #153 라우터 바인딩 읽기 함수(`createRouterHooks`) & `isolated` `RouterProvider` | done |
| 14 | #150 라우트 모듈 `meta`·`links` 및 `<Meta />`·`<Links />` | done |
| 15 | #151 서버 전용 `loader`·`clientLoader`·`?_data=` 배치 요청·Vite AST 라우트 분할 | done |
| 16 | #152 TanStack 후보 (`validateSearch`, `staleTime`/`invalidate`, `preloadRoute`/`<Link preload />`) | done |
| 17 | Test Hardening·크기 예산(DC-28)·Integration Test·문서 동기화 | done |
| 18 | #155 `lithent/helper` `<ErrorBoundary resetKeys>` 및 라우터 `resets` 제거 | done |
| 19 | #154 `lithent/ssr`·`lithent/helper`·`lithent/test` concurrent alias 실측 및 수정 | done |
| 20 | #149 라우트 `action`·`<Form>`·`useSubmit`·`useActionData`·SSR POST·AST 분할 | done |
| 21 | #160 `useFetcher`·`useFetchers`·`<fetcher.Form>` (비이동 mutation·load) | done |
| 22 | #161 라우트 타입 생성 (`+types`) 및 CLI (`lithent-router typegen`) | done |
| 23 | Test Hardening·Integration Test·문서 동기화 | done |
| 24 | #162 세밀한 내비게이션 제어 (`shouldRevalidate`·`useBlocker`) | done |
| 25 | #163 라우트 `middleware`·`clientMiddleware` & `context` + AST 분할 | done |
| 26 | #163 정적 프리렌더링(SSG), View Transitions, Hash History | done |
| 27 | Test Hardening·크기 예산(DC-40)·Integration Test·문서 동기화 | done |
| 28 | `<Scripts />` 및 CSP `nonce` 전파 (RQ-33, DC-41) | done |
| 29 | #169 리소스·문서 헤더와 #170 href | done |
| 30~31 | 변이 검사와 통합 검증 | done |
| 32~34 | #169·#170 리뷰 보완과 재검증 | done |
| 35 | PR #192 리뷰 반영 | done |

## Phase 0 — 문서 작성: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, RQ-8, RQ-9, RQ-10, RQ-11, RQ-12, RQ-13, RQ-14, RQ-15, RQ-16, DC-1, DC-2, DC-3, DC-4, DC-5, DC-6, DC-7, DC-8, DC-9, DC-10, DC-11, DC-12, DC-13, DC-14, DC-15, DC-16, DC-17, DC-18, DC-19

- [x] 출발 상태 조사: express·basic 템플릿 라우팅, SSR 데이터 전달, concurrent export, 템플릿 배포 경로, 신뢰 발행 제약
- [x] RR 8.5.3 문서 확인: 세 가지 mode, `routes.ts` 헬퍼, `flatRoutes()` 폴더 규칙(폴더 = 라우트 하나)
- [x] 문서 4개 초안, `docatlas check` 오류 0 (docatlas 0.10.0)
- [x] DC-3·DC-4·DC-5·DC-6·DC-7 확정 (사용자, 2026-11-26). DC-7은 설계자 제안과 다르게 "RR처럼 유지"
- [x] DC-8 확정 (사용자, 2026-11-29): 이동 대기 중 이전 화면 유지
- [x] DC-10 확정 (사용자, 2026-11-29): SSR 데이터는 요청별 전달, 전역 없음
- [x] 남은 결정을 필요한 단계의 진입 기준으로 넘겼다: DC-19 → Phase 1(스파이크), DC-9·DC-11·DC-18 → Phase 3,
  DC-15 → Phase 3(측정), DC-12 → Phase 5, DC-13·DC-14·DC-16 → Phase 9

진입 기준: 사용자 요청(2026-11-26).
완료 기준: Phase 1을 막는 결정이 확정되고 네 문서가 서로 맞는다. — 충족 (2026-11-29)

Files:
- `docs/router/REQUIREMENTS.md` (added)
- `docs/router/DESIGN.md` (added)
- `docs/router/IMPLEMENT.md` (added)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (added)

## Phase 1 — 스파이크: 위험한 가정 확인: done

Refs: RQ-3, RQ-9, RQ-10, DC-5, DC-6, DC-7, DC-9, DC-10, DC-19

진입 기준: Phase 0 완료.

- [x] context 전달(DC-19): `createContext`는 서버 렌더에서 실패해 탈락. 라우트 id key + render 스택은 첫 빌드·이동·서버 렌더·
  hydration에서 정확, 늦은 마운트는 `mountReadyCallback` fallback(첫 render는 context 없음). 두 코어 같음 — DESIGN §17
- [x] alias 가정: 브라우저(Vite 개발 서버, `vite build`)는 닿음. `ssrLoadModule`·Vitest 기본값은 닿지 않아 두 코어가 섞임 →
  플러그인 `ssr.noExternal`, Vitest `server.deps.inline` 안내로 설계 수정(DESIGN §8·§10.2)
- [x] `useRenew()` 기반 읽기 함수: `mount`·`lmount`에서 동작, `mountCallback` 구독으로 서버 구독 0개, 언마운트 때 해제(8 → 6 → 4)
- [x] DC-7: params만 바뀔 때 `Cat` setup 1회 유지·새 props, keyed 자식만 다시 마운트, 서버 렌더·hydration과 일치
- [x] `deferRender` 커밋: 두 코어에서 sync와 같은 최종 DOM. DC-9는 정확성 근거만 얻었고 결정은 Phase 3 진입 때 한다
- [x] DC-19 확정 (사용자, 2026-11-29): 후보 A(라우터만, 코어 무변경). 후보 B는 후속 과제
- 스파이크 코드는 scratch에만 두었다(저장소에 넣지 않음). 확정된 DC-6·DC-7은 가정대로 동작했다.

완료 기준 충족 (2026-11-29).

Files:
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)

기본 테스트: 스파이크마다 base·concurrent 실행 결과를 기록한다.
완료 기준: 위 다섯 항목의 결과가 DESIGN에 있고, 가정이 틀린 항목은 설계를 고쳤다.

## Phase 2 — 패키지 골격, 경로·매칭: done

Refs: RQ-1, RQ-2, RQ-15, DC-1, DC-3

진입 기준: Phase 1 완료.

- [x] `packages/router/` workspace 패키지 `@lithent/router` 0.1.0: vite(lib ES·CJS, `vite-plugin-dts` + `.d.cts`)·tsconfig·vitest
  (`LITHENT_CORE=concurrent` alias, test 패키지와 같은 구성), `typecheck` 스크립트. 발행 설정 전까지 `"private": true`(Phase 7에서 뗀다)
- [x] workspace 등록: `pnpm-workspace.yaml`, `pnpm-lock.yaml` importer 항목을 직접 추가(`lithentVite`와 같은 형태)한 뒤
  `--frozen-lockfile` 설치. 루트 vitest `exclude`에 `**/packages/router/**`(루트 실행이 이 패키지 테스트를 다른 설정으로 모으지 않게)
- [x] 경로 유틸 `src/path.ts`: `parsePath`·`createPath`·`resolvePath`(상대·절대)·`stripBasename`·`joinPaths`·`normalizePathname`
- [x] 매칭 `src/match.ts`: 가지 펼치기, 선택 세그먼트 확장, 점수 순위(DESIGN §4), 세그먼트별 디코딩(`%2F` 보존, 잘못된 인코딩은
  원문), 대소문자, `basename`, 공유 params. 공개 API `matchRoutes`·`matchPath`·`resolvePath`·`createPath`·`parsePath`(RR과 같은 이름).
  React Router(MIT) 출처 주석
- [x] 테스트 45개(`match.test.ts`·`path.test.ts`): RR 순위 표 14개 경로, 템플릿 `blog/:slug` 대 `:category/:recipe`, 형제 동점,
  점수 가중치, 중첩·index·pathless, 공유 params, 불변 조건 두 가지, 선택·splat·끝 `/`·대소문자·디코딩·basename, `matchPath`
- 처음 실패 두 건은 테스트 기대값이 틀렸다(구현은 RR과 같음): `/a?/b?` 펼친 순서, basename `/app/`에 대한 `/app`(RR도 `null`).
  → Phase 3의 `createBrowserRouter`에서 basename 끝 `/`를 정리한다
- 크기 기록(DC-15 참고): 매칭·경로만 esbuild minify 4,194B, gzip 1,879B, brotli 1,753B(저장소 `size` 기준과 같은 brotli)
- 결과 (2026-11-29): 패키지 테스트 base 45 / concurrent 45 통과, `typecheck`·`build` 통과. `pnpm test:dual` 통과 — base 511,
  concurrent 390 + helper 8, 위성(base) helper 51·devHelper 12·ftags 10·ssr 30·element 86(+3 skip)·test 24(+1 skip),
  위성(concurrent) helper 51·devHelper 12·ftags 10·ssr 30·element 89·test 25. 코어 소스(`src/`, `lithentConcurrent/src/`) diff 0줄

완료 기준 충족 (2026-11-29).

Files:
- `packages/router/package.json` (added)
- `packages/router/tsconfig.json` (added)
- `packages/router/vite.config.ts` (added)
- `packages/router/src/index.ts` (added)
- `packages/router/src/types.ts` (added)
- `packages/router/src/path.ts` (added)
- `packages/router/src/match.ts` (added)
- `packages/router/src/tests/match.test.ts` (added)
- `packages/router/src/tests/path.test.ts` (added)
- `pnpm-workspace.yaml` (modified)
- `pnpm-lock.yaml` (modified)
- `vite.config.js` (modified)
- `docs/router/IMPLEMENT.md` (modified)

기본 테스트: `pnpm --filter @lithent/router test` (두 코어), 기존 `pnpm test:dual` 변화 없음.
완료 기준: 매칭 테스트 통과, 코어 소스 diff 없음.

## Phase 3 — 브라우저 라우터: done

Refs: RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, RQ-8, RQ-10, RQ-14, RQ-17, DC-5, DC-6, DC-7, DC-8, DC-9, DC-11, DC-15, DC-18, DC-19, DC-20

진입 기준: Phase 2 완료, DC-11(2026-12-01 확정 `ErrorBoundary`)·DC-18(2026-12-01 확정 `<ScrollRestoration>`) 확정, `lithent` 1.27.0 병합(2026-12-01 `acdc5e2`). — 충족

- [x] history(browser·memory), 상태와 `subscribe`, 이동 순서(DESIGN §5.2): lazy·loader 병렬, 재실행 기준, 중단, redirect 연쇄 상한
  (2026-12-01, `src/history.ts`·`src/router.ts`). redirect는 RR처럼 PUSH면 push(DESIGN §5.2 고침). 첫 로드에 loader가 있으면
  `initialized: false`로 시작(`hydrationData`가 있으면 loader 없이 바로 true). 상태의 `location`은 RR처럼 basename을 포함한다
- [x] `basename` 정리: 앞 `/` 하나, 끝 `/` 제거(Phase 2에서 `matchRoutes`는 RR처럼 basename을 그대로 쓴다는 것을 확인). 루트 href는 basename 그대로(`/app`)
- [x] 오류 배정, 404, 기본 오류 화면, `redirect`·`data`·`isRouteErrorResponse` (2026-12-01: 가장 가까운 `ErrorBoundary` 라우트 또는 루트,
  매치 없음은 루트에 404 `ErrorResponse`, `data()` 반환·throw, Response 본문 JSON/텍스트, 어디에도 `ErrorBoundary`가 없으면 기본 오류 화면)
- 라우터 핵심 테스트 `src/tests/router.test.ts` 22개(첫 로드·hydration 데이터·id, 이동·재실행 기준·중단·hash·POP·상대 경로·state,
  redirect·연쇄 상한·오류 배정·`data()`·404, lazy 병렬·실패, basename·브라우저 history·dispose), 두 코어 통과. 패키지 전체 67개
- 첫 로드 loader 대기 중 그릴 것: **DC-21 확정(2026-12-01) — RR처럼 라우트의 `HydrateFallback`**. 컴포넌트 단계에서 구현
- 컴포넌트 단계에서 정리할 것: 라우트 `Component` 타입(`TagFunction`은 props 타입이 있는 `mount<RouteProps<…>>`를 받지 못한다)
- [x] render 오류(DC-11, DESIGN §7.4): `Outlet`이 `ErrorBoundary`가 있는 라우트의 요소를 `lithent/helper` `<ErrorBoundary>`로 감싸고
  라우트의 `ErrorBoundary`를 fallback으로 그린다. 루트는 기본 오류 화면으로 감싼다. 이동 뒤(새 라우트 요소를 넘긴 다음) `reset`.
  props 타입 `RouteErrorBoundaryProps`. `package.json` peer `lithent` ≥ 1.27.0. 테스트: `experiments/error-boundary/router-pattern-1.27.test.tsx`의
  10개 시나리오를 실제 라우터로(두 코어) — 2026-12-01 `components.test.tsx`에 9개(라우트 밖 오류 포함) 이식, 두 코어 통과.
  peer 범위는 Phase 7(배포 연결)에서 `package.json`에 반영한다
- [x] `RouterProvider`(브라우저 문서당 하나, 두 번째 마운트는 오류), `Outlet`, `Link`, `NavLink`, 라우트 props `{ loaderData, params, matches }`,
  `ErrorBoundary` props `{ error, params }`, 읽기 함수 `useParams`·`useLocation`·`useNavigation`·`useMatches`·`useRouteLoaderData(id)`·
  `useSearchParams`·`useNavigate`(DESIGN §6). `useLoaderData`·`useRouteError`는 만들지 않는다(DC-6 고침)
- [x] 우선순위 `auto`·`sync`·`deferred`(DESIGN §8) — 2026-12-01: `sync`는 두 코어에서 다음 마이크로태스크에 새 화면, `auto`·`deferred`는
  concurrent에서 낮은 우선순위(다음 마이크로태스크엔 이전 화면, `whenIdle` 뒤 새 화면), base에서는 바로 — 테스트 2개
- [x] `<ScrollRestoration getKey?>`(DC-18, DESIGN §6.4): 없으면 스크롤 불변. 있으면 `history.scrollRestoration='manual'`, 이동 직전·`pagehide`에
  위치 저장(`sessionStorage`, 못 쓰면 메모리), 커밋 뒤 PUSH·REPLACE 맨 위/hash 요소/`preventScrollReset`, POP 복원, 첫 로드 복원, 두 코어 테스트
  — 2026-12-01 `src/scroll.ts`, 테스트 6개 두 코어 통과. 스크롤은 라우트와 같은 커밋 뒤 마이크로태스크에서 한다(트리에서 새 페이지보다
  앞에 놓여도 hash 요소를 찾도록)
- [x] 크기 측정 → DC-15 확정 — 측정(2026-12-01, esbuild 0.17.6 minify, `lithent`·`lithent/helper` 외부): 보통 앱 조합(브라우저 라우터·
  컴포넌트·읽기 함수·`ScrollRestoration`·`redirect`·`data`) min 16,102B / gzip 6,752B / brotli 6,150B, 전부 gzip 7,197B. 모듈별 min:
  router 4,073 · match 3,117 · components 2,826 · hooks 1,323 · scroll 1,176 · history 1,058 · path 1,022 · context 906 · errors 810.
  배포 파일이 한 파일이고 최상위 `mount()`·`new WeakMap()`이 부수 효과로 보여, 매칭만 가져와도 gzip 4,098B가 된다. 제안 예산 4.0KB를
  넘어 사용자에게 물었다 → **B: 크기 작업 뒤 결과로 예산**(2026-12-01). 크기 작업 뒤: 보통 앱 gzip **6,337B**(−415B), 전부 6,781B,
  매칭만 1,748B, 핵심만 4,288B(DESIGN §14.1 표). **DC-15 확정(사용자): 보통 앱 조합 brotli 6,000B**(지금 5,804B). 검사는 Phase 7
- [x] 테스트: `lithent/test`로 컴포넌트 테스트, 연속 이동·중단, 대기 중 이전 화면 유지, params만 바뀔 때 인스턴스 유지·props 갱신과 keyed 자식 초기화(DC-7), `lmount` 읽기 함수
  (2026-12-01: 코어 `render` + jsdom으로 작성 — `lithent/test`를 쓰지 않은 것은 라우터가 마운트·구독 순서를 직접 보아야 해서다)
- [x] RQ-17 테스트: 읽기 함수마다 첫 빌드와 **업데이트 중 늦은 마운트**(`{open && <Panel />}`, 이미 있는 하위 라우트 뒤에 붙는 순서 포함)에서
  첫 render 값이 정확한지. 늦게 마운트된 `Outlet`은 같은 갱신 안에서(다음 매크로태스크 전에) 채워지는지
- [x] DC-20 테스트: 두 번째 `RouterProvider` 마운트는 원인과 대안을 말하는 오류, 앞의 것을 정리한 뒤에는 마운트된다
- 결과 (2026-12-01): 패키지 테스트 97개(매칭·경로 45, 라우터 핵심 22, 컴포넌트 24, 스크롤 6) 두 코어 통과, `tsc --noEmit` 통과.
  코어 소스(`src/`, `lithentConcurrent/src/`) diff 없음(RQ-14). `path.ts`·`path.test.ts`·`match.test.ts`의 변경은 prettier 줄바꿈뿐이고,
  `match.ts`는 오류 메시지 하나만 줄였다.
- 진행 중 고친 설계: redirect는 RR처럼 PUSH면 push(DESIGN §5.2), 라우트 컴포넌트 타입은 `RouteComponent`(props 타입이 있는 `mount<…>`를
  받음), 상태의 `location`은 RR처럼 basename 포함. 새 결정: DC-21(`HydrateFallback`), DC-15 숫자.
- 다음 단계로 넘긴 것: SSR·hydration에서의 읽기 함수·오류 화면·`ScrollRestoration` 인라인 스크립트(Phase 4), peer `lithent` ≥ 1.27.0과
  크기 검사(Phase 7).

기본 테스트: 패키지 테스트 두 코어, `pnpm test:dual` 변화 없음.
완료 기준: RQ-3~RQ-8, RQ-10, RQ-17 테스트 통과, 크기 예산 확정. — 충족 (2026-12-01)

Files:
- `packages/router/src/router.ts` (added)
- `packages/router/src/history.ts` (added)
- `packages/router/src/errors.ts` (added)
- `packages/router/src/context.ts` (added)
- `packages/router/src/hooks.ts` (added)
- `packages/router/src/components.tsx` (added)
- `packages/router/src/scroll.ts` (added)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/match.ts` (modified)
- `packages/router/src/path.ts` (modified)
- `packages/router/src/tests/router.test.ts` (added)
- `packages/router/src/tests/components.test.tsx` (added)
- `packages/router/src/tests/scroll.test.tsx` (added)
- `packages/router/src/tests/match.test.ts` (modified)
- `packages/router/src/tests/path.test.ts` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)

## Phase 4 — SSR·hydration: done

Refs: RQ-9, RQ-17, DC-4, DC-10

진입 기준: Phase 3 완료.

- [x] `createStaticHandler(routes, { basename }).query(request)`: 매칭, loader, redirect → `Response`(앱 안 경로는 basename을 붙인
  `Location`), 상태 코드(200 / 배정된 오류의 status / 500, 매치 없음 404). 서버 진입점 `src/server.tsx` → `@lithent/router/server`
  (빌드 entry 두 개, 공유 chunk, `package.json` `exports["./server"]`)
- [x] `StaticRouterProvider`(요청 하나의 context를 props로만 — DC-10, 전역 없음), `serializeHydrationData`(`<` `>` `&` U+2028 U+2029
  이스케이프, `ErrorResponse`·`Error`의 종류 유지, 운영(`NODE_ENV=production`)에서 `Error` 메시지 숨김)
- [x] 클라이언트 `hydrationData`(오류는 `ErrorResponse`·`Error`로 되살림), `router.ready()`(lazy만), hydration에서 loader 미실행
- [x] `ScrollRestoration` 서버 렌더 인라인 스크립트와 `nonce`(DC-18 남은 부분, 2026-12-01 사용자 A): 서버 데이터로 시작한 라우터에서만.
  스크립트 본문은 서버에서만 만든다(`server.tsx`가 정적 라우터에 등록) — 브라우저는 hydration 때 같은 `<script nonce>`를 내용 없이 그리고,
  hydration은 짝 없는 내용(이미 실행된 본문)을 그대로 둔다. 본문이 브라우저 번들에 들어가지 않는다
- [x] 서버 렌더 중 render 오류 → 오류 화면과 응답 status 500(DESIGN §7.4): 정적 라우터가 helper `<ErrorBoundary>`의 `onError`로 status를 올린다
- [x] 테스트: 동시 요청 두 개가 겹쳐도 각자 데이터만 렌더, `</script>` 포함 데이터, hydration 뒤 첫 이동에서만 loader 실행,
  서버 렌더·hydration에서 읽기 함수의 첫 render 값(RQ-17) — `src/tests/server.test.tsx` 11개
- 함께 고친 것: 브라우저 라우터의 loader redirect도 `/`로 시작하는 앱 경로에 basename을 붙인다(RR과 같음 — 전에는 basename 밖으로 나갔다).
  테스트 1개. redirect 처리·loader 실행·결과 모으기·404를 모듈 수준 함수로 꺼내 서버와 브라우저가 같이 쓴다
- 크기(DC-15, 보통 앱 조합 brotli): Phase 3 끝 5,804B → **5,999B**(예산 6,000B, 여유 1B). 브라우저 번들에 들어간 것: hydration 오류 되살리기,
  redirect basename, 스크롤 스크립트 hydration 처리, 서버 render 오류 연결. 맞추려고 오류 메시지 넷을 더 줄였다(RouterProvider 중복,
  redirect 반복, 라우트 id 중복, index 자식). 남은 단계(Phase 5·6·7)는 빌드·서버 쪽이라 브라우저 번들에 거의 더하지 않는다
- 결과 (2026-12-01): 패키지 테스트 109개(+서버 11, +redirect basename 1) 두 코어 통과, `tsc --noEmit` 통과. `lithent/ssr`는 바꾸지 않았다.

기본 테스트: 패키지 테스트 두 코어, `lithent/ssr` 테스트 변화 없음.
완료 기준: RQ-9·RQ-17(서버 렌더·hydration) 테스트 통과. — 충족 (2026-12-01)

Files:
- `packages/router/src/server.tsx` (added)
- `packages/router/src/tests/server.test.tsx` (added)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/context.ts` (modified)
- `packages/router/src/scroll.ts` (modified)
- `packages/router/src/tests/router.test.ts` (modified)
- `packages/router/src/tests/components.test.tsx` (modified)
- `packages/router/vite.config.ts` (modified)
- `packages/router/package.json` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 5 — config 헬퍼 + Vite 플러그인: done

Refs: RQ-11, DC-2, DC-12

진입 기준: Phase 4 완료, DC-12 확정. — 충족(DC-12 2026-12-01 `src`)

- [x] `@lithent/router/routes`(`src/routes.ts`): `route`·`index`·`layout`·`prefix`(RR 이름·인자, `prefix`는 index를 index로 두고
  layout은 children으로 넘김), `RouteConfig`·`RouteConfigEntry` 타입. 라우트 id 규칙: 항목의 `id`, 없으면 `appDirectory` 기준
  파일 경로에서 확장자를 뺀 값, 루트는 `root`
- [x] `@lithent/router/vite`(`src/vite.ts`, 기본 export가 플러그인): `routes.ts`를 `runnerImport`로 실행(앱 `resolve.alias` 전달),
  가상 모듈 `virtual:lithent-router/routes`(루트 아래 children, 모든 모듈 `lazy`), 클라이언트 빌드에서 `lithent-router-manifest.json`
  (라우트 id → `{ file, imports(전이), css }`), 개발 서버에서 `routes.ts` 변경·라우트 파일 추가/삭제 → 전체 새로고침,
  `ssr.noExternal`과 Vitest `test.server.deps.inline`에 `@lithent/router`
- [x] 서버 `routeAssets(manifest, context, base)`(`@lithent/router/server`): 매치된 라우트의 `{ modules, styles }` — preload·CSS 링크용
- [x] DESIGN §8의 남은 확인: 플러그인 `config` 훅이 넣은 Vitest `server.deps.inline`이 적용된다(Vitest 4.1.12, 작은 실험으로
  플러그인 없으면 base, 있으면 alias한 코어). 그래서 플러그인이 함께 넣는다
- [x] 패키지: 빌드 entry `routes`·`vite` 추가(`vite`·`node:` 외부, `output.exports: 'named'`), `exports["./routes"]`·`["./vite"]`,
  `vite`는 선택 peer(`^8.0.0`)와 dev 의존성(`pnpm-lock.yaml` 3줄)
- [x] 테스트 `src/tests/vite.test.ts` 5개(node 환경): 헬퍼 결과 형식, 임시 디렉토리 픽스처를 클라이언트 `vite build` → 라우트마다
  chunk 5개(루트 포함)·manifest(공유 chunk가 두 라우트의 `imports`에, CSS) → SSR `vite build` 결과를 import해 `createStaticHandler`로
  loader 실행·`routeAssets`, 손으로 만든 규칙 함수를 섞은 `routes.ts`, 개발 서버에서 `routes.ts` 수정 → `full-reload`와 새 라우트
- 음성 대조: CSS 수집·전이 import 수집·새로고침 전송·Vitest inline을 하나씩 깨뜨리면 해당 테스트가 실패한다
- 결과 (2026-12-01): 패키지 테스트 114개 두 코어 통과, `tsc --noEmit`·eslint 통과, `pnpm test:toolchain` 변화 없음(250개 통과).
  브라우저 번들 크기 그대로(보통 앱 조합 brotli 5,999B).

기본 테스트: 패키지 테스트, `pnpm test:toolchain` 변화 없음.
완료 기준: RQ-11 테스트 통과. — 충족 (2026-12-01, 수동 확인 M-5는 Phase 9 템플릿에서)

Files:
- `packages/router/src/routes.ts` (added)
- `packages/router/src/vite.ts` (added)
- `packages/router/src/tests/vite.test.ts` (added)
- `packages/router/src/server.tsx` (modified)
- `packages/router/vite.config.ts` (modified)
- `packages/router/package.json` (modified)
- `pnpm-lock.yaml` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 6 — `flatRoutes()`: done

Refs: RQ-12, DC-2, DC-22

진입 기준: Phase 5 완료. — 충족 (2026-12-01)

- [x] `flatRoutesFromFiles`(순수 함수, `src/flat-routes.ts`)와 `flatRoutes`(fs, `src/fs-routes.ts` → `@lithent/router/fs-routes`).
  RR 8.5.3 `@react-router/fs-routes` 구현(npm 패키지)을 읽고 단계·순서를 그대로 옮겼다. 앱 디렉토리는 플러그인이 넣는 전역,
  `ignoredRouteFiles`는 Node `path.matchesGlob`(런타임 의존성 없음, RQ-15). DESIGN §11
- [x] 테스트 `src/tests/fs-routes.test.ts` 11개: DESIGN §11 표 전체, 여러 단계 중첩과 `_` 탈출, `[ ]` 이스케이프·선택 세그먼트,
  폴더(`route` → `index`, 다른 파일 무시, 확장자 순서), `ignoredRouteFiles`·점 파일, `rootDirectory`, 충돌(id·URL, 앞의 것 사용,
  경고), 라우트 모듈만 라우트(DC-22: CSS·JSON·확장자 없는 파일, `about.css` + `about.tsx`), 플러그인 밖 호출 오류, 만든 경로를
  라우터가 RR처럼 매칭(RR `matchRoutes`로도 확인)
- [x] 플러그인 보강(`src/vite.ts`): `routes.ts`가 가져오는 파일 변경도 새로고침, 앱 디렉토리 안 파일 추가·삭제 시 `routes.ts`를
  다시 실행해 라우트가 바뀌면 새로고침, 편집 중 `routes.ts` 오류를 오류 화면으로(전에는 처리되지 않은 reject로 개발 서버가 멈출
  수 있었다), 다시 실행 직렬화. 테스트 1개(`flatRoutes()`와 손으로 쓴 라우트 섞기, 파일 추가 → 새 라우트, 관계없는 파일 → 새로고침
  없음, 가져오는 파일 수정, `routes.ts` 오류 → 고침)
- [x] 패키지: 빌드 entry `fs-routes`, `exports["./fs-routes"]`
- [x] RR과 같은 결과 확인(차등 검사, [experiments/flat-routes-diff](../../experiments/flat-routes-diff/README.md)): RR 8.5.3 구현과
  무작위 라우트 폴더 40,000개 — config(id·파일·경로·index·중첩·순서), 충돌 경고 수, 오류 메시지가 모두 같다. 여기서 찾아 고친 것 1개
  (`route`·`index`가 함께 있는 폴더의 쓸 수 없는 이름 → RR과 같은 오류 문구)
- 음성 대조: `_` 탈출 규칙, 부모 판정(`.`·`/`), 폴더 `index` 대체, 새 파일 새로고침, 가져오는 파일 감시를 하나씩 깨뜨리면 해당 테스트가
  실패한다. 차등 검사도 `_` 탈출·id 길이 순서·폴더 정렬을 깨뜨린 사본을 처음 몇 번 안에 잡는다
- 시험 중 알게 된 것: 파일 감시(chokidar)는 같은 파일의 두 번째 변경을 50ms 안에는 버린다. 사람이 저장하는 속도에서는 문제가 없고,
  테스트는 고친 내용을 100ms 뒤에 저장한다
- 결과 (2026-12-01): 패키지 테스트 126개(+12) 두 코어 통과, `tsc --noEmit`·eslint 통과, `pnpm test:toolchain` 변화 없음(250개).
  브라우저 번들 크기 그대로(5,999B). `dist/fs-routes.cjs`도 실행 확인.
- [x] **DC-22 확정: B**(사용자 "추천안으로 해줘") — routes 폴더 바로 아래 파일은 라우트 모듈만 라우트(RQ-12 예외 한 줄). 차등 검사는
  RR 쪽에서 모듈이 아닌 파일을 뺀 폴더로 실행: 40,000개 같음(빼지 않으면 처음 실행에서 다름 — 규칙이 실제로 다르게 동작함을 확인)

기본 테스트: 패키지 테스트.
완료 기준: RQ-12 테스트 통과. — 충족 (2026-12-01, 수동 확인 M-6은 Phase 9에서)

Files:
- `packages/router/src/flat-routes.ts` (added)
- `packages/router/src/fs-routes.ts` (added)
- `packages/router/src/tests/fs-routes.test.ts` (added)
- `docs/router/REQUIREMENTS.md` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/vite.test.ts` (modified)
- `packages/router/vite.config.ts` (modified)
- `packages/router/package.json` (modified)
- `experiments/flat-routes-diff/README.md` (added)
- `experiments/flat-routes-diff/harness.mjs` (added)
- `experiments/flat-routes-diff/setup.sh` (added)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 7 — 배포 연결: done

Refs: RQ-14, RQ-15, DC-3, DC-15

진입 기준: Phase 6 완료. — 충족 (2026-12-01)

- [x] workspace(Phase 2에서 이미 `pnpm-workspace.yaml`), 루트 `build:router`를 `build:sequence` 끝에, `build:parallel`에서 제외,
  `test:router`(두 코어)를 `test:dual`에 연결 — CI "Both cores and satellites"에서 라우터 테스트가 두 코어로 돈다
- [x] 패키지: `exports` 5개 진입점(`.`·`/server`·`/routes`·`/fs-routes`·`/vite`, import·require·타입), `files`, peer `lithent ^1.27.0`
  (helper `ErrorBoundary`), `vite ^8.0.0` 선택 peer, `private` 해제, 패키지 README(데이터 모드·프레임워크 모드·SSR·진입점 표)
- [x] `.github/release-policy.json`에 `@lithent/router`(baseline 0.1.0 — 버전과 같아 자동 발행되지 않음, `release:plan`에서
  `bootstrap-baseline` 확인). `scripts/verify-release.mjs`에 라우터 설치 소비자 검사: 5개 진입점 ESM·CJS 같은 export, 설치된
  `lithent`(peer)로 서버 렌더·404·hydration 데이터, CJS로도 서버 렌더와 legacy main, 헬퍼·`flatRoutes`·플러그인, Node16·NodeNext
  ESM·CJS 선언(`skipLibCheck: false`), README 데이터 모드 예제 TSX 컴파일. CI 단계 이름 "Nine packed package consumers"
- [x] 여기서 찾아 고친 것: `@lithent/router/vite`의 CommonJS 선언(`vite.d.cts`)이 ESM 전용 `vite`를 그냥 import해 Node16·NodeNext CJS에서
  TS1479. `emitDeclarationFormats`의 `esmTypeImports: ['vite']`(`@lithent/lithent-vite`와 같은 방법)로 `resolution-mode: import`.
  고치기 전 선언으로 되돌리면 새 검사가 TS1479로 실패한다(음성 대조)
- [x] 크기 예산 검사(DC-15): `scripts/size-report.js`가 보통 앱 조합을 esbuild로 묶어(`lithent` 외부) brotli ≤ 6,000B를 검사.
  5,999B / 6,000B — 앞의 측정(esbuild 0.17.6)과 같다(0.28.2도 같음). esbuild를 루트 dev 의존성에 넣었다(이미 잠금 파일에 있던 0.28.2)
- [x] 신뢰 발행: 새 패키지라 npm에 아직 없다. 첫 발행 방식과 Trusted Publisher 연결은 Phase 12 진입 결정으로 넘겼다(RELEASING에 한 줄)
- 결과 (2026-12-01, Node 22.23 컨테이너): `pnpm build:sequence`, `pnpm test:dual`(라우터 두 코어 126개씩 포함), `pnpm test:toolchain`,
  release 스크립트 테스트 50개, 신뢰성 mutation 대조 44개 모두 검출, `pnpm verify:release` ALL PASS(9개 패키지), `release:plan`(라우터
  `bootstrap-baseline`, 발행 0), `pnpm size` 통과. Node 22라 `test:ci`와 mutation 대조는 `--experimental-test-isolation=none`으로
  돌렸다(RELEASING에 적힌 방법). 경고 하나: 루트 `package.json`(lithent의 소스 경로)이 바뀌어 plan이 "lithent 소스 변경, 이 버전은
  발행 안 함"을 알린다 — 스크립트·dev 의존성만 바뀌어 발행할 필요는 없다

기본 테스트: `pnpm build`, `pnpm size`(코어 변화 없음), `pnpm verify:release`.
완료 기준: 설치 소비자 검사 통과, 크기 예산 안. — 충족 (2026-12-01)

Files:
- `package.json` (modified)
- `pnpm-lock.yaml` (modified)
- `packages/router/package.json` (modified)
- `packages/router/vite.config.ts` (modified)
- `packages/router/README.md` (added)
- `.github/release-policy.json` (modified)
- `.github/workflows/ci.yml` (modified)
- `scripts/verify-release.mjs` (modified)
- `scripts/size-report.js` (modified)
- `CONTRIBUTING.md` (modified)
- `RELEASING.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 8 — Test Hardening: done

Refs: RQ-1, RQ-2, RQ-4, RQ-5, RQ-6, RQ-7, RQ-9, RQ-12, RQ-17

진입 기준: Phase 7 완료. — 충족 (2026-12-01)

- [x] 경계 사례 `src/tests/edge.test.tsx` 18개(두 코어): 인코딩된 params(`%2F`는 한 param 안), 끝 `/`와 상대 경로, `basename` 경계·대소문자,
  같은 URL 이동(REPLACE, loader 전부), hash(새·같은 hash는 loader 없이, hash 지우기는 loader), 빠른 연속 이동 3번(순서 뒤바뀐 완료에도
  마지막만 커밋, 앞의 둘 abort), 첫 로드 중 이동, 자기 자신으로 redirect(오류로 멈춤), Error가 아닌 값 throw(loader: 문자열·객체·`null`,
  render: 문자열·객체), loader `undefined`(다음 이동에서 유지, SSR·`serializeHydrationData`·hydration에서 loader 없이 같은 화면),
  이동 중 `RouterProvider` 언마운트(오류 없음), 언마운트되면서 이동하는 페이지(새 이동이 이김), 현재 주소로 가는 `Link`(REPLACE),
  setup과 mount 사이에 시작된 이동을 읽기 함수가 따라잡음
- [x] 여기서 찾아 고친 것 (RR 8.5.3 소스와 대조):
  - **버그**: loader가 실패해 데이터가 없는 라우트 아래 다른 자식으로 가면 그 라우트 loader를 다시 부르지 않고 데이터 없이 그렸다.
    RR `isNewLoader`처럼 데이터가 없는 라우트는 늘 다시 부른다. 이 조건이 새 라우트·첫 로드도 덮어 규칙이 짧아졌다(크기 5,999B → 5,978B)
  - hash 규칙을 RR `isHashChangeOnly`에 맞춤: 같은 hash로 다시 가면 loader 없이, hash를 지우면 loader 실행(전에는 반대였다)
  - 같은 URL 이동은 `navigate()`도 REPLACE로 둔다 — RR은 `Link`만 REPLACE, `navigate()`는 PUSH. 기록이 늘지 않는 쪽으로 남기고
    DESIGN §5.2에 RR과 다른 점으로 적었다
- [x] 음성 대조 `packages/router/scripts/check-mutations.mjs`(`check:mutations`): 12개 — 순위, 중단, hydration loader 미실행(DC-4),
  요청별 데이터(DC-10), `flatRoutes` `_` 탈출, hash 규칙, 데이터 없는 라우트 재실행, 같은 URL REPLACE, redirect basename, 읽기 함수
  따라잡기(RQ-17), `RouterProvider` 하나(DC-20), 이동 뒤 render 오류 해제(DC-11). 처음 실행에서 읽기 함수 따라잡기를 지워도 실패하는
  테스트가 없어 테스트를 하나 더했다. 이후 **base·concurrent 두 코어 모두 12/12 검출**. 깨끗한 `src/`에서만 돌고 끝나면 되돌린다
- 결과 (2026-12-01): 패키지 테스트 144개(+18) 두 코어 통과, `tsc --noEmit`·eslint 통과, `pnpm size` 5,978B / 6,000B.

기본 테스트: 패키지 테스트 두 코어.
완료 기준: 음성 대조가 모두 검출된다. — 충족 (2026-12-01)

Files:
- `packages/router/src/router.ts` (modified)
- `packages/router/src/tests/edge.test.tsx` (added)
- `packages/router/scripts/check-mutations.mjs` (added)
- `packages/router/package.json` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 9 — 템플릿 이전: done

Refs: RQ-13, DC-7, DC-8, DC-13, DC-14, DC-16, DC-17

진입 기준: Phase 8 완료, DC-13·DC-14·DC-16 확정. 템플릿 변경은 이 단계에서 브랜치에만 두고, 병합은 Phase 12의 발행 뒤에 한다(DC-17).

- [x] express: DESIGN §13.1 대응표대로 옮겼다(루트 `Layout`에 `<ScrollRestoration />`, DC-18). 개발 중에는 workspace 링크로
  라우터를 쓴다(의존성 `@lithent/router ^0.1.0`, `lithent ^1.27.0` — 저장소 안에서는 워크스페이스 패키지로 링크된다)
- [x] express 라우트 정의(DC-13 확정 2026-12-02): `src/routes.ts`는 `flatRoutes()`, 손으로 적는 `index`·`route` 방식은 같은 파일 주석
  (주석만 바꾸면 동작, 라우트 id 같음 — 바꾼 사본을 빌드해 같은 manifest id와 상태 코드 확인). 템플릿 README "Routes" 절(파일 이름 표,
  손으로 적기, 섞기)
- [x] 가상 모듈 타입: `virtual:lithent-router/routes`의 선언이 패키지에 없었다(2026-12-02 발견). `@lithent/router/virtual`
  (패키지 루트 `virtual.d.ts`, 타입만, `/// <reference types="@lithent/router/virtual" />`)을 넣고 설치 소비자 검사에 더했다
- [x] `@lithent/router/node`(DC-16 확정 2026-12-02): `toRequest`·`sendResponse`, 테스트 5개, 빌드 entry·`exports`, 설치 소비자 검사
  (진입점 6개, `node:http` 서버 렌더). DESIGN §9.3
- [x] basic(DC-14 확정 2026-12-02): data mode `src/router.ts`, 파일·라우트 id는 express와 같게(DESIGN §13.2). 프레임워크 모드는
  `vite.config.js`·`src/routes.ts`·`src/router.ts` 주석 — 푼 사본을 빌드해 Chromium에서 이동·404·상태 초기화 확인. 템플릿 README
  "Framework mode" 절
- [x] `scripts/check-scaffold.mjs`: 템플릿의 `build` 스크립트(브라우저+서버), 빌드마다 코어가 하나인지(서버 빌드는 모듈 주석으로),
  상태 코드(페이지 200, 없는 카테고리·레시피·주소 404), 요청 값이 인라인 스크립트를 닫지 않는지, SSR 마크업·CSS. concurrent alias가
  앱 루트에서 `lithent-concurrent`를 찾게 고쳤다(전에는 링크한 helper·라우터가 기본 코어로 돌아가 두 코어가 섞였다). 두 코어 통과
- [x] e2e `e2e/templates.spec.ts`(base 프로젝트, 5개): express 운영 서버 — hydration, 링크, 뒤로·앞으로, 제목, key 단 상태 초기화,
  페이지 모듈을 붙잡아 대기 표시기와 이전 화면 유지, 서버 404 status와 브라우저 안 404(문서 하나); basic(`vite preview`) — 이동,
  상태 초기화, 즐겨찾기, 404. `playwright.config.ts`가 두 템플릿 서버를 띄운다. 500은 라우터 단위 테스트(서버 render 오류 500)로 덮고
  템플릿에는 오류를 내는 페이지가 없어 e2e에서 빼었다
- [x] 함께 한 것: `@lithent/router/node`(DC-16)·`/virtual` 타입, 루트 `Layout`, `nonce="undefined"` 수정, CI 빌드 묶음에
  `packages/router/dist` 추가(템플릿이 실행 중에 라우터를 읽는다), `browser-config` 테스트의 서버 목록
- [x] 이 저장소에서 템플릿을 `dev`로 띄우면 `@lithent/lithent-vite` HMR이 링크된 라우터 빌드 파일을 감싸 hydration이 두 벌
  그리던 문제(npm 설치본은 영향 없음): **DC-23 A**(2026-12-02)로 lithent-vite가 `node_modules`와 프로젝트 루트 밖 파일을 변환하지
  않게 고쳤다(`include`를 주면 루트 밖도). 변환 테스트 1개, 저장소 안 express `dev` hydration 확인, HMR·JSX e2e 22개 통과.
  `@lithent/lithent-vite`는 다음 버전으로 발행해야 한다(Phase 12에서 함께, CHANGELOG Unreleased)
- 결과 (2026-12-02): 라우터 테스트 153개 두 코어 통과, 음성 대조 13/13 두 코어, `pnpm size` 5,981B, `check:scaffold` 두 코어 통과,
  e2e 118개 통과(Chromium, 템플릿 5개 포함), release 스크립트 테스트 50개, `pnpm test:toolchain` 변화 없음, `verify:release` ALL PASS.

기본 테스트: `pnpm check:scaffold`, `pnpm check:scaffold:concurrent`, `pnpm test:e2e`.
완료 기준: RQ-13 통과, 템플릿 README 갱신. — 충족 (2026-12-02; 수동 M-5·M-6은 Phase 11)

Files:
- `createLithent/express/README.md` (modified)
- `createLithent/express/package.json` (modified)
- `createLithent/express/server.js` (modified)
- `createLithent/express/vite.config.js` (modified)
- `createLithent/express/tailwind.config.js` (modified)
- `createLithent/express/src/root.tsx` (added)
- `createLithent/express/src/routes.ts` (added)
- `createLithent/express/src/routes/_index.tsx` (added)
- `createLithent/express/src/routes/$category.tsx` (added)
- `createLithent/express/src/routes/$category_.$recipe.tsx` (added)
- `createLithent/express/src/entry.client.tsx` (added)
- `createLithent/express/src/entry.server.tsx` (added)
- `createLithent/express/src/vite-env.d.ts` (added)
- `createLithent/express/src/components/Header.tsx` (modified)
- `createLithent/express/src/components/NotFound.tsx` (modified)
- `createLithent/express/src/layout.tsx` (deleted)
- `createLithent/express/src/pages/index.tsx` (deleted)
- `createLithent/express/src/pages/index._category.tsx` (deleted)
- `createLithent/express/src/pages/index._category._recipe.tsx` (deleted)
- `createLithent/express/src/base/data.ts` (deleted)
- `createLithent/express/src/base/load.ts` (deleted)
- `createLithent/express/src/base/route.ts` (deleted)
- `createLithent/express/src/base/routeStore.ts` (deleted)
- `createLithent/express/src/base/types/index.ts` (deleted)
- `createLithent/express/src/components/Link.tsx` (deleted)
- `createLithent/express/src/components/Loading.tsx` (deleted)
- `createLithent/express/serverHelper/createMakePage.js` (deleted)
- `createLithent/express/serverHelper/devMakePage.js` (deleted)
- `createLithent/express/serverHelper/helper.js` (deleted)
- `createLithent/express/serverHelper/makePage.js` (deleted)
- `createLithent/express/serverHelper/prodMakePage.js` (deleted)
- `createLithent/express/sortFiles.js` (deleted)
- `createLithent/express/watch-serve.js` (deleted)
- `createLithent/basic/README.md` (modified)
- `createLithent/basic/package.json` (modified)
- `createLithent/basic/vite.config.js` (modified)
- `createLithent/basic/src/index.tsx` (modified)
- `createLithent/basic/src/router.ts` (modified)
- `createLithent/basic/src/root.tsx` (added)
- `createLithent/basic/src/routes.ts` (added)
- `createLithent/basic/src/routes/_index.tsx` (added)
- `createLithent/basic/src/routes/$category.tsx` (added)
- `createLithent/basic/src/routes/$category_.$recipe.tsx` (added)
- `createLithent/basic/src/vite-env.d.ts` (added)
- `createLithent/basic/src/components/Header.tsx` (modified)
- `createLithent/basic/src/components/NotFound.tsx` (modified)
- `createLithent/basic/src/App.tsx` (deleted)
- `createLithent/basic/src/components/Link.tsx` (deleted)
- `createLithent/basic/src/pages/Home.tsx` (deleted)
- `createLithent/basic/src/pages/Category.tsx` (deleted)
- `createLithent/basic/src/pages/RecipeDetail.tsx` (deleted)
- `packages/router/src/node.ts` (added)
- `packages/router/src/tests/node.test.tsx` (added)
- `packages/router/src/tests/layout.test.tsx` (added)
- `packages/router/virtual.d.ts` (added)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/match.ts` (modified)
- `packages/router/src/scroll.ts` (modified)
- `packages/router/src/tests/match.test.ts` (modified)
- `packages/router/src/tests/server.test.tsx` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/package.json` (modified)
- `packages/router/vite.config.ts` (modified)
- `packages/router/README.md` (modified)
- `scripts/check-scaffold.mjs` (modified)
- `scripts/ci-build-artifacts.mjs` (modified)
- `scripts/verify-release.mjs` (modified)
- `scripts/tests/browser-config.test.mjs` (modified)
- `e2e/templates.spec.ts` (added)
- `playwright.config.ts` (modified)
- `pnpm-lock.yaml` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)

## Phase 10 — 문서: done

Refs: RQ-16, RQ-17, DC-2, DC-6, DC-11, DC-20

진입 기준: Phase 9 완료. — 충족 (2026-12-02)

- [x] 문서 사이트 가이드(영어·한국어) 세 쪽, 사이드바 "라우팅" 묶음:
  - `/guide/router`(`lithentDocs/src/pages/Router.tsx`): 두 방식, 설치, data mode 라우트·그리기·라우트 모듈·루트 Layout·
    ErrorBoundary, 링크와 읽기 함수, 이동(이전 화면 유지·취소·같은 주소 replace·ScrollRestoration), 두 코어(priority, 앱 루트에서
    코어 찾기), RR과 다른 점(호출 시점, `useLoaderData`·`useRouteError`가 없는 이유와 대신 쓸 것, 문서당 `RouterProvider` 하나의
    이유·영향·막히는 경우, 같은 주소 replace, 아직 없는 것)
  - `/guide/router-files`(`RouterFiles.tsx`): Vite 플러그인·가상 모듈 타입, `flatRoutes()`와 이름 규칙 목록, 헬퍼, 직접 만든 폴더 규칙
    (TanStack식 깊이 중첩과 RR 폴더 규칙의 차이)과 섞어 쓰기
  - `/guide/router-ssr`(`RouterSsr.tsx`): 루트 Layout, 요청 그리기(status는 그린 뒤, 요청별 데이터, routeAssets), hydration,
    `@lithent/router/node`와 다른 서버, CSP nonce
  - 예시 코드는 템플릿 파일을 `?raw`로 그대로 보여 준다(basic `router.ts`·`index.tsx`·`root.tsx`·`$category.tsx`, express
    `routes.ts`·`root.tsx`·`entry.server.tsx`·`entry.client.tsx`·`server.js`) — 템플릿과 문서가 어긋날 수 없다
- [x] 패키지 README(가이드 링크, RR과 다른 점), CHANGELOG(Unreleased: `@lithent/router` 0.1.0, 템플릿), 에이전트 스킬
  (`skills/lithent/reference/router.md`, `SKILL.md`의 Routing 절과 참고 목록)
- [x] 디렉토리 규칙 예제 `packages/router/examples/feature-routes.ts`(DESIGN §12, 30줄 안팎): 문서가 `?raw`로 보여 주는 바로 그 파일을
  `src/tests/feature-routes.test.ts`가 실행한다 — 결과 config와 매칭, 그리고 문서대로 `routes.ts`에서
  `featureRoutes(fileURLToPath(new URL('.', import.meta.url)))`로 불러 Vite 플러그인이 만든 라우트(테스트 2개, 두 코어)
- 확인: `pnpm build:docs` 통과. Chromium에서 영어·한국어 여섯 쪽이 사이드바·쪽 안 링크로 열리고, 390px·1280px에서 가로 넘침이 없으며
  콘솔 오류 0. 390px에서 이름 규칙 표가 읽기 어려워 목록으로 바꿨다
- 결과 (2026-12-02): 라우터 테스트 155개 두 코어 통과.

기본 테스트: `pnpm build:docs`.
완료 기준: M-7 통과. — 자동 확인으로 충족(2026-12-02); 사람의 M-7 확인은 Phase 11에서 다른 수동 항목과 함께

Files:
- `lithentDocs/src/pages/Router.tsx` (added)
- `lithentDocs/src/pages/Router_ko.tsx` (added)
- `lithentDocs/src/pages/RouterFiles.tsx` (added)
- `lithentDocs/src/pages/RouterFiles_ko.tsx` (added)
- `lithentDocs/src/pages/RouterSsr.tsx` (added)
- `lithentDocs/src/pages/RouterSsr_ko.tsx` (added)
- `lithentDocs/src/components/Layout.tsx` (modified)
- `lithentDocs/src/components/Sidebar.tsx` (modified)
- `packages/router/examples/feature-routes.ts` (added)
- `packages/router/src/tests/feature-routes.test.ts` (added)
- `packages/router/README.md` (modified)
- `skills/lithent/reference/router.md` (added)
- `skills/lithent/SKILL.md` (modified)
- `CHANGELOG.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)

## Phase 11 — Integration Test: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, RQ-8, RQ-9, RQ-10, RQ-11, RQ-12, RQ-13, RQ-14, RQ-15, RQ-16, RQ-17, DC-24, DC-25, DC-26

진입 기준: Phase 10 완료. — 충족 (2026-12-02)

- [x] `pnpm build`, `pnpm test:dual`, `pnpm test:toolchain`, 라우터 패키지 두 코어, `pnpm size`, `pnpm verify:release`, `pnpm test:ci`
  (2026-12-03, Node 22.23.5):
  - `pnpm build` 통과(기존 eslint 경고 1개)
  - `test:dual`: base 617, concurrent 406, 위성, 라우터 155 × 두 코어 통과
  - `test:toolchain`: 38 / 6 / 6 / 194 / 7 통과
  - `size`: base 4,845/4,900B, concurrent 6,974/9,000B, element 968/1,000B, router 5,981/6,000B
  - `test:ci`: 50/50(이 컨테이너의 Node 22는 `--experimental-test-isolation=none`)
  - `verify:release`: 패키지 9개 모두 통과. 릴리스 계획: 발행 대상 0, 라우터는 `bootstrap-baseline`
  - reliability mutation 검사 통과, 라우터 `check:mutations` 13/13 × 두 코어
- [x] `check:scaffold` 두 코어(각 11 ok), `test:e2e` Chromium 118 통과, `verify:concurrent` 통과. Firefox·WebKit은 이 환경에 없어 돌리지 않음
- [x] MANUAL M-1~M-7, M-9 — Chromium 스크립트 [manual-checks/](./manual-checks/README.md), 결과는
  [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md):
  - 통과: M-1(13/13 × 두 코어), M-2·M-3·M-9(29/29 × 두 코어), M-6(66/66, 음성 대조 실패 확인)
  - M-7: 자동 확인 유지(문서·템플릿 변경 없음), 사람 확인 남음. M-2의 Cmd+클릭은 macOS 사람 확인 남음
  - 일부 실패: M-5(라우트 모듈 수정이 새로고침, F-2 → DC-25), M-4(commit 멈춤, F-3 → DC-26). M-4 측정 중 코어 문제 F-1 → DC-24
  - 템플릿을 사용자처럼 설치(pack → `npm install`)한 사본에서 돌렸고, 새 디렉토리에서 처음부터 다시 돌려 같은 결과
- [x] DC-24 A 반영(2026-12-03): 두 코어의 `typeUpdate`가 `value` prop이 있거나 직전에 있던 input만 맞춘다. 테스트
  `src/tests/core-inputValue.test.tsx` 7개(고치기 전 두 코어 모두 5개 실패). `test:dual` 통과(base 624, concurrent 413, 위성,
  라우터 155 × 두 코어). 크기 base 4,859/4,900B, concurrent 6,997/9,000B. CHANGELOG Unreleased에 코어 패치 항목. 패치가 든 tarball로
  새로 설치한 템플릿 사본에서 헤더의 비제어 입력란이 이동 뒤에도 남음(`m4.cjs 1`)
- [x] DC-25 A 반영(2026-12-03): 개발 서버에서 라우트 모듈 수정이 페이지를 유지한다(DESIGN §10.2). hmr-parser
  `ignoredExports`, lithent-vite `api.lithentHmr`, 라우터 플러그인의 라우트 모듈 accept·`virtual:lithent-router/hmr`·개발 전용
  `createBrowserRouter` 등록. 테스트: hmr-parser 41, lithent-vite 7, 라우터 164 × 두 코어(새 9개, `resolveId` 순서는 음성 대조로
  확인). 라우터 크기 5,981B 그대로. e2e HMR·contracts·templates 29 통과. M-5 15/15(새로 설치한 사본), 운영 번들에 개발 코드 없음.
  문서 사이트 RouterFiles(영·한) 문장, CHANGELOG
- [x] DC-26 A 반영(2026-12-03): M-4 기준을 "글자 손실 없음, concurrent 키 처리 지연이 base보다 작음, 두 코어 같은 최종 화면"으로
  고침(프레임 간격·long task는 기록). `m4.cjs` 판정 수정, 문서 사이트 Router(영·한) 두 코어 절과 skills `reference/router.md`에
  "commit은 두 코어 모두 한 번에 — 행 수천 개 화면은 한 번 멈춤, 나눠 그리거나 가상 스크롤". 새로 설치한 사본에서 M-4 20/20(키 지연
  최대 concurrent 8~19ms / base 22~56ms)

- [x] 사람 확인(2026-12-03, 사용자: 로컬에서 템플릿과 문서 사이트를 띄워 확인, "테스트는 문제 없고"): M-7, M-2의 macOS Cmd+클릭

완료 기준: 모두 통과, 결과를 이 문서에 기록. — 충족 (2026-12-03)

Files:
- `docs/router/manual-checks/README.md` (added)
- `docs/router/manual-checks/lib.cjs` (added)
- `docs/router/manual-checks/setup.cjs` (added)
- `docs/router/manual-checks/make-probe.cjs` (added)
- `docs/router/manual-checks/m1.cjs` (added)
- `docs/router/manual-checks/m239.cjs` (added)
- `docs/router/manual-checks/m4.cjs` (added)
- `docs/router/manual-checks/m5.cjs` (added)
- `docs/router/manual-checks/m6.cjs` (added)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `src/render.ts` (modified)
- `lithentConcurrent/src/render.ts` (modified)
- `src/tests/core-inputValue.test.tsx` (added)
- `CHANGELOG.md` (modified)
- `packages/hmrParser/src/types.ts` (modified)
- `packages/hmrParser/src/strings.ts` (modified)
- `packages/hmrParser/src/markerParse.ts` (modified)
- `packages/hmrParser/src/noMarkerParse.ts` (modified)
- `packages/hmrParser/src/index.ts` (modified)
- `packages/hmrParser/src/tests/bootstrap.test.ts` (modified)
- `packages/lithentVite/src/plugin.ts` (modified)
- `packages/lithentVite/src/index.ts` (modified)
- `packages/lithentVite/src/tests/plugin-transform.test.ts` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/vite.test.ts` (modified)
- `lithentDocs/src/pages/RouterFiles.tsx` (modified)
- `lithentDocs/src/pages/Router.tsx` (modified)
- `skills/lithent/reference/router.md` (modified)

## Phase 12 — 릴리스: in progress

Refs: RQ-13, RQ-15, DC-17, DC-23, DC-24, DC-25, DC-27

진입 기준: Phase 11 완료, 신뢰 발행 설정 완료, 첫 발행 방식 결정. — 충족 (2026-12-03): Phase 11 완료, CI 발행은 기존 패키지에서
동작 중(1.26.2 등), 첫 발행 방식은 DC-27 B(사용자). 라우터의 Trusted Publisher는 DC-27 절차 안에서 설정한다.

- [x] DC-27 B 준비: `scripts/npm-placeholder.mjs`(정책에 있고 npm에 없는 패키지의 `0.0.0` — README·package.json만),
  테스트 `scripts/tests/npm-placeholder.test.mjs` 3개(registry 확인을 빼면 실패), `test:ci` 53/53. RELEASING "새 패키지의 첫 발행".
  이 컨테이너에서 실제 `@lithent/router`로 만들어 `npm pack --dry-run` 확인(파일 2개, 444B)
- [x] (사용자, 2026-12-03) `@lithent/router@0.0.0` 자리 표시 발행과 deprecate. 등록소 확인: `0.0.0`(파일 2개, deprecated,
  `latest`). 같은 시각에 npm에 `0.0.0-stage`(설명 "Temporary package placeholder for staged publishing", 파일 2개)도 생겼다 —
  prerelease라 릴리스 계획은 보지 않는다
- [x] `.github/release-policy.json`의 라우터 baseline을 `0.0.0`으로. 이 컨테이너에서 `verify:release`(9개 ALL PASS) →
  `release:plan`(라우터 0.1.0 `version-increased-and-unpublished`, 발행 순서 1개) → `verify-plan-consumers` 통과. 라우터가 처음
  후보가 되면서 드러난 계획 소비자 검사의 문제 둘을 고침: 후보 자신의 선택 peer를 설치하지 않아 `@lithent/router/vite`가 `vite`를
  못 찾음, 타입만 있는 `@lithent/router/virtual`을 import하려 함. 테스트 `release-consumers.test.mjs`(두 경우, 각각 고치기 전 실패),
  `test:ci` 54/54, reliability mutation 대조 통과. 이 정책 변경은 라우터 PR에 들어가야 한다(main에는 아직 라우터 패키지가 없다)
- [x] PR 나누기 결정(사용자, 2026-12-03, A): ① 패키지 수정 PR → ② 라우터 PR → ③ 템플릿 PR. ①은 main에서 만든
  `fix/input-value-and-route-module-hmr`에 이 브랜치의 코어·hmr-parser·lithent-vite 변경(파일 13개, 내용 같음)과 버전·CHANGELOG·
  RELEASING만 담는다: `lithent` 1.27.1, `lithent-concurrent` 0.3.1, `@lithent/hmr-parser` 0.3.0, `@lithent/lithent-vite` 0.5.0
- [x] ① 브랜치 준비와 검증: `fix/input-value-and-route-module-hmr`(main `6e16815`에서, `4259c8a` 변경·`48f107a` RELEASING) 푸시.
  `4259c8a`에서 CI Quality 순서 15단계 모두 통과 — `release:plan` 후보 4개(위 버전, 이 순서), 계획 소비자 4개 PASS, base 4,859 /
  4,900B, concurrent 6,997B, e2e 113(Chromium). 수치는 그 브랜치의 RELEASING. PR은 사용자가 요청할 때 만든다
- [x] ① 병합 → main에서 Validate → 4개 발행(DC-24, DC-23·DC-25). PR #144가 main `c2b77da`로 병합, Validate run
  47070225544(WebKit의 `parent-retention` concurrent 경우가 GC 시점으로 한 번 실패 → 실패 job 재실행)로 네 패키지 발행, 태그
  4개·문서 배포 확인. 발행 뒤 확인(무결성, 설치본의 입력값·lithent-vite 변환과 이전 버전 음성 대조)은 RELEASING 1.27.1 절.
  이 브랜치에 main을 합침(CHANGELOG의 발행 항목은 2026-12-03 아래로). 라우터의 `lithent` peer를 `^1.27.1`로, 템플릿 셋(basic·
  express·widget)을 `lithent ^1.27.1`·`@lithent/lithent-vite ^0.5.0`으로(widget의 `^0.4.1`은 워크스페이스 0.5.0과 맞지 않아
  lockfile이 등록소의 0.4.2를 받으려 했다)
- 관찰(라우터 밖, 사용자에게 보고): `parent-retention` E2E가 WebKit에서 1.26.1·1.27.1 발행 때 두 번 실패(재실행으로 통과) —
  사용자 요청으로 이슈 [#145](https://github.com/superlucky84/lithent/issues/145). 설치된 `dist/skills/lithent/SKILL.md`의
  `version: { { VERSION } }`가 치환되지 않음(2026-10-26 `95d6faf`부터, 1.25.3~1.27.1) — 사용자 요청으로 바로 고침
  (`scripts/build-skills.js`가 두 형태를 바꾸고 남으면 실패, `SKILL.md`는 따옴표로), `feat/router`에 넣음
- [x] ② 라우터 PR 브랜치 `feat/router`(main `c2b77da`에서): 이 브랜치의 변경에서 템플릿 쪽을 뺀 파일을 그대로 옮김 — 뺀 것은
  `createLithent/{basic,express,widget}`(main의 셋은 `@lithent/lithent-vite ^0.5.0`으로만 올림: `^0.4.1`이면 lockfile이 등록소의
  0.4.2를 받는다), `lithentDocs`의 가이드 3개와 메뉴(템플릿 코드를 `?raw`로 가져옴), `e2e/templates.spec.ts`·`playwright.config.ts`·
  `scripts/check-scaffold.mjs`·`scripts/tests/browser-config.test.mjs`, CHANGELOG의 템플릿·가이드 항목. 라우터 README의 가이드 링크는
  ③이 병합돼 문서가 배포될 때까지 열리지 않는다. CI Quality 순서 검증, RELEASING 0.1.0 절, 푸시, PR은 요청 시
  — 준비됨(2026-12-03): `e5b3dfa` 변경, `cd32195` RELEASING. `e5b3dfa`에서 15단계 모두 통과 — 라우터 164×2, `verify:release` 9개,
  `release:plan` 후보 1개(`@lithent/router` 0.1.0), 계획 소비자 PASS, 라우터 5,981 / 6,000B, e2e 113(Chromium)
  — 스킬 버전 수정(`8035233`)·RELEASING(`6c4a1e3`) 뒤 `build:core`·`verify:release` 다시 ALL PASS(묶음의 `SKILL.md`는
  `version: '1.27.1'`). PR [#146](https://github.com/superlucky84/lithent/pull/146)(2026-12-03, `6c4a1e3`)
- [x] (사용자) 라우터 PR 병합 직전 npmjs.com에서 `@lithent/router` Trusted Publisher 설정(superlucky84 / lithent / `ci.yml` /
  environment `npm`, 직접 publish 허용), 2일 안에 아래 Validate 실행. CLI로도 된다: npm 11.15 이상의
  `npm trust github @lithent/router --file ci.yml --repo superlucky84/lithent --env npm --allow-publish`(저장소 밖에서, 2FA)
- [x] 라우터 PR 병합(템플릿 변경 제외) → main에서 Validate 실행 → `@lithent/router` 0.1.0 발행(provenance) — 2026-12-03 `5cc05b1`,
  Validate 47115088549 첫 시도 통과, 태그 `@lithent/router@0.1.0`. 발행 뒤 확인: npm tarball이 등록소 integrity와 같고 병합 전에
  검사한 묶음과 83개 파일이 같다, `npm audit signatures` 통과(RELEASING "@lithent/router 0.1.0 릴리스"). GitHub Release 다섯 개는
  사용자가 만들었다(이 세션은 릴리스 생성이 막혀 있어 미리 채운 링크를 드림). main을 이 브랜치에 합침(`4e30145`)
- [x] 템플릿 PR: 의존성을 발행된 버전으로 바꿔 병합(`lithent ^1.27.1`, `@lithent/router ^0.1.0`, `@lithent/lithent-vite ^0.5.0` —
  `lithent`·`lithent-vite`는 2026-12-03에 바꿈) — 준비됨(2026-12-03): main을 합친 이 브랜치가 그대로 ③이다(main과의 차이가
  템플릿 basic·express, 문서 가이드 3개와 메뉴, `e2e/templates.spec.ts`·`playwright.config.ts`·`scripts/check-scaffold.mjs`·
  `scripts/tests/browser-config.test.mjs`, lockfile, CHANGELOG·RELEASING·이 문서). `b0b08af`에서 CI Quality 순서 15단계 통과(라우터
  164×2, `verify:release` 9개 ALL PASS, `release:plan` 후보 0개, 크기 라우터 5,981 / 6,000B, e2e 118 = 113 + 템플릿 5, 묶음 736개),
  `check:scaffold` 두 코어 11/11. M-8 사전 확인: express 템플릿을 npm의 `@lithent/router` 0.1.0·`lithent` 1.27.1·
  `lithent-concurrent` 0.3.1·`@lithent/lithent-vite` 0.5.0(`@lithent/hmr-parser` 0.3.0)·Vite 8.4.1로 설치(`PUBLISHED=1`)해
  M-5 15/15, M-1 13/13(두 코어), M-2·M-3·M-9(m239) 29/29(두 코어). PR [#147](https://github.com/superlucky84/lithent/pull/147)
  (2026-12-03, `a03da17`)
- [x] 템플릿 PR 병합: [#147](https://github.com/superlucky84/lithent/pull/147) — PR CI(Validate 47125167497) Quality·Chromium·Firefox·
  WebKit 통과(템플릿 E2E 포함), 2026-12-03 14:33 UTC merge commit `16b0b8e`. 발행 없음(후보 0개). 문서 배포 47127959434 성공, 배포된
  사이트에서 `#/guide/router`·`router-files`·`router-ssr`가 영어·한국어로 열린다(README·릴리스 노트의 링크)
- [x] 발행 후 MANUAL M-8 (`PUBLISHED=1 node docs/router/manual-checks/setup.cjs` 뒤 m1·m239) — 2026-12-03 통과. 진짜 경로로 했다:
  `npx create-lithent@0.5.0 app --template ssr`가 main의 템플릿을 받고(main의 `createLithent/express`와 package 이름만 다름), 그
  프로젝트를 `$MANUAL_DIR/app`으로 두고 `lithent-concurrent ^0.3.1`만 더해 npm에서 설치·빌드 → M-5 15/15, make-probe, M-1 13/13·
  m239 29/29(두 코어). 설치된 패키지는 모두 registry([MANUAL](./MANUAL_TEST_CHECKLIST.md) M-8)
- 관찰(라우터 밖, 고치지 않음): `create-lithent`가 시작할 때 `v0.0.5`를 보여 준다(`createLithent/index.ts`의 고정 문자열, 패키지는
  0.5.0), 그리고 도움말에 있는 `--version`·`-V`가 버전을 보여 주지 않고 그 이름의 프로젝트를 만든다 — 사용자 요청으로 이슈
  [#148](https://github.com/superlucky84/lithent/issues/148). CHANGELOG의 "create-lithent templates (no package release)"는 다음 릴리스 때 날짜 절로 옮긴다

완료 기준: M-8 통과.

Files:
- `scripts/npm-placeholder.mjs` (added)
- `scripts/tests/npm-placeholder.test.mjs` (added)
- `scripts/verify-plan-consumers.mjs` (modified)
- `scripts/tests/release-consumers.test.mjs` (modified)
- `.github/release-policy.json` (modified)
- `packages/router/package.json` (modified)
- `createLithent/basic/package.json` (modified)
- `createLithent/express/package.json` (modified)
- `createLithent/widget/package.json` (modified)
- `pnpm-lock.yaml` (modified)
- `CHANGELOG.md` (modified)
- `scripts/build-skills.js` (modified)
- `skills/lithent/SKILL.md` (modified)
- `RELEASING.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)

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

## Phase 29 — #169 리소스·문서 헤더와 #170 href: done

Refs: RQ-34, RQ-35, DC-42, DC-43, M-20, M-21

- 진입 기준은 0.3.0 계약과 기존 SSR·타입 생성 테스트 확인. 기준선은 pnpm build:sequence 후 라우터 테스트.
- [x] 서버 응답·오류 헤더·middleware, 분할·HMR, reloadDocument를 구현한다.
- [x] 경로 보강 선언과 href를 구현한다. 두 기능의 집중 테스트와 빌드 통과 시 종료한다.
- 기준선 0a4fc4e 라우터 254/254 통과. 변경 후 build:router·typecheck 및 resources/href/typegen 11/11 통과(Node 24.22.1, pnpm 12.15.0).

Files:
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/form.ts` (modified)
- `packages/router/src/href.ts` (added)
- `packages/router/src/index.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/split-route.ts` (modified)
- `packages/router/src/tests/href.test.ts` (added)
- `packages/router/src/tests/resources.test.tsx` (added)
- `packages/router/src/tests/typegen.test.ts` (modified)
- `packages/router/src/tests/vite.test.ts` (modified)
- `packages/router/src/typegen.ts` (modified)
- `packages/router/src/vite.ts` (modified)

## Phase 30 — Test Hardening: done

Refs: RQ-34, RQ-35, DC-42, DC-43, M-20, M-21

- 진입 기준은 Phase 29 집중 테스트 통과. 같은 테스트를 기준선으로 삼는다.
- [x] 스트림·오류·쿠키·경로 인코딩 회귀와 잘못된 호출의 컴파일 실패를 확인하고 변이 검출을 확인한다.
- 병렬 오류의 헤더를 도착 시점과 무관하게 경로 순서로 선택한다. error boundary·쿠키·요청 격리·정적/동적 경로·서버 전용 import 제거와 +register.d.ts 보호를 검사했다.
- `deed445`의 소스와 빌드 결과를 복사한 별도 작업 디렉터리에서 `node scripts/check-mutations.mjs`를 실행했다. 기본·concurrent 각각 기준선 23개 파일 통과, 40/40 검출. 신규 변이는 resource-stream, document-headers, strip-route-headers, href-encoding이다.

Files:
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/tests/href.test.ts` (modified)
- `packages/router/src/tests/resources.test.tsx` (modified)
- `packages/router/src/tests/split-route.test.ts` (modified)
- `packages/router/src/tests/typegen.test.ts` (modified)

## Phase 31 — Integration Test: done

Refs: RQ-34, RQ-35, DC-42, DC-43, M-20, M-21

- 진입 기준은 Phase 30 회귀 확인. 패키지 빌드와 타입 검사를 기준선으로 삼는다.
- [x] 양쪽 코어 테스트, SSR·Vite 클라이언트 분할, CLI, pnpm size, 배포 검증 결과를 기록하고 README와 수동 확인표를 동기화한다.
- 2026-12-12 Node 24.22.1 / pnpm 12.15.0. `pnpm build:sequence`, `pnpm build:router`, `pnpm --filter @lithent/router typecheck`, `pnpm test:router` 통과. 기본·concurrent 각 27파일 265건 통과. 격리 환경의 localhost·하위 프로세스 제한은 해당 권한이 있는 환경에서 재검증했다.
- M-20·21 통과. Chromium에서 두 코어의 실제 다운로드·폼 요청을 확인했다. `pnpm verify:release` 9개 패키지 ALL PASS. 설치된 라우터의 ESM/CJS 함수 호출·SSR과 Node16/NodeNext 선언을 검증했다. 배포하지 않았다.
- `pnpm size` 통과. 동일 조건에서 일반 앱은 Brotli 9,199B → 9,209B / 9,500B(+10B, 여유 291B). Link의 reloadDocument 분기는 포함되며 서버 전용 헤더 처리와 미사용 href 보간 코드는 제거된다. 두 코어 소스 변경 없음.

Files:
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `packages/router/README.md` (modified)
- `scripts/verify-release.mjs` (modified)

## Phase 32 — #169·170 리뷰 회귀와 수정: done

Refs: RQ-34, RQ-35, RQ-36, DC-44, DC-45, M-22, M-23

- 진입 기준은 068f3e1의 C-1~6·W-1~3 재현이다. 기존 265건과 새 실패 테스트를 기준선으로 삼는다.
- [x] 서버 분할, 응답 판정과 헤더 상태를 분리하고 경로 왕복과 폼 계약을 수정한다. 집중 테스트와 타입 검사 통과 시 종료한다.
- 수정 전 신규 10건 실패·기존 79건 통과, 수정 후 basename 추가 포함 7파일 90건 통과. build:router·typecheck 통과. 경로 조합 5,184건에서 href와 matchRoutes의 값이 일치했다.

Files:
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `packages/router/src/form.ts` (modified)
- `packages/router/src/href.ts` (modified)
- `packages/router/src/match.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/split-route.ts` (modified)
- `packages/router/src/tests/href.test.ts` (modified)
- `packages/router/src/tests/resources.test.tsx` (modified)
- `packages/router/src/tests/split-route.test.ts` (modified)
- `packages/router/src/tests/typegen.test.ts` (modified)

## Phase 33 — Test Hardening: done

Refs: RQ-36, DC-44, DC-45, M-22, M-23

- 진입 기준은 Phase 32 집중 테스트 통과다. 새 테스트에 대응하는 변이를 추가한다.
- [x] 깨끗한 사본에서 원본 테스트 통과 후 양쪽 코어의 변이 검출을 확인한다.
- 두 코어의 격리된 사본에서 각각 기준 테스트 23파일 통과 후 신규 8건을 포함해 48개 변이를 모두 검출했다.

Files:
- `docs/router/IMPLEMENT.md` (modified)
- `packages/router/scripts/check-mutations.mjs` (modified)

## Phase 34 — Integration Test: done

Refs: RQ-34, RQ-35, RQ-36, DC-44, DC-45, M-22, M-23

- 진입 기준은 회귀 테스트와 변이 정의 완료다. 패키지 빌드를 기준선으로 삼는다.
- [x] 양쪽 코어, 브라우저, 크기와 설치 검증을 마치고 문서·체크리스트에 결과를 기록한다.
- Node 24.22.1과 pnpm 12.15.0에서 build:router, typecheck, 변경 소스 ESLint·Prettier, pnpm test:router(기본·concurrent 각 27파일 276건) 통과. M-22·23 Chromium 검증 및 pnpm verify:release 9개 패키지 설치 검증 통과. 배포하지 않았다.
- pnpm size에서 일반 앱 Brotli 9,209B → 9,237B(+28B, 한도 9,500B). 미사용 href 보간과 서버 헤더 처리 코드는 제거된다. 기본 코어의 선택 기능 deferRender에 대한 기존 번들 경고(O-1)는 유지된다.

Files:
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `packages/router/README.md` (modified)

## Phase 35 — PR #192 리뷰 반영: done

Refs: RQ-37, DC-46, M-24

- 진입 기준은 a05ac34의 리뷰 댓글이다. 누락된 쿠키, 남은 스트림과 namespace 분할을 테스트로 재현한다.
- [x] 서버·SSG·클라이언트 분할을 수정하고 두 코어에서 검증한다. SSR 응답 변경과 이전 방법을 CHANGELOG에 기록한다.
- 수정 전 새 회귀 5건 실패·기존 29건 통과, 수정 후 집중 테스트 34건 통과. 최종 pnpm test:router는 기본·concurrent 각 27파일 281건 통과. build:router, typecheck, 변경 소스 ESLint·Prettier와 pnpm size 통과. 일반 앱 Brotli는 9,237B로 유지했다.

Files:
- `CHANGELOG.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/REQUIREMENTS.md` (modified)
- `packages/router/README.md` (modified)
- `packages/router/src/prerender.ts` (modified)
- `packages/router/src/response.ts` (added)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/split-route.ts` (modified)
- `packages/router/src/tests/prerender.test.ts` (modified)
- `packages/router/src/tests/resources.test.tsx` (modified)
- `packages/router/src/tests/split-route.test.ts` (modified)

## 주제별 문서 분리

Refs: RQ-42, DC-52, M-29

- 2026-12-13. #171·#172의 요구사항, 설계, 구현 이력과 수동 검증을 주제별로 옮겼다. 각 기능의 첫 단계에 해당 문서 네 개를 기록했다. 이전 번호와 현재 위치는 [주제별 문서와 이전 단계 번호](./README.md)에 있다.

Files:
- `docs/router/DESIGN.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `docs/router/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/router/README.md` (added)
- `docs/router/REQUIREMENTS.md` (modified)

## Handoff

- `feat/router-resource-routes-typed-href` 수정 전 기준 `a05ac34`. Phase 35 완료. PR #192의 코드 제안 네 건과 SSR 이전 안내를 반영했다.
- #171·#172의 후속 작업은 [기능별 구현 문서](./README.md)에서 관리한다. 공동 설치·배포 검증은 [M-29](./MANUAL_TEST_CHECKLIST.md#release-checks)에 기록한다.
