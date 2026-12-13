# REQUIREMENTS — 공식 라우터 (`@lithent/router`)

- 작성일: 2026-11-26 (갱신: 2026-12-13, `@lithent/router@0.4.0` 발행 기준)
- 이 문서는 `@lithent/router`의 공통 제약, 전체 요구사항 색인(`RQ-1`~`RQ-42`), 현행 비목표와 이전 안내를 관리한다.
- 마일스톤별 상세 배경·결정·요구사항은 [문서 안내](./README.md)와 아래 색인의 각 폴더에서 확인한다.
- 관련 문서: [README.md](./README.md) · [DESIGN.md](./DESIGN.md) → [IMPLEMENT.md](./IMPLEMENT.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 코드 범위: `packages/router/`(패키지 `@lithent/router`, DESIGN DC-3), `createLithent/express/`, `createLithent/basic/`(DC-14), 루트 `package.json`·`pnpm-workspace.yaml`, `.github/release-policy.json`, `scripts/check-scaffold.mjs`·`scripts/verify-release.mjs`·`scripts/size-report.js`, `e2e/`, `lithentDocs/`, `skills/`
- 참고 기준: React Router 문서 (8.5.3 기준) — Modes, Framework Routing, File Route Conventions

## 1. 목적

실제 앱을 만들 때 필요한 중첩 라우트, 데이터 로딩·변경(loader/action/fetcher), 코드 스플리팅, SSR·SSG, 타입 생성(`+types`·`href`), 미들웨어, 리소스 라우트, 초기 로딩, 쿠키·세션, 개발 패널을 공식 패키지 `@lithent/router`로 제공한다. 두 코어(`lithent`, `lithent-concurrent`) 무변경과 tree-shaking 0B 원칙을 유지한다.

초기 출발 상태(2026-11-26)와 0.1.0 사용자 결정 기록은 [0.1.0 코어 요구사항](./history/0.1-core/REQUIREMENTS.md)에 보존한다.

## 2. 요구사항 색인 (`RQ-1` ~ `RQ-42`)

| 범위 | 버전 / 이슈 | 핵심 내용 | 상세 문서 |
|---|---|---|---|
| `RQ-1` ~ `RQ-18` | `0.1.0` | 라우트 트리, RR 매칭, `<Outlet>`, 이동·스크롤, loader, 대기 UI, 오류 경계, lazy, SSR·hydration, 두 코어, `routes.ts`·Vite, `flatRoutes()`, 템플릿 이전, 코어 무변경, 배포, 문서, 첫 render 정확성(`RQ-17`) | [0.1-core/REQUIREMENTS.md](./history/0.1-core/REQUIREMENTS.md) |
| `RQ-19` ~ `RQ-25` | `0.2.0` (`#149`~`#155`) | 멀티 라우터(`isolated`·`createRouterHooks`), `<Meta />`·`<Links />`, `serverLoaders`·`clientLoader`·`?_data=`, TanStack 3종(`validateSearch`·`staleTime`·`preload`), `ErrorBoundary resetKeys`, concurrent alias, `action`·`<Form>`·SSR POST | [0.2-data-actions/REQUIREMENTS.md](./history/0.2-data-actions/REQUIREMENTS.md) |
| `RQ-26` ~ `RQ-33` | `0.3.0` (`#160`~`#163`, `<Scripts />`) | `useFetcher`·`useFetchers`·`<fetcher.Form>`, `+types` 생성·CLI, `shouldRevalidate`·`useBlocker`, `middleware`·`clientMiddleware`·`context`, SSG `prerender`, View Transitions, Hash History, `<Scripts />`·CSP `nonce` | [0.3-framework-features/REQUIREMENTS.md](./history/0.3-framework-features/REQUIREMENTS.md) |
| `RQ-34` ~ `RQ-37` | `0.4.0` (`#169`·`#170`, PR #192) | 리소스 라우트·문서 `headers()`·`reloadDocument`, 타입 안전한 `href()`·`+register.d.ts`, 서버 분할·오류 헤더·경로 왕복 리뷰 보완, 쿠키·스트림 취소·namespace 분할 | [0.4-resources-href/REQUIREMENTS.md](./history/0.4-resources-href/REQUIREMENTS.md) |
| `RQ-38` ~ `RQ-39` | `0.4.0` (`#171`) | `useRevalidator`·`useBeforeUnload`, 중첩·lazy·middleware·`clientLoader.hydrate`용 `HydrateFallback` 및 `fallbackElement` | [router-hydration-hooks/REQUIREMENTS.md](../router-hydration-hooks/REQUIREMENTS.md) |
| `RQ-40` | `0.4.0` (`#172`) | Web Crypto 기반 서명·키 교체 `createCookie`, 일회성 `flash` 지원 `createCookieSessionStorage` | [router-cookie-session/REQUIREMENTS.md](../router-cookie-session/REQUIREMENTS.md) |
| `RQ-41` | `0.4.0` (`#172`) | 개발 전용 `@lithent/router/devtools` (`RouterDevtools` 패널, 캐시·TTL·무효화·fetcher·blocker·isolated 관찰) | [router-devtools/REQUIREMENTS.md](../router-devtools/REQUIREMENTS.md) |

### 공통 배포·품질 제약

| ID | 요구사항 | 설계와 검증 |
|---|---|---|
| `RQ-42` | `#171`·`#172`를 포함한 0.4.0 범위에서 두 코어 소스를 수정하거나 런타임 의존성을 추가하지 않는다. 미사용 훅·서버 도구·개발 패널 비용은 0B다. 일반 앱(`ROUTER_TYPICAL`)은 Brotli 9,500B 이내다. 두 코어 테스트·변이와 배포 형식·타입 검사를 통과한다 | `DC-52`, `M-29` |

## 3. 비목표 (현행)

- 스트리밍 SSR, `defer`·`<Await>` — `lithent`에 Suspense가 없다.
- Declarative mode (JSX 안의 `<Routes><Route>`) — data mode와 `routes.ts` config로 대신한다.
- 디렉토리 중첩 규칙을 공식 생성기로 제공하기 — 문서 예제로 대신한다(`DC-2`).
- Vite 밖의 번들러용 플러그인 — data mode는 번들러와 무관하게 쓸 수 있다.
- `lithent`·`lithent-concurrent` 코어 수정 (`RQ-14`, `RQ-42`).
- 세션 암호화·영구 서버 저장소(메모리 세션은 후속 후보, [router-cookie-session](../router-cookie-session/REQUIREMENTS.md)).
- 원격 디버깅과 앱 데이터 외부 전송 ([router-devtools](../router-devtools/REQUIREMENTS.md)).

0.1.0 시점에 비목표였으나 후속 마일스톤(0.2.0~0.3.0)에서 완료된 항목의 이력은 [0.1.0 코어 요구사항 §3](./history/0.1-core/REQUIREMENTS.md)에 보존한다.

## 4. 제약·가정

- 템플릿은 GitHub `main`에서 바로 배포되므로, 템플릿 의존성 상향·이전은 라우터를 npm에 발행한 **뒤에** 병합한다(`DC-17`).
- 새 npm 패키지는 신뢰 발행(trusted publishing) 설정이 필요하다(`0.1.0`에서 설정 완료).
- concurrent 감지는 `lithent/test`와 같은 방식(`import * as core from 'lithent'`로 받은 뒤 기능 확인)으로 한다. `node_modules` 안의 `lithent/*`가 Vite SSR과 Vitest에서도 concurrent alias를 따르도록 `@lithent/router/vite`가 `ssr.noExternal`과 `test.server.deps.inline`에 `'lithent'`와 `'@lithent/router'`를 포함한다(`DC-34`, `DESIGN.md` §8·§10.2).
- 개발 환경: 저장소는 Node 24.22.1을 요구하고 컨테이너 환경이 Node 22일 때는 `pnpm_config_runtime_on_fail=ignore`로 pnpm을 실행한다.
- RR 기준 버전은 8.5.3 문서다. RR 규칙과 다르게 하는 곳은 `DESIGN.md`에 이유와 함께 적는다.
- `lithent` ≥ 1.28.0을 peer로 요구한다(`lithent/helper`의 `<ErrorBoundary resetKeys>`, `onRenderError`, `#155`). concurrent는 `lithent-concurrent` ≥ 0.3.0.

## 5. 이전(migration)

- **0.4.0 (`#169` 리소스 라우트)**: SSR 문서 요청에서 페이지가 HTML을 렌더링하려면 `loader`의 `Response.json()` 반환을 `data()`로 옮긴다(`DC-42`). `#171`·`#172` 도입 시 기존 설정과 저장 데이터의 이전은 필요 없다. 여러 로딩 화면 중 하나를 선택하는 규칙은 [DC-48](../router-hydration-hooks/DESIGN.md)에서 설명한다.
- **0.1.0 템플릿 이전**: 이미 생성된 express·basic 프로젝트는 스캐폴드 복사본이라 영향이 없다. 새로 만든 프로젝트부터 새 구조를 받는다. 페이지 모듈 계약 변경(`preload` → `loader`, `getPreloadData()` → props `loaderData` 또는 `useRouteLoaderData(id)`, `{ notFound: true }` → `throw data(null, { status: 404 })`, `_param` → `:param`) 대응표는 [DESIGN.md §13](./DESIGN.md)에 있다.
