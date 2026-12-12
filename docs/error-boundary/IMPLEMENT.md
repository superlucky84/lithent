# IMPLEMENT — Render 오류 경계 hook + base 코어 용량 정리

- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 실행 환경 메모: 컨테이너 Node 22.23.5 — `pnpm`은 `pnpm_config_runtime_on_fail=ignore`, CLI 도구는 `./node_modules/.bin/…`, base 빌드는 `VITEST=1 ./node_modules/.bin/vite build`, 크기 확인은 `node scripts/size-report.js`.

| Phase | 내용 | 상태 |
|---|---|---|
| 0 | 문서 작성 및 결정 정렬 | done |
| 1 | base 코어 용량 정리 (B-1~B-6) 구현 및 검증 | done |
| 2 | 코어 3-모드 `onRenderError` hook (+ `upS` 수정) 구현 | done |
| 3 | `lithent/helper` `<ErrorBoundary>` + `lithent/ssr` flush 구현 | done |
| 4 | Test Hardening (음성 대조·경계 에지·동시성/SSR) | done |
| 5 | 성능·메모리(heap)·크기 guard 확정 | done |
| 6 | Integration Test (CI Quality 전체·브라우저·수동 체크) | done |

---

## Phase 0 — 문서 작성 및 결정 정렬: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, RQ-8, RQ-9, DC-1, DC-2, DC-3, DC-4, DC-5, DC-6

진입 기준: `main` (`58db772`)에서 새 브랜치 `feat/error-boundary-hook` 생성.

- [x] `main` (`58db772`)에서 `feat/error-boundary-hook` 브랜치 생성
- [x] 사전 실측 완료 (작업 트리 원복 상태):
  - 3-모드 hook 단독: base 4,880B → 4,962B (+82B), React ErrorBoundary 13개 시나리오 통과
  - base 정리 B-1~B-6 단독: 4,880B → 4,720B (−160B), 핵심 fuzz/placement 테스트 83개 통과
  - 합산(B-1~B-6 + 3-모드 hook): **4,797B** (1.26.2 대비 −83B, 4,900B guard 대비 103B 여유)
- [x] 4종 문서 작성: `REQUIREMENTS.md`, `DESIGN.md`, `IMPLEMENT.md`, `MANUAL_TEST_CHECKLIST.md`
- [x] DC-1 확정 (사용자, 2026-11-29): (a) base + concurrent 3-모드 hook + base −160B 정리 + `lithent/helper` `<ErrorBoundary>` + `lithent/ssr` flush 전부 포함
- [x] DC-2 확정 (사용자, 2026-11-29): 이름 `onRenderError`, 등록 위치 (a) 공유 `src/utils/universalRef.ts`
- [x] DC-3 확정 (사용자, 2026-11-29): (a) 기존 `upS` 버그(두 코어) Phase 2에서 동시 수정 + 회귀 테스트
- [ ] 남은 결정: DC-4·DC-5·DC-6 (Phase 5·6 진입 전 확정)

완료 기준: 4종 문서가 일관되게 작성되고, Phase 1 진입 전 필수 결정(DC-1~DC-3)이 확정된다. — 충족

Files:
- `docs/error-boundary/REQUIREMENTS.md` (added)
- `docs/error-boundary/DESIGN.md` (added)
- `docs/error-boundary/IMPLEMENT.md` (added)
- `docs/error-boundary/MANUAL_TEST_CHECKLIST.md` (added)

---

## Phase 1 — base 코어 용량 정리 (B-1~B-6): done

Refs: RQ-6, RQ-7, RQ-8, DC-4, DC-5

진입 기준: Phase 0 완료, DC-1 확정.

- [x] B-1: `src/hook/internal/unmount.ts`의 `recursiveRunUnmount`를 `runUnmountQueueFromWDom`에 통합
- [x] B-2: `src/diff.ts`의 `checkSameWDomWithOriginal` 디스패치를 `isSameWDom` 직접 판별로 교체 (`src/utils/predicator.ts` export 유지)
- [x] B-3: `src/render.ts`의 `updateStyle` 무복제 재작성, `checkStyleData` 인라인, `wDomChildrenToDom` 인라인 (`makeParentGetter` 독립 스코프 유지)
- [x] B-4: `src/diff.ts`·`src/wDom.ts`에서 `checkCustemComponentFunction` base tree-shake, `addReRenderTypeProperty`·`runUpdate` 인라인, `unmount.ts`의 `updateEvent` 재사용 (`lithentConcurrent/src/render.ts`에 `export` 추가)
- [x] B-5: `src/wDom.ts`의 `reRender` 클로저 `comp.upR` 직접 순회, `syncAncestorComponentChildren`·`makeCustomNode` 인라인
- [x] B-6: `src/diff.ts` `diffLoopChildren` 인라인, `src/render.ts` `getLisPositions` 인라인
- [x] 베이스라인 테스트:
  - 크기(`node scripts/size-report.js --report`): **base 4,720 / 4,900B (180B 여유, −160B)**, **concurrent 6,661 / 9,000B (−29B)**
  - `tsc --noEmit`, ESLint(`src/**/*.{ts,tsx}`): 0 errors
  - export 대조: 21개 동일, `makeParentGetter` 독립 스코프(`=e=>()=>e`) 유지 확인
  - 테스트: base 코어 **64파일 / 304개 통과**, concurrent **78파일 / 398개 통과** (동시 실행 시 1건 CPU 경합 5s 타임아웃 → 단독 재실행 `core-renderMatrix.test.ts` 31/31 통과)

완료 기준: base brotli ≤ 4,750B 달성, 두 코어 전체 단위 테스트 및 `test:fuzz` 통과, 공개 API·`WDom` 형태·`makeParentGetter` 스코프 불변 확인. — 충족

Files:
- `docs/error-boundary/IMPLEMENT.md` (modified)
- `lithentConcurrent/src/render.ts` (modified)
- `src/diff.ts` (modified)
- `src/hook/internal/unmount.ts` (modified)
- `src/render.ts` (modified)
- `src/wDom.ts` (modified)

---

## Phase 2 — 코어 3-모드 `onRenderError` hook (+ `upS` 수정): done

Refs: RQ-1, RQ-2, RQ-3, RQ-7, RQ-9, DC-1, DC-2, DC-3

진입 기준: Phase 1 완료, DC-2·DC-3 확정.

- [x] DC-2에 따라 `onRenderError` 및 `RenderErrorHook` 타입 구현·export (0-인자 조회 / 1-인자 등록·해제, `src/utils/universalRef.ts`)
- [x] base 코어(`src/diff.ts`, `src/wDom.ts`, `src/render.ts`, `src/index.ts`):
  - `makeNewWDomTree` top-down `parentGetter` 전달 + `errParent` 기록 (`diff.ts`에 `try/catch` 없음)
  - `makeNode` Mode 1, `replaceWDom` Mode 2 (롤백 후 호출) + 커밋 직전 Mode 3, `render()` Mode 3
- [x] (DC-1(a) 확정) concurrent 코어(`lithentConcurrent/src/diff.ts`, `lithentConcurrent/src/wDom.ts`, `lithentConcurrent/src/render.ts`, `lithentConcurrent/src/index.ts`):
  - `beginWork` `errParent` 기록 + `wip.getParent` 연결 (`renderGate.reparent` 보존, `attachToParent` 중복 쓰기 제거)
  - `makeNode` Mode 1, `guardPass`(`replaceWDom`·`resumePass`) Mode 2 + `commit` 직전 Mode 3, `render()` Mode 3
- [x] (DC-3(a) 확정) `upS` 롤백 누락 버그 수정(두 코어: `src/wDom.ts`, `src/hook/updateCallback.ts`)
- [x] 베이스라인 테스트:
  - `src/tests/core-renderErrorHook.test.tsx`: Mode 1·2·3 계약, `throw undefined`/`null`, hook 미등록 시 1.26.2 동일 동작, `onRenderError()` 조회, `upS` 회귀 테스트 (두 코어 6/6 통과)
  - 크기(`node scripts/size-report.js --report`): **base 4,800 / 4,900B (100B 여유, 1.26.2 대비 −80B, Phase 1 대비 +80B)**, **concurrent 6,791 / 9,000B (2,209B 여유)**
  - `tsc --noEmit`, ESLint(`src/` + `lithentConcurrent/src/`): 0 errors
  - 테스트: base 코어 **65파일 / 310개 통과**, concurrent **78/79파일 (403/404개) 통과** + `core-renderMatrix.test.ts` 체인 교체 1건 컨테이너 5s 타임아웃 초과(5.85s) → `--testTimeout=15000` 단독 재실행 통과, `concurrent-exportSurface.test.ts` 2/2·`concurrent-renderGate.test.ts` 5/5 통과

완료 기준: base brotli ≤ 4,900B (목표 ~4,797B~4,815B), 두 코어 전체 테스트 및 신규 hook 테스트 통과. — 충족

Files:
- `docs/error-boundary/IMPLEMENT.md` (modified)
- `lithentConcurrent/src/diff.ts` (modified)
- `lithentConcurrent/src/index.ts` (modified)
- `lithentConcurrent/src/render.ts` (modified)
- `lithentConcurrent/src/wDom.ts` (modified)
- `src/diff.ts` (modified)
- `src/hook/updateCallback.ts` (modified)
- `src/index.ts` (modified)
- `src/render.ts` (modified)
- `src/tests/core-renderErrorHook.test.tsx` (added)
- `src/utils/universalRef.ts` (modified)
- `src/wDom.ts` (modified)

---

## Phase 3 — `lithent/helper` `<ErrorBoundary>` + `lithent/ssr` flush: done

Refs: RQ-1, RQ-2, RQ-4, RQ-5, DC-1

진입 기준: Phase 2 완료 (DC-1(a) 확정 시 실행).

- [x] `helper/src/component/errorBoundary.tsx` 구현 및 `helper/src/index.ts` export:
  - `ErrorBoundary` (`fallback`, `onError`, 일반 JSX children) 및 `ErrorBoundaryProps` 타입
  - `function createErrorBoundary()` + `/*#__PURE__*/ createErrorBoundary()`로 hook 자동 등록 (Vite 8 / oxc-minify가 화살표 함수를 인라인하며 `/*#__PURE__*/`을 제거하는 문제를 함수 선언으로 회피해 소비자 번들 tree-shake 보장)
  - Mode 1 수거(경계 내 복수 실패 일괄 수거 + `placeholder.rs` 복원, 첫 렌더 오류 뒤 `reset()` 지원)
  - 동적 마운트(`isFirst` 첫 render)의 `resolveInChildren` (실패 시 부분 resolve된 형제 롤백 + `disposeComponentEntry`)
  - Mode 2 경계 탐색(`!entry.hasError()`, `pending`의 `Object.is` + `hasAncestorKey` 검증) 및 상위 컴포넌트(`findRedrawTarget`) 재실행, `needsReport`로 형제 경계 재시도 시에도 `onError` 1회 호출 보장
  - `WeakMap<CompKey, BoundaryEntry>` 경계 레지스트리 + `mountCallback` unmount 정리 (`@lithent/router` 등이 `<ErrorBoundary>`로 직접 중첩 합성 가능, 추가 DOM 노드 0)
- [x] `ssr/src/renderToString.ts`·`ssr/src/hydration.ts`: 진입 시 `onRenderError()?.()` flush 추가 (미포획 오류가 hydration의 서버 DOM 검사·경고 전에 즉시 throw)
- [x] 베이스라인 테스트:
  - `helper/src/tests/errorBoundary.test.tsx`: React 시나리오 **15개** (base·concurrent 모두 통과)
  - `ssr/src/tests/errorBoundary.test.tsx`: `renderToString` fallback·경계 없음 throw·중첩 경계·`hydration` 서버 DOM 재사용 및 `reset()`·경계 없음 hydration throw **5개** (base·concurrent 모두 통과)
  - 전체 테스트: `lithent-helper` **17파일 / 66개** (base·concurrent 각 통과), `lithent-ssr` **5파일 / 36개** (base·concurrent 각 통과); `build:helper`·`build:ssr` TypeScript/ESLint 0 errors
  - tree-shake 실측(Vite 8 / Rolldown, `lithent` external): `state`만 import한 앱 **521B (`hasOnRenderError: false`, `hasWeakMap: false`)**, `ErrorBoundary` import 앱 **3,623B (`hasOnRenderError: true`, `hasWeakMap: true`)**

완료 기준: base·concurrent·helper·ssr 전체 테스트 통과, `<ErrorBoundary>` 13+ 시나리오 및 SSR/hydration 테스트 통과. — 충족

Files:
- `docs/error-boundary/IMPLEMENT.md` (modified)
- `helper/src/component/errorBoundary.tsx` (added)
- `helper/src/index.ts` (modified)
- `helper/src/tests/errorBoundary.test.tsx` (added)
- `ssr/src/hydration.ts` (modified)
- `ssr/src/renderToString.ts` (modified)
- `ssr/src/tests/errorBoundary.test.tsx` (added)

---

## Phase 4 — Test Hardening: done

Refs: RQ-2, RQ-4, RQ-5, RQ-6, RQ-9, DC-1, DC-3

진입 기준: Phase 3 완료.

- [x] 경계 에지 케이스 보강 (`helper/src/tests/errorBoundary.test.tsx` 16~23번, `lithentConcurrent/src/tests/concurrent-renderErrorHook.test.tsx`):
  - `lmount` 컴포넌트 throw(초기 렌더 + `useRenew()` 업데이트), `Fragment`/중첩 배열 자식 throw, `portal` 안 throw(초기·업데이트·`reset()`), `throw undefined` / 문자열 throw
  - 연속 실패(`reset()` 2회 연속 실패 후 3회째 복구), 동적 마운트 중첩 `<Outer><Inner><Bad /></Inner></Outer>` + 중첩 동적 경계 + `reset()`
  - concurrent `deferRender` 멀티슬라이스(`setLowLaneBudget(0)` + `workResumeCount() > before`) 도중 뒤 슬라이스 throw의 `guardPass` Mode 2 복구 및 이후 `updateCallback` (`upS`) 보존 확인
  - 경계 + 라우터 스타일(`key={route}`) 중첩 합성 (안쪽 위젯 경계 먼저 포착, 안쪽 fallback 오류는 바깥 라우트 경계로 상승, 라우트 키 변경 시 경계 초기화)
- [x] 음성 대조 (전 항목 실패 검출 확인 후 원복):
  - NC-1 `placeholder.rs` 복원 제거 → `errorBoundary.test.tsx` 5번(`reset()`) 실패 검출
  - NC-2 `resolveInChildren` 제거 → `errorBoundary.test.tsx` 9번(동적 마운트) 실패 검출
  - NC-3 `errParent` 기록 제거 (`src/diff.ts`) → `core-renderErrorHook.test.tsx` Mode 2 실패 검출
  - NC-4 `upS` 초기화 제거 (`src/wDom.ts` base, `src/hook/updateCallback.ts` concurrent) → `core-renderErrorHook.test.tsx` DC-3 두 코어 모두 실패 검출
- [x] 베이스라인 테스트:
  - `pnpm test:fuzz` (`core-keyedPortalFuzz.test.ts`): **4/4 통과**
  - `lithent-concurrent-helper`: **8/8 통과**, `concurrent-renderErrorHook.test.tsx`: **1/1 통과**
  - `pnpm test:satellites` (base) & `pnpm test:satellites:concurrent` (concurrent): `helper`(17/74), `dev-helper`(5/12), `ftags`(1/10), `ssr`(5/36), `element`(12/86 base · 12/89 concurrent), `test`(5/24 base · 5/25 concurrent) **전 패키지 양 코어 통과**
  - ESLint + `tsc -p helper/tsconfig.json --noEmit` 0 errors; `node scripts/size-report.js --report` (base 4,800/4,900B, concurrent 6,791/9,000B, element 968/1,000B)

완료 기준: 모든 하드닝 시나리오 통과 및 음성 대조 검출 확인. — 충족

Files:
- `docs/error-boundary/IMPLEMENT.md` (modified)
- `helper/src/tests/errorBoundary.test.tsx` (modified)
- `lithentConcurrent/src/tests/concurrent-renderErrorHook.test.tsx` (added)

---

## Phase 5 — 성능·메모리(heap)·크기 guard 확정: done

Refs: RQ-6, RQ-7, RQ-8, DC-4, DC-5

진입 기준: Phase 4 완료, DC-5 확정.

- [x] 크기 측정 (`node scripts/size-report.js --report`) 및 UMD 구조 대조(`main` `58db772` 대 브랜치):
  - base UMD: raw `12,728 → 12,322B (−406B)`, brotli **`4,880 → 4,813B (−67B, 4,900B 대비 87B 여유)`**, 함수 수 `161 → 146 (−15개)`, `makeParentGetter` 독립 스코프(`h=e=>()=>e`) 유지
  - concurrent UMD: **6,791 / 9,000B** (2,209B 여유), `lithent/element`: **968 / 1,000B** (32B 여유)
  - 앱 번들(esbuild): `a-cache` `5,672 → 5,582B (−90B)`, `r-row` `5,638 → 5,557B (−81B)` (`ErrorBoundary` tree-shake 확인)
- [x] 로컬 성능·heap 선별 (`experiments/memo-free-rows`, `main` `58db772` 대 브랜치):
  - `loop.mjs` 양방향 순서 2회: `a-cache`·`r-row` 모두 두 순서 교차로 회귀 없음
  - `measure.mjs --mem` heap: `a-cache` `run10k` `18.736 → 18.709 MB`; `r-row`에서 `makeCustomNode` 인라인 시 `run10k` `23.197 → 23.391 MB (+0.194 MB)` 증가 발견 → `src/wDom.ts`의 `makeCustomNode`를 독립 함수로 복원(+13B brotli)해 재측정 결과 **`run1k` `4.062 → 4.057 MB`, `runClear` `1.957 → 1.948 MB`, `run10k` `23.200 → 23.199 MB`**로 회귀 완전 해소
- [x] DC-5(a) 확정(사용자, 2026-11-29): 클라우드 Linux VM에서 로컬 선별 회귀 없음 확인(Mac 공식 러너는 클라우드 미지원, 필요 시 릴리스 전 사용자 로컬 Mac에서 추가 확인)
- [x] DC-4(a) 확정(사용자, 2026-11-29): `scripts/size-report.js` base guard **4,900B 유지** 및 문구 **`~4.9KB` 유지** (87B 여유)

완료 기준: 성능·heap 회귀 없음 확인(또는 원인 조정 후 재확인), DC-4 확정·반영. — 충족

Files:
- `docs/error-boundary/DESIGN.md` (modified)
- `docs/error-boundary/IMPLEMENT.md` (modified)
- `docs/error-boundary/MANUAL_TEST_CHECKLIST.md` (modified)
- `src/wDom.ts` (modified)

---

## Phase 6 — Integration Test: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, RQ-8, RQ-9, DC-4, DC-6, M-1, M-2, M-3, M-4

진입 기준: Phase 5 완료.

- [x] 전체 리뷰(`doc-driven-reviewer-v1`) 반영 및 수정:
  - Critical #1: 동적 마운트 `<ErrorBoundary><Outer /></ErrorBoundary>`에서 `Outer` 내부 생성 자식의 Mode 1 실패를 `resolveInChildren` 직후 `claimFirstBuildError(children)`로 재수거해 무한 루프 해소
  - Critical #2: 경계 3-상태(`'ok' | 'catching' | 'fallback'`)로 동일 flush 내 형제 동시 `renew()` throw를 흡수(바깥 경계 오염·미포획 탈출 방지)
  - Critical #3: `lithentConcurrent/src/wDom.ts`에서 `commit(pass.effects, newWDomTree)`를 `try/catch` 바깥으로 분리해 `mountCallback` 등 커밋 단계 예외를 base 코어와 동일하게 비포착
  - Warning #1~#5: orphan Mode 3 flush 오라우팅 차단 + `pending` 마이크로태스크 해제, `resolveInChildren` 재귀 `disposeSubtree` 정리, Test #7/#8/#22(`[<ErrorBoundary key={route}>]`) 보강 및 회귀 테스트 #24~#28 추가(총 28개), `DESIGN.md`·`REQUIREMENTS.md` 드리프트 현행화
- [x] CI Quality 전체 순서 실행 (리뷰 수정 후 최종 코드 기준 재검증 완료):
  - `pnpm build`: 24개 워크스페이스 패키지 전체 빌드 성공 (`build:concurrent`·`build:helper` 리뷰 수정 후 재빌드·`/*#__PURE__*/` 보존 확인)
  - 코어 + fuzz: base **65/65 (310/310)** (`core-renderMatrix.test.ts` 컨테이너 부하 시 `--testTimeout=15000` 단독 통과), concurrent **80/80 (405/405)**, `lithent-concurrent-helper` **8/8**, `pnpm test:fuzz` **4/4**
  - 위성 패키지 양 코어(`pnpm test:satellites` & `pnpm test:satellites:concurrent`): `helper`(17/79, `<ErrorBoundary>` 28개), `dev-helper`(5/12), `ftags`(1/10), `ssr`(5/36), `element`(12/86 base · 12/89 concurrent), `test`(5/24 base · 5/25 concurrent) **전 패키지 양 코어 통과**
  - `pnpm verify:concurrent` (`npm_config_force=true`): **ALL PASS** (7개 아티팩트·strict 소비자 tsc·manual-test demo)
  - `pnpm verify:release` (`npm_config_force=true`): **ALL PASS (8 prepared packages; nothing published)** (12개 공개 경로·ESM/CJS·Node16/NodeNext `skipLibCheck: false`)
  - `pnpm size`: **base 4,813 / 4,900B (87B 여유)**, **concurrent 6,802 / 9,000B (2,198B 여유)**, **element 968 / 1,000B (32B 여유)**
  - `test:ci` (`node --test scripts/tests/*.test.mjs`, Node 22 호환): **통과**
  - `pnpm test:toolchain` (`hmr-parser`, `lithent-mdx`, `lithent-vite`, `lithent-template-parser`, `lithent-template-vite`): **전 패키지 통과**
- [x] Playwright E2E(`pnpm test:e2e`): **`[base]` + `[concurrent]` 113 passed (0 failed)** (`parent-retention`, `hmr-storm`, `lifecycle-docs`, `release-docs`, `scheduler` 등 포함)
- [x] `pnpm check:scaffold` (base) & `pnpm check:scaffold:concurrent` (concurrent): 두 코어 모두 템플릿 빌드·코어 검증·SSR 200(4,864B) 통과
- [x] `MANUAL_TEST_CHECKLIST.md` M-1~M-4 전 항목 통과 및 결과 기록
- [x] DC-6(a) 확정(사용자, 2026-11-29): `feat/error-boundary-hook` → `main` PR 먼저 생성·병합 후 `lithent` 1.27.0 / `lithent-concurrent` 0.3.0 릴리스 별도 진행

완료 기준: CI Quality·E2E·스캐폴드·MANUAL 체크 통과 및 릴리스 준비 상태 확인. — 충족

Files:
- `docs/error-boundary/DESIGN.md` (modified)
- `docs/error-boundary/IMPLEMENT.md` (modified)
- `docs/error-boundary/MANUAL_TEST_CHECKLIST.md` (modified)
- `docs/error-boundary/REQUIREMENTS.md` (modified)
- `helper/src/component/errorBoundary.tsx` (modified)
- `helper/src/tests/errorBoundary.test.tsx` (modified)
- `lithentConcurrent/src/wDom.ts` (modified)

---

## Handoff

- **완료 (2026-11-29)**: **Phase 0~6 구현·하드닝·성능/heap·통합 테스트·전체 리뷰 수정·재검증 완료** (`feat/error-boundary-hook`, DC-1~DC-6 전부 확정).
  - 크기: base **4,813 / 4,900B (87B 여유, 1.26.2 대비 −67B)**, concurrent **6,802 / 9,000B**, element **968 / 1,000B** (DC-4(a) 4,900B/`~4.9KB` 유지).
  - 성능·heap: `loop.mjs` 양방향 회귀 없음, `makeCustomNode` 독립 유지로 `r-row` `run10k` heap `23.200 → 23.199 MB`.
  - 최종 재검증: base 65/65(310), concurrent 80/80(405), `lithent-concurrent-helper` 8/8, `test:fuzz` 4/4, `test:satellites` & `test:satellites:concurrent` 전 패키지(`<ErrorBoundary>` 28개 포함), `verify:concurrent`, `verify:release`(8패키지), `test:ci`, `test:toolchain`, Playwright `test:e2e`(113 passed), `check:scaffold`(두 코어), `MANUAL_TEST_CHECKLIST` M-1~M-4 전 항목 통과.
- **다음 단계**: `feat/error-boundary-hook` → `main` PR 병합 후 `lithent` 1.27.0 / `lithent-concurrent` 0.3.0 별도 릴리스(필요 시 발행 전 로컬 Mac 공식 러너 확인).
- **차단 요소**: 없음.
- **기준 커밋**: Phase 6 리뷰 수정·문서 커밋 후 `origin/feat/error-boundary-hook` push 및 PR 생성
