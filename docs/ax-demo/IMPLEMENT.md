# IMPLEMENT — `ax-demo`

[요구사항](./REQUIREMENTS.md) · [설계](./DESIGN.md) · [수동 검증](./MANUAL_TEST_CHECKLIST.md)

- 상태: **구현 중** (2026-12-24)

## Phase 0 — 확인 실험과 초안: done

Refs: RQ-1, RQ-2, DC-1, DC-2

- [x] 스크롤, 가림, 막힌 이동을 작은 앱에서 재현하고 axtape 도구의 결과를 어댑터 유무로 비교했다(설계 1장).
- [x] 요구사항과 설계 초안을 썼다.

Files:

- `docs/ax-demo/REQUIREMENTS.md` (added)
- `docs/ax-demo/DESIGN.md` (added)
- `docs/ax-demo/IMPLEMENT.md` (added)
- `docs/ax-demo/MANUAL_TEST_CHECKLIST.md` (added)

## Phase 1 — 버그 네 개가 있는 앱: done

Refs: RQ-1, RQ-2, RQ-3, RQ-6, DC-2

- 시작 조건: DC-1–DC-5가 정해졌다.
- [x] `showcase/ax-demo/app/`: 목록, 상품, 장바구니, 계정 화면과 가짜 API(설계 3장).
- [x] 개발 서버에 axtape와 Lithent 어댑터, 운영 빌드에 녹화기와 "Report a problem"을 붙인다.
- 기본 테스트: 타입 검사, 린트, 운영 빌드.
- 끝 조건: 네 버그를 브라우저에서 손으로 겪을 수 있다.
- [x] 390×844 Chromium에서 네 버그를 모두 겪었고, 보고 파일이 저장되는 것을 확인했다.

Files:

- `docs/ax-demo/IMPLEMENT.md` (modified)
- `pnpm-lock.yaml` (modified)
- `pnpm-workspace.yaml` (modified)
- `showcase/ax-demo/app/.gitignore` (added)
- `showcase/ax-demo/app/.prettierignore` (added)
- `showcase/ax-demo/app/.prettierrc` (added)
- `showcase/ax-demo/app/README.md` (added)
- `showcase/ax-demo/app/eslint.config.js` (added)
- `showcase/ax-demo/app/index.html` (added)
- `showcase/ax-demo/app/package.json` (added)
- `showcase/ax-demo/app/server/api.ts` (added)
- `showcase/ax-demo/app/server/products.ts` (added)
- `showcase/ax-demo/app/src/components/ConfirmLeave.tsx` (added)
- `showcase/ax-demo/app/src/components/ProductArt.tsx` (added)
- `showcase/ax-demo/app/src/components/Promo.tsx` (added)
- `showcase/ax-demo/app/src/components/Toasts.tsx` (added)
- `showcase/ax-demo/app/src/components/toasts.css` (added)
- `showcase/ax-demo/app/src/data/api.ts` (added)
- `showcase/ax-demo/app/src/data/cart.ts` (added)
- `showcase/ax-demo/app/src/data/catalog.ts` (added)
- `showcase/ax-demo/app/src/data/format.ts` (added)
- `showcase/ax-demo/app/src/data/toasts.ts` (added)
- `showcase/ax-demo/app/src/data/types.ts` (added)
- `showcase/ax-demo/app/src/devtools.ts` (added)
- `showcase/ax-demo/app/src/main.tsx` (added)
- `showcase/ax-demo/app/src/recorder.ts` (added)
- `showcase/ax-demo/app/src/root.tsx` (added)
- `showcase/ax-demo/app/src/routes.ts` (added)
- `showcase/ax-demo/app/src/routes/account.tsx` (added)
- `showcase/ax-demo/app/src/routes/cart.tsx` (added)
- `showcase/ax-demo/app/src/routes/home.tsx` (added)
- `showcase/ax-demo/app/src/routes/product.tsx` (added)
- `showcase/ax-demo/app/src/styles.css` (added)
- `showcase/ax-demo/app/src/vite-env.d.ts` (added)
- `showcase/ax-demo/app/tsconfig.json` (added)
- `showcase/ax-demo/app/vite.config.ts` (added)

## Phase 2 — 고친 파일과 버그별 테스트: done

Refs: RQ-1, RQ-2, RQ-3, RQ-7, DC-2

- 시작 조건: Phase 1.
- [x] `showcase/ax-demo/fixes/<버그>/`와, 고친 파일을 바꿔 끼우는 Vite 플러그인(`fixes.ts`).
- [x] 버그마다 검사 하나(`bugs.ts`). 측정의 성공 판정에도 이 검사를 쓴다.
- 기본 테스트: 버그마다 고치기 전 실패, 고친 뒤 통과. 두 코어.
- 끝 조건: 고친 파일 하나는 자기 버그만 없앤다.
- [x] `e2e/ax-demo.spec.ts`: Chromium에서 두 코어 18개 통과. WebKit은 스크롤 앵커링이 없어 `scroll`의 "고치기 전"만 건너뛴다. Firefox와 WebKit은 CI에서 확인한다.

Files:

- `docs/ax-demo/DESIGN.md` (modified)
- `docs/ax-demo/IMPLEMENT.md` (modified)
- `e2e/ax-demo.spec.ts` (added)
- `pnpm-lock.yaml` (modified)
- `pnpm-workspace.yaml` (modified)
- `showcase/ax-demo/bugs.ts` (added)
- `showcase/ax-demo/fixes.ts` (added)
- `showcase/ax-demo/fixes/blocker/routes/account.tsx` (added)
- `showcase/ax-demo/fixes/overlay/components/toasts.css` (added)
- `showcase/ax-demo/fixes/race/data/catalog.ts` (added)
- `showcase/ax-demo/fixes/scroll/components/Promo.tsx` (added)
- `showcase/ax-demo/package.json` (added)
- `showcase/ax-demo/tsconfig.json` (added)

## Phase 3 — 도구와 재생: done

Refs: RQ-1, RQ-2, RQ-3, DC-1, DC-2, DC-3

- 시작 조건: Phase 2.
- [x] axtape 도구가 버그마다 원인을 알려 주는지, 어댑터가 있을 때와 없을 때를 나눠 확인한다.
- [x] 운영 빌드에서 보낸 테이프가 `REPRODUCED`, 고친 뒤 `FIXED`가 된다.
- [x] 도구 구성마다 달라지는 파일을 `setups/`에 둔다.
- [x] 확인하다 나온 axtape의 빈틈 셋을 `feat/race-replay`에서 고쳤다(설계 1장).
- 끝 조건: 설계 1장의 표가 데모 앱에서 자동 테스트로 확인된다.
- [x] `e2e/ax-demo.spec.ts` 두 코어 32개가 아직 발행하지 않은 axtape(`fff1222`)로 통과한다. npm의 0.4.0으로는 스크롤 위치, 막힌 이동, 재생 테스트가 실패하므로, axtape를 발행하고 버전을 올린 뒤에 PR을 연다.

Files:

- `docs/ax-demo/DESIGN.md` (modified)
- `docs/ax-demo/IMPLEMENT.md` (modified)
- `e2e/ax-demo.spec.ts` (modified)
- `showcase/ax-demo/app/server/api.ts` (modified)
- `showcase/ax-demo/fixes/blocker/routes/account.tsx` -> `showcase/ax-demo/fixes/blocker/src/routes/account.tsx` (renamed)
- `showcase/ax-demo/fixes/overlay/components/toasts.css` -> `showcase/ax-demo/fixes/overlay/src/components/toasts.css` (renamed)
- `showcase/ax-demo/fixes/race/data/catalog.ts` -> `showcase/ax-demo/fixes/race/src/data/catalog.ts` (renamed)
- `showcase/ax-demo/fixes/scroll/components/Promo.tsx` -> `showcase/ax-demo/fixes/scroll/src/components/Promo.tsx` (renamed)
- `showcase/ax-demo/setups/axtape/src/main.tsx` (added)
- `showcase/ax-demo/setups/axtape/src/recorder.ts` (added)
- `showcase/ax-demo/setups/screenshots/src/main.tsx` (added)
- `showcase/ax-demo/setups/screenshots/src/recorder.ts` (added)
- `showcase/ax-demo/setups/screenshots/vite.config.ts` (added)
- `showcase/ax-demo/tsconfig.json` (modified)
- `showcase/ax-demo/fixes.ts` -> `showcase/ax-demo/variants.ts` (renamed)

## Phase 4 — 측정 도구: done

Refs: RQ-5, DC-1, DC-2

- 시작 조건: Phase 3.
- [x] 앱만 복사한 폴더에서 AI 에이전트를 세 가지 구성으로 돌리고, 도구 호출 수·시간·성공 여부를 남기는 스크립트.
- [x] AI에게 보이는 앱과 폴더에 버그를 알려 주는 말이 없는지 확인한다.
- 기본 테스트: AI 대신 정해진 답을 내는 가짜 에이전트로 성공, 실패, 시간 초과를 확인한다.
- 끝 조건: AI 사용량 없이 전체 흐름이 돈다.
- [x] `e2e/ax-demo-measure.spec.ts` 4개가 Chromium에서 통과한다. 실제 `claude` 프로그램은 가짜 API에 붙여 손으로 확인했다(설계 4장).

Files:

- `docs/ax-demo/DESIGN.md` (modified)
- `docs/ax-demo/IMPLEMENT.md` (modified)
- `e2e/ax-demo-measure.spec.ts` (added)
- `e2e/ax-demo.spec.ts` (modified)
- `e2e/tsconfig.json` (modified)
- `playwright.config.ts` (modified)
- `showcase/ax-demo/app/server/api.ts` (modified)
- `showcase/ax-demo/bugs.ts` (modified)
- `showcase/ax-demo/measure/agent.ts` (added)
- `showcase/ax-demo/measure/fake-agent.ts` (added)
- `showcase/ax-demo/measure/processes.ts` (added)
- `showcase/ax-demo/measure/results.ts` (added)
- `showcase/ax-demo/measure/run.ts` (added)
- `showcase/ax-demo/measure/workspace.ts` (added)
- `showcase/ax-demo/package.json` (modified)
- `showcase/ax-demo/results/.gitignore` (added)
- `showcase/ax-demo/setups/screenshots/README.md` (added)
- `showcase/ax-demo/tsconfig.json` (modified)
- `showcase/ax-demo/variants.ts` (modified)

## Phase 4a — 측정 전에 고치는 lithent 버그: done

Refs: RQ-1, RQ-5, DC-6

- 시작 조건: Phase 4, DC-6이 정해졌다.
- [x] 다시 그릴 때 `undefined`가 된 prop과 빠진 prop을 없던 때로 돌린다. 두 코어와 SSR.
- [x] 다시 그리기 기록에 컴포넌트 이름과 앱의 함수·파일이 나온다. `@lithent/hmr-parser`와 `@lithent/router/axtape`.
- 기본 테스트: 두 코어의 단위 테스트, 데모 앱의 E2E.
- 끝 조건: 두 코어의 전체 테스트가 통과하고 크기 예산을 지킨다.
- [x] 단위 테스트가 두 코어에서 모두 통과한다(기본 코어 715개, concurrent 456개, 라우터 407개씩). Chromium E2E는 설정대로 `workers: 1`에서 두 코어 198개가 통과한다. 개발 서버 하나를 함께 쓰므로 `--workers`를 늘리면 HMR 테스트가 다른 테스트의 페이지를 새로고침한다.
- [x] axtape 0.5.0을 npm에서 받아 쓴다. 데모, 측정 도구, 녹화기의 E2E가 이 버전으로 통과한다.

Files:

- `CHANGELOG.md` (modified)
- `docs/ax-demo/DESIGN.md` (modified)
- `docs/ax-demo/IMPLEMENT.md` (modified)
- `docs/ax-runtime/DESIGN.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `e2e/ax-demo.spec.ts` (modified)
- `lithentConcurrent/src/render.ts` (modified)
- `packages/hmrParser/src/strings.ts` (modified)
- `packages/hmrParser/src/tests/bootstrap.test.ts` (modified)
- `packages/router/src/axtape.tsx` (modified)
- `package.json` (modified)
- `packages/router/src/tests/axtape.test.tsx` (modified)
- `pnpm-lock.yaml` (modified)
- `pnpm-workspace.yaml` (modified)
- `showcase/ax-demo/app/package.json` (modified)
- `src/render.ts` (modified)
- `src/tests/core-inputValue.test.tsx` (modified)
- `src/tests/core-undefinedProps.test.tsx` (added)
- `src/utils/index.ts` (modified)
- `src/utils/unsetProp.ts` (added)
- `ssr/src/renderToString.ts` (modified)
- `ssr/src/tests/renderToString.test.tsx` (modified)

## Phase 4b — 첫 PR의 리뷰와 수정: done

Refs: RQ-1, RQ-5, RQ-7, DC-1, DC-2, DC-6

- 시작 조건: Phase 4a. 사용자가 PR 전에 리뷰를 먼저 하고 지적을 모두 고치기로 했다(2026-12-24).
- [x] 코어·SSR·라우터·hmr-parser와, 데모 앱·측정 도구를 둘로 나눠 읽기 전용으로 리뷰했다.
- [x] prop을 넣고 지우는 코드를 두 코어가 함께 쓰는 `src/utils/updateProps.ts`로 모으고, 없어진 `value`가 `defaultValue`로 돌아가던 것을 비우도록 고쳤다(DC-6).
- [x] 라우터의 나머지 컴포넌트와 이름 없는 default export도 이름을 갖는다.
- [x] Firefox와 WebKit에서 실패했을 E2E 두 곳(건너뛴 테스트의 뒷정리, Chromium으로만 되는 재생)을 고쳤다. WebKit에서 건너뛰던 `scroll` 테스트는 이제 통과해 건너뛰지 않는다.
- [x] 측정 도구: 멈추면 모두 끝내기, `src/`만 고치기, 정해 둔 환경 변수만 넘기기, 가게만 여는 브라우저, 도구 서버가 뜬 것을 확인하기, 버린 실행 남기기, 결과를 차례로 쓰기, 죽은 브라우저를 실패로 세지 않기(설계 4장).
- [x] 검사: 튀어 돌아오는 목록과 버튼의 일부만 여는 수정은 고친 것으로 세지 않는다(설계 3장).
- [x] 앱: "Place order"를 빠르게 두 번 눌러도 주문은 하나다.
- 기본 테스트: 고친 동작마다 그것을 잡는 테스트. 실제 `claude` 프로그램의 제한은 가짜 API로 손으로 확인한다(설계 4장).
- 끝 조건: 두 코어의 전체 테스트와 세 브라우저의 데모 테스트가 통과한다.
- [x] 첫 CI에서 드러난 두 가지를 고쳤다. CI의 넓은 글꼴에서 배너 글이 두 줄이 되어 바르게 고친 앱도 24px 움직였다. 글을 줄여 글꼴이 판정을 바꾸지 않게 했다. 멈추기 테스트는 임시 폴더의 경로가 길어 Chrome이 소켓을 만들지 못했다.
- [x] 기본 코어 731개, concurrent 468개, 라우터 408개씩, 위성 패키지(두 코어)와 도구 테스트가 통과한다. Chromium E2E는 210개가 통과하고 2개는 전부터 건너뛰던 것이다. 데모와 녹화기의 E2E는 Firefox와 WebKit에서도 통과한다. 측정 도구를 지키는 코드 다섯 곳을 되돌리면 테스트가 실패한다.

Files:

- `CHANGELOG.md` (modified)
- `RELEASING.md` (modified)
- `docs/ax-demo/DESIGN.md` (modified)
- `docs/ax-demo/IMPLEMENT.md` (modified)
- `docs/element/DESIGN.md` (modified)
- `docs/router/DESIGN.md` (modified)
- `e2e/ax-demo-measure.spec.ts` (modified)
- `e2e/ax-demo.spec.ts` (modified)
- `lithentConcurrent/package.json` (modified)
- `lithentConcurrent/src/render.ts` (modified)
- `package.json` (modified)
- `packages/hmrParser/package.json` (modified)
- `packages/hmrParser/src/strings.ts` (modified)
- `packages/hmrParser/src/tests/bootstrap.test.ts` (modified)
- `packages/hmrParser/src/transform/componentRegister.ts` (modified)
- `packages/hmrParser/src/utils/ast/componentCollector.ts` (modified)
- `packages/lithentVite/package.json` (modified)
- `packages/lithentVite/src/agentMcp.ts` (modified)
- `packages/router/package.json` (modified)
- `packages/router/src/axtape.tsx` (modified)
- `packages/router/src/fetcher.ts` (modified)
- `packages/router/src/tests/axtape.test.tsx` (modified)
- `showcase/ax-demo/app/README.md` (modified)
- `showcase/ax-demo/app/server/api.ts` (modified)
- `showcase/ax-demo/app/src/data/catalog.ts` (modified)
- `showcase/ax-demo/app/src/routes/cart.tsx` (modified)
- `showcase/ax-demo/bugs.ts` (modified)
- `showcase/ax-demo/fixes/race/src/data/catalog.ts` (modified)
- `showcase/ax-demo/measure/agent.ts` (modified)
- `showcase/ax-demo/measure/fake-agent.ts` (modified)
- `showcase/ax-demo/measure/processes.ts` (modified)
- `showcase/ax-demo/measure/results.ts` (modified)
- `showcase/ax-demo/measure/run.ts` (modified)
- `showcase/ax-demo/measure/workspace.ts` (modified)
- `showcase/ax-demo/setups/screenshots/README.md` (modified)
- `src/hook/internal/unmount.ts` (modified)
- `src/render.ts` (modified)
- `src/tests/core-undefinedProps.test.tsx` (modified)
- `src/utils/predicator.ts` (modified)
- `src/utils/unsetProp.ts` (deleted)
- `src/utils/updateProps.ts` (added)
- `ssr/src/helper/index.ts` (modified)
- `ssr/src/renderToString.ts` (modified)
- `ssr/src/tests/renderToString.test.tsx` (modified)

## Phase 5 — 측정: done

Refs: RQ-5, DC-1, DC-3

- 시작 조건: Phase 4b. axtape와 고친 lithent 패키지가 npm에 발행됐고(DC-6), 앱의 버전을 올렸고, 사용자가 예상 사용량을 보고 승인했다.
- [x] 사용량을 어림하는 시험 측정 3회를 했고, 거기서 드러난 대로 셸에서 되는 명령을 AI에게 알려 주게 했다(설계 4장).
- [x] 버그 네 개 × 구성 세 개 × 5번. 모델·버전·날짜와 함께 `results.json`에 남긴다. 2026-12-24에 Sonnet 5.6으로 60회를 돌렸고 $10.65가 들었다.
- 끝 조건: 빠진 실행이 없고, 실패한 실행도 그대로 실린다.
- [x] 모두 고쳐서, 같은 조건으로 Haiku 5.5도 60회 돌렸다($1.20). 결과는 모델마다 `results/<모델>/`에 둔다.
- [x] 120회가 모두 있고 버린 실행은 없다. 두 모델과 세 구성에서 모두 고쳤고, `race`에서만 도구가 호출을 줄였다(설계 4장).

Files:

- `RELEASING.md` (modified)
- `docs/ax-demo/DESIGN.md` (modified)
- `docs/ax-demo/IMPLEMENT.md` (modified)
- `pnpm-lock.yaml` (modified)
- `showcase/ax-demo/app/package.json` (modified)
- `showcase/ax-demo/measure/agent.ts` (modified)
- `showcase/ax-demo/measure/run.ts` (modified)
- `showcase/ax-demo/results/claude-haiku-5-5/results.json` (added)
- `showcase/ax-demo/results/claude-sonnet-5-6/results.json` (added)

## Phase 6 — 상태 전달을 보여 주는 페이지: done

Refs: RQ-3, RQ-4, RQ-5, DC-4, DC-5, DC-7, M-1

- 시작 조건: Phase 5. 사용자가 페이지의 중심을 "비교"에서 "상태 전달"로 바꿨다(DC-7).
- [x] 네 버그를 겪고 "Send to Agent"를 눌러, 넘어간 테이프와 화면을 `handoff/recorded/`에 남긴다. `race`는 운영 빌드의 신고와 재생 결과(`REPRODUCED`, `FIXED`)도 남긴다.
- [x] 그 기록과 측정 결과로 영어와 한국어 페이지를 만들고, 문서 사이트와 함께 `/lithent/ax-demo/`에 배포되게 한다. 문서의 AI 에이전트 안내에서 연결한다.
- [x] 로컬에서 데모를 해 보는 방법을 README와 페이지에 적었다. 적은 명령을 저장소 밖에서 그대로 돌려, 연결한 MCP 서버로 테이프가 오는 것까지 확인했다.
- [x] 라우터 README에 개발용 어댑터를 붙이는 방법을 더했다.
- 기본 테스트: 새로 넘긴 테이프에도 페이지가 가리키는 줄이 있다. 페이지의 숫자가 결과 파일과 같다.
- [x] Chromium(두 코어), Firefox에서 데모 테스트 전체, WebKit에서 이어받기 테스트가 통과했다. 원인이 빠진 테이프는 빌드가 멈추고, 어댑터를 떼거나 숫자와 그림을 바꾸면 테스트가 실패한다.

Files:

- `.github/workflows/docs.yml` (modified)
- `docs/ax-demo/DESIGN.md` (modified)
- `docs/ax-demo/IMPLEMENT.md` (modified)
- `docs/ax-demo/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/ax-demo/REQUIREMENTS.md` (modified)
- `e2e/ax-demo-page.spec.ts` (added)
- `e2e/ax-demo.spec.ts` (modified)
- `lithentDocs/src/pages/AgentGuide.tsx` (modified)
- `lithentDocs/src/pages/AgentGuide_ko.tsx` (modified)
- `packages/router/README.md` (modified)
- `playwright.config.ts` (modified)
- `scripts/ci-build-artifacts.mjs` (modified)
- `showcase/ax-demo/README.md` (added)
- `showcase/ax-demo/handoff/lines.ts` (added)
- `showcase/ax-demo/handoff/record.ts` (added)
- `showcase/ax-demo/handoff/recorded/blocker.json` (added)
- `showcase/ax-demo/handoff/recorded/blocker.png` (added)
- `showcase/ax-demo/handoff/recorded/overlay.json` (added)
- `showcase/ax-demo/handoff/recorded/overlay.png` (added)
- `showcase/ax-demo/handoff/recorded/race.json` (added)
- `showcase/ax-demo/handoff/recorded/race.png` (added)
- `showcase/ax-demo/handoff/recorded/replays.json` (added)
- `showcase/ax-demo/handoff/recorded/scroll.json` (added)
- `showcase/ax-demo/handoff/recorded/scroll.png` (added)
- `showcase/ax-demo/handoff/recorded/send.png` (added)
- `showcase/ax-demo/handoff/steps.ts` (added)
- `showcase/ax-demo/package.json` (modified)
- `showcase/ax-demo/page/build.ts` (added)
- `showcase/ax-demo/page/copy.ts` (added)
- `showcase/ax-demo/page/style.css` (added)
- `showcase/ax-demo/tsconfig.json` (modified)

## Phase 7 — 테스트 보강: done

Refs: RQ-4, RQ-5, RQ-6, RQ-7, DC-1, DC-2

- [x] 버그와 고친 파일의 핵심 줄을 하나씩 되돌려 테스트가 잡는지 본다. 고친 파일을 앱의 원래 파일로 바꾸면 5개, 앱을 고친 파일로 바꾸면 4개가 모두 실패했다.
- [x] 느린 기계에서도 같은 결과가 나오는지 부하를 걸고 반복한다. 네 코어를 모두 바쁘게 두고 Chromium 23개가 통과했다.
- [x] 앱 소스에 버그를 알려 주는 표시가 없는지 본다. 없다.
- [x] 다시 그리기의 시각을 테이프의 시계에 맞춘다(설계 1장). 페이지는 이제 그 시각을 보여 준다. 시계를 되돌리면 단위 테스트와 이어받기 테스트가 실패한다.
- [x] 배포를 준비한다: `@lithent/router` 0.7.2의 버전, `CHANGELOG.md`, `RELEASING.md`. 발행은 병합 뒤 따로 승인받는다.

Files:

- `CHANGELOG.md` (modified)
- `RELEASING.md` (modified)
- `docs/ax-demo/DESIGN.md` (modified)
- `docs/ax-demo/IMPLEMENT.md` (modified)
- `docs/ax-runtime/DESIGN.md` (modified)
- `e2e/ax-demo.spec.ts` (modified)
- `packages/router/package.json` (modified)
- `packages/router/src/axtape.tsx` (modified)
- `packages/router/src/tests/axtape.test.tsx` (modified)
- `showcase/ax-demo/handoff/lines.ts` (modified)
- `showcase/ax-demo/handoff/recorded/blocker.json` (modified)
- `showcase/ax-demo/handoff/recorded/overlay.json` (modified)
- `showcase/ax-demo/handoff/recorded/race.json` (modified)
- `showcase/ax-demo/handoff/recorded/replays.json` (modified)
- `showcase/ax-demo/handoff/recorded/scroll.json` (modified)
- `showcase/ax-demo/page/build.ts` (modified)
- `showcase/ax-demo/page/copy.ts` (modified)
- `skills/lithent/reference/axtape.md` (modified)

## Phase 8 — 통합 테스트와 마무리: done

Refs: RQ-6, RQ-7, DC-4, M-1

- [x] 세 브라우저의 CI에서 전체 테스트가 통과한다. PR과 `main` 모두 첫 시도에 통과했다.
- [x] 구현 전체를 한 번에 리뷰한다. #183에서 사용자가 정한 방식이다. 심각한 지적은 없었고 나머지는 모두 고쳤다. 큰 것은 넷이다.
  - 페이지가 `scroll`의 원인을 잘못 설명했다. 배너가 목록을 민 것이 아니라, 돌아온 순간 이미 어긋나 있었고 브라우저가 그 자리를 지켰다.
  - 페이지가 네 버그 모두 테이프를 주고 잰 것처럼 읽혔다. 테이프는 `race`에만 있었고, 나머지에는 axtape의 도구만 있었다.
  - 어댑터의 시계 수정이 `window`가 없는 곳에서 오류를 냈다.
  - 라우터 README의 `connect` 명령에 개발 서버의 주소가 없어, 에이전트를 먼저 켜면 테이프가 닿지 않았다.
- [x] PR [#214](https://github.com/superlucky84/lithent/pull/214). 사용자 승인을 받아 병합하고 `@lithent/router` 0.7.2를 발행했다(2026-12-25, `RELEASING.md`). 페이지는 <https://superlucky84.github.io/lithent/ax-demo/>에 있다.

Files:

- `RELEASING.md` (modified)
- `docs/ax-demo/DESIGN.md` (modified)
- `docs/ax-demo/IMPLEMENT.md` (modified)
- `e2e/ax-demo-page.spec.ts` (modified)
- `packages/router/README.md` (modified)
- `packages/router/src/axtape.tsx` (modified)
- `packages/router/src/tests/axtape-server.test.tsx` (added)
- `packages/router/src/tests/axtape.test.tsx` (modified)
- `showcase/ax-demo/README.md` (modified)
- `showcase/ax-demo/handoff/lines.ts` (modified)
- `showcase/ax-demo/handoff/record.ts` (modified)
- `showcase/ax-demo/page/build.ts` (modified)
- `showcase/ax-demo/page/copy.ts` (modified)
- `showcase/ax-demo/page/style.css` (modified)
- `skills/lithent/reference/axtape.md` (modified)

## Phase 9 — `lithent/live` 자가 수정 패널

Refs: RQ-4, RQ-6, DC-4

- 시작 조건: 둘째 PR 병합. 무엇을 보여 줄지 사용자와 정한다(TBD).
- [ ] 정한 내용을 `DESIGN.md`에 적고 구현한다. 키와 인터넷 없이 돌아야 한다.
- 기본 테스트: 두 코어에서 패널이 오류를 받고 고친 코드로 돌아온다.
- 끝 조건: 셋째 PR. 이슈 #184는 이때 닫는다.

## Current Handoff

- **완료**: Phase 0–8, 설계 결정 DC-1–DC-7. 두 PR([#213](https://github.com/superlucky84/lithent/pull/213), [#214](https://github.com/superlucky84/lithent/pull/214))을 병합하고 npm에 발행했다(`RELEASING.md`). 앱은 발행한 버전을 쓴다. 페이지는 공개됐다.
- **다음 순서**: Phase 9의 `lithent/live` 패널. 무엇을 보여 줄지 사용자와 먼저 정한다. 측정은 끝났고 더 하지 않는다(DC-7).
- **막힌 것**: 없음.
- **사용자가 확인할 것**: M-1. 실제 AI가 "Send to Agent"를 받아 고치는지 본다.
- **만들다 찾은 것**: 설계 1장의 표에서 `기록만`인 것은 고치지 않았다.
- **브랜치**: `claude/inspiring-mayer-aalttk` (`main` `ae3c9c2`에서 다시 시작).
