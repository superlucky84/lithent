# 실수를 바로 알려 주는 개발 도구 (#188) — 구현

요구사항은 [REQUIREMENTS.md](./REQUIREMENTS.md), 설계는 [DESIGN.md](./DESIGN.md)에 있다. PR 셋으로 나누고(DC-1), 크기 한도를 넷째 PR로 더했다(DC-6). Phase 1–4가 첫 PR, Phase 5–9가 둘째 PR, Phase 10–15가 셋째 PR, Phase 16–20이 넷째 PR이다.

## Phase 1 — 빌드 경고 정리: done

Refs: RQ-1, RQ-6, DC-7

- [x] 정상인 앱의 `IMPORT_IS_UNDEFINED` 경고를 없앤다. 앱의 코드에서 나온 것은 남긴다.
- [x] 앱이 설정한 `onwarn`이 다시 불린다.
- [x] 기본 테스트: `packages/lithentVite` 47개 통과. 고치기 전 플러그인에서는 앱의 `onwarn`을 보는 테스트가 실패한다. npm으로 설치한 `agent-app`을 Vite 8.4.6으로 빌드해 브라우저와 서버 빌드 모두 경고가 없는 것을 확인했다.

Files:

- `docs/ax-dx/DESIGN.md` (added)
- `docs/ax-dx/IMPLEMENT.md` (added)
- `docs/ax-dx/REQUIREMENTS.md` (added)
- `packages/lithentVite/src/plugin.ts` (modified)
- `packages/lithentVite/src/tests/build-warnings.test.ts` (added)

## Phase 2 — 서버 코드 막기: done

Refs: RQ-1, RQ-6, RQ-8, DC-2, M-1

- [x] 브라우저 코드가 서버 전용 파일을 가져오면 개발 서버와 빌드가 멈추고, 라우트에서 그 파일까지의 길과 고칠 방법을 보여 준다.
- [x] Node 내장 모듈 경고에 라우트에서 온 길을 더한다. Vite는 이 경고를 `NODE_ENV`가 production인 빌드에서만 낸다.
- [x] 정상인 앱은 걸리지 않는다(DC-2의 목록).
- [x] 기본 테스트: `server-only.test.ts`. 규칙을 하나씩 지우면 그 규칙의 테스트가 실패한다. 라우터 테스트는 두 코어에서 428개씩 통과. npm으로 설치한 `agent-app`과 Vite 8.4.6에서도 같다.

Files:

- `packages/router/src/server-only.ts` (added)
- `packages/router/src/tests/server-only.test.ts` (added)
- `packages/router/src/vite.ts` (modified)

## Phase 3 — 템플릿과 안내: done

Refs: RQ-1, DC-2

- [x] `agent-app`의 데이터 모듈을 `tasks.server.ts`로 바꿨다. 타입 검사와 두 빌드가 통과하고, 브라우저 파일에 서버 메모가 없다.
- [x] README, 문서 사이트(영어·한국어), `skills/lithent/`에 규칙과 고치는 법을 적었다.

Files:

- `createLithent/agent-app/README.md` (modified)
- `createLithent/agent-app/src/data/tasks.ts` -> `createLithent/agent-app/src/data/tasks.server.ts` (renamed)
- `createLithent/agent-app/src/routes/_index.tsx` (modified)
- `createLithent/agent-app/src/routes/tasks.$id.tsx` (modified)
- `lithentDocs/src/pages/RouterFiles.tsx` (modified)
- `packages/router/README.md` (modified)
- `skills/lithent/reference/router.md` (modified)

## Phase 4 — 테스트 보강과 통합 테스트

Refs: RQ-1, RQ-6, RQ-8, DC-1, DC-2, DC-7, M-1, M-2

- 시작 조건: Phase 3.
- [x] 수동 확인 목록, CHANGELOG, 버전(`@lithent/router` 0.8.0, `@lithent/lithent-vite` 0.6.2).
- [x] 전체 빌드, `pnpm size`(라우터 9,487B로 그대로), 두 코어의 라우터 단위 테스트, `verify:release`, `release:plan`.
- [x] Chromium E2E 224개 통과. 데모 앱을 `.e2e-work/`에 복사하는 테스트가 `tsconfig.json`도 만들어서, Vite가 열려 있는 모든 페이지를 새로고침하던 것을 고쳤다. E2E는 설정대로 하나씩(`workers: 1`) 돌린다. 여러 개를 함께 돌리면 `hmr-storm`과 `hmr-propagation`이 시작 파일을 고칠 때마다 같은 서버의 다른 페이지도 새로고침되어, HMR 테스트가 가끔 실패한다.
- [x] 리뷰(2026-12-25)와 지적 수정. 지적마다 테스트가 있고, 고친 규칙을 지우면 그 테스트가 실패한다.
  - 라우트 파일에는 `.server` 이름을 쓸 수 없다(사용자 결정). 전에는 `src/routes/tasks.server.ts`가 오류 없이 브라우저로 나갔다.
  - Worker가 가져온 서버 파일도 막고, `server.warmup`으로 먼저 변환한 파일도 나중에 다시 검사한다.
  - 오류가 `import type`과 파일 나누기를 알려 준다. 패키지가 Node 모듈을 가져온 경고에는 앱이 할 수 있는 일을 적는다.
  - 오류 화면은 페이지가 지금 쓰는 파일을 가리킨다. 스타일시트와 `?raw` 파일은 막지 않는다. 경고는 그 환경의 `onwarn`으로 간다.
  - 실패한 빌드 뒤에 `prerender`가 페이지를 쓰지 않는다(0.7.2에도 있던 문제).
- [x] PR [#217](https://github.com/superlucky84/lithent/pull/217). Chromium, Firefox, WebKit을 포함한 CI가 첫 시도에 통과했고 `5613930`으로 병합했다.
- 끝나는 조건: 위가 모두 끝났다.

Files:

- `CHANGELOG.md` (modified)
- `RELEASING.md` (modified)
- `docs/ax-dx/DESIGN.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)
- `docs/ax-dx/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/ax-dx/REQUIREMENTS.md` (modified)
- `e2e/ax-demo-measure.spec.ts` (modified)
- `e2e/server.mjs` (modified)
- `lithentDocs/src/pages/RouterFiles.tsx` (modified)
- `packages/lithentVite/package.json` (modified)
- `packages/lithentVite/src/agentMcp.ts` (modified)
- `packages/lithentVite/src/plugin.ts` (modified)
- `packages/lithentVite/src/tests/build-warnings.test.ts` (modified)
- `packages/lithentVite/vite.config.ts` (modified)
- `packages/router/README.md` (modified)
- `packages/router/package.json` (modified)
- `packages/router/src/server-only.ts` (modified)
- `packages/router/src/tests/prerender.test.ts` (modified)
- `packages/router/src/tests/server-only.test.ts` (modified)
- `packages/router/src/vite.ts` (modified)
- `skills/lithent/reference/router.md` (modified)

## Phase 5 — 서버의 오류 기록과 메시지 가리기: done

Refs: RQ-2, RQ-7, RQ-8, DC-3, DC-8, M-3

- 시작 조건: DC-3, DC-8 확정.
- [x] `createStaticHandler(routes, { onError })`와 기본 `console.error` 기록.
- [x] 운영에서 서버가 그리는 오류 화면의 메시지를 가린다. 일부러 던진 메시지는 그대로 보인다.
- [x] 개발 서버의 스택이 원래 파일의 줄을 가리킨다.
- 기본 테스트: 라우터 단위 테스트를 두 코어에서 돌린다. 실패한 곳(`loader`, `action`, 미들웨어, `validateSearch`, 모듈, 그리기)마다 기록이 한 번이고, 취소된 요청·`redirect()`·404·405·`data()`는 기록이 없다.
- 끝나는 조건: 위의 테스트 통과, 라우터의 브라우저 파일 크기가 늘지 않음.

Files:

- `packages/router/src/components.tsx` (modified)
- `packages/router/src/report.ts` (added)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/tests/server-errors.test.tsx` (added)
- `packages/router/src/tests/vite.test.ts` (modified)
- `packages/router/src/vite.ts` (modified)

## Phase 6 — 브라우저 콘솔의 라우트 오류와 실수: done

Refs: RQ-2, RQ-6, RQ-7, RQ-8, DC-3, M-3

- 시작 조건: Phase 5.
- [x] 이동, 제출, fetcher, 처음 열기, 화면 그리기에서 난 오류를 한 번씩 적는다. 405에는 고칠 방법을 적는다.
- [x] 다시 그릴 때 부른 `useFetcher()`와 `useBlocker()`, `RouterProvider` 두 개의 안내.
- [x] 라우트 파일이 Node 모듈을 직접 가져온 경고의 안내를 고친다.
- [x] 크기 측정이 `NODE_ENV`를 `production`으로 둔다. 지금은 개발용 코드까지 세고 있다(9,487B 중 43B).
- 기본 테스트: 두 코어의 단위 테스트. 정상인 앱의 테스트에서 콘솔이 비어 있다. 운영 빌드의 브라우저 파일에 새 글이 없다.
- 끝나는 조건: 위의 테스트 통과, `pnpm size` 통과.

실제로 한 일:

- 개발용 블록이 문장 사이에 있으면, 블록이 지워져도 앞뒤 문장이 합쳐지지 않아 운영 파일이 20–60B 늘었다. 블록을 함수의 처음으로 옮기고, `submit()`과 fetcher에서 되풀이하던 오류 처리를 하나로 묶었다. 0.8.0과 비교해 기본 구성은 9,444B → 9,439B, 모두 내보낸 구성은 17,143B → 16,891B다.
- 화면을 그리다 난 오류는 어느 라우트의 오류 화면이 받았는지 적지 않는다. 스택이 컴포넌트를 말한다.

Files:

- `packages/router/src/action.ts` (modified)
- `packages/router/src/blocker.ts` (modified)
- `packages/router/src/components.tsx` (modified)
- `packages/router/src/fetcher.ts` (modified)
- `packages/router/src/report.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/server-only.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/tests/report.test.tsx` (added)
- `packages/router/src/tests/server-only.test.ts` (modified)
- `scripts/size-report.js` (modified)

## Phase 7 — 하이드레이션, 템플릿, 안내: 완료

Refs: RQ-2, RQ-6, RQ-8, DC-3, DC-8

- 시작 조건: Phase 6.
- [x] `lithent/ssr`이 글자, 속성, 남은 요소를 개발 중에 알린다.
- [x] 데이터 요청에 라우터가 아닌 곳이 답하면 콘솔에 적고, 그 글을 `error.data`에 넣지 않는다.
- [x] 템플릿의 오류 페이지가 `error.data`의 메시지를 보여 준다.
- [x] README, 문서 사이트(영어·한국어), `skills/lithent/`.
- 기본 테스트: `ssr` 단위 테스트를 두 코어에서. 템플릿의 타입 검사와 빌드.
- 끝나는 조건: 위의 테스트 통과.

Files:

- `createLithent/agent-app/src/root.tsx` (modified)
- `createLithent/basic/src/components/NotFound.tsx` (modified)
- `createLithent/basic/src/root.tsx` (modified)
- `createLithent/express/README.md` (modified)
- `createLithent/express/src/components/NotFound.tsx` (modified)
- `createLithent/express/src/components/Oops.tsx` (modified)
- `createLithent/express/src/root.tsx` (modified)
- `docs/ax-dx/DESIGN.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)
- `lithentDocs/src/pages/Router.tsx` (modified)
- `lithentDocs/src/pages/RouterSsr.tsx` (modified)
- `packages/router/README.md` (modified)
- `packages/router/src/report.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/tests/report.test.tsx` (modified)
- `skills/lithent/reference/router.md` (modified)
- `ssr/README.md` (modified)
- `ssr/src/helper/index.ts` (modified)
- `ssr/src/hydration.ts` (modified)
- `ssr/src/mismatch.ts` (added)
- `ssr/src/renderToString.ts` (modified)
- `ssr/src/tests/hydrationReport.test.tsx` (added)

## Phase 8 — 테스트 보강과 통합 테스트: 완료

Refs: RQ-2, RQ-6, RQ-8, DC-1, DC-3, DC-8, M-3

- 시작 조건: Phase 7.
- [x] 규칙을 하나씩 지우면 그 규칙의 테스트가 실패하는지 본다. 84개 모두 실패한다. 처음에는 18개가 지나갔다. 셋은 필요 없는 코드라 지웠고, 하나는 지워도 결과가 같은 검사였고, 열넷은 테스트를 더했다. `onError`와 리다이렉트를 보던 테스트는 라우트에 화면이 없어 그 코드를 거치지 않았다.
- [x] 전체 빌드, 두 코어의 단위 테스트, Chromium E2E, `verify:release`, `release:plan`, `pnpm size`. E2E에서 `ax-recorder.spec.ts`가 앞선 테스트의 개발 서버가 남긴 `NODE_ENV`로 개발용 앱을 만들고 있어, 빌드 전에 지우게 했다.
- [x] 저장소 밖의 `agent-app`에서 1.5의 실수를 다시 넣어 본다(M-3).
- [x] CHANGELOG와 버전.
- 끝나는 조건: 위가 모두 끝나고, 리뷰와 PR은 사용자가 정한다.

Files:

- `CHANGELOG.md` (modified)
- `RELEASING.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)
- `docs/ax-dx/MANUAL_TEST_CHECKLIST.md` (modified)
- `e2e/ax-recorder.spec.ts` (modified)
- `package.json` (modified)
- `packages/router/package.json` (modified)
- `packages/router/src/tests/report.test.tsx` (modified)
- `packages/router/src/tests/server-errors.test.tsx` (modified)
- `packages/router/src/tests/vite.test.ts` (modified)
- `ssr/src/mismatch.ts` (modified)
- `ssr/src/tests/hydrationReport.test.tsx` (modified)

## Phase 9 — 둘째 PR의 리뷰 지적 수정: done

Refs: RQ-2, RQ-6, RQ-8, DC-3, DC-8, M-3

- [x] 서버 `middleware`가 돌려준 `Response`의 글이 링크 이동, 제출, fetcher에서도 `error.data`로 온다. 0.8.0에서 되던 것이 Phase 6 뒤로 사라졌고, 콘솔은 프록시가 답했다고 틀리게 말했다. 서버가 헤더로 표시하고 브라우저가 구분한다.
- [x] `NODE_ENV`가 `development`나 `test`가 아니면 모두 운영으로 보고 메시지를 가린다. 값이나 `process`가 없는 서버도 같다.
- [x] 서버가 그린 405를 브라우저가 이어받은 뒤에도 `error.data`가 `Error`다.
- [x] `docs/router/DESIGN.md`가 HTML에서도 가리는 것과 `onError`를 말한다.
- [x] 더한 규칙 14개를 하나씩 지우면 테스트가 실패한다. 저장소 밖의 `agent-app`을 개발 서버와 운영 빌드로 열어 `middleware`의 글과 405를 확인했다.

실제로 한 일:

- 서버만 바꿔 `middleware`의 답을 데이터 형식으로 감싸는 방법은 브라우저가 0B 늘지만 버렸다. `middleware`가 압축하거나 304로 답한 것을 잘못 감싸게 된다. 헤더로 구분하면 답을 건드리지 않는다. 운영 크기는 기본 구성이 9,443B → 9,451B다(0.8.0은 9,444B, 한도 9,500B). 개발용 검사는 여전히 0B다(RQ-6).

Files:

- `CHANGELOG.md` (modified)
- `RELEASING.md` (modified)
- `docs/ax-dx/DESIGN.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)
- `docs/ax-dx/REQUIREMENTS.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `lithentDocs/src/pages/RouterSsr.tsx` (modified)
- `packages/router/README.md` (modified)
- `packages/router/src/action.ts` (modified)
- `packages/router/src/errors.ts` (modified)
- `packages/router/src/fetcher.ts` (modified)
- `packages/router/src/router.ts` (modified)
- `packages/router/src/server.tsx` (modified)
- `packages/router/src/tests/server-errors.test.tsx` (modified)
- `skills/lithent/reference/router.md` (modified)

## Phase 10 — `routes.ts` 앱의 구조 읽기: 완료

Refs: RQ-3, RQ-4, RQ-8, DC-4

- 시작 조건: DC-4와 DC-5 확정.
- [x] `routes.ts`를 실행하는 코드가 플러그인과 `typegen`에 따로 있다. 하나로 모으고, 배열을 내보내지 않는 `routes.ts`에는 이유를 말한다.
- [x] 파일의 import와 export를 읽어 화면에서 파일로, 테스트에서 파일로 따라간다. 이름은 Vite의 설정대로 찾는다.
- [x] `describeRoutes()`가 주소, 파일, 앱 전체의 답을 준다.
- 기본 테스트: 실제 파일로 만든 앱에서 세 가지 답, 별칭, 묶어서 다시 내보내는 파일, 타입만 가져오기, `gaps`.
- 끝나는 조건: 위의 테스트와 기존 라우터 테스트 통과.

Files:

- `packages/router/src/route-config.ts` (added)
- `packages/router/src/source.ts` (added)
- `packages/router/src/describe-routes.ts` (added)
- `packages/router/src/split-route.ts` (modified)
- `packages/router/src/typegen.ts` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/describe-routes.test.ts` (added)
- `docs/ax-dx/DESIGN.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)
- `docs/ax-dx/REQUIREMENTS.md` (modified)

## Phase 11 — 라우트 객체 읽기: 완료

Refs: RQ-3, RQ-4, RQ-8, DC-4

- 시작 조건: Phase 10.
- [x] 라우터를 만드는 함수에 넘긴 배열과 `RouteObject[]` 배열을 코드에서 읽는다.
- [x] 읽을 수 없는 것이 있으면 파일과 줄을 말하고 멈춘다.
- [x] `basename`과 해시 라우터의 주소를 뗀다.
- 기본 테스트: `basic` 템플릿과 `showcase/ax-demo/app`의 모양, 읽을 수 없는 모양마다 하나씩.
- 끝나는 조건: 위의 테스트 통과.

Files:

- `packages/router/src/route-objects.ts` (added)
- `packages/router/src/describe-routes.ts` (modified)
- `packages/router/src/tests/describe-routes.test.ts` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)

## Phase 12 — 명령과 MCP 도구: 완료

Refs: RQ-3, RQ-4, RQ-7, DC-4, DC-5

- 시작 조건: Phase 11.
- [x] `lithent-router routes [주소나 파일] [--json]`. `--json`이면 표준 출력에 JSON만 나온다.
- [x] MCP 도구 `lithent_get_routes`. 라우터가 없거나 이 기능이 없는 버전이면 목록에 나오지 않는다.
- 기본 테스트: 명령을 실제로 실행한 출력, 실제 개발 서버의 MCP 응답.
- 끝나는 조건: 명령과 도구의 JSON이 같다.

Files:

- `packages/router/bin/lithent-router.mjs` (modified)
- `packages/router/src/cli.ts` (added)
- `packages/router/src/typegen.ts` (modified)
- `packages/router/src/vite.ts` (modified)
- `packages/router/src/tests/cli.test.ts` (added)
- `packages/lithentVite/src/agentMcp.ts` (modified)
- `packages/lithentVite/src/appRoutes.ts` (added)
- `packages/lithentVite/src/tests/app-routes.test.ts` (added)
- `packages/lithentVite/vite.config.ts` (modified)
- `docs/vite-agent-mcp/DESIGN.md` (modified)
- `docs/vite-agent-mcp/REQUIREMENTS.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)

## Phase 13 — 안내: 완료

Refs: RQ-3, RQ-4, DC-4, DC-5

- 시작 조건: Phase 12.
- [x] `packages/router`와 `packages/lithentVite`의 README, 문서 사이트(영어·한국어), `skills/lithent/`.
- 기본 테스트: 문서 사이트 빌드.
- 끝나는 조건: 문서에 적은 출력이 실제 출력과 같다.

Files:

- `packages/router/README.md` (modified)
- `packages/lithentVite/README.md` (modified)
- `lithentDocs/src/pages/RouterFiles.tsx` (modified)
- `skills/lithent/SKILL.md` (modified)
- `skills/lithent/reference/axtape.md` (modified)
- `skills/lithent/reference/router.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)

## Phase 14 — 테스트 보강과 통합 테스트: 완료

Refs: RQ-3, RQ-4, RQ-6, RQ-7, RQ-8, DC-1, DC-4, DC-5, M-5

- 시작 조건: Phase 13.
- [x] 규칙을 하나씩 지우면 그 규칙의 테스트가 실패하는지 본다.
  - 새 파일 네 개(`source.ts`, `route-objects.ts`, `describe-routes.ts`, `cli.ts`)의 조건을 하나씩 바꿔 가며(약 850개) 테스트를 돌렸다. 테스트가 몰랐던 규칙에 테스트를 더했고, 그러면서 찾은 버그를 고쳤다. 다른 파일이 바꾸는 라우트 배열, 다른 함수가 만드는 라우터, 두 문장으로 다시 내보내는 기본 내보내기, 스타일과 HTML이 가져오는 파일을 말없이 빠뜨리거나 잘못 말했다.
  - 테스트가 모르는 채로 남은 약 90개는 대부분 바꿔도 결과가 같다(캐시, 타입 때문에 쓴 기본값). 나머지는 `.d.ts`나 마크다운 속 `<script>`처럼 답에 거의 영향이 없는 것이다.
- [x] 전체 빌드, 두 코어의 단위 테스트, Chromium E2E, `verify:release`, `release:plan`, `pnpm size`. 브라우저로 가는 파일은 한 바이트도 늘지 않아야 한다(RQ-6).
  - `verify:release`가 CommonJS 앱에서 새 타입 선언이 오류를 내는 것을 찾았다. Vite의 타입이 추론을 거쳐 선언에 들어간 탓이라, 돌려주는 모양을 직접 적어 고쳤다.
  - 다섯 앱을 0.9.0과 0.10.0으로 각각 빌드했다. 브라우저로 가는 파일의 내용은 모두 같다.
- [x] 저장소 밖에 설치한 템플릿 네 개와 데모 앱에서 확인한다(M-5).
- [x] CHANGELOG와 버전.
- 끝나는 조건: 위가 모두 끝나고, 리뷰와 PR은 사용자가 정한다.

Files:

- `CHANGELOG.md` (modified)
- `docs/ax-dx/DESIGN.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)
- `docs/ax-dx/MANUAL_TEST_CHECKLIST.md` (modified)
- `lithentDocs/src/pages/RouterFiles.tsx` (modified)
- `package.json` (modified)
- `packages/lithentVite/package.json` (modified)
- `packages/lithentVite/src/agentMcp.ts` (modified)
- `packages/router/README.md` (modified)
- `packages/router/package.json` (modified)
- `packages/router/src/describe-routes.ts` (modified)
- `packages/router/src/route-objects.ts` (modified)
- `packages/router/src/source.ts` (modified)
- `packages/router/src/tests/cli.test.ts` (modified)
- `packages/router/src/tests/describe-routes.test.ts` (modified)
- `skills/lithent/reference/router.md` (modified)

## Phase 15 — 셋째 PR의 리뷰 지적 수정: 완료

Refs: RQ-3, RQ-4, RQ-6, RQ-8, DC-4, DC-5, M-5

- [x] 코드가 바꾸는 라우트 배열을 직접 부른 `push()`만 찾았다. `for…of`, 배열을 받는 앱의 함수, `find()`의 결과, `forEach`, `delete`로 바꾸면 틀린 답을 말없이 줬다. 배열이 쓰이는 곳을 끝까지 따라간다(`changes.ts`).
- [x] 앱 밖에 읽을 수 없는 라우터가 하나 있으면(`test/render.tsx`, 스토리) 명령과 MCP 도구가 모두 멈췄다. DC-4 라의 "앱 곁의 라우터"대로 한다.
- [x] `public` 폴더의 파일을 물으면 "쓰는 라우트가 없다"고 했다. 주소로 쓰는 것은 찾지 않는다고 말한다.
- [x] 플러그인만 아는 이름을 "앱이 찾는 방법 그대로 찾는다"고 문서에 적었다. 문서를 고치고, 오류와 `gaps`가 `resolve.alias`와 `resolve.tsconfigPaths`를 알려 준다.
- [x] 이 문서의 상태와 `Files:`에서 빠진 `REQUIREMENTS.md`를 채웠다.
- [x] 반복문, `catch`, `switch` 안의 이름을 같은 이름의 import로 잘못 봤다.
- [x] 주소의 답에 컴포넌트가 등록한 AI 도구를 더했다.
- [x] `src` 같은 하위 폴더에서 실행해도 앱을 찾는다.
- [x] 파일 2,100개인 앱에서 주소 4.2초 → 2.7초, 파일 6.6초 → 2.9초, 앱 전체 7.3초 → 2.7초. 파일 사이의 걸음을 한 번만 찾는다.
- 기본 테스트: 지적마다 그 모양의 앱. 배열을 바꾸는 모양 88개, 바꿀 수도 있는 코드에 넘기는 모양 17개, 읽기만 하는 모양 44개. 새 규칙을 하나씩 바꾸면 테스트가 알아채는지도 Phase 14처럼 본다(약 660개. 남은 것은 바꿔도 결과가 같다).
- 끝나는 조건: 위의 테스트, 전체 테스트, 저장소 밖의 앱(M-5) 통과.

고치면서 더 찾은 것:

- `router.navigate()`를 부르려고 라우터를 가져온 화면이 앱의 모든 파일을 쓰는 것으로 나왔다. 라우터의 목록 앞에서 멈춘다.
- 라우터가 여러 파일에 있으면, 시작 파일이 다른 라우터의 화면까지 쓰는 것으로 나왔다.

Files:

- `CHANGELOG.md` (modified)
- `docs/ax-dx/DESIGN.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)
- `docs/ax-dx/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/ax-dx/REQUIREMENTS.md` (modified)
- `lithentDocs/src/pages/RouterFiles.tsx` (modified)
- `packages/lithentVite/src/agentMcp.ts` (modified)
- `packages/router/README.md` (modified)
- `packages/router/src/changes.ts` (added)
- `packages/router/src/cli.ts` (modified)
- `packages/router/src/code.ts` (added)
- `packages/router/src/describe-routes.ts` (modified)
- `packages/router/src/route-objects.ts` (modified)
- `packages/router/src/source.ts` (modified)
- `packages/router/src/tests/changes.test.ts` (added)
- `packages/router/src/tests/cli.test.ts` (modified)
- `packages/router/src/tests/describe-routes.test.ts` (modified)
- `packages/router/src/tests/routes-app.ts` (added)
- `skills/lithent/reference/router.md` (modified)

## Phase 16 — 화면의 크기 재기: 완료

Refs: RQ-5, RQ-6, RQ-8, DC-6, DC-9

- 시작 조건: DC-6, DC-9, DC-10 확정.
- [x] `describeRoutes()`에서 라우트를 읽는 부분을 떼어 함께 쓴다.
- [x] `screenSize()` 플러그인. 화면마다 시작 파일, 레이아웃, 화면의 파일과 거기서 이어지는 JS·CSS를 더한다.
- [x] `max` 없이 켜면 화면마다 크기를 보여 준다.
- 기본 테스트: 두 방식의 앱을 실제로 빌드해, 계산한 크기가 쓰인 파일의 크기와 같은지 본다. 라이브러리를 넣은 네 자리와 `import()`(DESIGN 1.6).
- 끝나는 조건: 위의 테스트 통과. 서버 빌드에서는 재지 않는다.

Files:

- `packages/router/src/describe-routes.ts` (modified)
- `packages/router/src/read-app.ts` (added)
- `packages/router/src/route-objects.ts` (modified)
- `packages/router/src/screen-size.ts` (added)
- `packages/router/src/source.ts` (modified)
- `packages/router/src/tests/screen-size.test.ts` (added)
- `packages/router/src/vite.ts` (modified)

## Phase 17 — 한도와 메시지: 완료

Refs: RQ-5, RQ-7, RQ-8, DC-10

- 시작 조건: Phase 16.
- [x] `max`와 `screens`. 잘못 쓴 크기와 없는 주소는 오류다.
- [x] 큰 부분, 가져온 길, 고칠 방법을 말한다.
- [x] 여러 줄로 쓴 배열을 멈추는 오류(DC-4)가 배열을 `[`로만 인용하는 것을 고친다.
- 기본 테스트: 실패한 빌드의 글, 파일을 쓰지 않는 것, 화면마다 다른 한도.
- 끝나는 조건: 위의 테스트 통과.

Files:

- `packages/router/src/code.ts` (modified)
- `packages/router/src/screen-size.ts` (modified)
- `packages/router/src/tests/describe-routes.test.ts` (modified)
- `packages/router/src/tests/screen-size.test.ts` (modified)

## Phase 18 — 안내: 완료

Refs: RQ-5, DC-6, DC-9, DC-10

- 시작 조건: Phase 17.
- [x] `packages/router`의 README, 문서 사이트(영어·한국어), `skills/lithent/`.
- 기본 테스트: 문서 사이트 빌드.
- 끝나는 조건: 문서에 적은 출력이 실제 출력과 같다.

Files:

- `lithentDocs/src/pages/RouterFiles.tsx` (modified)
- `packages/router/README.md` (modified)
- `skills/lithent/SKILL.md` (modified)
- `skills/lithent/reference/router.md` (modified)

## Phase 19 — 테스트 보강과 통합 테스트: 완료

Refs: RQ-5, RQ-6, RQ-8, DC-6, DC-9, DC-10, M-7

- 시작 조건: Phase 18.
- [x] 조건을 하나씩 바꿔 테스트가 알아채는지 본다.
  - `screen-size.ts`의 조건을 약 110개 바꿨다. 테스트가 몰랐던 것에 테스트를 더하거나, 필요 없는 코드라서 지웠다. 남은 것은 바꿔도 결과가 같거나(캐시, 타입 때문에 쓴 값), 두 파일의 내용이 글자까지 같을 때만 다르다.
- [x] 가장 낮은 Vite 8.0.0, 두 코어의 단위 테스트, 전체 빌드, `verify:release`, `release:plan`, `pnpm size`.
  - 라우터 테스트는 두 코어에서 772개씩 통과한다. 새 테스트 58개는 Vite 8.0.0에서도 통과한다.
  - Vite 8.0.0에서 원인 목록의 `@lithent/router`가 화면 전체보다 크게 나왔다. 화면의 크기는 맞았다. 이 버전은 쓰지 않는 코드를 압축할 때 지우는데, 부분의 크기는 지우기 전의 코드로 쟀다. 압축한 뒤에 남은 코드를 소스맵으로 따라가 재도록 고쳤다.
- [x] 저장소 밖에 설치한 앱에서 Chromium이 받은 파일과 비교한다(M-7).
- [x] CHANGELOG와 버전.
- 끝나는 조건: 위가 모두 끝나고, 리뷰와 PR은 사용자가 정한다.

Files:

- `CHANGELOG.md` (modified)
- `docs/ax-dx/DESIGN.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)
- `docs/ax-dx/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/ax-dx/REQUIREMENTS.md` (modified)
- `lithentDocs/src/pages/RouterFiles.tsx` (modified)
- `package.json` (modified)
- `packages/router/README.md` (modified)
- `packages/router/package.json` (modified)
- `packages/router/src/describe-routes.ts` (modified)
- `packages/router/src/read-app.ts` (modified)
- `packages/router/src/screen-size.ts` (modified)
- `packages/router/src/tests/screen-size.test.ts` (modified)

## Phase 20 — 넷째 PR의 리뷰 지적 수정: 완료

Refs: RQ-5, RQ-8, DC-6, DC-10, M-7

- [x] HTML 여러 개가 같은 시작 파일을 쓰면 정상인 앱의 빌드가 멈추거나, 무거운 페이지를 빠뜨리고 한도를 통과시켰다. Vite가 HTML을 쓰기 전의 시작 파일을 적어 두고 거기서 시작한다.
- [x] `external`이나 다른 사이트의 주소로 뺀 라이브러리를 말없이 빠뜨렸다. 크기 아래에 이름을 적는다.
- [x] 웹 워커를 세지 않는다고 문서에 적었다.
- [x] HTML에서 시작하는 테스트를 더했다. 전에는 모두 스크립트에서 바로 시작했다.
- [x] 한도를 넘은 화면은 무거운 것부터 10개만 적는다. 화면 700개인 앱에서 714줄이 나왔다.
- [x] `cssCodeSplit: false`인 앱이 주소로만 쓰는 `style.css?url`을 더했다.
- [x] 라우터가 없는 빌드(Storybook)와 옛 브라우저용 파일을 문서에 적었다.
- 기본 테스트: 지적마다 그 모양의 앱. 고치기 전 코드에서는 새 테스트가 실패하고, 새 조건을 하나씩 바꾸면 테스트가 알아챈다.
- 끝나는 조건: 위의 테스트, 전체 테스트, 저장소 밖의 앱(M-7) 통과.

고치면서 더 찾은 것:

- 두 화면이 함께 쓰는 스타일의 출처(`from …`)에 엉뚱한 파일을 적었다. Vite가 그 스타일을 다른 파일에 옮겨 적은 뒤에 봤기 때문이다.

Files:

- `docs/ax-dx/DESIGN.md` (modified)
- `docs/ax-dx/IMPLEMENT.md` (modified)
- `docs/ax-dx/MANUAL_TEST_CHECKLIST.md` (modified)
- `lithentDocs/src/pages/RouterFiles.tsx` (modified)
- `packages/router/README.md` (modified)
- `packages/router/src/screen-size.ts` (modified)
- `packages/router/src/tests/screen-size.test.ts` (modified)

## Current Handoff

- **완료**: 첫 PR(Phase 1–4)은 [#217](https://github.com/superlucky84/lithent/pull/217)로 병합하고 `@lithent/router` 0.8.0과 `@lithent/lithent-vite` 0.6.2로 발행했다. 둘째 PR(Phase 5–9)은 [#219](https://github.com/superlucky84/lithent/pull/219)로 병합하고 `@lithent/router` 0.9.0과 `lithent` 1.31.0으로 발행했다. 발행한 패키지는 M-4로 확인했다. 템플릿도 [#220](https://github.com/superlucky84/lithent/pull/220)에서 `^0.9.0`으로 올렸다.
- **셋째 PR**(Phase 10–15)은 [#222](https://github.com/superlucky84/lithent/pull/222)로 병합하고 `lithent` 1.31.1, `@lithent/lithent-vite` 0.7.0, `@lithent/router` 0.10.0으로 발행했다. 발행한 패키지는 M-6으로 확인했다.
- 템플릿은 [#223](https://github.com/superlucky84/lithent/pull/223)으로 새 버전에 올렸다.
- **넷째 PR**(화면 크기 한도, RQ-5, Phase 16–20)은 [#224](https://github.com/superlucky84/lithent/pull/224)로 병합하고 `lithent` 1.31.2와 `@lithent/router` 0.11.0으로 발행했다. 발행한 패키지는 M-8로 확인했다.
- **다음 순서**: 템플릿의 `@lithent/router`를 `^0.11.0`으로 올리는 PR을 병합한다. #188의 요구사항은 모두 끝났다. 이슈는 사용자가 정하면 닫는다.
- **막힌 것**: 없음.
- **브랜치**: `claude/inspiring-mayer-aalttk`.
