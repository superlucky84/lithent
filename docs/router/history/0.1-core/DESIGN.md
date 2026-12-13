# DESIGN — 공식 라우터 0.1.0 코어 (`@lithent/router`)

[라우터 문서](../../README.md) · [요구사항](./REQUIREMENTS.md) · [구현](./IMPLEMENT.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 0.1.0 코어 아키텍처 본문(§1~§14)과 확정 결정 `DC-1`~`DC-27`은 코드 주석·릴리스 문서와의 호환을 위해 [공통 설계 (docs/router/DESIGN.md)](../../DESIGN.md)에 유지한다.
- 이 문서는 0.1.0 초기 구현 단계의 측정·스파이크 기록을 보존한다.

## 1. Phase 3 크기 측정과 초기 크기 작업 (DC-15, 2026-12-01)

- Phase 3 측정과 크기 작업 (2026-12-01, 사용자 DC-15 "B: 크기 작업을 먼저 하고 그 결과로 예산"): esbuild 0.17.6 minify,
  `lithent`·`lithent/helper` 외부, 배포 파일(`dist/lithentRouter.mjs`)에서 앱이 가져오는 조합별로 잰다.

  | 조합 | 작업 전 gzip | 작업 뒤 min / gzip / brotli |
  |---|---|---|
  | 매칭만 (`matchRoutes`, `matchPath`) | 4,098B | 3,751 / 1,748 / 1,613B |
  | 라우터 핵심 (`createBrowserRouter`, `redirect`, `data`, `isRouteErrorResponse`) | 6,606B | 9,695 / 4,288 / 3,921B |
  | 보통 앱 (위 + `RouterProvider`·`Outlet`·`Link`·`NavLink`·`useParams`·`useNavigation`·`useRouteLoaderData`·`ScrollRestoration`) | 6,752B | 14,926 / **6,337** / 5,804B |
  | 전부 | 7,197B | 16,269 / 6,781 / 6,189B |

  - Phase 4 뒤(2026-12-01): 보통 앱 brotli **5,999B**(예산 6,000B, 여유 1B), 전부 6,408B, 핵심만 4,096B, 매칭만 1,630B. 브라우저 번들에
    hydration 오류 되살리기·redirect basename·스크롤 스크립트 hydration 처리·서버 render 오류 연결이 들어갔고(약 +195B), 스크롤 스크립트
    본문은 서버에서만 만들어 브라우저 번들에서 뺐다. 오류 메시지 넷을 더 줄였다.

  - 한 일(기능·결정은 그대로): 최상위 `mount()`에 `/*#__PURE__*/`(안 쓰는 부분이 빠진다 — 매칭만·핵심만이 크게 준 이유),
    `errors.ts` 클래스를 `declare` 필드로(es2020 대상의 `defineProperty`·`Symbol.toPrimitive` 도우미 약 500B 제거), `Link`·`NavLink`의
    `<a>` 코드 하나로, 긴 오류 메시지 줄이기(원인과 대안은 남김).
  - 모듈별 min(작업 전): router 4,073 · match 3,117 · components 2,826 · hooks 1,323 · scroll 1,176 · history 1,058 · path 1,022 ·
    context 906 · errors 810. 남은 줄일 곳은 수십 B 단위다. 4.0KB는 순위 매칭·lazy·응답 처리·스크롤 같은 정한 기능을 빼야 닿는다.

## 2. Phase 1 스파이크 결과 (2026-11-29)

- 환경: Node 22.23.5, 이 브랜치에서 빌드한 `lithent`·`lithent-concurrent` dist, Vitest 4.1.12 + jsdom, Vite 8, Chromium(Playwright).
  스파이크 코드는 scratch에만 두었다(저장소 밖). 재현 방법: 아래 각 항목의 구성대로 작은 테스트를 만들면 된다.
- 프로토타입: 매칭, `subscribe`·`navigate`(sync/`deferRender`), `RouterProvider`·`RouteRenderer`(라우트 id key + render 스택)·
  `Outlet`, `useParams()`(`useRenew`, `mountCallback` 구독, 조각 비교), 늦은 마운트 fallback(`mountReadyCallback` + 부모 사슬).

| 항목 | 결과 (두 코어 같음) |
|---|---|
| E1 setup·render 시점의 부모 사슬 | 없음(`vd` 없음). `mountReadyCallback`에서는 있음. 서버 렌더에서는 `mountReadyCallback`이 돌지 않음 |
| E1 render 스택 | 첫 빌드·새 라우트 마운트·서버 렌더에서 정확. 기존 컴포넌트가 다시 그릴 때 새로 생긴 자식은 스택이 빔 |
| S1 중첩 라우트 `/pasta/carbonara` 첫 빌드 | 세 단계 모두 정확, fallback 0회 |
| S4 DC-7 `/pasta/carbonara` → `/soups/minestrone` | `Cat` setup 1회 유지, keyed 자식만 다시 마운트, `lmount` `Recipe`도 인스턴스 유지·새 params |
| S1 늦게 마운트된 `Details`·`Outlet` | 최종 DOM 정확. `Details` 첫 render는 `{ depth: undefined, category: undefined }`, ready 뒤 `{ 1, soups }` |
| S3 구독 해제 | 라우트가 빠질 때 구독 8 → 6 → 4개 |
| 서버 렌더 | HTML 정확, 구독 0개, fallback 0회 |
| hydration | 서버 노드 그대로 사용, 구독 8개, 이동 뒤 DOM 갱신·`section` 1개 |
| S5 sync 대 `deferRender` 커밋 | 모든 단계의 최종 DOM이 같음 |
| S2 alias 도달 (`node_modules` 안 가짜 패키지) | Vite 개발 서버 브라우저 ✅, `vite build` 브라우저 ✅, `ssrLoadModule` 기본 ❌ base / `ssr.noExternal` ✅, Vitest 기본 ❌ base / `server.deps.inline` ✅ |

- 스파이크 안에서 `lithent/ssr`의 hydration이 concurrent에서 `mountCallback`을 돌리지 않은 것은 symlink 배치 때문이었다:
  `lithent/ssr`의 실제 경로에서 `lithent-concurrent`를 찾지 못해 alias가 base로 돌아갔다. 코어 `render(…, true)`를 직접 부르면
  concurrent에서도 `mountCallback`이 돈다. alias를 파일 경로로 바꾼 뒤 hydration 시나리오가 concurrent에서도 통과했다.
