# 템플릿 컴파일러 구현 기록

## Phase 1 — 본문 및 문서 스캔 완료

Refs: RQ-1, RQ-2, DC-1, DC-2, M-1, M-2

- 진입 기준은 두 API에서의 재현과 기존 파서 테스트 126개 통과다.
- [x] 공통 마크업 시작 판정과 JS 스캐너를 수정하고 두 API에서 원문 보존 및 변환을 검증했다.
- 종료 기준은 M-1, M-2 및 기존 파서 테스트 통과다.

- 결과 — 파서 137/137, 파서 TypeScript 검사, Vite 8.3.6 플러그인 5/5 및 실제 load 경로의 추가 사례 4개 통과. Vite는 저장소 지정 버전을 설치한 임시 디렉터리에서 현재 파서 소스를 번들해 검사했다.

Files:
- `docs/template-compiler/REQUIREMENTS.md` (added)
- `docs/template-compiler/DESIGN.md` (added)
- `docs/template-compiler/IMPLEMENT.md` (added)
- `docs/template-compiler/MANUAL_TEST_CHECKLIST.md` (added)
- `packages/lithentTemplateParser/GRAMMAR.md` (modified)
- `packages/lithentTemplateParser/src/docPipe/scan.ts` (modified)
- `packages/lithentTemplateParser/src/parser/lexer.ts` (modified)
- `packages/lithentTemplateParser/src/parser/markup.ts` (added)
- `packages/lithentTemplateParser/src/tests/regressions.test.ts` (modified)

사용자는 1단계 이후 남은 구현을 계속 진행하도록 선택했다. Phase 2부터 Phase 4까지 순서대로 검증한다.

## Phase 2 — 코드 생성과 진단 완료

Refs: RQ-3, RQ-4, RQ-5, RQ-6, DC-3, DC-4, DC-5, M-3, M-4, M-5

- 진입 기준은 Phase 1의 범위 탐색 검증 완료다.
- [x] 식 생성, 반복 바인딩, 중첩 옵션, 파서 오류, Vite 위치와 맵을 수정한다.
- 기본 검사는 파서와 플러그인 테스트다. 종료 기준은 M-3부터 M-5까지의 재현 해소다.

- 결과 — 파서 137개, 파서 타입 검사, Vite 8 플러그인 5개 통과. M-3·M-4의 재현 입력을 다시 실행했다. 여러 줄 템플릿 뒤의 식별자는 빌드 맵에서 원본 7행 14열로 역매핑됐다.

Files:
- `docs/template-compiler/IMPLEMENT.md` (modified)
- `packages/lithentTemplateParser/GRAMMAR.md` (modified)
- `packages/lithentTemplateParser/src/codegen/createElement.ts` (modified)
- `packages/lithentTemplateParser/src/compiler.ts` (modified)
- `packages/lithentTemplateParser/src/docPipe/index.ts` (modified)
- `packages/lithentTemplateParser/src/parser/ast.ts` (modified)
- `packages/lithentTemplateParser/src/parser/lexer.ts` (modified)
- `packages/lithentTemplateParser/src/parser/parser.ts` (modified)
- `packages/lithentTemplateParser/src/parser/tokens.ts` (modified)
- `packages/lithentTemplateVite/src/plugin.ts` (modified)

## Phase 3 — Test Hardening 완료

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, M-1, M-2, M-3, M-4, M-5

- 진입 기준은 두 구현 단계 완료다.
- [x] 표현식과 본문의 유사 입력, 중첩과 기본 옵션, 올바른 형제 분기를 대조한다.
- 기본 검사는 전체 파서 테스트다. 종료 기준은 정상 입력과 오류 입력의 회귀 사례 통과다.

- 결과 — 파서 156/156. 5종 줄바꿈, 중첩 진단의 원본 열, 옵션 전달, 팩토리 수신 객체와 사용자 변수 바인딩, 단락 평가를 검증했다.

Files:
- `docs/template-compiler/IMPLEMENT.md` (modified)
- `packages/lithentTemplateParser/src/tests/regressions.test.ts` (modified)

## Phase 4 — Integration Test 완료

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, M-1, M-2, M-3, M-4, M-5

- 진입 기준은 파서 회귀 테스트 통과다.
- [x] Vite 8의 .ltsx 로드 결과 및 SSR 출력과 빌드 맵을 검사한다.
- 기본 검사는 두 패키지 테스트다. 종료 기준은 검증표 결과와 작업 트리 기록이다.

- 결과 — Vitest 4.1.12와 Vite 8.3.6 환경에서 파서 156/156, 플러그인 7/7 통과. 플러그인 테스트에는 실제 프로덕션 빌드, 출력 번들의 SSR 실행, 빌드 맵 역조회, 중첩 지시자 경고 위치 검사가 포함된다. 두 패키지 TypeScript 검사와 변경된 구현 및 테스트 ESLint 검사도 통과했다. 작업 공간의 기본 Vite가 5.4.8이어서 지정 버전 검증은 임시 디렉터리에 현재 소스를 복사해 진행했다.

Files:
- `docs/template-compiler/IMPLEMENT.md` (modified)
- `docs/template-compiler/MANUAL_TEST_CHECKLIST.md` (modified)
- `packages/lithentTemplateVite/src/tests/plugin.test.ts` (modified)
- `packages/lithentTemplateVite/src/tests/fixtures/compiler-boundaries.ltsx` (added)
- `packages/lithentTemplateVite/src/tests/fixtures/nested-error.ltsx` (added)

## Phase 5 — 호환성 수정 완료

Refs: RQ-7, RQ-8, RQ-9, RQ-10, DC-6, DC-7, DC-8, DC-9, M-6, M-7, M-8, M-9

- 진입 — f1f6e2a의 Vite·Chromium 재현 결과와 이전 163개 파서·플러그인 검사.
- [x] 스캐너, 코드 생성, DOM 및 SSR을 수정한다. 기본 검사는 파서와 SSR 테스트이며 종료 기준은 재현 사례의 해소다.

- 결과 — 파서 156개와 SSR 15개 통과. 실제 브라우저에서 직접 행과 명시적 행 그룹의 클릭, SVG 이름과 폼 초기값을 확인했다.

Files:
- `docs/template-compiler/DESIGN.md` (modified)
- `docs/template-compiler/IMPLEMENT.md` (modified)
- `docs/template-compiler/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/template-compiler/REQUIREMENTS.md` (modified)
- `experiments/static-dynamic/overlay.mjs` (modified)
- `lithentConcurrent/src/render.ts` (modified)
- `lithentDocs/src/pages/Example17.tsx` (modified)
- `lithentDocs/src/pages/Example17_ko.tsx` (modified)
- `packages/lithentTemplateParser/GRAMMAR.md` (modified)
- `packages/lithentTemplateParser/package.json` (modified)
- `packages/lithentTemplateParser/src/codegen/callbacks.ts` (added)
- `packages/lithentTemplateParser/src/codegen/createElement.ts` (modified)
- `packages/lithentTemplateParser/src/docPipe/index.ts` (modified)
- `packages/lithentTemplateParser/src/docPipe/scan.ts` (modified)
- `packages/lithentTemplateParser/src/parser/parser.ts` (modified)
- `packages/lithentTemplateParser/src/tests/regressions.test.ts` (modified)
- `pnpm-lock.yaml` (modified)
- `src/render.ts` (modified)
- `src/utils/domNamespace.ts` (added)
- `src/utils/universalRef.ts` (modified)
- `ssr/src/hydration.ts` (modified)
- `ssr/src/renderToString.ts` (modified)

## Phase 6 — Test Hardening 완료

Refs: RQ-7, RQ-8, RQ-9, RQ-10, M-6, M-7, M-8, M-9

- 진입 — 구현 완료. [x] 정상 대조군, 중첩, 이벤트 및 폼 이스케이프 회귀 검사를 추가한다. 종료 기준은 파서·SSR·코어 테스트 통과다.

- 결과 — 파서 173/173, 기본 코어 283/283, concurrent 코어 377/377, 각 코어에서 SSR 19/19 통과. 기본 코어 행렬 검사 두 건은 동시 실행 시 5초 제한을 넘겨 단독 재실행에서 20초 제한으로 전체를 검증했다.

Files:
- `docs/template-compiler/IMPLEMENT.md` (modified)
- `lithentDocs/src/pages/Example17.tsx` (modified)
- `packages/lithentTemplateParser/src/tests/regressions.test.ts` (modified)
- `src/tests/core-edgeRegressions.test.tsx` (modified)
- `ssr/src/tests/renderToString.test.tsx` (modified)

## Phase 7 — Integration Test 완료

Refs: RQ-7, RQ-8, RQ-9, RQ-10, M-6, M-7, M-8, M-9

- 진입 — 회귀 검사 완료. [x] Vite 변환과 Chromium의 실제 HTML 파싱, hydration 전후 값 및 클릭을 검사한다. 종료 기준은 검증표 완료다.

- 결과 — 파서 174/174, Vite 플러그인 7/7과 빌드 맵 역조회 통과. Chromium 151에서 두 코어 각각 10개 시나리오를 확인했다. 파서·플러그인·두 코어·SSR TypeScript 검사 및 변경 소스 ESLint 통과. Node 24.19.0에서 지정된 Vite 8.3.6 및 Vitest 4.1.12를 임시 디렉터리에 설치해 현재 소스를 검사했다.
- 콜백의 JS/TS 바인딩 판정에 추가한 @babel/parser는 컴파일 단계의 의존성이다. 동일한 esbuild 설정으로 파서 단독 ESM을 minify·gzip한 크기는 기준 커밋 약 13 KB에서 약 90 KB로 증가했다.

Files:
- `docs/template-compiler/IMPLEMENT.md` (modified)
- `docs/template-compiler/MANUAL_TEST_CHECKLIST.md` (modified)
- `packages/lithentTemplateParser/src/codegen/callbacks.ts` (modified)
- `packages/lithentTemplateParser/src/tests/regressions.test.ts` (modified)
- `packages/lithentTemplateVite/src/tests/fixtures/compiler-boundaries.ltsx` (modified)
- `packages/lithentTemplateVite/src/tests/plugin.test.ts` (modified)

## Phase 8 — 컴파일 및 SSR 수정 완료

Refs: RQ-11, RQ-12, RQ-13, RQ-14, DC-10, DC-11, DC-12, DC-13

- 진입은 c66a85c에서 확인한 7개 유형이다. [x] 두 컴파일 진입점과 SSR 경로를 수정하고 기존 재현 스크립트로 동작을 확인한다.

- 결과 — 기존 파서 174개 통과. 이전 재현 스크립트에서 클래스 정규식, 콜백 3종, 두 진단, SSR 텍스트·표·폼·CR을 재실행해 기대값을 확인했다.

Files:
- `docs/template-compiler/DESIGN.md` (modified)
- `docs/template-compiler/IMPLEMENT.md` (modified)
- `docs/template-compiler/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/template-compiler/REQUIREMENTS.md` (modified)
- `packages/lithentTemplateParser/GRAMMAR.md` (modified)
- `packages/lithentTemplateParser/src/codegen/callbacks.ts` (modified)
- `packages/lithentTemplateParser/src/docPipe/scan.ts` (modified)
- `packages/lithentTemplateParser/src/parser/parser.ts` (modified)
- `pnpm-lock.yaml` (modified)
- `ssr/package.json` (modified)
- `ssr/src/hydration.ts` (modified)
- `ssr/src/renderToString.ts` (modified)

## Phase 9 — Test Hardening 완료

Refs: RQ-11, RQ-12, RQ-13, RQ-14, M-10, M-11, M-12, M-13

- 구현 뒤 [x] 정상 대조군, 오류 좌표, 기존 DOM 재사용과 갱신을 저장소 회귀 테스트에 추가하고 패키지 검사를 통과한다.

- 결과 — 파서 191/191 통과. 기본·concurrent 코어에서 각각 SSR 31/31 통과. 보간식의 첫 위치와 마지막 위치, 같은 DOM 버튼·열의 재사용, 중첩 옵션·엔티티 및 CRLF를 검증했다.

Files:
- `docs/template-compiler/IMPLEMENT.md` (modified)
- `packages/lithentTemplateParser/src/tests/regressions.test.ts` (modified)
- `ssr/src/tests/renderToString.test.tsx` (modified)

## Phase 10 — Integration Test 완료

Refs: RQ-11, RQ-12, RQ-13, RQ-14, DC-14, M-10, M-11, M-12, M-13, M-14

- 회귀 검사 뒤 [x] Vite 빌드 및 두 코어의 실제 Chromium 결과를 검증표에 기록한다.

- 결과 — 최종 파서 192/192, Vite 플러그인 7/7, 기본 코어 283/283, concurrent 코어 377/377, SSR은 양쪽에서 각각 31/31 통과. Chromium 151.0.7922.173에서 코어별 11개 시나리오로 직접 렌더·SSR·hydration을 대조했다. 타입 검사와 변경 소스 ESLint 통과.
- 배포 검사 — HTML 파서를 ESM 보조 파일로 나눠 hydration 전용 소비자에서 제거되는지 확인했다. Vite 8.3.6 프로덕션 빌드와 로컬 pack을 사용했다. 검증 환경은 Node 24.19.0, Vitest 4.1.12다.

Files:
- `docs/template-compiler/DESIGN.md` (modified)
- `docs/template-compiler/IMPLEMENT.md` (modified)
- `docs/template-compiler/MANUAL_TEST_CHECKLIST.md` (modified)
- `packages/lithentTemplateParser/src/docPipe/scan.ts` (modified)
- `packages/lithentTemplateParser/src/tests/regressions.test.ts` (modified)
- `packages/lithentTemplateVite/src/tests/fixtures/compiler-boundaries.ltsx` (modified)
- `packages/lithentTemplateVite/src/tests/plugin.test.ts` (modified)
- `ssr/package.json` (modified)
- `ssr/vite.config.js` (modified)

## main 병합 및 PR 리뷰 반영 완료

- `origin/main`(`aaa3a29`, `lithent 1.26.2` + `onRenderError`/`<ErrorBoundary>`) 병합 및 충돌 해소.
- 릴리스 버전 정렬: `lithent` `1.27.0`, `lithent-concurrent` `0.3.0`, `@lithent/lithent-template-parser` `0.1.4`, `@lithent/lithent-template-vite` `0.2.1`, `@lithent/lithent-vite` `0.4.2` (`CHANGELOG.md` 2026-11-30 통합 섹션).
- PR #141 리뷰 후속 수정:
  - `packages/lithentTemplateParser/src/docPipe/scan.ts`: ASI 뒤 `function`/`async function` 선언 다음 정규식이 템플릿으로 오판되는 경계 수정 및 회귀 테스트 2건 추가(`regressions.test.ts`).
  - `src/render.ts`: `findRealParentElement` 및 `parent` null-guard 보강, `wDomToDom` 내부 `getParent` 지역 변수 섀도잉 해소(`getChildParent`), `makeParentGetter` 격리 스코프 유지.
  - `ssr/src/hydration.ts`: 암묵적 테이블 섹션 언래핑 전후 노드 필터링 및 `namespaceURI !== SVG_NS` 가드 추가.
  - `experiments/static-dynamic/overlay.mjs`: `src/render.ts` 타입 주석에 맞춰 패치 앵커 갱신.
  - `packages/lithentTemplateParser/vite.config.js` · `README.md`: `@babel/parser`, `magic-string`을 `external`로 분리하고 ESM/CJS 출력으로 정리(`dist/` 2.7 MB → 388 KB, `index.mjs` 41.43 KB / `index.umd.cjs` 33.40 KB) 및 툴링 패키징 안내 추가.
  - `lithentDocs` Example17(영/한): 자동 SVG 네임스페이스 적용에 맞춰 `xmlns` 필수 안내 문구 정리.
- 검증 결과 — 전체 빌드 및 번들 가드(`lithent` UMD brotli 4,845 / 4,900B, `lithent-concurrent` 6,974 / 9,000B), 툴체인 250/250(파서 194/194, Vite 플러그인 7/7), 기본 코어 616/616, concurrent 코어 406/406 + helper 8/8, 양쪽 코어 위성 테스트(SSR 각 52/52 포함), CI 스크립트 테스트 50/50, `verify:concurrent`, `verify:release`(8개 패키지 패킹 및 소비자 설치 검증) 모두 통과.

## 현재 인계

- 완료 — Phase 1–10 및 `origin/main` 병합·리뷰 반영·릴리스 패키지 검증 완료.
- 다음 — PR #141 CI 통과 확인 후 병합 및 릴리스 진행.
- 차단 사항 없음. 후속 구현 `5ac645f`, 회귀 검사 `a1e6161`, 최종 통합 검증 `d6de9f7`, `origin/main` 병합 및 리뷰 반영 완료.
