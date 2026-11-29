# IMPLEMENT — 컴포넌트 오류 뒤 회복 (base 코어)

- 관련 문서: [REQUIREMENTS.md](./REQUIREMENTS.md) → [DESIGN.md](./DESIGN.md) → [MANUAL_TEST_CHECKLIST.md](./MANUAL_TEST_CHECKLIST.md)
- 실행 환경 메모: pnpm은 `pnpm_config_runtime_on_fail=ignore`, 저장소 안의 `npx`는 `EBADDEVENGINES`로 멈추므로 `./node_modules/.bin/…`를 쓴다.

| Phase | 내용 | 상태 |
|---|---|---|
| 0 | 문서 작성 | done |
| 1 | 재현 테스트와 방식 시험(크기·정확성·성능 측정) | done |
| 2 | 선택한 방식 구현 | done |
| 3 | Test Hardening | todo (릴리스 뒤, DC-3) |
| 4 | 성능·heap 확인 | done (Phase 1·2의 공식 러너 측정) |
| 5 | Integration Test | in progress |
| 6 | 릴리스 | in progress |

## Phase 0 — 문서 작성: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7, DC-1, DC-2, DC-3

- [x] 출발 상태 확인(V1~V4, 두 코어, Node + jsdom·Chromium), 원인 위치 확인(`draw()`의 `vd`, `remakeNewWDom`의 `il`·자식 비우기·정리 실행)
- [x] 문서 4개
- [x] 시험 순서 확인 (사용자, 2026-11-29): O1을 먼저 시험하고 O3도 시험해 비교한다 — "용량과 성능이 우선"

완료 기준: 사용자가 Phase 1 시험 순서를 확인한다. — 충족

Files:
- `docs/render-error-recovery/REQUIREMENTS.md` (added)
- `docs/render-error-recovery/DESIGN.md` (added)
- `docs/render-error-recovery/IMPLEMENT.md` (added)
- `docs/render-error-recovery/MANUAL_TEST_CHECKLIST.md` (added)
- `docs/router/REQUIREMENTS.md` (modified)

## Phase 1 — 재현 테스트와 방식 시험: done

Refs: RQ-1, RQ-2, RQ-3, RQ-5, RQ-6, RQ-7, DC-1, DC-4

진입 기준: Phase 0 완료.

- [x] V1~V4 회귀 테스트 작성 — 고치기 전 base에서 V2·V4 실패, concurrent에서 4개 통과(음성 대조). 방식이 정해질 때까지
  `experiments/render-error-recovery/`에 두고 `src/tests`에는 수정과 함께 넣는다(지금 넣으면 base 테스트가 실패한다)
- [x] O1 → O1c → O1d → O1e 시험(크기·두 코어 테스트), O3 최소판 시험. 결과 표와 이유는 DESIGN §5
- [x] O1 로컬 성능(잡음 큼): 큰 하락은 보이지 않음. O1e 로컬 성능은 DESIGN §5에 덧붙임
- [x] DC-1 확정 (사용자, 2026-11-29): O1e
- [x] DC-2 확정 (사용자, 2026-11-29): Mac 공식 러너까지. O1e는 replace1k +2%(DESIGN §5.1) → 원인(인자를 붙잡는 클로저의
  context 할당)을 찾아 O1g로 고침, O1g 공식 러너 가중 전체 +0.07%·replace1k 하락 없음(DESIGN §5.2)
- [x] DC-4 확정 (사용자, 2026-11-29): (a) guard 4,900B, 문구 "~4.9KB"
- 코어(`src/`)는 시험 뒤 되돌렸다. 구현은 `experiments/render-error-recovery/option-o1g.patch`를 적용한다

완료 기준: DC-1·DC-4 확정. — 충족

Files:
- `docs/benchmark/RENDER_ERROR_RECOVERY_OFFICIAL_RESULTS.md` (added)
- `docs/benchmark/render-error-recovery-official-20261129-evidence-manifest.json` (added)
- `docs/benchmark/render-error-recovery-official-20261129-results.json` (added)
- `docs/render-error-recovery/DESIGN.md` (modified)
- `docs/render-error-recovery/IMPLEMENT.md` (modified)
- `docs/render-error-recovery/REQUIREMENTS.md` (modified)
- `docs/router/IMPLEMENT.md` (modified)
- `experiments/render-error-recovery/README.md` (added)
- `experiments/render-error-recovery/core-renderErrorRecovery.test.tsx` (added)
- `experiments/render-error-recovery/option-o1e.patch` (added)
- `experiments/render-error-recovery/option-o1g.patch` (added)
- `experiments/render-error-recovery/variants.mjs` (added)

## Phase 2 — 선택한 방식 구현: done

Refs: RQ-1, RQ-2, RQ-3, RQ-4, DC-1, DC-4

진입 기준: Phase 1 완료.

- [x] 구현: `option-o1g.patch` 적용 (2026-11-29)
- [x] V1~V4 테스트를 `src/tests/core-renderErrorRecovery.test.tsx`로 옮김, 두 코어 통과
- [x] `pnpm test:dual` 통과: base 515, concurrent 394 + 8, 위성 두 코어. eslint·prettier·`tsc --noEmit` 통과
- [x] DC-4 반영: `pnpm size` base 4,880 / 4,900B(여유 20B), concurrent 6,690B 변화 없음. 문구 "~4.9KB"

- guard는 `scripts/size-report.js`에서 4,800 → 4,900B. 문구 "~4.8KB" → "~4.9KB"는 `README.md`, `MANUAL.md`, `package.json`,
  `skills/lithent/SKILL.md`, `lithentDocs/index.html`, `docs/adoption/VERSIONING.md`, `docs/repo-polish/social-preview.html`

Files:
- `src/diff.ts` (modified)
- `src/wDom.ts` (modified)
- `src/utils/redraw.ts` (modified)
- `src/types/index.ts` (modified)
- `experiments/render-error-recovery/core-renderErrorRecovery.test.tsx` -> `src/tests/core-renderErrorRecovery.test.tsx` (renamed)
- `scripts/size-report.js` (modified)
- `README.md` (modified)
- `MANUAL.md` (modified)
- `package.json` (modified)
- `skills/lithent/SKILL.md` (modified)
- `lithentDocs/index.html` (modified)
- `docs/adoption/VERSIONING.md` (modified)
- `docs/repo-polish/social-preview.html` (modified)
- `experiments/render-error-recovery/README.md` (modified)
- `docs/render-error-recovery/IMPLEMENT.md` (modified)

완료 기준: RQ-1~RQ-4 테스트 통과. — 충족

## Phase 3 — Test Hardening: todo

Refs: RQ-1, RQ-2, RQ-3, RQ-7

진입 기준: Phase 2 완료. 사용자 결정(DC-3, 2026-11-29)으로 1.26.2 릴리스 뒤에 한다.

- [ ] throw 위치 넓히기: keyed 목록 행, Fragment, portal, 깊은 중첩, `lmount`, 같은 갱신에서 여러 컴포넌트 throw, 연속 실패
- [ ] 음성 대조: 고친 부분을 되돌리면 테스트가 실패하는지

완료 기준: 음성 대조가 모두 검출된다.

## Phase 4 — 성능·heap 확인: done

Refs: RQ-5, RQ-6, DC-2

진입 기준: Phase 3 완료, DC-2 확정. — 예외: 측정은 Phase 1·2에서 지금 `src`의 코드(O1g)로 이미 했고, Phase 3을 릴리스 뒤로 미뤘다(DC-3).

- [x] 크기 base 4,880 / 4,900B, concurrent 6,690B 그대로
- [x] 로컬 선별(컨테이너 3세션)과 Mac 공식 러너(O1g 가중 전체 +0.07% [−0.98, +1.08], replace1k +0.17%), heap run-10k +0.13% — DESIGN §5

완료 기준: 하락 없음 또는 사용자가 수용. — 충족(가중 script +1.5%는 DESIGN §5.2에 남은 비용으로 기록, 사용자가 릴리스를 정함)

Files: none

## Phase 5 — Integration Test: in progress

Refs: RQ-1, RQ-2, RQ-3, RQ-4, RQ-5, RQ-6, RQ-7

진입 기준: Phase 4 완료.

- [x] CI Quality 순서 전체(2026-11-29, 후보 `98abec0`, 결과는 [RELEASING](../../RELEASING.md) "lithent 1.26.2 릴리스"): build, `test:dual`
  (base 520, concurrent 398 + 8, 위성 두 코어), `test:fuzz`, `test:toolchain`, release 스크립트 50개, mutation 36개 검출, `verify:concurrent`,
  `verify:release` ALL PASS, release plan 후보 `lithent` 1.26.2, size base 4,880 / 4,900B, `test:e2e` Chromium 113, build artifact
- [x] MANUAL M-1 Chromium (두 코어 같은 결과)
- [ ] MANUAL M-1 Firefox·WebKit, M-2(템플릿 앱) — 사용자 확인
- Firefox·WebKit E2E와 Node 24.22.1은 PR CI

## Phase 6 — 릴리스: in progress

Refs: RQ-4, DC-3

진입 기준: Phase 5 완료, DC-3 확정.

- [x] 브랜치 `fix/render-error-recovery`, 코어 수정·문서·측정 기록만 옮김(DC-3). 처음 `72222f3`에서 만들었는데 main이 `ead8b2e`(1.26.1 발행,
  PR #139·#140)로 나아가 있어 그 위로 rebase했다. 코어 수정 파일과 겹치는 변경은 없다
- [x] `lithent` 1.26.1 → 1.26.2, CHANGELOG `2026-11-29`. 발행됐지만 "Unreleased" 아래 있던 1.26.1 항목은 npm 발행일 `2026-11-27`로 옮김
- [ ] RELEASING 기록, PR, CI, main 병합, Validate 수동 실행(발행), 발행 뒤 확인

## Handoff

- 완료: Phase 0. Phase 1 시험(O1~O1e, O3 최소판) — 추천 O1e(+102B, `test:dual` 통과). 패치·테스트·재현 스크립트는
  `experiments/render-error-recovery/`.
- DC-1 확정: O1e. 컨테이너 반복 측정 3세션은 DESIGN §5(큰 하락 없음, 몇 % 하락은 배제 못 함).
- 완료 (2026-11-29, 로컬 Mac M4): 공식 러너로 기준 대 O1e(DESIGN §5.1, replace1k +2%), 원인 진단, 기준 대 O1g(§5.2, 가중 전체
  +0.07% [−0.98, +1.08], replace1k +0.17%). staging은 이 Mac의 `~/project/lithent-benchmark-staging/`(저장소 밖)
  `o1e-20261129`·`o1e-bind-20261129`·`o1g-20261129`. 증거 압축본은 `benchmark-evidence` 릴리스에 올렸다
  (`docs/benchmark/RENDER_ERROR_RECOVERY_OFFICIAL_RESULTS.md`).
- 완료: DC-4 (a) guard 4,900B + "~4.9KB". Phase 2 — O1g를 `src`에 넣고 V1~V4 테스트를 `src/tests`로, `test:dual`·size 통과.
- 확인 (2026-11-29, 클라우드 컨테이너): `8e11c4e`에서 `pnpm size` base 4,880 / 4,900B, `pnpm test:dual` 전부 통과(base 515,
  concurrent 394 + 8, 위성 두 코어). Phase 1·2의 `Files:` 기록을 docatlas 형식으로 고치고, `src/wDom.ts`의 `drawn` 선언을 `swapIn` 주석
  앞으로 옮겼다(동작·크기 변화 없음).
- 다음: Phase 3(보강 테스트: keyed 행·Fragment·portal·깊은 중첩·`lmount`·여러 컴포넌트·연속 실패 throw, 음성 대조).
  Phase 4의 공식 러너 측정은 이 코드(O1g)로 이미 했다(DESIGN §5.2) — Phase 3에서 `src`가 바뀌지 않으면 크기·heap만 다시 본다.
  그 뒤 Phase 5(통합) → DC-3(릴리스 단위) → Phase 6 → 라우터 Phase 3 복귀.
- 이 Mac: mise에 pnpm 전역 버전이 없어 `pnpm`이 실패한다 — `mise exec pnpm@12.15.0 -- pnpm …`.
- 세션 간 컨텍스트: ctxbin 키 `lithent/claude/laughing-cray-axwyfr`.
- 기준 커밋: `8e11c4e`
